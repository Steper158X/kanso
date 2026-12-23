//! `MediaControls`: what plays, shown by the system (the lock screen, the
//! notification shade, Windows' media flyout, a Linux desktop's player
//! applet), and the commands the user gives there or with media keys.
//!
//! The app tells it what plays with [`MediaControls::update`] and reads the
//! commands one at a time with [`MediaControls::command`], a Promise that
//! resolves with the next one (`"play"`, `"pause"`, `"toggle"`, `"next"`,
//! `"previous"`, `"stop"`, `"seek:<ms>"`).
//!
//! - Windows: the System Media Transport Controls, through souvlaki, on a
//!   hidden window of a thread of its own.
//! - Linux: MPRIS over D-Bus (zbus), through souvlaki.
//! - Android: a `MediaSession` with a media notification, kept by a
//!   foreground service of the media playback type so the music goes on
//!   with the app in the background (`android/java`, shipped as a jar).
//! - Elsewhere: nothing shows; commands never come.
//!
//! Headless runs get a fake (`kanso-native/media`): a test reads what the
//! app showed (`state`) and gives commands (`press`).

use std::sync::{Arc, Mutex, OnceLock};

use nsh_core::{JsonValue, fake::Fake, prelude::*};
use tokio::sync::{Mutex as AsyncMutex, mpsc};

pub(crate) const FAKE_NAME: &str = "kanso-native/media";

/// What plays, as the app tells the system.
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct NowPlaying {
    pub title: String,
    pub artist: Option<String>,
    pub album: Option<String>,
    /// An `http(s):` or `file:` URL of the cover.
    pub cover: Option<String>,
    /// Its length in milliseconds.
    pub duration: Option<f64>,
    /// Where it is, in milliseconds.
    pub position: Option<f64>,
    pub playing: bool,
}

struct Commands {
    tx: mpsc::UnboundedSender<String>,
    rx: AsyncMutex<mpsc::UnboundedReceiver<String>>,
}

fn commands() -> &'static Commands {
    static COMMANDS: OnceLock<Commands> = OnceLock::new();
    COMMANDS.get_or_init(|| {
        let (tx, rx) = mpsc::unbounded_channel();
        Commands { tx, rx: AsyncMutex::new(rx) }
    })
}

/// Hands a command from the system to the app.
pub(crate) fn send(command: impl Into<String>) {
    let _ = commands().tx.send(command.into());
}

// ------------------------------------------------------------------ fake

#[derive(Default)]
struct FakeState {
    installed: bool,
    shown: Option<NowPlaying>,
}

fn fake() -> std::sync::MutexGuard<'static, FakeState> {
    static FAKE: OnceLock<Mutex<FakeState>> = OnceLock::new();
    FAKE.get_or_init(Default::default).lock().unwrap_or_else(|e| e.into_inner())
}

pub(crate) struct FakeMedia;

impl Fake for FakeMedia {
    fn install(&self) {
        *fake() = FakeState { installed: true, shown: None };
    }

    fn call(&self, method: &str, args: &[JsonValue]) -> Result<JsonValue, String> {
        match method {
            // What the system shows: `null` when nothing.
            "state" => Ok(match &fake().shown {
                None => JsonValue::Null,
                Some(now) => serde_json::json!({
                    "title": now.title,
                    "artist": now.artist,
                    "album": now.album,
                    "cover": now.cover,
                    "duration": now.duration,
                    "position": now.position,
                    "playing": now.playing,
                }),
            }),
            // The user presses a control: `press("next")`.
            "press" => {
                let command = args.first().and_then(|v| v.as_str()).ok_or("press(command)")?;
                send(command);
                Ok(JsonValue::Null)
            }
            _ => Err(format!("no method {method}")),
        }
    }
}

// --------------------------------------------------------------- backends

#[cfg(any(target_os = "windows", target_os = "linux"))]
mod desktop {
    use std::{sync::mpsc, thread, time::Duration};

    use souvlaki::{
        MediaControlEvent, MediaControls, MediaMetadata, MediaPlayback, MediaPosition, PlatformConfig,
        SeekDirection,
    };

    use super::{NowPlaying, send};

    pub(super) enum Message {
        Show(NowPlaying),
        Clear,
    }

    /// The controls' thread: souvlaki's controls are not `Send`, and on
    /// Windows they belong to a window whose messages this thread pumps.
    pub(super) fn start() -> Option<mpsc::Sender<Message>> {
        let (tx, rx) = mpsc::channel::<Message>();
        let (ready_tx, ready_rx) = mpsc::channel::<bool>();
        thread::Builder::new()
            .name("kanso-media".into())
            .spawn(move || {
                #[cfg(target_os = "windows")]
                let hwnd = match super::win::hidden_window() {
                    Some(hwnd) => Some(hwnd),
                    None => {
                        let _ = ready_tx.send(false);
                        return;
                    }
                };
                #[cfg(not(target_os = "windows"))]
                let hwnd = None;
                let config = PlatformConfig { display_name: "Kanso", dbus_name: "kanso", hwnd };
                let mut controls = match MediaControls::new(config) {
                    Ok(controls) => controls,
                    Err(error) => {
                        log::warn!("media controls unavailable: {error:?}");
                        let _ = ready_tx.send(false);
                        return;
                    }
                };
                if let Err(error) = controls.attach(|event| match event {
                    MediaControlEvent::Play => send("play"),
                    MediaControlEvent::Pause => send("pause"),
                    MediaControlEvent::Toggle => send("toggle"),
                    MediaControlEvent::Next => send("next"),
                    MediaControlEvent::Previous => send("previous"),
                    MediaControlEvent::Stop => send("stop"),
                    MediaControlEvent::SetPosition(MediaPosition(at)) => {
                        send(format!("seek:{}", at.as_millis()))
                    }
                    MediaControlEvent::Seek(SeekDirection::Forward) => send("seekBy:10000"),
                    MediaControlEvent::Seek(SeekDirection::Backward) => send("seekBy:-10000"),
                    MediaControlEvent::SeekBy(direction, by) => {
                        let ms = by.as_millis() as i64;
                        send(format!(
                            "seekBy:{}",
                            if matches!(direction, SeekDirection::Forward) { ms } else { -ms }
                        ))
                    }
                    MediaControlEvent::Raise => send("raise"),
                    _ => {}
                }) {
                    log::warn!("media controls unavailable: {error:?}");
                    let _ = ready_tx.send(false);
                    return;
                }
                let _ = ready_tx.send(true);
                loop {
                    #[cfg(target_os = "windows")]
                    super::win::pump();
                    match rx.recv_timeout(Duration::from_millis(50)) {
                        Ok(Message::Show(now)) => {
                            let _ = controls.set_metadata(MediaMetadata {
                                title: Some(&now.title),
                                artist: now.artist.as_deref(),
                                album: now.album.as_deref(),
                                cover_url: now.cover.as_deref(),
                                duration: now.duration.map(|ms| Duration::from_millis(ms.max(0.0) as u64)),
                            });
                            let progress =
                                now.position.map(|ms| MediaPosition(Duration::from_millis(ms.max(0.0) as u64)));
                            let _ = controls.set_playback(if now.playing {
                                MediaPlayback::Playing { progress }
                            } else {
                                MediaPlayback::Paused { progress }
                            });
                        }
                        Ok(Message::Clear) => {
                            let _ = controls.set_playback(MediaPlayback::Stopped);
                        }
                        Err(mpsc::RecvTimeoutError::Timeout) => {}
                        Err(mpsc::RecvTimeoutError::Disconnected) => break,
                    }
                }
            })
            .ok()?;
        ready_rx.recv().unwrap_or(false).then_some(tx)
    }
}

#[cfg(target_os = "windows")]
mod win {
    use std::{ffi::c_void, ptr::null_mut};

    use windows_sys::Win32::{
        Foundation::{HWND, LPARAM, LRESULT, WPARAM},
        System::LibraryLoader::GetModuleHandleW,
        UI::WindowsAndMessaging::{
            CreateWindowExW, DefWindowProcW, DispatchMessageW, MSG, PM_REMOVE, PeekMessageW,
            RegisterClassW, TranslateMessage, WNDCLASSW, WS_OVERLAPPEDWINDOW,
        },
    };

    unsafe extern "system" fn proc(hwnd: HWND, msg: u32, w: WPARAM, l: LPARAM) -> LRESULT {
        unsafe { DefWindowProcW(hwnd, msg, w, l) }
    }

    /// A window never shown, for the media controls to belong to.
    pub(super) fn hidden_window() -> Option<*mut c_void> {
        let name: Vec<u16> = "KansoMediaControls\0".encode_utf16().collect();
        unsafe {
            let instance = GetModuleHandleW(null_mut());
            let class = WNDCLASSW {
                lpfnWndProc: Some(proc),
                hInstance: instance,
                lpszClassName: name.as_ptr(),
                ..std::mem::zeroed()
            };
            RegisterClassW(&class);
            let hwnd = CreateWindowExW(
                0,
                name.as_ptr(),
                name.as_ptr(),
                WS_OVERLAPPEDWINDOW,
                0,
                0,
                0,
                0,
                null_mut(),
                null_mut(),
                instance,
                null_mut(),
            );
            (!hwnd.is_null()).then_some(hwnd as *mut c_void)
        }
    }

    pub(super) fn pump() {
        unsafe {
            let mut msg: MSG = std::mem::zeroed();
            while PeekMessageW(&mut msg, null_mut(), 0, 0, PM_REMOVE) != 0 {
                TranslateMessage(&msg);
                DispatchMessageW(&msg);
            }
        }
    }
}

#[cfg(target_os = "android")]
pub(crate) mod android;

enum Backend {
    #[cfg(any(target_os = "windows", target_os = "linux"))]
    Desktop(std::sync::mpsc::Sender<desktop::Message>),
    #[cfg(target_os = "android")]
    Android,
    None,
}

fn backend() -> &'static Mutex<Option<Arc<Backend>>> {
    static BACKEND: OnceLock<Mutex<Option<Arc<Backend>>>> = OnceLock::new();
    BACKEND.get_or_init(|| Mutex::new(None))
}

fn current() -> Arc<Backend> {
    let mut slot = backend().lock().unwrap_or_else(|e| e.into_inner());
    slot.get_or_insert_with(|| {
        #[cfg(any(target_os = "windows", target_os = "linux"))]
        if let Some(tx) = desktop::start() {
            return Arc::new(Backend::Desktop(tx));
        }
        #[cfg(target_os = "android")]
        if android::start() {
            return Arc::new(Backend::Android);
        }
        Arc::new(Backend::None)
    })
    .clone()
}

/// The system's media controls: what plays, and the user's commands.
#[module]
pub struct MediaControls;

#[module]
impl MediaControls {
    /// Whether the system shows media controls here.
    pub async fn available() -> bool {
        if fake().installed {
            return true;
        }
        blocking(|| !matches!(*current(), Backend::None)).await.unwrap_or(false)
    }

    /// Shows `now` as what plays (and whether it plays).
    pub async fn update(now: NowPlaying) {
        if fake().installed {
            fake().shown = Some(now);
            return;
        }
        let _ = blocking(move || match &*current() {
            #[cfg(any(target_os = "windows", target_os = "linux"))]
            Backend::Desktop(tx) => {
                let _ = tx.send(desktop::Message::Show(now));
            }
            #[cfg(target_os = "android")]
            Backend::Android => android::show(&now),
            Backend::None => {}
        })
        .await;
    }

    /// Takes the controls away: nothing plays.
    pub async fn clear() {
        if fake().installed {
            fake().shown = None;
            return;
        }
        let _ = blocking(|| match &*current() {
            #[cfg(any(target_os = "windows", target_os = "linux"))]
            Backend::Desktop(tx) => {
                let _ = tx.send(desktop::Message::Clear);
            }
            #[cfg(target_os = "android")]
            Backend::Android => android::clear(),
            Backend::None => {}
        })
        .await;
    }

    /// The next command the user gives: `"play"`, `"pause"`, `"toggle"`,
    /// `"next"`, `"previous"`, `"stop"`, `"seek:<ms>"`, `"seekBy:<ms>"`.
    pub async fn command() -> String {
        let mut rx = commands().rx.lock().await;
        rx.recv().await.unwrap_or_default()
    }
}

#[cfg(all(test, any(target_os = "windows", target_os = "linux")))]
mod tests {
    use super::*;

    /// Shows a song in this machine's real media controls for a moment:
    /// `cargo test -- --ignored` in `ext/kanso-native`.
    #[test]
    #[ignore]
    fn shows_in_the_system_controls() {
        let tx = desktop::start().expect("media controls");
        tx.send(desktop::Message::Show(NowPlaying {
            title: "Kanso test".into(),
            artist: Some("Kanso".into()),
            duration: Some(60_000.0),
            position: Some(1_000.0),
            playing: true,
            ..Default::default()
        }))
        .unwrap();
        std::thread::sleep(std::time::Duration::from_millis(1500));
        tx.send(desktop::Message::Clear).unwrap();
        std::thread::sleep(std::time::Duration::from_millis(300));
    }
}
