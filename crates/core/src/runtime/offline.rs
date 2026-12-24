use super::{RuntimeManager, ARCH, MAX_DOWNLOAD, PLATFORM};
use crate::models::{event, OfflineStatus, RuntimeArtifact};
use anyhow::{ensure, Context, Result};
use sha2::{Digest, Sha256};
use std::{
    collections::BTreeMap,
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
    pub async fn inspect_offline(
        &self,
        folder: PathBuf,
        operation: &str,
    ) -> Result<BTreeMap<String, OfflineStatus>> {
        let activity = self.operations.begin(operation)?;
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
