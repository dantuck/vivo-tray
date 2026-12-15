//! What the menu bar icon says, and the notification when something goes wrong.

use serde_json::Value;
use tauri::image::Image;
use tauri::AppHandle;
use tauri_plugin_notification::NotificationExt;

use crate::panel::TRAY_ID;

pub fn send(app: &AppHandle, title: &str, body: &str) {
    if let Err(e) = app.notification().builder().title(title).body(body).show() {
        eprintln!("could not show a notification: {e}");
    }
}

/// True the first time it is asked about `value` for `name`, across restarts, so one thing is announced once.
pub fn first_time(app: &AppHandle, name: &str, value: &str) -> bool {
    use tauri::Manager;
    let Some(path) = app.path().app_config_dir().ok().map(|dir| dir.join(name)) else { return false };
    first_time_in(&path, value)
}

fn first_time_in(path: &std::path::Path, value: &str) -> bool {
    if std::fs::read_to_string(path).is_ok_and(|seen| seen == value) {
        return false;
    }
    if let Some(dir) = path.parent() {
        let _ = std::fs::create_dir_all(dir);
    }
    std::fs::write(path, value).is_ok()
}

fn problems(report: &Value) -> u64 {
    report.get("problems").and_then(Value::as_u64).unwrap_or(0)
}

fn running_task(report: &Value) -> Option<&str> {
    report.get("running")?.as_array()?.first()?.get("current")?.as_str()
}

/// What the icon shows. A run in progress wins over problems: it may be fixing them.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Look {
    Ok,
    Problem,
    Running,
    Unknown,
}

pub fn look_of(report: &Value) -> Look {
    if running_task(report).is_some() {
        Look::Running
    } else if problems(report) > 0 {
        Look::Problem
    } else {
        Look::Ok
    }
}

/// The menu bar picture for a state: two sheets, the front one in the state's colour. These are not
/// template images (a template has no colour), so they stay as drawn on a light or dark menu bar.
pub fn icon_for(look: Look) -> Image<'static> {
    let bytes: &[u8] = match look {
        Look::Ok => include_bytes!("../icons/tray-ok.png"),
        Look::Problem => include_bytes!("../icons/tray-problem.png"),
        Look::Running => include_bytes!("../icons/tray-running.png"),
        Look::Unknown => include_bytes!("../icons/tray-unknown.png"),
    };
    Image::from_bytes(bytes).expect("the tray icons are valid PNG files")
}

/// Text beside the icon: the number of problems, nothing when all is well or a backup is running.
pub fn title_for(report: &Value) -> String {
    match (running_task(report), problems(report)) {
        (Some(_), _) | (None, 0) => String::new(),
        (None, n) => n.to_string(),
    }
}

fn shorten(text: &str, max: usize) -> String {
    let text = text.split_whitespace().collect::<Vec<_>>().join(" ");
    if text.chars().count() <= max {
        return text;
    }
    let cut: String = text.chars().take(max.saturating_sub(1)).collect();
    format!("{cut}…")
}

/// The first thing wrong, in a sentence, or None.
pub fn first_problem(report: &Value) -> Option<String> {
    let is_problem = |row: &Value| row.get("verdict").and_then(Value::as_str) == Some("problem");
    let text = |row: &Value, key: &str| row.get(key).and_then(Value::as_str).map(str::to_string);
    for task in report.get("tasks")?.as_array()? {
        let name = task.get("name").and_then(Value::as_str).unwrap_or("a task");
        let mut rows: Vec<(&str, Option<String>)> = Vec::new();
        if let Some(local) = task.get("local").filter(|l| is_problem(l)) {
            rows.push(("latest backup", text(local, "message")));
        }
        for remote in task.get("remotes").and_then(Value::as_array).into_iter().flatten() {
            if is_problem(remote) {
                let url = remote.get("url").and_then(Value::as_str).unwrap_or("a remote");
                rows.push(("", text(remote, "message").map(|m| format!("{url} {m}"))));
            }
            if let Some(recovery) = remote.get("recovery").filter(|r| is_problem(r)) {
                rows.push(("recovery copy", text(recovery, "message")));
            }
        }
        if let Some(run) = task.get("last_run").filter(|r| is_problem(r)) {
            rows.push(("last run", text(run, "message")));
        }
        if let Some((label, Some(message))) = rows.into_iter().next() {
            let line = if label.is_empty() { message } else { format!("{label}: {message}") };
            return Some(shorten(&format!("{name}: {line}"), 180));
        }
    }
    None
}

fn tooltip_for(report: &Value) -> String {
    if let Some(task) = running_task(report) {
        return format!("Vivo: backing up {task}");
    }
    first_problem(report).unwrap_or_else(|| "Vivo: all backups are healthy".to_string())
}

/// Shows `report` on the icon, and says so when there are more problems than before.
/// `previous` is None for the first status after the app starts: problems that were there already are not news.
pub fn apply(app: &AppHandle, previous: Option<&Value>, report: &Value) {
    if let Some(tray) = app.tray_by_id(TRAY_ID) {
        let _ = tray.set_icon(Some(icon_for(look_of(report))));
        let _ = tray.set_title(Some(title_for(report)));
        let _ = tray.set_tooltip(Some(tooltip_for(report)));
    }
    if previous.is_some_and(|before| problems(report) > problems(before)) {
        if let Some(what) = first_problem(report) {
            send(app, "A backup needs attention", &what);
        }
    }
}

/// vivo could not be read at all.
pub fn unreadable(app: &AppHandle, why: &str) {
    if let Some(tray) = app.tray_by_id(TRAY_ID) {
        let _ = tray.set_icon(Some(icon_for(Look::Unknown)));
        let _ = tray.set_title(Some(String::new()));
        let _ = tray.set_tooltip(Some(format!("Vivo: {}", shorten(why, 120))));
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn failing() -> Value {
        json!({
            "problems": 2, "running": [],
            "tasks": [
                { "name": "photos", "local": { "verdict": "ok", "message": "snapshot taken 1 hour ago" }, "remotes": [],
                  "last_run": { "verdict": "ok", "message": null } },
                { "name": "filecabinet", "local": { "verdict": "ok", "message": "fine" },
                  "remotes": [
                    { "url": "rustfs:https://h/b", "verdict": "problem", "message": "last sync FAILED 6 hours ago: boom", "recovery": null },
                    { "url": "b2:x:y", "verdict": "ok", "message": "synced 6 hours ago", "recovery": null }
                  ],
                  "last_run": { "verdict": "problem", "message": "6 hours ago — 1 remote sync(s) failed" } }
            ]
        })
    }

    #[test]
    fn the_icon_is_busy_then_counts_problems_then_is_quiet() {
        assert_eq!(title_for(&failing()), "2");
        assert_eq!(look_of(&failing()), Look::Problem);
        assert_eq!(title_for(&json!({ "problems": 0, "running": [] })), "");
        let busy = json!({ "problems": 2, "running": [{ "current": "synology" }] });
        assert_eq!(title_for(&busy), "");
        assert_eq!(look_of(&busy), Look::Running);
        assert_eq!(look_of(&json!({ "problems": 0 })), Look::Ok);
        assert_eq!(title_for(&json!({})), "");
    }

    #[test]
    fn the_first_problem_names_the_task_and_what_failed() {
        assert_eq!(
            first_problem(&failing()).as_deref(),
            Some("filecabinet: rustfs:https://h/b last sync FAILED 6 hours ago: boom")
        );
        assert_eq!(first_problem(&json!({ "tasks": [] })), None);
    }

    #[test]
    fn a_long_error_is_cut_to_one_line() {
        let long = "x ".repeat(300);
        let report = json!({ "tasks": [{ "name": "t", "local": { "verdict": "problem", "message": long } }] });
        let line = first_problem(&report).unwrap();
        assert!(line.chars().count() <= 180 && line.ends_with('…'), "{line}");
        assert!(!line.contains('\n'));
    }

    #[test]
    fn a_thing_is_announced_once_per_value() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("sub/announced");
        assert!(first_time_in(&path, "0.2.0"));
        assert!(!first_time_in(&path, "0.2.0"));
        assert!(first_time_in(&path, "0.3.0"));
    }

    #[test]
    fn the_tooltip_says_what_is_happening() {
        assert_eq!(tooltip_for(&json!({ "running": [{ "current": "photos" }] })), "Vivo: backing up photos");
        assert_eq!(tooltip_for(&json!({ "problems": 0, "tasks": [] })), "Vivo: all backups are healthy");
    }
}
