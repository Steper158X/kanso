//! `CoverColors`: the color an album's artwork is mostly in, for the light the
//! album page casts from its top. JS has no way to read an image's pixels, so
//! the cover's bytes come here to be decoded.

use nsh_core::prelude::*;

/// A color, each channel 0–255.
#[derive(Debug, Clone, Copy, Default, PartialEq, JsObject)]
pub struct Rgb {
    pub r: f64,
    pub g: f64,
    pub b: f64,
}

/// Colors read from images.
#[module]
pub struct CoverColors;

#[module]
impl CoverColors {
    /// The main color of the image in `bytes` (JPEG, PNG, WebP or GIF), `null`
    /// when they are no image it reads: the commonest vivid color, or the
    /// average of all where the image has none (black and white, greys).
    pub async fn dominant(bytes: Vec<u8>) -> Option<Rgb> {
        blocking(move || dominant(&bytes)).await.ok().flatten()
    }
}

fn dominant(bytes: &[u8]) -> Option<Rgb> {
    let image = image::load_from_memory(bytes).ok()?.thumbnail(48, 48).to_rgb8();
    Some(dominant_of(image.pixels().map(|p| p.0)))
}

/// Pixels in boxes of a similar color, each box scored by how many pixels it
/// holds and how vivid they are; the winner's average. Near-black and
/// near-white pixels take no part: they are rarely what an artwork "is".
fn dominant_of(pixels: impl Iterator<Item = [u8; 3]>) -> Rgb {
    #[derive(Clone, Copy, Default)]
    struct Bin {
        sum: [f64; 3],
        count: f64,
        score: f64,
    }
    let mut bins = [Bin::default(); 512];
    let mut all = Bin::default();
    for [r, g, b] in pixels {
        let rgb = [r as f64, g as f64, b as f64];
        for i in 0..3 {
            all.sum[i] += rgb[i];
        }
        all.count += 1.0;

        let max = r.max(g).max(b) as f64 / 255.0;
        let min = r.min(g).min(b) as f64 / 255.0;
        let saturation = if max > 0.0 { (max - min) / max } else { 0.0 };
        if max < 0.15 || (min > 0.9 && saturation < 0.1) {
            continue;
        }
        let bin = &mut bins[((r as usize >> 5) << 6) | ((g as usize >> 5) << 3) | (b as usize >> 5)];
        for i in 0..3 {
            bin.sum[i] += rgb[i];
        }
        bin.count += 1.0;
        bin.score += 0.1 + saturation * saturation;
    }
    let best = bins
        .iter()
        .filter(|bin| bin.count > 0.0)
        .max_by(|a, b| a.score.total_cmp(&b.score))
        .copied()
        // A dark or washed-out artwork: its average still tints.
        .filter(|bin| bin.score > all.count * 0.02)
        .unwrap_or(all);
    if best.count == 0.0 {
        return Rgb::default();
    }
    Rgb {
        r: (best.sum[0] / best.count).round(),
        g: (best.sum[1] / best.count).round(),
        b: (best.sum[2] / best.count).round(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn picks_the_vivid_color_over_a_grey_background() {
        let pixels = std::iter::repeat_n([120, 120, 120], 700).chain(std::iter::repeat_n([200, 40, 40], 300));
        assert_eq!(dominant_of(pixels), Rgb { r: 200.0, g: 40.0, b: 40.0 });
    }

    #[test]
    fn averages_an_image_of_only_black_and_white() {
        let pixels = std::iter::repeat_n([0, 0, 0], 50).chain(std::iter::repeat_n([255, 255, 255], 50));
        assert_eq!(dominant_of(pixels), Rgb { r: 128.0, g: 128.0, b: 128.0 });
    }

    #[test]
    fn reads_the_color_of_cover_files_on_disk() {
        let fixtures = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures");
        let red = std::fs::read(fixtures.join("red-cover.png")).unwrap();
        let blue = std::fs::read(fixtures.join("blue-cover.png")).unwrap();
        assert_eq!(dominant(&red), Some(Rgb { r: 200.0, g: 40.0, b: 40.0 }));
        assert_eq!(dominant(&blue), Some(Rgb { r: 40.0, g: 40.0, b: 200.0 }));
    }

    #[test]
    fn reads_no_color_from_bytes_that_are_no_image() {
        assert_eq!(dominant(b"not an image"), None);
    }
}
