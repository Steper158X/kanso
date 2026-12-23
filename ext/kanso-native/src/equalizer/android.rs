//! Android: `KansoEqualizer` (`android/java`, in `android/libs/kanso-media.jar`),
//! the device's own equalizer on each player's audio session. On the UI
//! thread, for a surface (`run_on_main_thread`).

use std::sync::{Mutex, OnceLock};

use nsh::{
    jni::{
        JNIEnv,
        objects::{GlobalRef, JClass, JFloatArray, JObject, JValue},
    },
    with_env,
};

use super::{EqualizerInfo, dsp};

const CLASS: &str = "io.github.steper158x.kanso.KansoEqualizer";

/// The device's bands, once known.
static BANDS: Mutex<Vec<f64>> = Mutex::new(Vec::new());

fn class(env: &mut JNIEnv<'_>) -> nsh::jni::errors::Result<GlobalRef> {
    static FOUND: OnceLock<GlobalRef> = OnceLock::new();
    if let Some(class) = FOUND.get() {
        return Ok(class.clone());
    }
    let class = crate::media::android::load_class(env, CLASS)?;
    let class = env.new_global_ref(class)?;
    Ok(FOUND.get_or_init(|| class).clone())
}

/// Calls `f` with the class and a view of the app (null when there is none).
fn call<R>(f: impl FnOnce(&mut JNIEnv<'_>, &JClass<'_>, &JObject<'_>) -> nsh::jni::errors::Result<R>) -> Option<R> {
    let result = with_env(|env| {
        let class = class(env)?;
        let view = nsh::native_view(env, nsh_core::ROOT_ID)?;
        let none = JObject::null();
        f(env, class.as_obj().into(), view.as_ref().map_or(&none, |view| view.as_obj()))
    });
    result.map_err(|error| log::warn!("equalizer: {error}")).ok()
}

pub(super) fn info() -> Option<EqualizerInfo> {
    let values = call(|env, class, view| {
        let array = env
            .call_static_method(class, "info", "(Landroid/view/View;)[F", &[JValue::Object(view)])?
            .l()?;
        if array.is_null() {
            return Ok(Vec::new());
        }
        let array = JFloatArray::from(array);
        let mut values = vec![0f32; env.get_array_length(&array)? as usize];
        env.get_float_array_region(&array, 0, &mut values)?;
        Ok(values)
    })?;
    let [min, max, bands @ ..] = values.as_slice() else { return None };
    let bands: Vec<f64> = bands.iter().map(|band| f64::from(*band)).collect();
    *BANDS.lock().unwrap_or_else(|e| e.into_inner()) = bands.clone();
    Some(EqualizerInfo { bands, min: f64::from(*min), max: f64::from(*max) })
}

/// The dB of volume to leave for the boosts.
pub(super) fn set(enabled: bool, gains: &[f64]) -> f64 {
    let values: Vec<f32> = gains.iter().map(|gain| if gain.is_finite() { *gain as f32 } else { 0.0 }).collect();
    call(|env, class, view| {
        let array = env.new_float_array(values.len() as i32)?;
        env.set_float_array_region(&array, 0, &values)?;
        env.call_static_method(
            class,
            "set",
            "(Landroid/view/View;Z[F)V",
            &[JValue::Object(view), JValue::Bool(enabled as u8), JValue::Object(&array)],
        )?;
        Ok(())
    });
    if !enabled {
        return 0.0;
    }
    dsp::headroom(&BANDS.lock().unwrap_or_else(|e| e.into_inner()), gains)
}

pub(super) fn attach() {
    call(|env, class, view| {
        env.call_static_method(class, "attach", "(Landroid/view/View;)V", &[JValue::Object(view)])?;
        Ok(())
    });
}
