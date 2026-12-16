//! Looking inside a snapshot and restoring from it. The web view asks for a named action with plain values; every
//! rule about what may be restored where lives in `plan`, so a mistake in the page cannot widen it.
//!
//! The rules, in short:
//! - A whole snapshot goes only into a new or empty folder, never over the original files, and only after the
//!   task's name was typed. (A preview, which writes nothing, needs neither.)
//! - A file or folder may also go back to where it came from, but only with a stated rule for files that already
//!   exist there, and only after the page said it would change them.
//! - Nothing is restored while a backup runs.

use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::Mutex;
use std::time::Duration;

use serde::Deserialize;
use serde_json::{json, Value};
use tauri::{AppHandle, Manager};
use tokio::process::Command;

use crate::vivo::{finish, is_remote_of, is_running, last_line, latest, parse_output, search_path, valid_task, vivo_bin};

/// Reading a folder of a snapshot from an off-site copy can take a while.
const BROWSE: Duration = Duration::from_secs(90);
/// Working out the size of a snapshot reads all of its directory data.
const SIZE: Duration = Duration::from_secs(180);
/// A restore of everything can take hours.
const RESTORE: Duration = Duration::from_secs(8 * 3600);
/// More than this many things at once is a whole restore in disguise.
const MAX_PATHS: usize = 100;

/// The process group of the restore in progress, so that it can be stopped. `Some(0)` is a restore that has been
/// accepted and is not running yet, which is what stops a second one slipping in.
#[derive(Default)]
pub struct Restoring(pub Mutex<Option<u32>>);

/// Clears `Restoring` however the restore ends.
struct Done<'a>(&'a Mutex<Option<u32>>);
impl Drop for Done<'_> {
    fn drop(&mut self) {
        if let Ok(mut g) = self.0.lock() {
            *g = None;
        }
    }
}

async fn stop_group(group: u32) {
    if group > 0 {
        let _ = Command::new("/bin/kill").args(["-TERM", "--", &format!("-{group}")]).status().await;
    }
}

/// Where the last restore put things, so that "Show in Finder" opens only that.
#[derive(Default)]
pub struct Restored(pub Mutex<Option<PathBuf>>);

#[derive(Debug, Deserialize, PartialEq)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Destination {
    /// `~/vivo-restore/<task>/<snapshot>`, made fresh.
    New,
    /// A folder the person chose.
    Folder { path: String },
    /// Where the files came from.
    Original,
}

#[derive(Debug, Deserialize)]
pub struct Request {
    pub task: String,
    pub snapshot: String,
    /// An off-site copy's address; none means the local repository.
    pub from: Option<String>,
    /// What to restore, as paths inside the snapshot; none means all of it.
    #[serde(default)]
    pub paths: Vec<String>,
    pub destination: Destination,
    /// What to do with a file already there: always, if-changed, if-newer or never.
    pub overwrite: Option<String>,
    #[serde(default)]
    pub verify: bool,
    /// Report what would be restored and write nothing.
    #[serde(default)]
    pub dry_run: bool,
    /// The task's name for a whole snapshot, `original` for putting things back in place.
    pub confirm: Option<String>,
}

/// What `plan` decided: the arguments for `vivo restore`, where it writes, and what to show afterwards.
#[derive(Debug, PartialEq)]
pub struct Plan {
    pub args: Vec<String>,
    pub target: PathBuf,
    pub shown: PathBuf,
    pub whole: bool,
}

/// A path the way restic's `--include` reads it: its own wildcard characters stand for themselves.
pub fn escape_pattern(path: &str) -> String {
    let mut out = String::with_capacity(path.len());
    for c in path.chars() {
        if matches!(c, '*' | '?' | '[' | ']' | '\\') {
            out.push('\\');
        }
        out.push(c);
    }
    out
}

fn plain(text: &str) -> bool {
    !text.is_empty() && text.len() <= 4096 && !text.chars().any(char::is_control)
}

/// vivo expands `$NAME` and a leading `~` in `--target`, so a folder with either in it would land somewhere else.
fn expands(path: &str) -> bool {
    path.contains('$') || path.starts_with('~')
}

/// A folder with its `..` and links followed, so that the rules judge where files would really go. The part that
/// does not exist yet is kept as it is (and may not contain `..`).
pub fn resolve(path: &str) -> Result<PathBuf, String> {
    // `Path::components` drops a `.` in the middle, so look at the text itself.
    if path.split('/').any(|part| part == "." || part == "..") {
        return Err("A folder's address cannot contain . or .. parts.".to_string());
    }
    let path = Path::new(path);
    let mut existing = path;
    let mut rest = Vec::new();
    while !existing.exists() {
        rest.push(existing.file_name().ok_or("That is not a folder.")?);
        existing = existing.parent().ok_or("That is not a folder.")?;
    }
    let mut out = existing.canonicalize().map_err(|e| format!("could not look at that folder: {e}"))?;
    out.extend(rest.iter().rev());
    Ok(out)
}

/// The files a preview lists, from restic's `restored <path> with size <n>` lines. restic also names every folder
/// above them, which would read as if those were being replaced, so only files inside what was chosen count.
pub fn preview_files<'a>(lines: impl Iterator<Item = &'a str>, chosen: &[String]) -> Vec<String> {
    lines
        .filter_map(|l| l.strip_prefix("restored"))
        .filter_map(|l| l.trim().rsplit_once(" with size "))
        .map(|(path, _)| path.trim().to_string())
        .filter(|p| p.starts_with('/'))
        .filter(|p| chosen.is_empty() || chosen.iter().any(|c| p == c || p.starts_with(&format!("{}/", c.trim_end_matches('/')))))
        .collect()
}

/// A snapshot's id, as restic prints it: hex, and never the word `latest`, so the page restores what it showed.
fn valid_snapshot(id: &str) -> bool {
    (4..=64).contains(&id.len()) && id.chars().all(|c| c.is_ascii_hexdigit())
}

/// A folder to restore into that is not the whole disk or the home folder, which no restore should be aimed at.
fn sensible_folder(path: &Path, home: &Path) -> bool {
    path.is_absolute() && path != Path::new("/") && path != home && path.components().count() > 2
}

/// Turns a request into the command to run, or says why not. `taken` says whether a path already exists and
/// `empty` whether an existing folder has nothing in it.
pub fn plan(
    req: &Request,
    report: Option<&Value>,
    home: &Path,
    taken: &dyn Fn(&Path) -> bool,
    empty: &dyn Fn(&Path) -> bool,
) -> Result<Plan, String> {
    if !valid_task(report, &req.task) {
        return Err(format!("{} is not one of your backup tasks.", req.task));
    }
    if !valid_snapshot(&req.snapshot) {
        return Err("That is not a snapshot id.".to_string());
    }
    if let Some(url) = &req.from {
        if !is_remote_of(report, &req.task, url) {
            return Err(format!("{url} is not an off-site copy of {}.", req.task));
        }
    }
    if req.paths.len() > MAX_PATHS {
        return Err("Too many items at once. Restore the folder that holds them instead.".to_string());
    }
    if let Some(bad) = req.paths.iter().find(|p| !p.starts_with('/') || !plain(p)) {
        return Err(format!("{bad:?} is not a path inside a snapshot."));
    }
    if let Some(mode) = &req.overwrite {
        if !["always", "if-changed", "if-newer", "never"].contains(&mode.as_str()) {
            return Err(format!("{mode} is not a way to treat files that already exist."));
        }
    }
    let whole = req.paths.is_empty();

    let target = match &req.destination {
        Destination::New => {
            let base = home.join("vivo-restore").join(&req.task);
            let first = base.join(&req.snapshot);
            (1..100)
                .map(|n| if n == 1 { first.clone() } else { base.join(format!("{}-{n}", req.snapshot)) })
                .find(|p| !taken(p))
                .ok_or("There are too many earlier restores of this snapshot in ~/vivo-restore. Clear some out first.")?
        }
        Destination::Folder { path } => {
            if !plain(path) || expands(path) {
                return Err("That is not a folder vivo can restore into (its address cannot contain $ or start with ~).".to_string());
            }
            let folder = PathBuf::from(path.trim_end_matches('/'));
            if !sensible_folder(&folder, home) {
                return Err("Choose a folder of its own to restore into, not the whole disk or your home folder.".to_string());
            }
            // Writing into a folder that has things in it is only for single items, with a rule for clashes.
            if whole && taken(&folder) && !empty(&folder) && !req.dry_run {
                return Err("A whole snapshot is only restored into a new or empty folder, so that it cannot mix with files that are there.".to_string());
            }
            folder
        }
        Destination::Original => {
            if whole {
                return Err("A whole snapshot is never restored over the original folders from here. Restore it into a new folder, then move what you need.".to_string());
            }
            if req.overwrite.is_none() {
                return Err("Say what to do with files that are already there.".to_string());
            }
            PathBuf::from("/")
        }
    };

    if !req.dry_run {
        if whole {
            if req.confirm.as_deref() != Some(req.task.as_str()) {
                return Err(format!("To restore everything, type the task's name ({}) to confirm.", req.task));
            }
        } else if req.destination == Destination::Original && req.overwrite.as_deref() != Some("never") && req.confirm.as_deref() != Some("original") {
            return Err("Restoring over the original files has to be confirmed.".to_string());
        }
    }

    let mut args: Vec<String> = ["restore", "--snapshot", &req.snapshot, "--target"].map(String::from).into();
    args.push(target.to_string_lossy().into_owned());
    args.push("--from".to_string());
    args.push(req.from.clone().unwrap_or_else(|| "local".to_string()));
    for path in &req.paths {
        args.push("--path".to_string());
        args.push(escape_pattern(path));
    }
    if let Some(mode) = &req.overwrite {
        args.push("--overwrite".to_string());
        args.push(mode.clone());
    }
    if req.verify && !req.dry_run {
        args.push("--verify".to_string());
    }
    if req.dry_run {
        args.push("--dry-run".to_string());
    }
    args.push("--".to_string());
    args.push(req.task.clone());

    // What to open in Finder afterwards: the one item, or the folder everything went into.
    let shown = match req.paths.as_slice() {
        [one] => target.join(one.trim_start_matches('/')),
        _ => target.clone(),
    };
    Ok(Plan { args, target, shown, whole })
}

/// Free space where `path` is, or its nearest folder that exists.
fn free_bytes(path: &Path) -> Option<u64> {
    let mut at = path;
    while !at.exists() {
        at = at.parent()?;
    }
    let output = std::process::Command::new("/bin/df").args(["-k", "-P"]).arg(at).output().ok()?;
    let text = String::from_utf8_lossy(&output.stdout);
    let kib: u64 = text.lines().nth(1)?.split_whitespace().nth(3)?.parse().ok()?;
    Some(kib * 1024)
}

fn folder_is_empty(path: &Path) -> bool {
    std::fs::read_dir(path).is_ok_and(|mut d| d.next().is_none())
}

fn home() -> PathBuf {
    PathBuf::from(std::env::var("HOME").unwrap_or_default())
}

/// `vivo snapshots --json <flags>` for one of the task's repositories: its off-site copy `from`, or the local one.
async fn read_snapshot(report: Option<&Value>, task: &str, flags: &[&str], from: Option<&str>, limit: Duration) -> Result<Value, String> {
    let mut command = Command::new(vivo_bin()?);
    command.args(["snapshots", "--json"]).args(flags);
    if let Some(url) = from {
        if !is_remote_of(report, task, url) {
            return Err(format!("{url} is not an off-site copy of {task}."));
        }
        command.args(["--from", url]);
    }
    command.args(["--", task]).env("PATH", search_path());
    let output = finish(command, limit).await?;
    parse_output(&output.stdout, &output.stderr)
}

/// One folder of a snapshot: what is directly inside `dir`, folders first.
#[tauri::command]
pub async fn list_snapshot_files(app: AppHandle, task: String, snapshot: String, dir: String, from: Option<String>) -> Result<Value, String> {
    let report = latest(&app)?;
    if !valid_task(report.as_ref(), &task) || !valid_snapshot(&snapshot) || !dir.starts_with('/') || !plain(&dir) {
        return Err("That is not something that can be looked at.".to_string());
    }
    read_snapshot(report.as_ref(), &task, &["--list", &snapshot, "--dir", &dir], from.as_deref(), BROWSE).await
}

/// How much a whole snapshot takes to restore, and how much room there is where it would go.
#[tauri::command]
pub async fn restore_estimate(app: AppHandle, task: String, snapshot: String, from: Option<String>, folder: Option<String>) -> Result<Value, String> {
    let report = latest(&app)?;
    if !valid_task(report.as_ref(), &task) || !valid_snapshot(&snapshot) {
        return Err("That is not something that can be measured.".to_string());
    }
    let size = read_snapshot(report.as_ref(), &task, &["--size", &snapshot], from.as_deref(), SIZE).await?;
    let place = folder.filter(|f| plain(f)).map_or_else(|| home().join("vivo-restore"), PathBuf::from);
    Ok(json!({ "bytes": size.get("bytes"), "files": size.get("files"), "free": free_bytes(&place), "place": place.to_string_lossy() }))
}

/// Restores, or with `dry_run` says what it would restore. Resolves with what to tell the person.
#[tauri::command]
pub async fn restore_snapshot(app: AppHandle, request: Request) -> Result<Value, String> {
    let report = latest(&app)?;
    if report.as_ref().is_some_and(is_running) {
        return Err("A backup is running. Restore once it has finished.".to_string());
    }
    // Claim the one restore slot in the same step that checks it.
    let slot_state = app.state::<Restoring>();
    {
        let mut slot = slot_state.0.lock().map_err(|e| e.to_string())?;
        if slot.is_some() {
            return Err("A restore is already running.".to_string());
        }
        *slot = Some(0);
    }
    let _done = Done(&slot_state.0);
    let mut request = request;
    if let Destination::Folder { path } = &request.destination {
        request.destination = Destination::Folder { path: resolve(path.trim_end_matches('/'))?.to_string_lossy().into_owned() };
    }
    let plan = plan(&request, report.as_ref(), &home(), &|p| p.exists(), &folder_is_empty)?;

    let mut command = Command::new(vivo_bin()?);
    command.args(&plan.args).env("PATH", search_path());
    command.stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped()).process_group(0).kill_on_drop(true);
    let child = command.spawn().map_err(|e| format!("could not run vivo: {e}"))?;
    let group = child.id().unwrap_or(0);
    *app.state::<Restoring>().0.lock().map_err(|e| e.to_string())? = Some(group);
    let result = tokio::time::timeout(RESTORE, child.wait_with_output()).await;
    if result.is_err() {
        // Dropping the child only ends vivo; restic is in the same group and has to be stopped too.
        stop_group(group).await;
    }

    let output = result.map_err(|_| "The restore took too long and was stopped.".to_string())?.map_err(|e| format!("could not run vivo: {e}"))?;
    let said = String::from_utf8_lossy(&output.stdout);
    let errors = String::from_utf8_lossy(&output.stderr);
    if !output.status.success() {
        // A restore that was stopped is not an error to report.
        if std::os::unix::process::ExitStatusExt::signal(&output.status).is_some() {
            return Err("The restore was stopped.".to_string());
        }
        return Err(last_line(errors.as_bytes()).or_else(|| last_line(said.as_bytes())).unwrap_or_else(|| "vivo could not restore.".to_string()));
    }
    // restic's own lines can come on either stream.
    let mut lines = said.lines().chain(errors.lines());
    let mut summary = lines.clone().rfind(|l| l.starts_with("Summary:")).map(|l| l.trim_start_matches("Summary:").trim().to_string());
    let mut preview: Vec<String> = Vec::new();
    if request.dry_run {
        // restic's own count includes every folder above the files, so say what is really there.
        preview = preview_files(lines.by_ref(), &request.paths);
        summary = Some(match preview.len() {
            0 => "No files would be restored.".to_string(),
            1 => "1 file would be restored.".to_string(),
            n => format!("{n} files would be restored."),
        });
        preview.truncate(200);
    }
    if !request.dry_run {
        *app.state::<Restored>().0.lock().map_err(|e| e.to_string())? = Some(plan.shown.clone());
    }
    Ok(json!({
        "dry_run": request.dry_run,
        "whole": plan.whole,
        "target": plan.target.to_string_lossy(),
        "shown": plan.shown.to_string_lossy(),
        "summary": summary,
        "preview": preview,
    }))
}

/// Stops the restore in progress. What it already wrote stays where it is.
#[tauri::command]
pub async fn cancel_restore(app: AppHandle) -> Result<(), String> {
    let group = *app.state::<Restoring>().0.lock().map_err(|e| e.to_string())?;
    if let Some(group) = group {
        stop_group(group).await;
    }
    Ok(())
}

/// Shows what the last restore wrote in Finder.
#[tauri::command]
pub fn reveal_restored(app: AppHandle) -> Result<(), String> {
    let shown = app.state::<Restored>().0.lock().map_err(|e| e.to_string())?.clone().ok_or("Nothing has been restored yet.")?;
    let mut open = std::process::Command::new("/usr/bin/open");
    // An item that is not there (nothing matched) falls back to its folder.
    let mut at = shown.as_path();
    while !at.exists() {
        at = at.parent().ok_or("That folder is gone.")?;
    }
    if at.is_dir() { open.arg(at) } else { open.arg("-R").arg(at) };
    open.status().map_err(|e| e.to_string())?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn report() -> Value {
        json!({ "tasks": [{ "name": "photos", "remotes": [{ "url": "b2:bucket:photos" }] }] })
    }
    fn request(json: Value) -> Request {
        let mut base = json!({ "task": "photos", "snapshot": "2e0f7cd6", "destination": { "kind": "new" } });
        base.as_object_mut().unwrap().extend(json.as_object().unwrap().clone());
        serde_json::from_value(base).unwrap()
    }
    fn run(req: &Request) -> Result<Plan, String> {
        plan(req, Some(&report()), Path::new("/Users/me"), &|_| false, &|_| true)
    }

    #[test]
    fn wildcard_characters_in_a_name_stand_for_themselves() {
        assert_eq!(escape_pattern("/a/b[1]*.txt"), r"/a/b\[1\]\*.txt");
        assert_eq!(escape_pattern("/plain/file"), "/plain/file");
    }

    #[test]
    fn a_whole_snapshot_needs_the_task_name_typed() {
        assert!(run(&request(json!({}))).unwrap_err().contains("type the task's name"));
        assert!(run(&request(json!({ "confirm": "docs" }))).is_err());
        let plan = run(&request(json!({ "confirm": "photos" }))).unwrap();
        assert!(plan.whole);
        assert_eq!(plan.target, Path::new("/Users/me/vivo-restore/photos/2e0f7cd6"));
    }

    #[test]
    fn a_preview_writes_nothing_so_needs_no_confirmation() {
        let plan = run(&request(json!({ "dry_run": true, "verify": true }))).unwrap();
        assert!(plan.args.contains(&"--dry-run".to_string()));
        assert!(!plan.args.contains(&"--verify".to_string()), "restic refuses both");
    }

    #[test]
    fn a_whole_snapshot_never_goes_over_the_originals() {
        let req = request(json!({ "destination": { "kind": "original" }, "overwrite": "always", "confirm": "photos" }));
        assert!(run(&req).unwrap_err().contains("never restored over the original"));
    }

    #[test]
    fn a_whole_snapshot_needs_a_new_or_empty_folder() {
        let req = request(json!({ "destination": { "kind": "folder", "path": "/Users/me/Restored" }, "confirm": "photos" }));
        assert!(plan(&req, Some(&report()), Path::new("/Users/me"), &|_| true, &|_| false).unwrap_err().contains("new or empty"));
        assert!(plan(&req, Some(&report()), Path::new("/Users/me"), &|_| true, &|_| true).is_ok());
        for bad in ["/", "/Users/me", "/Users", "relative"] {
            let req = request(json!({ "destination": { "kind": "folder", "path": bad }, "confirm": "photos" }));
            assert!(run(&req).is_err(), "{bad}");
        }
    }

    #[test]
    fn an_earlier_restore_is_not_written_over() {
        let req = request(json!({ "confirm": "photos" }));
        let taken = |p: &Path| p == Path::new("/Users/me/vivo-restore/photos/2e0f7cd6");
        let plan = plan(&req, Some(&report()), Path::new("/Users/me"), &taken, &|_| true).unwrap();
        assert_eq!(plan.target, Path::new("/Users/me/vivo-restore/photos/2e0f7cd6-2"));
    }

    #[test]
    fn one_file_goes_to_a_new_folder_with_its_place_kept() {
        let plan = run(&request(json!({ "paths": ["/Users/me/Docs/a[1].txt"], "overwrite": "never", "verify": true }))).unwrap();
        assert_eq!(plan.shown, Path::new("/Users/me/vivo-restore/photos/2e0f7cd6/Users/me/Docs/a[1].txt"));
        assert_eq!(
            plan.args,
            ["restore", "--snapshot", "2e0f7cd6", "--target", "/Users/me/vivo-restore/photos/2e0f7cd6", "--from", "local", "--path", r"/Users/me/Docs/a\[1\].txt", "--overwrite", "never", "--verify", "--", "photos"]
        );
        assert!(!plan.whole);
    }

    #[test]
    fn putting_a_file_back_in_place_needs_a_rule_and_a_confirmation() {
        let base = json!({ "paths": ["/Users/me/a.txt"], "destination": { "kind": "original" } });
        let with = |extra: Value| {
            let mut v = base.clone();
            v.as_object_mut().unwrap().extend(extra.as_object().unwrap().clone());
            run(&request(v))
        };
        assert!(with(json!({})).is_err(), "no rule for files that exist");
        assert!(with(json!({ "overwrite": "always" })).unwrap_err().contains("confirmed"));
        assert!(with(json!({ "overwrite": "always", "confirm": "original" })).is_ok());
        // Keeping what is there cannot lose anything, so it needs no more than saying so.
        let keep = with(json!({ "overwrite": "never" })).unwrap();
        assert_eq!(keep.target, Path::new("/"));
        assert!(with(json!({ "overwrite": "sometimes", "confirm": "original" })).is_err());
    }

    #[test]
    fn a_folder_that_vivo_would_reinterpret_is_refused() {
        for bad in ["/Users/me/$HOME/x", "/Users/me/a$b", "~/x"] {
            let req = request(json!({ "destination": { "kind": "folder", "path": bad }, "confirm": "photos" }));
            assert!(run(&req).is_err(), "{bad}");
        }
    }

    #[test]
    fn dots_and_links_cannot_hide_where_a_folder_really_is() {
        assert!(resolve("/Users/me/../../x").is_err());
        assert!(resolve("/Users/./me").is_err());
        let base = std::env::temp_dir().join(format!("vivo-tray-resolve-{}", std::process::id()));
        std::fs::create_dir_all(&base).unwrap();
        let link = base.join("to-root");
        std::os::unix::fs::symlink("/", &link).unwrap();
        // A link to the whole disk resolves to it, which `plan` then refuses; a new folder beneath keeps its name.
        assert_eq!(resolve(link.to_str().unwrap()).unwrap(), Path::new("/"));
        assert_eq!(resolve(base.join("new/inner").to_str().unwrap()).unwrap(), base.canonicalize().unwrap().join("new/inner"));
        std::fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn a_preview_lists_the_files_and_not_the_folders_above_them() {
        let said = "restoring snapshot 8b1806de of [/d/src] at 2026\nrestored  /d/src/a.txt with size 4 B\nrestored  /d/src/dir/b.txt with size 6 B\nrestored  /d/src/dir\nrestored  /d/src\nrestored  /d\nSummary: Restored 5 / 2 files/dirs (10 B / 10 B) in 0:00";
        assert_eq!(preview_files(said.lines(), &["/d/src/a.txt".to_string()]), ["/d/src/a.txt"]);
        assert_eq!(preview_files(said.lines(), &["/d/src/dir".to_string()]), ["/d/src/dir/b.txt"]);
        assert_eq!(preview_files(said.lines(), &["/d/src/d".to_string()]), Vec::<String>::new());
        assert_eq!(preview_files(said.lines(), &[]), ["/d/src/a.txt", "/d/src/dir/b.txt"]);
    }

    #[test]
    fn only_what_the_task_has_can_be_restored() {
        assert!(run(&request(json!({ "task": "docs", "confirm": "docs" }))).is_err());
        assert!(run(&request(json!({ "snapshot": "latest", "confirm": "photos" }))).is_err());
        assert!(run(&request(json!({ "snapshot": "--help", "confirm": "photos" }))).is_err());
        assert!(run(&request(json!({ "from": "b2:other:bucket", "confirm": "photos" }))).is_err());
        assert!(run(&request(json!({ "from": "b2:bucket:photos", "confirm": "photos" }))).is_ok());
        assert!(run(&request(json!({ "paths": ["relative/path"] }))).is_err());
        assert!(run(&request(json!({ "paths": ["/ok\nnot"] }))).is_err());
    }
}
