//! Aktualizacje launchera z wydań na GitHubie.
//!
//! Każde wydanie ma plik update.json (tworzy go scripts/release-files.js): wersja oraz nazwa, SHA-512 i rozmiar pliku
//! dla instalatora, wersji portable i AppImage. Nic nie instaluje się samo: gracz klika „Zaktualizuj”.
use crate::ctx::*;
use crate::download::download;
use crate::util::*;
use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use std::sync::Mutex;

const REPO: &str = "https://github.com/Glonft/launcher/releases";

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Kind {
    Setup,
    Portable,
    AppImage,
    /// uruchomiony z kodu – bez aktualizacji
    Dev,
}
impl Kind {
    pub fn detect() -> Self {
        if cfg!(debug_assertions) {
            Kind::Dev
        } else if cfg!(windows) {
            let exe = std::env::current_exe().unwrap_or_default();
            if exe.with_file_name("uninstall.exe").exists() { Kind::Setup } else { Kind::Portable }
        } else if std::env::var_os("APPIMAGE").is_some() {
            Kind::AppImage
        } else {
            Kind::Dev
        }
    }
    fn key(self) -> &'static str {
        match self {
            Kind::Setup => "windows-setup",
            Kind::Portable => "windows-portable",
            Kind::AppImage => "linux-appimage",
            Kind::Dev => "",
        }
    }
    /// Nazwa dla statystyk w panelu (jak w wersji Electron).
    pub fn stats(self) -> &'static str {
        match self {
            Kind::Portable => "portable",
            Kind::AppImage => "appimage",
            _ => "installer",
        }
    }
}

struct Ready {
    file: PathBuf,
}
pub struct Updater {
    pub kind: Kind,
    base: String,
    exe: PathBuf,
    ready: Mutex<Option<Ready>>,
}

fn with_suffix(p: &Path, s: &str) -> PathBuf {
    let stem = p.file_stem().unwrap_or_default().to_string_lossy();
    let ext = p.extension().map(|e| format!(".{}", e.to_string_lossy())).unwrap_or_default();
    p.with_file_name(format!("{stem}{s}{ext}"))
}
fn can_write(dir: &Path) -> bool {
    let t = dir.join(format!(".melinasmp-write-test-{}", std::process::id()));
    std::fs::write(&t, b"").is_ok() && std::fs::remove_file(t).is_ok()
}

impl Updater {
    pub fn new() -> Self {
        let kind = Kind::detect();
        let exe = match kind {
            Kind::AppImage => std::env::var_os("APPIMAGE").map(PathBuf::from).unwrap_or_default(),
            _ => std::env::current_exe().unwrap_or_default(),
        };
        if kind == Kind::Portable {
            let _ = std::fs::remove_file(with_suffix(&exe, ".old")); // po poprzedniej aktualizacji
        }
        Updater { kind, base: REPO.into(), exe, ready: Mutex::new(None) }
    }

    async fn latest(&self) -> Res<Option<(String, Value)>> {
        let r = http().get(format!("{}/latest/download/update.json", self.base)).send().await.map_err(net)?;
        // najnowsze wydanie jest jeszcze w wersji Electron – nie ma do czego aktualizować
        if r.status().as_u16() == 404 {
            return Ok(None);
        }
        if !r.status().is_success() {
            return Err(format!("GitHub HTTP {}", r.status().as_u16()));
        }
        let j: Value = r.json().await.map_err(net)?;
        let v = text(&j["version"]);
        let ok = crate::re!(r"^\d+\.\d+\.\d+$").is_match(&v);
        Ok((ok && newer(&v, VERSION)).then(|| (v, j["files"][self.kind.key()].clone())))
    }

    /// Sprawdza, czy jest nowa wersja (bez pobierania).
    pub async fn check(&self) -> Value {
        match self.latest().await {
            Ok(None) => json!({ "state": "latest" }),
            Ok(Some((v, _))) => json!({ "state": "available", "version": v }),
            Err(e) => json!({ "state": "error", "error": e }),
        }
    }

    /// Pobiera najnowszą wersję i sprawdza sumę. Zwraca stan końcowy.
    pub async fn fetch(&self, on: &(dyn Fn(Value) + Send + Sync)) -> Value {
        self.try_fetch(on).await.unwrap_or_else(|e| json!({ "state": "error", "error": e }))
    }
    async fn try_fetch(&self, on: &(dyn Fn(Value) + Send + Sync)) -> Res<Value> {
        let Some((v, f)) = self.latest().await? else { return Ok(json!({ "state": "latest" })) };
        let name = f["name"].as_str().filter(|n| crate::re!(r"^[A-Za-z0-9][A-Za-z0-9._-]*$").is_match(n)).ok_or("W wydaniu brak pliku dla tej wersji launchera.")?;
        let want = f["sha512"].as_str().ok_or("W wydaniu brak sumy kontrolnej.")?.to_lowercase();
        // portable i AppImage: obok obecnego pliku; bez prawa zapisu – do Pobranych
        let dir = self.exe.parent().unwrap_or(&self.exe);
        let in_place = self.kind == Kind::Setup || can_write(dir);
        let target = match (self.kind, in_place) {
            (Kind::Setup, _) => std::env::temp_dir().join(format!("melinasmp-{v}")).join(name),
            (_, true) => with_suffix(&self.exe, ".new"),
            (_, false) => downloads().join(name),
        };
        let last = std::sync::atomic::AtomicU64::new(u64::MAX);
        let ui = Ui::new(|_, _| {}); // „Anuluj” przy grze nie dotyczy aktualizacji
        on(json!({ "state": "downloading", "version": v, "percent": 0 }));
        download(&ui, &format!("{}/download/v{v}/{name}", self.base), &target, None, &|d, t| {
            let p = (d * 100).checked_div(t).unwrap_or(0);
            if last.swap(p, std::sync::atomic::Ordering::Relaxed) != p {
                on(json!({ "state": "downloading", "version": v, "percent": p }));
            }
        }).await?;
        let t = target.clone();
        if blocking(move || sha512_file(&t)).await?? != want {
            let _ = std::fs::remove_file(&target);
            return Err("Pobrana aktualizacja ma zły hash – spróbuję później.".into());
        }
        if !in_place {
            return Ok(json!({ "state": "manual", "version": v, "file": target.to_string_lossy() }));
        }
        *self.ready.lock().unwrap() = Some(Ready { file: target });
        Ok(json!({ "state": "ready", "version": v }))
    }

    /// Uruchamia instalator albo podmienia plik i startuje nową wersję. Po Ok launcher ma się od razu zamknąć.
    pub fn install(&self) -> Res<()> {
        let g = self.ready.lock().unwrap();
        let Some(r) = g.as_ref() else { return Err("Aktualizacja nie jest jeszcze pobrana.".into()) };
        let mut cmd = match self.kind {
            Kind::Setup => {
                let mut c = std::process::Command::new(&r.file);
                c.args(["/P", "/R", "/UPDATE"]); // pasek postępu bez pytań, potem ponowne uruchomienie
                c
            }
            _ => {
                #[cfg(unix)]
                {
                    use std::os::unix::fs::PermissionsExt;
                    std::fs::set_permissions(&r.file, std::fs::Permissions::from_mode(0o755)).map_err(es)?;
                }
                self.swap(&r.file)?;
                let mut c = std::process::Command::new(&self.exe);
                // zmienne ustawione przez stary AppImage wskazują na jego zamontowany folder
                for k in ["APPDIR", "APPIMAGE", "ARGV0", "OWD", "LD_LIBRARY_PATH"] {
                    c.env_remove(k);
                }
                c
            }
        };
        cmd.spawn().map(drop).map_err(|e| format!("Nie udało się uruchomić aktualizacji: {e}"))
    }
    /// Działającego pliku .exe nie da się nadpisać, ale można zmienić mu nazwę.
    fn swap(&self, new: &Path) -> Res<()> {
        let old = with_suffix(&self.exe, ".old");
        let _ = std::fs::remove_file(&old);
        std::fs::rename(&self.exe, &old).map_err(es)?;
        if let Err(e) = std::fs::rename(new, &self.exe) {
            let _ = std::fs::rename(&old, &self.exe); // przywracamy działającą wersję
            return Err(format!("Nie udało się podmienić pliku launchera: {e}"));
        }
        if cfg!(unix) {
            let _ = std::fs::remove_file(&old);
        }
        Ok(())
    }
}
impl Default for Updater {
    fn default() -> Self {
        Self::new()
    }
}
fn downloads() -> PathBuf {
    let home = std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" }).map(PathBuf::from).unwrap_or_else(std::env::temp_dir);
    home.join("Downloads")
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};

    async fn github(files: Vec<(&'static str, Vec<u8>)>) -> String {
        let l = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let base = format!("http://{}", l.local_addr().unwrap());
        tokio::spawn(async move {
            while let Ok((mut c, _)) = l.accept().await {
                let mut b = [0; 2048];
                let n = c.read(&mut b).await.unwrap_or(0);
                let path = String::from_utf8_lossy(&b[..n]).split(' ').nth(1).unwrap_or("").to_owned();
                let hit = files.iter().find(|(p, _)| *p == path);
                let (code, body) = hit.map_or(("404 Not Found", &[][..]), |(_, b)| ("200 OK", b));
                let _ = c.write_all(format!("HTTP/1.1 {code}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n", body.len()).as_bytes()).await;
                let _ = c.write_all(body).await;
            }
        });
        base
    }
    fn updater(base: String, exe: PathBuf) -> Updater {
        Updater { kind: Kind::Portable, base, exe, ready: Mutex::new(None) }
    }

    #[tokio::test]
    async fn podmiana_portable() {
        let d = std::env::temp_dir().join(format!("melina-upd-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&d).unwrap();
        let exe = d.join("X-Portable.exe");
        std::fs::write(&exe, "stary").unwrap();
        let sum = { std::fs::write(d.join("n"), "nowy").unwrap(); sha512_file(&d.join("n")).unwrap() };
        let man = |s: &str| json!({ "version": "99.0.0", "files": { "windows-portable": { "name": "X-Portable.exe", "sha512": s } } }).to_string().into_bytes();
        let u = updater(github(vec![("/latest/download/update.json", man(&sum)), ("/download/v99.0.0/X-Portable.exe", b"nowy".to_vec())]).await, exe.clone());
        assert_eq!(u.check().await, json!({ "state": "available", "version": "99.0.0" }));
        assert_eq!(u.fetch(&|_| {}).await["state"], "ready");
        let f = u.ready.lock().unwrap().as_ref().unwrap().file.clone();
        u.swap(&f).unwrap();
        assert_eq!(std::fs::read(&exe).unwrap(), b"nowy");
        // zła suma: plik nie zostaje na dysku
        let u = updater(github(vec![("/latest/download/update.json", man("00")), ("/download/v99.0.0/X-Portable.exe", b"nowy".to_vec())]).await, exe.clone());
        assert!(text(&u.fetch(&|_| {}).await["error"]).contains("zły hash"));
        assert!(!d.join("X-Portable.new.exe").exists());
        // wydanie Electron (bez update.json)
        assert_eq!(updater(github(vec![]).await, exe).check().await["state"], "latest");
        std::fs::remove_dir_all(d).unwrap();
    }
}
