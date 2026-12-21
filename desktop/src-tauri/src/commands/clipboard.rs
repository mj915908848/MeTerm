// ─── Clipboard image read (for AI agent input attachments) ───
//
// Why a Rust command?  WebView's standard clipboard API exposes
// images via the `paste` event's `clipboardData.items`, but on
// macOS WKWebView (which Tauri uses) this works only when the image
// originated from another web page.  System screenshots placed on
// the clipboard via Cmd+Shift+Ctrl+4 / screencapture / iOS Universal
// Clipboard arrive as NSImage on the NSPasteboard, and WKWebView
// does NOT translate them into a clipboardData entry.  The user's
// `paste` event simply doesn't fire (or fires with no items).
//
// We bypass this by reading the system pasteboard directly. The
// returned struct contains base64 PNG data so it slots into the
// agent's existing AttachedImage type.

#[derive(serde::Serialize)]
pub struct ClipboardImageResult {
    /// Base64 PNG (no data: prefix). None if the clipboard has no image.
    pub data: Option<String>,
    pub media_type: Option<String>,
    /// Pixel dimensions, informational.
    pub width: u32,
    pub height: u32,
}

/// Read the system clipboard. If it contains an image (RGBA framebuffer),
/// re-encode it as PNG and return base64 data. If the clipboard has no
/// image, returns an empty result instead of an error so the caller can
/// quietly fall through to the file picker.
#[tauri::command]
pub async fn read_clipboard_image() -> Result<ClipboardImageResult, String> {
    tokio::task::spawn_blocking(read_image_blocking)
        .await
        .map_err(|e| e.to_string())?
}

fn read_image_blocking() -> Result<ClipboardImageResult, String> {
    use base64::{engine::general_purpose::STANDARD as B64, Engine as _};

    let mut clipboard =
        arboard::Clipboard::new().map_err(|e| format!("failed to open clipboard: {}", e))?;

    let img = match clipboard.get_image() {
        Ok(img) => img,
        Err(arboard::Error::ContentNotAvailable) => {
            return Ok(ClipboardImageResult {
                data: None,
                media_type: None,
                width: 0,
                height: 0,
            });
        }
        Err(e) => return Err(format!("clipboard read failed: {}", e)),
    };

    drop(clipboard);
    let width = u32::try_from(img.width).map_err(|_| "image too wide")?;
    let height = u32::try_from(img.height).map_err(|_| "image too tall")?;
    if width == 0 || height == 0 {
        return Ok(ClipboardImageResult {
            data: None,
            media_type: None,
            width: 0,
            height: 0,
        });
    }

    // arboard returns raw RGBA8.  Hand-roll a minimal PNG encoder by
    // building a tiny zlib-compressed scanline stream and the four
    // standard PNG chunks (IHDR, IDAT, IEND).  We do this rather than
    // pulling in the `png` crate to keep build size down.
    //
    // For simplicity we just re-use std::io::Write into a Vec<u8> and
    // call into the existing `image_to_png` helper below.
    let png_bytes = encode_rgba_to_png(&img.bytes, width, height)
        .map_err(|e| format!("PNG encoding failed: {}", e))?;
    let b64 = B64.encode(&png_bytes);

    Ok(ClipboardImageResult {
        data: Some(b64),
        media_type: Some("image/png".into()),
        width,
        height,
    })
}

/// Encode a raw RGBA8 buffer to PNG bytes using a minimal hand-rolled
/// implementation. We avoid pulling in the `png` crate to keep the
/// dependency tree small. Compresses with miniz_oxide.
fn encode_rgba_to_png(rgba: &[u8], width: u32, height: u32) -> Result<Vec<u8>, String> {
    if u64::from(width) * u64::from(height) > 40_000_000 {
        return Err("clipboard image exceeds 40 megapixels".into());
    }
    let stride = (width as usize) * 4;
    if rgba.len() < stride * (height as usize) {
        return Err(format!(
            "rgba buffer too small: {} bytes for {}x{}",
            rgba.len(),
            width,
            height
        ));
    }

    // Build the filtered scanline stream: each scanline is prefixed
    // with a single 0 byte (filter type 'None').
    let mut filtered = Vec::with_capacity((stride + 1) * height as usize);
    for y in 0..height as usize {
        filtered.push(0u8);
        let start = y * stride;
        filtered.extend_from_slice(&rgba[start..start + stride]);
    }

    // zlib-compress via miniz_oxide (a transitive dep we already pull
    // in via several upstream crates; safe to use directly).
    let compressed = miniz_oxide::deflate::compress_to_vec_zlib(&filtered, 6);

    // ── Assemble the PNG file ──
    let mut out: Vec<u8> = Vec::with_capacity(8 + 25 + 12 + compressed.len() + 12);
    // PNG signature
    out.extend_from_slice(&[137, 80, 78, 71, 13, 10, 26, 10]);

    // Helper to write a chunk (length + type + data + CRC).
    fn write_chunk(out: &mut Vec<u8>, kind: &[u8; 4], data: &[u8]) {
        out.extend_from_slice(&(data.len() as u32).to_be_bytes());
        let crc_start = out.len();
        out.extend_from_slice(kind);
        out.extend_from_slice(data);
        let crc = crc32(&out[crc_start..]);
        out.extend_from_slice(&crc.to_be_bytes());
    }

    // IHDR
    let mut ihdr = Vec::with_capacity(13);
    ihdr.extend_from_slice(&width.to_be_bytes());
    ihdr.extend_from_slice(&height.to_be_bytes());
    ihdr.push(8); // bit depth
    ihdr.push(6); // color type: RGBA
    ihdr.push(0); // compression
    ihdr.push(0); // filter
    ihdr.push(0); // interlace
    write_chunk(&mut out, b"IHDR", &ihdr);

    // IDAT
    write_chunk(&mut out, b"IDAT", &compressed);

    // IEND
    write_chunk(&mut out, b"IEND", &[]);

    Ok(out)
}

/// Tiny IEEE-802.3 CRC32 implementation. Reflected polynomial 0xedb88320.
fn crc32(data: &[u8]) -> u32 {
    static mut TABLE: [u32; 256] = [0; 256];
    static INIT: std::sync::Once = std::sync::Once::new();
    unsafe {
        INIT.call_once(|| {
            for i in 0..256u32 {
                let mut c = i;
                for _ in 0..8 {
                    if c & 1 != 0 {
                        c = 0xedb88320 ^ (c >> 1);
                    } else {
                        c >>= 1;
                    }
                }
                TABLE[i as usize] = c;
            }
        });
        let mut crc = 0xffffffffu32;
        for &b in data {
            let idx = ((crc ^ b as u32) & 0xff) as usize;
            crc = TABLE[idx] ^ (crc >> 8);
        }
        crc ^ 0xffffffff
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn png_encoder_checks_buffer_and_writes_single_pixel() {
        assert!(encode_rgba_to_png(&[0; 3], 1, 1).is_err());
        let png = encode_rgba_to_png(&[1, 2, 3, 255], 1, 1).unwrap();
        assert_eq!(&png[..8], b"\x89PNG\r\n\x1a\n");
        assert_eq!(&png[12..16], b"IHDR");
        assert_eq!(&png[16..24], &[0, 0, 0, 1, 0, 0, 0, 1]);
        assert_eq!(&png[png.len() - 8..], b"IEND\xaeB\x60\x82");
    }
}

#[test]
fn clipboard_png_bounds() {
    assert!(encode_rgba_to_png(&[], u32::MAX, u32::MAX)
        .unwrap_err()
        .contains("megapixels"));
    assert!(encode_rgba_to_png(&[0; 3], 1, 1).is_err());
    assert!(encode_rgba_to_png(&[0; 4], 1, 1)
        .unwrap()
        .starts_with(b"\x89PNG"));
}
