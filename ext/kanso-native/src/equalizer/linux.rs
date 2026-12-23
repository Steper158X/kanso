//! Linux: the audio filter of every GStreamer `playbin`.
//!
//! nsh plays each song with a `GtkMediaFile`, which GTK plays with a
//! `playbin` of its own. Each `playbin` says so as it opens its source (the
//! `source-setup` signal), and GObject lets a process listen to a signal of
//! every object of a class (an emission hook): there we give it an
//! `audio-filter`, before it decodes anything. The filter is GStreamer's
//! `identity`, which passes everything on, with a probe that filters the
//! buffers in place; while the curve is flat they pass untouched.
//!
//! GStreamer is loaded at run time, as nsh does, so the app builds and starts
//! without it. GTK plays nothing without it either.

use std::{
    ffi::{CStr, c_char, c_int, c_uint, c_ulong, c_void},
    ptr::null_mut,
    sync::{Mutex, OnceLock},
};

use super::{
    curve,
    dsp::{Format, Processor, Sample},
};

type Ptr = *mut c_void;

/// `GST_PAD_PROBE_TYPE_BUFFER`, `GST_PAD_PROBE_OK`, `GST_MAP_READ | GST_MAP_WRITE`.
const PROBE_BUFFER: c_uint = 1 << 4;
const PROBE_OK: c_int = 1;
const MAP_READ_WRITE: c_uint = 1 | 2;

/// `GstPadProbeInfo`.
#[repr(C)]
struct ProbeInfo {
    kind: c_uint,
    id: c_ulong,
    data: Ptr,
    offset: u64,
    size: c_uint,
    reserved: [Ptr; 4],
}

/// `GstMapInfo`.
#[repr(C)]
struct MapInfo {
    memory: Ptr,
    flags: c_uint,
    data: *mut u8,
    size: usize,
    maxsize: usize,
    user_data: [Ptr; 4],
    reserved: [Ptr; 4],
}

type ProbeFn = unsafe extern "C" fn(Ptr, *mut ProbeInfo, Ptr) -> c_int;
type HookFn = unsafe extern "C" fn(Ptr, c_uint, *const c_void, Ptr) -> c_int;
type FreeFn = unsafe extern "C" fn(Ptr);

macro_rules! api {
    ($($lib:literal { $($name:ident: fn($($arg:ty),*) $(-> $ret:ty)?;)* })*) => {
        struct Api {
            $($($name: unsafe extern "C" fn($($arg),*) $(-> $ret)?,)*)*
            _libraries: Vec<libloading::Library>,
        }

        impl Api {
            fn load() -> Result<Api, String> {
                let mut libraries = Vec::new();
                $(
                    // SAFETY: GLib and GStreamer run nothing on load that needs anything of us.
                    let library = unsafe { libloading::Library::new($lib) }.map_err(|e| format!("{}: {e}", $lib))?;
                    $(
                        // SAFETY: the signature is the C declaration's.
                        let $name = *unsafe { library.get(concat!(stringify!($name), "\0").as_bytes()) }
                            .map_err(|e| format!("{}: {e}", stringify!($name)))?;
                    )*
                    libraries.push(library);
                )*
                Ok(Api { $($($name,)*)* _libraries: libraries })
            }
        }
    };
}

api! {
    "libgobject-2.0.so.0" {
        g_signal_lookup: fn(*const c_char, usize) -> c_uint;
        g_signal_add_emission_hook: fn(c_uint, u32, HookFn, Ptr, Option<FreeFn>) -> c_ulong;
        g_value_get_object: fn(*const c_void) -> Ptr;
        g_object_get_data: fn(Ptr, *const c_char) -> Ptr;
        g_object_set_data: fn(Ptr, *const c_char, Ptr);
        g_object_set_property: fn(Ptr, *const c_char, *const c_void);
        g_value_init: fn(Ptr, usize) -> Ptr;
        g_value_set_object: fn(Ptr, Ptr);
        g_value_unset: fn(Ptr);
    }
    "libgstreamer-1.0.so.0" {
        gst_init_check: fn(Ptr, Ptr, Ptr) -> c_int;
        gst_element_factory_make: fn(*const c_char, *const c_char) -> Ptr;
        gst_element_get_type: fn() -> usize;
        gst_element_get_static_pad: fn(Ptr, *const c_char) -> Ptr;
        gst_object_ref_sink: fn(Ptr) -> Ptr;
        gst_object_unref: fn(Ptr);
        gst_pad_add_probe: fn(Ptr, c_uint, ProbeFn, Ptr, Option<FreeFn>) -> c_ulong;
        gst_pad_get_current_caps: fn(Ptr) -> Ptr;
        gst_caps_get_structure: fn(Ptr, c_uint) -> Ptr;
        gst_structure_get_name: fn(Ptr) -> *const c_char;
        gst_structure_get_string: fn(Ptr, *const c_char) -> *const c_char;
        gst_structure_get_int: fn(Ptr, *const c_char, *mut c_int) -> c_int;
        gst_mini_object_make_writable: fn(Ptr) -> Ptr;
        gst_mini_object_unref: fn(Ptr);
        gst_buffer_map: fn(Ptr, *mut MapInfo, c_uint) -> c_int;
        gst_buffer_unmap: fn(Ptr, *mut MapInfo);
    }
}

static API: OnceLock<Result<Api, String>> = OnceLock::new();

fn api() -> Result<&'static Api, &'static str> {
    API.get_or_init(Api::load).as_ref().map_err(String::as_str)
}

/// Puts the equalizer in every player made from now on. Any thread; the first
/// time may take GStreamer a moment to start.
pub(super) fn install() -> bool {
    static INSTALLED: OnceLock<bool> = OnceLock::new();
    *INSTALLED.get_or_init(|| match hook_players() {
        Ok(()) => true,
        Err(error) => {
            log::warn!("equalizer unavailable: {error}");
            false
        }
    })
}

fn hook_players() -> Result<(), String> {
    let api = api()?;
    // SAFETY: GStreamer's documented calls, with NUL-terminated names; what
    // is made here is released here.
    unsafe {
        if (api.gst_init_check)(null_mut(), null_mut(), null_mut()) == 0 {
            return Err("GStreamer did not start".into());
        }
        let filter = make_filter(api).ok_or("GStreamer has no `identity`")?;
        (api.gst_object_unref)(filter);
        let mut hooked = false;
        // Which one GTK uses depends on its GStreamer's version.
        for name in [c"playbin", c"playbin3"] {
            let player = (api.gst_element_factory_make)(name.as_ptr(), std::ptr::null());
            if player.is_null() {
                continue;
            }
            (api.gst_object_ref_sink)(player);
            // An object starts with its class, a class with its type.
            let kind = **player.cast::<*const usize>();
            let signal = (api.g_signal_lookup)(c"source-setup".as_ptr(), kind);
            if signal != 0 {
                hooked |= (api.g_signal_add_emission_hook)(signal, 0, source_setup, null_mut(), None) != 0;
            }
            (api.gst_object_unref)(player);
        }
        if hooked { Ok(()) } else { Err("GStreamer has no `playbin`".into()) }
    }
}

/// A `playbin` opens its source.
unsafe extern "C" fn source_setup(_hint: Ptr, count: c_uint, values: *const c_void, _data: Ptr) -> c_int {
    const DONE: &CStr = c"kanso-equalizer";
    if let Ok(api) = api()
        && count > 0
    {
        // SAFETY: the signal's first value is the player that emits it, alive
        // while it does.
        unsafe {
            let player = (api.g_value_get_object)(values);
            if !player.is_null() && (api.g_object_get_data)(player, DONE.as_ptr()).is_null() {
                (api.g_object_set_data)(player, DONE.as_ptr(), std::ptr::dangling_mut::<u8>().cast());
                if let Some(filter) = make_filter(api) {
                    // A `GValue`: a type and two words.
                    let mut value = [0u64; 3];
                    let value = value.as_mut_ptr().cast::<c_void>();
                    (api.g_value_init)(value, (api.gst_element_get_type)());
                    (api.g_value_set_object)(value, filter);
                    (api.g_object_set_property)(player, c"audio-filter".as_ptr(), value);
                    (api.g_value_unset)(value);
                    (api.gst_object_unref)(filter);
                }
            }
        }
    }
    // Stay for the next one.
    1
}

/// Buffers the equalizer changed.
#[cfg(test)]
static FILTERED: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

/// A stream through one filter.
#[derive(Default)]
struct Stream {
    /// The caps the processor is for, held.
    caps: usize,
    processor: Option<Processor>,
}

impl Drop for Stream {
    fn drop(&mut self) {
        if self.caps != 0
            && let Ok(api) = api()
        {
            // SAFETY: the reference `filter` kept.
            unsafe { (api.gst_mini_object_unref)(self.caps as Ptr) };
        }
    }
}

/// An `identity` whose buffers are filtered; the caller's reference.
unsafe fn make_filter(api: &Api) -> Option<Ptr> {
    unsafe {
        let element = (api.gst_element_factory_make)(c"identity".as_ptr(), std::ptr::null());
        if element.is_null() {
            return None;
        }
        (api.gst_object_ref_sink)(element);
        let pad = (api.gst_element_get_static_pad)(element, c"src".as_ptr());
        if pad.is_null() {
            (api.gst_object_unref)(element);
            return None;
        }
        let stream: Box<Mutex<Stream>> = Box::default();
        (api.gst_pad_add_probe)(pad, PROBE_BUFFER, filter, Box::into_raw(stream).cast(), Some(free_stream));
        (api.gst_object_unref)(pad);
        Some(element)
    }
}

unsafe extern "C" fn free_stream(stream: Ptr) {
    // SAFETY: the box the probe was given, once.
    drop(unsafe { Box::from_raw(stream.cast::<Mutex<Stream>>()) });
}

/// Decoded audio passes.
unsafe extern "C" fn filter(pad: Ptr, info: *mut ProbeInfo, stream: Ptr) -> c_int {
    let Ok(api) = api() else { return PROBE_OK };
    // SAFETY: the probe's own data, alive as long as it is; the buffer in
    // `info` is the probe's to replace.
    unsafe {
        let stream = &*stream.cast::<Mutex<Stream>>();
        let mut stream = stream.lock().unwrap_or_else(|e| e.into_inner());
        let caps = (api.gst_pad_get_current_caps)(pad);
        if caps as usize == stream.caps {
            if !caps.is_null() {
                (api.gst_mini_object_unref)(caps);
            }
        } else {
            if stream.caps != 0 {
                (api.gst_mini_object_unref)(stream.caps as Ptr);
            }
            stream.caps = caps as usize;
            stream.processor = format_of(api, caps).map(|format| {
                let mut processor = Processor::new(format);
                processor.set(curve());
                processor.snap();
                processor
            });
        }
        let Some(processor) = &mut stream.processor else { return PROBE_OK };
        processor.set(curve());
        if processor.idle() || (*info).data.is_null() {
            return PROBE_OK;
        }
        let buffer = (api.gst_mini_object_make_writable)((*info).data);
        (*info).data = buffer;
        let mut map: MapInfo = std::mem::zeroed();
        if (api.gst_buffer_map)(buffer, &mut map, MAP_READ_WRITE) != 0 {
            if !map.data.is_null() {
                processor.process(std::slice::from_raw_parts_mut(map.data, map.size));
                #[cfg(test)]
                FILTERED.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
            }
            (api.gst_buffer_unmap)(buffer, &mut map);
        }
    }
    PROBE_OK
}

/// The format of decoded audio; `None` for anything else.
unsafe fn format_of(api: &Api, caps: Ptr) -> Option<Format> {
    if caps.is_null() {
        return None;
    }
    // SAFETY: live caps; the strings are theirs.
    unsafe {
        let structure = (api.gst_caps_get_structure)(caps, 0);
        if structure.is_null() || CStr::from_ptr((api.gst_structure_get_name)(structure)) != c"audio/x-raw" {
            return None;
        }
        let text = |name: &CStr| {
            let value = (api.gst_structure_get_string)(structure, name.as_ptr());
            (!value.is_null()).then(|| CStr::from_ptr(value).to_string_lossy())
        };
        let number = |name: &CStr| {
            let mut value = 0;
            ((api.gst_structure_get_int)(structure, name.as_ptr(), &mut value) != 0 && value > 0).then_some(value)
        };
        let sample = match text(c"format")?.as_ref() {
            "S16LE" => Sample::S16,
            "S24LE" => Sample::S24,
            "S24_32LE" => Sample::S24In32,
            "S32LE" => Sample::S32,
            "F32LE" => Sample::F32,
            "F64LE" => Sample::F64,
            _ => return None,
        };
        Some(Format {
            sample,
            rate: number(c"rate")? as u32,
            channels: number(c"channels")? as usize,
            planar: text(c"layout").is_some_and(|layout| layout == "non-interleaved"),
        })
    }
}

/// These need GStreamer, and the last one GTK and a display:
/// `xvfb-run cargo test equalizer -- --include-ignored`.
#[cfg(test)]
mod tests {
    use std::{
        path::{Path, PathBuf},
        time::{Duration, Instant},
    };

    use super::super::{set_curve, tests::CURVE_TEST};
    use super::*;

    fn symbol<T: Copy>(library: &str, name: &CStr) -> T {
        // SAFETY: each caller names the C declaration's type; the library stays loaded.
        unsafe {
            let library = Box::leak(Box::new(libloading::Library::new(library).unwrap()));
            *library.get(name.to_bytes_with_nul()).unwrap()
        }
    }

    const GST: &str = "libgstreamer-1.0.so.0";
    const GTK: &str = "libgtk-4.so.1";

    /// A 1 kHz tone at a quarter of full scale, stereo, 16 bits.
    fn wav(path: &Path, seconds: u32) {
        let rate = 44_100u32;
        let size = rate * seconds * 4;
        let mut out = Vec::from(*b"RIFF");
        out.extend((36 + size).to_le_bytes());
        out.extend(*b"WAVEfmt \x10\0\0\0\x01\0\x02\0");
        out.extend(rate.to_le_bytes());
        out.extend((rate * 4).to_le_bytes());
        out.extend(*b"\x04\0\x10\0data");
        out.extend(size.to_le_bytes());
        for i in 0..rate * seconds {
            let v = (f64::from(i) * 1000.0 / f64::from(rate) * std::f64::consts::TAU).sin() * 8192.0;
            out.extend((v as i16).to_le_bytes());
            out.extend((v as i16).to_le_bytes());
        }
        std::fs::write(path, out).unwrap();
    }

    fn folder() -> PathBuf {
        let folder = std::env::temp_dir().join(format!("kanso-equalizer-{}", std::process::id()));
        std::fs::create_dir_all(&folder).unwrap();
        folder
    }

    /// Plays `source` with `player`, as fast as it goes or in real time, and
    /// gives the samples that reached the output.
    fn play(player: &str, source: &Path, real_time: bool, meanwhile: impl FnOnce()) -> Vec<i16> {
        let out = source.with_extension(format!("{player}.raw"));
        let line = format!(
            "{player} uri=file://{} audio-sink=\"identity sync={real_time} ! audioconvert dithering=none ! audio/x-raw,format=S16LE ! filesink location={}\"",
            source.display(),
            out.display(),
        );
        let line = std::ffi::CString::new(line).unwrap();
        // SAFETY: GStreamer's documented calls.
        unsafe {
            let launch: unsafe extern "C" fn(*const c_char, *mut Ptr) -> Ptr = symbol(GST, c"gst_parse_launch");
            let state: unsafe extern "C" fn(Ptr, c_int) -> c_int = symbol(GST, c"gst_element_set_state");
            let bus: unsafe extern "C" fn(Ptr) -> Ptr = symbol(GST, c"gst_element_get_bus");
            let wait: unsafe extern "C" fn(Ptr, u64, c_uint) -> Ptr = symbol(GST, c"gst_bus_timed_pop_filtered");
            let pipeline = launch(line.as_ptr(), null_mut());
            assert!(!pipeline.is_null());
            state(pipeline, 4);
            meanwhile();
            // DIAG
            let kind_name: unsafe extern "C" fn(c_uint) -> *const c_char = symbol(GST, c"gst_message_type_get_name");
            let bus_of = bus(pipeline);
            let begun = Instant::now();
            let mut message = null_mut();
            while begun.elapsed() < Duration::from_secs(8) {
                let next = wait(bus_of, 500_000_000, u32::MAX);
                if next.is_null() { continue; }
                let kind = *next.cast::<u8>().add(64).cast::<c_uint>();
                eprintln!("DIAG {player} {:?} {:?}", begun.elapsed(), CStr::from_ptr(kind_name(kind)));
                if kind & 3 != 0 { message = next; break; }
            }
            assert!(!message.is_null(), "{player} did not end");
            state(pipeline, 1);
            (api().unwrap().gst_object_unref)(pipeline);
        }
        let data = std::fs::read(&out).unwrap();
        assert!(!data.is_empty(), "{player} played nothing");
        data.chunks_exact(2).map(|b| i16::from_le_bytes([b[0], b[1]])).collect()
    }

    fn level(samples: &[i16]) -> f64 {
        let mean = samples.iter().map(|v| f64::from(*v).powi(2)).sum::<f64>() / samples.len() as f64;
        20.0 * (mean.sqrt() * 2f64.sqrt() / 8192.0).log10()
    }

    #[test]
    #[ignore = "needs GStreamer"]
    fn playbin_plays_through_the_equalizer() {
        let _curve = CURVE_TEST.lock().unwrap_or_else(|e| e.into_inner());
        assert!(install());
        let source = folder().join("tone.wav");
        wav(&source, 3);
        let original: Vec<i16> =
            std::fs::read(&source).unwrap()[44..].chunks_exact(2).map(|b| i16::from_le_bytes([b[0], b[1]])).collect();
        for player in ["playbin", "playbin3"] {
            set_curve(false, &[12.0; 10]);
            assert_eq!(play(player, &source, false, || ()), original, "{player} while off");
            set_curve(true, &[-12.0; 10]);
            let cut = level(&play(player, &source, false, || ()));
            assert!(cut < -12.0, "{player}: {cut}");
            // On in the middle of a song.
            set_curve(false, &[]);
            let live = play(player, &source, true, || {
                std::thread::sleep(Duration::from_millis(1200));
                set_curve(true, &[-12.0; 10]);
            });
            assert_eq!(live.len(), original.len(), "{player}: nothing is lost");
            let quarter = live.len() / 6;
            assert_eq!(live[..quarter], original[..quarter]);
            assert!(level(&live[live.len() - quarter..]) < -12.0);
            let steepest = |v: &[i16]| v.windows(3).map(|w| (i32::from(w[2]) - i32::from(w[0])).abs()).max().unwrap();
            assert!(steepest(&live) <= steepest(&original) + 60, "{player} clicks");
            set_curve(false, &[]);
        }
    }

    /// As nsh plays: a `GtkMediaFile`.
    #[test]
    #[ignore = "needs GStreamer, GTK and a display"]
    fn gtk_plays_through_the_equalizer() {
        let _curve = CURVE_TEST.lock().unwrap_or_else(|e| e.into_inner());
        assert!(install());
        let source = folder().join("gtk.wav");
        wav(&source, 3);
        let path = std::ffi::CString::new(source.to_str().unwrap()).unwrap();
        set_curve(true, &[-12.0; 10]);
        FILTERED.store(0, std::sync::atomic::Ordering::Relaxed);
        // SAFETY: GTK's documented calls, on this one thread.
        unsafe {
            let init: unsafe extern "C" fn() -> c_int = symbol(GTK, c"gtk_init_check");
            let file: unsafe extern "C" fn(*const c_char) -> Ptr = symbol(GTK, c"gtk_media_file_new_for_filename");
            let start: unsafe extern "C" fn(Ptr) = symbol(GTK, c"gtk_media_stream_play");
            let at: unsafe extern "C" fn(Ptr) -> i64 = symbol(GTK, c"gtk_media_stream_get_timestamp");
            let ended: unsafe extern "C" fn(Ptr) -> c_int = symbol(GTK, c"gtk_media_stream_get_ended");
            let turn: unsafe extern "C" fn(Ptr, c_int) -> c_int = symbol("libglib-2.0.so.0", c"g_main_context_iteration");
            assert_ne!(init(), 0, "a display");
            let stream = file(path.as_ptr());
            start(stream);
            let begun = Instant::now();
            while begun.elapsed() < Duration::from_secs(10) && at(stream) < 1_000_000 {
                turn(null_mut(), 0);
                std::thread::sleep(Duration::from_millis(5));
            }
            assert!(at(stream) >= 1_000_000, "it plays: {} µs", at(stream));
            // To its end, where nsh goes on to the next song.
            while begun.elapsed() < Duration::from_secs(20) && ended(stream) == 0 {
                turn(null_mut(), 0);
                std::thread::sleep(Duration::from_millis(5));
            }
            assert_ne!(ended(stream), 0, "it ends");
        }
        set_curve(false, &[]);
        assert!(FILTERED.load(std::sync::atomic::Ordering::Relaxed) > 0, "nothing went through the filter");
    }
}
