//! Manifest paczki (z panelu) i to, co z niego pokazuje okno. Wszystko sprawdzone, nic „na słowo”.
use crate::ctx::*;
use crate::re;
use crate::util::*;
use serde_json::{json, Value};
use std::path::Path;

const COLORS: [&str; 4] = ["bg", "card", "accent", "second"];
const RAIL_TOP: [&str; 5] = ["players", "news", "addons", "changelog", "mymods"];

pub fn cached(dir: &Path) -> Value {
    read_json(&dir.join("manifest.json")).unwrap_or(Value::Null)
}
pub async fn fetch(dir: &Path, ui: &Ui, quiet: bool) -> Res<Value> {
    let cache = dir.join("manifest.json");
    match get_json(&format!("{}?t={}", cfg_str("manifestUrl"), now_ms())).await {
        Ok(m) if m.is_object() => {
            write_atomic(&cache, m.to_string().as_bytes())?;
            Ok(m)
        }
        r => {
            let e = r.err().unwrap_or_else(|| "niepoprawna odpowiedź".into());
            let m = cached(dir);
            if m.is_null() {
                return Err(format!("Nie można pobrać listy modów: {e}"));
            }
            if !quiet {
                ui.log(format!("Nie udało się pobrać manifestu ({e}) – używam zapisanej wersji."));
            }
            Ok(m)
        }
    }
}

#[derive(Clone)]
pub struct Server {
    pub name: String,
    pub host: String,
    pub port: u16,
}
impl Server {
    pub fn json(&self) -> Value {
        json!({ "name": self.name, "host": self.host, "port": self.port })
    }
}
/// Adres serwera z manifestu, awaryjnie z config.json.
pub fn server(m: &Value) -> Server {
    let pick = |s: &Value| {
        let host = s["host"].as_str().filter(|h| !h.is_empty())?;
        let port = num(&s["port"]);
        (port > 0.0 && port < 65536.0).then(|| Server {
            name: s["name"].as_str().filter(|n| !n.is_empty()).unwrap_or(cfg_str("appName")).into(),
            host: host.into(),
            port: port as u16,
        })
    };
    pick(&m["server"]).or_else(|| pick(&config()["server"])).expect("server w config.json")
}

/// Wymagana nowsza wersja launchera (z manifestu) albo None.
pub fn required_launcher(m: &Value) -> Option<&str> {
    m["minLauncher"].as_str().filter(|v| !v.is_empty() && cmp_version(VERSION, v).is_lt())
}

/// Zaproszenie na Discord z panelu (tylko linki discord.gg / discord.com).
pub fn discord_link(m: &Value) -> Option<&str> {
    m["links"]["discord"].as_str().map(str::trim)
        .filter(|u| re!(r"(?i)^https://(www\.)?(discord\.gg|discord\.com/invite)/[A-Za-z0-9_-]+/?$").is_match(u))
}
pub fn discord_app_id(m: &Value) -> Option<String> {
    Some(text(&m["links"]["discordAppId"])).filter(|s| re!(r"^\d{15,22}$").is_match(s))
}

pub fn enabled_addons<'a>(m: &'a Value, choices: &Obj) -> Vec<&'a Value> {
    arr(&m["optional"]).iter().filter(|g| truthy(choices.get(&text(&g["id"])).unwrap_or(&g["default"]))).collect()
}

/// Obrazek z panelu: { url https, sha1 } albo null.
pub fn image_ref(x: &Value) -> Option<(String, String)> {
    let (u, s) = (x["url"].as_str()?, x["sha1"].as_str()?);
    (u.starts_with("https://") && is_sha1(s)).then(|| (u.into(), s.to_lowercase()))
}
fn image_json(x: &Value) -> Value {
    image_ref(x).map(|(u, s)| json!({ "url": u, "sha1": s })).unwrap_or(Value::Null)
}
fn colors(c: &Value) -> Option<Value> {
    let ok = COLORS.iter().all(|k| c[k].as_str().is_some_and(|s| re!(r"(?i)^#[0-9a-f]{6}$").is_match(s)));
    ok.then(|| COLORS.iter().map(|k| (k.to_string(), c[k].clone())).collect::<Obj>().into())
}
fn clamp(v: &Value, hi: f64) -> Value {
    jnum(num_or(v, 0.0).clamp(0.0, hi))
}
pub fn app_name(m: &Value) -> Option<String> {
    let n = re!(r"[^\p{L}\p{N} ._'!-]").replace_all(m["appearance"]["appName"].as_str()?, "").trim().to_owned();
    Some(take(&n, 40)).filter(|n| !n.is_empty())
}

fn rail(l: &Value) -> (Vec<&'static str>, Vec<&'static str>, &'static str) {
    let known = |v: &Value| {
        let mut out: Vec<&'static str> = vec![];
        for k in arr(v) {
            if let Some(r) = RAIL_TOP.iter().find(|r| k == **r) {
                if !out.contains(r) {
                    out.push(r);
                }
            }
        }
        out
    };
    let mut order = known(&l["railOrder"]);
    for k in RAIL_TOP {
        if !order.contains(&k) {
            order.push(k);
        }
    }
    // Discord: kafelek na Start, ikona na pasku albo oba (dawniej: ukryta ikona / wyłączony kafelek)
    let discord = match l["discord"].as_str() {
        Some("rail" | "top") => "top",
        Some("card") => "card",
        Some("both") => "both",
        _ if arr(&l["railHidden"]).iter().any(|k| k == "discord") => "card",
        _ if l["discordCard"] == false => "top",
        _ => "card",
    };
    (order, known(&l["railHidden"]), discord)
}

pub fn appearance(m: &Value) -> Value {
    let a = &m["appearance"];
    if !a.is_object() {
        return Value::Null;
    }
    let mut background = image_json(&a["background"]);
    if !background.is_null() {
        background["dim"] = clamp(&a["background"]["dim"], 90.0);
        background["blur"] = clamp(&a["background"]["blur"], 20.0);
    }
    let l = &a["layout"];
    let news = ["right", "left", "below", "hidden"].into_iter().find(|n| l["news"] == *n).unwrap_or("right");
    let (order, hidden, discord) = rail(l);
    let tiles = if a["tiles"].is_object() {
        json!({ "opacity": jnum(num_or(&a["tiles"]["opacity"], 0.0).round().clamp(0.0, 90.0)), "blur": truthy(&a["tiles"]["blur"]) })
    } else {
        Value::Null
    };
    let id_ok = |s: &str| re!(r"^[a-z0-9-]{1,24}$").is_match(s);
    let themes: Vec<Value> = arr(&a["themes"]).iter().take(20).filter_map(|t| {
        let id = t["id"].as_str().filter(|s| id_ok(s))?;
        let name = Some(text(&t["name"])).filter(|n| !n.is_empty()).unwrap_or("Motyw".into());
        Some(json!({ "id": id, "name": take(&name, 30), "colors": colors(&t["colors"])?, "image": image_json(&t["image"]),
            "dim": clamp(&t["dim"], 80.0), "blur": clamp(&t["blur"], 20.0) }))
    }).collect();
    let hidden_themes: Vec<&Value> = arr(&a["hiddenThemes"]).iter().filter(|k| k.as_str().is_some_and(id_ok)).collect();
    json!({
        "colors": colors(&a["colors"]), "background": background,
        "layout": {
            "style": if l["style"] == "scene" { "scene" } else { "tiles" }, "discordCard": l["discordCard"] != false, "news": news,
            "modsFirst": truthy(&l["modsFirst"]), "modsHidden": truthy(&l["modsHidden"]),
            "railOrder": order, "railHidden": hidden, "discord": discord,
        },
        "icon": image_json(&a["icon"]), "appName": app_name(m), "tiles": tiles, "themes": themes, "hiddenThemes": hidden_themes,
    })
}

/// Zmiany na serwerze (z panelu) – tylko tekst, od najnowszych.
fn server_changelog(m: &Value) -> Vec<Value> {
    let s = |v: &Value, n| take(&text(v), n);
    arr(&m["changelog"]).iter().take(200).filter(|e| e.is_object()).map(|e| json!({
        "title": s(&e["title"], 120), "date": s(&e["date"], 40),
        "items": arr(&e["items"]).iter().take(60).map(|x| s(x, 400)).filter(|x| !x.is_empty()).collect::<Vec<_>>(),
        "text": s(&e["text"], 4000),
    })).collect()
}

/// Informacje dla okna: serwer, newsy, dodatki, ogłoszenie, wygląd.
pub fn public_info(m: &Value) -> Value {
    let or = |v: &Value, d: Value| if truthy(v) { v.clone() } else { d };
    let optional: Vec<Value> = arr(&m["optional"]).iter().map(|g| json!({
        "id": g["id"], "name": g["name"], "description": or(&g["description"], json!("")), "default": truthy(&g["default"]),
        "size": jnum(arr(&g["files"]).iter().map(|f| num_or(&f["size"], 0.0)).sum()),
        "replacesData": arr(&g["files"]).iter().any(|f| truthy(&f["seed"])),
    })).collect();
    json!({
        "announcement": or(&m["announcement"], Value::Null),
        "requiredLauncher": required_launcher(m),
        "server": server(m).json(),
        "news": or(&m["news"], json!([])),
        "optional": optional,
        "packVersion": m["version"],
        "discord": discord_link(m),
        "appearance": appearance(m),
        "serverChangelog": server_changelog(m),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn brak_manifestu() {
        let i = public_info(&Value::Null);
        assert_eq!(i["server"], json!({ "name": cfg_str("appName"), "host": config()["server"]["host"], "port": config()["server"]["port"] }));
        assert_eq!((&i["news"], &i["optional"], &i["appearance"]), (&json!([]), &json!([]), &Value::Null));
    }
}
