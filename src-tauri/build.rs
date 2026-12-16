/// Every command the app has. Declared, so that a window may use only those its capability grants; without
/// this, every window may use every command. A test holds this to the list in main.rs.
pub const COMMANDS: &[&str] = &["get_status", "get_snapshots", "verify_task", "run_task", "open_log", "list_snapshot_files", "restore_estimate", "restore_snapshot", "cancel_restore", "reveal_restored", "get_settings", "change_config", "choose_folder", "suggest_folders", "hide", "health", "update_vivo", "open_privacy", "check_update", "install_update"];

fn main() {
    let commands = tauri_build::AppManifest::new().commands(COMMANDS);
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(commands)).expect("the app could not be prepared");
}
