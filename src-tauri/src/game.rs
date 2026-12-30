//! Pliki Minecrafta i komenda startowa (dawniej biblioteka minecraft-launcher-core).
//! Układ folderów zostaje ten sam, więc po przejściu z wersji Electron nic nie pobiera się od nowa.
use crate::accounts::LaunchAuth;
use crate::ctx::*;
use crate::download::{download_all, missing, Item};
use crate::loaders::{version_json, Loader};
use crate::util::*;
use serde_json::Value;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use tokio::io::AsyncBufReadExt;

const VERSIONS: &str = "https://piston-meta.mojang.com/mc/game/version_manifest_v2.json";
const RESOURCES: &str = "https://resources.download.minecraft.net";

pub struct Launch<'a> {
    pub dir: &'a Path,
    pub mc: &'a str,
    pub loader: &'a Loader,
    pub auth: &'a LaunchAuth,
    pub settings: &'a Value,
    pub server: String,
    /// adres skinów w panelu (pusty = bez łatki)
    pub skins: String,
}

/// Kosmetyki rysuje łatka z agent/, sprawdzona na tej wersji gry. Na innej nie dostaje klucza i niczego nie rysuje.
const COSMETICS_MC: &str = "1.21.1";
/// Zmienna z kluczem do czytania kosmetyków. Nie argument, bo argumenty trafiają do logu, który gracze wklejają na Discordzie.
pub fn cosmetics_env(mc: &str, ticket: &Value) -> Option<(&'static str, String)> {
    ticket["cosmetics"].as_str().filter(|_| mc == COSMETICS_MC).map(|k| ("LAUNCHER_COSMETICS_KEY", k.into()))
}

fn os() -> &'static str {
    if cfg!(windows) { "windows" } else if cfg!(target_os = "macos") { "osx" } else { "linux" }
}
/// Zasady „rules” z plików wersji Mojang.
fn allowed(lib: &Value) -> bool {
    let Some(rules) = lib["rules"].as_array() else { return true };
    rules.iter().fold(false, |ok, r| {
        let name = r["os"]["name"].as_str().is_none_or(|n| n == os());
        let arch = r["os"]["arch"].as_str().is_none_or(|a| a == if cfg!(target_arch = "aarch64") { "arm64" } else { std::env::consts::ARCH });
        if name && arch && r["features"].is_null() { r["action"] == "allow" } else { ok }
    })
}
/// „grupa:nazwa:wersja[:klasyfikator]” → ścieżka w libraries/
fn maven_path(name: &str) -> Option<String> {
    let (name, ext) = name.split_once('@').unwrap_or((name, "jar"));
    let p: Vec<&str> = name.split(':').collect();
    let (g, a, v) = (p.first()?, p.get(1)?, p.get(2)?);
    let c = p.get(3).map(|c| format!("-{c}")).unwrap_or_default();
    Some(format!("{}/{a}/{v}/{a}-{v}{c}.{ext}", g.replace('.', "/")))
}
fn minor(id: &str) -> Option<u32> {
    // 1.21.1 → 21; nowe numery (26.1) traktujemy jak najnowsze
    let mut p = id.split('.');
    let first: u32 = p.next()?.parse().ok()?;
    if first > 1 { Some(first.max(21)) } else { p.next()?.parse().ok() }
}

const SKINS_DIR: &str = "libraries/launcher/skiny";
/// Łatka skinów (źródła w agent/): gra pokazuje skiny ustawione w launcherze bez żadnego moda.
/// Zwraca argument Javy albo None, gdy ta wersja gry jej nie obsługuje. Ścieżka jest względna (gra startuje w swoim
/// folderze), żeby nie przeszkadzały w niej spacje ani polskie znaki. Leży wśród bibliotek gry, żeby gracz nie widział
/// osobnego folderu; obok niej łatka zapisuje listę ostatnich skinów.
fn skins_patch(dir: &Path, mc: &str, root: &str) -> Res<Option<String>> {
    let home = dir.join(SKINS_DIR);
    // dawne miejsca (do 0.16.1 i do 0.16.2); usuwamy z nich tylko pliki launchera
    for old in ["libraries/pl/melinasmp/skiny", "skiny"].map(|d| dir.join(d)) {
        if !old.is_dir() {
            continue;
        }
        const LAST: &str = "skiny-ostatnie.properties";
        if !home.join(LAST).exists() && std::fs::create_dir_all(&home).is_ok() {
            let _ = std::fs::rename(old.join(LAST), home.join(LAST));
        }
        for f in ["skiny.jar", LAST] {
            let _ = std::fs::remove_file(old.join(f));
        }
        // tylko puste
        let mut d = Some(old.as_path());
        while let Some(p) = d.filter(|p| *p != dir && std::fs::remove_dir(p).is_ok()) {
            d = p.parent();
        }
    }
    if root.is_empty() || !patchable(mc) {
        return Ok(None);
    }
    let jar = include_bytes!("../resources/skiny.jar");
    let f = home.join("skiny.jar");
    if std::fs::read(&f).ok().as_deref() != Some(&jar[..]) {
        write_atomic(&f, jar)?;
    }
    Ok(Some(format!("-javaagent:{SKINS_DIR}/skiny.jar={root}")))
}
/// Minecraft 1.20.3 i nowsze – wcześniej biblioteka skinów wyglądała inaczej.
fn patchable(mc: &str) -> bool {
    match minor(mc) {
        Some(20) => mc.split('.').nth(2).and_then(|p| p.parse().ok()).is_some_and(|p: u32| p >= 3),
        m => m.is_some_and(|m| m > 20),
    }
}

async fn version(l: &Launch<'_>, file: &Path) -> Res<Value> {
    if let Some(v) = read_json(file).filter(|v| v["downloads"].is_object()) {
        return Ok(v);
    }
    let list = get_json(VERSIONS).await.map_err(|e| format!("Nie można pobrać listy wersji Minecrafta: {e}"))?;
    let url = arr(&list["versions"]).iter().find(|v| v["id"] == l.mc).and_then(|v| v["url"].as_str())
        .ok_or_else(|| format!("Nie ma wersji Minecrafta {}.", l.mc))?;
    let v = get_json(url).await.map_err(|e| format!("Nie można pobrać opisu wersji Minecrafta: {e}"))?;
    write_atomic(file, serde_json::to_string_pretty(&v).map_err(es)?.as_bytes())?;
    Ok(v)
}

struct Lib {
    item: Item,
    on_classpath: bool,
}
fn libraries(list: &[Value], root: &Path, skip: &dyn Fn(&str) -> bool) -> Res<Vec<Lib>> {
    let mut out = vec![];
    for lib in list.iter().filter(|l| allowed(l)) {
        let name = text(&lib["name"]);
        if skip(name.split(':').nth(1).unwrap_or("")) {
            continue;
        }
        let art = &lib["downloads"]["artifact"];
        let path = match art["path"].as_str() {
            Some(p) => p.to_owned(),
            None if lib["downloads"].is_object() => continue, // same natives (stare wersje) – niżej
            None => maven_path(&name).ok_or_else(|| format!("Zła nazwa biblioteki: {name}"))?,
        };
        let url = match (art["url"].as_str(), lib["url"].as_str()) {
            (Some(u), _) if !u.is_empty() => u.to_owned(),
            (_, Some(base)) => format!("{}/{path}", base.trim_end_matches('/')),
            _ => String::new(), // tworzona przez instalator NeoForge
        };
        let sha1 = art["sha1"].as_str().or(lib["sha1"].as_str()).filter(|s| is_sha1(s)).map(Into::into);
        out.push(Lib { item: Item { url, dest: safe_join(root, &path)?, sha1 }, on_classpath: true });
    }
    Ok(out)
}

/// Natives dla wersji sprzed 1.19 (nowsze mają je w zwykłych bibliotekach).
async fn natives(l: &Launch<'_>, v: &Value, ui: &Ui) -> Res<PathBuf> {
    if minor(&text(&v["id"])).is_none_or(|m| m >= 19) {
        return Ok(l.dir.to_path_buf());
    }
    let dir = l.dir.join("natives").join(text(&v["id"]));
    if !is_empty_dir(&dir) {
        return Ok(dir);
    }
    let items: Vec<Item> = arr(&v["libraries"]).iter().filter(|x| allowed(x)).filter_map(|x| {
        let c = &x["downloads"]["classifiers"];
        let n = &c[format!("natives-{}", os())];
        Some(Item { url: n["url"].as_str()?.into(), dest: dir.join(base_name(n["path"].as_str()?)), sha1: n["sha1"].as_str().map(Into::into) })
    }).collect();
    let jars: Vec<PathBuf> = items.iter().map(|i| i.dest.clone()).collect();
    download_all(ui, items, 8, |d, t, _| ui.progress("Pobieranie: natives", d as f64 / t as f64)).await?;
    let out = dir.clone();
    blocking(move || -> Res<()> {
        for j in jars {
            zip::ZipArchive::new(std::fs::File::open(&j).map_err(es)?).map_err(es)?.extract(&out).map_err(es)?;
            let _ = std::fs::remove_file(j);
        }
        Ok(())
    }).await??;
    Ok(dir)
}

/// Pobiera wszystko, czego brakuje, i zwraca pełną listę argumentów dla Javy.
pub async fn prepare(l: &Launch<'_>, ui: &Ui) -> Res<Vec<String>> {
    let id = l.loader.version_id.as_deref().unwrap_or(l.mc);
    let vdir = l.dir.join("versions").join(id);
    let v = version(l, &vdir.join(format!("{}.json", l.mc))).await?;
    let custom = match &l.loader.version_id {
        Some(c) => read_json(&version_json(l.dir, c)).ok_or("Uszkodzony plik wersji silnika. Użyj „Napraw instalację”.")?,
        None => Value::Null,
    };
    let natives = natives(l, &v, ui).await?;

    // biblioteki silnika mają pierwszeństwo przed tymi z Minecrafta (o tej samej nazwie)
    let root = l.dir.join("libraries");
    let own: Vec<String> = arr(&custom["libraries"]).iter().map(|x| text(&x["name"]).split(':').nth(1).unwrap_or("").to_owned()).collect();
    let mut libs = libraries(arr(&custom["libraries"]), &root, &|_| false)?;
    libs.extend(libraries(arr(&v["libraries"]), &root, &|n| own.iter().any(|o| o == n))?);
    let client = &v["downloads"]["client"];
    let jar = vdir.join(format!("{id}.jar"));
    libs.push(Lib { item: Item { url: text(&client["url"]), dest: jar.clone(), sha1: client["sha1"].as_str().map(Into::into) }, on_classpath: false });

    let sep = if cfg!(windows) { ";" } else { ":" };
    let mut cp: Vec<String> = vec![];
    for x in libs.iter().filter(|x| x.on_classpath) {
        let p = x.item.dest.to_string_lossy().into_owned();
        if !cp.contains(&p) {
            cp.push(p);
        }
    }
    cp.push(jar.to_string_lossy().into_owned());

    let todo = missing(libs.into_iter().map(|x| x.item).collect()).await?;
    if let Some(x) = todo.iter().find(|x| x.url.is_empty() && !x.dest.exists()) {
        return Err(format!("Brakuje pliku silnika {}. Użyj „Napraw instalację”.", file_name(&x.dest)));
    }
    ui.check_cancel()?;
    download_all(ui, todo.into_iter().filter(|x| !x.url.is_empty()).collect(), 8, |d, t, _| ui.progress("Pobieranie: classes", d as f64 / t as f64)).await?;

    // zasoby (dźwięki, języki)
    let assets = l.dir.join("assets");
    let index_file = assets.join("indexes").join(format!("{id}.json"));
    let ai = &v["assetIndex"];
    let idx = missing(vec![Item { url: text(&ai["url"]), dest: index_file.clone(), sha1: ai["sha1"].as_str().map(Into::into) }]).await?;
    download_all(ui, idx, 1, |_, _, _| {}).await?;
    let index = read_json(&index_file).ok_or("Uszkodzona lista zasobów Minecrafta. Spróbuj ponownie.")?;
    let mut objs = vec![];
    for (name, o) in index["objects"].as_object().into_iter().flatten() {
        let h = o["hash"].as_str().filter(|h| is_sha1(h)).ok_or_else(|| format!("Zła suma zasobu {name}"))?;
        objs.push(Item { url: format!("{RESOURCES}/{}/{h}", &h[..2]), dest: assets.join("objects").join(&h[..2]).join(h), sha1: Some(h.into()) });
    }
    ui.progress("Pobieranie: assets", 0.0);
    let todo = missing(objs).await?;
    ui.check_cancel()?;
    download_all(ui, todo, 24, |d, t, _| {
        if d % 20 == 0 || d == t {
            ui.progress("Pobieranie: assets", d as f64 / t as f64);
        }
    }).await?;
    let legacy = matches!(v["assets"].as_str(), Some("legacy" | "pre-1.6"));
    if legacy {
        for (name, o) in index["objects"].as_object().into_iter().flatten() {
            let h = text(&o["hash"]);
            let to = safe_join(&l.dir.join("resources"), name)?;
            if !to.exists() {
                std::fs::create_dir_all(to.parent().unwrap_or(l.dir)).map_err(es)?;
                std::fs::copy(assets.join("objects").join(&h[..2]).join(&h), &to).map_err(es)?;
            }
        }
    }

    // ---- argumenty ----
    let s = l.settings;
    let mb = |k: &str, d: f64| (num_or(&s[k], d) * 1024.0).round() as u64;
    let mut a: Vec<String> = vec![
        "-XX:-UseAdaptiveSizePolicy".into(), "-XX:-OmitStackTraceInFastThrow".into(),
        "-Dfml.ignorePatchDiscrepancies=true".into(), "-Dfml.ignoreInvalidMinecraftCertificates=true".into(),
        format!("-Djava.library.path={}", natives.display()),
        format!("-Xmx{}M", mb("maxRamGB", 4.0)), format!("-Xms{}M", mb("minRamGB", 2.0)),
        match os() {
            "windows" => "-XX:HeapDumpPath=MojangTricksIntelDriversForPerformance_javaw.exe_minecraft.exe.heapdump",
            "osx" => "-XstartOnFirstThread",
            _ => "-Xss1M",
        }.into(),
    ];
    a.extend(l.loader.jvm_args.iter().cloned());
    match skins_patch(l.dir, l.mc, &l.skins) {
        Ok(p) => a.extend(p),
        Err(e) => ui.log(format!("Skiny z launchera nie będą widoczne w grze: {e}")),
    }
    a.extend(text(&s["jvmArgs"]).split_whitespace().map(Into::into));
    if matches!(minor(l.mc), Some(17 | 18)) {
        a.push("-Dlog4j2.formatMsgNoLookups=true".into());
    }
    // luka Log4Shell w starszych wersjach: konfiguracja od Mojang
    let log4j = match minor(l.mc) {
        Some(12..=16) => Some(("log4j2_112-116.xml", "02937d122c86ce73319ef9975b58896fc1b491d1")),
        Some(7..=11) => Some(("log4j2_17-111.xml", "dd2b723346a8dcd48e7f4d245f6bf09e98db9696")),
        _ => None,
    };
    if let Some((f, h)) = log4j {
        let it = Item { url: format!("https://launcher.mojang.com/v1/objects/{h}/{f}"), dest: l.dir.join(f), sha1: Some(h.into()) };
        download_all(ui, missing(vec![it]).await?, 1, |_, _, _| {}).await?;
        a.push(format!("-Dlog4j.configurationFile={f}"));
    }
    a.extend(["-cp".into(), cp.join(sep)]);
    let main = custom["mainClass"].as_str().or(v["mainClass"].as_str()).ok_or("Plik wersji nie ma klasy głównej.")?;
    a.push(main.into());

    let words = |x: &Value| -> Vec<String> {
        match x["minecraftArguments"].as_str() {
            Some(m) => m.split(' ').map(Into::into).collect(),
            None => arr(&x["arguments"]["game"]).iter().filter_map(Value::as_str).map(Into::into).collect(),
        }
    };
    let mut game = words(&custom);
    if !game.iter().any(|x| x == "--username") {
        game.extend(words(&v));
    }
    let asset_root = if legacy { l.dir.join("resources") } else { assets };
    let u = l.auth;
    let fields: [(&str, String); 14] = [
        ("${auth_access_token}", u.token.clone()), ("${auth_session}", u.token.clone()), ("${auth_player_name}", u.name.clone()),
        ("${auth_uuid}", u.uuid.clone()), ("${auth_xuid}", if u.xuid.is_empty() { "0".into() } else { u.xuid.clone() }), ("${user_properties}", "{}".into()),
        ("${user_type}", u.user_type.into()), ("${version_name}", l.mc.into()), ("${assets_index_name}", id.into()),
        ("${game_directory}", l.dir.to_string_lossy().into()), ("${assets_root}", asset_root.to_string_lossy().into()),
        ("${game_assets}", asset_root.to_string_lossy().into()), ("${version_type}", "release".into()), ("${clientid}", u.client_token.clone()),
    ];
    for g in &mut game {
        if let Some((_, val)) = fields.iter().find(|(k, _)| k == g) {
            g.clone_from(val);
        }
    }
    a.extend(game);
    if truthy(&s["fullscreen"]) {
        a.push("--fullscreen".into());
    } else {
        a.extend(["--width".into(), text(&s["width"]), "--height".into(), text(&s["height"])]);
    }
    // szybkie dołączanie: od 1.20 quickPlay, wcześniej --server
    if minor(l.mc).is_none_or(|m| m >= 20) {
        a.extend(["--quickPlayMultiplayer".into(), l.server.clone()]);
    } else if let Some((h, p)) = l.server.rsplit_once(':') {
        a.extend(["--server".into(), h.into(), "--port".into(), p.into()]);
    }
    Ok(a)
}

/// Uruchamia grę; jej wyjście trafia do logu. Gra działa dalej, gdy launcher zostanie zamknięty.
pub fn spawn(javaw: &Path, args: &[String], dir: &Path, env: Option<(&str, String)>, ui: &Ui) -> Res<tokio::process::Child> {
    let mut c = crate::loaders::command(javaw);
    c.args(args).envs(env).current_dir(dir).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped());
    #[cfg(unix)]
    c.process_group(0);
    // AppImage podstawia własne biblioteki – gra ma używać systemowych
    if std::env::var_os("APPIMAGE").is_some() {
        for k in ["LD_LIBRARY_PATH", "GTK_PATH", "GIO_MODULE_DIR", "GDK_PIXBUF_MODULE_FILE", "GTK_EXE_PREFIX", "GTK_DATA_PREFIX", "GTK_IM_MODULE_FILE", "GSETTINGS_SCHEMA_DIR"] {
            c.env_remove(k);
        }
    }
    let mut ch = c.spawn().map_err(|e| format!("Nie udało się uruchomić gry: {e}"))?;
    tokio::spawn(pump(ch.stdout.take(), ui.clone()));
    tokio::spawn(pump(ch.stderr.take(), ui.clone()));
    Ok(ch)
}
async fn pump(r: Option<impl tokio::io::AsyncRead + Unpin>, ui: Ui) {
    let Some(r) = r else { return };
    let mut r = tokio::io::BufReader::with_capacity(32 * 1024, r);
    loop {
        // całe linie, które już przyszły, jednym zdarzeniem – gra potrafi wypisać ich tysiące na sekundę
        let mut buf = vec![];
        match r.read_until(b'\n', &mut buf).await {
            Ok(0) | Err(_) => return,
            Ok(_) => {}
        }
        if let Some(n) = r.buffer().iter().rposition(|b| *b == b'\n') {
            buf.extend_from_slice(&r.buffer()[..=n]);
            r.consume(n + 1);
        }
        ui.log(String::from_utf8_lossy(&buf).trim_end());
    }
}

/// Komenda do logu – bez tokenu konta (logi gracze wklejają na Discordzie).
pub fn printable(args: &[String], auth: &LaunchAuth) -> String {
    let s = args.join(" ");
    if auth.user_type == "msa" && !auth.token.is_empty() { s.replace(&auth.token, "***") } else { s }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn klucz_kosmetykow() {
        let t = json!({ "cosmetics": "k" });
        assert_eq!(cosmetics_env("1.21.1", &t).unwrap().1, "k");
        assert!(cosmetics_env("1.21.4", &t).is_none() && cosmetics_env("1.21.1", &json!({})).is_none());
    }
    #[test]
    fn sciezki_maven() {
        assert_eq!(maven_path("net.fabricmc:fabric-loader:0.16.0").unwrap(), "net/fabricmc/fabric-loader/0.16.0/fabric-loader-0.16.0.jar");
        assert_eq!(maven_path("a.b:c:1:natives@zip").unwrap(), "a/b/c/1/c-1-natives.zip");
    }
    #[test]
    fn zasady() {
        assert!(allowed(&json!({})));
        assert!(allowed(&json!({ "rules": [{ "action": "allow", "os": { "name": os() } }] })));
        assert!(!allowed(&json!({ "rules": [{ "action": "allow", "os": { "name": "inny" } }] })));
        assert!(allowed(&json!({ "rules": [{ "action": "allow" }, { "action": "disallow", "os": { "name": "inny" } }] })));
        assert!(!allowed(&json!({ "rules": [{ "action": "allow" }, { "action": "disallow", "os": { "name": os() } }] })));
    }
    #[test]
    fn latka_skinow() {
        let ok: Vec<_> = ["1.16.5", "1.20", "1.20.2", "1.20.3", "1.20.6", "1.21", "1.21.1", "26.4.1"].into_iter().filter(|v| patchable(v)).collect();
        assert_eq!(ok, ["1.20.3", "1.20.6", "1.21", "1.21.1", "26.4.1"]);
        let dir = std::env::temp_dir().join(format!("latka-{}", uuid::Uuid::new_v4()));
        // stary folder „skiny” znika, lista ostatnich skinów przechodzi do nowego
        let (old, home) = (dir.join("skiny"), dir.join(SKINS_DIR));
        std::fs::create_dir_all(&old).unwrap();
        std::fs::write(old.join("skiny.jar"), "x").unwrap();
        std::fs::write(old.join("skiny-ostatnie.properties"), "ala=slim").unwrap();
        assert_eq!(skins_patch(&dir, "1.21.1", "https://a/").unwrap().unwrap(), "-javaagent:libraries/launcher/skiny/skiny.jar=https://a/");
        assert!(home.join("skiny.jar").exists() && !old.exists());
        assert_eq!(std::fs::read_to_string(home.join("skiny-ostatnie.properties")).unwrap(), "ala=slim");
        // cudze pliki w nim zostają
        std::fs::create_dir_all(&old).unwrap();
        std::fs::write(old.join("skiny.jar"), "x").unwrap();
        std::fs::write(old.join("moj.png"), "x").unwrap();
        skins_patch(&dir, "1.20.1", "https://a/").unwrap();
        assert!(old.join("moj.png").exists() && !old.join("skiny.jar").exists());
        assert!(skins_patch(&dir, "1.21.1", "").unwrap().is_none());
        std::fs::remove_dir_all(dir).unwrap();
    }
    #[test]
    fn numery_wersji() {
        assert_eq!((minor("1.21.1"), minor("1.16.5"), minor("26.1")), (Some(21), Some(16), Some(26)));
    }
}
