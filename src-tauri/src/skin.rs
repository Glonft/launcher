//! Skin i peleryna. Premium: oficjalne API Minecrafta. Konto serwera: skin trafia do panelu, a w grze pokazuje go
//! łatka z folderu agent/.
//! Konto bez hasła (albo starszy panel): MineSkin + komenda SkinRestorera do schowka.
use crate::ctx::*;
use crate::re;
use crate::util::*;
use reqwest::multipart::{Form, Part};
use serde_json::{json, Value};
use std::path::{Path, PathBuf};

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
    Ok(parse_profile(&send(http().get(API), token, "Nie udało się pobrać profilu").await?.json().await.map_err(net)?))
}
fn parse_profile(p: &Value) -> Value {
    let skins = arr(&p["skins"]);
    let s = skins.iter().find(|x| x["state"] == "ACTIVE").or(skins.first());
    let capes: Vec<Value> = arr(&p["capes"]).iter().map(|c| json!({
        "id": c["id"], "name": c["alias"].as_str().unwrap_or("Peleryna"), "url": https(&c["url"]), "active": c["state"] == "ACTIVE",
    })).collect();
    json!({ "name": p["name"], "skin": s.map(|s| json!({ "url": https(&s["url"]), "variant": variant(&text(&s["variant"])) })), "capes": capes })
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
    Ok(json!({ "name": p["name"], "offline": false, "variant": p["skin"]["variant"].as_str().unwrap_or("classic"), "dataUrl": skin, "texture": p["skin"]["url"], "capes": capes, "command": null }))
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
/// Ustawia skina i zwraca adres jego tekstury u Mojang (null, gdy odpowiedź go nie podaje).
pub async fn upload(token: &str, b: Vec<u8>, v: &str) -> Res<Value> {
    validate(&b)?;
    let form = Form::new().text("variant", variant(v)).part("file", png_part(b)?);
    let r = send(http().post(format!("{API}/skins")).multipart(form), token, "Nie udało się ustawić skina").await?;
    Ok(r.json::<Value>().await.map(|p| parse_profile(&p)["skin"]["url"].take()).unwrap_or(Value::Null))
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
/// Skiny z niektórych programów mają setki KB zbędnych danych – panel przyjmuje do 100 KB.
pub fn compact(b: Vec<u8>) -> Res<Vec<u8>> {
    if b.len() <= 64 * 1024 {
        return Ok(b);
    }
    let img = image::load_from_memory_with_format(&b, image::ImageFormat::Png).map_err(|_| "Nie udało się odczytać pliku PNG.")?.to_rgba8();
    let mut out = std::io::Cursor::new(Vec::new());
    img.write_to(&mut out, image::ImageFormat::Png).map_err(es)?;
    Ok(out.into_inner())
}
/// Komenda SkinRestorera (cudzysłów wymagany przy adresach).
pub fn command(v: &str, url: &str) -> String {
    format!("/skin set web {} \"{url}\"", variant(v))
}

// ---------- zapisane skiny (wspólne dla wszystkich kont na tym komputerze) ----------
// Jeden plik na skina: { id, variant, cape, dataUrl, texture, at }.
// cape: id peleryny, "" = bez peleryny, null = jeszcze nie ustawiono (zakłada się bez peleryny).

fn saved_dir() -> PathBuf {
    user_data().join("skins").join("saved")
}
fn saved_file(dir: &Path, id: &str) -> Res<PathBuf> {
    if is_sha1(id) { Ok(dir.join(format!("{id}.json"))) } else { Err("Nie ma takiego skina.".into()) }
}
/// Identyfikator z samych pikseli (ten sam obrazek zapisany innym programem to nadal ten sam skin)
/// i model rozpoznany po pustym pasku obok wąskich rąk.
fn inspect(b: &[u8]) -> Res<(String, &'static str)> {
    let (w, h) = validate(b)?;
    let mut img = image::load_from_memory_with_format(b, image::ImageFormat::Png).map_err(|_| "Nie udało się odczytać pliku PNG.")?.to_rgba8();
    let slim = h == 64 && img.get_pixel(54, 20)[3] == 0;
    for p in img.pixels_mut().filter(|p| p[3] == 0) {
        p.0 = [0; 4];
    }
    let mut raw = format!("{w}x{h}").into_bytes();
    raw.extend_from_slice(img.as_raw());
    Ok((sha1_hex(&raw), if slim { "slim" } else { "classic" }))
}
fn list_in(dir: &Path) -> Vec<Value> {
    let mut v: Vec<Value> = std::fs::read_dir(dir).into_iter().flatten().flatten()
        .filter_map(|f| read_json(&f.path())).filter(|s| s["id"].is_string() && s["dataUrl"].is_string()).collect();
    // najpierw skiny dodane po ostatnim przeciąganiu (od najnowszego), potem kolejność ustawiona przez gracza
    let order = order_in(dir);
    v.sort_by_key(|s| (order.iter().position(|id| s["id"] == **id).map_or(0, |i| i + 1), std::cmp::Reverse(s["at"].as_u64())));
    v
}
fn order_in(dir: &Path) -> Vec<String> {
    read_json(&dir.join("order.json")).map(|o| arr(&o).iter().map(text).collect()).unwrap_or_default()
}
fn set_order_in(dir: &Path, ids: &[String]) -> Res<()> {
    write_atomic(&dir.join("order.json"), json!(ids).to_string().as_bytes())
}
/// Kolejność ustawiona przeciąganiem.
pub fn set_order(ids: &Value) -> Res<()> {
    let ids: Vec<String> = arr(ids).iter().map(text).filter(|id| is_sha1(id)).collect();
    set_order_in(&saved_dir(), &ids)
}
fn add_in(dir: &Path, b: &[u8]) -> Res<Value> {
    let (id, variant) = inspect(b)?;
    let f = saved_file(dir, &id)?;
    if let Some(s) = read_json(&f) {
        return Ok(s);
    }
    let s = json!({ "id": id, "variant": variant, "cape": null, "dataUrl": data_url("image/png", b), "texture": null, "at": now_ms() });
    write_atomic(&f, s.to_string().as_bytes())?;
    Ok(s)
}
/// Dopisuje do stanu konta zapisane skiny (`saved`) i który z nich jest założony (`savedId`).
/// Założony skin, którego jeszcze nie ma na liście, jest do niej dodawany.
fn with_saved_in(dir: &Path, mut st: Value) -> Value {
    if st.is_null() {
        return st;
    }
    let mut worn = None;
    if let Some(buf) = st["dataUrl"].as_str().and_then(|u| u.split_once(',')).and_then(|(_, b)| unb64(b).ok()) {
        // Mojang może zapisać obrazek trochę inaczej niż plik gracza, więc najpierw szukamy po adresie tekstury
        let known = list_in(dir).into_iter().find(|s| s["texture"].is_string() && s["texture"] == st["texture"]);
        if let Some(mut s) = known.or_else(|| add_in(dir, &buf).ok()) {
            let old = s.clone();
            s["variant"] = st["variant"].clone();
            if st["texture"].is_string() {
                s["texture"] = st["texture"].clone();
            }
            if s != old {
                if let Ok(f) = saved_file(dir, &text(&s["id"])) {
                    let _ = write_atomic(&f, s.to_string().as_bytes());
                }
            }
            worn = Some(s["id"].clone());
        }
    }
    st["savedId"] = json!(worn);
    st["saved"] = list_in(dir).iter().map(public).collect();
    st
}
/// Tylko to, czego potrzebuje okno.
fn public(s: &Value) -> Value {
    json!({ "id": s["id"], "variant": s["variant"], "cape": s["cape"], "dataUrl": s["dataUrl"] })
}
/// Zmiany z okienka edycji: { variant, cape, dataUrl? }. Nowa tekstura zastępuje starą w tym samym miejscu listy.
fn edit_in(dir: &Path, id: &str, change: &Value) -> Res<Value> {
    let file = saved_file(dir, id)?;
    let mut s = read_json(&file).ok_or("Nie ma takiego skina.")?;
    s["variant"] = json!(variant(&text(&change["variant"])));
    s["cape"] = change["cape"].clone();
    if let Some((_, b)) = change["dataUrl"].as_str().and_then(|u| u.split_once(',')) {
        let b = unb64(b)?;
        let new = inspect(&b)?.0;
        if new != id {
            s["id"] = json!(new);
            s["dataUrl"] = json!(data_url("image/png", &b));
            s["texture"] = Value::Null;
        }
    }
    let target = saved_file(dir, &text(&s["id"]))?;
    write_atomic(&target, s.to_string().as_bytes())?;
    if target != file {
        std::fs::remove_file(&file).map_err(es)?;
        // skin z nową teksturą zostaje na miejscu starego
        let mut order = order_in(dir);
        let new = text(&s["id"]);
        order.retain(|x| *x != new);
        if let Some(old) = order.iter_mut().find(|x| *x == id) {
            *old = new;
            set_order_in(dir, &order)?;
        }
    }
    Ok(s)
}
pub fn edit_saved(id: &str, change: &Value) -> Res<Value> {
    edit_in(&saved_dir(), id, change).map(|s| public(&s))
}
/// Zapisuje przy założonym skinie jego pelerynę. `changed` = właśnie zmieniona; bez tego uzupełniamy tylko skina,
/// który nie ma jeszcze swojej – inaczej po powrocie do niego nie byłoby wiadomo, z jaką był noszony.
fn with_saved_cape_in(dir: &Path, st: Value, changed: bool) -> Value {
    let st = with_saved_in(dir, st);
    if st["offline"] == true {
        return st; // konto non-premium nie ma peleryn
    }
    let capes = arr(&st["capes"]);
    let now = capes.iter().find(|c| c["active"] == true).map(|c| text(&c["id"])).unwrap_or_default();
    let Some(f) = st["savedId"].as_str().and_then(|id| saved_file(dir, id).ok()) else { return st };
    let Some(mut s) = read_json(&f) else { return st };
    let write = match s["cape"].as_str() {
        None => true,
        // peleryna z innego konta na tym komputerze zostaje zapamiętana
        Some(old) => changed && old != now && (old.is_empty() || capes.iter().any(|c| c["id"] == old)),
    };
    if !write {
        return st;
    }
    s["cape"] = json!(now);
    let _ = write_atomic(&f, s.to_string().as_bytes());
    with_saved_in(dir, st)
}
pub fn with_saved_cape(st: Value, changed: bool) -> Value {
    with_saved_cape_in(&saved_dir(), st, changed)
}
/// Plik wybrany w okienku edycji – trafi do zapisanych dopiero po „Zapisz skina”.
pub fn read_texture(b: &[u8]) -> Res<Value> {
    let (id, variant) = inspect(b)?;
    Ok(json!({ "id": id, "variant": variant, "dataUrl": data_url("image/png", b) }))
}
pub fn with_saved(st: Value) -> Value {
    with_saved_in(&saved_dir(), st)
}
pub fn save(b: &[u8]) -> Res<Value> {
    add_in(&saved_dir(), b).map(|s| public(&s))
}
pub fn saved_png(id: &str) -> Res<Vec<u8>> {
    let s = read_json(&saved_file(&saved_dir(), id)?).ok_or("Nie ma takiego skina.")?;
    unb64(s["dataUrl"].as_str().and_then(|u| u.split_once(',')).ok_or("Nie ma takiego skina.")?.1)
}
pub fn remove_saved(id: &str) -> Res<()> {
    match std::fs::remove_file(saved_file(&saved_dir(), id)?) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(es(e)),
        _ => Ok(()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn png(arm: [u8; 4], empty: [u8; 4]) -> Vec<u8> {
        let mut img = image::RgbaImage::from_pixel(64, 64, image::Rgba([9, 9, 9, 255]));
        img.put_pixel(54, 20, image::Rgba(arm));
        img.put_pixel(0, 0, image::Rgba(empty));
        let mut out = std::io::Cursor::new(Vec::new());
        img.write_to(&mut out, image::ImageFormat::Png).unwrap();
        out.into_inner()
    }
    #[test]
    fn zapisane_skiny() {
        let dir = std::env::temp_dir().join(format!("skiny-{}", uuid::Uuid::new_v4()));
        let a = add_in(&dir, &png([0; 4], [0; 4])).unwrap();
        assert_eq!(a["variant"], "slim");
        // kolor całkiem przezroczystych pikseli nie robi nowego skina
        assert_eq!(add_in(&dir, &png([0; 4], [5, 5, 5, 0])).unwrap()["id"], a["id"]);
        assert_eq!(list_in(&dir).len(), 1);

        // założony skin sam trafia na listę, a potem jest rozpoznawany po adresie, choć piksele są inne
        let state = |b: &[u8], tex: &str| json!({ "variant": "classic", "dataUrl": data_url("image/png", b), "texture": tex });
        let s = with_saved_in(&dir, state(&png([1, 1, 1, 255], [0; 4]), "https://t/1"));
        assert_eq!(arr(&s["saved"]).len(), 2);
        assert_ne!(s["savedId"], a["id"]);
        let again = with_saved_in(&dir, state(&png([2, 2, 2, 255], [0; 4]), "https://t/1"));
        assert_eq!((&again["savedId"], arr(&again["saved"]).len()), (&s["savedId"], 2));

        // edycja: peleryna i model, a potem nowa tekstura w tym samym miejscu listy
        let worn = text(&s["savedId"]);
        let e = edit_in(&dir, &worn, &json!({ "variant": "slim", "cape": "c1" })).unwrap();
        assert_eq!((&e["id"], &e["variant"], &e["cape"]), (&s["savedId"], &json!("slim"), &json!("c1")));
        let with_cape = |active: &str, changed| {
            let mut st = state(&png([1, 1, 1, 255], [0; 4]), "https://t/1");
            st["capes"] = json!([{ "id": "c1", "active": active == "c1" }, { "id": "c2", "active": active == "c2" }]);
            let st = with_saved_cape_in(&dir, st, changed);
            let cape = |id: &str| arr(&st["saved"]).iter().find(|x| x["id"] == id).unwrap()["cape"].clone();
            (cape(&worn), cape(&text(&a["id"])))
        };
        // zmiana peleryny dotyczy tylko założonego skina, a samo sprawdzanie stanu jej nie nadpisuje
        assert_eq!(with_cape("c2", false), (json!("c1"), Value::Null));
        assert_eq!(with_cape("c2", true), (json!("c2"), Value::Null));
        assert_eq!(with_cape("", true), (json!(""), Value::Null));
        // skin bez swojej peleryny dostaje tę, z którą jest noszony; peleryna z innego konta zostaje
        edit_in(&dir, &worn, &json!({ "variant": "slim", "cape": null })).unwrap();
        assert_eq!(with_cape("c1", false), (json!("c1"), Value::Null));
        edit_in(&dir, &worn, &json!({ "variant": "slim", "cape": "obca" })).unwrap();
        assert_eq!(with_cape("", true), (json!("obca"), Value::Null));
        let new = data_url("image/png", &png([7, 7, 7, 255], [0; 4]));
        let e = edit_in(&dir, &worn, &json!({ "variant": "classic", "cape": null, "dataUrl": new })).unwrap();
        assert!(e["id"] != *worn && e["texture"].is_null() && e["at"] == list_in(&dir).iter().find(|x| x["id"] == e["id"]).unwrap()["at"]);
        assert_eq!(list_in(&dir).len(), 2);
        assert!(edit_in(&dir, &worn, &json!({})).is_err());

        // kolejność z przeciągania zostaje, także po zmianie tekstury; nowy skin trafia na początek
        let ids = || list_in(&dir).iter().map(|s| text(&s["id"])).collect::<Vec<_>>();
        let swapped: Vec<String> = ids().into_iter().rev().collect();
        set_order_in(&dir, &swapped).unwrap();
        assert_eq!(ids(), swapped);
        let e = edit_in(&dir, &swapped[0], &json!({ "variant": "slim", "cape": "", "dataUrl": data_url("image/png", &png([8, 8, 8, 255], [0; 4])) })).unwrap();
        assert_eq!(ids(), [text(&e["id"]), swapped[1].clone()]);
        let new = add_in(&dir, &png([3, 3, 3, 255], [0; 4])).unwrap();
        assert_eq!(ids()[0], text(&new["id"]));
        std::fs::remove_file(saved_file(&dir, &text(&new["id"])).unwrap()).unwrap();

        // konto bez skina
        let none = with_saved_in(&dir, json!({ "variant": "classic", "dataUrl": null }));
        assert!(none["savedId"].is_null() && arr(&none["saved"]).len() == 2);
        assert!(with_saved_in(&dir, Value::Null).is_null());
        assert!(saved_file(&dir, "../x").is_err());
        let _ = std::fs::remove_dir_all(dir);
    }
    #[test]
    fn stan_po_zmianie_peleryny() {
        let st = json!({ "name": "A", "capes": [{ "id": "a", "active": true }, { "id": "b", "active": false }] });
        let b = with_cape(st, Some("b"));
        assert_eq!(b["capes"], json!([{ "id": "a", "active": false }, { "id": "b", "active": true }]));
        assert_eq!(with_cape(b, None)["capes"], json!([{ "id": "a", "active": false }, { "id": "b", "active": false }]));
    }
}
