//! Android: `KansoMedia` (`android/java`, shipped as `android/libs/kanso-media.jar`),
//! a `MediaSession` with its notification and a foreground service.

use std::sync::OnceLock;

use nsh::{
    jni::{
        JNIEnv,
        objects::{GlobalRef, JObject, JString, JValue},
    },
    proxy::{self, Proxy},
    with_env,
};

use super::{NowPlaying, send};

const CLASS: &str = "io.github.steper158x.kanso.KansoMedia";

struct Session {
    class: GlobalRef,
    /// Kept for as long as the app runs: Java calls it with each command.
    _listener: Proxy,
}

// SAFETY: global references and a proxy handle, usable from any thread.
unsafe impl Send for Session {}
unsafe impl Sync for Session {}

static SESSION: OnceLock<Option<Session>> = OnceLock::new();

/// The app's own class, through its context's class loader (a native
/// thread's `FindClass` sees only the system's classes).
pub(crate) fn load_class<'a>(env: &mut JNIEnv<'a>, name: &str) -> nsh::jni::errors::Result<JObject<'a>> {
    // The context is the host's: not ours to free.
    let context = std::mem::ManuallyDrop::new(unsafe {
        JObject::from_raw(ndk_context::android_context().context().cast())
    });
    let loader = env
        .call_method(&*context, "getClassLoader", "()Ljava/lang/ClassLoader;", &[])?
        .l()?;
    let name = env.new_string(name)?;
    env.call_method(&loader, "loadClass", "(Ljava/lang/String;)Ljava/lang/Class;", &[JValue::Object(&name)])?
        .l()
}

fn session() -> Option<&'static Session> {
    SESSION
        .get_or_init(|| {
            let result = with_env(|env| {
                let context = unsafe { JObject::from_raw(ndk_context::android_context().context().cast()) };
                let class = load_class(env, CLASS)?;
                let listener = proxy::implement(env, &["java.util.function.Consumer"], |env, method, args| {
                    if method == "accept" && !args.is_null() {
                        let value = env.get_object_array_element(args, 0)?;
                        let value = JString::from(value);
                        let command: String = env.get_string(&value)?.into();
                        send(command);
                    }
                    Ok(None)
                })?;
                let class = env.new_global_ref(class)?;
                let class_ref: &nsh::jni::objects::JClass = class.as_obj().into();
                let started = env
                    .call_static_method(
                        class_ref,
                        "start",
                        "(Landroid/content/Context;Ljava/util/function/Consumer;)Z",
                        &[JValue::Object(&context), JValue::Object(listener.as_obj())],
                    )?
                    .z()?;
                // The context is the host's: not ours to free.
                std::mem::forget(context);
                Ok(started.then_some(Session { class, _listener: listener }))
            });
            match result {
                Ok(session) => session,
                Err(error) => {
                    log::warn!("media session unavailable: {error}");
                    None
                }
            }
        })
        .as_ref()
}

pub(super) fn start() -> bool {
    session().is_some()
}

fn call(f: impl FnOnce(&mut JNIEnv<'_>, &nsh::jni::objects::JClass<'_>) -> nsh::jni::errors::Result<()>) {
    let Some(session) = session() else { return };
    if let Err(error) = with_env(|env| f(env, session.class.as_obj().into())) {
        log::warn!("media session: {error}");
    }
}

pub(super) fn show(now: &NowPlaying) {
    call(|env, class| {
        let title = env.new_string(&now.title)?;
        let artist = env.new_string(now.artist.as_deref().unwrap_or(""))?;
        let album = env.new_string(now.album.as_deref().unwrap_or(""))?;
        let cover = match now.cover.as_deref() {
            Some(cover) => JObject::from(env.new_string(cover)?),
            None => JObject::null(),
        };
        env.call_static_method(
            class,
            "show",
            "(Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;JJZ)V",
            &[
                JValue::Object(&title),
                JValue::Object(&artist),
                JValue::Object(&album),
                JValue::Object(&cover),
                JValue::Long(now.duration.unwrap_or(0.0) as i64),
                JValue::Long(now.position.unwrap_or(0.0) as i64),
                JValue::Bool(now.playing as u8),
            ],
        )?;
        Ok(())
    });
}

pub(super) fn clear() {
    call(|env, class| {
        env.call_static_method(class, "clear", "()V", &[])?;
        Ok(())
    });
}
