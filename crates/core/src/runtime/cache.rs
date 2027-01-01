use super::RuntimeManager;
use crate::models::CachedArchive;
use anyhow::{ensure, Context, Result};
use std::{
    collections::HashSet,
    fs::{self, File, Metadata, OpenOptions},
    io,
    path::{Path, PathBuf},
    time::UNIX_EPOCH,
};

fn redirected(metadata: &Metadata) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        // Includes junctions and other reparse points.
        metadata.file_attributes() & 0x400 != 0
    }
    #[cfg(unix)]
    {
        metadata.is_symlink()
    }
}

// Pin downloads for the whole review or removal. Never enumerate arbitrary
// files, follow directory links, or accept a filesystem path from the UI.
struct Cache {
    directory: File,
    path: PathBuf,
}

impl Cache {
    fn open(root: &Path) -> Result<Self> {
        let path = root.join("downloads");
        let mut options = OpenOptions::new();
        options.read(true);
        #[cfg(windows)]
        {
            use std::os::windows::fs::OpenOptionsExt;
            // Open the directory itself and deny rename/delete until we finish.
            options
                .custom_flags(0x0200_0000 | 0x0020_0000)
                .share_mode(3);
        }
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            options.custom_flags(libc::O_DIRECTORY | libc::O_NOFOLLOW);
        }
        let directory = options.open(&path)?;
        let info = directory.metadata()?;
        ensure!(info.is_dir() && !redirected(&info), "Invalid runtime cache");
        Ok(Self { directory, path })
    }

    fn entry(&self, sha256: &str) -> Result<Option<CachedArchive>> {
        let info = match fs::symlink_metadata(self.path.join(sha256)) {
            Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(None),
            Err(e) => return Err(e.into()),
            Ok(info) if !info.is_file() || redirected(&info) => return Ok(None),
            Ok(info) => info,
        };
        Ok(Some(CachedArchive {
            sha256: sha256.to_owned(),
            bytes: info.len(),
            modified: info
                .modified()?
                .duration_since(UNIX_EPOCH)?
                .as_nanos()
                .to_string(),
        }))
    }

    fn remove(&self, sha256: &str) -> io::Result<()> {
        #[cfg(windows)]
        {
            let _guard = &self.directory;
            fs::remove_file(self.path.join(sha256))
        }
        #[cfg(unix)]
        {
            use std::{ffi::CString, os::fd::AsRawFd};
            let name = CString::new(sha256)?;
            // SAFETY: the directory descriptor and NUL-terminated single filename
            // live through unlinkat. Flags 0 cannot remove a directory.
            if unsafe { libc::unlinkat(self.directory.as_raw_fd(), name.as_ptr(), 0) } != 0 {
                return Err(io::Error::last_os_error());
            }
            Ok(())
        }
    }
}

impl RuntimeManager {
    fn cache_inventory(&self, cache: &Cache) -> Result<Vec<CachedArchive>> {
        let mut seen = HashSet::new();
        let mut entries = Vec::new();
        for item in self.offline_artifacts()? {
            if seen.insert(item.sha256.clone()) {
                if let Some(entry) = cache.entry(&item.sha256)? {
                    entries.push(entry);
                }
            }
        }
        Ok(entries)
    }

    pub fn cached_archives(&self) -> Result<Vec<CachedArchive>> {
        let _activity = self.operations.enter()?;
        let _guard = self
            .install_lock
            .try_lock()
            .context("Another runtime operation is in progress")?;
        self.cache_inventory(&Cache::open(&self.root)?)
    }

    pub fn clear_cached_archives(&self, entries: &[CachedArchive]) -> Result<()> {
        let _activity = self.operations.enter()?;
        let _guard = self
            .install_lock
            .try_lock()
            .context("Another runtime operation is in progress")?;
        let cache = Cache::open(&self.root)?;
        let current = self.cache_inventory(&cache)?;
        ensure!(
            !entries.is_empty() && entries.len() <= current.len(),
            "Invalid cache selection"
        );
        let mut seen = HashSet::new();
        // Reject the entire selection before the first unlink if it went stale.
        for entry in entries {
            ensure!(
                seen.insert(&entry.sha256) && current.contains(entry),
                "Cache changed. Review the downloads again."
            );
        }
        for item in current.iter().filter(|item| seen.contains(&item.sha256)) {
            ensure!(
                cache.entry(&item.sha256)?.as_ref() == Some(item),
                "Cache changed. Review the downloads again."
            );
            cache
                .remove(&item.sha256)
                .context("Could not remove a cached archive. Review remaining downloads.")?;
        }
        Ok(())
    }
}
