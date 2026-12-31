//! Stan launchera i wszystkie polecenia okna (nazwy jak kanały ipcMain w wersji Electron).
use launcher_core::accounts::{ban_of, Accounts, RELOGIN};
use launcher_core::ctx::*;
use launcher_core::discord::Presence;
use launcher_core::player_mods::{self as pm, PlayerMods};
use launcher_core::settings::{addon_choices, system_info, Settings};
use launcher_core::updater::{Kind, Updater};
use launcher_core::util::*;
use launcher_core::{changelog, game, images, java, loaders, manifest, msauth, net_mc, seed, servers_dat, skin, sync};
use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering::SeqCst};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};
use tauri::AppHandle;

pub struct App {
    pub handle: AppHandle,
    pub ui: Ui,
    pub settings: Settings,
    pub accounts: Accounts,
    pub dropped: Mutex<Vec<PathBuf>>,
    running: AtomicBool,
    busy: AtomicBool,
    seeding: AtomicBool,
    game_started: AtomicU64,
    presence: Presence,
    players: Mutex<Option<(i64, i64)>>,
    updater: Updater,
    update: Mutex<Value>,
    install_when_ready: AtomicBool,
    query_dead: Mutex<Option<Instant>>,
    counts: Mutex<Option<(Instant, String, Value)>>,
    hello_at: Mutex<Option<Instant>>,
    skin_lock: tokio::sync::Mutex<Option<(Instant, String, Value)>>,
}

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}
fn arg(a: &[Value], i: usize) -> &Value {
    a.get(i).unwrap_or(&Value::Null)
}
fn to_json<T: serde::Serialize>(v: T) -> Res<Value> {
    serde_json::to_value(v).map_err(es)
}
fn skins_dir() -> PathBuf {
    user_data().join("skins")
}
/// Zdejmuje flagę „zajęty” także przy błędzie.
struct Busy<'a>(&'a App);
impl Drop for Busy<'_> {
    fn drop(&mut self) {
        self.0.busy.store(false, SeqCst);
        self.0.ui.state("idle");
    }
}

impl App {
    pub fn new(handle: AppHandle, ui: Ui) -> Arc<Self> {
        let dir = user_data();
        let settings = Settings::new(dir.join("settings.json"));
        images::clean_themes(&settings.get());
        let presence = tauri::async_runtime::block_on(async { Presence::start(ui.clone()) });
        let accounts = Accounts::new(dir, cfg_str("authUrl"));
        // zanim ktoś zdąży się przelogować: wspólną galerię skinów dostaje ostatnio używane konto
        let st = accounts.state();
        if let Err(e) = skin::split_shared(&skins_dir(), arr(&st["list"]), if st["active"].is_null() { &st["remembered"] } else { &st["active"] }) {
            ui.log(format!("Zapisane skiny: {e}"));
        }
        Arc::new(App {
            handle, settings, presence, accounts,
            dropped: Default::default(), running: Default::default(), busy: Default::default(), seeding: Default::default(),
            game_started: Default::default(), players: Default::default(), updater: Updater::new(),
            update: Mutex::new(json!({ "state": "idle" })), install_when_ready: Default::default(),
            query_dead: Default::default(), counts: Default::default(), hello_at: Default::default(), skin_lock: Default::default(), ui,
        })
    }
    /// Język launchera – w tym samym panel wysyła maile do gracza.
    fn lang(&self) -> &'static str {
        if self.settings.get()["lang"] == "en" { "en" } else { "pl" }
    }
    /// Teksty spoza okna launchera (okna systemowe, status na Discordzie); resztę tłumaczy renderer/i18n.js.
    fn t(&self, pl: &'static str, en: &'static str) -> &'static str {
        if self.lang() == "en" { en } else { pl }
    }
    fn game_dir(&self) -> PathBuf {
        self.settings.game_dir()
    }
    fn manifest(&self) -> Value {
        manifest::cached(&self.game_dir())
    }
    /// To, co dzieje się w tle po starcie okna.
    pub fn background(self: &Arc<Self>) {
        let a = self.clone();
        tauri::async_runtime::spawn(async move {
            crate::window::apply_icon(&a.handle, &a.manifest()).await;
            tokio::time::sleep(Duration::from_millis(2500)).await;
            a.prefetch_skin().await; // logowanie Microsoft w tle – okno skina będzie od razu gotowe
            a.check_ban().await;
        });
        let a = self.clone();
        tauri::async_runtime::spawn(async move {
            tokio::time::sleep(Duration::from_secs(5)).await;
            a.hello(&a.manifest(), false).await;
        });
        let a = self.clone();
        tauri::async_runtime::spawn(async move {
            loop {
                a.check_update().await;
                tokio::time::sleep(Duration::from_secs(3600)).await;
            }
        });
        // w trakcie gry co minutę odświeżamy liczbę graczy w statusie Discorda
        let a = self.clone();
        tauri::async_runtime::spawn(async move {
            loop {
                tokio::time::sleep(Duration::from_secs(60)).await;
                if a.game_started.load(SeqCst) > 0 {
                    a.refresh_players().await;
                }
            }
        });
    }

    // ---------- bany ----------

    /// Gdy błąd to ban: wylogowuje i pokazuje okno z powodem. Zwraca, czy to był ban.
    fn ban_out(&self, e: &str) -> bool {
        let Some(b) = ban_of(e) else { return false };
        self.ui.send("ban", b); // najpierw, żeby okno logowania nie mignęło
        if let Ok(st) = self.accounts.logout() {
            self.ui.send("accounts", st);
        }
        true
    }
    /// Sprawdzenie w tle (start launchera, szybkie logowanie Microsoft).
    async fn check_ban(&self) {
        if self.running.load(SeqCst) {
            return; // „Graj” sprawdza bana samo
        }
        if let Err(e) = self.accounts.check_ban().await {
            self.ban_out(&e);
        }
    }

    // ---------- statystyki i Discord ----------

    /// Krótka informacja dla adminów: nick, wersja, system, dodatki i mody gracza. Bez niczego z komputera gracza.
    async fn hello(&self, m: &Value, force: bool) {
        let acc = self.accounts.state()["active"].take();
        let url = cfg_str("statsUrl");
        if url.is_empty() || !truthy(&acc["name"]) {
            return;
        }
        {
            let mut at = lock(&self.hello_at);
            if !force && at.is_some_and(|t| t.elapsed() < Duration::from_secs(600)) {
                return;
            }
            *at = Some(Instant::now());
        }
        let addons: Vec<Value> = manifest::enabled_addons(m, &addon_choices(&self.settings.get())).iter().map(|g| g["id"].clone()).collect();
        let mods: Vec<Value> = PlayerMods::new(&self.game_dir(), m).list().iter().filter(|x| truthy(&x["enabled"]) && x["blocked"].is_null()).take(50)
            .map(|x| json!({ "name": x["name"], "source": x["source"], "kind": x["kind"] })).collect();
        let body = json!({
            "nick": acc["name"], "account": if acc["type"] == "microsoft" { "premium" } else { "non-premium" }, "version": VERSION,
            "kind": self.updater.kind.stats(), "os": if cfg!(windows) { "windows" } else if cfg!(target_os = "macos") { "mac" } else { "linux" },
            "addons": addons, "mods": mods,
        });
        let _ = http().post(url).json(&body).timeout(Duration::from_secs(5)).send().await; // bez znaczenia dla gracza
    }

    fn update_presence(&self) {
        let (s, m) = (self.settings.get(), self.manifest());
        let Some(id) = manifest::discord_app_id(&m).filter(|_| s["discordRpc"] != false) else { return self.presence.set(None) };
        let name = manifest::server(&m).name;
        let started = self.game_started.load(SeqCst);
        let state = match (started > 0, *lock(&self.players)) {
            (false, _) => format!("{} {name}", self.t("Serwer", "Server")),
            (true, Some((on, max))) => format!("{on}/{max} {}", self.t("graczy online", "players online")),
            (true, None) => self.t("Na serwerze", "On the server").into(),
        };
        let mut a = json!({
            "details": if started > 0 { format!("{} {name}", self.t("Gra na", "Playing on")) } else { self.t("W launcherze", "In the launcher").into() }, "state": state,
            "assets": { "large_image": m["links"]["discordImage"].as_str().filter(|s| !s.is_empty()).unwrap_or("logo"), "large_text": name },
            "instance": false,
        });
        if started > 0 {
            a["timestamps"] = json!({ "start": started });
        }
        if let Some(l) = manifest::discord_link(&m).filter(|_| truthy(&s["discordRpcButton"])) {
            a["buttons"] = json!([{ "label": self.t("Dołącz do Discorda", "Join our Discord"), "url": l }]);
        }
        self.presence.set(Some((id, a)));
    }
    async fn refresh_players(&self) {
        let s = manifest::server(&self.manifest());
        let r = net_mc::ping(&s.host, s.port).await;
        let p = &r["players"];
        *lock(&self.players) = (r["online"] == true).then(|| (p["online"].as_i64().unwrap_or(0), p["max"].as_i64().unwrap_or(0)));
        self.update_presence();
    }
    /// Liczba osób na Discordzie z zaproszenia – co najwyżej raz na 10 minut.
    async fn discord_counts(&self) -> Value {
        let m = self.manifest();
        let Some(code) = manifest::discord_link(&m).and_then(|l| l.trim_end_matches('/').rsplit('/').next()) else { return Value::Null };
        let old = lock(&self.counts).clone().filter(|c| c.1 == code);
        if let Some((at, _, v)) = &old {
            if at.elapsed() < Duration::from_secs(600) {
                return v.clone();
            }
        }
        match get_json(&format!("https://discord.com/api/v9/invites/{code}?with_counts=true")).await {
            Ok(j) => {
                let v = json!({ "members": j["approximate_member_count"], "online": j["approximate_presence_count"], "name": j["guild"]["name"] });
                *lock(&self.counts) = Some((Instant::now(), code.into(), v.clone()));
                v
            }
            Err(_) => old.map(|o| o.2).unwrap_or(Value::Null),
        }
    }

    // ---------- gra ----------

    async fn prepare(self: &Arc<Self>, dir: &Path) -> Res<(Value, java::Java, loaders::Loader)> {
        let ui = &self.ui;
        ui.progress("Sprawdzanie paczki...", 0.0);
        let m = manifest::fetch(dir, ui, false).await?;
        ui.log(format!("Paczka: wersja {}", text(&m["version"])));
        ui.send("info", manifest::public_info(&m));
        let (a, mm) = (self.clone(), m.clone());
        tauri::async_runtime::spawn(async move { a.hello(&mm, true).await });
        if let Some(need) = manifest::required_launcher(&m) {
            return Err(format!("Serwer wymaga launchera w wersji {need} lub nowszej (masz {VERSION}). Zaktualizuj launcher przyciskiem na górze okna albo ze strony serwera."));
        }
        ui.check_cancel()?;
        let j = java::ensure(dir, ui, Some(num_or(&m["java"], 21.0) as u32).filter(|v| *v > 0).unwrap_or(21)).await?;
        ui.check_cancel()?;
        ui.progress("Synchronizacja modów...", 0.0);
        let todo = sync::sync_modpack(&m, dir, ui, &addon_choices(&self.settings.get())).await?;
        if !todo.is_empty() && !self.seeding.swap(true, SeqCst) {
            let a = self.clone();
            tauri::async_runtime::spawn(async move {
                seed::download_in_background(todo, a.ui.clone()).await;
                a.seeding.store(false, SeqCst);
            });
        }
        ui.check_cancel()?;
        ui.progress(format!("Przygotowanie: {}...", loaders::label(&loaders::kind(&m))), 0.0);
        let l = loaders::ensure(dir, &m, &j.java, ui).await?;
        ui.check_cancel()?;
        Ok((m, j, l))
    }

    async fn play(self: &Arc<Self>, opts: &Value) {
        if self.busy.load(SeqCst) || self.running.swap(true, SeqCst) {
            return;
        }
        self.ui.set_cancel(false);
        self.ui.state("preparing");
        if let Err(e) = self.try_play(truthy(&opts["withoutMine"])).await {
            self.running.store(false, SeqCst);
            self.ui.state("idle");
            if e == CANCELLED {
                self.ui.log("Uruchamianie anulowane.");
                self.ui.progress("Anulowano", 0.0);
            } else if !self.ban_out(&e) {
                self.ui.send("error", json!(e));
            }
        }
    }
    async fn try_play(self: &Arc<Self>, without_mine: bool) -> Res<()> {
        let ui = &self.ui;
        let s = self.settings.get();
        let dir = resolve(&self.game_dir());
        // ban od razu, a nie po pobraniu modów. Wolny panel nie wstrzymuje gry: bana sprawdzi jeszcze bilet przed startem.
        // Osobne zadanie, bo przerwane w połowie odświeżanie konta Microsoft zużyłoby jego jednorazowy token.
        let a = self.clone();
        let check = tauri::async_runtime::spawn(async move { a.accounts.check_ban().await });
        if let Ok(Ok(Err(e))) = tokio::time::timeout(Duration::from_secs(5), check).await {
            return Err(e);
        }
        ui.check_cancel()?;
        let (m, j, loader) = self.prepare(&dir).await?;
        let server = manifest::server(&m);
        match servers_dat::ensure_entry(&dir, &server) {
            Ok(true) => ui.log(format!("Lista serwerów: ustawiono „{}” ({}:{}).", server.name, server.host, server.port)),
            Ok(false) => {}
            Err(e) => ui.log(format!("Lista serwerów: {e}")),
        }
        let (d, mm, u) = (dir.clone(), m.clone(), ui.clone());
        if let Err(e) = blocking(move || PlayerMods::new(&d, &mm).install(&pm::pack_mod_ids(&d, &mm), without_mine, &u)).await? {
            ui.log(format!("Moje mody: {e}"));
        }
        ui.check_cancel()?;
        ui.progress("Logowanie...", 0.0);
        let auth = self.accounts.launch_auth().await?;
        // bilet na serwerze logowania (nick + IP) – dzięki niemu serwer gry wie, że to naprawdę Ty
        let mut ticket = Value::Null;
        match self.accounts.game_ticket().await {
            Ok(Some(t)) => {
                ui.log(format!("Potwierdzono konto na serwerze logowania: {}", text(&t["nick"])));
                ticket = t;
            }
            Ok(None) => {}
            Err(e) if e == RELOGIN => {
                ui.send("accounts", self.accounts.state());
                return Err(e);
            }
            Err(e) if ban_of(&e).is_some() => return Err(e),
            Err(e) => ui.log(format!("Uwaga: nie udało się potwierdzić konta na serwerze logowania ({e}). Jeśli serwer wymaga logowania, może Cię nie wpuścić.")),
        }
        let window = if truthy(&s["fullscreen"]) { "pełny ekran".into() } else { format!("{}×{}", s["width"], s["height"]) };
        ui.log(format!("RAM: {}-{} GB, okno: {window}", s["minRamGB"], s["maxRamGB"]));
        ui.check_cancel()?;
        let mc = text(&m["minecraft"]);
        let args = game::prepare(&game::Launch { dir: &dir, mc: &mc, loader: &loader, auth: &auth, settings: &s, server: format!("{}:{}", server.host, server.port), skins: self.accounts.skins_url() }, ui).await?;
        ui.check_cancel()?;
        ui.progress("Uruchamianie gry...", 1.0);
        ui.log(format!("Argumenty: {}", game::printable(&args, &auth)));
        let mut child = game::spawn(&j.javaw, &args, &dir, game::cosmetics_env(&mc, &ticket), ui)?;
        ui.state("running");
        self.game_started.store(now_ms(), SeqCst);
        self.update_presence();
        if s["afterLaunch"] == "minimize" {
            crate::window::minimize(&self.handle);
        }
        let a = self.clone();
        tauri::async_runtime::spawn(async move {
            a.refresh_players().await;
            let code = child.wait().await.ok().and_then(|s| s.code());
            a.ui.log(format!("Gra zamknięta (kod {}).", code.map(|c| c.to_string()).unwrap_or("nieznany".into())));
            a.running.store(false, SeqCst);
            a.game_started.store(0, SeqCst);
            *lock(&a.players) = None;
            a.update_presence();
            a.ui.state("idle");
            crate::window::restore(&a.handle);
        });
        Ok(())
    }

    fn start_busy(&self) -> Res<Busy<'_>> {
        if self.running.load(SeqCst) || self.busy.swap(true, SeqCst) {
            return Err("Poczekaj, aż gra zostanie zamknięta.".into());
        }
        self.ui.state("busy");
        Ok(Busy(self))
    }
    /// Naprawa: usuwa Javę, silnik, biblioteki i pliki tymczasowe, potem przygotowuje wszystko od nowa.
    async fn repair(self: &Arc<Self>) -> Res<()> {
        let _b = self.start_busy()?;
        self.ui.set_cancel(false);
        let dir = self.game_dir();
        self.ui.log("Naprawa: usuwanie Javy, silnika i bibliotek (światy, ustawienia i zasoby zostają)...");
        let r = async {
            let d = dir.clone();
            blocking(move || {
                for s in ["runtime", "versions", "libraries", "cache"] {
                    match std::fs::remove_dir_all(d.join(s)) {
                        Err(e) if e.kind() != std::io::ErrorKind::NotFound => return Err(format!("Nie udało się usunąć folderu {s}: {e}")),
                        _ => {}
                    }
                }
                for f in std::fs::read_dir(d.join("mods")).into_iter().flatten().flatten().filter(|f| file_name(&f.path()).ends_with(".part")) {
                    let _ = std::fs::remove_file(f.path());
                }
                Ok(())
            }).await??;
            self.prepare(&dir).await.map(drop)
        }.await;
        match &r {
            Ok(()) => {
                self.ui.log("Naprawa zakończona. Możesz grać.");
                self.ui.progress("Naprawa zakończona", 1.0);
            }
            Err(e) => self.ui.send("error", json!(e)),
        }
        r
    }
    /// Zmiana folderu gry, opcjonalnie z przeniesieniem plików.
    async fn change_game_dir(&self, new: &str, mv: bool) -> Res<Value> {
        if self.running.load(SeqCst) || self.busy.load(SeqCst) {
            return Err("Poczekaj, aż gra zostanie zamknięta.".into());
        }
        if new.trim().is_empty() {
            return Err("Nie wybrano folderu.".into());
        }
        let (old, new) = (resolve(&self.game_dir()), resolve(Path::new(new)));
        if same_path(&old, &new) {
            return Ok(self.settings.get());
        }
        if is_inside(&new, &old) || is_inside(&old, &new) {
            return Err("Nowy folder nie może być wewnątrz starego (ani odwrotnie).".into());
        }
        // portable może leżeć gdziekolwiek (np. na pulpicie) – zakaz dotyczy folderu instalacji
        if self.updater.kind == Kind::Setup && std::env::current_exe().is_ok_and(|e| e.parent().is_some_and(|d| is_inside(&new, d))) {
            return Err("Wybierz folder poza folderem instalacji launchera.".into());
        }
        if mv && old.exists() {
            if !is_empty_dir(&new) {
                return Err("Aby przenieść pliki, wybierz pusty folder.".into());
            }
            let _b = self.start_busy()?;
            self.ui.log(format!("Przenoszenie {} → {} (może potrwać kilka minut)...", old.display(), new.display()));
            let (ui, o, n) = (self.ui.clone(), old.clone(), new.clone());
            blocking(move || move_dir(&o, &n, &|p| ui.send("dir:progress", json!(p)))).await??;
            // ustawienie zapisane, zanim skasujemy stary folder – przerwane kasowanie niczego nie zgubi
            let s = self.settings.set(&json!({ "gameDir": new.to_string_lossy() }))?;
            let o = old.clone();
            if blocking(move || std::fs::remove_dir_all(o)).await?.is_err() && old.exists() {
                self.ui.log(format!("Nie udało się usunąć całego starego folderu ({}). Możesz go skasować ręcznie.", old.display()));
            }
            self.ui.log("Pliki przeniesione.");
            return Ok(s);
        }
        std::fs::create_dir_all(&new).map_err(es)?;
        self.settings.set(&json!({ "gameDir": new.to_string_lossy() }))
    }

    // ---------- skin ----------

    fn skin_file(&self, acc: &Value, cache: bool) -> PathBuf {
        skins_dir().join(format!("{}{}.json", if cache { "cache-" } else { "" }, skin::file_id(acc)))
    }
    /// Folder zapisanych skinów konta. Wspólna galeria ze starszej wersji, której przy starcie nie było komu oddać
    /// (nikt nie był zapamiętany), trafia do pierwszego zalogowanego konta.
    fn gallery(&self, acc: &Value) -> PathBuf {
        if let Err(e) = skin::split_shared(&skins_dir(), arr(&self.accounts.state()["list"]), acc) {
            self.ui.log(format!("Zapisane skiny: {e}"));
        }
        skin::gallery(&skins_dir(), acc)
    }
    fn active(&self) -> Res<Value> {
        Some(self.accounts.state()["active"].take()).filter(|a| !a.is_null()).ok_or("Najpierw dodaj konto.".into())
    }
    /// Konto podaje wywołujący: w trakcie zapytania gracz może się przelogować, a wynik nie może trafić do innego konta.
    async fn skin_state(&self, acc: &Value, cached: bool) -> Res<Value> {
        if acc["type"] != "microsoft" {
            let f = self.skin_file(acc, false);
            let mut o = read_json(&f).unwrap_or(Value::Null);
            // pierwsze logowanie na tym komputerze albo skin ustawiony jeszcze komendą, którego nie ma na serwerze
            if !cached && (o.is_null() || !o["command"].is_null()) {
                let _ = self.sync_skin(acc).await;
                o = read_json(&f).unwrap_or(Value::Null);
            }
            if acc["type"] == "melina" {
                o["command"] = Value::Null; // skin konta z hasłem pokazuje się w grze sam
            }
            return Ok(json!({ "name": acc["name"], "offline": true, "variant": skin::variant(&text(&o["variant"])), "dataUrl": o["dataUrl"], "capes": [], "command": o["command"] }));
        }
        let cache = self.skin_file(acc, true);
        if cached {
            return Ok(read_json(&cache).map(|mut v| { v["cached"] = json!(true); v }).unwrap_or(Value::Null));
        }
        // jedno pobieranie naraz i najwyżej raz na minutę – Mojang liczy każde zapytanie do limitu
        let id = text(&acc["id"]);
        let mut last = self.skin_lock.lock().await;
        if let Some((_, _, v)) = last.as_ref().filter(|(at, i, _)| at.elapsed() < Duration::from_secs(60) && *i == id) {
            return Ok(v.clone());
        }
        let st = self.premium(acc, |t| async move { skin::full_state(&t).await }).await?;
        let _ = write_atomic(&cache, st.to_string().as_bytes());
        *last = Some((Instant::now(), id, st.clone()));
        Ok(st)
    }
    /// Zapytanie do Mojang z tokenem konta. Od nowa logujemy się tylko, gdy token został odrzucony –
    /// przy limicie zapytań ponowne logowanie tylko by go przedłużało.
    async fn premium<T, F: std::future::Future<Output = Res<T>>>(&self, acc: &Value, f: impl Fn(String) -> F) -> Res<T> {
        let id = text(&acc["id"]);
        match f(self.accounts.minecraft_token(&id).await?).await {
            Err(e) if e == skin::EXPIRED => {
                self.accounts.forget_session(&id).await;
                f(self.accounts.minecraft_token(&id).await?).await
            }
            r => r,
        }
    }
    /// Ostatnio znany stan skina konta premium.
    async fn known_skin(&self, acc: &Value) -> Option<Value> {
        let id = text(&acc["id"]);
        let last = self.skin_lock.lock().await;
        last.as_ref().filter(|(_, i, _)| *i == id).map(|(_, _, v)| v.clone()).or_else(|| read_json(&self.skin_file(acc, true)))
    }
    /// Zapamiętuje stan po udanej zmianie; bez wcześniejszego stanu trzeba go pobrać.
    async fn skin_changed(&self, acc: &Value, st: Option<Value>) -> Res<Value> {
        let Some(st) = st else {
            *self.skin_lock.lock().await = None;
            return self.skin_state(acc, false).await;
        };
        let _ = write_atomic(&self.skin_file(acc, true), st.to_string().as_bytes());
        *self.skin_lock.lock().await = Some((Instant::now(), text(&acc["id"]), st.clone()));
        Ok(st)
    }
    async fn prefetch_skin(&self) {
        let Ok(acc) = self.active() else { return };
        if acc["type"] == "melina" {
            if let Err(e) = self.sync_skin(&acc).await {
                self.ui.log(format!("Skin na serwerze: {e}"));
            }
        }
        if acc["type"] == "microsoft" {
            let t = Instant::now();
            if self.skin_state(&acc, false).await.is_ok() {
                self.ui.log(format!("Konto premium zalogowane w tle, skin gotowy ({:.1} s).", t.elapsed().as_secs_f32()));
            }
        }
    }
    /// Skin konta serwera ma być taki sam tutaj i na serwerze. Ważniejszy jest ten z serwera (mógł zmienić się na innym
    /// komputerze), a gdy serwer nie ma żadnego, wysyłamy tam obecny – np. ustawiony jeszcze komendą.
    async fn sync_skin(&self, acc: &Value) -> Res<()> {
        if acc["type"] != "melina" {
            return Ok(());
        }
        let _one = self.skin_lock.lock().await; // nie w trakcie zakładania skina
        let id = text(&acc["id"]);
        let f = self.skin_file(acc, false);
        let Some(mut r) = self.accounts.server_skin(&id).await? else { return Ok(()) };
        if truthy(&r["removed"]) { // usunięty w panelu – nie wysyłamy go drugi raz
            let _ = std::fs::remove_file(&f);
            return Ok(());
        }
        let there = r["skin"].take();
        let here = read_json(&f).unwrap_or(Value::Null);
        if let Some(png) = there["png"].as_str() {
            let v = json!({ "variant": there["variant"], "command": null, "dataUrl": format!("data:image/png;base64,{png}"), "at": now_ms() });
            if ["variant", "command", "dataUrl"].iter().any(|k| here[k] != v[k]) {
                write_atomic(&f, v.to_string().as_bytes())?;
            }
        } else if let Some((_, b)) = here["dataUrl"].as_str().and_then(|u| u.split_once(',')) {
            if self.upload_skin(&id, &f, unb64(b)?, skin::variant(&text(&here["variant"]))).await? {
                self.ui.log("Obecny skin został zapisany na serwerze. W grze pokaże się bez komendy.");
            }
        }
        Ok(())
    }
    /// Wysyła skina konta serwera do panelu i zapamiętuje go tutaj. false = panel nie obsługuje jeszcze skinów.
    async fn upload_skin(&self, id: &str, file: &Path, b: Vec<u8>, variant: &str) -> Res<bool> {
        let b = skin::compact(b)?;
        if !self.accounts.upload_skin(id, &b, variant).await? {
            return Ok(false);
        }
        write_atomic(file, json!({ "variant": variant, "command": null, "dataUrl": data_url("image/png", &b), "at": now_ms() }).to_string().as_bytes())?;
        Ok(true)
    }
    /// Zakłada zapisanego skina (`id`) albo – bez `id` – zmienia sam model obecnego.
    async fn set_skin(&self, acc: &Value, id: Option<&str>, variant: &str) -> Res<Value> {
        let variant = skin::variant(variant);
        let picked = id.map(|id| skin::saved_png(&self.gallery(acc), id)).transpose()?;
        if acc["type"] != "microsoft" {
            let f = self.skin_file(acc, false);
            let buf = match picked {
                Some(b) => b,
                None => { // tylko zmiana modelu
                    let prev = read_json(&f).unwrap_or(Value::Null);
                    unb64(prev["dataUrl"].as_str().and_then(|u| u.split_once(',')).ok_or("Najpierw wybierz plik skina.")?.1)?
                }
            };
            skin::validate(&buf)?;
            if acc["type"] == "melina" {
                let _one = self.skin_lock.lock().await;
                if !self.upload_skin(&text(&acc["id"]), &f, buf, variant).await? {
                    return Err("Serwer nie przyjął skina. Spróbuj ponownie później.".into());
                }
                self.ui.log("Skin zapisany na serwerze. W grze pokaże się po wejściu na serwer.");
                return self.skin_state(acc, true).await;
            }
            let url = skin::mineskin(buf.clone(), variant, &format!("{} {}", text(&acc["name"]), cfg_str("appName"))).await?;
            let command = skin::command(variant, &url);
            write_atomic(&f, json!({ "variant": variant, "url": url, "command": command, "dataUrl": data_url("image/png", &buf), "at": now_ms() }).to_string().as_bytes())?;
            copy(&command)?;
            self.ui.log(format!("Skin gotowy. Komenda skopiowana do schowka: {command}"));
            return self.skin_state(acc, false).await;
        }
        let known = self.known_skin(acc).await;
        let buf = match picked {
            Some(b) => b,
            None => { // tylko zmiana modelu – wysyłamy ponownie obecny skin
                match known.as_ref().and_then(|k| k["dataUrl"].as_str()?.split_once(',')) {
                    Some((_, b)) => unb64(b)?,
                    None => {
                        let p = self.premium(acc, |t| async move { skin::profile(&t).await }).await?;
                        skin::texture(p["skin"]["url"].as_str().ok_or("Najpierw wybierz plik skina.")?).await?
                    }
                }
            }
        };
        let texture = self.premium(acc, |t| { let b = buf.clone(); async move { skin::upload(&t, b, variant).await } }).await?;
        self.ui.log(format!("Ustawiono nowego skina ({}).", if variant == "slim" { "model smukły" } else { "model klasyczny" }));
        let st = known.map(|mut k| {
            k["variant"] = json!(variant);
            k["dataUrl"] = json!(data_url("image/png", &buf));
            // stary adres przy nowym skinie wskazywałby w galerii poprzedniego
            k["texture"] = if id.is_some() && texture == k["texture"] { Value::Null } else { texture };
            k
        });
        self.skin_changed(acc, st).await
    }

    // ---------- aktualizacje ----------

    fn forced(&self) -> Option<String> {
        manifest::required_launcher(&self.manifest()).map(Into::into)
    }
    fn update_view(&self, mut s: Value) -> Value {
        s["forced"] = json!(self.forced());
        s["skipped"] = json!(!s["version"].is_null() && self.settings.get()["skippedUpdate"] == s["version"]);
        s
    }
    fn set_update(&self, s: Value) {
        let v = self.update_view(s);
        *lock(&self.update) = v.clone();
        self.ui.send("update", v);
    }
    async fn check_update(&self) {
        if self.updater.kind == Kind::Dev {
            return self.set_update(json!({ "state": "dev" }));
        }
        if matches!(lock(&self.update)["state"].as_str(), Some("checking" | "downloading" | "ready" | "manual")) {
            return;
        }
        self.set_update(json!({ "state": "checking" }));
        let s = self.updater.check().await;
        self.set_update(s);
    }
    /// „Zaktualizuj”: pobiera. Z paska wymaganej aktualizacji od razu też instaluje, z górnego przycisku ({install:false}) czeka na klik.
    async fn start_update(&self, install: bool) -> Res<()> {
        if self.updater.kind == Kind::Dev {
            return Ok(());
        }
        let mut st = lock(&self.update).clone();
        if st["state"] == "ready" {
            return self.install_update();
        }
        let mut install = install;
        if st["state"] == "error" {
            self.check_update().await; // „spróbuj ponownie”: sprawdź jeszcze raz i od razu pobierz
            st = lock(&self.update).clone();
            install = false;
        }
        if st["state"] != "available" {
            return Ok(());
        }
        self.install_when_ready.store(install || !st["forced"].is_null(), SeqCst);
        self.set_update(json!({ "state": "downloading", "version": st["version"], "percent": 0 }));
        let r = self.updater.fetch(&|s| self.set_update(s)).await;
        let ready = r["state"] == "ready";
        self.set_update(r);
        if ready && self.install_when_ready.swap(false, SeqCst) && !self.running.load(SeqCst) {
            tokio::time::sleep(Duration::from_millis(800)).await;
            return self.install_update();
        }
        Ok(())
    }
    fn install_update(&self) -> Res<()> {
        if self.running.load(SeqCst) {
            return Err("Zamknij grę przed aktualizacją launchera.".into());
        }
        if lock(&self.update)["state"] != "ready" {
            return Ok(());
        }
        self.updater.install()?;
        self.handle.exit(0);
        Ok(())
    }

    // ---------- polecenia okna ----------

    fn mods(&self) -> PlayerMods {
        PlayerMods::new(&self.game_dir(), &self.manifest())
    }
    fn mods_target(&self) -> Res<(String, String)> {
        let m = self.manifest();
        if m.is_null() {
            return Err("Najpierw uruchom launcher z internetem, żeby pobrać informacje o paczce.".into());
        }
        let l = Some(text(&m["loader"]["type"])).filter(|s| !s.is_empty()).unwrap_or("neoforge".into());
        if l == "vanilla" {
            return Err("Serwer działa bez modów (vanilla). Własnych modów nie da się dodać.".into());
        }
        Ok((text(&m["minecraft"]), l))
    }
    /// Mody gracza można zmieniać także przy włączonej grze: gra używa kopii w mods/, a nowe pliki trafią tam przy
    /// następnym starcie. Blokada jest tylko na czas uruchamiania, gdy launcher właśnie robi te kopie.
    fn not_preparing(&self) -> Res<()> {
        if self.running.load(SeqCst) && self.game_started.load(SeqCst) == 0 { Err("Poczekaj, aż gra się uruchomi.".into()) } else { Ok(()) }
    }
    fn installed_mods(&self) -> Value {
        let (dir, m) = (self.game_dir(), self.manifest());
        let pack: Vec<Value> = pm::pack_mod_info(&dir, &m).into_iter().filter(|x| dir.join("mods").join(text(&x["file"])).exists()).map(|mut x| {
            x["icon"] = json!(pm::jar_icon(&dir, &text(&x["file"]), &text(&x["sha1"])));
            x
        }).collect();
        let addons: Vec<Value> = manifest::enabled_addons(&m, &addon_choices(&self.settings.get())).into_iter().flat_map(|g| {
            arr(&g["files"]).iter().filter_map(|f| {
                let n = f["path"].as_str()?.strip_prefix("mods/").filter(|n| n.ends_with(".jar") && !n.contains('/'))?;
                Some(json!({ "file": n, "addon": g["name"], "icon": pm::jar_icon(&dir, n, &text(&f["sha1"])) }))
            }).collect::<Vec<_>>()
        }).collect();
        json!({ "pack": pack, "addons": addons })
    }
    async fn image(&self, img: &Value, sub: &str, what: &str) -> Value {
        match images::data(img, sub, what).await {
            Ok(u) => json!(u),
            Err(e) => {
                self.ui.log(format!("Nie udało się wczytać: {e}."));
                Value::Null
            }
        }
    }

    pub async fn call(self: &Arc<Self>, ch: &str, a: &[Value]) -> Res<Value> {
        let r = self.dispatch(ch, a).await;
        match r {
            Err(e) if self.ban_out(&e) => Err("Masz bana na tym serwerze.".into()),
            r => r,
        }
    }
    async fn dispatch(self: &Arc<Self>, ch: &str, a: &[Value]) -> Res<Value> {
        let s = |i: usize| text(arg(a, i));
        let win = &self.handle;
        Ok(match ch {
            "app:get" => {
                // „Co nowego”: zmiany od ostatnio widzianej wersji (raz po aktualizacji).
                // Gdy są, wersję zapisuje dopiero changelog:seen – okno czeka na zalogowanie.
                let set = self.settings.get();
                let new = match set["lastSeenVersion"].as_str() {
                    Some(seen) if newer(VERSION, seen) => changelog::between(seen, VERSION),
                    Some(_) => vec![],
                    None if !arr(&self.accounts.state()["list"]).is_empty() => changelog::entries().into_iter().filter(|e| e["version"] == VERSION).collect(),
                    None => vec![],
                };
                if new.is_empty() && set["lastSeenVersion"] != VERSION {
                    let _ = self.settings.set(&json!({ "lastSeenVersion": VERSION }));
                }
                json!({ "appName": cfg_str("appName"), "launcherName": cfg_str("launcherName"), "version": VERSION, "portable": self.updater.kind == Kind::Portable, "info": manifest::public_info(&self.manifest()),
                    "whatsNew": new, "changelog": changelog::entries(), "uiAnim": set["uiAnim"] != false, "lang": self.lang() })
            }
            "changelog:get" => json!(changelog::entries()),
            "changelog:seen" => {
                self.settings.set(&json!({ "lastSeenVersion": VERSION }))?;
                Value::Null
            }
            "info:refresh" => {
                let m = manifest::fetch(&self.game_dir(), &self.ui, true).await.unwrap_or(Value::Null);
                self.update_presence(); // świeży manifest = może nowe Application ID / zaproszenie
                crate::window::apply_icon(win, &m).await;
                manifest::public_info(&m)
            }
            "server:ping" => {
                let srv = manifest::server(&self.manifest());
                let mut r = net_mc::ping(&srv.host, srv.port).await;
                r["server"] = srv.json();
                r
            }
            // Najpierw Query (pełna lista), a gdy serwer go nie ma – zwykły status (do ~12 nicków).
            "server:players" => {
                let srv = manifest::server(&self.manifest());
                let dead = lock(&self.query_dead).is_some_and(|t| t.elapsed() < Duration::from_secs(600));
                if !dead {
                    match net_mc::query(&srv.host, srv.port).await {
                        Ok(p) => return Ok(json!({ "online": true, "full": true, "players": p })),
                        Err(_) => *lock(&self.query_dead) = Some(Instant::now()),
                    }
                }
                let r = net_mc::ping(&srv.host, srv.port).await;
                let p = if r["players"].is_object() { r["players"].clone() } else { json!({ "online": 0, "max": 0, "names": [] }) };
                json!({ "online": r["online"], "full": false, "players": p, "error": r["error"] })
            }
            "server:playerSkin" => self.accounts.player_skin(&s(0)).await?,

            "accounts:get" => self.accounts.state(),
            "accounts:addOffline" => self.accounts.add_offline(&s(0))?,
            "accounts:addMicrosoft" => {
                let code = crate::window::microsoft_login(win, &msauth::MsApp::from_config()).await?;
                let r = self.accounts.add_microsoft(&code).await?;
                self.accounts.check_ban().await?;
                r
            }
            "accounts:select" => {
                let r = self.accounts.select(&s(0)).await?;
                let (me, premium) = (self.clone(), r["active"]["type"] == "microsoft"); // konto z hasłem sprawdził już select
                tauri::async_runtime::spawn(async move {
                    me.prefetch_skin().await;
                    if premium {
                        me.check_ban().await;
                    }
                });
                r
            }
            "accounts:remove" => self.accounts.remove(&s(0)).await?,
            "accounts:logout" => self.accounts.logout()?,
            "accounts:loginServer" => {
                let r = self.accounts.login_server(&s(0), &s(1), *arg(a, 2) != false).await?;
                let me = self.clone();
                tauri::async_runtime::spawn(async move { me.prefetch_skin().await });
                r
            }
            "accounts:registerServer" => self.accounts.register_server(&s(0), &s(1), &s(2), *arg(a, 3) != false, self.lang()).await?,
            "accounts:confirmServer" => self.accounts.confirm_server(&s(0), &s(1), *arg(a, 2) != false).await?,
            "accounts:forgot" => self.accounts.forgot(&s(0), self.lang()).await?,
            "accounts:myEmail" => self.accounts.my_email().await?,
            "accounts:changeEmail" => self.accounts.change_email(&s(0), self.lang()).await?,

            "cosmetics:get" => self.accounts.cosmetics().await?.unwrap_or(Value::Null),
            "cosmetics:equip" => self.accounts.equip(&s(0), truthy(arg(a, 1))).await?,
            "cosmetics:looks" => self.accounts.cosmetic_looks(arg(a, 0)).await?,
            "cosmetics:image" => json!(self.accounts.cosmetic_image(&s(0), &s(1), &user_data().join("cosmetics")).await?),

            "skin:get" => {
                let acc = self.active()?;
                let st = self.skin_state(&acc, truthy(&arg(a, 0)["cached"])).await?;
                skin::with_saved(&self.gallery(&acc), st)
            }
            "skin:pick" | "skin:pickTexture" => {
                let acc = self.active()?;
                let Some(p) = crate::window::pick_files(win, self.t("Wybierz plik skina (PNG 64×64)", "Choose a skin file (PNG 64×64)"), "Skin Minecraft", &["png"], false).await.pop() else { return Ok(Value::Null) };
                if std::fs::metadata(&p).map_err(es)?.len() > 1024 * 1024 {
                    return Err("Plik jest za duży (maks. 1 MB).".into());
                }
                let b = std::fs::read(&p).map_err(es)?;
                if ch == "skin:pick" { skin::save(&self.gallery(&acc), &b)? } else { skin::read_texture(&b)? }
            }
            "skin:order" => {
                skin::set_order(&self.gallery(&self.active()?), arg(a, 0))?;
                Value::Null
            }
            "skin:edit" => skin::edit_saved(&self.gallery(&self.active()?), &s(0), arg(a, 1))?,
            "skin:remove" => {
                skin::remove_saved(&self.gallery(&self.active()?), &s(0))?;
                Value::Null
            }
            "skin:set" => {
                let acc = self.active()?;
                let st = self.set_skin(&acc, arg(a, 0).as_str(), &s(1)).await?;
                skin::with_saved(&self.gallery(&acc), st)
            }
            "skin:copyCommand" => {
                let acc = self.active()?;
                let st = self.skin_state(&acc, false).await?;
                let c = st["command"].as_str().ok_or("Najpierw ustaw skina.")?;
                copy(c)?;
                json!(c)
            }
            "skin:setCape" => {
                let id = arg(a, 0).as_str().filter(|x| !x.is_empty());
                let acc = self.active()?;
                let known = self.known_skin(&acc).await;
                self.premium(&acc, |t| async move { skin::set_cape(&t, id).await }).await?;
                self.ui.log(if id.is_some() { "Założono pelerynę." } else { "Schowano pelerynę." });
                let st = self.skin_changed(&acc, known.map(|k| skin::with_cape(k, id))).await?;
                skin::with_saved(&self.gallery(&acc), st)
            }
            "skin:reset" => {
                let acc = self.active()?;
                if acc["type"] != "microsoft" {
                    let _ = std::fs::remove_file(self.skin_file(&acc, false));
                    copy("/skin clear")?;
                    self.ui.log("Przywracanie domyślnego skina. Komenda /skin clear skopiowana do schowka.");
                    let mut st = self.skin_state(&acc, false).await?;
                    st["command"] = json!("/skin clear");
                    return Ok(st);
                }
                self.premium(&acc, |t| async move { skin::reset(&t).await }).await?;
                self.ui.log("Przywrócono domyślnego skina.");
                self.skin_changed(&acc, None).await?
            }

            "game:play" => {
                self.play(arg(a, 0)).await;
                Value::Null
            }
            "game:cancel" => {
                let can = self.running.load(SeqCst) && self.game_started.load(SeqCst) == 0; // działającej gry nie przerywamy
                if can {
                    self.ui.set_cancel(true);
                    self.ui.progress("Anulowanie… (kończę bieżący krok)", 0.0);
                }
                json!(can)
            }
            "game:repair" => to_json(self.repair().await?)?,
            "game:openFolder" => {
                let d = self.game_dir();
                std::fs::create_dir_all(&d).map_err(es)?;
                open::that_detached(d).map_err(es)?;
                Value::Null
            }
            "open:external" => {
                let u = s(0);
                if u.starts_with("https://") {
                    open::that_detached(u).map_err(es)?;
                }
                Value::Null
            }

            "mymods:list" => {
                let m = self.manifest();
                json!({ "list": self.mods().list(), "mc": m["minecraft"], "loader": m["loader"]["type"] })
            }
            "mymods:packIds" => {
                let (d, m) = (self.game_dir(), self.manifest());
                let projects = pm::pack_projects(&d, &m).await;
                json!({ "projects": projects, "modIds": blocking(move || pm::pack_mod_ids(&d, &m)).await? })
            }
            "mymods:search" => {
                let (mc, l) = self.mods_target()?;
                self.mods().search(&s(0), &mc, &l, arg(a, 1)).await?
            }
            "mymods:installed" => {
                let me = self.clone();
                blocking(move || me.installed_mods()).await?
            }
            "mymods:needIris" => {
                let (d, m) = (self.game_dir(), self.manifest());
                json!(!m.is_null() && !self.mods().has_iris(&blocking(move || pm::pack_mod_ids(&d, &m)).await?))
            }
            "mymods:addModrinth" => {
                self.not_preparing()?;
                let (mc, l) = self.mods_target()?;
                let k = pm::kind_of(&s(1));
                let mut p = self.mods();
                p.pack = pm::pack_projects(&self.game_dir(), &self.manifest()).await.into_iter().collect();
                let id = s(0);
                json!(p.add_modrinth(if k == "mod" && id == "iris" { pm::IRIS } else { &id }, &mc, &l, k).await?)
            }
            "mymods:addFile" => {
                self.not_preparing()?;
                let l = self.mods_target()?.1;
                let files = match arg(a, 0).as_str() {
                    Some(p) => vec![PathBuf::from(p)],
                    None => crate::window::pick_files(win, self.t("Wybierz mod (.jar)", "Choose a mod (.jar)"), self.t("Mody, shadery, paczki tekstur", "Mods, shaders, resource packs"), &["jar", "zip"], true).await,
                };
                let p = self.mods();
                blocking(move || files.iter().map(|f| match p.add_file(f, &l) {
                    Ok(n) => json!({ "ok": n }),
                    Err(e) => json!({ "error": format!("{}: {e}", file_name(f)) }),
                }).collect::<Vec<_>>()).await?.into()
            }
            "mymods:toggle" => to_json(self.mods().set_enabled(&s(0), truthy(arg(a, 1)))?)?,
            "mymods:remove" => {
                self.not_preparing()?;
                to_json(self.mods().remove(&s(0))?)?
            }
            "mymods:updates" => {
                let (mc, l) = self.mods_target()?;
                json!(self.mods().updates(&mc, &l).await?)
            }
            "mymods:update" => {
                self.not_preparing()?;
                to_json(self.mods().apply_update(arg(a, 0)).await?)?
            }

            "appearance:image" => self.image(arg(a, 0), "images", "obrazek").await,
            "appearance:background" => self.image(arg(a, 0), "backgrounds", "tło launchera").await,
            "theme:serverImage" => self.image(arg(a, 0), "server-themes", "tło motywu").await,
            "theme:saveImage" => images::save_theme(&unb64(&s(0))?)?,
            "theme:image" => json!(images::theme(&s(0))),
            "discord:counts" => self.discord_counts().await,
            // tylko pliki, które gracz sam upuścił na okno
            "drop:read" => {
                let p = PathBuf::from(s(0));
                if !lock(&self.dropped).contains(&p) || std::fs::metadata(&p).map_err(es)?.len() > 11 * 1024 * 1024 {
                    return Err("Nie można odczytać pliku.".into());
                }
                json!(b64(&std::fs::read(p).map_err(es)?))
            }

            "win:minimize" => { crate::window::minimize(win); Value::Null }
            "win:toggleMax" => { crate::window::toggle_max(win); Value::Null }
            "win:close" => { self.handle.exit(0); Value::Null }
            "zoom:key" => {
                let next = crate::window::zoom_step(win, &self.settings.get(), &s(0));
                let set = self.settings.set(&json!({ "uiScale": next }))?;
                crate::window::apply_zoom(win, &set);
                self.ui.send("zoom", json!({ "uiScale": set["uiScale"], "factor": crate::window::zoom(win, &set) }));
                Value::Null
            }

            "settings:get" => {
                let (total, max) = system_info();
                json!({ "settings": self.settings.get(), "system": { "totalRamGB": jnum(total), "maxAllowedRamGB": jnum(max) },
                    "defaultGameDir": default_game_dir().to_string_lossy(), "optional": manifest::public_info(&self.manifest())["optional"] })
            }
            "settings:set" => {
                let mut i = arg(a, 0).as_object().cloned().unwrap_or_default();
                i.remove("gameDir"); // folder zmienia się osobno
                let before = self.settings.get()["uiScale"].clone();
                let rpc = ["discordRpc", "discordRpcButton", "lang"].iter().any(|k| i.contains_key(*k)); // status na Discordzie jest w języku launchera
                let scale = i.contains_key("uiScale");
                let out = self.settings.set(&Value::Object(i))?;
                if rpc {
                    self.update_presence();
                }
                if scale && before != out["uiScale"] {
                    crate::window::apply_zoom(win, &out);
                }
                out
            }
            "settings:pickFolder" => json!(crate::window::pick_folder(win, self.t("Wybierz folder instalacji gry", "Choose the game installation folder"), &self.game_dir()).await.map(|p| p.to_string_lossy().into_owned())),
            "settings:changeGameDir" => self.change_game_dir(&s(0), truthy(arg(a, 1))).await?,

            "update:get" => {
                let u = lock(&self.update).clone();
                self.update_view(u)
            }
            "update:check" => {
                // ręczne sprawdzenie w ustawieniach „odkrywa” odłożoną wersję
                if !self.settings.get()["skippedUpdate"].is_null() {
                    self.settings.set(&json!({ "skippedUpdate": null }))?;
                }
                self.check_update().await;
                Value::Null
            }
            "update:start" => to_json(self.start_update(arg(a, 0)["install"] != false).await?)?,
            "update:later" => {
                if self.forced().is_some() {
                    return Err("Ta aktualizacja jest wymagana przez serwer.".into());
                }
                let u = lock(&self.update).clone();
                if !u["version"].is_null() {
                    self.settings.set(&json!({ "skippedUpdate": u["version"] }))?;
                }
                self.set_update(u);
                Value::Null
            }
            "update:install" => to_json(self.install_update()?)?,
            "update:showFile" => {
                let u = lock(&self.update).clone();
                if let Some(f) = u["file"].as_str().filter(|_| u["state"] == "manual") {
                    show_in_folder(Path::new(f))?;
                }
                Value::Null
            }
            _ => return Err(format!("Nieznane polecenie: {ch}")),
        })
    }
}

fn show_in_folder(f: &Path) -> Res<()> {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        std::process::Command::new("explorer.exe").raw_arg(format!("/select,\"{}\"", f.display())).spawn().map(drop).map_err(es)
    }
    #[cfg(not(windows))]
    open::that_detached(f.parent().unwrap_or(f)).map_err(es)
}

/// Schowek. Obiekt musi żyć tak długo jak program – na Linuksie to on oddaje tekst innym oknom.
fn copy(t: &str) -> Res<()> {
    static C: Mutex<Option<arboard::Clipboard>> = Mutex::new(None);
    let mut g = lock(&C);
    if g.is_none() {
        *g = Some(arboard::Clipboard::new().map_err(es)?);
    }
    g.as_mut().unwrap().set_text(t).map_err(|e| format!("Nie udało się skopiować do schowka: {e}"))
}

/// Na tym samym dysku wystarczy zmiana nazwy; inaczej kopia plik po pliku z postępem w procentach.
fn move_dir(from: &Path, to: &Path, pct: &dyn Fn(u64)) -> Res<()> {
    pct(0);
    if let Some(p) = to.parent() {
        std::fs::create_dir_all(p).map_err(es)?;
    }
    let _ = std::fs::remove_dir(to); // pusty folder przeszkadza zmianie nazwy
    if std::fs::rename(from, to).is_ok() {
        pct(100);
        return Ok(());
    }
    let mut files = vec![];
    let mut stack = vec![PathBuf::new()];
    let mut total = 0;
    while let Some(rel) = stack.pop() {
        std::fs::create_dir_all(to.join(&rel)).map_err(es)?;
        for e in std::fs::read_dir(from.join(&rel)).map_err(es)? {
            let e = e.map_err(es)?;
            let r = rel.join(e.file_name());
            let t = e.file_type().map_err(es)?;
            if t.is_dir() {
                stack.push(r);
            } else if t.is_file() {
                let n = e.metadata().map_err(es)?.len();
                total += n;
                files.push((r, n));
            }
        }
    }
    let (mut done, mut last) = (0, 0);
    for (r, n) in files {
        std::fs::copy(from.join(&r), to.join(&r)).map_err(|e| format!("{}: {e}", r.display()))?;
        done += n;
        let p = (done * 100).checked_div(total).unwrap_or(100);
        if p != last {
            last = p;
            pct(p);
        }
    }
    pct(100);
    Ok(())
}
