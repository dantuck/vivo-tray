//! Runs the `vivo` CLI. The web view can only ask for the actions below, never for a command line:
//! it names a task, and only one that the last status listed, and the name is passed as a single argument.

use std::fs::OpenOptions;
use std::io::Write;
use std::os::unix::process::CommandExt;
use std::path::PathBuf;
use std::process::Stdio;
use std::sync::Mutex;
use std::time::Duration;

use serde_json::Value;
use tauri::{AppHandle, Manager};
use tokio::process::Command;

/// The version of `vivo status --json` this app reads.
const SCHEMA: u64 = 1;
/// Without reading the backup repositories.
pub const LIGHT: Duration = Duration::from_secs(20);
/// Reading them takes a few seconds for each repository.
pub const FULL: Duration = Duration::from_secs(180);
/// Reading back a sample of a repository's data.
const VERIFY: Duration = Duration::from_secs(600);

/// The newest status that was read.
#[derive(Default)]
pub struct Latest(pub Mutex<Option<Value>>);

/// An app started from Finder gets a bare PATH, so add where vivo, restic, sops and age are usually installed.
pub fn search_path() -> String {
    let home = std::env::var("HOME").unwrap_or_default();
    let inherited = std::env::var("PATH").unwrap_or_default();
    format!("{home}/.cargo/bin:{home}/.local/bin:/opt/homebrew/bin:/usr/local/bin:{inherited}")
}

pub fn find(program: &str, path: &str) -> Option<PathBuf> {
    std::env::split_paths(path).map(|dir| dir.join(program)).find(|p| p.is_file())
}

/// Development builds only: `VIVO_BIN` names the vivo to use (scripts/dev.mjs points it at a build of vivo-cli).
pub fn vivo_bin() -> Result<PathBuf, String> {
    if cfg!(debug_assertions) {
        if let Some(path) = std::env::var_os("VIVO_BIN").filter(|p| !p.is_empty()) {
            return Ok(PathBuf::from(path));
        }
    }
    find("vivo", &search_path()).ok_or_else(|| "vivo was not found. Install it (https://github.com/dantuck/vivo), then try again.".to_string())
}

/// Where vivo keeps its state and log, the way vivo finds it.
pub fn state_dir() -> PathBuf {
    if let Some(dir) = std::env::var_os("VIVO_STATE_DIR").filter(|d| !d.is_empty()) {
        return PathBuf::from(dir);
    }
    if let Some(dir) = std::env::var_os("XDG_STATE_HOME").filter(|d| !d.is_empty()) {
        return PathBuf::from(dir).join("vivo");
    }
    PathBuf::from(std::env::var("HOME").unwrap_or_default()).join(".local/state/vivo")
}

fn log_path() -> PathBuf {
    state_dir().join("vivo.log")
}

/// Runs `command` to completion, or kills it and everything it started after `limit`.
pub async fn finish(mut command: Command, limit: Duration) -> Result<std::process::Output, String> {
    command.stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped()).process_group(0).kill_on_drop(true);
    let child = command.spawn().map_err(|e| format!("could not run vivo: {e}"))?;
    let group = child.id();
    match tokio::time::timeout(limit, child.wait_with_output()).await {
        Ok(output) => output.map_err(|e| format!("could not run vivo: {e}")),
        Err(_) => {
            if let Some(group) = group {
                let _ = Command::new("/bin/kill").args(["-KILL", "--", &format!("-{group}")]).status().await;
            }
            Err("vivo took too long to answer and was stopped.".to_string())
        }
    }
}

/// What is said when vivo is too old to report in JSON. The setup card recognises it.
pub const OLD_VIVO: &str = "This version of vivo cannot report in JSON. Update it with `vivo update`.";

/// What `vivo status --json` printed, as the report, or why there is none.
pub fn parse_output(stdout: &[u8], stderr: &[u8]) -> Result<Value, String> {
    let document: Option<Value> = serde_json::from_slice(stdout).ok().filter(Value::is_object);
    let Some(document) = document else {
        let said = String::from_utf8_lossy(stderr);
        let said = said.trim();
        // clap's complaint about a flag an older vivo does not have.
        return Err(if said.is_empty() || said.contains("unexpected argument") {
            OLD_VIVO.to_string()
        } else {
            said.lines().last().unwrap_or(said).to_string()
        });
    };
    if let Some(fatal) = document.get("fatal").and_then(Value::as_str) {
        return Err(fatal.to_string());
    }
    match document.get("schema").and_then(Value::as_u64) {
        Some(SCHEMA) => Ok(document),
        Some(_) => Err("vivo reports in a newer format than this app understands. Update Vivo.".to_string()),
        None => Err("vivo gave a report this app does not understand.".to_string()),
    }
}

/// Reads the status. A full one opens the backup repositories.
pub async fn status(full: bool) -> Result<Value, String> {
    let mut command = Command::new(vivo_bin()?);
    command.args(["status", "--json"]).env("PATH", search_path());
    if !full {
        command.arg("--no-repos");
    }
    let output = finish(command, if full { FULL } else { LIGHT }).await?;
    parse_output(&output.stdout, &output.stderr)
}

/// The newest status that was read, if any.
pub fn latest(app: &AppHandle) -> Result<Option<Value>, String> {
    Ok(app.state::<Latest>().0.lock().map_err(|e| e.to_string())?.clone())
}

/// Whether a run is in progress, by the last status.
pub fn is_running(report: &Value) -> bool {
    report.get("running").and_then(Value::as_array).is_some_and(|runs| !runs.is_empty())
}

/// A task the last status listed. A name that starts with `-` could be read as an option, so it is never run.
pub fn valid_task(report: Option<&Value>, name: &str) -> bool {
    !name.starts_with('-')
        && report
            .and_then(|r| r.get("tasks")?.as_array())
            .is_some_and(|tasks| tasks.iter().any(|t| t.get("name").and_then(Value::as_str) == Some(name)))
}

/// The launchd job that runs `task` (None: the default task), from the last status. Running a job through
/// launchd gives it the macOS permissions the scheduled run has, so a backup started here is allowed to read
/// exactly what the 03:00 one is, with nothing extra to grant Vivo itself.
fn scheduled_unit(report: &Value, task: Option<&str>) -> Option<String> {
    let schedules = report.get("schedules")?.as_array()?;
    let find = |wanted: Option<&str>| {
        schedules.iter().find(|s| {
            s.get("backend").and_then(Value::as_str) == Some("launchd") && s.get("task").and_then(Value::as_str) == wanted
        })
    };
    let default = report.get("default_task").and_then(Value::as_str);
    let unit = match task {
        None => find(None).or_else(|| default.and_then(|d| find(Some(d)))),
        Some(name) => find(Some(name)).or_else(|| if default == Some(name) { find(None) } else { None }),
    }?;
    unit.get("unit")?.as_str().map(String::from)
}

/// A development build would start the installed vivo's job, not the build it is being tried with.
fn kickstart_allowed() -> bool {
    !cfg!(debug_assertions) || std::env::var_os("VIVO_TRAY_KICKSTART").is_some_and(|v| !v.is_empty())
}

/// Runs a launchd job now, unless it is already running.
fn kickstart(unit: &str) -> Result<(), String> {
    let uid = std::process::Command::new("/usr/bin/id").arg("-u").output().map_err(|e| e.to_string())?;
    let uid = String::from_utf8_lossy(&uid.stdout).trim().to_string();
    let output = std::process::Command::new("/bin/launchctl")
        .args(["kickstart", &format!("gui/{uid}/{unit}")])
        .stdin(Stdio::null())
        .output()
        .map_err(|e| e.to_string())?;
    if output.status.success() {
        return Ok(());
    }
    Err(String::from_utf8_lossy(&output.stderr).trim().to_string())
}

/// Starts a backup in the background and returns at once. No task means the default one.
/// A task with a schedule runs through its scheduled job; any other runs here, and needs Vivo itself to have
/// the folder access it asks for. Either way its output goes to vivo's log.
pub fn back_up(app: &AppHandle, task: Option<&str>) -> Result<(), String> {
    let latest = latest(app)?;
    if latest.as_ref().is_some_and(is_running) {
        return Err("A backup is already running.".to_string());
    }
    if let Some(name) = task {
        if !valid_task(latest.as_ref(), name) {
            return Err(format!("{name} is not one of your backup tasks."));
        }
    }

    if kickstart_allowed() {
        if let Some(unit) = latest.as_ref().and_then(|r| scheduled_unit(r, task)) {
            match kickstart(&unit) {
                Ok(()) => return Ok(()),
                // Not loaded, say: running it here is still better than not running it.
                Err(why) => eprintln!("could not start {unit} through launchd ({why}); running vivo directly"),
            }
        }
    }

    std::fs::create_dir_all(state_dir()).map_err(|e| format!("could not open the log: {e}"))?;
    let mut log = OpenOptions::new().create(true).append(true).open(log_path()).map_err(|e| format!("could not open the log: {e}"))?;
    let _ = writeln!(log, "--- started from Vivo ({}) ---", task.unwrap_or("default task"));
    let errors = log.try_clone().map_err(|e| e.to_string())?;

    let mut command = std::process::Command::new(vivo_bin()?);
    command.env("PATH", search_path()).stdin(Stdio::null()).stdout(log).stderr(errors).process_group(0);
    if let Some(name) = task {
        command.arg(name);
    }
    let mut child = command.spawn().map_err(|e| format!("could not run vivo: {e}"))?;
    // The backup outlives this call; wait for it only so that it does not linger as a zombie.
    std::thread::spawn(move || {
        let _ = child.wait();
    });
    Ok(())
}

#[tauri::command]
pub async fn get_status(app: AppHandle, full: bool) -> Result<Value, String> {
    if !full {
        if let Some(report) = app.state::<Latest>().0.lock().map_err(|e| e.to_string())?.clone() {
            return Ok(report);
        }
    }
    crate::watch::refresh(&app, full).await
}

/// When the snapshots of a task's local repository were taken, for the panel's history chart. Only a task
/// the last status listed may be asked for.
#[tauri::command]
pub async fn get_snapshots(app: AppHandle, task: String, remote: Option<bool>) -> Result<Value, String> {
    let known = latest(&app)?;
    if !valid_task(known.as_ref(), &task) {
        return Err(format!("{task} is not a task vivo knows."));
    }
    let mut command = Command::new(vivo_bin()?);
    command.args(["snapshots", "--json"]);
    // The off-site copies instead of the local repository; reading them goes over the network.
    if remote == Some(true) {
        command.arg("--remote");
    }
    command.args(["--", &task]).env("PATH", search_path());
    let output = finish(command, if remote == Some(true) { FULL } else { LIGHT }).await?;
    parse_output(&output.stdout, &output.stderr)
}

/// The last line anything printed: for `vivo verify` that is its verdict ("All 1 repository is verified.").
pub fn last_line(bytes: &[u8]) -> Option<String> {
    String::from_utf8_lossy(bytes).lines().map(str::trim).rfind(|l| !l.is_empty()).map(str::to_string)
}

/// Whether `url` is one of the off-site copies the last status listed for `task`, so only a remote the user
/// has can be checked and its address is never read as an option.
pub fn is_remote_of(report: Option<&Value>, task: &str, url: &str) -> bool {
    !url.starts_with('-')
        && report
            .and_then(|r| r.get("tasks")?.as_array())
            .and_then(|tasks| tasks.iter().find(|t| t.get("name").and_then(Value::as_str) == Some(task)))
            .and_then(|t| t.get("remotes")?.as_array())
            .is_some_and(|remotes| remotes.iter().any(|r| r.get("url").and_then(Value::as_str) == Some(url)))
}

/// Checks a task's repository with `vivo verify` and says what it found. Without `remote` it reads back a sample
/// of the local repository; with one it checks that off-site copy's structure and indexes only (`--quick`), which
/// downloads no data and so costs no transfer. Either way it takes a lock or reads a lot, so it never starts
/// while a backup runs.
#[tauri::command]
pub async fn verify_task(app: AppHandle, task: String, remote: Option<String>) -> Result<String, String> {
    let known = latest(&app)?;
    if known.as_ref().is_some_and(is_running) {
        return Err("A backup is running. Verify once it has finished.".to_string());
    }
    if !valid_task(known.as_ref(), &task) {
        return Err(format!("{task} is not one of your backup tasks."));
    }
    let mut command = Command::new(vivo_bin()?);
    command.arg("verify");
    if let Some(url) = &remote {
        if !is_remote_of(known.as_ref(), &task, url) {
            return Err(format!("{url} is not an off-site copy of {task}."));
        }
        command.args(["--from", url, "--quick"]);
    }
    command.args(["--", &task]).env("PATH", search_path());
    let output = finish(command, VERIFY).await?;
    if output.status.success() {
        return Ok(last_line(&output.stdout).unwrap_or_else(|| "Verified.".to_string()));
    }
    Err(last_line(&output.stderr).or_else(|| last_line(&output.stdout)).unwrap_or_else(|| "vivo could not verify the repository.".to_string()))
}

#[tauri::command]
pub fn run_task(app: AppHandle, task: Option<String>) -> Result<(), String> {
    back_up(&app, task.as_deref())
}

#[tauri::command]
pub fn open_log() -> Result<(), String> {
    let path = log_path();
    if !path.is_file() {
        return Err("There is no log yet: vivo writes one when a backup runs.".to_string());
    }
    std::process::Command::new("open").arg(path).status().map_err(|e| e.to_string())?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn a_report_is_accepted_whether_or_not_it_has_problems() {
        let report = json!({ "schema": 1, "ok": false, "problems": 2, "tasks": [] });
        assert_eq!(parse_output(report.to_string().as_bytes(), b""), Ok(report));
    }

    #[test]
    fn a_fatal_document_gives_vivos_own_words() {
        let out = br#"{"schema":1,"fatal":"could not read config '/x'"}"#;
        assert_eq!(parse_output(out, b""), Err("could not read config '/x'".to_string()));
    }

    #[test]
    fn a_newer_format_is_refused_rather_than_misread() {
        let err = parse_output(br#"{"schema":2}"#, b"").unwrap_err();
        assert!(err.contains("newer format"), "{err}");
        assert!(parse_output(br#"{"tasks":[]}"#, b"").is_err());
    }

    #[test]
    fn an_old_vivo_is_told_to_update() {
        let err = parse_output(b"", b"error: unexpected argument '--json' found\n\nUsage: vivo status").unwrap_err();
        assert!(err.contains("vivo update"), "{err}");
        assert!(parse_output(b"", b"").unwrap_err().contains("vivo update"));
    }

    #[test]
    fn another_failure_is_reported_by_its_last_line() {
        assert_eq!(parse_output(b"not json", b"warning: x\nerror: sops failed"), Err("error: sops failed".to_string()));
    }

    #[test]
    fn only_a_listed_task_may_run_and_never_one_that_looks_like_an_option() {
        let report = json!({ "tasks": [{ "name": "backup" }, { "name": "-x" }] });
        assert!(valid_task(Some(&report), "backup"));
        assert!(!valid_task(Some(&report), "nope"));
        assert!(!valid_task(Some(&report), "-x"));
        assert!(!valid_task(None, "backup"));
    }

    fn scheduled() -> Value {
        json!({
            "default_task": "backup",
            "schedules": [
                { "task": null, "backend": "launchd", "unit": "dev.vivo.backup" },
                { "task": "photos", "backend": "launchd", "unit": "dev.vivo.backup.photos" },
                { "task": "docs", "backend": "cron", "unit": null }
            ]
        })
    }

    #[test]
    fn a_task_with_a_schedule_runs_through_its_launchd_job() {
        let report = scheduled();
        assert_eq!(scheduled_unit(&report, Some("photos")).as_deref(), Some("dev.vivo.backup.photos"));
        assert_eq!(scheduled_unit(&report, None).as_deref(), Some("dev.vivo.backup"));
        // The default task is what the unnamed job runs.
        assert_eq!(scheduled_unit(&report, Some("backup")).as_deref(), Some("dev.vivo.backup"));
    }

    #[test]
    fn a_task_with_no_launchd_job_runs_directly() {
        let report = scheduled();
        assert_eq!(scheduled_unit(&report, Some("filecabinet")), None);
        assert_eq!(scheduled_unit(&report, Some("docs")), None, "cron is not launchd");
        assert_eq!(scheduled_unit(&json!({ "schedules": [] }), None), None);
        assert_eq!(scheduled_unit(&json!({}), None), None);
    }

    #[test]
    fn a_verification_is_summed_up_by_its_last_line() {
        assert_eq!(last_line(b"checking\nno errors were found\n\nAll 1 repository is verified.\n\n").as_deref(), Some("All 1 repository is verified."));
        assert_eq!(last_line(b"  \n"), None);
    }

    #[test]
    fn only_an_off_site_copy_the_task_has_can_be_checked() {
        let report = serde_json::json!({ "tasks": [
            { "name": "photos", "remotes": [{ "url": "b2:bucket:photos" }] },
            { "name": "other", "remotes": [{ "url": "rustfs:https://host/other" }] },
        ] });
        assert!(is_remote_of(Some(&report), "photos", "b2:bucket:photos"));
        assert!(!is_remote_of(Some(&report), "photos", "rustfs:https://host/other"));
        assert!(!is_remote_of(Some(&report), "photos", "--full"));
        assert!(!is_remote_of(None, "photos", "b2:bucket:photos"));
    }

    #[test]
    fn running_is_read_from_the_report() {
        assert!(is_running(&json!({ "running": [{ "pid": 1 }] })));
        assert!(!is_running(&json!({ "running": [] })));
        assert!(!is_running(&json!({})));
    }
}
