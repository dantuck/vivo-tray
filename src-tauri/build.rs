/// Every command the app has. Declared, so that a window may use only those its capability grants; without
/// this, every window may use every command. A test holds this to the list in main.rs.
pub const COMMANDS: &[&str] = &["get_status", "run_task", "open_log", "hide"];

fn main() {
    let commands = tauri_build::AppManifest::new().commands(COMMANDS);
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(commands)).expect("the app could not be prepared");
}
