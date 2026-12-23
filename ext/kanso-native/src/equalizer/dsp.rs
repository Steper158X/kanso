//! The equalizer's filter: ten peaking bands an octave apart, a volume that
//! makes room for the boosts, and a limiter for what still goes over. It works
//! in place on the platform's own samples, so nothing is converted, and does
//! not touch them at all while the curve is flat.

use std::f64::consts::PI;

pub(crate) const BANDS: usize = 10;
/// The centers of the bands, in Hz.
pub(crate) const FREQUENCIES: [f64; BANDS] =
    [31.0, 62.0, 125.0, 250.0, 500.0, 1000.0, 2000.0, 4000.0, 8000.0, 16000.0];
/// The most a band is raised or lowered, in dB.
pub(crate) const MAX_GAIN: f64 = 12.0;

/// An octave wide.
const Q: f64 = 1.41;
/// Frames filtered between two steps of a changing gain.
const CHUNK: usize = 16;
/// How fast a gain follows the user, in dB a second: 12 dB take 30 ms.
const GLIDE: f64 = 400.0;
/// The limiter's ceiling, just under full scale.
const CEILING: f64 = 0.9999;
/// How long the limiter takes to let go, in seconds.
const RELEASE: f64 = 0.1;

/// How the platform writes a sample (little endian).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Sample {
    S16,
    /// Three bytes.
    S24,
    /// The low three bytes of four (GStreamer's `S24_32LE`).
    #[cfg_attr(not(target_os = "linux"), allow(dead_code))]
    S24In32,
    S32,
    F32,
    F64,
}

impl Sample {
    pub(crate) fn bytes(self) -> usize {
        match self {
            Sample::S16 => 2,
            Sample::S24 => 3,
            Sample::S24In32 | Sample::S32 | Sample::F32 => 4,
            Sample::F64 => 8,
        }
    }

    pub(super) fn read(self, at: &[u8]) -> f64 {
        match self {
            Sample::S16 => f64::from(i16::from_le_bytes([at[0], at[1]])) / 32768.0,
            Sample::S24 | Sample::S24In32 => {
                f64::from(i32::from_le_bytes([0, at[0], at[1], at[2]]) >> 8) / 8_388_608.0
            }
            Sample::S32 => f64::from(i32::from_le_bytes([at[0], at[1], at[2], at[3]])) / 2_147_483_648.0,
            Sample::F32 => f64::from(f32::from_le_bytes([at[0], at[1], at[2], at[3]])),
            Sample::F64 => f64::from_le_bytes(at[..8].try_into().expect("8 bytes")),
        }
    }

    /// `noise` is triangular, up to one step either way: 16 bits need it.
    fn write(self, at: &mut [u8], value: f64, noise: f64) {
        match self {
            Sample::S16 => {
                let v = (value * 32768.0 + noise).round().clamp(-32768.0, 32767.0) as i16;
                at[..2].copy_from_slice(&v.to_le_bytes());
            }
            Sample::S24 | Sample::S24In32 => {
                let v = (value * 8_388_608.0).round().clamp(-8_388_608.0, 8_388_607.0) as i32;
                let bytes = v.to_le_bytes();
                at[..self.bytes()].copy_from_slice(&bytes[..self.bytes()]);
            }
            Sample::S32 => {
                let v = (value * 2_147_483_648.0).round().clamp(-2_147_483_648.0, 2_147_483_647.0) as i32;
                at[..4].copy_from_slice(&v.to_le_bytes());
            }
            Sample::F32 => at[..4].copy_from_slice(&(value as f32).to_le_bytes()),
            Sample::F64 => at[..8].copy_from_slice(&value.to_le_bytes()),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct Format {
    pub(crate) sample: Sample,
    pub(crate) rate: u32,
    pub(crate) channels: usize,
    /// Channel after channel, rather than frame after frame.
    pub(crate) planar: bool,
}

/// What the curve does to `frequency`, in dB, by the bands' analog shape.
fn response(centers: &[f64], q: f64, gains: &[f64], frequency: f64, warp: impl Fn(f64) -> f64) -> f64 {
    centers
        .iter()
        .zip(gains)
        .filter(|(_, gain)| **gain != 0.0)
        .map(|(center, gain)| {
            let a = 10f64.powf(gain / 40.0);
            let x = warp(frequency) / warp(*center);
            let base = (1.0 - x * x).powi(2);
            10.0 * ((base + (x * a / q).powi(2)) / (base + (x / (a * q)).powi(2))).log10()
        })
        .sum()
}

/// The most the curve raises any frequency, in dB; 0 when it raises none.
fn peak(centers: &[f64], q: f64, gains: &[f64], top: f64, warp: impl Fn(f64) -> f64 + Copy) -> f64 {
    const STEPS: usize = 300;
    let (low, high) = (10f64.ln(), top.ln());
    (0..=STEPS)
        .map(|i| (low + (high - low) * i as f64 / STEPS as f64).exp())
        .chain(centers.iter().copied().filter(|f| *f < top))
        .map(|f| response(centers, q, gains, f, warp))
        .fold(0.0, f64::max)
}

/// The room, in dB, an equalizer with bands at `centers` needs so that its
/// boosts do not clip. For the platform's own equalizer, whose exact shape is
/// not known: its bands taken as wide as they are apart.
#[cfg_attr(not(any(target_os = "android", test)), allow(dead_code))]
pub(crate) fn headroom(centers: &[f64], gains: &[f64]) -> f64 {
    if centers.is_empty() {
        return 0.0;
    }
    let octaves = match centers {
        [first, .., last] if last > first => (last / first).log2() / (centers.len() - 1) as f64,
        _ => 1.0,
    };
    let q = (1.41 / octaves).clamp(0.3, 4.0);
    peak(centers, q, gains, 20_000.0, |f| f)
}

/// A state variable filter: its output follows a changing gain smoothly.
#[derive(Debug, Clone, Copy, Default)]
struct Coefficients {
    a1: f64,
    a2: f64,
    a3: f64,
    m1: f64,
}

impl Coefficients {
    fn new(center: f64, rate: f64, gain: f64) -> Self {
        let a = 10f64.powf(gain / 40.0);
        let g = (PI * center / rate).tan();
        let k = 1.0 / (Q * a);
        let a1 = 1.0 / (1.0 + g * (g + k));
        Coefficients { a1, a2: g * a1, a3: g * g * a1, m1: k * (a * a - 1.0) }
    }
}

/// The equalizer of one stream.
pub(crate) struct Processor {
    format: Format,
    target: [f64; BANDS],
    current: [f64; BANDS],
    coefficients: [Coefficients; BANDS],
    /// Per channel and band.
    state: Vec<[[f64; 2]; BANDS]>,
    /// The volume under the boosts, in dB (never above 0).
    room: f64,
    room_target: f64,
    limiter: f64,
    release: f64,
    random: u32,
}

impl Processor {
    pub(crate) fn new(format: Format) -> Self {
        let rate = f64::from(format.rate.max(1));
        Processor {
            format,
            target: [0.0; BANDS],
            current: [0.0; BANDS],
            coefficients: [Coefficients::default(); BANDS],
            state: vec![[[0.0; 2]; BANDS]; format.channels],
            room: 0.0,
            room_target: 0.0,
            limiter: 1.0,
            release: 1.0 - (-1.0 / (RELEASE * rate)).exp(),
            random: 0x9E37_79B9,
        }
    }

    #[cfg(windows)]
    pub(crate) fn format(&self) -> Format {
        self.format
    }

    /// The curve to move to, in dB a band.
    pub(crate) fn set(&mut self, gains: [f64; BANDS]) {
        let rate = f64::from(self.format.rate);
        // A band the sample rate cannot carry does nothing.
        let gains = std::array::from_fn(|i| {
            if FREQUENCIES[i] < rate * 0.45 { gains[i].clamp(-MAX_GAIN, MAX_GAIN) } else { 0.0 }
        });
        if gains == self.target {
            return;
        }
        self.target = gains;
        let warp = |f: f64| (PI * f / rate).tan();
        self.room_target = -peak(&FREQUENCIES, Q, &gains, rate * 0.499, warp);
    }

    /// Starts at the curve instead of moving to it, for a stream's first samples.
    pub(crate) fn snap(&mut self) {
        self.current = self.target;
        self.room = self.room_target;
        for i in 0..BANDS {
            self.tune(i);
        }
    }

    /// Forgets the samples before a seek.
    #[cfg_attr(not(any(windows, test)), allow(dead_code))]
    pub(crate) fn flush(&mut self) {
        self.state.fill([[0.0; 2]; BANDS]);
        self.limiter = 1.0;
    }

    /// Whether the samples stay as they are.
    pub(crate) fn idle(&self) -> bool {
        self.target == [0.0; BANDS]
            && self.current == [0.0; BANDS]
            && self.room == 0.0
            && self.room_target == 0.0
            && self.limiter == 1.0
    }

    fn tune(&mut self, band: usize) {
        self.coefficients[band] =
            Coefficients::new(FREQUENCIES[band], f64::from(self.format.rate), self.current[band]);
    }

    fn noise(&mut self) -> f64 {
        let mut next = || {
            self.random ^= self.random << 13;
            self.random ^= self.random >> 17;
            self.random ^= self.random << 5;
            f64::from(self.random) / f64::from(u32::MAX)
        };
        next() - next()
    }

    /// Filters `data`, whole frames of the format, in place.
    pub(crate) fn process(&mut self, data: &mut [u8]) {
        let Format { sample, rate, channels, planar } = self.format;
        let size = sample.bytes();
        if channels == 0 || rate == 0 {
            return;
        }
        let frames = data.len() / (size * channels);
        let at = |frame: usize, channel: usize| {
            size * if planar { channel * frames + frame } else { frame * channels + channel }
        };
        let step = GLIDE * CHUNK as f64 / f64::from(rate);
        let toward = |from: f64, to: f64| from + (to - from).clamp(-step, step);
        let mut values = vec![0.0; channels];
        let mut start = 0;
        while start < frames {
            if self.idle() {
                // Filters started again later start from silence.
                self.state.fill([[0.0; 2]; BANDS]);
                return;
            }
            for i in 0..BANDS {
                if self.current[i] != self.target[i] {
                    self.current[i] = toward(self.current[i], self.target[i]);
                    self.tune(i);
                }
            }
            let end = (start + CHUNK).min(frames);
            let mut volume = 10f64.powf(self.room / 20.0);
            self.room = toward(self.room, self.room_target);
            let volume_step = (10f64.powf(self.room / 20.0) - volume) / (end - start) as f64;
            for frame in start..end {
                volume += volume_step;
                let mut loudest = 0f64;
                for (channel, value) in values.iter_mut().enumerate() {
                    let mut v = sample.read(&data[at(frame, channel)..]);
                    if !v.is_finite() {
                        v = 0.0;
                    }
                    let state = &mut self.state[channel];
                    for (band, c) in self.coefficients.iter().enumerate() {
                        if self.current[band] == 0.0 {
                            state[band] = [0.0; 2];
                            continue;
                        }
                        let [s1, s2] = state[band];
                        let v3 = v - s2;
                        let v1 = c.a1 * s1 + c.a2 * v3;
                        let v2 = s2 + c.a2 * s1 + c.a3 * v3;
                        state[band] = [2.0 * v1 - s1, 2.0 * v2 - s2];
                        v += c.m1 * v1;
                    }
                    *value = v * volume;
                    loudest = loudest.max(value.abs());
                }
                if loudest * self.limiter > CEILING {
                    self.limiter = CEILING / loudest;
                } else if self.limiter < 1.0 {
                    self.limiter = (self.limiter + (1.0 - self.limiter) * self.release).min(1.0);
                    if self.limiter > 0.999_99 {
                        self.limiter = 1.0;
                    }
                    self.limiter = self.limiter.min(CEILING / loudest.max(f64::MIN_POSITIVE));
                }
                for (channel, value) in values.iter().enumerate() {
                    let noise = if sample == Sample::S16 { self.noise() } else { 0.0 };
                    sample.write(&mut data[at(frame, channel)..], value * self.limiter, noise);
                }
            }
            start = end;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const RATE: u32 = 48_000;

    fn format(sample: Sample) -> Format {
        Format { sample, rate: RATE, channels: 2, planar: false }
    }

    fn sine(frequency: f64, level: f64, frames: usize) -> Vec<f64> {
        (0..frames).map(|i| level * (2.0 * PI * frequency * i as f64 / f64::from(RATE)).sin()).collect()
    }

    fn encode(sample: Sample, mono: &[f64]) -> Vec<u8> {
        let mut out = vec![0; mono.len() * 2 * sample.bytes()];
        for (i, v) in mono.iter().enumerate() {
            for channel in 0..2 {
                sample.write(&mut out[(i * 2 + channel) * sample.bytes()..], *v, 0.0);
            }
        }
        out
    }

    fn decode(sample: Sample, data: &[u8]) -> Vec<f64> {
        data.chunks(sample.bytes() * 2).map(|frame| sample.read(frame)).collect()
    }

    fn loudest(values: &[f64]) -> f64 {
        values.iter().fold(0.0, |m, v| m.max(v.abs()))
    }

    /// The level of a tone after the filters settled, in dB over `level`.
    fn gain_of(out: &[f64], level: f64) -> f64 {
        let tail = &out[RATE as usize / 2..];
        let mean = tail.iter().map(|v| v * v).sum::<f64>() / tail.len() as f64;
        10.0 * (mean * 2.0 / (level * level)).log10()
    }

    fn only(band: usize, gain: f64) -> [f64; BANDS] {
        std::array::from_fn(|i| if i == band { gain } else { 0.0 })
    }

    const ALL: [Sample; 6] =
        [Sample::S16, Sample::S24, Sample::S24In32, Sample::S32, Sample::F32, Sample::F64];

    #[test]
    fn a_flat_curve_leaves_every_byte_unchanged() {
        for sample in ALL {
            // Any bytes at all, full scale and beyond included.
            let mut random = 1u32;
            let data: Vec<u8> = (0..RATE as usize)
                .map(|_| {
                    random = random.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
                    (random >> 24) as u8
                })
                .collect();
            let data = &data[..data.len() / 48 * 48];
            let mut out = data.to_vec();
            let mut processor = Processor::new(format(sample));
            processor.set([0.0; BANDS]);
            processor.process(&mut out);
            assert_eq!(out, data, "{sample:?}");
        }
    }

    #[test]
    fn turning_it_off_gives_the_original_samples_back() {
        for sample in ALL {
            let input = encode(sample, &sine(440.0, 0.5, RATE as usize));
            let mut out = input.clone();
            let mut processor = Processor::new(format(sample));
            processor.set([9.0; BANDS]);
            processor.snap();
            let half = out.len() / 2;
            processor.process(&mut out[..half]);
            assert_ne!(out[..half], input[..half]);
            processor.set([0.0; BANDS]);
            processor.process(&mut out[half..]);
            assert!(processor.idle());
            let tail = out.len() * 3 / 4 / 16 * 16;
            assert_eq!(out[tail..], input[tail..], "{sample:?}");
        }
    }

    #[test]
    fn a_cut_lowers_its_band_and_no_other() {
        for (band, frequency) in FREQUENCIES.iter().enumerate() {
            let level = |tone: f64| {
                let mut data = encode(Sample::F64, &sine(tone, 0.5, RATE as usize));
                let mut processor = Processor::new(format(Sample::F64));
                processor.set(only(band, -12.0));
                processor.snap();
                processor.process(&mut data);
                gain_of(&decode(Sample::F64, &data), 0.5)
            };
            assert!((level(*frequency) + 12.0).abs() < 0.3, "{frequency}: {}", level(*frequency));
            let far = if band < BANDS / 2 { 12_000.0 } else { 100.0 };
            assert!(level(far).abs() < 0.3, "{frequency} at {far}: {}", level(far));
        }
    }

    #[test]
    fn a_boost_stands_out_by_its_gain() {
        let level = |tone: f64| {
            let mut data = encode(Sample::F64, &sine(tone, 0.5, RATE as usize));
            let mut processor = Processor::new(format(Sample::F64));
            processor.set(only(5, 9.0));
            processor.snap();
            processor.process(&mut data);
            gain_of(&decode(Sample::F64, &data), 0.5)
        };
        assert!((level(1000.0) - level(60.0) - 9.0).abs() < 0.3);
    }

    #[test]
    fn boosted_bands_do_not_clip() {
        let curves = [[12.0; BANDS], only(0, 12.0), only(5, 12.0), only(9, 12.0),
            std::array::from_fn(|i| if i % 2 == 0 { 12.0 } else { -12.0 })];
        let square = |f: f64| -> Vec<f64> {
            sine(f, 1.0, RATE as usize).iter().map(|v| if *v >= 0.0 { 1.0 } else { -1.0 }).collect()
        };
        for gains in curves {
            for input in [sine(31.0, 1.0, RATE as usize), sine(1000.0, 1.0, RATE as usize), square(50.0), square(997.0)] {
                for sample in [Sample::F32, Sample::S24, Sample::S16] {
                    let mut data = encode(sample, &input);
                    let mut processor = Processor::new(format(sample));
                    // From flat, so the glide to the curve is checked too.
                    processor.set(gains);
                    processor.process(&mut data);
                    let peak = loudest(&decode(sample, &data));
                    assert!(peak < 1.0, "{gains:?} {sample:?}: {peak}");
                }
            }
        }
    }

    #[test]
    fn full_scale_tones_fit_without_the_limiter() {
        for frequency in FREQUENCIES {
            let mut data = encode(Sample::F64, &sine(frequency, 0.99, RATE as usize));
            let mut processor = Processor::new(format(Sample::F64));
            processor.set([12.0, 6.0, 0.0, 3.0, 9.0, 12.0, 12.0, 0.0, 4.0, 8.0]);
            processor.snap();
            let half = data.len() / 2;
            processor.process(&mut data[..half]);
            processor.limiter = 1.0;
            processor.process(&mut data[half..]);
            assert_eq!(processor.limiter, 1.0, "{frequency}");
        }
    }

    #[test]
    fn changes_do_not_click() {
        let mut data = encode(Sample::F64, &sine(200.0, 0.5, RATE as usize));
        let steepest = |v: &[f64]| v.windows(2).fold(0f64, |m, w| m.max((w[1] - w[0]).abs()));
        let before = steepest(&decode(Sample::F64, &data));
        let mut processor = Processor::new(format(Sample::F64));
        // A new curve every 100 ms, on, off and across.
        let part = data.len() / 10;
        for (i, part) in data.chunks_mut(part).enumerate() {
            processor.set(match i % 4 {
                0 => [0.0; BANDS],
                1 => only(3, 12.0),
                2 => only(3, -12.0),
                _ => [6.0; BANDS],
            });
            processor.process(part);
        }
        let after = steepest(&decode(Sample::F64, &data));
        assert!(after < before * 1.3, "{before} became {after}");
    }

    #[test]
    fn planar_samples_come_out_as_interleaved_ones() {
        let left = sine(100.0, 0.5, 4800);
        let right = sine(3000.0, 0.4, 4800);
        let interleaved: Vec<f64> = left.iter().zip(&right).flat_map(|(l, r)| [*l, *r]).collect();
        let planes: Vec<f64> = left.iter().chain(&right).copied().collect();
        let run = |values: &[f64], planar: bool| {
            let mut data: Vec<u8> = values.iter().flat_map(|v| v.to_le_bytes()).collect();
            let mut processor = Processor::new(Format { planar, ..format(Sample::F64) });
            processor.set([5.0; BANDS]);
            processor.process(&mut data);
            data.chunks(8).map(|b| Sample::F64.read(b)).collect::<Vec<_>>()
        };
        let (a, b) = (run(&interleaved, false), run(&planes, true));
        for i in 0..4800 {
            assert_eq!((a[i * 2], a[i * 2 + 1]), (b[i], b[4800 + i]));
        }
    }

    #[test]
    fn every_sample_rate_is_stable() {
        for rate in [8_000, 22_050, 32_000, 44_100, 96_000, 192_000, 384_000] {
            let mut data = encode(Sample::F64, &sine(300.0, 0.9, 100_000));
            let mut processor = Processor::new(Format { rate, ..format(Sample::F64) });
            processor.set([12.0; BANDS]);
            processor.process(&mut data);
            let out = decode(Sample::F64, &data);
            assert!(out.iter().all(|v| v.is_finite()) && loudest(&out) < 1.0, "{rate}");
        }
    }

    #[test]
    fn headroom_covers_the_highest_band() {
        let centers = [60.0, 230.0, 910.0, 3600.0, 14_000.0];
        assert_eq!(headroom(&centers, &[0.0; 5]), 0.0);
        assert_eq!(headroom(&centers, &[-6.0; 5]), 0.0);
        assert!(headroom(&centers, &[0.0, 8.0, 0.0, 0.0, 0.0]) >= 8.0);
        assert!(headroom(&centers, &[10.0; 5]) >= 10.0);
        assert_eq!(headroom(&[], &[]), 0.0);
    }
}
