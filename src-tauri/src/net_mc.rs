//! Status serwera: Server List Ping (jak lista serwerów w grze) i Query (pełna lista graczy, UDP).
use crate::util::*;
use serde_json::{json, Value};
use std::time::{Duration, Instant};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpStream, UdpSocket};
use tokio::time::timeout;

fn varint(mut n: u32) -> Vec<u8> {
    let mut out = vec![];
    loop {
        let b = (n & 0x7f) as u8;
        n >>= 7;
        if n == 0 {
            out.push(b);
            return out;
        }
        out.push(b | 0x80);
    }
}
fn packet(body: &[u8]) -> Vec<u8> {
    let mut p = varint(body.len() as u32);
    p.extend_from_slice(body);
    p
}
async fn read_varint(s: &mut (impl AsyncReadExt + Unpin)) -> Res<usize> {
    let mut v = 0u32;
    for i in 0..5 {
        let b = s.read_u8().await.map_err(es)?;
        v |= u32::from(b & 0x7f) << (7 * i);
        if b & 0x80 == 0 {
            return Ok(v as usize);
        }
    }
    Err("Zbyt długi VarInt".into())
}
/// Zwykły tekst z opisu serwera (komponent czatu lub napis), bez kodów §.
fn plain(c: &Value) -> String {
    let raw = match c {
        Value::String(s) => s.clone(),
        Value::Object(_) => {
            let t = if truthy(&c["text"]) { text(&c["text"]) } else { text(&c["translate"]) };
            t + &arr(&c["extra"]).iter().map(plain).collect::<String>()
        }
        _ => String::new(),
    };
    crate::re!("§.").replace_all(&raw, "").into_owned()
}

async fn status(host: &str, port: u16) -> Res<Value> {
    let s = TcpStream::connect((host, port)).await
        .map_err(|e| if e.kind() == std::io::ErrorKind::ConnectionRefused { "Serwer nie odpowiada".into() } else { e.to_string() })?;
    let mut s = tokio::io::BufStream::new(s);
    // handshake: protokół 767 (1.21.1), adres, port, następny stan = 1 (status)
    let mut hs = vec![0u8];
    hs.extend(varint(767));
    hs.extend(varint(host.len() as u32));
    hs.extend_from_slice(host.as_bytes());
    hs.extend_from_slice(&port.to_be_bytes());
    hs.push(1);
    s.write_all(&packet(&hs)).await.map_err(es)?;
    s.write_all(&packet(&[0])).await.map_err(es)?;
    s.flush().await.map_err(es)?;
    let started = Instant::now();
    let bad = |e: String| format!("Niepoprawna odpowiedź serwera: {e}");
    read_varint(&mut s).await.map_err(bad)?;
    let latency = started.elapsed().as_millis() as u64;
    read_varint(&mut s).await.map_err(bad)?;
    let n = read_varint(&mut s).await.map_err(bad)?;
    if n > 4 * 1024 * 1024 {
        return Err(bad("za długa".into()));
    }
    let mut buf = vec![0; n];
    s.read_exact(&mut buf).await.map_err(|e| bad(es(e)))?;
    let j: Value = serde_json::from_slice(&buf).map_err(|e| bad(es(e)))?;
    let p = &j["players"];
    let names: Vec<&str> = arr(&p["sample"]).iter().filter_map(|x| x["name"].as_str()).filter(|n| !n.is_empty() && !n.starts_with('§')).collect();
    Ok(json!({
        "online": true, "latency": latency, "version": text(&j["version"]["name"]), "motd": plain(&j["description"]).trim(),
        "players": { "online": jnum(num_or(&p["online"], 0.0)), "max": jnum(num_or(&p["max"], 0.0)), "names": names },
    }))
}
/// Nigdy nie zwraca błędu – najwyżej { online: false, error }.
pub async fn ping(host: &str, port: u16) -> Value {
    match timeout(Duration::from_secs(5), status(host, port)).await {
        Ok(Ok(v)) => v,
        Ok(Err(e)) => json!({ "online": false, "error": e }),
        Err(_) => json!({ "online": false, "error": "Przekroczono czas oczekiwania" }),
    }
}

async fn exchange(s: &UdpSocket, msg: &[u8], kind: u8) -> Res<Vec<u8>> {
    s.send(msg).await.map_err(es)?;
    let mut buf = vec![0; 65536];
    let n = timeout(Duration::from_millis(1500), s.recv(&mut buf)).await.map_err(|_| "Query nie odpowiada")?.map_err(es)?;
    buf.truncate(n);
    if buf.first() != Some(&kind) || n < 5 {
        return Err("Zła odpowiedź Query".into());
    }
    Ok(buf)
}
fn cstr(b: &mut &[u8]) -> String {
    let n = b.iter().position(|x| *x == 0).unwrap_or(b.len());
    let s = String::from_utf8_lossy(&b[..n]).into_owned();
    *b = &b[(n + 1).min(b.len())..];
    s
}
/// Pełna lista graczy. Działa tylko, gdy serwer ma enable-query=true.
pub async fn query(host: &str, port: u16) -> Res<Value> {
    let s = UdpSocket::bind("0.0.0.0:0").await.map_err(es)?;
    let addr = tokio::net::lookup_host((host, port)).await.map_err(es)?.find(|a| a.is_ipv4()).ok_or("brak adresu IPv4")?;
    s.connect(addr).await.map_err(es)?;
    let sid = ((now_ms() as u32) & 0x0f0f_0f0f).to_be_bytes();
    let hs = exchange(&s, &[&[0xfe, 0xfd, 9], sid.as_slice()].concat(), 9).await?;
    let token: i32 = cstr(&mut &hs[5..]).trim().parse().map_err(es)?;
    let r = exchange(&s, &[&[0xfe, 0xfd, 0], sid.as_slice(), &token.to_be_bytes(), &[0; 4]].concat(), 0).await?;
    parse_query(&r)
}
fn parse_query(r: &[u8]) -> Res<Value> {
    let mut b = r.get(16..).ok_or("Zła odpowiedź Query")?; // typ + sesja + "splitnum\0\x80\0"
    let mut kv = Obj::new();
    loop {
        let k = cstr(&mut b);
        if k.is_empty() {
            break;
        }
        kv.insert(k, json!(cstr(&mut b)));
    }
    b = b.get(10..).unwrap_or(&[]); // "\x01player_\0\0"
    let mut names = vec![];
    while !b.is_empty() {
        let n = cstr(&mut b);
        if n.is_empty() {
            break;
        }
        names.push(n);
    }
    let n = |k: &str| num_or(kv.get(k).unwrap_or(&Value::Null), 0.0);
    Ok(json!({ "online": jnum(if n("numplayers") > 0.0 { n("numplayers") } else { names.len() as f64 }), "max": jnum(n("maxplayers")), "names": names }))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[tokio::test]
    async fn ping_lokalnego_serwera() {
        let l = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = l.local_addr().unwrap().port();
        tokio::spawn(async move {
            let (mut c, _) = l.accept().await.unwrap();
            let mut b = [0; 256];
            let _ = c.read(&mut b).await.unwrap();
            let j = r#"{"version":{"name":"1.21.1"},"players":{"online":2,"max":20,"sample":[{"name":"Ala"},{"name":"§aReklama"}]},"description":{"text":"","extra":[{"text":"§6Me"},"lina"]}}"#;
            let mut body = vec![0u8];
            body.extend(varint(j.len() as u32));
            body.extend_from_slice(j.as_bytes());
            let p = packet(&body);
            c.write_all(&p[..7]).await.unwrap(); // odpowiedź w kawałkach
            tokio::time::sleep(Duration::from_millis(20)).await;
            c.write_all(&p[7..]).await.unwrap();
        });
        let r = ping("127.0.0.1", port).await;
        assert_eq!((&r["motd"], &r["players"]["names"], &r["players"]["max"]), (&json!("Melina"), &json!(["Ala"]), &json!(20)));
        assert_eq!(ping("127.0.0.1", 1).await["online"], false);
    }
    #[test]
    fn odpowiedz_query() {
        let mut r = vec![0u8, 1, 2, 3, 4];
        r.extend_from_slice(b"splitnum\0\x80\0numplayers\x002\0maxplayers\x0050\0\0\x01player_\0\0Ala\0Ola\0\0");
        assert_eq!(parse_query(&r).unwrap(), json!({ "online": 2, "max": 50, "names": ["Ala", "Ola"] }));
        assert!(parse_query(&[0, 1]).is_err());
    }
}
