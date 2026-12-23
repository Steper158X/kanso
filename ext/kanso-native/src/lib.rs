//! Kanso's Rust (an nshm of the app's own): `SecureStore`, the server
//! passwords in the platform's credential store, through the keyring crates:
//! Windows' Credential Manager, the Secret Service on Linux (GNOME Keyring,
//! KWallet), the Keychain on macOS, the protected data store on iOS, and on
//! Android SharedPreferences encrypted with a key of the Android Keystore
//! (nsh's Android host sets up `ndk-context`, which that store reads).
//!
//! Headless runs (`nsh test`) get a fake in its place: an in-memory store, so
//! tests never touch this machine's credentials.

use std::{
    collections::HashMap,
    sync::{Arc, Mutex, Once, OnceLock},
};

use keyring_core::{Entry, Error};

mod colors;
mod discord;
mod downloads;
mod equalizer;
mod folders;
mod media;
use nsh_core::{JsonValue, fake::Fake, prelude::*};

/// Decoded covers kept in memory, in bytes (nsh's own limit is up to 256 MB).
/// Covers on screen always stay; the others are read again from the disk cache.
const DECODED_IMAGES: usize = 32 << 20;
/// Image files kept in memory as they were read, in bytes (nsh's own limit is 32 MB).
const ENCODED_IMAGES: usize = 4 << 20;

/// What `kanso-native` exports to TSX.
#[native_module("kanso-native")]
fn native(registry: &mut Registry) {
    nsh_core::image::budget().set_limit(DECODED_IMAGES);
    nsh_core::image::loader::loader().set_encoded_limit(ENCODED_IMAGES);
    registry.module::<SecureStore>().fake(FAKE_NAME, Arc::new(FakeStore));
    registry.module::<media::MediaControls>().fake(media::FAKE_NAME, Arc::new(media::FakeMedia));
    registry.module::<discord::DiscordPresence>().fake(discord::FAKE_NAME, Arc::new(discord::FakeDiscord));
    registry.module::<equalizer::Equalizer>().fake(equalizer::FAKE_NAME, Arc::new(equalizer::FakeEqualizer));
    registry.module::<colors::CoverColors>();
    registry.module::<downloads::DownloadFiles>();
    registry.module::<folders::Folders>().fake(folders::FAKE_NAME, Arc::new(folders::FakeFolders));
}

const FAKE_NAME: &str = "kanso-native/secure-store";

/// The fake's secrets, when a headless run installed it.
static MEMORY: OnceLock<Mutex<Option<HashMap<String, String>>>> = OnceLock::new();

fn memory() -> std::sync::MutexGuard<'static, Option<HashMap<String, String>>> {
    MEMORY
        .get_or_init(|| Mutex::new(None))
        .lock()
        .unwrap_or_else(|e| e.into_inner())
}

struct FakeStore;

impl Fake for FakeStore {
    fn install(&self) {
        *memory() = Some(HashMap::new());
    }

    fn call(&self, method: &str, _args: &[JsonValue]) -> Result<JsonValue, String> {
        match method {
            "count" => Ok(JsonValue::from(memory().as_ref().map_or(0, |m| m.len()) as u64)),
            _ => Err(format!("no method {method}")),
        }
    }
}

/// Picks the platform's store, once.
fn init_store() -> Result<(), String> {
    static INIT: Once = Once::new();
    static FAILED: OnceLock<String> = OnceLock::new();
    INIT.call_once(|| {
        let result: Result<(), Error> = (|| {
            #[cfg(target_os = "windows")]
            keyring_core::set_default_store(windows_native_keyring_store::Store::new()?);
            #[cfg(target_os = "linux")]
            keyring_core::set_default_store(zbus_secret_service_keyring_store::Store::new()?);
            #[cfg(target_os = "macos")]
            keyring_core::set_default_store(apple_native_keyring_store::keychain::Store::new()?);
            #[cfg(target_os = "ios")]
            keyring_core::set_default_store(apple_native_keyring_store::protected::Store::new()?);
            #[cfg(target_os = "android")]
            keyring_core::set_default_store(android_native_keyring_store::Store::new()?);
            Ok(())
        })();
        if let Err(error) = result {
            log::warn!("secure store unavailable: {error}");
            let _ = FAILED.set(error.to_string());
        }
    });
    match FAILED.get() {
        Some(error) => Err(error.clone()),
        None => Ok(()),
    }
}

fn key(service: &str, account: &str) -> String {
    format!("{service}\u{0}{account}")
}

fn unavailable(message: String) -> JsError {
    JsError::Error(format!("secure store unavailable: {message}")).with_code("ERR_SECURE_STORE")
}

fn entry(service: &str, account: &str) -> Result<Entry, JsError> {
    init_store().map_err(unavailable)?;
    Entry::new(service, account).map_err(|e| unavailable(e.to_string()))
}

/// Runs `f` on a blocking thread: the platform stores may wait on a
/// daemon (the Secret Service) or the disk.
async fn off_thread<R: Send + 'static>(
    f: impl FnOnce() -> Result<R, JsError> + Send + 'static,
) -> Result<R, JsError> {
    blocking(f)
        .await
        .map_err(|e| JsError::Error(format!("secure store task failed: {e}")))?
}

/// Secrets in the platform's credential store, by service and account.
#[module]
pub struct SecureStore;

#[module]
impl SecureStore {
    /// Whether this platform has a credential store the app can use.
    pub async fn available() -> bool {
        if memory().is_some() {
            return true;
        }
        off_thread(|| Ok(init_store().is_ok())).await.unwrap_or(false)
    }

    /// The secret of `account` in `service`, `null` when none is saved.
    pub async fn get(service: String, account: String) -> Result<Option<String>, JsError> {
        if let Some(map) = memory().as_ref() {
            return Ok(map.get(&key(&service, &account)).cloned());
        }
        off_thread(move || match entry(&service, &account)?.get_password() {
            Ok(secret) => Ok(Some(secret)),
            Err(Error::NoEntry) => Ok(None),
            Err(e) => Err(unavailable(e.to_string())),
        })
        .await
    }

    /// Saves `secret` for `account` in `service`, replacing one saved.
    pub async fn set(service: String, account: String, secret: String) -> Result<(), JsError> {
        if let Some(map) = memory().as_mut() {
            map.insert(key(&service, &account), secret);
            return Ok(());
        }
        off_thread(move || {
            entry(&service, &account)?
                .set_password(&secret)
                .map_err(|e| unavailable(e.to_string()))
        })
        .await
    }

    /// Deletes the secret of `account` in `service`; none saved is fine.
    pub async fn delete(service: String, account: String) -> Result<(), JsError> {
        if let Some(map) = memory().as_mut() {
            map.remove(&key(&service, &account));
            return Ok(());
        }
        off_thread(move || match entry(&service, &account)?.delete_credential() {
            Ok(()) | Err(Error::NoEntry) => Ok(()),
            Err(e) => Err(unavailable(e.to_string())),
        })
        .await
    }
}


#[cfg(test)]
mod tests {
    use super::*;

    /// Talks to this machine's real credential store:
    /// `cargo test -- --ignored` in `ext/kanso-native`.
    #[test]
    #[ignore]
    fn round_trips_through_the_platform_store() {
        init_store().expect("a credential store");
        let service = "Kanso test";
        let account = format!("probe-{}", std::process::id());
        let entry = Entry::new(service, &account).unwrap();
        entry.set_password("s3cret ✓").unwrap();
        assert_eq!(Entry::new(service, &account).unwrap().get_password().unwrap(), "s3cret ✓");
        entry.delete_credential().unwrap();
        assert!(matches!(entry.get_password(), Err(Error::NoEntry)));
    }
}
