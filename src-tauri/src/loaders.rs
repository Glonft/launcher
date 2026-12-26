//! Silniki gry: vanilla, Fabric i NeoForge.
use crate::ctx::*;
use crate::download::download;
use crate::util::*;
use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use std::process::Stdio;
use tokio::io::{AsyncBufReadExt, AsyncRead, BufReader};

pub fn label(t: &str) -> &str {
    match t {
        "vanilla" => "Minecraft (bez modów)",
        "fabric" => "Fabric",
        "neoforge" => "NeoForge",
        other => other,
    }
}
pub fn kind(m: &Value) -> String {
    Some(text(&m["loader"]["type"])).filter(|s| !s.is_empty()).unwrap_or("vanilla".into()).to_lowercase()
}
pub fn version_json(dir: &Path, id: &str) -> PathBuf {
    dir.join("versions").join(id).join(format!("{id}.json"))
}

/// Polecenie bez migającego okna konsoli na Windowsie.
pub fn command(exe: &Path) -> tokio::process::Command {
    #[allow(unused_mut)]
    let mut c = tokio::process::Command::new(exe);
    #[cfg(windows)]
    c.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    c
}
async fn pipe_log(r: Option<impl AsyncRead + Unpin>, ui: &Ui) {
    let Some(r) = r else { return };
    let mut r = BufReader::new(r);
    let mut line = vec![];
    while r.read_until(b'\n', &mut line).await.is_ok_and(|n| n > 0) {
        ui.log(String::from_utf8_lossy(&line).trim_end());
        line.clear();
    }
}
async fn run(java: &Path, installer: &Path, flag: &str, dir: &Path, ui: &Ui) -> bool {
    let ch = command(java).arg("-jar").arg(installer).arg(flag).arg(dir).current_dir(dir.join("cache"))
        .stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped()).kill_on_drop(true).spawn();
    let mut ch = match ch {
        Ok(c) => c,
        Err(e) => {
            ui.log(e.to_string());
            return false;
        }
    };
    let (o, e) = (ch.stdout.take(), ch.stderr.take());
    tokio::join!(pipe_log(o, ui), pipe_log(e, ui));
    ch.wait().await.is_ok_and(|s| s.success())
}

async fn neoforge(dir: &Path, v: &str, java: &Path, ui: &Ui) -> Res<String> {
    let id = format!("neoforge-{v}");
    let json_file = version_json(dir, &id);
    if json_file.exists() {
        return Ok(id);
    }
    // instalator wymaga tego pliku w folderze docelowym
    let profiles = dir.join("launcher_profiles.json");
    if !profiles.exists() {
        write_atomic(&profiles, br#"{"profiles":{}}"#)?;
    }
    let installer = dir.join("cache").join(format!("neoforge-{v}-installer.jar"));
    ui.log(format!("Pobieranie instalatora NeoForge {v}..."));
    download(ui, &format!("https://maven.neoforged.net/releases/net/neoforged/neoforge/{v}/neoforge-{v}-installer.jar"), &installer, None, &|_, _| {}).await?;
    ui.log("Instalowanie NeoForge (pierwsze uruchomienie może potrwać kilka minut)...");
    let ok = run(java, &installer, "--install-client", dir, ui).await || run(java, &installer, "--installClient", dir, ui).await;
    if !ok || !json_file.exists() {
        // bez tego następny start uznałby niedokończoną instalację za gotową
        let _ = std::fs::remove_file(&json_file);
        return Err("Instalacja NeoForge nie powiodła się – zobacz log.".into());
    }
    Ok(id)
}

async fn fabric(dir: &Path, mc: &str, v: &str, ui: &Ui) -> Res<String> {
    let id = format!("fabric-loader-{v}-{mc}");
    if version_json(dir, &id).exists() {
        return Ok(id);
    }
    ui.log(format!("Pobieranie Fabric {v} dla MC {mc}..."));
    let r = http().get(format!("https://meta.fabricmc.net/v2/versions/loader/{mc}/{v}/profile/json")).send().await
        .map_err(|e| format!("Brak połączenia z serwerem Fabric ({}).", net(e)))?;
    match r.status().as_u16() {
        400 | 404 => return Err(format!("Fabric {v} nie istnieje dla Minecraft {mc} – sprawdź \"loader.version\" w pack.json.")),
        c if c >= 300 => return Err(format!("Serwer Fabric odpowiedział HTTP {c}.")),
        _ => {}
    }
    let p: Value = r.json().await.map_err(net)?;
    if p["id"] != *id || !p["libraries"].is_array() {
        return Err("Serwer Fabric zwrócił niepoprawny profil wersji.".into());
    }
    write_atomic(&version_json(dir, &id), serde_json::to_string_pretty(&p).map_err(es)?.as_bytes())?;
    ui.log(format!("Fabric gotowy ({id})."));
    Ok(id)
}

/// Argumenty JVM z pliku wersji (module path, --add-opens itd.) – bez nich NeoForge nie wystartuje.
fn jvm_args(dir: &Path, id: &str) -> Res<Vec<String>> {
    let j = read_json(&version_json(dir, id)).ok_or("Uszkodzony plik wersji silnika – użyj „Napraw instalację”.")?;
    let lib = dir.join("libraries");
    Ok(arr(&j["arguments"]["jvm"]).iter().filter_map(Value::as_str) // wpisy warunkowe (rules) pomijamy
        .map(|a| a.replace("${library_directory}", &lib.to_string_lossy())
            .replace("${classpath_separator}", if cfg!(windows) { ";" } else { ":" })
            .replace("${version_name}", id)).collect())
}

pub struct Loader {
    pub version_id: Option<String>,
    pub jvm_args: Vec<String>,
}
pub async fn ensure(dir: &Path, m: &Value, java: &Path, ui: &Ui) -> Res<Loader> {
    let mc = text(&m["minecraft"]);
    let v = text(&m["loader"]["version"]);
    let ok = |s: &str| !s.is_empty() && s.chars().all(|c| c.is_ascii_alphanumeric() || ".+-_".contains(c));
    if !ok(&mc) {
        return Err("pack.json: brak albo zła wersja \"minecraft\".".into());
    }
    let id = match kind(m).as_str() {
        "vanilla" => {
            ui.log(format!("Silnik: Minecraft {mc} (bez modów)"));
            return Ok(Loader { version_id: None, jvm_args: vec![] });
        }
        k @ ("fabric" | "neoforge") if !ok(&v) => return Err(format!("pack.json: brak \"loader.version\" dla {}.", label(k))),
        "fabric" => fabric(dir, &mc, &v, ui).await?,
        "neoforge" => neoforge(dir, &v, java, ui).await?,
        _ => return Err(format!("Nieobsługiwany silnik {}. Obsługiwane: vanilla, fabric, neoforge.", json!(m["loader"]["type"]))),
    };
    Ok(Loader { jvm_args: jvm_args(dir, &id)?, version_id: Some(id) })
}
