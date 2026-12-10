use std::{
    io::{self, Write},
    path::{Component, Path, PathBuf},
    sync::{
        Arc, Mutex,
        atomic::{AtomicU64, Ordering},
    },
};

use cap_std::{
    ambient_authority,
    fs::{Dir, File, OpenOptions},
};
use nsh_core::{
    access::native_files,
    element::{JsHost, JsIn, JsOwned, Later, PropError, System, TsTypes},
    prelude::*,
};

const WRITE_LIMIT: usize = 256 * 1024;

pub(crate) struct Chunk(Vec<u8>);

impl JsValue for Chunk {
    fn ts_type(_: &mut TsTypes) -> String {
        "Uint8Array".into()
    }

    fn from_js(value: JsIn<'_>) -> Result<Self, PropError> {
        let oversized = || PropError("download chunk exceeds 256 KiB".into());
        if value
            .field("byteLength")?
            .get()
            .as_number()
            .is_some_and(|len| len > WRITE_LIMIT as f64)
        {
            return Err(oversized());
        }
        let bytes = value
            .as_bytes()
            .ok_or_else(|| value.expected("a Uint8Array"))?;
        if bytes.len() > WRITE_LIMIT {
            return Err(oversized());
        }
        Ok(Self(bytes))
    }

    fn to_js<'a>(&self, host: &'a dyn JsHost) -> Result<JsOwned<'a>, PropError> {
        self.0.to_js(host)
    }
}

/// The only path the writer accepts is one named track in a granted folder.
#[module]
pub struct DownloadFiles;

#[module]
impl DownloadFiles {
    /// Opens a temporary file beside the final track in an existing server folder.
    pub fn start(
        folder: String,
        server: String,
        filename: String,
        sys: System,
    ) -> Result<Later<DownloadWriter>, JsError> {
        let denied = || {
            JsError::Error("download folder is not writable".into()).with_code("ERR_ACCESS_DENIED")
        };
        let folder = Path::new(&folder);
        if !native_files(sys.os)
            || !folder.is_absolute()
            || folder.components().any(|part| part == Component::ParentDir)
            || !safe_name(&server)
            || !safe_name(&filename)
        {
            return Err(denied());
        }
        let resolve = |raw: &String| {
            sys.paths
                .resolve_root(raw, sys.data_dir.as_deref().unwrap_or(Path::new("")))
                .ok()
        };
        let declared = sys
            .access
            .declared
            .fs
            .write
            .iter()
            .filter_map(resolve)
            .find(|root| folder.starts_with(root))
            .ok_or_else(denied)?;
        let root = if let Some(host) = &sys.access.granted {
            let granted = host
                .fs
                .write
                .iter()
                .filter_map(resolve)
                .find(|root| folder.starts_with(root))
                .ok_or_else(denied)?;
            if granted.starts_with(&declared) {
                granted
            } else {
                declared
            }
        } else {
            declared
        };
        let relative = folder
            .strip_prefix(&root)
            .map_err(|_| denied())?
            .join(server);
        Ok(Later::new(async move {
            let pending = run_io(move || Pending::open(&root, &relative, filename)).await?;
            Ok::<_, JsError>(DownloadWriter {
                pending: Arc::new(Mutex::new(Some(pending))),
            })
        }))
    }
}

fn safe_name(value: &str) -> bool {
    !value.is_empty()
        && value != "."
        && value != ".."
        && value
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || b"._-".contains(&byte))
}

async fn run_io<T: Send + 'static>(
    f: impl FnOnce() -> io::Result<T> + Send + 'static,
) -> Result<T, JsError> {
    blocking(f)
        .await
        .map_err(|_| JsError::Error("download file task failed".into()))?
        .map_err(|error| JsError::Error(format!("download file: {error}")))
}

/// A pending track, discarded unless committed.
#[class]
pub struct DownloadWriter {
    pending: Arc<Mutex<Option<Pending>>>,
}

#[class]
impl DownloadWriter {
    /// Appends up to 256 KiB. Await the write before passing another chunk.
    pub fn append(&self, chunk: Chunk) -> Later<()> {
        let pending = self.pending.clone();
        Later::new(run_io(move || {
            let mut pending = pending.lock().unwrap_or_else(|error| error.into_inner());
            let pending = pending
                .as_mut()
                .ok_or_else(|| io::Error::other("download is closed"))?;
            pending
                .file
                .as_mut()
                .expect("open download")
                .write_all(&chunk.0)
        }))
    }

    /// Closes the temporary file and publishes it with one same-directory rename.
    pub fn commit(&self) -> Later<()> {
        let pending = self.pending.clone();
        Later::new(run_io(move || {
            let pending = pending
                .lock()
                .unwrap_or_else(|error| error.into_inner())
                .take();
            pending
                .ok_or_else(|| io::Error::other("download is closed"))?
                .commit()
        }))
    }

    /// Discards an uncommitted temporary file.
    pub fn abort(&self) -> Later<()> {
        let pending = self.pending.clone();
        Later::new(run_io(move || {
            let pending = pending
                .lock()
                .unwrap_or_else(|error| error.into_inner())
                .take();
            if let Some(mut pending) = pending {
                pending.remove()?;
            }
            Ok(())
        }))
    }
}

struct Pending {
    dir: Dir,
    temp: PathBuf,
    filename: String,
    file: Option<File>,
    published: bool,
}

impl Pending {
    fn open(root: &Path, relative: &Path, filename: String) -> io::Result<Self> {
        static NEXT: AtomicU64 = AtomicU64::new(0);
        let dir = Dir::open_ambient_dir(root, ambient_authority())?.open_dir(relative)?;
        loop {
            let temp = PathBuf::from(format!(
                ".kanso-{}-{}.part",
                std::process::id(),
                NEXT.fetch_add(1, Ordering::Relaxed)
            ));
            match dir.open_with(&temp, OpenOptions::new().write(true).create_new(true)) {
                Ok(file) => {
                    return Ok(Self {
                        dir,
                        temp,
                        filename,
                        file: Some(file),
                        published: false,
                    });
                }
                Err(error) if error.kind() == io::ErrorKind::AlreadyExists => continue,
                Err(error) => return Err(error),
            }
        }
    }

    fn commit(mut self) -> io::Result<()> {
        drop(self.file.take());
        self.dir.rename(&self.temp, &self.dir, &self.filename)?;
        self.published = true;
        Ok(())
    }

    fn remove(&mut self) -> io::Result<()> {
        drop(self.file.take());
        if self.published {
            return Ok(());
        }
        self.dir.remove_file(&self.temp)?;
        self.published = true;
        Ok(())
    }
}

impl Drop for Pending {
    fn drop(&mut self) {
        let _ = self.remove();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn publishes_exact_bytes_and_cleans_partial_files() -> io::Result<()> {
        let root = std::env::temp_dir();
        let relative = PathBuf::from(format!("kanso-writer-test-{}", std::process::id()));
        let folder = root.join(&relative);
        std::fs::create_dir(&folder)?;
        let result = (|| {
            let name = "song.flac";
            let output = folder.join(name);
            let mut pending = Pending::open(&root, &relative, name.into())?;
            let data: Vec<u8> = (0..WRITE_LIMIT).map(|index| (index % 251) as u8).collect();
            for _ in 0..36 {
                pending.file.as_mut().unwrap().write_all(&data)?;
            }
            pending.file.as_mut().unwrap().write_all(&[0, 127, 255])?;
            assert!(!output.exists());
            pending.commit()?;
            let bytes = std::fs::read(output)?;
            assert_eq!(bytes.len(), 9 * 1024 * 1024 + 3);
            assert!(
                bytes[..bytes.len() - 3]
                    .chunks_exact(WRITE_LIMIT)
                    .all(|part| part == data)
            );
            assert_eq!(&bytes[bytes.len() - 3..], &[0, 127, 255]);

            let mut cancelled = Pending::open(&root, &relative, "aborted.flac".into())?;
            cancelled.file.as_mut().unwrap().write_all(&data)?;
            cancelled.remove()?;
            assert_eq!(std::fs::read_dir(&folder)?.count(), 1);

            // A directory in the destination makes publication fail on every platform.
            std::fs::create_dir(folder.join("blocked.flac"))?;
            let blocked = Pending::open(&root, &relative, "blocked.flac".into())?;
            assert!(blocked.commit().is_err());
            assert_eq!(std::fs::read_dir(&folder)?.count(), 2);
            Ok(())
        })();
        let cleanup = std::fs::remove_dir_all(folder);
        result.and(cleanup)
    }
}
