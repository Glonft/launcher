//! Ustawienia gracza (settings.json w folderze danych launchera) – ten sam format co w wersji Electron.
use crate::ctx::*;
use crate::re;
use crate::util::*;
use serde_json::{json, Value};
use std::path::{Path, PathBuf};

pub struct Settings {
    file: PathBuf,
    defaults: Obj,
}

pub fn system_info() -> (f64, f64) {
    static TOTAL: std::sync::OnceLock<f64> = std::sync::OnceLock::new();
    let total = *TOTAL.get_or_init(|| {
        let mut s = sysinfo::System::new();
        s.refresh_memory();
        (s.total_memory() as f64 / 1024f64.powi(3) * 2.0).floor() / 2.0 // w krokach 0,5 GB
    });
    (total, (total - 1.5).max(2.0))
}

/// Język systemu: polski albo (dla każdego innego) angielski.
fn system_lang() -> &'static str {
    #[cfg(windows)]
    let pl = unsafe { windows_sys::Win32::Globalization::GetUserDefaultUILanguage() } & 0x3ff == 0x15; // LANG_POLISH
    #[cfg(not(windows))]
    let pl = locale_pl(["LC_ALL", "LC_MESSAGES", "LANG"].map(|k| std::env::var(k).unwrap_or_default()));
    if pl { "pl" } else { "en" }
}
/// Zmienne językowe Linuksa w kolejności ważności: liczy się pierwsza niepusta.
#[cfg(not(windows))]
fn locale_pl(vars: [String; 3]) -> bool {
    vars.iter().find(|v| !v.is_empty()).is_some_and(|v| v == "pl" || v.starts_with("pl_"))
}

fn gb(v: &Value) -> f64 {
    text(v).trim_end_matches(|c: char| !c.is_ascii_digit()).parse().unwrap_or(0.0)
}
fn int(v: &Value, lo: f64, hi: f64, def: f64) -> Value {
    // brak wartości → domyślna; null liczy się w JS jako 0
    let n = if v.is_null() { f64::NAN } else { num(v).round() };
    jnum(if n.is_finite() { n.clamp(lo, hi) } else { def })
}
fn clean(s: &str) -> String {
    s.chars().filter(|c| !(*c < ' ' || *c == '<' || *c == '>')).collect()
}
fn color(v: &Value) -> Option<String> {
    v.as_str().filter(|s| re!(r"^#[0-9a-fA-F]{6}$").is_match(s)).map(str::to_lowercase)
}

fn custom_theme(t: &Value) -> Option<Value> {
    let id = t["id"].as_str().filter(|s| re!(r"^c[0-9a-z]{4,20}$").is_match(s))?;
    let c = &t["colors"];
    let (bg, card, accent, second) = (color(&c["bg"])?, color(&c["card"])?, color(&c["accent"])?, color(&c["second"])?);
    let image = t["image"].as_str().filter(|s| re!(r"^(preset:[a-z0-9_-]{1,30}|img-[0-9a-f]{40}\.(png|jpg|webp))$").is_match(s));
    let name = take(clean(&text(&t["name"])).trim(), 40);
    let fx = &t["fx"];
    let em = &fx["emoji"];
    let emo = |v: &Value| take(&clean(&text(v)), 2);
    let anim = fx["anim"].as_str().filter(|a| ["none", "flow", "pulse", "drift"].contains(a)).unwrap_or("none");
    Some(json!({
        "id": id, "name": if name.is_empty() { "Własny motyw" } else { &name },
        "colors": { "bg": bg, "card": card, "accent": accent, "second": second },
        "image": image, "dim": int(&t["dim"], 0.0, 80.0, 0.0), "blur": int(&t["blur"], 0.0, 20.0, 0.0),
        "cardAlpha": int(&t["cardAlpha"], 0.0, 90.0, 0.0), "vignette": int(&t["vignette"], 0.0, 100.0, 0.0),
        "fx": {
            "gradient": truthy(&fx["gradient"]), "angle": int(&fx["angle"], 0.0, 360.0, 135.0),
            "glow": int(&fx["glow"], 0.0, 100.0, 0.0), "glowColor": color(&fx["glowColor"]),
            "shadow": int(&fx["shadow"], 0.0, 100.0, 40.0), "anim": anim,
            "emoji": { "a": emo(&em["a"]), "b": emo(&em["b"]), "count": int(&em["count"], 0.0, 40.0, 0.0), "speed": int(&em["speed"], 1.0, 10.0, 4.0) },
        },
    }))
}

impl Settings {
    pub fn new(file: PathBuf) -> Self {
        let mem = &config()["memory"];
        let max = Some(gb(&mem["max"])).filter(|x| *x > 0.0).unwrap_or(6.0).min(system_info().1);
        let min = Some(gb(&mem["min"])).filter(|x| *x > 0.0).unwrap_or(2.0);
        let d = json!({
            "gameDir": default_game_dir().to_string_lossy(),
            "maxRamGB": jnum(max), "minRamGB": jnum(min),
            "width": 1280, "height": 720, "fullscreen": false,
            "afterLaunch": "minimize", "jvmArgs": "", "addons": {},
            "discordRpc": true,        // status na Discordzie – domyślnie włączony
            "discordRpcButton": false, // przycisk z zaproszeniem pod statusem
            // pierwszy start = język systemu; kto ma już zapisane ustawienia, zostaje przy swoim (dotąd domyślnie polski)
            "uiAnim": true, "lang": if file.exists() { "pl" } else { system_lang() },
            "theme": "server",         // 'server' = wygląd z panelu
            "customThemes": [],
        });
        let Value::Object(defaults) = d else { unreachable!() };
        Settings { file, defaults }
    }

    pub fn get(&self) -> Value {
        let mut s = self.defaults.clone();
        if let Some(Value::Object(saved)) = read_json(&self.file) {
            s.extend(saved);
        }
        let mut s = Value::Object(s);
        if !matches!(s["afterLaunch"].as_str(), Some("minimize" | "keep")) {
            s["afterLaunch"] = json!("minimize");
        }
        s["minRamGB"] = jnum(num_or(&s["maxRamGB"], 2.0).min(2.0)); // jeden suwak RAM
        s
    }

    pub fn game_dir(&self) -> PathBuf {
        match self.get()["gameDir"].as_str() {
            Some(d) if !d.is_empty() => PathBuf::from(d),
            _ => default_game_dir(),
        }
    }

    /// Waliduje i zapisuje; zwraca zapisane ustawienia albo błąd z opisem.
    pub fn set(&self, input: &Value) -> Res<Value> {
        let mut s = self.get();
        if let Value::Object(i) = input {
            s.as_object_mut().unwrap().extend(i.clone());
        }
        let max_allowed = system_info().1;
        let max = num(&s["maxRamGB"]);
        if max.is_nan() || max < 2.0 {
            return Err("Maksymalny RAM musi wynosić co najmniej 2 GB.".into());
        }
        if max > max_allowed {
            return Err(format!("Maksymalny RAM może wynosić najwyżej {max_allowed} GB (zostaw trochę dla systemu)."));
        }
        s["maxRamGB"] = jnum(max);
        s["minRamGB"] = jnum(max.min(2.0));

        let (w, h) = (num_or(&s["width"], 1280.0).round(), num_or(&s["height"], 720.0).round());
        if w < 640.0 || h < 480.0 {
            return Err("Minimalna rozdzielczość okna to 640×480.".into());
        }
        s["width"] = jnum(w);
        s["height"] = jnum(h);
        s["fullscreen"] = json!(truthy(&s["fullscreen"]));
        if !matches!(s["afterLaunch"].as_str(), Some("minimize" | "keep")) {
            s["afterLaunch"] = json!("minimize");
        }
        // rozmiar interfejsu: 'auto' albo liczba 0.8–2
        if s["uiScale"] != "auto" {
            let z = num(&s["uiScale"]);
            s["uiScale"] = if (0.8..=2.0).contains(&z) { jnum((z * 100.0).round() / 100.0) } else { json!("auto") };
        }
        s["jvmArgs"] = json!(text(&s["jvmArgs"]).trim());
        s["discordRpc"] = json!(s["discordRpc"] != false);
        s["discordRpcButton"] = json!(truthy(&s["discordRpcButton"]));
        s["uiAnim"] = json!(s["uiAnim"] != false);
        s["lang"] = json!(if s["lang"] == "en" { "en" } else { "pl" });

        s["customThemes"] = arr(&s["customThemes"]).iter().take(10).filter_map(custom_theme).collect();
        let th = s["theme"].as_str().unwrap_or("server").to_owned();
        let ok = re!(r"^([a-z0-9_-]{1,30}|srv:[a-z0-9-]{1,24})$").is_match(&th)
            || th.strip_prefix("custom:").is_some_and(|id| arr(&s["customThemes"]).iter().any(|t| t["id"] == id));
        s["theme"] = json!(if ok { &th } else { "server" });

        let addons: Obj = s["addons"].as_object().into_iter().flatten()
            .filter(|(k, _)| re!(r"^[A-Za-z0-9_-]{1,40}$").is_match(k))
            .map(|(k, v)| (k.clone(), json!(truthy(v)))).collect();
        s["addons"] = Value::Object(addons);
        s["skippedUpdate"] = s["skippedUpdate"].as_str().filter(|v| re!(r"^\d+\.\d+\.\d+$").is_match(v)).map(Value::from).unwrap_or(Value::Null);

        let dir = s["gameDir"].as_str().filter(|d| !d.is_empty()).map(PathBuf::from).unwrap_or_else(default_game_dir);
        s["gameDir"] = json!(resolve(&dir).to_string_lossy());

        write_atomic(&self.file, serde_json::to_string_pretty(&s).map_err(es)?.as_bytes())?;
        Ok(s)
    }
}

pub fn addon_choices(s: &Value) -> Obj {
    s["addons"].as_object().cloned().unwrap_or_default()
}

pub fn dir_of(p: &Path) -> &Path {
    p.parent().unwrap_or(p)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn zapis_i_naprawa_wartosci() {
        let d = tempdir();
        let f = d.join("settings.json");
        std::fs::write(&f, r##"{"maxRamGB":"2","afterLaunch":"close","lastSeenVersion":"0.12.3","customThemes":[
          {"id":"cabc12","name":"<b>Mój","colors":{"bg":"#AABBCC","card":"#000000","accent":"#111111","second":"#222222"},"dim":"99","fx":{"emoji":{"a":"🎄x!"}}},
          {"id":"zły","colors":{}}],"theme":"custom:cabc12","addons":{"dh":1,"zł y":true}}"##).unwrap();
        let s = Settings::new(f);
        let o = s.set(&json!({ "lang": "en" })).unwrap();
        assert_eq!(o["afterLaunch"], "minimize");
        assert_eq!(o["maxRamGB"], 2);
        assert_eq!(o["lastSeenVersion"], "0.12.3"); // nieznane pola zostają
        assert_eq!(o["theme"], "custom:cabc12");
        assert_eq!(o["uiScale"], "auto");
        let t = &o["customThemes"][0];
        assert_eq!(o["customThemes"].as_array().unwrap().len(), 1);
        assert_eq!((&t["name"], &t["dim"], &t["colors"]["bg"]), (&json!("bMój"), &json!(80), &json!("#aabbcc")));
        assert_eq!(t["fx"]["emoji"]["a"], "🎄x");
        assert_eq!(t["fx"]["emoji"]["speed"], 4);
        assert_eq!(o["addons"], json!({ "dh": true }));
        assert_eq!(s.set(&json!({ "afterLaunch": "tray" })).unwrap()["afterLaunch"], "minimize"); // zasobnik był tylko w 0.14.4–0.14.5
        assert!(s.set(&json!({ "maxRamGB": 1 })).is_err());
        assert!(s.set(&json!({ "maxRamGB": 9999 })).is_err());
        assert_eq!(s.get(), o);
        std::fs::remove_dir_all(d).unwrap();
    }
    #[test]
    fn jezyk_na_start() {
        let d = tempdir();
        let f = d.join("settings.json");
        assert_eq!(Settings::new(f.clone()).get()["lang"], system_lang()); // pierwszy start
        std::fs::write(&f, "{}").unwrap();
        assert_eq!(Settings::new(f.clone()).get()["lang"], "pl"); // dotychczasowy gracz
        std::fs::write(&f, r#"{"lang":"en"}"#).unwrap();
        assert_eq!(Settings::new(f).get()["lang"], "en");
        std::fs::remove_dir_all(d).unwrap();
        #[cfg(not(windows))]
        for (vars, pl) in [(["", "", "pl_PL.UTF-8"], true), (["", "", "en_US.UTF-8"], false), (["de_DE", "", "pl_PL"], false), (["", "pl_PL", "en_US"], true), (["", "", ""], false)] {
            assert_eq!(locale_pl(vars.map(String::from)), pl, "{vars:?}");
        }
    }
    fn tempdir() -> PathBuf {
        let d = std::env::temp_dir().join(format!("melina-set-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&d).unwrap();
        d
    }
}
