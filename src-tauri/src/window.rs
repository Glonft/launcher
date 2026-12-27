//! Okno launchera: rozmiar interfejsu, ikona, okna wyboru plików i logowanie Microsoft.
use crate::app::App;
use launcher_core::ctx::*;
use launcher_core::msauth::MsApp;
use launcher_core::util::*;
use launcher_core::{images, manifest};
use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, LogicalSize, Manager, PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent};
use tauri_plugin_dialog::DialogExt;

const STEPS: [f64; 8] = [0.8, 0.9, 1.0, 1.1, 1.25, 1.5, 1.75, 2.0];
const BASE: (f64, f64) = (980.0, 600.0);

fn main_window(h: &AppHandle) -> Option<WebviewWindow> {
    h.get_webview_window("main")
}

pub fn create(h: &AppHandle) -> tauri::Result<WebviewWindow> {
    WebviewWindowBuilder::new(h, "main", WebviewUrl::App("index.html".into()))
        .title(cfg_str("appName"))
        .inner_size(BASE.0, BASE.1)
        .decorations(false) // własny pasek górny w launcherze
        .resizable(true)
        .visible(false) // pokazujemy gotowe okno, bez białego błysku
        .background_color(tauri::window::Color(0x11, 0x0f, 0x15, 0xff))
        .initialization_script(include_str!("bridge.js"))
        // okno pokazuje tylko własne pliki
        .on_navigation(|u| u.scheme() == "tauri" || u.host_str().is_some_and(|h| h == "localhost" || h.ends_with(".localhost")))
        .build()
}
/// Zdarzenia okna: maksymalizacja i upuszczone pliki.
pub fn watch(w: &WebviewWindow, app: Arc<App>) {
    let win = w.clone();
    let last = Mutex::new(None);
    w.on_window_event(move |e| match e {
        WindowEvent::Resized(_) => {
            let max = win.is_maximized().unwrap_or(false) || win.is_fullscreen().unwrap_or(false);
            if last.lock().unwrap().replace(max) != Some(max) {
                app.ui.send("winstate", json!({ "maximized": max }));
            }
        }
        WindowEvent::DragDrop(tauri::DragDropEvent::Drop { paths, .. }) => {
            *app.dropped.lock().unwrap() = paths.clone();
        }
        // zamknięcie launchera kończy też ewentualne okno logowania
        WindowEvent::Destroyed => app.handle.exit(0),
        _ => {}
    });
}
pub fn show(w: &WebviewWindow, settings: &Value) {
    resize(w.app_handle(), settings, true);
    let _ = w.show();
    let _ = w.set_focus();
}

// ---------- rozmiar interfejsu ----------

/// „Automatycznie”: większy interfejs na monitorach 1440p / 4K (z uwzględnieniem skalowania systemu).
fn auto_zoom(h: &AppHandle) -> f64 {
    let Some(m) = main_window(h).and_then(|w| w.current_monitor().ok().flatten()) else { return 1.0 };
    let want = match m.size().height {
        2000.. => 1.75,
        1400.. => 1.25,
        _ => 1.0,
    };
    ((want / m.scale_factor() * 20.0).round() / 20.0).max(1.0)
}
pub fn zoom(h: &AppHandle, s: &Value) -> f64 {
    s["uiScale"].as_f64().unwrap_or_else(|| auto_zoom(h))
}
pub fn zoom_step(h: &AppHandle, s: &Value, key: &str) -> Value {
    let cur = zoom(h, s);
    match key {
        "0" => json!("auto"),
        "-" | "_" => json!(STEPS.into_iter().rev().find(|z| *z < cur - 0.001).unwrap_or(STEPS[0])),
        _ => json!(STEPS.into_iter().find(|z| *z > cur + 0.001).unwrap_or(STEPS[7])),
    }
}
pub fn apply_zoom(h: &AppHandle, s: &Value) {
    resize(h, s, false)
}
fn resize(h: &AppHandle, s: &Value, center: bool) {
    let Some(w) = main_window(h) else { return };
    let mut f = zoom(h, s);
    let mon = w.current_monitor().ok().flatten().or_else(|| w.primary_monitor().ok().flatten());
    if let Some(m) = &mon {
        // nie większe niż ekran
        let (a, sc) = (m.work_area().size, m.scale_factor());
        let fit = ((f64::from(a.width) / sc - 40.0) / BASE.0).min((f64::from(a.height) / sc - 60.0) / BASE.1);
        if f > fit {
            f = ((fit * 20.0).floor() / 20.0).max(0.8);
        }
    }
    let _ = w.set_zoom(f);
    let (lw, lh) = ((BASE.0 * f).round(), (BASE.1 * f).round());
    let _ = w.set_min_size(Some(LogicalSize::new((lw * 0.85).round(), (lh * 0.85).round())));
    if w.is_maximized().unwrap_or(false) || w.is_fullscreen().unwrap_or(false) {
        return;
    }
    // nowy rozmiar, ale okno zostaje tam, gdzie stało (ten sam środek, w granicach ekranu); przy starcie – środek ekranu
    let sc = w.scale_factor().unwrap_or(1.0);
    let (nw, nh) = ((lw * sc).round() as i32, (lh * sc).round() as i32);
    let before = (w.outer_position(), w.inner_size());
    let _ = w.set_size(PhysicalSize::new(nw as u32, nh as u32));
    if let ((Ok(mut p), Ok(mut z)), Some(m)) = (before, mon) {
        let a = m.work_area();
        if center {
            (p, z) = (a.position, a.size);
        }
        let place = |pos: i32, old: u32, new: i32, start: i32, len: u32| (pos + (old as i32 - new) / 2).max(start).min((start + len as i32 - new).max(start));
        let _ = w.set_position(PhysicalPosition::new(
            place(p.x, z.width, nw, a.position.x, a.size.width),
            place(p.y, z.height, nh, a.position.y, a.size.height),
        ));
    }
}

pub fn minimize(h: &AppHandle) {
    main_window(h).map(|w| w.minimize());
}
pub fn toggle_max(h: &AppHandle) {
    if let Some(w) = main_window(h) {
        let _ = if w.is_maximized().unwrap_or(false) { w.unmaximize() } else { w.maximize() };
    }
}
pub fn restore(h: &AppHandle) {
    #[cfg(windows)]
    if h.tray_by_id(TRAY).is_some() {
        return show_from_tray(h);
    }
    if let Some(w) = main_window(h).filter(|w| w.is_minimized().unwrap_or(false)) {
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
}

// ---------- zasobnik (obok zegara) ----------

#[cfg(windows)]
const TRAY: &str = "launcher";

/// Chowa launcher do zasobnika. Ikona istnieje tylko wtedy, gdy okno jest ukryte.
#[cfg(windows)]
pub async fn hide_to_tray(h: &AppHandle, m: &Value, en: bool) {
    let name = app_title(m);
    let icon = panel_icon(m).await;
    let h2 = h.clone();
    // ikona zasobnika musi powstać w głównym wątku
    let _ = h.run_on_main_thread(move || {
        let Some(w) = main_window(&h2) else { return };
        // zminimalizowane okno wstrzymuje też rysowanie strony w tle
        let _ = w.minimize();
        // bez ikony nie byłoby jak wrócić do launchera – wtedy zostaje na pasku zadań
        if add_tray(&h2, &name, icon, en).is_ok() {
            let _ = w.hide();
        }
    });
}
#[cfg(windows)]
fn add_tray(h: &AppHandle, name: &str, icon: Option<tauri::image::Image<'static>>, en: bool) -> tauri::Result<()> {
    use tauri::menu::{Menu, MenuItem};
    use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
    if h.tray_by_id(TRAY).is_some() {
        return Ok(());
    }
    let (open, quit) = if en { ("Show launcher", "Close launcher") } else { ("Pokaż launcher", "Zamknij launcher") };
    let menu = Menu::with_items(h, &[&MenuItem::with_id(h, "tray-open", open, true, None::<&str>)?, &MenuItem::with_id(h, "tray-quit", quit, true, None::<&str>)?])?;
    let icon = icon.or_else(|| h.default_window_icon().cloned()).ok_or(tauri::Error::WindowNotFound)?;
    TrayIconBuilder::with_id(TRAY)
        .icon(icon)
        .tooltip(name)
        .menu(&menu)
        .show_menu_on_left_click(false) // lewy przycisk od razu otwiera launcher
        .on_menu_event(|h, e| match e.id().as_ref() {
            "tray-open" => show_from_tray(h),
            "tray-quit" => h.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|t, e| {
            if matches!(e, TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. }) {
                show_from_tray(t.app_handle());
            }
        })
        .build(h)?;
    Ok(())
}
#[cfg(windows)]
fn show_from_tray(h: &AppHandle) {
    if let Some(w) = main_window(h) {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
    // usunięcie dopiero po obsłużeniu kliknięcia, które mogło przyjść z tej samej ikony
    let h2 = h.clone();
    tauri::async_runtime::spawn(async move {
        let h3 = h2.clone();
        let _ = h2.run_on_main_thread(move || drop(h3.remove_tray_by_id(TRAY)));
    });
}
#[cfg(not(windows))]
pub async fn hide_to_tray(h: &AppHandle, _: &Value, _: bool) {
    minimize(h);
}

fn app_title(m: &Value) -> String {
    manifest::app_name(m).unwrap_or_else(|| format!("{} Launcher", cfg_str("appName")))
}
async fn panel_icon(m: &Value) -> Option<tauri::image::Image<'static>> {
    let img = match images::cached(&manifest::appearance(m)["icon"], "images", "ikona").await.ok().flatten() {
        Some(p) => image::open(p).ok(),
        None => image::load_from_memory(include_bytes!("../../renderer/app-icon.png")).ok(),
    }?;
    let i = img.thumbnail(256, 256).to_rgba8();
    let (x, y) = i.dimensions();
    Some(tauri::image::Image::new_owned(i.into_raw(), x, y))
}
/// Tytuł i ikona okna z panelu (ikona pliku .exe jest wbudowana przy budowaniu).
pub async fn apply_icon(h: &AppHandle, m: &Value) {
    let Some(w) = main_window(h) else { return };
    let _ = w.set_title(&app_title(m));
    if let Some(i) = panel_icon(m).await {
        let _ = w.set_icon(i);
    }
}

// ---------- okna wyboru ----------

fn dialog(h: &AppHandle, title: &str) -> tauri_plugin_dialog::FileDialogBuilder<tauri::Wry> {
    let d = h.dialog().file().set_title(title);
    match main_window(h) {
        Some(w) => d.set_parent(&w),
        None => d,
    }
}
pub async fn pick_files(h: &AppHandle, title: &str, filter: &str, ext: &[&str], many: bool) -> Vec<PathBuf> {
    let (tx, rx) = tokio::sync::oneshot::channel();
    let d = dialog(h, title).add_filter(filter, ext);
    if many {
        d.pick_files(move |f| drop(tx.send(f.unwrap_or_default())));
    } else {
        d.pick_file(move |f| drop(tx.send(f.into_iter().collect())));
    }
    rx.await.unwrap_or_default().into_iter().filter_map(|p| p.into_path().ok()).collect()
}
pub async fn pick_folder(h: &AppHandle, title: &str, start: &Path) -> Option<PathBuf> {
    let (tx, rx) = tokio::sync::oneshot::channel();
    dialog(h, title).set_directory(start).pick_folder(move |f| drop(tx.send(f)));
    rx.await.ok()??.into_path().ok()
}

// ---------- logowanie Microsoft ----------

/// Osobne okno ze stroną Microsoftu; zwraca kod logowania z adresu powrotnego.
pub async fn microsoft_login(h: &AppHandle, app: &MsApp) -> Res<String> {
    const LABEL: &str = "microsoft";
    if let Some(w) = h.get_webview_window(LABEL) {
        let _ = w.set_focus();
        return Err("okno logowania jest już otwarte.".into());
    }
    let (tx, mut rx) = tokio::sync::mpsc::unbounded_channel::<Res<String>>();
    let (tx2, a) = (tx.clone(), app.clone());
    let url = app.login_url().parse().map_err(es)?;
    let mut b = WebviewWindowBuilder::new(h, LABEL, WebviewUrl::External(url))
        .title("Logowanie Microsoft")
        .inner_size(520.0, 680.0)
        .center()
        .on_navigation(move |u| match a.code_from(u.as_str()) {
            Some(r) => {
                let _ = tx.send(r);
                false // strony powrotnej nie trzeba wczytywać
            }
            None => u.scheme() == "https" || u.as_str() == "about:blank",
        });
    if let Some(w) = main_window(h) {
        b = b.parent(&w).map_err(es)?;
    }
    let w = b.build().map_err(es)?;
    w.on_window_event(move |e| {
        if matches!(e, WindowEvent::Destroyed) {
            let _ = tx2.send(Err("zamknięto okno logowania.".into()));
        }
    });
    let r = rx.recv().await.unwrap_or_else(|| Err("zamknięto okno logowania.".into()));
    let _ = w.close();
    r
}
