use super::{RuntimeManager, ARCH, MAX_DOWNLOAD, PLATFORM};
use crate::models::{event, OfflineExport, OfflineStatus, RuntimeArtifact};
use anyhow::{ensure, Context, Result};
use sha2::{Digest, Sha256};
use std::{
    collections::{BTreeMap, HashSet},
    fs::{self, OpenOptions},
    io::{self, Read, Write},
    path::{Path, PathBuf},
};
use tokio_util::sync::CancellationToken;

// Only the application's verified catalog supplies names, sizes and hashes.
// Inspection discards the bytes. Installation hashes the actual bytes copied.
fn stream_archive(
    folder: &Path,
    artifact: &RuntimeArtifact,
    token: &CancellationToken,
    mut output: impl Write,
) -> io::Result<OfflineStatus> {
    let path = folder.join(&artifact.sha256);
    match fs::symlink_metadata(&path) {
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(OfflineStatus::Missing),
        Err(e) => return Err(e),
        Ok(info) if !info.is_file() => return Ok(OfflineStatus::Unreadable),
        _ => {}
    }
    let mut options = OpenOptions::new();
    options.read(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK);
    }
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        options.custom_flags(0x0020_0000); // FILE_FLAG_OPEN_REPARSE_POINT
    }
    let mut file = options.open(path)?;
    let info = file.metadata()?;
    if !info.is_file() {
        return Ok(OfflineStatus::Unreadable);
    }
    if info.len() == 0
        || info.len() > MAX_DOWNLOAD
        || (artifact.size != 0 && artifact.size != info.len())
    {
        return Ok(OfflineStatus::Damaged);
    }
    let mut hash = Sha256::new();
    let mut bytes = 0;
    let mut buffer = [0u8; 65536];
    loop {
        if token.is_cancelled() {
            return Err(io::Error::new(
                io::ErrorKind::Interrupted,
                "Operation cancelled",
            ));
        }
        let length = file.read(&mut buffer)?;
        if length == 0 {
            break;
        }
        bytes += length as u64;
        if bytes > info.len() {
            return Ok(OfflineStatus::Damaged);
        }
        hash.update(&buffer[..length]);
        output.write_all(&buffer[..length])?;
    }
    Ok(
        if bytes == info.len()
            && hex::encode(hash.finalize()).eq_ignore_ascii_case(&artifact.sha256)
        {
            OfflineStatus::Verified
        } else {
            OfflineStatus::Damaged
        },
    )
}

impl RuntimeManager {
    pub(super) fn offline_artifacts(&self) -> Result<Vec<RuntimeArtifact>> {
        let artifacts: Vec<_> = self
            .catalog
            .artifacts
            .iter()
            .filter(|a| a.platform == PLATFORM && a.arch == ARCH)
            .cloned()
            .collect();
        ensure!(
            self.catalog_error.is_none() && !artifacts.is_empty(),
            "No verified runtime catalog for this platform"
        );
        Ok(artifacts)
    }

    pub async fn export_offline(&self, parent: PathBuf, operation: &str) -> Result<OfflineExport> {
        let activity = self.operations.begin(operation)?;
        let artifacts = self.offline_artifacts()?;
        let sink = self.sink.clone();
        let root = self.root.clone();
        let operation = operation.to_owned();
        let _guard = tokio::select! {
            biased;
            _ = activity.token().cancelled() => anyhow::bail!("Export cancelled"),
            guard = self.install_lock.lock() => guard,
        };
        tokio::task::spawn_blocking(move || {
            let token = activity.token();
            let parent = dunce::canonicalize(parent)?;
            let root = dunce::canonicalize(root)?;
            ensure!(
                parent.is_dir() && !parent.starts_with(&root),
                "Choose a destination outside StackCabin application data"
            );
            let cache = root.join("downloads");
            ensure!(
                fs::symlink_metadata(&cache)?.is_dir(),
                "Invalid runtime cache"
            );
            let staging = tempfile::Builder::new()
                .prefix(".stackcabin-export-")
                .tempdir_in(&parent)?;
            let mut checks = BTreeMap::new();
            for (index, artifact) in artifacts.iter().enumerate() {
                ensure!(!token.is_cancelled(), "Export cancelled");
                // Write only verified cache bytes. Installed directories may contain user changes.
                let mut file = tempfile::NamedTempFile::new_in(staging.path())?;
                let status = stream_archive(&cache, artifact, token, &mut file)
                    .with_context(|| format!("Could not export {}", artifact.id))?;
                let destination = staging.path().join(&artifact.sha256);
                if status == OfflineStatus::Verified && !destination.try_exists()? {
                    file.as_file().sync_all()?;
                    file.persist_noclobber(destination)?;
                }
                checks.insert(artifact.id.clone(), status);
                sink(event(
                    "progress",
                    &operation,
                    &artifact.id,
                    "Exporting offline runtimes",
                    Some(100.0 * (index + 1) as f64 / artifacts.len() as f64),
                ));
            }
            ensure!(!token.is_cancelled(), "Export cancelled");
            let folder = if checks.values().any(|s| *s == OfflineStatus::Verified) {
                let destination = parent.join(format!(
                    "StackCabin-{PLATFORM}-{ARCH}-{}",
                    uuid::Uuid::new_v4().simple()
                ));
                let name = destination
                    .to_str()
                    .context("Invalid export path")?
                    .to_owned();
                fs::rename(staging.path(), &destination)
                    .context("Could not publish offline runtime folder")?;
                let _ = staging.keep();
                Some(name)
            } else {
                None
            };
            Ok(OfflineExport { folder, checks })
        })
        .await?
    }

    /// One cancellable operation covers preflight and every selected install.
    /// Completed runtimes remain usable if a later installation is interrupted.
    pub async fn install_offline_batch(
        &self,
        folder: PathBuf,
        ids: Vec<String>,
        operation: &str,
    ) -> Result<()> {
        let activity = self.operations.begin(operation)?;
        let token = activity.token();
        let catalog = self.offline_artifacts()?;
        ensure!(
            !ids.is_empty() && ids.len() <= catalog.len(),
            "Invalid offline selection"
        );
        let mut seen = HashSet::new();
        let mut selected = Vec::new();
        for id in ids {
            let item = catalog
                .iter()
                .find(|item| item.id == id)
                .context("Runtime not available for this platform")?;
            ensure!(seen.insert(id), "Duplicate offline selection");
            selected.push(item.clone());
        }
        let _guard = tokio::select! {
            biased;
            _ = token.cancelled() => anyhow::bail!("Installation cancelled"),
            guard = self.install_lock.lock() => guard,
        };
        selected.retain(|item| !self.is_installed(item));
        let count = selected.len() as f64;
        // Check the whole selection before changing the cache or installing anything.
        // install_inner also verifies the bytes it actually copies from removable media.
        let source = folder.clone();
        let check_token = token.clone();
        let sink = self.sink.clone();
        let check_id = operation.to_owned();
        let selected = tokio::task::spawn_blocking(move || -> Result<_> {
            for (index, item) in selected.iter().enumerate() {
                ensure!(!check_token.is_cancelled(), "Installation cancelled");
                let status = stream_archive(&source, item, &check_token, io::sink())
                    .with_context(|| format!("Cannot read {}", item.id))?;
                ensure!(
                    status == OfflineStatus::Verified,
                    "Offline check failed for {}: {status:?}",
                    item.id
                );
                sink(event(
                    "progress",
                    &check_id,
                    &item.id,
                    "Checking offline runtime",
                    Some(30.0 * (index + 1) as f64 / count),
                ));
            }
            Ok(selected)
        })
        .await??;
        for (index, item) in selected.iter().enumerate() {
            ensure!(!token.is_cancelled(), "Installation cancelled");
            let progress = 30.0 + 70.0 * (index as f64 + 0.5) / count;
            self.install_inner(item, operation, token, Some(folder.clone()), progress)
                .await
                .with_context(|| format!("Could not install {}", item.id))?;
            (self.sink)(event(
                "complete",
                operation,
                &item.id,
                "Installed and verified",
                Some(30.0 + 70.0 * (index + 1) as f64 / count),
            ));
        }
        Ok(())
    }

    pub async fn inspect_offline(
        &self,
        folder: PathBuf,
        operation: &str,
    ) -> Result<BTreeMap<String, OfflineStatus>> {
        let activity = self.operations.begin(operation)?;
        let artifacts = self.offline_artifacts()?;
        let sink = self.sink.clone();
        let operation = operation.to_owned();
        tokio::task::spawn_blocking(move || {
            ensure!(folder.is_dir(), "Cannot open the selected offline folder");
            let token = activity.token();
            let mut results = BTreeMap::new();
            for (i, artifact) in artifacts.iter().enumerate() {
                ensure!(!token.is_cancelled(), "Offline check cancelled");
                let status = stream_archive(&folder, artifact, token, io::sink())
                    .unwrap_or(OfflineStatus::Unreadable);
                ensure!(!token.is_cancelled(), "Offline check cancelled");
                results.insert(artifact.id.clone(), status);
                sink(event(
                    "progress",
                    &operation,
                    &artifact.id,
                    "Checking offline runtime",
                    Some(100.0 * (i + 1) as f64 / artifacts.len() as f64),
                ));
            }
            ensure!(!token.is_cancelled(), "Offline check cancelled");
            Ok(results)
        })
        .await?
    }
}

pub(super) async fn cache_verified(
    folder: PathBuf,
    artifact: &RuntimeArtifact,
    destination: &Path,
    token: &CancellationToken,
) -> Result<()> {
    let artifact = artifact.clone();
    let destination = destination.to_owned();
    let token = token.clone();
    tokio::task::spawn_blocking(move || {
        let mut staged =
            tempfile::NamedTempFile::new_in(destination.parent().context("Invalid cache path")?)?;
        match stream_archive(&folder, &artifact, &token, &mut staged)? {
            OfflineStatus::Verified => {}
            OfflineStatus::Missing => anyhow::bail!("Offline bundle does not contain this runtime"),
            OfflineStatus::Damaged => anyhow::bail!("Offline runtime size or SHA256 mismatch"),
            OfflineStatus::Unreadable => {
                anyhow::bail!("Offline runtime must be a readable regular file")
            }
        }
        ensure!(!token.is_cancelled(), "Installation cancelled");
        // Always publish the freshly verified file, even if the old cache is corrupt.
        staged
            .persist(destination)
            .context("Could not store verified offline runtime")?;
        Ok(())
    })
    .await?
}
