#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod app;
mod window;

use app::App;
use launcher_core::ctx::Ui;
use launcher_core::util::Res;
use serde_json::Value;
use std::sync::Arc;
use tauri::{Emitter, Manager, State, Webview};

/// Jedyne polecenie dostępne dla okna; kanały są w app.rs.
#[tauri::command]
async fn call(webview: Webview, app: State<'_, Arc<App>>, ch: String, args: Vec<Value>) -> Res<Value> {
    if webview.label() != "main" {
        return Err("Brak dostępu.".into());
    }
    app.inner().clone().call(&ch, &args).await
}

fn main() {
    // WebKitGTK na części kart graficznych (Nvidia) pokazuje puste okno z tym rendererem
    #[cfg(target_os = "linux")]
    if std::env::var_os("WEBKIT_DISABLE_DMABUF_RENDERER").is_none() {
        std::env::set_var("WEBKIT_DISABLE_DMABUF_RENDERER", "1");
    }
    launcher_core::ctx::init_dirs();
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![call])
        .setup(|t| {
            let h = t.handle().clone();
            let e = h.clone();
            // zdarzenia tylko do głównego okna, nigdy do okna logowania
            let app = App::new(h.clone(), Ui::new(move |ch, v| drop(e.emit_to("main", ch, v))));
            // stan musi istnieć, zanim strona zacznie wołać polecenia
            t.manage(app.clone());
            let w = window::create(&h)?;
            window::watch(&w, app.clone());
            window::show(&w, &app.settings.get());
            app.background();
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("launcher");
}
