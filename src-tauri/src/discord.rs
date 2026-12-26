//! Discord Rich Presence: rozmowa z aplikacją Discord przez lokalny kanał IPC.
//! Ramka: [opcode u32 LE][długość u32 LE][JSON]. Opkody: 0 handshake, 1 ramka, 2 zamknięcie, 3 ping, 4 pong.
use crate::ctx::Ui;
use serde_json::{json, Value};
use std::time::Duration;
use tokio::io::{AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt};
use tokio::sync::watch;

/// (Application ID, aktywność); None = status wyłączony.
type Want = Option<(String, Value)>;

pub struct Presence {
    tx: watch::Sender<Want>,
}
impl Presence {
    /// Sam się łączy, a gdy Discord jest wyłączony – po cichu próbuje co 30 s. Wymaga działającego Tokio.
    pub fn start(ui: Ui) -> Self {
        let (tx, rx) = watch::channel(None);
        tokio::spawn(run(rx, ui));
        Presence { tx }
    }
    pub fn set(&self, w: Want) {
        self.tx.send_if_modified(|cur| {
            let ch = *cur != w;
            *cur = w;
            ch
        });
    }
}

trait Pipe: AsyncRead + AsyncWrite + Unpin + Send {}
impl<T: AsyncRead + AsyncWrite + Unpin + Send> Pipe for T {}

#[cfg(windows)]
async fn connect() -> Option<Box<dyn Pipe>> {
    use tokio::net::windows::named_pipe::ClientOptions;
    (0..10).find_map(|i| ClientOptions::new().open(format!(r"\\?\pipe\discord-ipc-{i}")).ok()).map(|p| Box::new(p) as Box<dyn Pipe>)
}
#[cfg(unix)]
async fn connect() -> Option<Box<dyn Pipe>> {
    let base = ["XDG_RUNTIME_DIR", "TMPDIR", "TMP", "TEMP"].iter().find_map(|k| std::env::var(k).ok().filter(|s| !s.is_empty())).unwrap_or("/tmp".into());
    // zwykły Discord, Flatpak i Snap
    for d in [base.clone(), format!("{base}/app/com.discordapp.Discord"), format!("{base}/snap.discord"), "/tmp".into()] {
        for i in 0..10 {
            if let Ok(s) = tokio::net::UnixStream::connect(format!("{d}/discord-ipc-{i}")).await {
                return Some(Box::new(s));
            }
        }
    }
    None
}

async fn send(w: &mut (impl AsyncWrite + Unpin), op: u32, v: &Value) -> std::io::Result<()> {
    let j = v.to_string();
    let mut b = [op.to_le_bytes(), (j.len() as u32).to_le_bytes()].concat();
    b.extend_from_slice(j.as_bytes());
    w.write_all(&b).await?;
    w.flush().await
}
async fn recv(r: &mut (impl AsyncRead + Unpin)) -> std::io::Result<(u32, Value)> {
    let op = r.read_u32_le().await?;
    let n = r.read_u32_le().await?;
    if n > 1 << 20 {
        return Err(std::io::ErrorKind::InvalidData.into());
    }
    let mut b = vec![0; n as usize];
    r.read_exact(&mut b).await?;
    Ok((op, serde_json::from_slice(&b).unwrap_or(Value::Null)))
}

async fn run(mut rx: watch::Receiver<Want>, ui: Ui) {
    loop {
        let Ok(id) = rx.wait_for(Option::is_some).await.map(|w| w.as_ref().unwrap().0.clone()) else { return };
        if let Some(p) = connect().await {
            let _ = session(p, &id, &mut rx, &ui).await;
        }
        // zmiana aplikacji albo wyłączenie statusu przerywa czekanie
        let _ = tokio::time::timeout(Duration::from_secs(30), async {
            loop {
                if rx.changed().await.is_err() || rx.borrow().as_ref().is_none_or(|w| w.0 != id) {
                    return;
                }
            }
        }).await;
        if rx.has_changed().is_err() {
            return;
        }
    }
}

async fn session(p: Box<dyn Pipe>, id: &str, rx: &mut watch::Receiver<Want>, ui: &Ui) -> std::io::Result<()> {
    let (mut r, mut w) = tokio::io::split(p);
    send(&mut w, 0, &json!({ "v": 1, "client_id": id })).await?;
    // czytanie w osobnym zadaniu, bo przerwane w połowie ramki zgubiłoby bajty
    let (tx, mut inbox) = tokio::sync::mpsc::channel(8);
    let reader = tokio::spawn(async move {
        while let Ok(m) = recv(&mut r).await {
            if tx.send(m).await.is_err() {
                return;
            }
        }
    });
    let mut ready = false;
    let res = async {
        loop {
            let update = tokio::select! {
                m = inbox.recv() => match m {
                    None => return Ok(()),
                    Some((3, v)) => { send(&mut w, 4, &v).await?; false }
                    Some((2, v)) => {
                        ui.log(format!("Discord zamknął połączenie statusu ({}).", v["message"].as_str().unwrap_or("bez powodu")));
                        return Ok(());
                    }
                    Some((_, v)) if v["evt"] == "READY" => { ready = true; true }
                    Some((_, v)) => {
                        if v["evt"] == "ERROR" {
                            ui.log(format!("Discord odrzucił status: {}", v["data"]["message"].as_str().unwrap_or("nieznany błąd")));
                        }
                        false
                    }
                },
                c = rx.changed() => { if c.is_err() { return Ok(()); } true }
            };
            if !update {
                continue;
            }
            let want = rx.borrow_and_update().clone();
            match want {
                Some((i, a)) if i == id => {
                    if ready {
                        send(&mut w, 1, &json!({ "cmd": "SET_ACTIVITY", "args": { "pid": std::process::id(), "activity": a }, "nonce": uuid::Uuid::new_v4().to_string() })).await?;
                    }
                }
                _ => return send(&mut w, 2, &json!({})).await,
            }
        }
    }
    .await;
    reader.abort();
    res
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    #[tokio::test]
    async fn handshake_i_status() {
        let (a, mut b) = tokio::io::duplex(4096);
        let (tx, mut rx) = watch::channel(Some(("123".to_string(), json!({ "state": "x" }))));
        let t = tokio::spawn(async move { session(Box::new(a), "123", &mut rx, &Ui::new(|_, _| {})).await });
        assert_eq!(recv(&mut b).await.unwrap(), (0, json!({ "v": 1, "client_id": "123" })));
        send(&mut b, 1, &json!({ "evt": "READY" })).await.unwrap();
        assert_eq!(recv(&mut b).await.unwrap().1["args"]["activity"]["state"], "x");
        send(&mut b, 3, &json!({ "a": 1 })).await.unwrap();
        assert_eq!(recv(&mut b).await.unwrap(), (4, json!({ "a": 1 })));
        tx.send(None).unwrap();
        assert_eq!(recv(&mut b).await.unwrap().0, 2);
        t.await.unwrap().unwrap();
    }
}
