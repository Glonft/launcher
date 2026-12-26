//! Odczyt informacji z pliku .jar moda (zip). Czytamy tylko spis i potrzebne pliki, nie całe archiwum.
use crate::re;
use crate::util::*;
use serde_json::Value;
use std::io::{Read, Seek};
use zip::ZipArchive;

#[derive(Default, Debug, PartialEq)]
pub struct ModInfo {
    pub loader: Option<&'static str>,
    pub id: Option<String>,
    pub name: Option<String>,
    pub version: Option<String>,
}

pub fn open<R: Read + Seek>(r: R) -> Res<ZipArchive<R>> {
    ZipArchive::new(r).map_err(|_| "To nie jest plik .jar (zip).".into())
}
fn read<R: Read + Seek>(z: &mut ZipArchive<R>, name: &str) -> Option<Vec<u8>> {
    let f = z.by_name(name).ok()?;
    let mut b = vec![];
    // limit chroni przed „bombą” zip
    f.take(16 * 1024 * 1024).read_to_end(&mut b).ok()?;
    Some(b)
}
fn read_text<R: Read + Seek>(z: &mut ZipArchive<R>, name: &str) -> Option<String> {
    read(z, name).map(|b| String::from_utf8_lossy(&b).into_owned())
}
/// Pierwszy blok [[mods]] w mods.toml.
fn mods_block(toml: &str) -> &str {
    let rest = re!(r"(?m)^\s*\[\[mods\]\]\s*$").splitn(toml, 2).nth(1).unwrap_or("");
    re!(r"(?m)^\s*\[").splitn(rest, 2).next().unwrap_or("")
}
fn toml_val(block: &str, key: &str) -> Option<String> {
    let c = re!(r#"(?m)^\s*([A-Za-z]+)\s*=\s*(?:"([^"\n]*)"|'([^'\n]*)')"#).captures_iter(block).find(|c| &c[1] == key)?;
    c.get(2).or(c.get(3)).map(|m| m.as_str().into())
}
fn s(v: &Value) -> Option<String> {
    v.as_str().filter(|s| !s.is_empty()).map(Into::into)
}
/// fabric.mod.json bywa z „surowymi” znakami nowej linii w napisach – JSON ich nie dopuszcza.
fn lenient(t: &str) -> Option<Value> {
    serde_json::from_str(t).or_else(|_| serde_json::from_str(&t.replace(['\n', '\r', '\t'], " "))).ok()
}

pub fn mod_info<R: Read + Seek>(r: R) -> Res<ModInfo> {
    let z = &mut open(r)?;
    for (file, loader) in [("META-INF/neoforge.mods.toml", "neoforge"), ("META-INF/mods.toml", "forge")] {
        let Some(t) = read_text(z, file) else { continue };
        let b = mods_block(&t);
        let id = toml_val(b, "modId");
        let version = toml_val(b, "version").filter(|v| !v.is_empty() && !v.contains("${")).or_else(|| {
            let mf = read_text(z, "META-INF/MANIFEST.MF")?;
            Some(re!(r"(?m)^Implementation-Version:\s*(.+)$").captures(&mf)?[1].trim().to_owned())
        });
        return Ok(ModInfo { loader: Some(loader), name: toml_val(b, "displayName").or(id.clone()), id, version });
    }
    for (file, loader) in [("fabric.mod.json", "fabric"), ("quilt.mod.json", "quilt")] {
        let Some(t) = read_text(z, file) else { continue };
        let j = lenient(&t).unwrap_or(Value::Null);
        let q = &j["quilt_loader"];
        let id = s(&j["id"]).or(s(&q["id"]));
        return Ok(ModInfo {
            loader: Some(loader),
            name: s(&j["name"]).or(s(&q["metadata"]["name"])).or(id.clone()),
            id,
            version: s(&j["version"]).or(s(&q["version"])),
        });
    }
    Ok(ModInfo::default())
}

/// Ikona moda (PNG) wskazana w mods.toml (logoFile) lub fabric.mod.json (icon), zmniejszona do 64 px.
pub fn icon<R: Read + Seek>(r: R) -> Option<Vec<u8>> {
    let z = &mut open(r).ok()?;
    let file = if let Some(t) = read_text(z, "META-INF/neoforge.mods.toml").or_else(|| read_text(z, "META-INF/mods.toml")) {
        toml_val(mods_block(&t), "logoFile").or_else(|| toml_val(&t, "logoFile"))?
    } else {
        let j = lenient(&read_text(z, "fabric.mod.json").or_else(|| read_text(z, "quilt.mod.json"))?)?;
        let ic = if truthy(&j["icon"]) { &j["icon"] } else { &j["quilt_loader"]["metadata"]["icon"] };
        match ic {
            Value::Object(o) => o.iter().min_by_key(|(k, _)| k.parse::<i64>().map(|n| (n - 64).abs()).unwrap_or(i64::MAX)).and_then(|(_, v)| s(v))?,
            v => s(v)?,
        }
    };
    let file = file.trim_start_matches('/');
    let raw = read(z, file).or_else(|| read(z, &format!("assets/{file}")))?;
    let mut rd = image::ImageReader::with_format(std::io::Cursor::new(raw), image::ImageFormat::Png);
    let mut lim = image::Limits::default();
    lim.max_image_width = Some(4096);
    lim.max_image_height = Some(4096);
    rd.limits(lim);
    let mut img = rd.decode().ok()?;
    if img.width() > 64 {
        let h = (u64::from(img.height()) * 64 / u64::from(img.width())).max(1) as u32;
        img = img.resize_exact(64, h, image::imageops::FilterType::Lanczos3);
    }
    let mut out = vec![];
    img.write_to(&mut std::io::Cursor::new(&mut out), image::ImageFormat::Png).ok()?;
    Some(out)
}

#[cfg(test)]
pub mod tests {
    use super::*;
    use std::io::{Cursor, Write};
    pub fn zip_of(files: &[(&str, &[u8])]) -> Vec<u8> {
        let mut w = zip::ZipWriter::new(Cursor::new(vec![]));
        for (n, b) in files {
            w.start_file(*n, zip::write::SimpleFileOptions::default()).unwrap();
            w.write_all(b).unwrap();
        }
        w.finish().unwrap().into_inner()
    }
    #[test]
    fn neoforge_i_fabric() {
        let toml = b"modLoader=\"javafml\"\r\n[[mods]]\r\nmodId=\"jei\"\r\nversion=\"${file.jarVersion}\"\r\ndisplayName='Just Enough Items'\r\n[[dependencies.jei]]\r\nmodId=\"minecraft\"\r\n";
        let z = zip_of(&[("META-INF/neoforge.mods.toml", toml), ("META-INF/MANIFEST.MF", b"A: b\r\nImplementation-Version: 19.1\r\n")]);
        let i = mod_info(Cursor::new(z)).unwrap();
        assert_eq!((i.loader, i.id.as_deref(), i.name.as_deref(), i.version.as_deref()), (Some("neoforge"), Some("jei"), Some("Just Enough Items"), Some("19.1")));
        let i = mod_info(Cursor::new(zip_of(&[("fabric.mod.json", br#"{"id":"iris","version":"1.8"}"#)]))).unwrap();
        assert_eq!((i.loader, i.name.as_deref()), (Some("fabric"), Some("iris")));
        assert_eq!(mod_info(Cursor::new(zip_of(&[("x", b"")]))).unwrap(), ModInfo::default());
        assert!(mod_info(Cursor::new(b"nie zip".to_vec())).is_err());
    }
    #[test]
    fn ikona_zmniejszona() {
        let mut png = vec![];
        image::DynamicImage::new_rgba8(256, 128).write_to(&mut Cursor::new(&mut png), image::ImageFormat::Png).unwrap();
        let z = zip_of(&[("META-INF/mods.toml", b"logoFile=\"logo.png\"\n[[mods]]\nmodId=\"a\"\n"), ("logo.png", &png)]);
        let i = image::load_from_memory(&icon(Cursor::new(z)).unwrap()).unwrap();
        assert_eq!((i.width(), i.height()), (64, 32));
    }
}
