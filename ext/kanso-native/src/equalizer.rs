//! `Equalizer`: ten bands (the device's own on Android) over what nsh's
//! `AudioPlayer` plays, inside the platform's player, so streams, downloads
//! and radio all go through it and seeking and background playback stay the
//! platform's.
//!
//! - Windows: an effect of every Media Foundation media engine (`windows.rs`).
//! - Linux: the audio filter of every GStreamer `playbin` (`linux.rs`).
//! - Android: an `android.media.audiofx.Equalizer` on the player's audio
//!   session (`android.rs`).
//! - Elsewhere, or when one of those cannot be set up: [`Equalizer::info`]
//!   is `null` and the app shows no equalizer.
//!
//! Windows and Linux filter with `dsp.rs`, which keeps boosts from clipping.
//! On Android the app lowers the player's volume by what [`Equalizer::set`]
//! returns.
//!
//! Headless runs get a fake (`kanso-native/equalizer`).

use std::sync::{
    Mutex, MutexGuard, OnceLock,
    atomic::{AtomicU64, Ordering},
};

use nsh_core::{JsonValue, fake::Fake, prelude::*};

// Android takes only the headroom: its own equalizer filters.
#[cfg_attr(target_os = "android", allow(dead_code))]
mod dsp;

#[cfg(target_os = "android")]
mod android;
#[cfg(target_os = "linux")]
mod linux;
#[cfg(target_os = "windows")]
mod windows;

pub(crate) const FAKE_NAME: &str = "kanso-native/equalizer";

/// The equalizer this device has.
#[derive(Debug, Clone, Default, PartialEq, JsObject)]
pub struct EqualizerInfo {
    /// The centers of its bands, in Hz.
    pub bands: Vec<f64>,
    /// The lowest gain of a band, in dB.
    pub min: f64,
    /// The highest gain of a band, in dB.
    pub max: f64,
}

/// The curve every stream moves to, in dB a band (all 0 while off): read by
/// the audio threads without a lock.
#[cfg_attr(not(any(windows, target_os = "linux")), allow(dead_code))]
static CURVE: [AtomicU64; dsp::BANDS] = [const { AtomicU64::new(0) }; dsp::BANDS];

#[cfg_attr(not(any(windows, target_os = "linux")), allow(dead_code))]
fn curve() -> [f64; dsp::BANDS] {
    std::array::from_fn(|i| f64::from_bits(CURVE[i].load(Ordering::Relaxed)))
}

#[cfg_attr(not(any(windows, target_os = "linux")), allow(dead_code))]
fn set_curve(enabled: bool, gains: &[f64]) {
    for (i, slot) in CURVE.iter().enumerate() {
        let gain = gains.get(i).copied().filter(|gain| enabled && gain.is_finite()).unwrap_or(0.0);
        slot.store(gain.to_bits(), Ordering::Relaxed);
    }
}

#[cfg_attr(not(any(windows, target_os = "linux", test)), allow(dead_code))]
fn own_bands() -> EqualizerInfo {
    EqualizerInfo { bands: dsp::FREQUENCIES.to_vec(), min: -dsp::MAX_GAIN, max: dsp::MAX_GAIN }
}

// ------------------------------------------------------------------ fake

#[derive(Default)]
struct FakeState {
    installed: bool,
    info: Option<EqualizerInfo>,
    enabled: bool,
    gains: Vec<f64>,
    attached: u32,
}

fn fake() -> MutexGuard<'static, FakeState> {
    static FAKE: OnceLock<Mutex<FakeState>> = OnceLock::new();
    FAKE.get_or_init(Default::default).lock().unwrap_or_else(|e| e.into_inner())
}

pub(crate) struct FakeEqualizer;

impl Fake for FakeEqualizer {
    fn install(&self) {
        *fake() = FakeState {
            installed: true,
            info: Some(EqualizerInfo {
                bands: dsp::FREQUENCIES.to_vec(),
                min: -dsp::MAX_GAIN,
                max: dsp::MAX_GAIN,
            }),
            ..Default::default()
        };
    }

    fn call(&self, method: &str, args: &[JsonValue]) -> Result<JsonValue, String> {
        match method {
            // What the audio goes through.
            "state" => {
                let fake = fake();
                Ok(serde_json::json!({
                    "enabled": fake.enabled,
                    "gains": fake.gains,
                    "attached": fake.attached,
                }))
            }
            // Another device: `device([bands], min, max)`, or `device()` for
            // one without an equalizer.
            "device" => {
                let bands = args.first().and_then(|v| v.as_array());
                fake().info = bands.map(|bands| EqualizerInfo {
                    bands: bands.iter().filter_map(|v| v.as_f64()).collect(),
                    min: args.get(1).and_then(|v| v.as_f64()).unwrap_or(-15.0),
                    max: args.get(2).and_then(|v| v.as_f64()).unwrap_or(15.0),
                });
                Ok(JsonValue::Null)
            }
            _ => Err(format!("no method {method}")),
        }
    }
}

// ---------------------------------------------------------------- module

/// The equalizer over everything the app plays.
#[module]
pub struct Equalizer;

#[module]
impl Equalizer {
    /// Sets the equalizer up and says what it has, `null` without one. Call
    /// it before the first song plays: only players made after it have one.
    pub async fn info() -> Option<EqualizerInfo> {
        {
            let fake = fake();
            if fake.installed {
                return fake.info.clone();
            }
        }
        #[cfg(target_os = "windows")]
        {
            run_on_main_thread(windows::install).await.unwrap_or(false).then(own_bands)
        }
        #[cfg(target_os = "linux")]
        {
            blocking(linux::install).await.unwrap_or(false).then(own_bands)
        }
        #[cfg(target_os = "android")]
        {
            run_on_main_thread(android::info).await.unwrap_or(None)
        }
        #[cfg(not(any(target_os = "windows", target_os = "linux", target_os = "android")))]
        {
            None
        }
    }

    /// Moves what plays to a gain in dB for each band, or to the untouched
    /// sound when not `enabled`. Returns how much of the volume the app must
    /// leave so that boosts do not clip, in dB: 0 where the equalizer does
    /// that itself.
    pub async fn set(enabled: bool, gains: Vec<f64>) -> f64 {
        {
            let mut fake = fake();
            if fake.installed {
                fake.enabled = enabled;
                fake.gains = gains;
                return 0.0;
            }
        }
        #[cfg(target_os = "android")]
        {
            run_on_main_thread(move || android::set(enabled, &gains)).await.unwrap_or(0.0)
        }
        #[cfg(not(target_os = "android"))]
        {
            set_curve(enabled, &gains);
            0.0
        }
    }

    /// Tells the equalizer that a player starts. Android attaches to it; the
    /// others have been in the player since it was made.
    pub async fn attach() {
        {
            let mut fake = fake();
            if fake.installed {
                fake.attached += 1;
                return;
            }
        }
        #[cfg(target_os = "android")]
        let _ = run_on_main_thread(android::attach).await;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Tests that change the one curve take turns.
    pub(super) static CURVE_TEST: Mutex<()> = Mutex::new(());

    #[test]
    fn the_curve_is_flat_while_off() {
        let _curve = CURVE_TEST.lock().unwrap_or_else(|e| e.into_inner());
        set_curve(true, &[1.0, f64::NAN, -3.0]);
        assert_eq!(curve()[..4], [1.0, 0.0, -3.0, 0.0]);
        set_curve(false, &[1.0; 10]);
        assert_eq!(curve(), [0.0; dsp::BANDS]);
        assert_eq!(own_bands().bands.len(), dsp::BANDS);
    }
}
