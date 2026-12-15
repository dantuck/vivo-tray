//! What the setup card checks and its Update button. Checking only looks. The one command this runs,
//! `vivo update`, is fixed here: the web view cannot name or change it.

use std::time::Duration;

use serde::Serialize;
use tauri::{AppHandle, Manager};
use tokio::process::Command;

use crate::vivo::{find, finish, search_path, status, vivo_bin, OLD_VIVO};

/// Programs vivo itself runs, so a vivo that cannot work is explained by which one is missing.
const TOOLS: [&str; 3] = ["restic", "sops", "age"];

#[derive(Serialize)]
pub struct Tool {
    name: &'static str,
    found: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Health {
    /// The installed vivo's version, if one answers.
    vivo: Option<String>,
    /// Whether `vivo status --json` gave a report, and if not, why.
    reports: bool,
    error: Option<String>,
    /// vivo is installed but too old: `vivo update` would fix it.
    outdated: bool,
    tools: Vec<Tool>,
}

/// `0.18.2` from `vivo 0.18.2`.
fn version_of(output: &str) -> Option<String> {
    output.split_whitespace().last().filter(|v| v.chars().next().is_some_and(|c| c.is_ascii_digit())).map(String::from)
}

#[tauri::command]
pub async fn health() -> Result<Health, String> {
    let path = search_path();
    let vivo = match vivo_bin() {
        Ok(bin) => {
            let mut command = Command::new(bin);
            command.arg("--version").env("PATH", &path);
            finish(command, Duration::from_secs(10)).await.ok().filter(|o| o.status.success()).and_then(|o| version_of(&String::from_utf8_lossy(&o.stdout)))
        }
        Err(_) => None,
    };
    let (reports, error) = match status(false).await {
        Ok(_) => (true, None),
        Err(e) => (false, Some(e)),
    };
    let tools = TOOLS.iter().map(|name| Tool { name, found: find(name, &path).is_some() }).collect();
    let outdated = vivo.is_some() && error.as_deref() == Some(OLD_VIVO);
    Ok(Health { vivo, reports, error, outdated, tools })
}

/// The end of what a failed command said, which is where the reason usually is.
fn last_lines(text: &str) -> String {
    let lines: Vec<&str> = text.lines().map(str::trim).filter(|l| !l.is_empty()).collect();
    lines[lines.len().saturating_sub(3)..].join("\n")
}

/// Updates vivo with its own `vivo update`.
#[tauri::command]
pub async fn update_vivo() -> Result<String, String> {
    let mut command = Command::new(vivo_bin()?);
    command.arg("update").env("PATH", search_path());
    let output = finish(command, Duration::from_secs(180)).await?;
    let said = format!("{}\n{}", String::from_utf8_lossy(&output.stdout), String::from_utf8_lossy(&output.stderr));
    if output.status.success() {
        return Ok(last_lines(&said));
    }
    Err(last_lines(&said))
}

/// Opens System Settings at Full Disk Access, where macOS lets an app read protected folders.
#[tauri::command]
pub fn open_privacy() -> Result<(), String> {
    std::process::Command::new("open")
        .arg("x-apple.systempreferences:com.apple.preference.security?Privacy_AllFiles")
        .status()
        .map_err(|e| e.to_string())?;
    Ok(())
}

/// Whether this is the first time the setup card has been needed, so the panel opens by itself once:
/// a menu bar app with a problem and no window looks like it did not start.
pub fn first_failure(app: &AppHandle) -> bool {
    let Ok(dir) = app.path().app_config_dir() else { return false };
    let marker = dir.join("setup-shown");
    if marker.exists() {
        return false;
    }
    let _ = std::fs::create_dir_all(&dir);
    std::fs::write(marker, "").is_ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_version_is_the_last_word_if_it_is_a_number() {
        assert_eq!(version_of("vivo 0.18.2\n").as_deref(), Some("0.18.2"));
        assert_eq!(version_of("vivo"), None);
        assert_eq!(version_of(""), None);
    }

    #[test]
    fn a_failed_command_is_reported_by_its_last_lines() {
        assert_eq!(last_lines("a\n\nb\nc\nd\n"), "b\nc\nd");
        assert_eq!(last_lines("only"), "only");
    }
}
