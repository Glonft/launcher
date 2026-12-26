//! Doprowadza folder gry do stanu z manifestu: pobiera brakujące i zmienione pliki, usuwa zbędne z managedDirs.
use crate::ctx::*;
use crate::download::{download, missing, Item};
use crate::manifest::enabled_addons;
use crate::seed::{self, Seed};
use crate::util::*;
use futures_util::{stream, TryStreamExt};
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, AtomicUsize, Ordering::Relaxed};

const PARALLEL: usize = 6;

fn walk(dir: &Path, out: &mut Vec<PathBuf>) {
    for e in std::fs::read_dir(dir).into_iter().flatten().flatten() {
        match e.file_type() {
            Ok(t) if t.is_dir() => walk(&e.path(), out),
            _ => out.push(e.path()),
        }
    }
}
/// Klucz do porównań ścieżek (Windows nie rozróżnia wielkości liter).
fn key(p: &Path) -> String {
    let s = p.to_string_lossy();
    if cfg!(windows) { s.to_lowercase() } else { s.into_owned() }
}

pub async fn sync_modpack(m: &Value, dir: &Path, ui: &Ui, choices: &Obj) -> Res<Vec<Seed>> {
    let dir = resolve(dir);
    let enabled = enabled_addons(m, choices);
    let disabled: Vec<&Value> = arr(&m["optional"]).iter().filter(|g| !enabled.iter().any(|e| std::ptr::eq(*e, *g))).collect();
    let files = arr(&m["files"]).iter().chain(enabled.iter().flat_map(|g| arr(&g["files"]).iter().filter(|f| !truthy(&f["seed"]))));

    let mut wanted = HashSet::new();
    let mut check = vec![];
    let mut rel = HashMap::new();
    let mut weight = HashMap::new();
    for f in files {
        let path = text(&f["path"]);
        let dest = safe_join(&dir, &path)?;
        wanted.insert(key(&dest));
        if f["overwrite"] == false && dest.exists() {
            continue; // np. options.txt – zostawiamy zmiany gracza
        }
        let sha1 = f["sha1"].as_str().filter(|s| is_sha1(s)).ok_or_else(|| format!("Błędny wpis w manifeście: {path}"))?;
        weight.insert(dest.clone(), num_or(&f["size"], 1.0).max(1.0) as u64);
        rel.insert(dest.clone(), path);
        check.push(Item { url: text(&f["url"]), dest, sha1: Some(sha1.into()) });
    }
    let todo = missing(check).await?;

    // wyłączone dodatki – usuń ich pliki (także spoza managedDirs, np. shaderpacks/)
    for g in &disabled {
        for f in arr(&g["files"]).iter().filter(|f| !truthy(&f["seed"])) {
            let dest = safe_join(&dir, &text(&f["path"]))?;
            if !wanted.contains(&key(&dest)) && dest.exists() {
                std::fs::remove_file(&dest).map_err(es)?;
                ui.log(format!("Wyłączony dodatek „{}”: usunięto {}", text(&g["name"]), text(&f["path"])));
            }
        }
    }

    let managed: Vec<String> = match m["managedDirs"].as_array() {
        Some(a) => a.iter().map(text).collect(),
        None => vec!["mods".into()],
    };
    for d in managed {
        let mut found = vec![];
        walk(&safe_join(&dir, &d)?, &mut found);
        for f in found {
            // mody gracza („Moje mody”) obsługuje player_mods.rs
            if f.parent() == Some(&dir.join("mods")) && file_name(&f).starts_with(crate::player_mods::PREFIX) {
                continue;
            }
            if !wanted.contains(&key(&f)) {
                std::fs::remove_file(&f).map_err(es)?;
                ui.log(format!("Usunięto: {}", f.strip_prefix(&dir).unwrap_or(&f).display()));
            }
        }
    }

    // kilka plików naraz; pasek postępu według bajtów, nie liczby plików
    let count = todo.len();
    let total: u64 = todo.iter().map(|i| weight[&i.dest]).sum::<u64>().max(1);
    let (started, bytes) = (AtomicUsize::new(0), AtomicU64::new(0));
    let (started, bytes, rel, weight) = (&started, &bytes, &rel, &weight);
    stream::iter(todo.into_iter().map(Ok::<_, String>))
        .try_for_each_concurrent(PARALLEL, |i| async move {
            ui.check_cancel()?;
            let path = &rel[&i.dest];
            ui.log(format!("Pobieranie ({}/{count}): {path}", started.fetch_add(1, Relaxed) + 1));
            let w = weight[&i.dest];
            let mine = AtomicU64::new(0);
            download(ui, &i.url, &i.dest, i.sha1.as_deref(), &|d, t| {
                let now = if t > 0 { (w as f64 * d as f64 / t as f64) as u64 } else { 0 };
                let before = mine.swap(now, Relaxed);
                // po ponownej próbie licznik pliku cofa się do zera
                let sum = bytes.fetch_add(now.wrapping_sub(before), Relaxed).wrapping_add(now.wrapping_sub(before));
                if now == w || (now >> 18) != (before >> 18) {
                    ui.progress(format!("Pobieranie {}", base_name(path)), sum as f64 / total as f64);
                }
            }).await
        })
        .await?;
    ui.log(if count > 0 { format!("Zaktualizowano {count} plików.") } else { "Paczka jest aktualna.".into() });

    seed::cleanup_disabled(&disabled, &dir, ui)?;
    seed::apply_ready(seed::files(&enabled, &dir)?, &dir, ui)
}
