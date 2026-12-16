//! Reading and changing vivo's configuration. Like everything else here it only asks `vivo`: the web view
//! names one of the changes below and the values it applies to, never a command line, and each value is
//! checked here before it becomes a single argument.

use std::time::Duration;

use serde::Deserialize;
use serde_json::Value;
use tauri::{AppHandle, Manager, WebviewWindow};
use tokio::process::Command;

use crate::vivo::{finish, search_path, vivo_bin};

/// The version of `vivo config show --json` this app reads.
const SCHEMA: u64 = 1;
const READ: Duration = Duration::from_secs(30);
/// Adding a remote tests it, and scheduling installs a launchd job.
const CHANGE: Duration = Duration::from_secs(120);
const DAYS: [&str; 7] = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];

/// A change the configuration screens may ask for.
#[derive(Debug, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Change {
    AddTask { name: String, folder: String },
    RemoveTask { name: String },
    SetDefault { name: String },
    PauseTask { name: String },
    ResumeTask { name: String },
    AddFolder { task: String, path: String },
    RemoveFolder { task: String, path: String },
    ReplaceFolder { task: String, from: String, to: String },
    /// `at` is `HH:MM`; `weekly` a weekday for a weekly run. No `at` removes the schedule.
    SetSchedule { task: String, at: Option<String>, weekly: Option<String> },
    AddRemote { task: String, url: String, credentials: String },
    RemoveRemote { task: String, url: String },
}

/// A name or path that is safe to hand to vivo as one argument: not empty, not an option, one line.
fn word<'a>(what: &str, value: &'a str) -> Result<&'a str, String> {
    let value = value.trim();
    if value.is_empty() {
        return Err(format!("The {what} is empty."));
    }
    if value.starts_with('-') {
        return Err(format!("The {what} cannot start with “-”."));
    }
    if value.chars().any(char::is_control) {
        return Err(format!("The {what} has characters that are not allowed."));
    }
    Ok(value)
}

fn time(value: &str) -> Result<&str, String> {
    let ok = value.len() == 5
        && value.as_bytes()[2] == b':'
        && value.chars().enumerate().all(|(i, c)| i == 2 || c.is_ascii_digit())
        && value[..2].parse::<u8>().is_ok_and(|h| h < 24)
        && value[3..].parse::<u8>().is_ok_and(|m| m < 60);
    if ok { Ok(value) } else { Err("The time must look like 03:00.".to_string()) }
}

/// The vivo arguments for a change. `tasks` are the names the last configuration listed: a change to a
/// task that is not one of them is refused.
pub fn arguments(change: &Change, tasks: &[String]) -> Result<Vec<String>, String> {
    let known = |name: &str| -> Result<String, String> {
        let name = word("task name", name)?;
        if tasks.iter().any(|t| t == name) { Ok(name.to_string()) } else { Err(format!("{name} is not one of your backup tasks.")) }
    };
    match change {
        Change::AddTask { name, folder } => {
            let name = word("task name", name)?;
            if tasks.iter().any(|t| t == name) {
                return Err(format!("There is already a task called {name}."));
            }
            Ok(["task", "add", "--name", name, "--dir", word("folder", folder)?].map(String::from).to_vec())
        }
        Change::RemoveTask { name } => Ok(vec!["task".into(), "remove".into(), known(name)?]),
        Change::PauseTask { name } => Ok(vec!["task".into(), "pause".into(), known(name)?]),
        Change::ResumeTask { name } => Ok(vec!["task".into(), "resume".into(), known(name)?]),
        Change::SetDefault { name } => Ok(vec!["task".into(), "default".into(), known(name)?]),
        Change::AddFolder { task, path } => Ok(["task", "folder", "add", "--task", &known(task)?, word("folder", path)?].map(String::from).to_vec()),
        Change::ReplaceFolder { task, from, to } => {
            Ok(["task", "folder", "replace", "--task", &known(task)?, word("folder", from)?, word("folder", to)?].map(String::from).to_vec())
        }
        Change::RemoveFolder { task, path } => {
            Ok(["task", "folder", "remove", "--task", &known(task)?, word("folder", path)?].map(String::from).to_vec())
        }
        Change::SetSchedule { task, at: None, .. } => Ok(["schedule", "remove", "--task", &known(task)?].map(String::from).to_vec()),
        Change::SetSchedule { task, at: Some(at), weekly } => {
            let mut args: Vec<String> = ["schedule", "add", "--task", &known(task)?, "--at", time(at)?].map(String::from).to_vec();
            if let Some(day) = weekly {
                let day = day.to_lowercase();
                if !DAYS.contains(&day.as_str()) {
                    return Err("Pick a day of the week.".to_string());
                }
                args.extend(["--weekly".to_string(), day]);
            }
            Ok(args)
        }
        Change::AddRemote { task, url, credentials } => {
            Ok(["remote", "add", "--task", &known(task)?, "--url", word("address", url)?, "--credentials", word("credentials name", credentials)?]
                .map(String::from)
                .to_vec())
        }
        Change::RemoveRemote { task, url } => Ok(["remote", "remove", "--task", &known(task)?, "--url", word("address", url)?].map(String::from).to_vec()),
    }
}

/// What `vivo config show --json` printed, as the document, or why there is none.
fn parse_settings(stdout: &[u8], stderr: &[u8]) -> Result<Value, String> {
    let document: Option<Value> = serde_json::from_slice(stdout).ok().filter(Value::is_object);
    let Some(document) = document else {
        let said = String::from_utf8_lossy(stderr);
        let said = said.trim();
        return Err(if said.is_empty() || said.contains("unexpected argument") {
            "This version of vivo cannot report its configuration in JSON. Update it with `vivo update`.".to_string()
        } else {
            said.lines().last().unwrap_or(said).to_string()
        });
    };
    if let Some(fatal) = document.get("fatal").and_then(Value::as_str) {
        return Err(fatal.to_string());
    }
    match document.get("schema").and_then(Value::as_u64) {
        Some(SCHEMA) => Ok(document),
        Some(_) => Err("vivo describes its configuration in a newer format than this app understands. Update Vivo.".to_string()),
        None => Err("vivo gave a configuration this app does not understand.".to_string()),
    }
}

async fn read() -> Result<Value, String> {
    let mut command = Command::new(vivo_bin()?);
    command.args(["config", "show", "--json"]).env("PATH", search_path());
    let output = finish(command, READ).await?;
    parse_settings(&output.stdout, &output.stderr)
}

#[tauri::command]
pub async fn get_settings() -> Result<Value, String> {
    read().await
}

/// Applies one change, then reads the status again so the panel and icon follow it. Returns what vivo said.
#[tauri::command]
pub async fn change_config(app: AppHandle, change: Change) -> Result<String, String> {
    let settings = read().await?;
    let tasks: Vec<String> = settings
        .get("tasks")
        .and_then(Value::as_array)
        .map(|tasks| tasks.iter().filter_map(|t| t.get("name")?.as_str().map(String::from)).collect())
        .unwrap_or_default();
    let args = arguments(&change, &tasks)?;
    let mut command = Command::new(vivo_bin()?);
    command.args(&args).env("PATH", search_path());
    let output = finish(command, CHANGE).await?;
    let said = |bytes: &[u8]| String::from_utf8_lossy(bytes).trim().to_string();
    if !output.status.success() {
        let why = said(&output.stderr);
        return Err(why.lines().last().map(|l| l.trim_start_matches("error: ").to_string()).filter(|l| !l.is_empty()).unwrap_or_else(|| "vivo could not make that change.".to_string()));
    }
    // A failed read is already reported to the panel by the refresh.
    let _ = crate::watch::refresh(&app, false).await;
    Ok(said(&output.stdout))
}

/// Folders that start with what has been typed, for the path field. vivo does the looking (it keeps `~` and
/// `$HOME` as typed); an older vivo without the command just offers nothing.
#[tauri::command]
pub async fn suggest_folders(input: String) -> Result<Vec<String>, String> {
    if input.len() > 1024 || input.chars().any(char::is_control) {
        return Ok(Vec::new());
    }
    let mut command = Command::new(vivo_bin()?);
    // After `--`, so that what was typed is never read as an option.
    command.args(["task", "folder", "suggest", "--", &input]).env("PATH", search_path());
    let Ok(output) = finish(command, Duration::from_secs(5)).await else { return Ok(Vec::new()) };
    let document: Value = serde_json::from_slice(&output.stdout).unwrap_or(Value::Null);
    Ok(document
        .get("suggestions")
        .and_then(Value::as_array)
        .map(|all| all.iter().filter_map(|s| s.as_str().map(String::from)).collect())
        .unwrap_or_default())
}

/// Asks macOS for a folder. The panel hides when it loses focus, so it is shown again afterwards.
#[tauri::command]
pub async fn choose_folder(window: WebviewWindow, purpose: Option<String>) -> Result<Option<String>, String> {
    let app = window.app_handle().clone();
    // Fixed wording: nothing from the web view goes into the script.
    let script = if purpose.as_deref() == Some("restore") {
        r#"POSIX path of (choose folder with prompt "Choose a folder to restore into")"#
    } else {
        r#"POSIX path of (choose folder with prompt "Choose a folder to back up")"#
    };
    let mut command = Command::new("/usr/bin/osascript");
    command.args(["-e", script]);
    let output = finish(command, Duration::from_secs(600)).await?;
    crate::panel::show(&app, None);
    if !output.status.success() {
        // Cancelled.
        return Ok(None);
    }
    let path = String::from_utf8_lossy(&output.stdout).trim().trim_end_matches('/').to_string();
    Ok(if path.is_empty() { None } else { Some(path) })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tasks() -> Vec<String> {
        vec!["photos".to_string(), "docs".to_string()]
    }
    fn change(json: &str) -> Change {
        serde_json::from_str(json).unwrap()
    }

    #[test]
    fn a_change_becomes_one_vivo_command() {
        let c = change(r#"{"kind":"add_folder","task":"docs","path":"~/Notes"}"#);
        assert_eq!(arguments(&c, &tasks()).unwrap(), ["task", "folder", "add", "--task", "docs", "~/Notes"]);
        let c = change(r#"{"kind":"set_schedule","task":"docs","at":"03:30","weekly":"Sun"}"#);
        assert_eq!(arguments(&c, &tasks()).unwrap(), ["schedule", "add", "--task", "docs", "--at", "03:30", "--weekly", "sun"]);
        let c = change(r#"{"kind":"set_schedule","task":"docs","at":null,"weekly":null}"#);
        assert_eq!(arguments(&c, &tasks()).unwrap(), ["schedule", "remove", "--task", "docs"]);
    }

    #[test]
    fn a_folder_can_be_replaced_by_another() {
        let c = change(r#"{"kind":"replace_folder","task":"docs","from":"~/A","to":"~/B"}"#);
        assert_eq!(arguments(&c, &tasks()).unwrap(), ["task", "folder", "replace", "--task", "docs", "~/A", "~/B"]);
        assert!(arguments(&change(r#"{"kind":"replace_folder","task":"docs","from":"~/A","to":"-x"}"#), &tasks()).is_err());
    }

    #[test]
    fn a_listed_task_can_be_paused_and_resumed() {
        assert_eq!(arguments(&change(r#"{"kind":"pause_task","name":"docs"}"#), &tasks()).unwrap(), ["task", "pause", "docs"]);
        assert_eq!(arguments(&change(r#"{"kind":"resume_task","name":"docs"}"#), &tasks()).unwrap(), ["task", "resume", "docs"]);
        assert!(arguments(&change(r#"{"kind":"pause_task","name":"nope"}"#), &tasks()).is_err());
    }

    #[test]
    fn the_default_task_must_be_a_listed_one() {
        let ok = arguments(&change(r#"{"kind":"set_default","name":"docs"}"#), &tasks()).unwrap();
        assert_eq!(ok, ["task", "default", "docs"]);
        assert!(arguments(&change(r#"{"kind":"set_default","name":"nope"}"#), &tasks()).is_err());
    }

    #[test]
    fn only_a_listed_task_may_be_changed_and_a_new_one_must_be_new() {
        assert!(arguments(&change(r#"{"kind":"remove_task","name":"nope"}"#), &tasks()).is_err());
        assert!(arguments(&change(r#"{"kind":"add_task","name":"docs","folder":"/x"}"#), &tasks()).is_err());
        assert_eq!(
            arguments(&change(r#"{"kind":"add_task","name":"music","folder":"~/Music"}"#), &tasks()).unwrap(),
            ["task", "add", "--name", "music", "--dir", "~/Music"]
        );
    }

    #[test]
    fn nothing_that_looks_like_an_option_or_spans_lines_gets_through() {
        for bad in [r#"{"kind":"add_task","name":"-x","folder":"/x"}"#, r#"{"kind":"add_task","name":"ok","folder":"--repo"}"#, r#"{"kind":"add_folder","task":"docs","path":"a\nb"}"#, r#"{"kind":"add_folder","task":"docs","path":" "}"#] {
            assert!(arguments(&change(bad), &tasks()).is_err(), "{bad}");
        }
    }

    #[test]
    fn a_schedule_needs_a_real_time_and_day() {
        for bad in [r#""at":"3:00""#, r#""at":"24:00""#, r#""at":"03:60""#, r#""at":"03:00","weekly":"someday""#] {
            let c = change(&format!(r#"{{"kind":"set_schedule","task":"docs",{bad}}}"#));
            assert!(arguments(&c, &tasks()).is_err(), "{bad}");
        }
    }

    #[test]
    fn the_settings_document_is_read_like_the_status() {
        assert!(parse_settings(br#"{"schema":1,"tasks":[]}"#, b"").is_ok());
        assert_eq!(parse_settings(br#"{"schema":1,"fatal":"no config"}"#, b""), Err("no config".to_string()));
        assert!(parse_settings(br#"{"schema":2}"#, b"").unwrap_err().contains("newer format"));
        assert!(parse_settings(b"", b"error: unexpected argument '--json'").unwrap_err().contains("vivo update"));
    }
}
