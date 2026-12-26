//! Pobieranie plików: do pliku .part, z sumą kontrolną liczoną w trakcie i trzema próbami.
use crate::ctx::*;
use crate::util::*;
use futures_util::{stream, StreamExt, TryStreamExt};
use sha1::Digest;
use std::path::{Path, PathBuf};
use std::time::Duration;
use tokio::io::AsyncWriteExt;

pub type OnBytes<'a> = &'a (dyn Fn(u64, u64) + Send + Sync);

async fn once(ui: &Ui, url: &str, dest: &Path, sha1: Option<&str>, on: OnBytes<'_>) -> Res<()> {
    let r = http().get(url).send().await.map_err(net)?;
    if !r.status().is_success() {
        return Err(format!("HTTP {} przy pobieraniu {url}", r.status().as_u16()));
    }
    let total = r.content_length().unwrap_or(0);
    let mut tmp = dest.as_os_str().to_owned();
    tmp.push(".part");
    let tmp = PathBuf::from(tmp);
    let res = async {
        let mut f = tokio::io::BufWriter::with_capacity(256 * 1024, tokio::fs::File::create(&tmp).await.map_err(es)?);
        let mut h = sha1::Sha1::new();
        let mut done = 0u64;
        let mut s = r.bytes_stream();
        while let Some(c) = s.next().await {
            ui.check_cancel()?;
            let c = c.map_err(net)?;
            h.update(&c);
            f.write_all(&c).await.map_err(es)?;
            done += c.len() as u64;
            on(done, total);
        }
        f.flush().await.map_err(es)?;
        drop(f);
        if total > 0 && done != total {
            return Err(format!("Niepełny plik {} ({done}/{total} B)", file_name(dest)));
        }
        if let Some(want) = sha1 {
            let got = hex(&h.finalize());
            if !got.eq_ignore_ascii_case(want) {
                return Err(format!("Zły hash pliku {} (oczekiwano {want}, jest {got})", file_name(dest)));
            }
        }
        tokio::fs::rename(&tmp, dest).await.map_err(es)
    }
    .await;
    if res.is_err() {
        let _ = tokio::fs::remove_file(&tmp).await;
    }
    res
}

/// Pobiera plik do `dest` (3 próby), opcjonalnie sprawdzając SHA-1.
pub async fn download(ui: &Ui, url: &str, dest: &Path, sha1: Option<&str>, on: OnBytes<'_>) -> Res<()> {
    if let Some(d) = dest.parent() {
        tokio::fs::create_dir_all(d).await.map_err(es)?;
    }
    let mut last = String::new();
    for attempt in 1..=3u64 {
        ui.check_cancel()?;
        match once(ui, url, dest, sha1, on).await {
            Ok(()) => return Ok(()),
            Err(e) if e == CANCELLED => return Err(e),
            Err(e) => last = e,
        }
        if attempt < 3 {
            tokio::time::sleep(Duration::from_millis(1500 * attempt)).await;
        }
    }
    Err(last)
}

pub struct Item {
    pub url: String,
    pub dest: PathBuf,
    pub sha1: Option<String>,
}

/// Wiele plików naraz; `on(gotowe, wszystkie, ukończony)` po każdym pliku.
pub async fn download_all(ui: &Ui, items: Vec<Item>, parallel: usize, on: impl Fn(usize, usize, &Item) + Sync) -> Res<()> {
    let total = items.len();
    let done = std::sync::atomic::AtomicUsize::new(0);
    let (done, on) = (&done, &on);
    stream::iter(items.into_iter().map(Ok::<_, String>))
        .try_for_each_concurrent(parallel, |i| async move {
            download(ui, &i.url, &i.dest, i.sha1.as_deref(), &|_, _| {}).await?;
            on(done.fetch_add(1, std::sync::atomic::Ordering::SeqCst) + 1, total, &i);
            Ok(())
        })
        .await
}

/// Zwraca te pliki, których brakuje albo mają złą sumę (sprawdzane równolegle na wszystkich rdzeniach).
pub async fn missing(items: Vec<Item>) -> Res<Vec<Item>> {
    blocking(move || {
        let threads = std::thread::available_parallelism().map(|n| n.get()).unwrap_or(4).min(8);
        let next = std::sync::atomic::AtomicUsize::new(0);
        let bad: Vec<usize> = std::thread::scope(|s| {
            let hs: Vec<_> = (0..threads).map(|_| s.spawn(|| {
                let mut out = vec![];
                loop {
                    let i = next.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
                    let Some(it) = items.get(i) else { return out };
                    let ok = match &it.sha1 {
                        Some(h) => sha1_file(&it.dest).is_ok_and(|x| x.eq_ignore_ascii_case(h)),
                        None => it.dest.exists(),
                    };
                    if !ok {
                        out.push(i);
                    }
                }
            })).collect();
            hs.into_iter().flat_map(|h| h.join().unwrap_or_default()).collect()
        });
        let bad: std::collections::HashSet<usize> = bad.into_iter().collect();
        items.into_iter().enumerate().filter(|(i, _)| bad.contains(i)).map(|(_, x)| x).collect()
    })
    .await
}
