#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod config;
mod login;
mod notify;
mod panel;
mod restore;
mod setup;
mod update;
mod vivo;
mod watch;

fn main() {
    tauri::Builder::default()
        // The window only ever shows the app's own pages (tauri://localhost, or the dev server).
        .plugin(
            tauri::plugin::Builder::<tauri::Wry>::new("stay-home")
                .on_navigation(|_, url| {
                    let own = url.host_str() == Some("localhost");
                    if !own {
                        eprintln!("blocked navigation to {url}");
                    }
                    own
                })
                .build(),
        )
        .plugin(tauri_plugin_notification::init())
        .manage(panel::Panel::default())
        .manage(vivo::Latest::default())
        .manage(restore::Restoring::default())
        .manage(restore::Restored::default())
        .invoke_handler(tauri::generate_handler![
            vivo::get_status,
            vivo::get_snapshots,
            vivo::verify_task,
            vivo::run_task,
            vivo::open_log,
            restore::list_snapshot_files,
            restore::restore_estimate,
            restore::restore_snapshot,
            restore::cancel_restore,
            restore::reveal_restored,
            config::get_settings,
            config::change_config,
            config::choose_folder,
            config::suggest_folders,
            panel::hide,
            setup::health,
            setup::update_vivo,
            setup::open_privacy,
            update::check_update,
            update::install_update
        ])
        .setup(|app| {
            // A menu bar app: no Dock icon, no app switcher entry.
            #[cfg(target_os = "macos")]
            app.set_activation_policy(tauri::ActivationPolicy::Accessory);
            // The updater refuses to start without a key, so only a release build, which has one, registers it.
            if update::enabled(app.handle()) {
                app.handle().plugin(tauri_plugin_updater::Builder::new().build())?;
            }
            panel::init(app)?;
            watch::start(app.handle().clone());
            update::watch(app.handle().clone());
            // Development builds only: open the panel at once, to look at it without clicking the icon.
            if cfg!(debug_assertions) && std::env::var_os("VIVO_TRAY_SHOW").is_some_and(|v| !v.is_empty()) {
                panel::show(app.handle(), None);
            }
            Ok(())
        })
        .on_window_event(panel::on_window_event)
        .build(tauri::generate_context!())
        .expect("error while running Vivo")
        .run(|_app, _event| {});
}

#[cfg(test)]
mod tests {
    /// The commands the web view may use are declared in build.rs and registered above; the two lists must agree.
    #[test]
    fn declared_commands_are_the_registered_ones() {
        let build = include_str!("../build.rs");
        let main = include_str!("main.rs");
        let declared = build
            .split("COMMANDS: &[&str] = &[")
            .nth(1)
            .and_then(|rest| rest.split("];").next())
            .expect("COMMANDS in build.rs");
        let registered = main.split("generate_handler![").nth(1).and_then(|rest| rest.split("])").next()).expect("handler list");
        let mut declared: Vec<String> = declared.split(',').map(|c| c.trim().trim_matches('"').to_string()).filter(|c| !c.is_empty()).collect();
        let mut registered: Vec<String> =
            registered.split(',').map(|c| c.trim().rsplit("::").next().unwrap_or("").to_string()).filter(|c| !c.is_empty()).collect();
        declared.sort();
        registered.sort();
        assert_eq!(declared, registered);
    }
}
