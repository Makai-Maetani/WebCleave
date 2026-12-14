use crate::format::Format;
use image::codecs::jpeg::JpegEncoder;
use image::codecs::png::{CompressionType, FilterType, PngEncoder};
use image::{DynamicImage, ExtendedColorType, ImageDecoder, ImageEncoder, ImageReader, RgbImage};
use serde::{Deserialize, Serialize};
use std::fs;
use std::io::{BufWriter, Write};
use std::path::Path;

#[derive(Debug, thiserror::Error)]
pub enum ConvertError {
    #[error("Could not read or write the file: {0}")]
    Io(#[from] std::io::Error),
    #[error("This file could not be opened as an image ({0})")]
    Decode(String),
    #[error("Could not save the converted image ({0})")]
    Encode(String),
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct ConvertOptions {
    /// 1-100. Used for JPG and lossy WebP.
    pub jpeg_quality: u8,
    /// 1-100. 100 switches WebP to lossless.
    pub webp_quality: u8,
    /// JPG has no transparency, so see-through areas are filled with this colour.
    pub background: [u8; 3],
}

impl Default for ConvertOptions {
    fn default() -> Self {
        Self { jpeg_quality: 90, webp_quality: 90, background: [255, 255, 255] }
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct ConvertOutcome {
    pub bytes_in: u64,
    pub bytes_out: u64,
}

/// WebP stores width/height in 14 bits.
const WEBP_MAX_DIMENSION: u32 = 16383;

fn decode(src: &Path) -> Result<DynamicImage, ConvertError> {
    let reader = ImageReader::open(src)?
        .with_guessed_format()
        .map_err(ConvertError::Io)?; // trusts the file's contents, not just its extension
    let mut decoder = reader.into_decoder().map_err(|e| ConvertError::Decode(e.to_string()))?;
    let orientation = decoder.orientation().ok();
    let mut img = DynamicImage::from_decoder(decoder).map_err(|e| ConvertError::Decode(e.to_string()))?;
    if let Some(o) = orientation {
        img.apply_orientation(o); // phone photos: honour the EXIF rotation
    }
    Ok(img)
}

/// Paint transparent areas onto a solid colour.
fn flatten(img: &DynamicImage, bg: [u8; 3]) -> RgbImage {
    if !img.color().has_alpha() {
        return img.to_rgb8();
    }
    let rgba = img.to_rgba8();
    let (w, h) = rgba.dimensions();
    let mut out = RgbImage::new(w, h);
    for (x, y, px) in rgba.enumerate_pixels() {
        let a = px[3] as u16;
        let blend = |c: u8, b: u8| ((c as u16 * a + b as u16 * (255 - a) + 127) / 255) as u8;
        out.put_pixel(x, y, image::Rgb([blend(px[0], bg[0]), blend(px[1], bg[1]), blend(px[2], bg[2])]));
    }
    out
}

fn encode(img: &DynamicImage, target: Format, opts: &ConvertOptions, out: &mut impl Write) -> Result<(), ConvertError> {
    let (w, h) = (img.width(), img.height());
    let enc_err = |e: image::ImageError| ConvertError::Encode(e.to_string());
    match target {
        Format::Jpeg => {
            let rgb = flatten(img, opts.background);
            JpegEncoder::new_with_quality(out, opts.jpeg_quality.clamp(1, 100))
                .encode(rgb.as_raw(), w, h, ExtendedColorType::Rgb8)
                .map_err(enc_err)
        }
        Format::Png => {
            let enc = PngEncoder::new_with_quality(out, CompressionType::Default, FilterType::Adaptive);
            if img.color().has_alpha() {
                enc.write_image(img.to_rgba8().as_raw(), w, h, ExtendedColorType::Rgba8)
            } else {
                enc.write_image(img.to_rgb8().as_raw(), w, h, ExtendedColorType::Rgb8)
            }
            .map_err(enc_err)
        }
        Format::Webp => {
            if w > WEBP_MAX_DIMENSION || h > WEBP_MAX_DIMENSION {
                return Err(ConvertError::Encode(format!(
                    "WebP images can be at most {WEBP_MAX_DIMENSION} pixels wide or tall"
                )));
            }
            let lossless = opts.webp_quality >= 100;
            let quality = opts.webp_quality.clamp(1, 100) as f32;
            let bytes: Vec<u8> = if img.color().has_alpha() {
                let rgba = img.to_rgba8();
                let enc = webp::Encoder::from_rgba(rgba.as_raw(), w, h);
                if lossless { enc.encode_lossless().to_vec() } else { enc.encode(quality).to_vec() }
            } else {
                let rgb = img.to_rgb8();
                let enc = webp::Encoder::from_rgb(rgb.as_raw(), w, h);
                if lossless { enc.encode_lossless().to_vec() } else { enc.encode(quality).to_vec() }
            };
            out.write_all(&bytes)?;
            Ok(())
        }
    }
}

/// Convert one image file.
///
/// The result is written to a hidden temporary file first and then renamed, so
/// a cancelled or crashed conversion never leaves a half-written image behind.
pub fn convert_file(src: &Path, dest: &Path, target: Format, opts: &ConvertOptions) -> Result<ConvertOutcome, ConvertError> {
    let bytes_in = fs::metadata(src)?.len();
    let img = decode(src)?;

    if let Some(parent) = dest.parent() {
        fs::create_dir_all(parent)?;
    }
    let file_name = dest.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let tmp = dest.with_file_name(format!(".{file_name}.webcleave-part"));

    let write = || -> Result<(), ConvertError> {
        let mut writer = BufWriter::new(fs::File::create(&tmp)?);
        encode(&img, target, opts, &mut writer)?;
        writer.flush()?;
        Ok(())
    };
    if let Err(e) = write() {
        let _ = fs::remove_file(&tmp);
        return Err(e);
    }
    if let Err(e) = fs::rename(&tmp, dest) {
        let _ = fs::remove_file(&tmp);
        return Err(e.into());
    }
    Ok(ConvertOutcome { bytes_in, bytes_out: fs::metadata(dest)?.len() })
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::{Rgba, RgbaImage};

    /// A 64x48 image: left half opaque red, right half fully transparent.
    fn sample(path: &Path) {
        let mut img = RgbaImage::new(64, 48);
        for (x, _, px) in img.enumerate_pixels_mut() {
            *px = if x < 32 { Rgba([220, 20, 20, 255]) } else { Rgba([0, 0, 255, 0]) };
        }
        img.save(path).unwrap();
    }

    #[test]
    fn png_to_webp_to_jpg_and_back() {
        let dir = tempfile::tempdir().unwrap();
        let png = dir.path().join("in.png");
        sample(&png);
        let opts = ConvertOptions::default();

        let webp = dir.path().join("out/in.webp");
        let out = convert_file(&png, &webp, Format::Webp, &opts).unwrap();
        assert!(out.bytes_out > 0 && webp.exists());
        assert_eq!(image::open(&webp).unwrap().dimensions_tuple(), (64, 48));

        // WebP -> JPG: the transparent half must become the white background.
        let jpg = dir.path().join("out/in.jpg");
        convert_file(&webp, &jpg, Format::Jpeg, &opts).unwrap();
        let rgb = image::open(&jpg).unwrap().to_rgb8();
        let right = rgb.get_pixel(60, 24);
        assert!(right[0] > 240 && right[1] > 240 && right[2] > 240, "transparent area should be white, got {right:?}");
        let left = rgb.get_pixel(5, 24);
        assert!(left[0] > 180 && left[1] < 80, "opaque area should stay red, got {left:?}");

        // WebP -> PNG keeps transparency.
        let png2 = dir.path().join("out/back.png");
        convert_file(&webp, &png2, Format::Png, &opts).unwrap();
        let back = image::open(&png2).unwrap().to_rgba8();
        assert!(back.get_pixel(60, 24)[3] < 10);
        assert_eq!(back.get_pixel(5, 24)[3], 255);
    }

    #[test]
    fn custom_background_colour_is_used() {
        let dir = tempfile::tempdir().unwrap();
        let png = dir.path().join("in.png");
        sample(&png);
        let jpg = dir.path().join("black.jpg");
        let opts = ConvertOptions { background: [0, 0, 0], ..Default::default() };
        convert_file(&png, &jpg, Format::Jpeg, &opts).unwrap();
        let px = *image::open(&jpg).unwrap().to_rgb8().get_pixel(60, 24);
        assert!(px[0] < 15 && px[1] < 15 && px[2] < 15, "got {px:?}");
    }

    #[test]
    fn lossless_webp_is_exact() {
        let dir = tempfile::tempdir().unwrap();
        let png = dir.path().join("in.png");
        sample(&png);
        let webp = dir.path().join("l.webp");
        let opts = ConvertOptions { webp_quality: 100, ..Default::default() };
        convert_file(&png, &webp, Format::Webp, &opts).unwrap();
        let a = image::open(&png).unwrap().to_rgba8();
        let b = image::open(&webp).unwrap().to_rgba8();
        assert_eq!(a.get_pixel(5, 5), b.get_pixel(5, 5));
    }

    #[test]
    fn broken_files_fail_cleanly_and_leave_nothing_behind() {
        let dir = tempfile::tempdir().unwrap();
        let bad = dir.path().join("bad.webp");
        fs::write(&bad, b"definitely not an image").unwrap();
        let dest = dir.path().join("o/bad.jpg");
        let err = convert_file(&bad, &dest, Format::Jpeg, &ConvertOptions::default()).unwrap_err();
        assert!(matches!(err, ConvertError::Decode(_)), "{err}");
        assert!(!dest.exists());
    }

    #[test]
    fn trusts_file_contents_over_extension() {
        let dir = tempfile::tempdir().unwrap();
        let real_png = dir.path().join("liar.webp"); // actually a PNG
        sample(&real_png);
        let jpg = dir.path().join("liar.jpg");
        convert_file(&real_png, &jpg, Format::Jpeg, &ConvertOptions::default()).unwrap();
        assert!(jpg.exists());
    }

    trait Dims {
        fn dimensions_tuple(&self) -> (u32, u32);
    }
    impl Dims for DynamicImage {
        fn dimensions_tuple(&self) -> (u32, u32) {
            (self.width(), self.height())
        }
    }
}
