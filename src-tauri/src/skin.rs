//! Skin i peleryna. Premium: oficjalne API Minecrafta. Non-premium: MineSkin + komenda SkinRestorera do schowka.
use crate::ctx::*;
use crate::re;
use crate::util::*;
use reqwest::multipart::{Form, Part};
use serde_json::{json, Value};

const API: &str = "https://api.minecraftservices.com/minecraft/profile";
/// Mojang odrzucił token (tylko wtedy ma sens zalogowanie się od nowa).
pub const EXPIRED: &str = "Sesja wygasła – usuń konto i dodaj je ponownie.";
/// Limit zapytań Mojang (HTTP 429): konto jest w porządku, trzeba tylko odczekać. Rozpoznaje go też renderer.js.
pub const TOO_MANY: &str = "Za dużo zmian naraz – odczekaj chwilę i spróbuj ponownie.";

/// Sprawdza, czy plik to PNG 64×64 lub 64×32.
pub fn validate(b: &[u8]) -> Res<(u32, u32)> {
    if b.len() < 24 || !b.starts_with(b"\x89PNG\r\n\x1a\n") {
        return Err("To nie jest plik PNG.".into());
    }
    if b.len() > 1024 * 1024 {
        return Err("Plik jest za duży (maks. 1 MB).".into());
    }
    let n = |i: usize| u32::from_be_bytes(b[i..i + 4].try_into().unwrap());
    let (w, h) = (n(16), n(20));
    if w != 64 || (h != 64 && h != 32) {
        return Err(format!("Skin musi mieć 64×64 albo 64×32 piksele (ten ma {w}×{h})."));
    }
    Ok((w, h))
}

async fn send(rq: reqwest::RequestBuilder, token: &str, what: &str) -> Res<reqwest::Response> {
    let r = rq.bearer_auth(token).send().await.map_err(|e| format!("{what}: {}", net(e)))?;
    if r.status().is_success() {
        return Ok(r);
    }
    let code = r.status().as_u16();
    let j: Value = r.json().await.unwrap_or(Value::Null);
    Err(match code {
        401 => EXPIRED.into(),
        429 => TOO_MANY.into(),
        404 => "To konto nie ma Minecrafta (brak profilu).".into(),
        _ => {
            let m = ["errorMessage", "error", "developerMessage"].iter().find_map(|k| j[k].as_str().filter(|s| !s.is_empty()));
            format!("{what}: HTTP {code}{}", m.map(|m| format!(" – {m}")).unwrap_or_default())
        }
    })
}
fn https(v: &Value) -> String {
    let u = text(v);
    u.strip_prefix("http:").map(|r| format!("https:{r}")).unwrap_or(u)
}
pub fn variant(v: &str) -> &'static str {
    if v.eq_ignore_ascii_case("slim") { "slim" } else { "classic" }
}

/// { name, skin: {url, variant}|null, capes: [{id, name, url, active}] }
pub async fn profile(token: &str) -> Res<Value> {
    let p: Value = send(http().get(API), token, "Nie udało się pobrać profilu").await?.json().await.map_err(net)?;
    let skins = arr(&p["skins"]);
    let s = skins.iter().find(|x| x["state"] == "ACTIVE").or(skins.first());
    let capes: Vec<Value> = arr(&p["capes"]).iter().map(|c| json!({
        "id": c["id"], "name": c["alias"].as_str().unwrap_or("Peleryna"), "url": https(&c["url"]), "active": c["state"] == "ACTIVE",
    })).collect();
    Ok(json!({ "name": p["name"], "skin": s.map(|s| json!({ "url": https(&s["url"]), "variant": variant(&text(&s["variant"])) })), "capes": capes }))
}
pub async fn texture(url: &str) -> Res<Vec<u8>> {
    get_bytes(url, 1024 * 1024, "za duży plik").await.map_err(|e| format!("Nie udało się pobrać skina ({e})"))
}

/// Stan dla okna skina: skin i wszystkie peleryny pobierane naraz.
pub async fn full_state(token: &str) -> Res<Value> {
    let p = profile(token).await?;
    let capes = arr(&p["capes"]);
    let get = |u: String| async move { if u.is_empty() { None } else { texture(&u).await.ok().map(|b| data_url("image/png", &b)) } };
    let (skin, urls) = tokio::join!(get(text(&p["skin"]["url"])), futures_util::future::join_all(capes.iter().map(|c| get(text(&c["url"])))));
    let capes: Vec<Value> = capes.iter().zip(urls).filter_map(|(c, u)| Some(json!({ "id": c["id"], "name": c["name"], "active": c["active"], "dataUrl": u? }))).collect();
    Ok(json!({ "name": p["name"], "offline": false, "variant": p["skin"]["variant"].as_str().unwrap_or("classic"), "dataUrl": skin, "capes": capes, "command": null }))
}

/// Znany stan po udanej zmianie peleryny – bez kolejnego pytania Mojang (limit zapytań).
pub fn with_cape(mut st: Value, id: Option<&str>) -> Value {
    if let Some(capes) = st["capes"].as_array_mut() {
        for c in capes {
            c["active"] = json!(id.is_some() && c["id"].as_str() == id);
        }
    }
    st
}

fn png_part(b: Vec<u8>) -> Res<Part> {
    Part::bytes(b).file_name("skin.png").mime_str("image/png").map_err(es)
}
pub async fn upload(token: &str, b: Vec<u8>, v: &str) -> Res<()> {
    validate(&b)?;
    let form = Form::new().text("variant", variant(v)).part("file", png_part(b)?);
    send(http().post(format!("{API}/skins")).multipart(form), token, "Nie udało się ustawić skina").await.map(drop)
}
pub async fn reset(token: &str) -> Res<()> {
    send(http().delete(format!("{API}/skins/active")), token, "Nie udało się przywrócić domyślnego skina").await.map(drop)
}
pub async fn set_cape(token: &str, id: Option<&str>) -> Res<()> {
    let u = format!("{API}/capes/active");
    match id {
        Some(id) => send(http().put(u).json(&json!({ "capeId": id })), token, "Nie udało się założyć peleryny").await,
        None => send(http().delete(u), token, "Nie udało się schować peleryny").await,
    }.map(drop)
}

/// Wysyła skina do MineSkin, zwraca https://textures.minecraft.net/texture/<hash>.
pub async fn mineskin(b: Vec<u8>, v: &str, label: &str) -> Res<String> {
    let key = option_env!("MINESKIN_KEY").filter(|k| !k.is_empty()).ok_or("Brak klucza MineSkin w tej wersji launchera.")?;
    let form = Form::new().part("file", png_part(b)?).text("variant", variant(v)).text("visibility", "unlisted").text("name", take(label, 20));
    let r = http().post("https://api.mineskin.org/v2/generate").bearer_auth(key).header("User-Agent", "MelinaSMP-Launcher").multipart(form).send().await
        .map_err(|e| format!("Brak połączenia z MineSkin ({}).", net(e)))?;
    let code = r.status().as_u16();
    let t = r.text().await.map_err(net)?;
    let j: Value = serde_json::from_str(&t).unwrap_or(Value::Null);
    match code {
        429 => return Err("MineSkin: za dużo skinów naraz – spróbuj za minutę.".into()),
        401 | 403 => return Err("MineSkin odrzucił klucz API – trzeba go zaktualizować w launcherze.".into()),
        _ => {}
    }
    if code >= 300 || j["success"] == false {
        let e = &j["errors"][0];
        let m = [&e["message"], &e["code"], &j["error"], &j["message"]].into_iter().find_map(|x| x.as_str().filter(|s| !s.is_empty()));
        return Err(format!("MineSkin: {}", m.map(Into::into).unwrap_or(format!("HTTP {code}"))));
    }
    let u = j["skin"]["texture"]["url"]["skin"].as_str()
        .or_else(|| re!(r"(?i)https?://textures\.minecraft\.net/texture/[0-9a-f]+").find(&t).map(|m| m.as_str()))
        .ok_or("MineSkin nie zwrócił adresu skina.")?;
    Ok(https(&json!(u)))
}
/// Komenda SkinRestorera (cudzysłów wymagany przy adresach).
pub fn command(v: &str, url: &str) -> String {
    format!("/skin set web {} \"{url}\"", variant(v))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn stan_po_zmianie_peleryny() {
        let st = json!({ "name": "A", "capes": [{ "id": "a", "active": true }, { "id": "b", "active": false }] });
        let b = with_cape(st, Some("b"));
        assert_eq!(b["capes"], json!([{ "id": "a", "active": false }, { "id": "b", "active": true }]));
        assert_eq!(with_cape(b, None)["capes"], json!([{ "id": "a", "active": false }, { "id": "b", "active": false }]));
    }
}
