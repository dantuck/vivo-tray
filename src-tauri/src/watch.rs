//! Keeps the status current: it is read again soon after vivo writes its state or a run starts or ends,
//! and every half hour regardless, since a backup also goes stale just by time passing.

use std::path::PathBuf;
use std::time::{Duration, Instant, SystemTime};

use serde_json::Value;
use tauri::{AppHandle, Emitter, Manager};

use crate::vivo::{self, Latest};
use crate::notify;

const POLL: Duration = Duration::from_secs(2);
const FULL_EVERY: Duration = Duration::from_secs(30 * 60);
/// After a failed read, try again sooner: vivo may just have been installed.
const RETRY_EVERY: Duration = Duration::from_secs(30);

/// One read at a time: a change that arrives meanwhile is picked up by the next poll.
static READING: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

/// Reads the status, remembers it, shows it on the icon and tells the panel.
pub async fn refresh(app: &AppHandle, full: bool) -> Result<Value, String> {
    let _one_at_a_time = READING.lock().await;
    match vivo::status(full).await {
        Ok(report) => {
            let previous = app.state::<Latest>().0.lock().ok().and_then(|mut latest| latest.replace(report.clone()));
            notify::apply(app, previous.as_ref(), &report);
            let _ = app.emit("status", &report);
            Ok(report)
        }
        Err(why) => {
            notify::unreadable(app, &why);
            let _ = app.emit("status-error", &why);
            Err(why)
        }
    }
}

/// What a change in vivo's state looks like from outside: the state file and the runs in progress.
fn signature() -> Vec<(PathBuf, SystemTime, u64)> {
    let dir = vivo::state_dir();
    let mut files = vec![dir.join("state.json")];
    if let Ok(entries) = std::fs::read_dir(dir.join("running")) {
        files.extend(entries.filter_map(Result::ok).map(|e| e.path()));
    }
    let mut found: Vec<_> = files
        .into_iter()
        .filter_map(|path| {
            let meta = std::fs::metadata(&path).ok()?;
            Some((path, meta.modified().ok()?, meta.len()))
        })
        .collect();
    found.sort();
    found
}

pub fn start(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        // A quick first look so the icon is right at once, then the full one.
        let _ = refresh(&app, false).await;
        let mut failed = refresh(&app, true).await.is_err();
        // A menu bar app that has a problem and no window looks like it did not start: say so once.
        if failed && crate::setup::first_failure(&app) {
            crate::panel::show(&app, None);
        }
        let mut last = signature();
        let mut changed = false;
        let mut since = Instant::now();
        let mut ticker = tokio::time::interval(POLL);
        loop {
            ticker.tick().await;
            let now = signature();
            if now != last {
                // Wait for it to settle: a run rewrites its files several times.
                last = now;
                changed = true;
                continue;
            }
            let due = since.elapsed() >= if failed { RETRY_EVERY } else { FULL_EVERY };
            if changed || due {
                changed = false;
                failed = refresh(&app, true).await.is_err();
                since = Instant::now();
            }
        }
    });
}
