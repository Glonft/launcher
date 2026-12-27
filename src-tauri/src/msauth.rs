//! Logowanie Microsoft → Xbox Live → XSTS → Minecraft (dawniej biblioteka msmc).
use crate::ctx::*;
use crate::util::*;
use serde_json::{json, Value};

#[derive(Clone)]
pub struct MsApp {
    pub client_id: String,
    pub redirect: String,
}
impl MsApp {
    pub fn from_config() -> Self {
        match config()["microsoftClientId"].as_str().filter(|s| !s.is_empty()) {
            Some(id) => MsApp { client_id: id.into(), redirect: "https://login.microsoftonline.com/common/oauth2/nativeclient".into() },
            None => MsApp { client_id: "00000000402b5328".into(), redirect: "https://login.live.com/oauth20_desktop.srf".into() },
        }
    }
    pub fn login_url(&self) -> String {
        reqwest::Url::parse_with_params(
            "https://login.live.com/oauth20_authorize.srf",
            &[("client_id", self.client_id.as_str()), ("response_type", "code"), ("redirect_uri", &self.redirect),
              ("scope", "XboxLive.signin offline_access"), ("prompt", "select_account"), ("mkt", "pl-PL")],
        ).expect("adres logowania").into()
    }
    /// Kod z adresu powrotnego: None – to jeszcze nie ten adres, Some(Err) – logowanie odrzucone.
    pub fn code_from(&self, url: &str) -> Option<Res<String>> {
        if !url.starts_with(&self.redirect) {
            return None;
        }
        let u = reqwest::Url::parse(url).ok()?;
        let q = |k: &str| u.query_pairs().find(|(n, _)| n == k).map(|(_, v)| v.into_owned());
        Some(q("code").ok_or_else(|| match q("error").as_deref() {
            Some("access_denied") | None => "anulowano logowanie.".into(),
            Some(e) => q("error_description").unwrap_or_else(|| e.into()),
        }))
    }
}

/// Gotowa sesja Minecrafta.
#[derive(Clone)]
pub struct McSession {
    pub refresh: String,
    pub token: String,
    pub name: String,
    pub uuid: String,
    pub xuid: String,
}

async fn post(url: &str, body: Value, what: &str) -> Res<Value> {
    let r = http().post(url).header("Accept", "application/json").json(&body).send().await.map_err(|e| format!("{what}: {}", net(e)))?;
    let (ok, code) = (r.status().is_success(), r.status().as_u16());
    let j: Value = r.json().await.unwrap_or(Value::Null);
    if let Some(x) = j["XErr"].as_u64() {
        return Err(match x {
            2148916233 => "to konto Microsoft nie ma profilu Xbox – załóż go na xbox.com.".into(),
            2148916235 => "Xbox Live nie działa w kraju tego konta.".into(),
            2148916236 | 2148916237 => "konto wymaga potwierdzenia wieku na stronie Xbox.".into(),
            2148916238 => "konto dziecka musi zostać dodane do rodziny Microsoft przez dorosłego.".into(),
            _ => format!("{what}: kod Xbox {x}"),
        });
    }
    if ok { Ok(j) } else { Err(format!("{what}: HTTP {code}")) }
}

async fn exchange(app: &MsApp, extra: &[(&str, &str)]) -> Res<McSession> {
    let mut form = vec![("client_id", app.client_id.as_str())];
    form.extend_from_slice(extra);
    let r = http().post("https://login.live.com/oauth20_token.srf").form(&form).send().await.map_err(net)?;
    let code = r.status().as_u16();
    let ms: Value = r.json().await.unwrap_or(Value::Null);
    let (Some(access), Some(refresh)) = (ms["access_token"].as_str(), ms["refresh_token"].as_str()) else {
        return Err(format!("Microsoft: {}", ms["error"].as_str().map(str::to_owned).unwrap_or(format!("HTTP {code}"))));
    };

    let xbl = post("https://user.auth.xboxlive.com/user/authenticate", json!({
        "Properties": { "AuthMethod": "RPS", "SiteName": "user.auth.xboxlive.com", "RpsTicket": format!("d={access}") },
        "RelyingParty": "http://auth.xboxlive.com", "TokenType": "JWT",
    }), "Xbox Live").await?;
    let xsts = post("https://xsts.auth.xboxlive.com/xsts/authorize", json!({
        "Properties": { "SandboxId": "RETAIL", "UserTokens": [xbl["Token"]] },
        "RelyingParty": "rp://api.minecraftservices.com/", "TokenType": "JWT",
    }), "Xbox Live (XSTS)").await?;
    let identity = format!("XBL3.0 x={};{}", text(&xsts["DisplayClaims"]["xui"][0]["uhs"]), text(&xsts["Token"]));
    let mc = post("https://api.minecraftservices.com/authentication/login_with_xbox", json!({ "identityToken": identity }), "Logowanie do Minecrafta").await?;
    let token = mc["access_token"].as_str().ok_or("Logowanie do Minecrafta: pusta odpowiedź")?.to_owned();

    let r = http().get("https://api.minecraftservices.com/minecraft/profile").bearer_auth(&token).send().await.map_err(net)?;
    if r.status().as_u16() == 404 {
        return Err("to konto nie ma Minecrafta (brak profilu).".into());
    }
    if !r.status().is_success() {
        return Err(format!("Profil Minecrafta: HTTP {}", r.status().as_u16()));
    }
    let p: Value = r.json().await.map_err(net)?;
    let (Some(id), Some(name)) = (p["id"].as_str(), p["name"].as_str()) else { return Err("to konto nie ma Minecrafta (brak profilu).".into()) };
    Ok(McSession { refresh: refresh.into(), xuid: xuid(&token).unwrap_or_default(), token, name: name.into(), uuid: id.into() })
}

/// Pole „xuid” ze środka tokenu (JWT).
fn xuid(token: &str) -> Option<String> {
    use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
    let mid = token.split('.').nth(1)?.trim_end_matches('=');
    let j: Value = serde_json::from_slice(&URL_SAFE_NO_PAD.decode(mid).ok()?).ok()?;
    Some(text(&j["xuid"])).filter(|s| !s.is_empty())
}

/// Czy Microsoft odrzucił zapisany token (trzeba dodać konto od nowa)? Limit zapytań, brak sieci czy awaria to nie to.
pub fn rejected(e: &str) -> bool {
    e.starts_with("Microsoft: invalid_") || e.starts_with("Microsoft: interaction_required") || e.starts_with("Microsoft: consent_required")
}

pub async fn login(app: &MsApp, code: &str) -> Res<McSession> {
    exchange(app, &[("code", code), ("grant_type", "authorization_code"), ("redirect_uri", &app.redirect)]).await
}
pub async fn refresh(app: &MsApp, token: &str) -> Res<McSession> {
    exchange(app, &[("refresh_token", token), ("grant_type", "refresh_token")]).await
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn adres_powrotny() {
        let a = MsApp { client_id: "x".into(), redirect: "https://login.live.com/oauth20_desktop.srf".into() };
        assert!(a.login_url().contains("scope=XboxLive.signin+offline_access"));
        assert!(a.code_from("https://login.live.com/oauth20_authorize.srf?client_id=x").is_none());
        assert_eq!(a.code_from("https://login.live.com/oauth20_desktop.srf?code=M.C5%2Fa&lc=1045"), Some(Ok("M.C5/a".into())));
        assert!(a.code_from("https://login.live.com/oauth20_desktop.srf?error=access_denied").unwrap().is_err());
    }
    #[test]
    fn odrzucony_token() {
        assert!(rejected("Microsoft: invalid_grant"));
        assert!(!rejected("Microsoft: HTTP 429") && !rejected("Profil Minecrafta: HTTP 429") && !rejected("Xbox Live: HTTP 503"));
    }
    #[test]
    fn xuid_z_jwt() {
        assert_eq!(xuid(&format!("a.{}.b", b64(br#"{"xuid":"2535"}"#).trim_end_matches('='))).as_deref(), Some("2535"));
        assert_eq!(xuid("zepsuty"), None);
    }
}
