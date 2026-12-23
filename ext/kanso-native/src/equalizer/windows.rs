//! Windows: an audio effect in every Media Foundation media engine.
//!
//! nsh plays each song on an `IMFMediaEngine` of its own and keeps it to
//! itself, but gets it from COM: a class object this process registers for
//! the media engine's factory is the one `CoCreateInstance` then uses. Ours
//! makes the system's engine and inserts [`Effect`] in it
//! (`IMFMediaEngineEx::InsertAudioEffect`) before nsh gives it a source. The
//! effect is optional to the engine: a stream it cannot be part of plays
//! without it.
//!
//! The effect takes the decoder's own format and works in place, so while the
//! curve is flat the samples pass through as they are. It gives them back in
//! short pieces, each filtered only when asked for: the player keeps a few
//! samples ready, and an MP3's of half a second each would make a change
//! audible only seconds later.

use std::{
    cell::Cell,
    mem::ManuallyDrop,
    sync::{Mutex, MutexGuard},
};

use windows::Win32::{
    Foundation::{CLASS_E_NOAGGREGATION, E_INVALIDARG, E_NOTIMPL, E_POINTER},
    Media::MediaFoundation::*,
    System::Com::{
        CLSCTX_INPROC_SERVER, CoCreateInstance, CoRegisterClassObject, IClassFactory, IClassFactory_Impl,
        REGCLS_MULTIPLEUSE,
    },
};
use windows_core::{BOOL, GUID, IUnknown, Interface, Ref, Result, implement};

use super::{
    curve,
    dsp::{Format, Processor, Sample},
};

/// Puts the equalizer in every audio player made from now on. On the thread
/// that makes them: the registration is its apartment's.
pub(super) fn install() -> bool {
    thread_local!(static INSTALLED: Cell<bool> = const { Cell::new(false) });
    if INSTALLED.get() {
        return true;
    }
    match register() {
        Ok(()) => {
            INSTALLED.set(true);
            true
        }
        Err(error) => {
            log::warn!("equalizer unavailable: {error}");
            false
        }
    }
}

fn register() -> Result<()> {
    // SAFETY: COM calls on a thread COM is initialized on (nsh's UI thread);
    // the registration and Media Foundation stay for the process's life.
    unsafe {
        MFStartup(MF_VERSION, MFSTARTUP_FULL)?;
        let system: IMFMediaEngineClassFactory =
            CoCreateInstance(&CLSID_MFMediaEngineClassFactory, None, CLSCTX_INPROC_SERVER)?;
        let ours: IMFMediaEngineClassFactory = Factory { system }.into();
        let class: IClassFactory = Class { factory: ours.clone() }.into();
        CoRegisterClassObject(&CLSID_MFMediaEngineClassFactory, &class, CLSCTX_INPROC_SERVER, REGCLS_MULTIPLEUSE)?;
        let made: IMFMediaEngineClassFactory =
            CoCreateInstance(&CLSID_MFMediaEngineClassFactory, None, CLSCTX_INPROC_SERVER)?;
        if made.as_raw() != ours.as_raw() {
            return Err(windows_core::Error::new(E_NOTIMPL, "the player's factory was not replaced"));
        }
    }
    Ok(())
}

/// The class object: always the one factory.
#[implement(IClassFactory)]
struct Class {
    factory: IMFMediaEngineClassFactory,
}

impl IClassFactory_Impl for Class_Impl {
    fn CreateInstance(&self, outer: Ref<IUnknown>, iid: *const GUID, object: *mut *mut core::ffi::c_void) -> Result<()> {
        if !outer.is_null() {
            return Err(CLASS_E_NOAGGREGATION.into());
        }
        // SAFETY: COM's out pointer and interface id.
        unsafe { self.factory.query(iid, object).ok() }
    }

    fn LockServer(&self, _lock: BOOL) -> Result<()> {
        Ok(())
    }
}

/// The system's factory, with the effect in the audio engines it makes.
#[implement(IMFMediaEngineClassFactory)]
struct Factory {
    system: IMFMediaEngineClassFactory,
}

impl IMFMediaEngineClassFactory_Impl for Factory_Impl {
    fn CreateInstance(&self, flags: u32, attributes: Ref<IMFAttributes>) -> Result<IMFMediaEngine> {
        // SAFETY: what the caller passed, on to the system's factory.
        let engine = unsafe { self.system.CreateInstance(flags, attributes.as_ref())? };
        if flags & MF_MEDIA_ENGINE_AUDIOONLY.0 as u32 != 0 {
            let effect: IMFTransform = Effect::default().into();
            // SAFETY: calls on the engine just made.
            let inserted = engine
                .cast::<IMFMediaEngineEx>()
                .and_then(|engine| unsafe { engine.InsertAudioEffect(&effect, true) });
            if let Err(error) = inserted {
                log::warn!("a song plays without the equalizer: {error}");
            }
        }
        Ok(engine)
    }

    fn CreateTimeRange(&self) -> Result<IMFMediaTimeRange> {
        // SAFETY: as above.
        unsafe { self.system.CreateTimeRange() }
    }

    fn CreateError(&self) -> Result<IMFMediaError> {
        // SAFETY: as above.
        unsafe { self.system.CreateError() }
    }
}

/// The effect: a Media Foundation transform with one input and one output of
/// the same type, giving back the samples it was given in pieces.
#[derive(Default)]
#[implement(IMFTransform)]
struct Effect {
    stream: Mutex<Stream>,
}

#[derive(Default)]
struct Stream {
    input: Option<IMFMediaType>,
    output: Option<IMFMediaType>,
    processor: Option<Processor>,
    /// Taken in and not all given back yet.
    pending: Option<Pending>,
}

/// The most given back at once, in pieces a second: 50 ms. The player keeps
/// 0.4 s ready whatever their length, so a change is heard that much later.
const PIECES: u32 = 20;

/// A sample taken in, given back piece by piece.
struct Pending {
    sample: IMFSample,
    buffer: IMFMediaBuffer,
    length: u32,
    given: u32,
}

impl Pending {
    fn new(sample: &IMFSample) -> Result<Self> {
        // SAFETY: calls on a live sample.
        let (buffer, length) = unsafe {
            let buffer = sample.ConvertToContiguousBuffer()?;
            let length = buffer.GetCurrentLength()?;
            (buffer, length)
        };
        Ok(Pending { sample: sample.clone(), buffer, length, given: 0 })
    }

    fn done(&self) -> bool {
        self.given >= self.length
    }

    /// The next piece, over the same memory, at its own time.
    fn next(&mut self, format: Format) -> Result<IMFSample> {
        let frame = (format.sample.bytes() * format.channels) as u32;
        let piece = (format.rate / PIECES).max(1) * frame;
        let start = self.given;
        // What is left goes along when it is short, and whatever is no whole frame.
        let length = if self.length - start < piece * 2 { self.length - start } else { piece };
        self.given += length;
        let ticks = |bytes: u32| i64::from(bytes / frame) * 10_000_000 / i64::from(format.rate);
        // SAFETY: calls on live objects; the piece lies within the buffer.
        unsafe {
            let sample = MFCreateSample()?;
            if start == 0 {
                self.sample.CopyAllItems(&sample)?;
            }
            sample.SetSampleFlags(self.sample.GetSampleFlags()?)?;
            if let Ok(time) = self.sample.GetSampleTime() {
                sample.SetSampleTime(time + ticks(start))?;
            }
            sample.SetSampleDuration(ticks(start + length) - ticks(start))?;
            sample.AddBuffer(&MFCreateMediaBufferWrapper(&self.buffer, start, length)?)?;
            Ok(sample)
        }
    }
}

/// The formats taken, the most exact first when the source can choose.
const FORMATS: [(GUID, u32); 5] = [
    (MFAudioFormat_Float, 32),
    (MFAudioFormat_PCM, 32),
    (MFAudioFormat_PCM, 24),
    (MFAudioFormat_PCM, 16),
    (MFAudioFormat_Float, 64),
];

fn format_of(kind: &IMFMediaType) -> Option<Format> {
    // SAFETY: calls on a live media type.
    unsafe {
        if kind.GetGUID(&MF_MT_MAJOR_TYPE).ok()? != MFMediaType_Audio {
            return None;
        }
        let bits = kind.GetUINT32(&MF_MT_AUDIO_BITS_PER_SAMPLE).ok()?;
        let subtype = kind.GetGUID(&MF_MT_SUBTYPE).ok()?;
        let sample = match bits {
            32 if subtype == MFAudioFormat_Float => Sample::F32,
            64 if subtype == MFAudioFormat_Float => Sample::F64,
            16 if subtype == MFAudioFormat_PCM => Sample::S16,
            24 if subtype == MFAudioFormat_PCM => Sample::S24,
            32 if subtype == MFAudioFormat_PCM => Sample::S32,
            _ => return None,
        };
        let rate = kind.GetUINT32(&MF_MT_AUDIO_SAMPLES_PER_SECOND).ok()?;
        let channels = kind.GetUINT32(&MF_MT_AUDIO_NUM_CHANNELS).ok()? as usize;
        (rate > 0 && (1..=32).contains(&channels)).then_some(Format { sample, rate, channels, planar: false })
    }
}

fn check_stream(id: u32) -> Result<()> {
    if id == 0 { Ok(()) } else { Err(MF_E_INVALIDSTREAMNUMBER.into()) }
}

impl Effect {
    fn stream(&self) -> MutexGuard<'_, Stream> {
        self.stream.lock().unwrap_or_else(|e| e.into_inner())
    }
}

/// Filters a sample's bytes in place.
fn filter(processor: &mut Processor, sample: &IMFSample) -> Result<()> {
    processor.set(curve());
    if processor.idle() {
        return Ok(());
    }
    // SAFETY: calls on a live sample; the bytes are used only while locked.
    unsafe {
        let buffer = sample.ConvertToContiguousBuffer()?;
        let (mut data, mut length) = (std::ptr::null_mut(), 0);
        buffer.Lock(&mut data, None, Some(&mut length))?;
        if !data.is_null() {
            processor.process(std::slice::from_raw_parts_mut(data, length as usize));
        }
        buffer.Unlock()
    }
}

impl IMFTransform_Impl for Effect_Impl {
    fn GetStreamLimits(&self, in_min: *mut u32, in_max: *mut u32, out_min: *mut u32, out_max: *mut u32) -> Result<()> {
        for count in [in_min, in_max, out_min, out_max] {
            // SAFETY: the caller's out pointers.
            unsafe { count.as_mut().ok_or(E_POINTER).map(|count| *count = 1)? };
        }
        Ok(())
    }

    fn GetStreamCount(&self, inputs: *mut u32, outputs: *mut u32) -> Result<()> {
        for count in [inputs, outputs] {
            // SAFETY: the caller's out pointers.
            unsafe { count.as_mut().ok_or(E_POINTER).map(|count| *count = 1)? };
        }
        Ok(())
    }

    fn GetStreamIDs(&self, _: u32, _: *mut u32, _: u32, _: *mut u32) -> Result<()> {
        // The streams are number 0.
        Err(E_NOTIMPL.into())
    }

    fn GetInputStreamInfo(&self, id: u32, info: *mut MFT_INPUT_STREAM_INFO) -> Result<()> {
        check_stream(id)?;
        let flags = MFT_INPUT_STREAM_WHOLE_SAMPLES.0 | MFT_INPUT_STREAM_PROCESSES_IN_PLACE.0;
        // SAFETY: the caller's out pointer.
        let info = unsafe { info.as_mut().ok_or(E_POINTER)? };
        *info = MFT_INPUT_STREAM_INFO { dwFlags: flags as u32, ..Default::default() };
        Ok(())
    }

    fn GetOutputStreamInfo(&self, id: u32) -> Result<MFT_OUTPUT_STREAM_INFO> {
        check_stream(id)?;
        let flags = MFT_OUTPUT_STREAM_WHOLE_SAMPLES.0 | MFT_OUTPUT_STREAM_PROVIDES_SAMPLES.0;
        Ok(MFT_OUTPUT_STREAM_INFO { dwFlags: flags as u32, ..Default::default() })
    }

    fn GetAttributes(&self) -> Result<IMFAttributes> {
        Err(E_NOTIMPL.into())
    }

    fn GetInputStreamAttributes(&self, _: u32) -> Result<IMFAttributes> {
        Err(E_NOTIMPL.into())
    }

    fn GetOutputStreamAttributes(&self, _: u32) -> Result<IMFAttributes> {
        Err(E_NOTIMPL.into())
    }

    fn DeleteInputStream(&self, _: u32) -> Result<()> {
        Err(E_NOTIMPL.into())
    }

    fn AddInputStreams(&self, _: u32, _: *const u32) -> Result<()> {
        Err(E_NOTIMPL.into())
    }

    fn GetInputAvailableType(&self, id: u32, index: u32) -> Result<IMFMediaType> {
        check_stream(id)?;
        if let Some(output) = &self.stream().output {
            return if index == 0 { Ok(output.clone()) } else { Err(MF_E_NO_MORE_TYPES.into()) };
        }
        let (subtype, bits) = FORMATS.get(index as usize).ok_or(MF_E_NO_MORE_TYPES)?;
        // SAFETY: calls on a new media type.
        unsafe {
            let kind = MFCreateMediaType()?;
            kind.SetGUID(&MF_MT_MAJOR_TYPE, &MFMediaType_Audio)?;
            kind.SetGUID(&MF_MT_SUBTYPE, subtype)?;
            kind.SetUINT32(&MF_MT_AUDIO_BITS_PER_SAMPLE, *bits)?;
            Ok(kind)
        }
    }

    fn GetOutputAvailableType(&self, id: u32, index: u32) -> Result<IMFMediaType> {
        check_stream(id)?;
        let input = self.stream().input.clone().ok_or(MF_E_TRANSFORM_TYPE_NOT_SET)?;
        if index == 0 { Ok(input) } else { Err(MF_E_NO_MORE_TYPES.into()) }
    }

    fn SetInputType(&self, id: u32, kind: Ref<IMFMediaType>, flags: u32) -> Result<()> {
        check_stream(id)?;
        let mut stream = self.stream();
        if stream.pending.is_some() {
            return Err(MF_E_TRANSFORM_CANNOT_CHANGE_MEDIATYPE_WHILE_PROCESSING.into());
        }
        let test = flags & MFT_SET_TYPE_TEST_ONLY.0 as u32 != 0;
        let Some(kind) = kind.as_ref() else {
            if !test {
                *stream = Stream::default();
            }
            return Ok(());
        };
        let format = format_of(kind).ok_or(MF_E_INVALIDMEDIATYPE)?;
        if test {
            return Ok(());
        }
        // The output is the input: another one waits for its own to be set.
        if stream.output.as_ref().and_then(format_of).is_some_and(|output| output != format) {
            stream.output = None;
        }
        let mut processor = Processor::new(format);
        processor.set(curve());
        processor.snap();
        stream.input = Some(kind.clone());
        stream.processor = Some(processor);
        Ok(())
    }

    fn SetOutputType(&self, id: u32, kind: Ref<IMFMediaType>, flags: u32) -> Result<()> {
        check_stream(id)?;
        let mut stream = self.stream();
        let test = flags & MFT_SET_TYPE_TEST_ONLY.0 as u32 != 0;
        let Some(kind) = kind.as_ref() else {
            if !test {
                stream.output = None;
            }
            return Ok(());
        };
        let input = stream.input.as_ref().ok_or(MF_E_TRANSFORM_TYPE_NOT_SET)?;
        if format_of(kind).is_none() || format_of(kind) != format_of(input) {
            return Err(MF_E_INVALIDMEDIATYPE.into());
        }
        if !test {
            stream.output = Some(kind.clone());
        }
        Ok(())
    }

    fn GetInputCurrentType(&self, id: u32) -> Result<IMFMediaType> {
        check_stream(id)?;
        self.stream().input.clone().ok_or(MF_E_TRANSFORM_TYPE_NOT_SET.into())
    }

    fn GetOutputCurrentType(&self, id: u32) -> Result<IMFMediaType> {
        check_stream(id)?;
        self.stream().output.clone().ok_or(MF_E_TRANSFORM_TYPE_NOT_SET.into())
    }

    fn GetInputStatus(&self, id: u32) -> Result<u32> {
        check_stream(id)?;
        Ok(if self.stream().pending.is_none() { MFT_INPUT_STATUS_ACCEPT_DATA.0 as u32 } else { 0 })
    }

    fn GetOutputStatus(&self) -> Result<u32> {
        Ok(if self.stream().pending.is_some() { MFT_OUTPUT_STATUS_SAMPLE_READY.0 as u32 } else { 0 })
    }

    fn SetOutputBounds(&self, _: i64, _: i64) -> Result<()> {
        Err(E_NOTIMPL.into())
    }

    fn ProcessEvent(&self, _: u32, _: Ref<IMFMediaEvent>) -> Result<()> {
        Err(E_NOTIMPL.into())
    }

    fn ProcessMessage(&self, message: MFT_MESSAGE_TYPE, _: usize) -> Result<()> {
        if message == MFT_MESSAGE_COMMAND_FLUSH {
            let mut stream = self.stream();
            stream.pending = None;
            if let Some(processor) = &mut stream.processor {
                processor.flush();
            }
        }
        Ok(())
    }

    fn ProcessInput(&self, id: u32, sample: Ref<IMFSample>, flags: u32) -> Result<()> {
        check_stream(id)?;
        let sample = sample.ok()?;
        if flags != 0 {
            return Err(E_INVALIDARG.into());
        }
        let mut stream = self.stream();
        if stream.output.is_none() || stream.processor.is_none() {
            return Err(MF_E_TRANSFORM_TYPE_NOT_SET.into());
        }
        if stream.pending.is_some() {
            return Err(MF_E_NOTACCEPTING.into());
        }
        stream.pending = Some(Pending::new(sample)?).filter(|pending| !pending.done());
        Ok(())
    }

    fn ProcessOutput(&self, flags: u32, count: u32, outputs: *mut MFT_OUTPUT_DATA_BUFFER, status: *mut u32) -> Result<()> {
        if flags != 0 || count != 1 {
            return Err(E_INVALIDARG.into());
        }
        // SAFETY: the caller's array of one, and its out pointer.
        let (output, status) = unsafe { (outputs.as_mut().ok_or(E_POINTER)?, status.as_mut().ok_or(E_POINTER)?) };
        *status = 0;
        let mut stream = self.stream();
        let Stream { processor: Some(processor), pending, .. } = &mut *stream else {
            return Err(MF_E_TRANSFORM_TYPE_NOT_SET.into());
        };
        let next = pending.as_mut().ok_or(MF_E_TRANSFORM_NEED_MORE_INPUT)?;
        let sample = next.next(processor.format())?;
        if next.done() {
            *pending = None;
        }
        #[cfg(test)]
        let before = tests::bytes(&sample);
        filter(processor, &sample)?;
        #[cfg(test)]
        tests::played(processor.format(), &before, &sample);
        // The caller passes none: the output stream provides its samples.
        output.pSample = ManuallyDrop::new(Some(sample));
        output.dwStatus = 0;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::super::{set_curve, tests::CURVE_TEST};
    use super::*;
    use windows::Win32::System::Com::{COINIT_APARTMENTTHREADED, CoInitializeEx};

    fn start() {
        // SAFETY: COM and Media Foundation for this test's thread.
        unsafe {
            let _ = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
            MFStartup(MF_VERSION, MFSTARTUP_FULL).unwrap();
        }
    }

    fn media_type(subtype: GUID, bits: u32) -> IMFMediaType {
        // SAFETY: calls on a new media type.
        unsafe {
            let kind = MFCreateMediaType().unwrap();
            kind.SetGUID(&MF_MT_MAJOR_TYPE, &MFMediaType_Audio).unwrap();
            kind.SetGUID(&MF_MT_SUBTYPE, &subtype).unwrap();
            for (key, value) in [
                (MF_MT_AUDIO_BITS_PER_SAMPLE, bits),
                (MF_MT_AUDIO_NUM_CHANNELS, 2),
                (MF_MT_AUDIO_SAMPLES_PER_SECOND, 44_100),
                (MF_MT_AUDIO_BLOCK_ALIGNMENT, bits / 4),
                (MF_MT_AUDIO_AVG_BYTES_PER_SECOND, 44_100 * bits / 4),
            ] {
                kind.SetUINT32(&key, value).unwrap();
            }
            kind
        }
    }

    fn sample(bytes: &[u8]) -> IMFSample {
        // SAFETY: a new buffer as long as `bytes`.
        unsafe {
            let buffer = MFCreateMemoryBuffer(bytes.len() as u32).unwrap();
            let mut data = std::ptr::null_mut();
            buffer.Lock(&mut data, None, None).unwrap();
            data.copy_from_nonoverlapping(bytes.as_ptr(), bytes.len());
            buffer.Unlock().unwrap();
            buffer.SetCurrentLength(bytes.len() as u32).unwrap();
            let sample = MFCreateSample().unwrap();
            sample.AddBuffer(&buffer).unwrap();
            sample
        }
    }

    pub(super) fn bytes(sample: &IMFSample) -> Vec<u8> {
        // SAFETY: the bytes are copied while locked.
        unsafe {
            let buffer = sample.ConvertToContiguousBuffer().unwrap();
            let (mut data, mut length) = (std::ptr::null_mut(), 0);
            buffer.Lock(&mut data, None, Some(&mut length)).unwrap();
            let out = std::slice::from_raw_parts(data, length as usize).to_vec();
            buffer.Unlock().unwrap();
            out
        }
    }

    /// Through the transform as the media engine drives it: each piece's
    /// time, length and bytes.
    fn pieces(effect: &IMFTransform, input: &[u8]) -> Vec<(i64, i64, Vec<u8>)> {
        let mut out = Vec::new();
        // SAFETY: calls on a live transform with valid pointers.
        unsafe {
            let input = sample(input);
            input.SetSampleTime(70_000).unwrap();
            effect.ProcessInput(0, &input, 0).unwrap();
            loop {
                let mut output = [MFT_OUTPUT_DATA_BUFFER::default()];
                let mut status = 0;
                if let Err(error) = effect.ProcessOutput(0, &mut output, &mut status) {
                    assert_eq!(error.code(), MF_E_TRANSFORM_NEED_MORE_INPUT);
                    return out;
                }
                let [output] = output;
                let piece = ManuallyDrop::into_inner(output.pSample).unwrap();
                out.push((piece.GetSampleTime().unwrap(), piece.GetSampleDuration().unwrap(), bytes(&piece)));
            }
        }
    }

    fn run(effect: &IMFTransform, input: &[u8]) -> Vec<u8> {
        pieces(effect, input).into_iter().flat_map(|(_, _, bytes)| bytes).collect()
    }

    #[test]
    fn long_samples_come_back_in_short_pieces_without_a_gap() {
        let _curve = CURVE_TEST.lock().unwrap_or_else(|e| e.into_inner());
        start();
        set_curve(false, &[]);
        let effect: IMFTransform = Effect::default().into();
        let kind = media_type(MFAudioFormat_PCM, 16);
        // SAFETY: calls on a live transform.
        unsafe {
            effect.SetInputType(0, &kind, 0).unwrap();
            effect.SetOutputType(0, &kind, 0).unwrap();
        }
        let input: Vec<u8> = (0..44_100u32 * 2 + 12).map(|i| (i % 251) as u8).collect();
        let pieces = pieces(&effect, &input);
        assert!(pieces.len() >= 9, "{}", pieces.len());
        let mut time = 70_000;
        for (at, length, _) in &pieces {
            assert_eq!(*at, time);
            assert!(*length < 1_000_000);
            time += length;
        }
        assert_eq!(time, 70_000 + (44_100 * 2 + 12) / 4 * 10_000_000 / 44_100);
        assert_eq!(pieces.into_iter().flat_map(|(_, _, bytes)| bytes).collect::<Vec<_>>(), input);
    }

    #[test]
    fn samples_pass_unchanged_until_it_is_on() {
        let _curve = CURVE_TEST.lock().unwrap_or_else(|e| e.into_inner());
        start();
        for (subtype, bits) in FORMATS {
            set_curve(false, &[12.0; 10]);
            let effect: IMFTransform = Effect::default().into();
            let kind = media_type(subtype, bits);
            // SAFETY: calls on a live transform.
            unsafe {
                assert!(effect.SetOutputType(0, &kind, 0).is_err());
                effect.SetInputType(0, &kind, 0).unwrap();
                effect.SetOutputType(0, &effect.GetOutputAvailableType(0, 0).unwrap(), 0).unwrap();
            }
            let input: Vec<u8> = (0..4800u32).map(|i| (i * i % 113) as u8).collect();
            assert_eq!(run(&effect, &input), input);
            set_curve(true, &[-6.0; 10]);
            assert_ne!(run(&effect, &input), input);
            set_curve(false, &[]);
        }
    }

    #[test]
    fn com_gives_players_our_factory() {
        start();
        assert!(install());
        assert!(install());
        // SAFETY: as nsh makes its engines.
        let factory: IMFMediaEngineClassFactory =
            unsafe { CoCreateInstance(&CLSID_MFMediaEngineClassFactory, None, CLSCTX_INPROC_SERVER) }.unwrap();
        assert!(factory.cast_object_ref::<Factory>().is_ok());
    }

    /// The loudness of what went in and came out, and when it ends, per piece.
    static BLOCKS: Mutex<Vec<(f64, f64, f64)>> = Mutex::new(Vec::new());

    pub(super) fn played(format: Format, before: &[u8], after: &IMFSample) {
        let level = |data: &[u8]| {
            let values = data.chunks_exact(format.sample.bytes()).map(|at| format.sample.read(at));
            (values.map(|v| v * v).sum::<f64>() / data.len().max(1) as f64).sqrt()
        };
        // SAFETY: calls on a live sample.
        let end = unsafe { after.GetSampleTime().unwrap_or(0) + after.GetSampleDuration().unwrap_or(0) };
        BLOCKS.lock().unwrap().push((level(before), level(&bytes(after)), end as f64 / 1e7));
    }

    #[implement(IMFMediaEngineNotify)]
    struct Events(std::sync::mpsc::Sender<u32>);

    impl IMFMediaEngineNotify_Impl for Events_Impl {
        fn EventNotify(&self, event: u32, _: usize, _: u32) -> Result<()> {
            let _ = self.0.send(event);
            Ok(())
        }
    }

    /// A 1 kHz tone, stereo, 16 bits.
    fn wav(seconds: u32) -> Vec<u8> {
        let rate = 44_100u32;
        let size = rate * seconds * 4;
        let mut out = Vec::new();
        out.extend_from_slice(b"RIFF");
        out.extend_from_slice(&(36 + size).to_le_bytes());
        out.extend_from_slice(b"WAVEfmt ");
        out.extend_from_slice(&16u32.to_le_bytes());
        for half in [1u16, 2] {
            out.extend_from_slice(&half.to_le_bytes());
        }
        out.extend_from_slice(&rate.to_le_bytes());
        out.extend_from_slice(&(rate * 4).to_le_bytes());
        for half in [4u16, 16] {
            out.extend_from_slice(&half.to_le_bytes());
        }
        out.extend_from_slice(b"data");
        out.extend_from_slice(&size.to_le_bytes());
        for i in 0..rate * seconds {
            let v = (f64::from(i) * 1000.0 / f64::from(rate) * std::f64::consts::TAU).sin() * 0.25;
            let v = (v * 32767.0) as i16;
            out.extend_from_slice(&v.to_le_bytes());
            out.extend_from_slice(&v.to_le_bytes());
        }
        out
    }

    /// Plays a file (`KANSO_EQ_SOURCE`, a path or URL; a tone without it) as
    /// nsh does, muted, and turns the equalizer on and off while it plays.
    /// Needs a sound output: `cargo test plays -- --ignored --nocapture`.
    #[test]
    #[ignore]
    fn plays_through_the_media_engine() {
        use std::time::Duration;
        let _curve = CURVE_TEST.lock().unwrap_or_else(|e| e.into_inner());
        start();
        assert!(install());
        let source = std::env::var("KANSO_EQ_SOURCE").unwrap_or_else(|_| {
            let path = std::env::temp_dir().join("kanso-equalizer.wav");
            std::fs::write(&path, wav(20)).unwrap();
            path.to_string_lossy().into_owned()
        });
        let (tx, rx) = std::sync::mpsc::channel();
        let mean = |blocks: &[(f64, f64, f64)]| {
            let last = &blocks[blocks.len().saturating_sub(5)..];
            let ratio = last.iter().map(|(a, b, _)| b / a.max(1e-9)).sum::<f64>() / last.len() as f64;
            20.0 * ratio.log10()
        };
        set_curve(false, &[]);
        // SAFETY: the calls nsh makes.
        unsafe {
            let notify: IMFMediaEngineNotify = Events(tx).into();
            let mut attributes = None;
            MFCreateAttributes(&mut attributes, 1).unwrap();
            let attributes: IMFAttributes = attributes.unwrap();
            attributes.SetUnknown(&MF_MEDIA_ENGINE_CALLBACK, &notify).unwrap();
            let factory: IMFMediaEngineClassFactory =
                CoCreateInstance(&CLSID_MFMediaEngineClassFactory, None, CLSCTX_INPROC_SERVER).unwrap();
            let engine = factory.CreateInstance(MF_MEDIA_ENGINE_AUDIOONLY.0 as u32, &attributes).unwrap();
            engine.SetVolume(0.0).unwrap();
            engine.SetSource(&windows_core::BSTR::from(source.as_str())).unwrap();
            loop {
                let event = rx.recv_timeout(Duration::from_secs(20)).expect("the source loads");
                assert_ne!(event, MF_MEDIA_ENGINE_EVENT_ERROR.0 as u32, "the source plays");
                if event == MF_MEDIA_ENGINE_EVENT_LOADEDMETADATA.0 as u32 {
                    break;
                }
            }
            engine.Play().unwrap();
            let listen = |what: &str| {
                BLOCKS.lock().unwrap().clear();
                let at = engine.GetCurrentTime();
                std::thread::sleep(Duration::from_millis(1500));
                let blocks = BLOCKS.lock().unwrap().clone();
                assert!(!blocks.is_empty(), "{what}: nothing went through the effect");
                let now = engine.GetCurrentTime();
                let ahead = blocks[blocks.len() - 1].2 - now;
                println!("{what}: {:+.2} dB, {at:.2} s to {now:.2} s, {} pieces, {ahead:.2} s ahead", mean(&blocks), blocks.len());
                assert!(engine.GetCurrentTime() > at + 1.0, "{what}: it plays on");
                blocks
            };
            assert!(listen("off").iter().all(|(a, b, _)| a == b));
            set_curve(true, &[-12.0; 10]);
            assert!(mean(&listen("all cut")) < -9.0);
            set_curve(true, &[0.0; 10]);
            let flat = listen("flat");
            assert!(flat[flat.len() - 5..].iter().all(|(a, b, _)| a == b));
            engine.SetCurrentTime(1.0).unwrap();
            set_curve(true, &[-12.0; 10]);
            assert!(mean(&listen("cut after a seek")) < -9.0);
            set_curve(false, &[]);
            let off = listen("off again");
            assert!(off[off.len() - 5..].iter().all(|(a, b, _)| a == b));
            engine.Shutdown().unwrap();
        }
    }
}
