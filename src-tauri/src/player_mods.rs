//! „Moje mody” – mody, shadery i paczki tekstur dodane przez gracza (z Modrinth albo z dysku).
//!
//! Pliki leżą w <gra>/mods-gracza/ (shadery i paczki tekstur w podfolderach), lista w lista.json.
//! Przed startem gry włączone pozycje są kopiowane z przedrostkiem „gracz-” do mods/, shaderpacks/ albo resourcepacks/.
use crate::ctx::*;
use crate::folders::state_file;
use crate::jar;
use crate::re;
use crate::util::*;
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};
use std::io::Cursor;
use std::path::{Path, PathBuf};

const API: &str = "https://api.modrinth.com/v2";
pub const PREFIX: &str = "gracz-";
pub const IRIS: &str = "YL57xq9U"; // projekt Iris Shaders na Modrinth
pub const KINDS: [&str; 3] = ["mod", "shader", "resourcepack"];

pub fn kind_of(s: &str) -> &'static str {
    KINDS.into_iter().find(|k| *k == s).unwrap_or("mod")
}
fn target(kind: &str) -> &'static str {
    match kind {
        "shader" => "shaderpacks",
        "resourcepack" => "resourcepacks",
        _ => "mods",
    }
}
fn loaders<'a>(kind: &str, loader: &'a str) -> [&'a str; 1] {
    match kind {
        "shader" => ["iris"],
        "resourcepack" => ["minecraft"],
        _ => [loader],
    }
}
fn safe_name(n: &str) -> String {
    let s = re!(r"[^A-Za-z0-9._+-]").replace_all(n, "_");
    Some(take(s.trim_start_matches('.'), 120)).filter(|s| !s.is_empty()).unwrap_or("plik".into())
}
fn kind(m: &Value) -> &'static str {
    kind_of(m["kind"].as_str().unwrap_or("mod"))
}

async fn api(rq: reqwest::RequestBuilder) -> Res<Value> {
    let r = rq.header("User-Agent", "Glonft/melinasmp-launcher").send().await.map_err(|e| format!("Modrinth: {}", net(e)))?;
    if !r.status().is_success() {
        return Err(format!("Modrinth: HTTP {}", r.status().as_u16()));
    }
    r.json().await.map_err(net)
}
fn url(path: &[&str], q: &[(&str, String)]) -> reqwest::Url {
    let mut u = reqwest::Url::parse(API).expect("API");
    u.path_segments_mut().expect("API").extend(path);
    if !q.is_empty() {
        u.query_pairs_mut().extend_pairs(q);
    }
    u
}
async fn file(u: &str) -> Res<Vec<u8>> {
    get_bytes(u, 1 << 30, "Plik jest za duży.").await.map_err(|e| format!("Pobieranie: {e}"))
}

fn block_msg(name: &str, reason: &str) -> String {
    let r = if reason.is_empty() { String::new() } else { format!(" ({reason})") };
    format!("{name} jest zablokowany przez administrację serwera{r}.")
}
fn find_block<'a>(blocked: &'a [Value], project: Option<&str>, mod_id: Option<&str>) -> Option<&'a Value> {
    let by_project = |b: &&Value| project.is_some() && b["projectId"].as_str() == project;
    let by_mod = |b: &&Value| mod_id.is_some_and(|m| b["modId"].as_str().is_some_and(|x| x.eq_ignore_ascii_case(m)));
    blocked.iter().find(by_project).or_else(|| blocked.iter().find(by_mod))
}

pub struct PlayerMods {
    game: PathBuf,
    dir: PathBuf,
    blocked: Vec<Value>,
    pub pack: HashSet<String>,
}

impl PlayerMods {
    pub fn new(game: &Path, m: &Value) -> Self {
        PlayerMods { game: game.into(), dir: game.join("mods-gracza"), blocked: arr(&m["blockedMods"]).to_vec(), pack: HashSet::new() }
    }
    fn store(&self, kind: &str) -> PathBuf {
        if kind == "mod" { self.dir.clone() } else { self.dir.join(target(kind)) }
    }
    fn stored(&self, m: &Value) -> PathBuf {
        // nazwa z pliku na dysku gracza – tylko sam plik, bez folderów
        self.store(kind(m)).join(base_name(&text(&m["file"])))
    }
    pub fn list(&self) -> Vec<Value> {
        let l = read_json(&self.dir.join("lista.json")).unwrap_or(Value::Null);
        arr(&l).iter().filter(|m| m.is_object()).cloned().map(|mut m| {
            let b = find_block(&self.blocked, m["projectId"].as_str(), m["modId"].as_str());
            let why = b.map(|b| b["reason"].as_str().filter(|r| !r.is_empty()).unwrap_or("zablokowany"));
            m["blocked"] = json!(why);
            m["kind"] = json!(kind(&m));
            m
        }).collect()
    }
    fn save(&self, mut list: Vec<Value>) -> Res<()> {
        for m in &mut list {
            m.as_object_mut().map(|o| o.shift_remove("blocked"));
        }
        write_atomic(&self.dir.join("lista.json"), serde_json::to_string_pretty(&list).map_err(es)?.as_bytes())
    }

    // ---------- Modrinth ----------

    pub async fn search(&self, q: &str, mc: &str, loader: &str, o: &Value) -> Res<Value> {
        let kind = kind_of(o["kind"].as_str().unwrap_or(""));
        let mut f = vec![json!([format!("project_type:{kind}")]), json!([format!("versions:{mc}")])];
        match kind {
            "mod" => f.push(json!([format!("categories:{loader}")])),
            "shader" => f.push(json!(["categories:iris"])),
            _ => {}
        }
        if let Some(c) = o["category"].as_str().filter(|c| re!(r"^[a-z0-9-]{2,30}$").is_match(c)) {
            f.push(json!([format!("categories:{c}")]));
        }
        let sort = o["sort"].as_str().filter(|s| ["downloads", "newest", "updated", "relevance"].contains(s))
            .unwrap_or(if q.is_empty() { "downloads" } else { "relevance" });
        let offset = num_or(&o["offset"], 0.0).clamp(0.0, 2000.0) as u32;
        let d = api(http().get(url(&["search"], &[("limit", "20".into()), ("offset", offset.to_string()), ("index", sort.into()), ("query", q.into()), ("facets", json!(f).to_string())]))).await?;
        let hits: Vec<Value> = arr(&d["hits"]).iter().filter(|h| find_block(&self.blocked, h["project_id"].as_str(), None).is_none()).map(|h| json!({
            "id": h["project_id"], "slug": h["slug"], "title": h["title"], "description": h["description"], "icon": h["icon_url"],
            "downloads": h["downloads"], "author": h["author"], "kind": kind,
            "needsServer": kind == "mod" && h["server_side"] == "required",
            "serverOnly": kind == "mod" && h["client_side"] == "unsupported",
        })).collect();
        Ok(json!({ "total": d["total_hits"], "hits": hits }))
    }

    /// Dodaje projekt razem z wymaganymi zależnościami. Zwraca nazwy dodanych.
    pub async fn add_modrinth(&self, project: &str, mc: &str, loader: &str, kind: &'static str) -> Res<Vec<String>> {
        if self.pack.contains(project) {
            return Err("Ten mod jest już w paczce serwera, nie trzeba go dodawać.".into());
        }
        let mut added = vec![];
        // (projekt, rodzaj, przez kogo wymagany, głębokość)
        let mut queue = vec![(project.to_owned(), kind, None::<String>, 0)];
        while let Some((id, k, by, depth)) = queue.pop() {
            match self.add_one(&id, mc, loader, k, by.as_deref()).await {
                Ok(None) => {}
                Ok(Some((name, entry, deps))) => {
                    added.push(name);
                    if depth < 4 {
                        queue.extend(deps.into_iter().rev().map(|d| (d, "mod", Some(entry.clone()), depth + 1)));
                    }
                }
                Err(e) if by.is_none() => return Err(e),
                Err(e) => added.push(format!("(nie udało się dodać wymaganego moda: {e})")),
            }
        }
        Ok(added)
    }
    async fn add_one(&self, id: &str, mc: &str, loader: &str, kind: &str, by: Option<&str>) -> Res<Option<(String, String, Vec<String>)>> {
        if self.pack.contains(id) {
            return Ok(None); // zależność, którą paczka już ma
        }
        let mut list = self.list();
        if let Some(m) = list.iter_mut().find(|m| m["projectId"] == id) {
            if let Some(by) = by.filter(|b| !arr(&m["requiredBy"]).iter().any(|r| r == b)) {
                let mut r = arr(&m["requiredBy"]).to_vec();
                r.push(json!(by));
                m["requiredBy"] = r.into();
                self.save(list)?;
            }
            return Ok(None);
        }
        let ld = json!(loaders(kind, loader)).to_string();
        let versions = |mc: Option<&str>| {
            let mut q = vec![("loaders", ld.clone())];
            q.extend(mc.map(|v| ("game_versions", json!([v]).to_string())));
            api(http().get(url(&["project", id, "version"], &q)))
        };
        let (p, mut all) = tokio::try_join!(api(http().get(url(&["project", id], &[]))), versions(Some(mc)))?;
        let title = text(&p["title"]);
        if let Some(b) = find_block(&self.blocked, Some(id), None) {
            return Err(block_msg(&title, &text(&b["reason"])));
        }
        let mut note = String::new();
        // shadery i paczki tekstur często nie mają oznaczonej każdej wersji gry – wtedy bierzemy najnowszą
        if arr(&all).is_empty() && kind != "mod" {
            all = versions(None).await?;
            note = format!(" (nieoznaczona dla MC {mc})");
        }
        let v = arr(&all).iter().find(|x| x["version_type"] == "release").or(arr(&all).first()).ok_or_else(|| {
            format!("{title} nie ma wersji na Minecraft {mc}{}.", if kind == "mod" { format!(" ({loader})") } else { String::new() })
        })?;
        let f = arr(&v["files"]).iter().find(|f| truthy(&f["primary"])).or(arr(&v["files"]).first()).ok_or("Modrinth nie podał pliku.")?;
        let buf = file(&text(&f["url"])).await?;
        let sha1 = sha1_hex(&buf);
        if f["hashes"]["sha1"].as_str().is_some_and(|h| h != sha1) {
            return Err(format!("Uszkodzony plik {}. Spróbuj jeszcze raz.", text(&f["filename"])));
        }
        let name = safe_name(&text(&f["filename"]));
        write_atomic(&self.store(kind).join(&name), &buf)?;
        let mod_id = if kind == "mod" { jar::mod_info(Cursor::new(&buf)).ok().and_then(|i| i.id) } else { None };
        let entry = format!("mr:{id}");
        self.push(json!({
            "id": entry, "kind": kind, "projectId": id, "source": "modrinth", "name": title, "version": text(&v["version_number"]) + &note,
            "file": name, "sha1": sha1, "modId": mod_id, "enabled": true, "requiredBy": by.into_iter().collect::<Vec<_>>(), "icon": p["icon_url"],
            "needsServer": kind == "mod" && (p["server_side"] == "required" || p["client_side"] == "unsupported"),
        }))?;
        let deps = arr(&v["dependencies"]).iter().filter(|d| d["dependency_type"] == "required").filter_map(|d| d["project_id"].as_str().map(Into::into)).collect();
        Ok(Some((title, entry, deps)))
    }
    fn push(&self, e: Value) -> Res<()> {
        let mut l = self.list();
        l.retain(|m| !(m["kind"] == e["kind"] && m["file"] == e["file"]));
        l.push(e);
        self.save(l)
    }

    /// Czy jest Iris (u gracza albo w paczce) – potrzebny do shaderów.
    pub fn has_iris(&self, pack_ids: &HashSet<String>) -> bool {
        pack_ids.contains("iris") || self.list().iter().any(|m| m["projectId"] == IRIS || m["modId"] == "iris")
    }

    // ---------- z dysku ----------

    /// .jar = mod, .zip = shader albo paczka tekstur (rozpoznawane po zawartości). Zwraca nazwę.
    pub fn add_file(&self, p: &Path, loader: &str) -> Res<String> {
        let name = file_name(p);
        let lower = name.to_lowercase();
        let (is_jar, is_zip) = (lower.ends_with(".jar"), lower.ends_with(".zip"));
        if !is_jar && !is_zip {
            return Err("Wybierz plik .jar (mod) albo .zip (shader / paczka tekstur).".into());
        }
        let size = std::fs::metadata(p).map_err(es)?.len();
        let max = if is_jar { 100 } else { 500 };
        if size > max * 1024 * 1024 {
            return Err(format!("Plik jest za duży (maks. {max} MB)."));
        }
        let buf = std::fs::read(p).map_err(es)?;
        let (kind, info) = if is_jar {
            let i = jar::mod_info(Cursor::new(&buf))?;
            let l = i.loader.ok_or("To nie wygląda na mod do Minecrafta (brak opisu moda w pliku).")?;
            if l != loader {
                let nice = |s: &str| if s == "neoforge" { "NeoForge".into() } else { s[..1].to_uppercase() + &s[1..] };
                return Err(format!("To mod dla {}, a serwer używa {}.", nice(l), nice(loader)));
            }
            if let Some(b) = find_block(&self.blocked, None, i.id.as_deref()) {
                return Err(block_msg(i.name.as_deref().unwrap_or(&name), &text(&b["reason"])));
            }
            ("mod", i)
        } else {
            let z = jar::open(Cursor::new(&buf)).map_err(|_| "To nie jest poprawny plik .zip.")?;
            let kind = if z.file_names().any(|n| re!(r"^([^/]+/)?shaders/").is_match(n)) {
                "shader"
            } else if z.file_names().any(|n| re!(r"^([^/]+/)?pack\.mcmeta$").is_match(n)) {
                "resourcepack"
            } else {
                return Err("Ten .zip nie wygląda ani na shader, ani na paczkę tekstur.".into());
            };
            (kind, Default::default())
        };
        let hash = sha1_hex(&buf);
        if self.list().iter().any(|m| m["sha1"] == *hash) {
            return Err("To jest już na liście.".into());
        }
        let stored = safe_name(&name);
        write_atomic(&self.store(kind).join(&stored), &buf)?;
        let title = info.name.unwrap_or_else(|| stored[..stored.len() - 4].into());
        self.push(json!({
            "id": format!("dysk:{}", &hash[..12]), "kind": kind, "source": "dysk", "name": title, "version": info.version.unwrap_or_default(),
            "file": stored, "sha1": hash, "modId": info.id, "enabled": true, "requiredBy": [],
        }))?;
        Ok(title)
    }

    // ---------- zarządzanie ----------

    pub fn set_enabled(&self, id: &str, on: bool) -> Res<()> {
        let mut l = self.list();
        let m = l.iter_mut().find(|m| m["id"] == id).ok_or("Nie ma takiej pozycji.")?;
        if let Some(b) = m["blocked"].as_str().filter(|_| on) {
            return Err(block_msg(&text(&m["name"]), if b == "zablokowany" { "" } else { b }));
        }
        m["enabled"] = json!(on);
        self.save(l)
    }
    pub fn remove(&self, id: &str) -> Res<()> {
        let mut l = self.list();
        let mut queue = vec![json!(id)];
        while let Some(id) = queue.pop() {
            let Some(i) = l.iter().position(|m| m["id"] == id) else { continue };
            let m = l.remove(i);
            let _ = std::fs::remove_file(self.stored(&m));
            // mody dodane automatycznie tylko dla tego moda – też do kosza
            for d in &mut l {
                if let Some(r) = d["requiredBy"].as_array_mut().filter(|r| r.contains(&id)) {
                    r.retain(|x| *x != id);
                    if r.is_empty() {
                        queue.push(d["id"].clone());
                    }
                }
            }
        }
        self.save(l)
    }

    /// Aktualizacje z Modrinth (także dla plików z dysku, jeśli Modrinth zna ich hash).
    pub async fn updates(&self, mc: &str, loader: &str) -> Res<Vec<Value>> {
        let list = self.list();
        let mut out = vec![];
        for k in KINDS {
            let part: Vec<&Value> = list.iter().filter(|m| m["kind"] == k).collect();
            if part.is_empty() {
                continue;
            }
            let hashes: Vec<&Value> = part.iter().map(|m| &m["sha1"]).collect();
            let r = api(http().post(url(&["version_files", "update"], &[]))
                .json(&json!({ "hashes": hashes, "algorithm": "sha1", "loaders": loaders(k, loader), "game_versions": [mc] }))).await?;
            for m in part {
                let v = &r[text(&m["sha1"])];
                let Some(f) = arr(&v["files"]).iter().find(|f| truthy(&f["primary"])).or(arr(&v["files"]).first()) else { continue };
                if f["hashes"]["sha1"] != m["sha1"] {
                    out.push(json!({ "id": m["id"], "name": m["name"], "from": m["version"], "to": v["version_number"], "url": f["url"], "filename": f["filename"], "sha1": f["hashes"]["sha1"] }));
                }
            }
        }
        Ok(out)
    }
    pub async fn apply_update(&self, u: &Value) -> Res<()> {
        let link = text(&u["url"]);
        if !link.starts_with("https://cdn.modrinth.com/") {
            return Err("Niedozwolony adres aktualizacji.".into());
        }
        let buf = file(&link).await?;
        if u["sha1"] != *sha1_hex(&buf) {
            return Err(format!("Uszkodzony plik {}.", text(&u["filename"])));
        }
        let mut l = self.list();
        let Some(m) = l.iter_mut().find(|m| m["id"] == u["id"]) else { return Ok(()) };
        let name = safe_name(&text(&u["filename"]));
        let old = self.stored(m);
        let new = self.store(kind(m)).join(&name);
        write_atomic(&new, &buf)?;
        if old != new {
            let _ = std::fs::remove_file(old);
        }
        m["file"] = json!(name);
        m["sha1"] = u["sha1"].clone();
        m["version"] = u["to"].clone();
        self.save(l)
    }

    // ---------- przed startem gry ----------

    /// Kopiuje włączone pozycje gracza (gracz-*) do folderów gry i usuwa resztę gracz-*.
    pub fn install(&self, pack_ids: &HashSet<String>, without_mine: bool, ui: &Ui) -> Res<usize> {
        let mut want: HashMap<&str, HashMap<String, PathBuf>> = KINDS.into_iter().map(|k| (k, HashMap::new())).collect();
        for m in self.list().iter().filter(|m| truthy(&m["enabled"])) {
            let (k, name) = (kind(m), text(&m["name"]));
            if !m["blocked"].is_null() {
                ui.log(format!("Moje mody: „{name}” jest zablokowany przez administrację, pomijam."));
                continue;
            }
            if k == "mod" && without_mine {
                continue;
            }
            if k == "mod" && m["modId"].as_str().is_some_and(|i| pack_ids.contains(i)) {
                ui.log(format!("Moje mody: „{name}” jest już w paczce serwera, używam wersji z paczki."));
                continue;
            }
            let src = self.stored(m);
            if src.is_file() {
                want.get_mut(k).unwrap().insert(format!("{PREFIX}{}", file_name(&src)), src);
            }
        }
        for (k, map) in &want {
            let dir = self.game.join(target(k));
            std::fs::create_dir_all(&dir).map_err(es)?;
            for e in std::fs::read_dir(&dir).map_err(es)?.flatten() {
                let n = file_name(&e.path());
                if n.starts_with(PREFIX) && !map.contains_key(&n) {
                    let p = e.path();
                    let _ = if p.is_dir() { std::fs::remove_dir_all(p) } else { std::fs::remove_file(p) };
                }
            }
            for (n, src) in map {
                let d = dir.join(n);
                let len = |p: &Path| std::fs::metadata(p).map(|m| m.len()).ok();
                if len(&d) != len(src) {
                    std::fs::copy(src, &d).map_err(es)?;
                }
            }
        }
        let n = want["mod"].len();
        if without_mine {
            ui.log("Uruchamiam bez Twoich modów.");
        } else if n > 0 {
            ui.log(format!("Moje mody: {n} włączonych."));
        }
        Ok(n)
    }
}

/// Informacje o modach z paczki (nazwa, wersja, modId) – z pamięcią podręczną po hashu.
pub fn pack_mod_info(dir: &Path, m: &Value) -> Vec<Value> {
    let cache_file = state_file(dir, "modids.json");
    let cache = read_json(&cache_file).unwrap_or(Value::Null);
    let mut next = Obj::new();
    let mut out = vec![];
    for f in arr(&m["files"]) {
        let path = text(&f["path"]);
        if !re!(r"(?i)^mods/[^/]+\.jar$").is_match(&path) {
            continue;
        }
        let sha1 = text(&f["sha1"]);
        let mut info = cache[&sha1].clone();
        let known = info.is_object();
        if !known {
            let i = safe_join(dir, &path).ok().and_then(|p| std::fs::File::open(p).ok())
                .and_then(|f| jar::mod_info(std::io::BufReader::new(f)).ok());
            let missing = i.is_none();
            let i = i.unwrap_or_default();
            info = json!({ "id": i.id, "name": i.name, "version": i.version });
            if missing {
                // pliku jeszcze nie ma – nie zapamiętujemy pustych danych
                out.push(entry(&path, f, &info));
                continue;
            }
        }
        out.push(entry(&path, f, &info));
        next.insert(sha1, info);
    }
    if !next.is_empty() && cache.as_object() != Some(&next) {
        let _ = write_atomic(&cache_file, Value::Object(next).to_string().as_bytes());
    }
    out
}
fn entry(path: &str, f: &Value, info: &Value) -> Value {
    json!({ "file": &path[5..], "sha1": f["sha1"], "size": f["size"], "id": info["id"], "name": info["name"], "version": info["version"] })
}
pub fn pack_mod_ids(dir: &Path, m: &Value) -> HashSet<String> {
    pack_mod_info(dir, m).iter().filter_map(|x| x["id"].as_str().map(Into::into)).collect()
}

/// Projekty Modrinth, które są już w paczce serwera – żeby nie dało się ich dodać drugi raz.
/// Najpierw z adresu pliku, resztę po SHA-1 jednym zapytaniem; wynik zapamiętany dla wersji paczki.
pub async fn pack_projects(dir: &Path, m: &Value) -> Vec<String> {
    let Some(files) = m["files"].as_array() else { return vec![] };
    let cache_file = state_file(dir, "packprojects.json");
    let key = format!("{}|{}", text(&m["version"]), files.len());
    if let Some(c) = read_json(&cache_file).filter(|c| c["key"] == *key && c["ids"].is_array()) {
        return arr(&c["ids"]).iter().map(text).collect();
    }
    let mut ids: Vec<String> = vec![];
    let mut unknown = vec![];
    for f in files.iter().filter(|f| re!(r"(?i)^(mods|shaderpacks|resourcepacks)/[^/]+$").is_match(f["path"].as_str().unwrap_or(""))) {
        if let Some(c) = re!(r"^https://cdn\.modrinth\.com/data/([A-Za-z0-9]{8})/").captures(f["url"].as_str().unwrap_or("")) {
            ids.push(c[1].into());
        } else if let Some(h) = f["sha1"].as_str().filter(|h| is_sha1(h)) {
            unknown.push(h.to_lowercase());
        }
    }
    let mut complete = true;
    for part in unknown.chunks(200) {
        match api(http().post(url(&["version_files"], &[])).json(&json!({ "hashes": part, "algorithm": "sha1" }))).await {
            Ok(r) => ids.extend(r.as_object().into_iter().flatten().filter_map(|(_, v)| v["project_id"].as_str().map(Into::into))),
            Err(_) => complete = false,
        }
    }
    ids.sort();
    ids.dedup();
    if complete {
        let _ = write_atomic(&cache_file, json!({ "key": key, "ids": ids }).to_string().as_bytes());
    }
    ids
}

/// Ikona moda jako data: URL, zapamiętana w <gra>/.launcher-icons/. Brak ikony = pusty plik.
pub fn jar_icon(dir: &Path, file: &str, sha1: &str) -> Option<String> {
    let key = if is_sha1(sha1) { sha1.into() } else { safe_name(file) };
    let cache = state_file(dir, "icons").join(format!("{key}.png"));
    let png = match std::fs::read(&cache) {
        Ok(b) => b,
        Err(_) => {
            let f = std::fs::File::open(safe_join(&dir.join("mods"), file).ok()?).ok()?;
            let b = jar::icon(std::io::BufReader::new(f)).unwrap_or_default();
            let _ = write_atomic(&cache, &b);
            b
        }
    };
    (!png.is_empty()).then(|| data_url("image/png", &png))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::jar::tests::zip_of;
    #[test]
    fn dodaj_wlacz_usun() {
        let g = std::env::temp_dir().join(format!("melina-pm-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(g.join("mods")).unwrap();
        let jar = |id: &str| zip_of(&[("META-INF/neoforge.mods.toml", format!("[[mods]]\nmodId=\"{id}\"\ndisplayName=\"{id}\"\nversion=\"1\"\n").as_bytes())]);
        let ui = Ui::new(|_, _| {});
        let pm = PlayerMods::new(&g, &json!({ "blockedMods": [{ "modId": "XRay", "reason": "oszustwo" }] }));
        std::fs::write(g.join("moj mod.jar"), jar("mapa")).unwrap();
        std::fs::write(g.join("x.jar"), jar("xray")).unwrap();
        std::fs::write(g.join("s.zip"), zip_of(&[("Pack/shaders/a.fsh", b"")])).unwrap();
        assert_eq!(pm.add_file(&g.join("moj mod.jar"), "neoforge").unwrap(), "mapa");
        assert!(pm.add_file(&g.join("moj mod.jar"), "neoforge").unwrap_err().contains("już na liście"));
        assert!(pm.add_file(&g.join("x.jar"), "neoforge").unwrap_err().contains("(oszustwo)"));
        assert!(pm.add_file(&g.join("x.jar"), "fabric").unwrap_err().contains("NeoForge"));
        pm.add_file(&g.join("s.zip"), "neoforge").unwrap();
        std::fs::write(g.join("mods/gracz-stary.jar"), "").unwrap();
        std::fs::write(g.join("mods/z-paczki.jar"), "").unwrap();
        assert_eq!(pm.install(&HashSet::new(), false, &ui).unwrap(), 1);
        assert!(g.join("mods/gracz-moj_mod.jar").exists() && g.join("shaderpacks/gracz-s.zip").exists());
        assert!(!g.join("mods/gracz-stary.jar").exists() && g.join("mods/z-paczki.jar").exists());
        assert_eq!(pm.install(&["mapa".to_string()].into(), false, &ui).unwrap(), 0);
        // zmiana przy włączonej grze: pliki, których gra używa, zostają nietknięte aż do następnego startu
        pm.install(&HashSet::new(), false, &ui).unwrap();
        std::fs::write(g.join("nowy.jar"), jar("nowy")).unwrap();
        pm.add_file(&g.join("nowy.jar"), "neoforge").unwrap();
        let old = text(&pm.list().iter().find(|m| m["modId"] == "mapa").unwrap()["id"]);
        pm.remove(&old).unwrap();
        assert!(g.join("mods/gracz-moj_mod.jar").exists() && !g.join("mods/gracz-nowy.jar").exists());
        pm.install(&HashSet::new(), false, &ui).unwrap();
        assert!(!g.join("mods/gracz-moj_mod.jar").exists() && g.join("mods/gracz-nowy.jar").exists());
        pm.remove(&text(&pm.list().iter().find(|m| m["modId"] == "nowy").unwrap()["id"])).unwrap();
        pm.add_file(&g.join("moj mod.jar"), "neoforge").unwrap();
        let id = text(&pm.list().iter().find(|m| m["modId"] == "mapa").unwrap()["id"]);
        pm.set_enabled(&id, false).unwrap();
        pm.remove(&id).unwrap();
        assert_eq!(pm.list().len(), 1);
        assert!(!g.join("mods-gracza/moj_mod.jar").exists());
        std::fs::remove_dir_all(g).unwrap();
    }
}
