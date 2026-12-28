//! Pełny test: prawdziwa paczka z panelu, Java, silnik i start gry aż do menu głównego.
//! Uruchamiany w CI: `cargo test --release --test gra -- --ignored --nocapture`. Folder gry: MELINA_E2E_DIR.
use launcher_core::accounts::offline_auth;
use launcher_core::ctx::Ui;
use launcher_core::game::{prepare, spawn, Launch};
use launcher_core::{java, loaders, manifest, sync, util::*};
use serde_json::json;
use std::path::PathBuf;
use std::time::{Duration, Instant};

#[tokio::test(flavor = "multi_thread")]
#[ignore = "pobiera około 1 GB i uruchamia Minecrafta"]
async fn od_zera_do_menu() {
    let dir = PathBuf::from(std::env::var_os("MELINA_E2E_DIR").expect("MELINA_E2E_DIR"));
    std::fs::create_dir_all(&dir).unwrap();
    let (tx, mut rx) = tokio::sync::mpsc::unbounded_channel::<String>();
    let ui = Ui::new(move |ch, v| {
        if ch == "log" {
            drop(tx.send(text(&v)));
        }
    });
    let settings = json!({ "maxRamGB": 5, "minRamGB": 2, "width": 1024, "height": 640, "jvmArgs": "" });
    let auth = offline_auth("CiTest");

    let mut last = None;
    for round in ["pierwszy start", "drugi start (wszystko na dysku)"] {
        let t = Instant::now();
        let m = manifest::fetch(&dir, &ui, false).await.unwrap();
        let j = java::ensure(&dir, &ui, num_or(&m["java"], 21.0) as u32).await.unwrap();
        sync::sync_modpack(&m, &dir, &ui, &Obj::new()).await.unwrap();
        let l = loaders::ensure(&dir, &m, &j.java, &ui).await.unwrap();
        let mc = text(&m["minecraft"]);
        // adresy donikąd: test nie wchodzi na prawdziwy serwer, ale gra startuje z łatką skinów
        let args = prepare(&Launch { dir: &dir, mc: &mc, loader: &l, auth: &auth, settings: &settings, server: "127.0.0.1:1".into(), skins: "http://127.0.0.1:1/".into() }, &ui).await.unwrap();
        println!("CZAS {round}: {:.1} s", t.elapsed().as_secs_f32());
        last = Some((j, args));
    }
    while rx.try_recv().is_ok() {}
    // Windows w CI nie ma karty graficznej: programowy OpenGL (Mesa) obok javaw.exe
    if let Some(mesa) = std::env::var_os("MELINA_MESA") {
        let bin = last.as_ref().unwrap().0.javaw.parent().unwrap().to_path_buf();
        for f in std::fs::read_dir(mesa).unwrap().flatten() {
            std::fs::copy(f.path(), bin.join(f.file_name())).unwrap();
        }
    }
    let (j, args) = last.unwrap();
    let mut game = spawn(&j.javaw, &args, &dir, &ui).unwrap();
    let mut seen = String::new();
    let ok = tokio::time::timeout(Duration::from_secs(600), async {
        loop {
            tokio::select! {
                l = rx.recv() => {
                    let l = l.unwrap();
                    seen.push_str(&l);
                    seen.push('\n');
                    // dźwięk startuje po wczytaniu wszystkich zasobów; próba połączenia oznacza, że menu już działa
                    if ["Sound engine started", "Connecting to 127.0.0.1", "Error starting SoundSystem"].iter().any(|x| l.contains(x)) {
                        return true;
                    }
                }
                s = game.wait() => { println!("gra zakończyła się: {s:?}"); return false; }
            }
        }
    }).await.unwrap_or(false);
    let _ = game.kill().await;
    if !ok {
        println!("{}", &seen[seen.char_indices().rev().nth(15000).map_or(0, |x| x.0)..]);
    }
    assert!(ok, "gra nie doszła do menu");
}
