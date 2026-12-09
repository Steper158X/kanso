//! `Folders`: what NSH has no API for around the download folder: the
//! system's folder picker (`pick`, desktops only) and the space of the drive
//! a folder is on (`space`, every platform).
//!
//! Headless runs get a fake (`kanso-native/folders`): a test sets what the
//! picker returns (`setPick`) and the drive's space (`setSpace`).

use std::sync::{Mutex, OnceLock};

use nsh_core::{JsonValue, fake::Fake, prelude::*};

pub(crate) const FAKE_NAME: &str = "kanso-native/folders";

/// The space of the drive a folder is on, in bytes.
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct DriveSpace {
    /// What the app can still write there.
    pub free: f64,
    /// The drive's size.
    pub total: f64,
}

// ------------------------------------------------------------------ fake

#[derive(Default)]
struct FakeState {
    installed: bool,
    pick: Option<String>,
    space: Option<DriveSpace>,
    opened: Option<String>,
}

fn fake() -> std::sync::MutexGuard<'static, FakeState> {
    static FAKE: OnceLock<Mutex<FakeState>> = OnceLock::new();
    FAKE.get_or_init(Default::default).lock().unwrap_or_else(|e| e.into_inner())
}

pub(crate) struct FakeFolders;

impl Fake for FakeFolders {
    fn install(&self) {
        *fake() = FakeState {
            installed: true,
            pick: None,
            space: Some(DriveSpace { free: 50e9, total: 200e9 }),
            opened: None,
        };
    }

    fn call(&self, method: &str, args: &[JsonValue]) -> Result<JsonValue, String> {
        match method {
            // The folder the next `pick` returns: `setPick("D:/Music")`, or `null` for a cancel.
            "setPick" => {
                fake().pick = args.first().and_then(|v| v.as_str()).map(str::to_owned);
                Ok(JsonValue::Null)
            }
            // `setSpace(free, total)`, or no arguments for a drive it cannot read.
            "setSpace" => {
                let n = |i: usize| args.get(i).and_then(|v| v.as_f64());
                fake().space = n(0).zip(n(1)).map(|(free, total)| DriveSpace { free, total });
                Ok(JsonValue::Null)
            }
            // The folder `open` last showed: `null` when none.
            "opened" => Ok(fake().opened.clone().map(JsonValue::from).unwrap_or(JsonValue::Null)),
            _ => Err(format!("no method {method}")),
        }
    }
}

// --------------------------------------------------------------- module

/// The download folder's picker and drive.
#[module]
pub struct Folders;

#[module]
impl Folders {
    /// Whether `pick` shows a picker here (the desktops).
    pub fn can_pick() -> bool {
        fake().installed || cfg!(any(target_os = "windows", target_os = "linux", target_os = "macos"))
    }

    /// Asks the user for a folder, starting in `start` when it exists; `null` when they cancel.
    pub async fn pick(title: String, start: Option<String>) -> Option<String> {
        if fake().installed {
            return fake().pick.clone();
        }
        #[cfg(any(target_os = "windows", target_os = "linux", target_os = "macos"))]
        {
            let picked = rfd::AsyncFileDialog::new()
                .set_title(title)
                .set_directory(start.filter(|dir| std::path::Path::new(dir).is_dir()).unwrap_or_default())
                .pick_folder()
                .await;
            return picked.map(|folder| folder.path().to_string_lossy().into_owned());
        }
        #[allow(unreachable_code)]
        {
            let _ = (title, start);
            None
        }
    }

    /// Shows `path` in the system's file manager (the desktops), creating it when missing; `false` when it cannot.
    pub async fn open(path: String) -> bool {
        if fake().installed {
            fake().opened = Some(path);
            return true;
        }
        #[cfg(any(target_os = "windows", target_os = "linux", target_os = "macos"))]
        {
            return blocking(move || {
                let _ = std::fs::create_dir_all(&path);
                #[cfg(target_os = "windows")]
                let program = "explorer";
                #[cfg(target_os = "macos")]
                let program = "open";
                #[cfg(target_os = "linux")]
                let program = "xdg-open";
                // Explorer takes backslashes only.
                #[cfg(target_os = "windows")]
                let path = path.replace('/', "\\");
                std::process::Command::new(program).arg(path).spawn().is_ok()
            })
            .await
            .unwrap_or(false);
        }
        #[allow(unreachable_code)]
        {
            let _ = path;
            false
        }
    }

    /// The space of the drive `path` is on, from its nearest existing folder; `null` when unknown.
    pub async fn space(path: String) -> Option<DriveSpace> {
        if fake().installed {
            return fake().space.clone();
        }
        blocking(move || {
            let mut dir = std::path::PathBuf::from(path);
            while !dir.exists() {
                if !dir.pop() {
                    return None;
                }
            }
            let free = fs4::available_space(&dir).ok()?;
            let total = fs4::total_space(&dir).ok()?;
            Some(DriveSpace { free: free as f64, total: total as f64 })
        })
        .await
        .ok()
        .flatten()
    }
}

#[cfg(test)]
mod tests {
    /// The drive of a folder that does not exist yet is read from its nearest existing parent.
    #[test]
    fn reads_the_space_of_the_drive() {
        let missing = std::env::temp_dir().join("kanso-test-missing").join("deeper");
        let mut dir = missing.clone();
        while !dir.exists() {
            assert!(dir.pop());
        }
        let free = fs4::available_space(&dir).unwrap();
        let total = fs4::total_space(&dir).unwrap();
        assert!(total > 0 && free <= total, "free {free} of {total}");
    }
}
