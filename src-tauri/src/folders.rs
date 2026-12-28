//! Foldery gracza noszą nazwę launchera, a tę można zmienić w panelu („Wydaj nową wersję launchera”).
//! Po takim wydaniu przy pierwszym starcie zmieniamy nazwy folderów, a konta, ustawienia i światy zostają w środku.
//!
//!  - folder danych launchera rozpoznajemy po pliku MARK, a nie po nazwie, więc można przeskoczyć dowolnie wiele zmian nazwy,
//!  - to zawsze zmiana nazwy w tym samym miejscu, nigdy kopiowanie ani kasowanie,
//!  - gdy się nie uda (np. gra jeszcze działa), zostaje stary folder, a następna próba jest przy kolejnym starcie,
//!  - cudzego folderu o tej samej nazwie nie ruszamy – bierzemy wtedy nazwę z numerem.
use crate::util::*;
use serde_json::{json, Value};
use std::path::{Path, PathBuf};

const MARK: &str = ".launcher.json";
const ID: &str = "pl.glonft.launcher";
/// Nazwy sprzed tej zmiany (launcher do 0.16.x) – tych dwóch stałych nie zmieniać.
const LEGACY_DATA: &str = "MelinaSMP Launcher";
const LEGACY_GAME: &str = ".melinasmp";

#[derive(Debug, PartialEq)]
pub struct Dirs {
    /// konta, ustawienia, skiny, motywy
    pub data: PathBuf,
    /// domyślny folder gry (gracz może wybrać inny)
    pub game: PathBuf,
}

fn mark(dir: &Path) -> Option<Value> {
    read_json(&dir.join(MARK)).filter(|m| m["id"] == ID)
}
fn set_mark(dir: &Path, version: &str, game: &str, move_to: Option<&str>) -> Res<()> {
    let m = json!({ "id": ID, "version": version, "gameDir": game, "moveTo": move_to });
    if mark(dir).as_ref() == Some(&m) {
        return Ok(());
    }
    write_atomic(&dir.join(MARK), m.to_string().as_bytes())
}
fn is_free(p: &Path) -> bool {
    std::fs::symlink_metadata(p).is_err() || (p.is_dir() && std::fs::read_dir(p).is_ok_and(|mut i| i.next().is_none()))
}
/// „Nazwa”, a gdy to miejsce zajmuje coś obcego – „Nazwa 2”, „Nazwa 3”…
fn pick(root: &Path, name: &str, sep: &str, ok: impl Fn(&Path) -> bool) -> PathBuf {
    let n = |i: u32| root.join(if i == 1 { name.into() } else { format!("{name}{sep}{i}") });
    (1..100).map(n).find(|p| ok(p)).unwrap_or_else(|| n(100))
}
fn rename(from: &Path, to: &Path) -> Res<()> {
    let _ = std::fs::remove_dir(to); // tylko pusty
    std::fs::rename(from, to).map_err(es)
}
/// Folder gry po usuniętych danych launchera: w środku leży nasz manifest paczki.
fn is_game(p: &Path) -> bool {
    read_json(&p.join("manifest.json")).is_some_and(|m| m["minecraft"].is_string() && m["files"].is_array())
}
/// Linux pozwala zmienić nazwę folderu działającej gry (Windows sam odmawia), więc sprawdzamy to sami.
fn in_use(dir: &Path) -> bool {
    cfg!(target_os = "linux")
        && std::fs::canonicalize(dir).is_ok_and(|d| {
            std::fs::read_dir("/proc").into_iter().flatten().flatten().any(|p| std::fs::read_link(p.path().join("cwd")).is_ok_and(|c| c.starts_with(&d)))
        })
}

/// Ustala oba foldery i w razie potrzeby zmienia ich nazwy. Wołane raz, zanim cokolwiek z nich czyta.
pub fn prepare(root: &Path, data_name: &str, game_name: &str, version: &str) -> Dirs {
    let marked = |p: &Path| mark(p).is_some();
    let ours = || std::fs::read_dir(root).into_iter().flatten().flatten().map(|e| e.path()).filter(|p| marked(p));
    let want = |own: &dyn Fn(&Path) -> bool| pick(root, data_name, " ", |p| own(p) || is_free(p));

    let mut data = want(&marked);
    if !marked(&data) {
        let last = |p: &PathBuf| std::fs::metadata(p.join(MARK)).and_then(|m| m.modified()).ok();
        let legacy = root.join(LEGACY_DATA);
        let old = ours().max_by_key(last).or_else(|| {
            // pierwszy start po wersji, która jeszcze nie oznaczała folderu
            let found = legacy.is_dir() && !is_free(&legacy);
            if found {
                let _ = set_mark(&legacy, "0.0.0", LEGACY_GAME, None);
            }
            found.then_some(legacy)
        });
        if let Some(old) = old {
            let newer_used_it = mark(&old).is_some_and(|m| newer(&text(&m["version"]), version));
            // bez znacznika (pełny dysk, brak praw) nie odnaleźlibyśmy folderu pod nową nazwą
            if !marked(&old) || newer_used_it || (old != data && rename(&old, &data).is_err()) {
                data = old;
            }
        }
    }
    let game = game_dir(root, &data, game_name, version);
    Dirs { data, game }
}

fn game_dir(root: &Path, data: &Path, name: &str, version: &str) -> PathBuf {
    let m = mark(data).unwrap_or(Value::Null);
    let known = |k: &str| m[k].as_str().filter(|n| !n.is_empty() && base_name(n) == *n && !matches!(*n, "." | "..")).map(|n| root.join(n));
    let mut cur = known("gameDir").unwrap_or_else(|| root.join(LEGACY_GAME));
    if newer(&text(&m["version"]), version) {
        return cur; // tych danych używa już nowszy launcher (np. zainstalowany obok starego portable)
    }
    let file = data.join("settings.json");
    let mut set = read_json(&file).filter(Value::is_object).unwrap_or(Value::Null);
    let mut point_to = |from: &Path, to: &Path| -> Res<()> {
        // folder wybrany przez gracza zostaje bez zmian
        if !set["gameDir"].as_str().is_some_and(|d| !d.is_empty() && same_path(Path::new(d), from)) {
            return Ok(());
        }
        set["gameDir"] = json!(to.to_string_lossy());
        write_atomic(&file, serde_json::to_string_pretty(&set).map_err(es)?.as_bytes())
    };

    // poprzedni start przerwany między zmianą nazwy a zapisem ustawień
    if let Some(to) = known("moveTo").filter(|to| to.is_dir() && !cur.exists()) {
        if point_to(&cur, &to).is_err() {
            return to;
        }
        cur = to;
    }
    let fresh = !cur.exists();
    let new = pick(root, name, "-", |p| *p == *cur || is_free(p) || (fresh && is_game(p)));
    let done = |dir: PathBuf| {
        let _ = set_mark(data, version, &file_name(&dir), None);
        dir
    };
    if new == cur {
        return done(cur);
    }
    if fresh {
        return if point_to(&cur, &new).is_ok() { done(new) } else { cur };
    }
    let inside = read_json(&file).and_then(|s| s["gameDir"].as_str().map(PathBuf::from))
        .is_some_and(|d| is_inside(&d, &cur) && !same_path(&d, &cur));
    if inside || in_use(&cur) || set_mark(data, version, &file_name(&cur), Some(&file_name(&new))).is_err() {
        return cur;
    }
    if rename(&cur, &new).is_err() {
        return done(cur);
    }
    if point_to(&cur, &new).is_err() && rename(&new, &cur).is_ok() {
        return done(cur);
    }
    done(new)
}

/// Plik pomocniczy launchera w folderze gry (do 0.16.x miał nazwę .melinasmp-…).
pub fn state_file(game: &Path, name: &str) -> PathBuf {
    let f = game.join(format!(".launcher-{name}"));
    if !f.exists() {
        let _ = std::fs::rename(game.join(format!("{LEGACY_GAME}-{name}")), &f);
    }
    f
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Tmp(PathBuf);
    impl Tmp {
        fn new() -> Self {
            let d = std::env::temp_dir().join(format!("launcher-dirs-{}", uuid::Uuid::new_v4()));
            std::fs::create_dir_all(&d).unwrap();
            Tmp(d)
        }
        fn put(&self, f: &str, s: &str) {
            write_atomic(&self.0.join(f), s.as_bytes()).unwrap();
        }
        fn read(&self, f: &str) -> String {
            std::fs::read_to_string(self.0.join(f)).unwrap_or_default()
        }
        fn list(&self) -> Vec<String> {
            let mut v: Vec<_> = std::fs::read_dir(&self.0).unwrap().flatten().map(|e| file_name(&e.path())).collect();
            v.sort();
            v
        }
        fn start(&self, data: &str, game: &str, version: &str) -> (String, String) {
            let d = prepare(&self.0, data, game, version);
            (file_name(&d.data), file_name(&d.game))
        }
        fn set_game(&self, data: &str, dir: &str) {
            self.put(&format!("{data}/settings.json"), &json!({ "gameDir": self.0.join(dir).to_string_lossy(), "lang": "en" }).to_string());
        }
        fn game_in_settings(&self, data: &str) -> PathBuf {
            read_json(&self.0.join(data).join("settings.json")).unwrap()["gameDir"].as_str().unwrap().into()
        }
        /// Gracz z 0.16.x: konto, ustawienia i świat.
        fn old_player() -> Self {
            let t = Tmp::new();
            t.put("MelinaSMP Launcher/accounts.json", "konto");
            t.set_game("MelinaSMP Launcher", ".melinasmp");
            t.put(".melinasmp/saves/a", "swiat");
            t
        }
    }
    impl Drop for Tmp {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }
    fn pair(a: &str, b: &str) -> (String, String) {
        (a.into(), b.into())
    }

    #[test]
    fn kilka_zmian_nazwy_z_rzedu() {
        let t = Tmp::old_player();
        let names = [("SteamLine", ".steamline"), ("ananasLauncher", ".ananaslauncher"), ("ananasLauncher", ".ananaslauncher"), ("SteamLine", ".steamline"), ("MelinaSMP Launcher", ".melinasmp"), ("Żółw!", ".zolw")];
        for (i, (d, g)) in names.into_iter().enumerate() {
            assert_eq!(t.start(d, g, &format!("0.17.{i}")), pair(d, g));
            assert_eq!(t.read(&format!("{d}/accounts.json")), "konto");
            assert_eq!(t.read(&format!("{g}/saves/a")), "swiat");
            assert_eq!(t.game_in_settings(d), t.0.join(g));
            assert_eq!(read_json(&t.0.join(d).join("settings.json")).unwrap()["lang"], "en");
            assert_eq!(t.list().len(), 2); // nic nie zostaje po starych nazwach
        }
    }
    #[test]
    fn nowy_gracz() {
        let t = Tmp::new();
        assert_eq!(t.start("ananas", ".ananas", "1.0.0"), pair("ananas", ".ananas"));
        assert_eq!(t.start("banan", ".banan", "1.0.1"), pair("banan", ".banan"));
        assert_eq!(t.list(), ["banan"]);
    }
    #[test]
    fn wlasny_folder_gry_zostaje() {
        let t = Tmp::old_player();
        t.put("gry/mc/x", "x");
        t.set_game("MelinaSMP Launcher", "gry/mc");
        assert_eq!(t.start("A", ".a", "1.0.0"), pair("A", ".a"));
        assert_eq!(t.game_in_settings("A"), t.0.join("gry/mc"));
        // folder gracza wewnątrz domyślnego: zmiana nazwy zepsułaby ścieżkę
        t.set_game("A", ".a/moja");
        assert_eq!(t.start("B", ".b", "1.0.1"), pair("B", ".a"));
    }
    #[test]
    fn cudze_foldery_nietkniete() {
        let t = Tmp::old_player();
        t.put("Discord/x", "cudze");
        t.put(".discord/x", "cudze");
        assert_eq!(t.start("Discord", ".discord", "1.0.0"), pair("Discord 2", ".discord-2"));
        assert_eq!(t.start("Discord", ".discord", "1.0.0"), pair("Discord 2", ".discord-2"));
        assert_eq!((t.read("Discord 2/accounts.json"), t.read(".discord-2/saves/a")), pair("konto", "swiat"));
        assert_eq!((t.read("Discord/x"), t.read(".discord/x")), pair("cudze", "cudze"));
    }
    #[test]
    fn stary_portable_obok_nowego() {
        let t = Tmp::old_player();
        t.start("A", ".a", "1.0.1");
        // starsza wersja pod inną nazwą używa folderów nowszej, ale ich nie przenosi
        assert_eq!(t.start("Z", ".z", "1.0.0"), pair("A", ".a"));
        // launcher sprzed tej zmiany założył swoje foldery od nowa – dane gracza wygrywają
        t.put("MelinaSMP Launcher/accounts.json", "puste");
        t.put(".melinasmp/x", "x");
        assert_eq!(t.start("MelinaSMP Launcher", ".melinasmp", "1.0.2"), pair("MelinaSMP Launcher 2", ".melinasmp-2"));
        assert_eq!((t.read("MelinaSMP Launcher 2/accounts.json"), t.read(".melinasmp-2/saves/a")), pair("konto", "swiat"));
    }
    #[test]
    fn przerwane_przenoszenie() {
        let t = Tmp::old_player();
        t.start("A", ".a", "1.0.0");
        // prąd zgasł po zmianie nazwy folderu gry, przed zapisem ustawień
        set_mark(&t.0.join("A"), "1.0.0", ".a", Some(".b")).unwrap();
        std::fs::rename(t.0.join(".a"), t.0.join(".b")).unwrap();
        assert_eq!(t.start("A", ".b", "1.0.1"), pair("A", ".b"));
        assert_eq!(t.game_in_settings("A"), t.0.join(".b"));
        assert_eq!(t.read(".b/saves/a"), "swiat");
    }
    #[cfg(target_os = "linux")]
    #[test]
    fn dzialajaca_gra() {
        let t = Tmp::old_player();
        let mut p = std::process::Command::new("sleep").arg("30").current_dir(t.0.join(".melinasmp")).spawn().unwrap();
        assert_eq!(t.start("A", ".a", "1.0.0"), pair("A", ".melinasmp"));
        assert_eq!(t.game_in_settings("A"), t.0.join(".melinasmp"));
        p.kill().unwrap();
        p.wait().unwrap();
        assert_eq!(t.start("A", ".a", "1.0.0"), pair("A", ".a"));
    }
    #[test]
    fn dane_launchera_skasowane() {
        let t = Tmp::new();
        t.put(".melinasmp/manifest.json", r#"{"minecraft":"1.21.1","files":[]}"#);
        t.put(".melinasmp/saves/a", "swiat");
        assert_eq!(t.start("A", ".a", "1.0.0"), pair("A", ".a"));
        assert_eq!(t.read(".a/saves/a"), "swiat");
    }
    #[test]
    fn pliki_pomocnicze() {
        let t = Tmp::new();
        t.put(".melinasmp-seed.json", "{}");
        assert_eq!(state_file(&t.0, "seed.json"), t.0.join(".launcher-seed.json"));
        assert_eq!(t.list(), [".launcher-seed.json"]);
    }
}
