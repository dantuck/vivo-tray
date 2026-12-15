//! The menu bar icon and the panel that drops down from it.

use std::sync::Mutex;
use std::time::{Duration, Instant};

use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{App, AppHandle, Emitter, Manager, PhysicalPosition, Rect, WebviewWindow, Window, WindowEvent};
use tauri_plugin_autostart::ManagerExt;

use crate::notify;

pub const TRAY_ID: &str = "vivo";
/// Space between the menu bar and the panel, in points.
const GAP: f64 = 6.0;

const CHECK: &str = "Check for updates…";

/// The update menu item, whose label says when there is one.
struct UpdateItem(MenuItem<tauri::Wry>);

/// Names the version on offer in the menu.
pub fn offer(app: &AppHandle, version: Option<&str>) {
    if let Some(item) = app.try_state::<UpdateItem>() {
        let _ = item.0.set_text(version.map_or_else(|| CHECK.to_string(), |v| format!("Update to {v}…")));
    }
}

/// When the panel last hid because it lost focus.
#[derive(Default)]
pub struct Panel(Mutex<Option<Instant>>);

pub fn init(app: &mut App) -> tauri::Result<()> {
    let open = MenuItem::with_id(app, "open", "Open Vivo", true, None::<&str>)?;
    let settings = MenuItem::with_id(app, "settings", "Settings…", true, None::<&str>)?;
    let backup = MenuItem::with_id(app, "backup", "Back up now", true, None::<&str>)?;
    let log = MenuItem::with_id(app, "log", "Open log", true, None::<&str>)?;
    // Off in development: it would register the throwaway debug build.
    let starts = app.autolaunch().is_enabled().unwrap_or(false);
    let login = CheckMenuItem::with_id(app, "login", "Start at login", !cfg!(debug_assertions), starts, None::<&str>)?;
    let version = MenuItem::new(app, format!("Vivo {}", app.package_info().version), false, None::<&str>)?;
    let update = MenuItem::with_id(app, "update", CHECK, true, None::<&str>)?;
    app.manage(UpdateItem(update.clone()));
    let auto = CheckMenuItem::with_id(app, "auto-update", "Check for updates automatically", true, crate::update::automatic(app.handle()), None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quit Vivo", true, Some("Cmd+Q"))?;
    let line = || PredefinedMenuItem::separator(app);
    let menu = Menu::with_items(app, &[&open, &settings, &backup, &log, &line()?, &login, &line()?, &version, &update, &auto, &line()?, &quit])?;

    TrayIconBuilder::with_id(TRAY_ID)
        // Not a template: the colour says how the backups are, and notify::apply changes it with the state.
        .icon(crate::notify::icon_for(crate::notify::Look::Unknown))
        .tooltip("Vivo")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(move |app, event| match event.id.as_ref() {
            "open" => show(app, None),
            "settings" => {
                show(app, None);
                let _ = app.emit("open-settings", ());
            }
            "backup" => {
                if let Err(e) = crate::vivo::back_up(app, None) {
                    notify::send(app, "Could not start the backup", &e);
                }
            }
            "log" => {
                if let Err(e) = crate::vivo::open_log() {
                    notify::send(app, "Could not open the log", &e);
                }
            }
            "login" => {
                let launch = app.autolaunch();
                let result = if launch.is_enabled().unwrap_or(false) { launch.disable() } else { launch.enable() };
                if let Err(e) = result {
                    eprintln!("could not change start at login: {e}");
                }
                // The tick shows what is really registered.
                let _ = login.set_checked(launch.is_enabled().unwrap_or(false));
            }
            "update" => {
                show(app, None);
                let _ = app.emit("check-update", ());
            }
            "auto-update" => {
                if let Err(e) = crate::update::set_automatic(app, !crate::update::automatic(app)) {
                    notify::send(app, "Could not change update checks", &e);
                }
                // The tick shows what is really saved.
                let _ = auto.set_checked(crate::update::automatic(app));
            }
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, rect, .. } = event {
                let app = tray.app_handle();
                // Pressing the icon takes focus first, which already hid the panel: do not reopen it.
                let just_hid = app.state::<Panel>().0.lock().unwrap().is_some_and(|t| t.elapsed() < Duration::from_millis(300));
                if !just_hid {
                    toggle(app, Some(rect));
                }
            }
        })
        .build(app)?;
    if let Some(window) = app.get_webview_window("main") {
        window.set_visible_on_all_workspaces(true)?;
    }
    Ok(())
}

pub fn on_window_event(window: &Window, event: &WindowEvent) {
    match event {
        WindowEvent::Focused(false) => {
            *window.state::<Panel>().0.lock().unwrap() = Some(Instant::now());
            let _ = window.hide();
        }
        WindowEvent::CloseRequested { api, .. } => {
            api.prevent_close();
            let _ = window.hide();
        }
        _ => {}
    }
}

fn toggle(app: &AppHandle, icon: Option<Rect>) {
    let Some(window) = app.get_webview_window("main") else { return };
    if window.is_visible().unwrap_or(false) {
        let _ = window.hide();
    } else {
        show(app, icon);
    }
}

/// Shows the panel under the icon, or, when the icon's place is not known, at the top right of the screen.
pub fn show(app: &AppHandle, icon: Option<Rect>) {
    let Some(window) = app.get_webview_window("main") else { return };
    let _ = place(&window, icon);
    let _ = window.show();
    let _ = window.set_focus();
    let _ = window.emit("shown", ());
}

fn place(window: &WebviewWindow, icon: Option<Rect>) -> tauri::Result<()> {
    let scale = window.scale_factor()?;
    let size = window.outer_size()?;
    let (cx, cy) = match icon {
        Some(rect) => {
            let (position, extent) = (rect.position.to_physical::<f64>(scale), rect.size.to_physical::<f64>(scale));
            (position.x + extent.width / 2.0, position.y + extent.height)
        }
        None => {
            let cursor = window.cursor_position()?;
            (cursor.x, 0.0)
        }
    };
    let monitor = match window.monitor_from_point(cx, cy)? {
        Some(m) => m,
        None => match window.primary_monitor()? {
            Some(m) => m,
            None => return Ok(()),
        },
    };
    let area = monitor.work_area();
    let (left, right) = (f64::from(area.position.x), f64::from(area.position.x) + f64::from(area.size.width));
    let width = f64::from(size.width);
    let x = match icon {
        // Centred under the icon, kept on the screen.
        Some(_) => (cx - width / 2.0).clamp(left + 8.0 * scale, right - width - 8.0 * scale),
        None => right - width - 8.0 * scale,
    };
    let y = f64::from(area.position.y) + GAP * scale;
    window.set_position(PhysicalPosition::new(x.round() as i32, y.round() as i32))
}

#[tauri::command]
pub fn hide(window: WebviewWindow) -> Result<(), String> {
    window.hide().map_err(|e| e.to_string())
}
