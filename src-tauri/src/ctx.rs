//! Wspólny kontekst: wysyłanie zdarzeń do okna, „Anuluj”, klient HTTP i konfiguracja z config.json.
use crate::folders::{self, Dirs};
use crate::util::*;
use serde_json::{json, Value};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, OnceLock};
use std::time::Duration;

pub const VERSION: &str = env!("LAUNCHER_VERSION");
pub const UA: &str = "melinasmp-launcher";
pub const CANCELLED: &str = "Anulowano.";

type Emit = dyn Fn(&str, Value) + Send + Sync;

#[derive(Clone)]
pub struct Ui {
    emit: Arc<Emit>,
    cancel: Arc<AtomicBool>,
}
impl Ui {
    pub fn new(emit: impl Fn(&str, Value) + Send + Sync + 'static) -> Self {
        Ui { emit: Arc::new(emit), cancel: Arc::default() }
    }
    pub fn send(&self, ch: &str, v: Value) {
        (self.emit)(ch, v)
    }
    pub fn log(&self, m: impl AsRef<str>) {
        if !m.as_ref().is_empty() {
            self.send("log", json!(m.as_ref()));
        }
    }
    pub fn progress(&self, label: impl AsRef<str>, value: f64) {
        self.send("progress", json!({ "label": label.as_ref(), "value": value }));
    }
    pub fn state(&self, s: &str) {
        self.send("state", json!(s));
    }
    pub fn set_cancel(&self, on: bool) {
        self.cancel.store(on, Ordering::SeqCst)
    }
    pub fn check_cancel(&self) -> Res<()> {
        if self.cancel.load(Ordering::SeqCst) { Err(CANCELLED.into()) } else { Ok(()) }
    }
}

pub fn config() -> &'static Value {
    static C: OnceLock<Value> = OnceLock::new();
    C.get_or_init(|| serde_json::from_str(include_str!("../../config.json")).expect("config.json"))
}
pub fn cfg_str(k: &str) -> &'static str {
    config()[k].as_str().unwrap_or("")
}

pub fn app_data() -> PathBuf {
    let var = |k: &str| std::env::var_os(k).filter(|s| !s.is_empty()).map(PathBuf::from);
    if cfg!(windows) {
        var("APPDATA").unwrap_or_else(std::env::temp_dir)
    } else {
        var("XDG_CONFIG_HOME").or_else(|| var("HOME").map(|h| h.join(".config"))).unwrap_or_else(std::env::temp_dir)
    }
}
static DIRS: OnceLock<Dirs> = OnceLock::new();
/// Na samym początku programu: foldery gracza dostają obecną nazwę launchera (patrz folders.rs).
pub fn init_dirs() {
    DIRS.get_or_init(|| folders::prepare(&app_data(), cfg_str("dataDirName"), cfg_str("gameDirName"), VERSION));
}
fn dirs() -> &'static Dirs {
    // bez init_dirs (testy) tylko ścieżki, bez ruszania dysku
    DIRS.get_or_init(|| Dirs { data: app_data().join(cfg_str("dataDirName")), game: app_data().join(cfg_str("gameDirName")) })
}
/// Konta, ustawienia, skiny i motywy gracza.
pub fn user_data() -> PathBuf {
    dirs().data.clone()
}
pub fn default_game_dir() -> PathBuf {
    dirs().game.clone()
}

pub fn http() -> &'static reqwest::Client {
    static H: OnceLock<reqwest::Client> = OnceLock::new();
    H.get_or_init(|| {
        reqwest::Client::builder()
            .user_agent(UA)
            .connect_timeout(Duration::from_secs(20))
            .read_timeout(Duration::from_secs(60))
            .build()
            .expect("klient HTTP")
    })
}
/// Opis błędu sieci razem z przyczyną (samo „error sending request” nic nie mówi).
pub fn net(e: reqwest::Error) -> String {
    let e = e.without_url();
    let mut s = e.to_string();
    let mut src = std::error::Error::source(&e);
    while let Some(x) = src {
        s = format!("{s}: {x}");
        src = x.source();
    }
    s
}
pub async fn get_ok(url: &str) -> Res<reqwest::Response> {
    let r = http().get(url).send().await.map_err(net)?;
    if !r.status().is_success() {
        return Err(format!("HTTP {}", r.status().as_u16()));
    }
    Ok(r)
}
pub async fn get_json(url: &str) -> Res<Value> {
    get_ok(url).await?.json().await.map_err(net)
}
/// Mały plik do pamięci, z limitem rozmiaru sprawdzanym w trakcie.
pub async fn get_bytes(url: &str, max: usize, too_big: &str) -> Res<Vec<u8>> {
    let mut r = get_ok(url).await?;
    let mut out = Vec::new();
    while let Some(c) = r.chunk().await.map_err(net)? {
        out.extend_from_slice(&c);
        if out.len() > max {
            return Err(too_big.into());
        }
    }
    Ok(out)
}
