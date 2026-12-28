//! Obrazki z panelu (pobierane raz, sprawdzane SHA-1) i obrazki własnych motywów gracza.
use crate::ctx::*;
use crate::manifest::image_ref;
use crate::re;
use crate::util::*;
use serde_json::{json, Value};
use std::path::{Path, PathBuf};

fn mime(file: &str) -> &'static str {
    match file.rsplit('.').next() {
        Some("jpg" | "jpeg") => "image/jpeg",
        Some("webp") => "image/webp",
        _ => "image/png",
    }
}

/// Ścieżka obrazka w pamięci podręcznej (`sub` w folderze launchera), w razie potrzeby pobrany.
pub async fn cached(img: &Value, sub: &str, what: &str) -> Res<Option<PathBuf>> {
    let Some((url, sha1)) = image_ref(img) else { return Ok(None) };
    let ext = re!(r"(?i)\.(jpe?g|png|webp)(?:$|\?)").captures(&url).map(|c| c[1].to_lowercase())
        .unwrap_or_else(|| if sub == "images" { "png" } else { "jpg" }.into());
    let file = user_data().join(sub).join(format!("{sha1}.{ext}"));
    if file.exists() {
        return Ok(Some(file));
    }
    let buf = get_bytes(&url, 8 * 1024 * 1024, &format!("{what}: za duży plik")).await?;
    if sha1_hex(&buf) != sha1 {
        return Err(format!("{what}: plik nie zgadza się z sumą kontrolną"));
    }
    write_atomic(&file, &buf)?;
    if sub == "backgrounds" {
        // stare tła usuwamy
        for f in std::fs::read_dir(dir_of(&file)).into_iter().flatten().flatten() {
            if f.path() != file {
                let _ = std::fs::remove_file(f.path());
            }
        }
    }
    Ok(Some(file))
}
fn dir_of(p: &Path) -> &Path {
    p.parent().unwrap_or(p)
}
fn as_url(p: &Path) -> Option<String> {
    Some(data_url(mime(&file_name(p)), &std::fs::read(p).ok()?))
}
pub async fn data(img: &Value, sub: &str, what: &str) -> Res<Option<String>> {
    Ok(cached(img, sub, what).await?.and_then(|p| as_url(&p)))
}

// ---------- obrazki własnych motywów (tylko u gracza) ----------

fn theme_dir() -> PathBuf {
    user_data().join("themes")
}
fn theme_name_ok(f: &str) -> bool {
    re!(r"^img-[0-9a-f]{40}\.(png|jpg|webp)$").is_match(f)
}
/// Zapisuje tło własnego motywu. Typ sprawdzany po zawartości pliku.
pub fn save_theme(buf: &[u8]) -> Res<Value> {
    if buf.is_empty() {
        return Err("Pusty plik.".into());
    }
    if buf.len() > 10 * 1024 * 1024 {
        return Err("Obrazek jest za duży (maksymalnie 10 MB).".into());
    }
    let ext = if buf.starts_with(b"\x89PNG\r\n\x1a\n") {
        "png"
    } else if buf.starts_with(&[0xff, 0xd8, 0xff]) {
        "jpg"
    } else if buf.starts_with(b"RIFF") && buf.get(8..12) == Some(b"WEBP") {
        "webp"
    } else {
        return Err("To nie jest obrazek PNG, JPG ani WEBP.".into());
    };
    let name = format!("img-{}.{ext}", sha1_hex(buf));
    write_atomic(&theme_dir().join(&name), buf)?;
    Ok(json!({ "file": name, "url": theme(&name) }))
}
pub fn theme(file: &str) -> Option<String> {
    if theme_name_ok(file) { as_url(&theme_dir().join(file)) } else { None }
}
/// Przy starcie usuwa obrazki, których nie używa już żaden własny motyw.
pub fn clean_themes(settings: &Value) {
    for f in std::fs::read_dir(theme_dir()).into_iter().flatten().flatten() {
        let n = file_name(&f.path());
        if theme_name_ok(&n) && !arr(&settings["customThemes"]).iter().any(|t| t["image"] == *n) {
            let _ = std::fs::remove_file(f.path());
        }
    }
}
