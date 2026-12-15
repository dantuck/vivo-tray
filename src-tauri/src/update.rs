//! Updates from the release feed (`latest.json`). Checking only reads it; nothing is installed until the panel asks.
//! A download is installed only if it is signed with the key matching `plugins.updater.pubkey`.
//!
//! The updater is configured only for release builds (`tauri.release.conf.json`, see docs/how-to/release-macos.md),
//! because the plugin refuses to start without a key. `enabled` says whether this build has it.

use std::path::Path;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_updater::{Update, UpdaterExt};

use crate::notify;

/// How often to look while the app just sits in the menu bar.
const EVERY: Duration = Duration::from_secs(6 * 60 * 60);

/// Present in the settings folder when automatic checks are turned off, so they are on unless someone says otherwise.
const OFF: &str = "no-update-check";

fn on_in(dir: &Path) -> bool {
    !dir.join(OFF).exists()
}

fn set_in(dir: &Path, on: bool) -> std::io::Result<()> {
    if !on {
        return std::fs::create_dir_all(dir).and_then(|()| std::fs::write(dir.join(OFF), ""));
    }
    match std::fs::remove_file(dir.join(OFF)) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e),
        _ => Ok(()),
    }
}

/// Whether Vivo looks for updates without being asked.
pub fn automatic(app: &AppHandle) -> bool {
    app.path().app_config_dir().map_or(true, |dir| on_in(&dir))
}

/// Turning checks on looks at once, rather than hours later.
pub fn set_automatic(app: &AppHandle, on: bool) -> Result<(), String> {
    let dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    set_in(&dir, on).map_err(|e| format!("could not save that: {e}"))?;
    if on {
        let app = app.clone();
        tauri::async_runtime::spawn(async move { look(&app).await });
    }
    Ok(())
}

/// Whether this build can update itself: it was built with the release configuration, which holds the key.
pub fn enabled(app: &AppHandle) -> bool {
    app.config().plugins.0.contains_key("updater")
}

/// The newer version on offer, if any. A development build must never replace itself with a release,
/// so it does not look: it only offers the version `VIVO_TRAY_FAKE_UPDATE` names, to try out the alerts.
async fn find(app: &AppHandle) -> Result<Option<Offer>, String> {
    if cfg!(debug_assertions) {
        return Ok(pretend(std::env::var("VIVO_TRAY_FAKE_UPDATE").ok()));
    }
    if !enabled(app) {
        return Ok(None);
    }
    Ok(published(app).await?.map(|update| Offer { version: update.version, notes: update.body }))
}

fn pretend(version: Option<String>) -> Option<Offer> {
    let notes = Some("### New\n- A pretend update, to try out the alerts.".into());
    version.filter(|v| !v.is_empty()).map(|version| Offer { version, notes })
}

async fn published(app: &AppHandle) -> Result<Option<Update>, String> {
    let failed = |e: tauri_plugin_updater::Error| format!("could not check for updates: {e}");
    app.updater().map_err(failed)?.check().await.map_err(failed)
}

/// Shows what was found on the icon and in its menu. `asked` means someone is waiting for an answer.
fn announce(app: &AppHandle, found: Option<&Offer>, asked: bool) {
    crate::panel::offer(app, found.map(|u| u.version.as_str()));
    match found {
        Some(update) => {
            // Both: asking must always answer, and an answer counts as having announced it.
            if notify::first_time(app, "announced", &update.version) || asked {
                let body = "Open Vivo from the menu bar to see what is new and install it.";
                notify::send(app, &format!("Vivo {} is available", update.version), body);
            }
        }
        None if asked => notify::send(app, "Vivo is up to date", &format!("You have version {}.", app.package_info().version)),
        None => {}
    }
}

/// A check nobody asked for.
async fn look(app: &AppHandle) {
    // Quiet on failure: being offline is not news.
    if let Ok(found) = find(app).await {
        announce(app, found.as_ref(), false);
        if found.is_some() {
            let _ = app.emit("update-found", ());
        }
    }
}

/// Looks shortly after launch and then now and again, so an update is noticed without opening the panel.
pub fn watch(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_secs(20)).await;
        loop {
            if automatic(&app) {
                look(&app).await;
            }
            tokio::time::sleep(EVERY).await;
        }
    });
}

#[derive(Serialize)]
pub struct Offer {
    version: String,
    /// The release notes in `latest.json`, as Markdown. Not covered by the signature, so treat them as untrusted.
    notes: Option<String>,
}

/// The newer version on offer, if any.
#[tauri::command]
pub async fn check_update(app: AppHandle, asked: bool) -> Result<Option<Offer>, String> {
    // An error, not "nothing new": the panel ignores it and keeps any offer it already has.
    if !asked && !automatic(&app) {
        return Err("automatic update checks are off".into());
    }
    if asked && !cfg!(debug_assertions) && !enabled(&app) {
        notify::send(&app, "Updates are not set up in this build", "This copy of Vivo was not built with an update key.");
        return Ok(None);
    }
    let found = find(&app).await.inspect_err(|e| {
        if asked {
            notify::send(&app, "Vivo could not check for updates", e);
        }
    })?;
    announce(&app, found.as_ref(), asked);
    Ok(found)
}

/// How long a download may go without a single byte arriving, or the install without finishing, before giving up.
const STALL: Duration = Duration::from_secs(60);

/// Hard cap on the whole download and install, however slowly it keeps trickling.
const ALL: Duration = Duration::from_secs(15 * 60);

#[derive(Clone, Serialize)]
struct Progress {
    downloaded: u64,
    /// Absent when the server does not say how big the download is.
    total: Option<u64>,
}

/// Whether a step that last made progress `idle` ago, `total` into the whole job, has taken too long.
fn overdue(idle: Duration, total: Duration) -> Option<&'static str> {
    if total > ALL {
        Some("took too long")
    } else if idle > STALL {
        Some("stalled")
    } else {
        None
    }
}

/// Downloads, verifies and installs the update, then restarts into it.
/// Reports `update-progress` as it goes, and gives up if the download stalls or drags on.
#[tauri::command]
pub async fn install_update(app: AppHandle) -> Result<(), String> {
    if cfg!(debug_assertions) {
        return Err("a development build cannot install updates".into());
    }
    let update = tokio::time::timeout(STALL, published(&app))
        .await
        .map_err(|_| "could not check for updates: no answer from the server".to_string())??;
    let update = update.ok_or("there is no update to install")?;

    let began = Instant::now();
    let last = Arc::new(AtomicU64::new(0));
    let (seen, done_at) = (last.clone(), last.clone());
    let (events, mut downloaded) = (app.clone(), 0u64);
    let mut percent = u64::MAX;
    let mut job = Box::pin(update.download_and_install(
        move |chunk, total| {
            downloaded += chunk as u64;
            seen.store(began.elapsed().as_millis() as u64, Ordering::Relaxed);
            // Only when the whole percent changes, so a fast download does not flood the panel.
            let now = total.map_or(downloaded / 65536, |t| downloaded * 100 / t.max(1));
            if now != percent {
                percent = now;
                let _ = events.emit("update-progress", Progress { downloaded, total });
            }
        },
        move || done_at.store(began.elapsed().as_millis() as u64, Ordering::Relaxed),
    ));
    let result = loop {
        match tokio::time::timeout(Duration::from_secs(5), &mut job).await {
            Ok(result) => break result.map_err(|e| format!("could not update: {e}")),
            Err(_) => {
                let idle = began.elapsed().saturating_sub(Duration::from_millis(last.load(Ordering::Relaxed)));
                if let Some(why) = overdue(idle, began.elapsed()) {
                    break Err(format!("the update {why}; check the connection and try again"));
                }
            }
        }
    };
    result?;
    app.restart()
}

#[cfg(test)]
mod tests {
    use std::time::Duration;

    use super::{on_in, overdue, set_in, ALL, STALL};

    #[test]
    fn automatic_checks_are_on_until_turned_off() {
        let dir = std::env::temp_dir().join(format!("vivo-tray-update-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        assert!(on_in(&dir));
        set_in(&dir, true).unwrap();
        set_in(&dir, false).unwrap();
        assert!(!on_in(&dir));
        set_in(&dir, true).unwrap();
        assert!(on_in(&dir));
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn a_download_gives_up_when_stalled_or_endless() {
        assert_eq!(overdue(Duration::from_secs(1), Duration::from_secs(30)), None);
        assert_eq!(overdue(STALL + Duration::from_secs(1), Duration::from_secs(90)), Some("stalled"));
        assert_eq!(overdue(Duration::ZERO, ALL + Duration::from_secs(1)), Some("took too long"));
    }
}
