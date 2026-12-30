//! Konta zapisane w accounts.json (format wspólny z wersją Electron):
//! { active, loggedOut?, list: [ {id:"offline:nick",type:"offline",name}, {id:"melina:nick",type:"melina",name,remember,token,tokenEnc},
//!   {id:"ms:<uuid>",type:"microsoft",name,uuid,refresh,encrypted} ] }
use crate::crypt::Vault;
use crate::ctx::*;
use crate::msauth::{self, McSession, MsApp};
use crate::re;
use crate::util::*;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::{Duration, Instant};

pub struct Accounts {
    file: PathBuf,
    vault: Vault,
    auth_url: String,
    lock: Mutex<()>,
    sessions: tokio::sync::Mutex<HashMap<String, (Instant, McSession)>>,
}

/// Dane konta potrzebne do uruchomienia gry.
pub struct LaunchAuth {
    pub name: String,
    pub uuid: String,
    pub token: String,
    pub xuid: String,
    pub client_token: String,
    pub user_type: &'static str,
}

pub const RELOGIN: &str = "Sesja wygasła. Zaloguj się ponownie.";

/// Przed tym w błędzie stoi JSON bana z panelu: { reason, until, ip }. Okno z powodem pokazuje `App::ban_out`.
const BAN: &str = "BAN:";
/// Ban z treści błędu (None = zwykły błąd).
pub fn ban_of(e: &str) -> Option<Value> {
    serde_json::from_str(e.strip_prefix(BAN)?).ok()
}

struct Data {
    active: Option<String>,
    logged_out: bool,
    list: Vec<Value>,
}
impl Data {
    fn active(&self) -> Option<&Value> {
        if self.logged_out {
            return None;
        }
        self.by_id(self.active.as_deref()).or(self.list.first())
    }
    fn by_id(&self, id: Option<&str>) -> Option<&Value> {
        self.list.iter().find(|a| id.is_some() && a["id"].as_str() == id)
    }
}
fn public(a: Option<&Value>) -> Value {
    a.map(|a| json!({ "id": a["id"], "type": a["type"], "name": a["name"] })).unwrap_or(Value::Null)
}

fn ok(status: u16, j: Value) -> Res<Value> {
    if (200..300).contains(&status) {
        return Ok(j);
    }
    if j["ban"].is_object() {
        return Err(format!("{BAN}{}", j["ban"]));
    }
    Err(j["error"].as_str().map(Into::into).unwrap_or_else(|| format!("Błąd serwera logowania ({status}).")))
}

async fn mojang_face(who: &str) -> Value {
    match crate::skin::public_skin(who).await {
        Ok(Some(d)) => json!({ "dataUrl": d }),
        Ok(None) => json!({}),
        Err(_) => json!({ "head": who }),
    }
}
impl Accounts {
    pub fn new(dir: PathBuf, auth_url: &str) -> Self {
        let s = Accounts {
            file: dir.join("accounts.json"),
            vault: Vault::new(&dir),
            auth_url: auth_url.trim_end_matches('/').into(),
            lock: Mutex::new(()),
            sessions: Default::default(),
        };
        s.migrate();
        // „Zapamiętaj mnie” odznaczone → po ponownym uruchomieniu znowu ekran logowania
        let mut d = s.read();
        if d.by_id(d.active.as_deref()).is_some_and(|a| a["remember"] == false) && !d.logged_out {
            d.logged_out = true;
            let _ = s.write(&d);
        }
        s
    }

    /// Wersje <0.4 trzymały jedno konto w account.json
    fn migrate(&self) {
        let old = self.file.with_file_name("account.json");
        if self.file.exists() {
            return;
        }
        let Some(Value::Object(mut a)) = read_json(&old) else { return };
        let id = if a.get("type").is_some_and(|t| t == "microsoft") {
            format!("ms:{}", text(&a["uuid"]))
        } else {
            format!("offline:{}", text(a.get("name").unwrap_or(&Value::Null)).to_lowercase())
        };
        a.insert("id".into(), json!(id));
        if self.write(&Data { active: Some(id), logged_out: false, list: vec![Value::Object(a)] }).is_ok() {
            let _ = std::fs::remove_file(old);
        }
    }
    fn read(&self) -> Data {
        let j = read_json(&self.file).unwrap_or(Value::Null);
        Data { active: j["active"].as_str().map(Into::into), logged_out: truthy(&j["loggedOut"]), list: arr(&j["list"]).to_vec() }
    }
    fn write(&self, d: &Data) -> Res<()> {
        let mut j = json!({ "active": d.active, "list": d.list });
        if d.logged_out {
            j["loggedOut"] = json!(true);
        }
        write_atomic(&self.file, j.to_string().as_bytes())?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let _ = std::fs::set_permissions(&self.file, std::fs::Permissions::from_mode(0o600));
        }
        Ok(())
    }
    fn update(&self, f: impl FnOnce(&mut Data) -> Res<()>) -> Res<Value> {
        let _g = self.lock.lock().unwrap_or_else(|e| e.into_inner());
        let mut d = self.read();
        f(&mut d)?;
        self.write(&d)?;
        Ok(Self::view(&d))
    }
    fn upsert(&self, acc: Value) -> Res<Value> {
        self.update(|d| {
            d.list.retain(|a| a["id"] != acc["id"]);
            d.active = acc["id"].as_str().map(Into::into);
            d.list.push(acc);
            d.logged_out = false;
            Ok(())
        })
    }

    fn view(d: &Data) -> Value {
        // po wylogowaniu: ostatnie konto do szybkiego ponownego logowania
        let last = if d.logged_out { d.by_id(d.active.as_deref()) } else { None };
        json!({ "active": public(d.active()), "remembered": public(last), "list": d.list.iter().map(|a| public(Some(a))).collect::<Vec<_>>() })
    }
    /// Publiczny widok (bez tokenów).
    pub fn state(&self) -> Value {
        Self::view(&self.read())
    }
    fn active_raw(&self) -> Option<Value> {
        self.read().active().cloned()
    }

    // ---------- konto serwera (panel) ----------

    async fn api(&self, p: &str, body: Value) -> Res<Value> {
        let (status, j) = self.post(p, body).await?;
        ok(status, j)
    }
    async fn post(&self, p: &str, body: Value) -> Res<(u16, Value)> {
        if self.auth_url.is_empty() {
            return Err("Logowanie kontem serwera jest niedostępne w tej wersji.".into());
        }
        let r = http().post(format!("{}/api/auth/{p}", self.auth_url)).json(&body).timeout(Duration::from_secs(if p == "register" { 40 } else { 12 })).send().await // rejestracja czeka, aż panel wyśle maila
            .map_err(|_| "Brak połączenia z serwerem logowania. Sprawdź internet i spróbuj ponownie.".to_string())?;
        let status = r.status().as_u16();
        Ok((status, r.json().await.unwrap_or_else(|_| json!({}))))
    }
    /// Zapytanie o skina konta serwera `id`. None = panel (jeszcze) nie obsługuje skinów.
    async fn skin_api(&self, id: &str, p: &str, mut body: Value) -> Res<Option<Value>> {
        let d = self.read();
        let a = d.by_id(Some(id)).filter(|_| !self.auth_url.is_empty()).ok_or(RELOGIN)?;
        body["token"] = json!(self.server_token(a)?);
        let (status, j) = self.post(p, body).await?;
        if status == 404 {
            return Ok(None);
        }
        ok(status, j).map(Some)
    }
    /// Zapisuje skina w panelu, skąd pobiera go gra (łatka z folderu agent/). false = panel nie obsługuje skinów.
    pub async fn upload_skin(&self, id: &str, b: &[u8], variant: &str) -> Res<bool> {
        Ok(self.skin_api(id, "skin", json!({ "variant": variant, "png": b64(b) })).await?.is_some())
    }
    /// Skąd gra pobiera skiny graczy (publiczny adres panelu).
    pub fn skins_url(&self) -> String {
        if self.auth_url.is_empty() { String::new() } else { format!("{}/api/auth/skins/", self.auth_url) }
    }
    /// Skin gracza z listy, taki sam jak w grze: { dataUrl } albo {} (domyślny).
    /// Gdy panel nie zna gracza (wchodzi bez launchera), skin jest od Mojang po samym nicku.
    /// { head: id albo nick } = Mojang nie odpowiada, główkę da mc-heads (bywa, że pokazuje Steve'a mimo skina, stąd dopiero druga w kolejce).
    pub async fn player_skin(&self, nick: &str) -> Res<Value> {
        if !re!(r"^[A-Za-z0-9_]{3,16}$").is_match(nick) {
            return Ok(json!({}));
        }
        if self.auth_url.is_empty() {
            return Ok(mojang_face(nick).await);
        }
        let r = http().get(format!("{}{nick}.json", self.skins_url())).timeout(Duration::from_secs(12)).send().await.map_err(net)?;
        if r.status().as_u16() == 404 {
            // konto z hasłem bez skina nie dostaje skina gracza premium o tym samym nicku
            let account = r.json::<Value>().await.is_ok_and(|j| j["account"] == true);
            return Ok(if account { json!({}) } else { mojang_face(nick).await });
        }
        let j: Value = r.error_for_status().map_err(net)?.json().await.map_err(net)?;
        if let Some(id) = j["premium"].as_str().filter(|x| re!(r"^[0-9a-f]{32}$").is_match(x)) {
            return Ok(mojang_face(id).await);
        }
        let Some(hash) = ["slim", "default"].iter().find_map(|k| j["textures"][k].as_str()).filter(|h| is_sha1(h)) else { return Ok(json!({})) };
        let b = crate::skin::texture(&format!("{}textures/{hash}", self.skins_url())).await?;
        Ok(json!({ "dataUrl": data_url("image/png", &b) }))
    }
    /// Skin zapisany na serwerze: { skin: { variant, png } | null, removed: usunięty przez administratora }.
    pub async fn server_skin(&self, id: &str) -> Res<Option<Value>> {
        self.skin_api(id, "skin-get", json!({})).await
    }
    fn save_server(&self, r: &Value, remember: bool) -> Res<Value> {
        let (Some(nick), Some(token)) = (r["nick"].as_str(), r["token"].as_str()) else { return Err("Błąd serwera logowania (pusta odpowiedź).".into()) };
        let id = format!("melina:{}", nick.to_lowercase());
        let old = self.read().by_id(Some(&id)).and_then(|a| self.server_token(a).ok()).filter(|t| t != token);
        let (token, enc) = self.vault.encrypt(token);
        let st = self.upsert(json!({ "id": id, "type": "melina", "name": nick, "remember": remember, "token": token, "tokenEnc": enc }))?;
        self.revoke(old); // zapamiętana sesja, zastąpiona logowaniem hasłem
        Ok(st)
    }
    pub async fn login_server(&self, nick: &str, password: &str, remember: bool) -> Res<Value> {
        self.save_server(&self.api("login", json!({ "nick": nick, "password": password })).await?, remember)
    }
    /// Rejestracja. Panel ze skrzynką wysyła kod: { pending, email, minutes } i konto powstaje dopiero po `confirm_server`.
    /// Panel bez skrzynki (i starszy) zakłada konto od razu.
    pub async fn register_server(&self, nick: &str, email: &str, password: &str, remember: bool, lang: &str) -> Res<Value> {
        let r = self.api("register", json!({ "nick": nick, "email": email, "password": password, "confirm": true, "lang": lang })).await?;
        if r["pending"].is_string() { Ok(r) } else { self.save_server(&r, remember) }
    }
    /// Kod z maila kończy rejestrację i loguje na nowe konto.
    pub async fn confirm_server(&self, pending: &str, code: &str, remember: bool) -> Res<Value> {
        self.save_server(&self.api("confirm", json!({ "pending": pending, "code": code })).await?, remember)
    }
    pub async fn forgot(&self, who: &str, lang: &str) -> Res<Value> {
        self.api("forgot", json!({ "who": who, "lang": lang })).await
    }
    fn server_token(&self, a: &Value) -> Res<String> {
        let t = a["token"].as_str().ok_or(RELOGIN)?;
        if truthy(&a["tokenEnc"]) { self.vault.decrypt(t).ok_or_else(|| RELOGIN.into()) } else { Ok(t.into()) }
    }
    /// E-mail aktywnego konta serwera (null dla innych kont).
    pub async fn my_email(&self) -> Res<Value> {
        match self.active_raw() {
            Some(a) if a["type"] == "melina" => Ok(self.api("me", json!({ "token": self.server_token(&a)? })).await?["email"].take()),
            _ => Ok(Value::Null),
        }
    }
    pub async fn change_email(&self, email: &str, lang: &str) -> Res<Value> {
        match self.active_raw() {
            Some(a) if a["type"] == "melina" => Ok(self.api("email", json!({ "token": self.server_token(&a)?, "email": email, "lang": lang })).await?["email"].take()),
            _ => Err("Zmiana e-maila działa tylko dla konta serwera (logowanie nickiem i hasłem).".into()),
        }
    }

    /// Przed startem gry: „bilet” na serwerze logowania (nick + IP na 10 minut), dzięki któremu mod na serwerze
    /// gry wie, że to naprawdę Ty.
    pub async fn game_ticket(&self) -> Res<Option<Value>> {
        let Some(a) = self.active_raw().filter(|_| !self.auth_url.is_empty()) else { return Ok(None) };
        match a["type"].as_str() {
            Some("melina") => {
                let r = match self.server_token(&a) {
                    Ok(t) => self.api("ticket", json!({ "token": t })).await,
                    Err(e) => Err(e),
                };
                match r {
                    Err(e) if ban_of(&e).is_none() && e.contains("wygasła") => {
                        let _ = self.expire(&a);
                        Err(RELOGIN.into())
                    }
                    r => r.map(Some),
                }
            }
            Some("microsoft") => {
                let s = self.ms_session(&a).await?;
                self.api("premium", json!({ "mcToken": s.token })).await.map(Some)
            }
            _ => Ok(None), // dawne konto „sam nick” – bez biletu
        }
    }

    /// Czy aktywne konto (albo ten adres IP) ma bana. Inne błędy pomijamy: brak połączenia i starszy panel nie blokują gry.
    pub async fn check_ban(&self) -> Res<()> {
        let Some(a) = self.active_raw().filter(|_| !self.auth_url.is_empty()) else { return Ok(()) };
        let r = match a["type"].as_str() {
            Some("melina") => match self.server_token(&a) {
                Ok(t) => self.api("ban", json!({ "token": t })).await,
                Err(e) => Err(e),
            },
            Some("microsoft") => match self.ms_session(&a).await {
                Ok(s) => self.api("ban", json!({ "mcToken": s.token })).await,
                Err(e) => Err(e),
            },
            _ => return Ok(()),
        };
        // w trakcie zapytania gracz mógł przełączyć się na inne konto
        match r {
            Err(e) if ban_of(&e).is_some() && self.active_raw().is_some_and(|b| b["id"] == a["id"]) => Err(e),
            _ => Ok(()),
        }
    }

    // ---------- kosmetyki ----------

    /// Kosmetyki aktywnego konta: { list: [{ id, name, nameEn, category, preview, look, sale, owned, worn }] }. O tym, kto co ma, decyduje panel.
    /// None = starszy panel, brak konta albo dawne konto „sam nick”.
    pub async fn cosmetics(&self) -> Res<Option<Value>> {
        self.cosmetics_api("cosmetics", json!({})).await
    }
    pub async fn equip(&self, id: &str, on: bool) -> Res<Value> {
        self.cosmetics_api("equip", json!({ "id": id, "on": on })).await?.ok_or_else(|| "Kosmetyki są teraz niedostępne.".into())
    }
    /// Modele do podglądu na postaci: { models: { id: model } }. Tylko w pamięci, na dysk nic nie zapisujemy.
    pub async fn cosmetic_looks(&self, ids: &Value) -> Res<Value> {
        Ok(self.cosmetics_api("look", json!({ "ids": ids })).await?.unwrap_or_else(|| json!({ "models": {} })))
    }
    async fn cosmetics_api(&self, p: &str, mut body: Value) -> Res<Option<Value>> {
        let Some(a) = self.active_raw().filter(|_| !self.auth_url.is_empty()) else { return Ok(None) };
        match a["type"].as_str() {
            Some("melina") => body["token"] = json!(self.server_token(&a)?),
            Some("microsoft") => body["mcToken"] = json!(self.ms_session(&a).await?.token),
            _ => return Ok(None),
        }
        let (status, j) = self.post(p, body).await?;
        if status == 404 { Ok(None) } else { ok(status, j).map(Some) }
    }
    /// Obrazek kosmetyku (obrót postaci w klatkach). `file` to suma treści, więc raz pobrany zostaje na dysku.
    pub async fn cosmetic_image(&self, id: &str, file: &str, dir: &std::path::Path) -> Res<String> {
        if !re!(r"^[0-9a-f]{40}\.(png|webp)$").is_match(file) {
            return Err("Nie udało się wczytać obrazka.".into());
        }
        let f = dir.join(file);
        let fits = |b: &[u8]| sha256_hex(b).starts_with(&file[..40]);
        let b = match std::fs::read(&f).ok().filter(|b| fits(b)) {
            Some(b) => b,
            None => {
                let r = http().post(format!("{}/api/auth/preview", self.auth_url)).json(&json!({ "id": id })).timeout(Duration::from_secs(20)).send().await.map_err(net)?;
                let b = r.error_for_status().map_err(net)?.bytes().await.map_err(net)?.to_vec();
                if !fits(&b) {
                    return Err("Nie udało się wczytać obrazka.".into());
                }
                write_atomic(&f, &b)?;
                b
            }
        };
        Ok(data_url(if file.ends_with(".png") { "image/png" } else { "image/webp" }, &b))
    }

    // ---------- lista kont ----------

    /// Szybkie logowanie na zapamiętane konto. Sesję konta z hasłem najpierw sprawdza serwer: gdy wygasła
    /// (60 dni albo zmiana hasła), trzeba podać hasło. Bez połączenia wpuszcza, tak jak przy starcie launchera.
    pub async fn select(&self, id: &str) -> Res<Value> {
        if let Some(a) = self.read().by_id(Some(id)).filter(|a| a["type"] == "melina" && truthy(&a["token"])).cloned() {
            let r = match self.server_token(&a) {
                Ok(t) => self.api("me", json!({ "token": t })).await,
                Err(e) => Err(e),
            };
            match r {
                Err(e) if ban_of(&e).is_some() => return Err(e),
                Err(e) if e.contains("wygasła") => {
                    self.expire(&a)?;
                    return Err(RELOGIN.into());
                }
                _ => {}
            }
        }
        self.update(|d| {
            let i = d.list.iter().position(|a| a["id"] == id).ok_or("Nie ma takiego konta.")?;
            if d.list[i]["type"] == "melina" && !truthy(&d.list[i]["token"]) {
                return Err("Podaj hasło, żeby zalogować się na to konto.".into());
            }
            // lista jest w kolejności używania (ostatnie na końcu) – okno logowania pokazuje dwa ostatnie
            let a = d.list.remove(i);
            d.list.push(a);
            d.active = Some(id.into());
            d.logged_out = false;
            Ok(())
        })
    }
    /// „Wyloguj”: launcher wraca do ekranu logowania, a konto zostaje zapamiętane razem z sesją, żeby szybkie
    /// logowanie działało bez hasła (tak samo jak konto Microsoft). Sesję kończy dopiero `remove`.
    pub fn logout(&self) -> Res<Value> {
        self.update(|d| {
            d.logged_out = true;
            Ok(())
        })
    }
    /// Sesja konta serwera `old` wygasła: konto zostaje na ekranie logowania, ale wymaga hasła.
    /// Gdy w trakcie zapytania gracz zalogował się od nowa albo na inne konto, tamto logowanie zostaje.
    fn expire(&self, old: &Value) -> Res<Value> {
        self.update(|d| {
            let active = d.active.as_deref() == old["id"].as_str();
            if let Some(a) = d.list.iter_mut().find(|a| a["id"] == old["id"] && a["token"] == old["token"]) {
                a["token"] = Value::Null;
                d.logged_out |= active;
            }
            Ok(())
        })
    }
    /// Unieważnia sesję na serwerze, w tle.
    fn revoke(&self, token: Option<String>) {
        if let Some(t) = token.filter(|_| !self.auth_url.is_empty()) {
            let req = http().post(format!("{}/api/auth/logout", self.auth_url)).json(&json!({ "token": t })).timeout(Duration::from_secs(12)).send();
            tokio::spawn(req);
        }
    }
    /// „Zapomnij to konto”: usuwa je z launchera i unieważnia jego sesję na serwerze.
    pub async fn remove(&self, id: &str) -> Res<Value> {
        let mut token = None;
        let st = self.update(|d| {
            token = d.by_id(Some(id)).filter(|a| a["type"] == "melina").and_then(|a| self.server_token(a).ok());
            d.list.retain(|a| a["id"] != id);
            if d.active.as_deref() == Some(id) {
                d.active = d.list.last().and_then(|a| a["id"].as_str()).map(Into::into);
            }
            Ok(())
        })?;
        self.revoke(token);
        Ok(st)
    }
    pub fn add_offline(&self, name: &str) -> Res<Value> {
        let name = name.trim();
        if !re!(r"^[A-Za-z0-9_]{3,16}$").is_match(name) {
            return Err("Nick: 3–16 znaków, tylko litery, cyfry i _".into());
        }
        self.upsert(json!({ "id": format!("offline:{}", name.to_lowercase()), "type": "offline", "name": name }))
    }

    // ---------- Microsoft ----------

    pub async fn add_microsoft(&self, code: &str) -> Res<Value> {
        let s = msauth::login(&MsApp::from_config(), code).await?;
        let id = format!("ms:{}", s.uuid);
        let (refresh, enc) = self.vault.encrypt(&s.refresh);
        let st = self.upsert(json!({ "id": id, "type": "microsoft", "name": s.name, "uuid": s.uuid, "refresh": refresh, "encrypted": enc }))?;
        self.sessions.lock().await.insert(id, (Instant::now(), s));
        Ok(st)
    }

    /// Token Minecrafta jest ważny 24 h, więc trzymamy go w pamięci do 20 h – bez logowania przy każdym otwarciu skina.
    /// Blokada na czas odświeżania: dwa równoległe odświeżenia zużyłyby ten sam jednorazowy token.
    async fn ms_session(&self, a: &Value) -> Res<McSession> {
        let id = text(&a["id"]);
        let mut cache = self.sessions.lock().await;
        if let Some((at, s)) = cache.get(&id) {
            if at.elapsed() < Duration::from_secs(20 * 3600) {
                return Ok(s.clone());
            }
        }
        // świeży odczyt: poprzednie odświeżenie mogło już zapisać nowy token
        let a = self.read().by_id(Some(&id)).cloned().ok_or("Nie ma takiego konta.")?;
        let expired = |e: String| format!("Sesja konta Microsoft wygasła. Usuń konto {} i dodaj je ponownie. ({e})", text(&a["name"]));
        let raw = text(&a["refresh"]);
        let tok = if truthy(&a["encrypted"]) { self.vault.decrypt(&raw).ok_or_else(|| expired("nie można odczytać zapisanego tokenu".into()))? } else { raw };
        let s = msauth::refresh(&MsApp::from_config(), &tok).await.map_err(|e| {
            if msauth::rejected(&e) {
                expired(e)
            } else if e.ends_with("HTTP 429") {
                crate::skin::TOO_MANY.into()
            } else {
                format!("Nie udało się połączyć z kontem Microsoft. Spróbuj ponownie za chwilę. ({e})")
            }
        })?;
        let (refresh, enc) = self.vault.encrypt(&s.refresh);
        self.update(|d| {
            // bez zmiany aktywnego konta
            if let Some(x) = d.list.iter_mut().find(|x| x["id"] == *id) {
                x["name"] = json!(s.name);
                x["refresh"] = json!(refresh);
                x["encrypted"] = json!(enc);
            }
            Ok(())
        })?;
        cache.insert(id, (Instant::now(), s.clone()));
        Ok(s)
    }

    pub async fn launch_auth(&self) -> Res<LaunchAuth> {
        let a = self.active_raw().ok_or("Najpierw dodaj konto.")?;
        if a["type"] == "microsoft" {
            let s = self.ms_session(&a).await?;
            return Ok(LaunchAuth { name: s.name, uuid: s.uuid, token: s.token, xuid: s.xuid, client_token: uuid::Uuid::new_v4().to_string(), user_type: "msa" });
        }
        Ok(offline_auth(&text(&a["name"])))
    }
    /// Zapomina sesję konta `id` (np. gdy serwer odrzucił token).
    pub async fn forget_session(&self, id: &str) {
        self.sessions.lock().await.remove(id);
    }
    /// Token API Minecraft konta Microsoft `id` (do zmiany skina).
    pub async fn minecraft_token(&self, id: &str) -> Res<String> {
        let a = self.read().by_id(Some(id)).cloned().ok_or("Najpierw dodaj konto.")?;
        if a["type"] != "microsoft" {
            return Err("Zmiana skina w launcherze działa na razie tylko dla kont Microsoft (premium).".into());
        }
        Ok(self.ms_session(&a).await?.token)
    }
}

/// UUID v3 z nicku (przestrzeń DNS) – tak samo liczył go minecraft-launcher-core.
pub fn offline_auth(name: &str) -> LaunchAuth {
    let u = uuid::Uuid::new_v3(&uuid::Uuid::NAMESPACE_DNS, name.as_bytes()).to_string();
    LaunchAuth { name: name.into(), uuid: u.clone(), token: u.clone(), xuid: u.clone(), client_token: u, user_type: "mojang" }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[tokio::test]
    async fn konta_z_electrona() {
        let d = std::env::temp_dir().join(format!("melina-acc-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&d).unwrap();
        std::fs::write(d.join("accounts.json"), r#"{"active":"melina:ala","list":[{"id":"offline:jan","type":"offline","name":"Jan"},{"id":"melina:ala","type":"melina","name":"Ala","remember":true,"token":"t","tokenEnc":false}]}"#).unwrap();
        let a = Accounts::new(d.clone(), "");
        assert_eq!(a.state()["active"], json!({ "id": "melina:ala", "type": "melina", "name": "Ala" }));
        a.select("offline:jan").await.unwrap();
        assert!(a.select("offline:x").await.is_err());
        assert!(a.add_offline("z").is_err());
        assert_eq!(a.add_offline(" Ola_1 ").unwrap()["active"]["id"], "offline:ola_1");
        assert_eq!(a.remove("offline:ola_1").await.unwrap()["active"]["id"], "offline:jan");
        a.select("melina:ala").await.unwrap();
        let st = a.logout().unwrap();
        assert_eq!((&st["active"], &st["remembered"]["name"]), (&Value::Null, &json!("Ala")));
        assert_eq!(a.select("melina:ala").await.unwrap()["active"]["name"], "Ala"); // szybkie logowanie bez hasła
        std::fs::remove_dir_all(d).unwrap();
    }
    /// Udaje panel: odpowiada po kolei podanymi odpowiedziami, zwraca odebrane zapytania.
    fn panel(answers: Vec<(&'static str, &'static str)>) -> (String, std::thread::JoinHandle<Vec<String>>) {
        use std::io::{Read, Write};
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}", l.local_addr().unwrap());
        let h = std::thread::spawn(move || {
            answers.into_iter().map(|(status, body)| {
                let (mut c, _) = l.accept().unwrap();
                let (mut got, mut buf) = (String::new(), [0u8; 4096]);
                while !(got.ends_with('}') || got.starts_with("GET ") && got.ends_with("\r\n\r\n")) {
                    let n = c.read(&mut buf).unwrap();
                    assert!(n > 0, "urwane zapytanie: {got}");
                    got += &String::from_utf8_lossy(&buf[..n]);
                }
                write!(c, "HTTP/1.1 {status}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len()).unwrap();
                got
            }).collect()
        });
        (url, h)
    }
    #[tokio::test]
    async fn szybkie_logowanie() {
        let d = std::env::temp_dir().join(format!("melina-acc-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&d).unwrap();
        let saved = r#"{"active":"melina:ala","list":[{"id":"melina:ala","type":"melina","name":"Ala","remember":true,"token":"t1","tokenEnc":false}]}"#;
        std::fs::write(d.join("accounts.json"), saved).unwrap();
        let (url, h) = panel(vec![("200 OK", r#"{"email":"a@b.pl"}"#), ("401 Unauthorized", r#"{"error":"Sesja wygasła. Zaloguj się ponownie."}"#)]);
        let a = Accounts::new(d.clone(), &url);
        a.logout().unwrap();
        assert_eq!(a.select("melina:ala").await.unwrap()["active"]["name"], "Ala");
        a.logout().unwrap();
        assert_eq!(a.select("melina:ala").await.unwrap_err(), RELOGIN); // sesja wygasła na serwerze
        let st = a.state();
        assert_eq!((&st["active"], &st["remembered"]["name"]), (&Value::Null, &json!("Ala")));
        assert!(a.select("melina:ala").await.unwrap_err().contains("Podaj hasło")); // bez pytania serwera
        let got = h.join().unwrap();
        assert!(got.iter().all(|r| r.starts_with("POST /api/auth/me ") && r.contains("\"t1\"")), "{got:?}");

        // spóźniona odpowiedź „wygasła” nie psuje nowszego logowania
        let stale = json!({ "id": "melina:ala", "token": "t1" });
        std::fs::write(d.join("accounts.json"), saved.replace("t1", "t2")).unwrap();
        assert_eq!(a.expire(&stale).unwrap()["active"]["name"], "Ala");
        std::fs::write(d.join("accounts.json"), saved).unwrap();
        a.add_offline("Jan").unwrap();
        assert_eq!(a.expire(&stale).unwrap()["active"]["name"], "Jan");

        // panel nie odpowiada: wpuszcza; zapomnienie konta unieważnia sesję na serwerze
        std::fs::write(d.join("accounts.json"), saved).unwrap();
        let a = Accounts::new(d.clone(), &url);
        a.logout().unwrap();
        assert_eq!(a.select("melina:ala").await.unwrap()["active"]["name"], "Ala");
        let (url, h) = panel(vec![("200 OK", "{}")]);
        let a = Accounts::new(d.clone(), &url);
        assert_eq!(a.remove("melina:ala").await.unwrap()["list"], json!([]));
        let got = tokio::task::spawn_blocking(|| h.join().unwrap()).await.unwrap();
        assert!(got[0].starts_with("POST /api/auth/logout ") && got[0].contains("\"t1\""), "{got:?}");
        std::fs::remove_dir_all(d).unwrap();
    }
    #[tokio::test]
    async fn ban() {
        const BANNED: &str = r#"{"error":"Masz bana wygasła","code":"banned","ban":{"reason":"Spam","until":null,"ip":false}}"#;
        let d = std::env::temp_dir().join(format!("melina-acc-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&d).unwrap();
        std::fs::write(d.join("accounts.json"), r#"{"active":"melina:ala","list":[{"id":"melina:ala","type":"melina","name":"Ala","remember":true,"token":"t1","tokenEnc":false}]}"#).unwrap();
        let (url, h) = panel(vec![("403 Forbidden", BANNED), ("404 Not Found", r#"{"error":"Nie ma takiej funkcji."}"#), ("403 Forbidden", BANNED), ("403 Forbidden", BANNED), ("403 Forbidden", BANNED)]);
        let a = Accounts::new(d.clone(), &url);
        assert_eq!(ban_of(&a.check_ban().await.unwrap_err()).unwrap()["reason"], "Spam");
        a.check_ban().await.unwrap(); // starszy panel nie zna tego pytania
        assert!(ban_of(&a.game_ticket().await.unwrap_err()).is_some());
        a.logout().unwrap();
        assert!(ban_of(&a.select("melina:ala").await.unwrap_err()).is_some());
        assert_eq!(a.state()["active"], Value::Null);
        assert!(ban_of(&a.login_server("Ala", "haslo1234", true).await.unwrap_err()).is_some());
        a.check_ban().await.unwrap(); // nikt nie jest zalogowany: bez pytania
        assert!(h.join().unwrap()[0].starts_with("POST /api/auth/ban "));
        assert_eq!(ban_of("Błąd"), None);
        std::fs::remove_dir_all(d).unwrap();
    }
    #[tokio::test]
    async fn glowka_konta_z_haslem_bez_skina() {
        let d = std::env::temp_dir().join(format!("melina-acc-{}", uuid::Uuid::new_v4()));
        let (url, h) = panel(vec![("404 Not Found", r#"{"error":"Ten gracz nie ma skina.","account":true}"#)]);
        let a = Accounts::new(d, &url);
        assert_eq!(a.player_skin("Notch").await.unwrap(), json!({})); // Steve, nie skin gracza premium o tym nicku
        assert_eq!(a.player_skin("zły nick").await.unwrap(), json!({})); // bez pytania panelu
        assert!(h.join().unwrap()[0].starts_with("GET /api/auth/skins/Notch.json "));
    }
    #[tokio::test]
    async fn kosmetyki() {
        let d = std::env::temp_dir().join(format!("melina-acc-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&d).unwrap();
        std::fs::write(d.join("accounts.json"), r#"{"active":"melina:ala","list":[{"id":"melina:ala","type":"melina","name":"Ala","remember":true,"token":"t1","tokenEnc":false}]}"#).unwrap();
        let (url, h) = panel(vec![("404 Not Found", r#"{"error":"Nie ma takiej funkcji."}"#), ("404 Not Found", r#"{"error":"Nie ma takiej funkcji."}"#), ("403 Forbidden", r#"{"error":"Nie masz tego kosmetyku."}"#), ("200 OK", "obrazek"), ("200 OK", "podmieniony")]);
        let a = Accounts::new(d.clone(), &url);
        assert_eq!(a.cosmetics().await.unwrap(), None); // starszy panel
        assert_eq!(a.cosmetic_looks(&json!(["k1"])).await.unwrap(), json!({ "models": {} }));
        assert_eq!(a.equip("k1", true).await.unwrap_err(), "Nie masz tego kosmetyku.");
        let file = format!("{}.webp", &sha256_hex(b"obrazek")[..40]);
        let img = a.cosmetic_image("k1", &file, &d).await.unwrap();
        assert_eq!(a.cosmetic_image("k1", &file, &d).await.unwrap(), img); // drugi raz z dysku
        assert!(a.cosmetic_image("k1", "../accounts.json", &d).await.is_err());
        assert!(a.cosmetic_image("k1", &format!("{}.png", "0".repeat(40)), &d).await.is_err()); // inna suma
        let got = h.join().unwrap();
        assert!(got[1].contains("[\"k1\"]") && got[2].starts_with("POST /api/auth/equip ") && got[2].contains("\"t1\""), "{got:?}");
        a.logout().unwrap();
        assert_eq!(a.cosmetics().await.unwrap(), None);
        std::fs::remove_dir_all(d).unwrap();
    }
    /// Prawdziwy panel i Mojang: PLAYERS="nick nick" cargo test --release --lib glowki_na_zywo -- --ignored --nocapture
    #[tokio::test]
    #[ignore]
    async fn glowki_na_zywo() {
        let a = Accounts::new(std::env::temp_dir(), "https://melinasmp-api.duckdns.org");
        let mut out = json!({});
        for n in std::env::var("PLAYERS").unwrap().split(' ') {
            out[n] = a.player_skin(n).await.unwrap();
        }
        println!("WYNIK {out}");
    }
    #[test]
    fn rejestracja_z_kodem_z_maila() {
        use std::io::{Read, Write};
        // udawany panel: na rejestrację odpowiada prośbą o kod, na kod – tokenem
        let srv = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}", srv.local_addr().unwrap());
        let panel = std::thread::spawn(move || {
            [r#"{"pending":"id1","email":"a@b.pl","minutes":30}"#, r#"{"token":"t","nick":"Ala"}"#].map(|answer| {
                let (mut s, _) = srv.accept().unwrap();
                let mut req = String::new();
                let mut b = [0; 4096];
                while !req.ends_with('}') {
                    let n = s.read(&mut b).unwrap();
                    req.push_str(std::str::from_utf8(&b[..n]).unwrap());
                }
                write!(s, "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nConnection: close\r\nContent-Length: {}\r\n\r\n{answer}", answer.len()).unwrap();
                req
            })
        });
        let d = std::env::temp_dir().join(format!("melina-acc-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&d).unwrap();
        let a = Accounts::new(d.clone(), &url);
        let rt = tokio::runtime::Runtime::new().unwrap();
        let r = rt.block_on(a.register_server("Ala", "a@b.pl", "haslo1234", true, "en")).unwrap();
        assert_eq!(r["pending"], "id1");
        assert_eq!(a.state()["active"], Value::Null); // bez kodu nie ma konta
        let st = rt.block_on(a.confirm_server("id1", "123456", true)).unwrap();
        assert_eq!(st["active"]["name"], "Ala");
        let [reg, conf] = panel.join().unwrap();
        assert!(reg.starts_with("POST /api/auth/register ") && reg.contains(r#""confirm":true"#) && reg.contains(r#""lang":"en""#));
        assert!(conf.starts_with("POST /api/auth/confirm ") && conf.contains(r#""code":"123456""#) && conf.contains(r#""pending":"id1""#));
        std::fs::remove_dir_all(d).unwrap();
    }
    #[test]
    fn uuid_offline() {
        // wartość z uuid.v3('Steve', uuid.v3.DNS) w Node
        assert_eq!(offline_auth("Steve").uuid, "e9df5bd1-28bb-31c6-8eb0-4ad41f47d874");
    }
    #[tokio::test]
    async fn kolejnosc_uzywania() {
        let d = std::env::temp_dir().join(format!("melina-acc-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&d).unwrap();
        std::fs::write(d.join("accounts.json"), r#"{"active":"offline:c","list":[{"id":"offline:a","type":"offline","name":"a"},{"id":"offline:b","type":"offline","name":"b"},{"id":"offline:c","type":"offline","name":"c"}]}"#).unwrap();
        let a = Accounts::new(d.clone(), "");
        let names = |v: Value| arr(&v["list"]).iter().map(|x| text(&x["name"])).collect::<String>();
        assert_eq!(names(a.select("offline:a").await.unwrap()), "bca");
        assert_eq!(names(a.select("offline:b").await.unwrap()), "cab");
        assert!(a.select("offline:x").await.is_err());
        assert_eq!(names(a.logout().unwrap()), "cab"); // nic nie znika z listy
        assert_eq!(a.remove("offline:b").await.unwrap()["remembered"]["name"], "a"); // poprzednio używane
        std::fs::remove_dir_all(d).unwrap();
    }
}
