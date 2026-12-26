//! Java dla gry: Temurin JRE pobierany do <gra>/runtime/java<wersja>.
use crate::ctx::*;
use crate::download::download;
use crate::util::*;
use std::path::{Path, PathBuf};

pub struct Java {
    pub java: PathBuf,
    pub javaw: PathBuf,
}

/// Szuka kompletnej Javy (bin/java + lib/jvm.cfg) w podfolderach.
fn find(dir: &Path) -> Option<PathBuf> {
    std::fs::read_dir(dir).ok()?.flatten().flat_map(|e| [e.path(), e.path().join("Contents/Home")]).find_map(|home| {
        let bin = home.join("bin");
        (bin.join(if cfg!(windows) { "java.exe" } else { "java" }).exists() && home.join("lib/jvm.cfg").exists()).then_some(bin)
    })
}

fn unpack(archive: &Path, to: &Path) -> Res<()> {
    std::fs::create_dir_all(to).map_err(es)?;
    let f = std::io::BufReader::new(std::fs::File::open(archive).map_err(es)?);
    if cfg!(windows) {
        zip::ZipArchive::new(f).map_err(es)?.extract(to).map_err(es)
    } else {
        tar::Archive::new(flate2::bufread::GzDecoder::new(f)).unpack(to).map_err(es)
    }
}

pub async fn ensure(base: &Path, ui: &Ui, major: u32) -> Res<Java> {
    let dir = base.join("runtime").join(format!("java{major}"));
    let mut bin = find(&dir);
    if bin.is_none() {
        // usuń ewentualnie niepełną instalację
        let _ = std::fs::remove_dir_all(&dir);
        let os = if cfg!(windows) { "windows" } else if cfg!(target_os = "macos") { "mac" } else { "linux" };
        let arch = if cfg!(target_arch = "aarch64") { "aarch64" } else { "x64" };
        let url = format!("https://api.adoptium.net/v3/binary/latest/{major}/ga/{os}/{arch}/jre/hotspot/normal/eclipse");
        let archive = base.join("runtime").join(format!("java{major}.{}", if cfg!(windows) { "zip" } else { "tar.gz" }));
        ui.log(format!("Pobieranie Javy {major}..."));
        download(ui, &url, &archive, None, &|d, t| ui.progress("Pobieranie Javy", if t > 0 { d as f64 / t as f64 } else { 0.0 })).await?;
        ui.log("Rozpakowywanie Javy...");
        let (a, d) = (archive.clone(), dir.clone());
        let r = blocking(move || unpack(&a, &d)).await?;
        let _ = std::fs::remove_file(&archive);
        if let Err(e) = r {
            let _ = std::fs::remove_dir_all(&dir);
            return Err(format!("Nie udało się rozpakować Javy: {e}"));
        }
        bin = find(&dir);
        if bin.is_none() {
            let _ = std::fs::remove_dir_all(&dir);
            return Err("Java po rozpakowaniu jest niekompletna – spróbuj ponownie.".into());
        }
        ui.log(format!("Java {major} gotowa."));
    }
    let bin = bin.unwrap();
    let exe = |n: &str| bin.join(if cfg!(windows) { format!("{n}.exe") } else { "java".into() });
    Ok(Java { java: exe("java"), javaw: exe("javaw") })
}
