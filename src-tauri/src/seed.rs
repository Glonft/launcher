//! Duże pliki „startowe” z dodatków (np. teren Distant Horizons przygotowany przez admina).
//!  - gra je zmienia, więc pamiętamy tylko, którą wersję od admina już wgraliśmy (.launcher-seed.json),
//!  - pobierają się w tle, z wznawianiem; wgrywane są przy następnym starcie gry,
//!  - przed podmianą robimy kopię danych gracza (<plik>.kopia); wyłączenie dodatku nie kasuje danych gracza.
use crate::ctx::*;
use crate::folders::state_file;
use crate::util::*;
use futures_util::StreamExt;
use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use std::time::Duration;
use tokio::io::AsyncWriteExt;

const STATE: &str = "seed.json";
const MARGIN: u64 = 300 * 1024 * 1024;

pub struct Seed {
    group: String,
    path: String,
    url: String,
    dest: PathBuf,
    size: u64,
    sha256: Option<String>,
    sha1: String,
}
struct Paths {
    part: PathBuf,
    ready: PathBuf,
    marker: PathBuf,
    backup: PathBuf,
}
fn paths(dest: &Path) -> Paths {
    let add = |s: &str| {
        let mut p = dest.as_os_str().to_owned();
        p.push(s);
        PathBuf::from(p)
    };
    Paths { part: add(".melina-new.part"), ready: add(".melina-new"), marker: add(".melina-new.json"), backup: add(".kopia") }
}
impl Seed {
    fn hash(&self) -> String {
        match &self.sha256 {
            Some(h) => format!("sha256:{h}"),
            None => format!("sha1:{}", self.sha1),
        }
    }
}

pub fn files(groups: &[&Value], dir: &Path) -> Res<Vec<Seed>> {
    let mut out = vec![];
    for g in groups {
        for f in arr(&g["files"]).iter().filter(|f| truthy(&f["seed"])) {
            let path = text(&f["path"]);
            out.push(Seed {
                group: text(&g["name"]), url: text(&f["url"]), dest: safe_join(dir, &path)?, path,
                size: num_or(&f["size"], 0.0) as u64,
                sha256: f["sha256"].as_str().filter(|s| !s.is_empty()).map(str::to_lowercase),
                sha1: text(&f["sha1"]).to_lowercase(),
            });
        }
    }
    Ok(out)
}

/// Przed startem gry: wgrywa w pełni pobrane nowe wersje. Zwraca to, co trzeba jeszcze pobrać.
pub fn apply_ready(seeds: Vec<Seed>, dir: &Path, ui: &Ui) -> Res<Vec<Seed>> {
    let file = state_file(dir, STATE);
    let mut state = read_json(&file).filter(Value::is_object).unwrap_or_else(|| json!({}));
    let mut todo = vec![];
    for f in seeds {
        let want = f.hash();
        let p = paths(&f.dest);
        if p.ready.exists() && p.marker.exists() {
            if read_json(&p.marker).is_some_and(|m| m["hash"] == *want) {
                if f.dest.exists() {
                    let _ = std::fs::remove_file(&p.backup);
                    std::fs::rename(&f.dest, &p.backup).map_err(es)?;
                    ui.log(format!("„{}”: Twoje dotychczasowe dane zapisano jako {}", f.group, file_name(&p.backup)));
                }
                std::fs::rename(&p.ready, &f.dest).map_err(es)?;
                let _ = std::fs::remove_file(&p.marker);
                state[&f.path] = json!({ "hash": want, "installed": now_ms() });
                write_atomic(&file, serde_json::to_string_pretty(&state).map_err(es)?.as_bytes())?;
                ui.log(format!("„{}”: wgrano {}", f.group, f.path));
                continue;
            }
            // stara, nieaktualna wersja czekająca na wgranie
            let _ = std::fs::remove_file(&p.ready);
            let _ = std::fs::remove_file(&p.marker);
        }
        if state[&f.path]["hash"] == *want && f.dest.exists() {
            continue;
        }
        todo.push(f);
    }
    Ok(todo)
}

/// Sprząta niedokończone pobierania dodatków, które gracz wyłączył.
pub fn cleanup_disabled(disabled: &[&Value], dir: &Path, ui: &Ui) -> Res<()> {
    for f in files(disabled, dir)? {
        let p = paths(&f.dest);
        for t in [p.part, p.ready, p.marker] {
            if t.exists() && std::fs::remove_file(&t).is_ok() {
                ui.log(format!("Wyłączony dodatek „{}”: przerwano pobieranie", f.group));
            }
        }
    }
    Ok(())
}

enum Fail {
    NoSpace(String),
    Net,
    Other(String),
}

async fn resumable(f: &Seed, on: &(dyn Fn(u64, u64) + Send + Sync)) -> Result<(), Fail> {
    let o = |e: std::io::Error| Fail::Other(e.to_string());
    let p = paths(&f.dest);
    let parent = f.dest.parent().unwrap_or(&f.dest).to_path_buf();
    tokio::fs::create_dir_all(&parent).await.map_err(o)?;
    let mut have = tokio::fs::metadata(&p.part).await.map(|m| m.len()).unwrap_or(0);
    if f.size > 0 && have > f.size {
        tokio::fs::remove_file(&p.part).await.map_err(o)?;
        have = 0;
    }
    if f.size == 0 || have < f.size {
        if f.size > 0 {
            let need = f.size - have + MARGIN;
            if let Ok(free) = fs4::available_space(&parent) {
                if free < need {
                    return Err(Fail::NoSpace(format!("Za mało miejsca na dysku na „{}”: potrzeba {:.1} GB, wolne {:.1} GB.", f.group, need as f64 / 1e9, free as f64 / 1e9)));
                }
            }
        }
        let mut rq = http().get(&f.url);
        if have > 0 {
            rq = rq.header("Range", format!("bytes={have}-"));
        }
        let r = rq.send().await.map_err(|_| Fail::Net)?;
        let code = r.status().as_u16();
        if code == 416 {
            let _ = tokio::fs::remove_file(&p.part).await;
            return Err(Fail::Other("Serwer odrzucił wznowienie – spróbuję od początku.".into()));
        }
        if !r.status().is_success() {
            return Err(Fail::Other(format!("HTTP {code} przy pobieraniu {}", base_name(&f.path))));
        }
        let append = code == 206 && have > 0;
        if !append {
            have = 0;
        }
        let total = if f.size > 0 { f.size } else { r.content_length().unwrap_or(0) + have };
        let out = tokio::fs::OpenOptions::new().create(true).write(true).append(append).truncate(!append).open(&p.part).await.map_err(o)?;
        let mut out = tokio::io::BufWriter::with_capacity(1 << 20, out);
        let mut s = r.bytes_stream();
        let mut done = have;
        let mut failed = false;
        while let Some(c) = s.next().await {
            let Ok(c) = c else { failed = true; break };
            out.write_all(&c).await.map_err(o)?;
            done += c.len() as u64;
            on(done, total);
        }
        out.flush().await.map_err(o)?; // także po zerwaniu – od tego miejsca wznowimy
        if failed {
            return Err(Fail::Net);
        }
    }
    let size = tokio::fs::metadata(&p.part).await.map_err(o)?.len();
    if f.size > 0 && size != f.size {
        return Err(Fail::Other(format!("Niepełny plik ({size}/{} B) – dokończę przy następnym uruchomieniu.", f.size)));
    }
    let (part, is256) = (p.part.clone(), f.sha256.is_some());
    let got = blocking(move || if is256 { sha256_file(&part) } else { sha1_file(&part) }).await.and_then(|x| x).map_err(Fail::Other)?;
    if &got != f.sha256.as_ref().unwrap_or(&f.sha1) {
        let _ = tokio::fs::remove_file(&p.part).await;
        return Err(Fail::Other(format!("Uszkodzony plik {} – pobiorę go od nowa.", base_name(&f.path))));
    }
    tokio::fs::rename(&p.part, &p.ready).await.map_err(o)?;
    write_atomic(&p.marker, json!({ "hash": f.hash() }).to_string().as_bytes()).map_err(Fail::Other)
}

/// Pobiera pliki w tle; postęp jako zdarzenie „seed” (null na koniec).
pub async fn download_in_background(todo: Vec<Seed>, ui: Ui) {
    for f in &todo {
        let size = if f.size > 0 { format!(" ({:.2} GB)", f.size as f64 / 1e9) } else { String::new() };
        ui.log(format!("„{}”: pobieranie w tle {}{size}...", f.group, base_name(&f.path)));
        for attempt in 1..=3u64 {
            let last = std::sync::Mutex::new(None::<std::time::Instant>);
            let on = |done: u64, total: u64| {
                // okno nie potrzebuje więcej niż kilku odświeżeń na sekundę
                let mut l = last.lock().unwrap_or_else(|e| e.into_inner());
                if l.is_none_or(|t| t.elapsed() > Duration::from_millis(200)) || done == total {
                    *l = Some(std::time::Instant::now());
                    ui.send("seed", json!({ "name": f.group, "done": done, "total": total }));
                }
            };
            match resumable(f, &on).await {
                Ok(()) => {
                    ui.log(format!("„{}”: pobrano. Zostanie wgrane przy następnym uruchomieniu gry.", f.group));
                    break;
                }
                Err(Fail::NoSpace(e)) => {
                    ui.log(format!("„{}”: {e}", f.group));
                    break;
                }
                Err(Fail::Net) => ui.log(format!("„{}”: przerwane połączenie, wznawiam…", f.group)),
                Err(Fail::Other(e)) => ui.log(format!("„{}”: {e}", f.group)),
            }
            if attempt < 3 {
                tokio::time::sleep(Duration::from_secs(3 * attempt)).await;
            }
        }
    }
    ui.send("seed", Value::Null);
}
