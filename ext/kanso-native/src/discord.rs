//! `DiscordPresence`: the song playing, on the user's Discord profile
//! ("Listening to …"), through the Discord desktop app's local IPC socket (a
//! named pipe on Windows, a Unix socket elsewhere). No SDK and no network:
//! when Discord is not running, `update` resolves `false` and the app goes
//! on. Ported from StepUnder's `src-tauri/src/discord.rs`.
//!
//! The cover is never the server's own: a Subsonic cover URL carries the
//! user's login token, and Discord would show it to everyone who looks at the
//! profile. The app may send a public one instead (`image`), found by album.
//!
//! Only on the desktops (Windows, Linux, macOS); elsewhere it does nothing.
//! Headless runs get a fake (`kanso-native/discord`): a test reads what the
//! app showed (`state`).

use std::sync::{Mutex, OnceLock};

use nsh_core::{JsonValue, fake::Fake, prelude::*};

pub(crate) const FAKE_NAME: &str = "kanso-native/discord";

/// What Discord shows.
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct Presence {
    /// The first line: the song's title, or "Paused".
    pub details: String,
    /// The second line: artist and album.
    pub state: String,
    /// When the song started, in Unix milliseconds, for Discord's progress bar.
    pub start: Option<f64>,
    /// When it ends, in Unix milliseconds.
    pub end: Option<f64>,
    pub paused: bool,
    /// A public `https` URL of the album's cover, shown as the large image.
    pub image: Option<String>,
    /// The album's name, shown when hovering over the image.
    pub album: Option<String>,
}

// ------------------------------------------------------------------ fake

#[derive(Default)]
struct FakeState {
    installed: bool,
    shown: Option<Presence>,
}

fn fake() -> std::sync::MutexGuard<'static, FakeState> {
    static FAKE: OnceLock<Mutex<FakeState>> = OnceLock::new();
    FAKE.get_or_init(Default::default).lock().unwrap_or_else(|e| e.into_inner())
}

pub(crate) struct FakeDiscord;

impl Fake for FakeDiscord {
    fn install(&self) {
        *fake() = FakeState { installed: true, shown: None };
    }

    fn call(&self, method: &str, _args: &[JsonValue]) -> Result<JsonValue, String> {
        match method {
            // What Discord shows: `null` when nothing.
            "state" => Ok(match &fake().shown {
                None => JsonValue::Null,
                Some(p) => serde_json::json!({
                    "details": p.details,
                    "state": p.state,
                    "start": p.start,
                    "end": p.end,
                    "paused": p.paused,
                    "image": p.image,
                    "album": p.album,
                }),
            }),
            _ => Err(format!("no method {method}")),
        }
    }
}

// --------------------------------------------------------------- desktop

#[cfg(any(target_os = "windows", target_os = "linux", target_os = "macos"))]
mod ipc {
    use std::sync::{Mutex, MutexGuard, OnceLock};
    use std::time::{Duration, Instant};

    use discord_rich_presence::activity::{Activity, ActivityType, Assets, StatusDisplayType, Timestamps};
    use discord_rich_presence::{DiscordIpc, DiscordIpcClient};

    use super::Presence;

    /// The Discord application (Developer Portal → Application ID); its name
    /// is what the profile says the user listens to. A public value.
    const CLIENT_ID: &str = "1582820501636644905";

    /// Give Discord time to start before trying its socket again.
    const CONNECT_RETRY: Duration = Duration::from_secs(15);
    /// A live socket can still drop (Discord restarting): retry sooner then.
    const SEND_RETRY: Duration = Duration::from_secs(3);
    /// The pause icon in the cover's corner while paused: the repository's
    /// `assets/discord/paused.png`, by URL, so the Discord application needs
    /// no Art Asset uploaded.
    const PAUSED_ICON: &str = "https://raw.githubusercontent.com/Steper158X/kanso/main/assets/discord/paused.png";
    /// Discord cuts these fields at 128 characters.
    const MAX_TEXT: usize = 128;

    #[derive(Default)]
    struct Inner {
        client: Option<DiscordIpcClient>,
        retry_at: Option<Instant>,
    }

    fn inner() -> MutexGuard<'static, Inner> {
        static INNER: OnceLock<Mutex<Inner>> = OnceLock::new();
        INNER.get_or_init(Default::default).lock().unwrap_or_else(|e| e.into_inner())
    }

    fn connect(inner: &mut Inner) -> bool {
        if inner.client.is_some() {
            return true;
        }
        if inner.retry_at.is_some_and(|at| Instant::now() < at) {
            return false;
        }
        let mut client = DiscordIpcClient::new(CLIENT_ID);
        match client.connect() {
            Ok(()) => {
                inner.client = Some(client);
                inner.retry_at = None;
                true
            }
            Err(_) => {
                inner.retry_at = Some(Instant::now() + CONNECT_RETRY);
                false
            }
        }
    }

    fn clip(value: &str) -> &str {
        match value.char_indices().nth(MAX_TEXT) {
            Some((end, _)) => &value[..end],
            None => value,
        }
    }

    fn activity(p: &Presence) -> Activity<'_> {
        let mut activity = Activity::new()
            .details(clip(&p.details))
            .state(clip(&p.state))
            .activity_type(ActivityType::Listening)
            // The member list shows the song's title rather than the app's
            // name, unless "Paused" took the first line.
            .status_display_type(if p.paused { StatusDisplayType::Name } else { StatusDisplayType::Details });
        if let Some(image) = p.image.as_deref().filter(|url| url.starts_with("https://")) {
            let mut assets = Assets::new().large_image(image);
            if let Some(album) = p.album.as_deref().filter(|a| a.chars().count() >= 2) {
                assets = assets.large_text(clip(album));
            }
            // Only on a cover: without one Discord would show the icon alone.
            if p.paused {
                assets = assets.small_image(PAUSED_ICON);
                if p.details.chars().count() >= 2 {
                    assets = assets.small_text(clip(&p.details));
                }
            }
            activity = activity.assets(assets);
        }
        // A paused song has no progress to show.
        if !p.paused {
            if let (Some(start), Some(end)) = (p.start, p.end) {
                if end > start {
                    activity = activity.timestamps(Timestamps::new().start(start as i64).end(end as i64));
                }
            }
        }
        activity
    }

    /// Sends it even when nothing changed: that is also how a stale socket
    /// (Discord restarted) is noticed and opened again.
    pub(super) fn update(p: &Presence) -> bool {
        let mut inner = inner();
        if !connect(&mut inner) {
            return false;
        }
        let sent = inner.client.as_mut().is_some_and(|c| c.set_activity(activity(p)).is_ok());
        if !sent {
            if let Some(mut client) = inner.client.take() {
                let _ = client.close();
            }
            inner.retry_at = Some(Instant::now() + SEND_RETRY);
        }
        sent
    }

    pub(super) fn clear() {
        if let Some(client) = inner().client.as_mut() {
            let _ = client.clear_activity();
        }
    }
}

/// The song playing, on the user's Discord profile.
#[module]
pub struct DiscordPresence;

#[module]
impl DiscordPresence {
    /// Whether this platform can talk to the Discord desktop app.
    pub fn supported() -> bool {
        fake().installed || cfg!(any(target_os = "windows", target_os = "linux", target_os = "macos"))
    }

    /// Shows `presence`; `false` when Discord is not running (it is tried
    /// again on a later update).
    pub async fn update(presence: Presence) -> bool {
        if fake().installed {
            fake().shown = Some(presence);
            return true;
        }
        #[cfg(any(target_os = "windows", target_os = "linux", target_os = "macos"))]
        {
            // The socket can block: never on the app's thread.
            return blocking(move || ipc::update(&presence)).await.unwrap_or(false);
        }
        #[allow(unreachable_code)]
        {
            let _ = presence;
            false
        }
    }

    /// Takes the song off the profile.
    pub async fn clear() {
        if fake().installed {
            fake().shown = None;
            return;
        }
        #[cfg(any(target_os = "windows", target_os = "linux", target_os = "macos"))]
        let _ = blocking(ipc::clear).await;
    }
}
