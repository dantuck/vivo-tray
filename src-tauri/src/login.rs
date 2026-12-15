//! Start at login, as a launchd agent that names this app. macOS lists a login agent under whatever app it is
//! associated with; without one it shows the signing developer's name and a placeholder icon, so the agent
//! carries the app's bundle identifier and shows up as "Vivo" with its icon.

use std::fs;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};

/// The agent's label, and its file name. It is what the autostart plugin used, so an agent made by an older
/// version is the same file and is rewritten in place.
const LABEL: &str = "Vivo";
const BUNDLE_ID: &str = "dev.vivo.tray";

fn agents_dir() -> Result<PathBuf, String> {
    std::env::var_os("HOME").map(|h| PathBuf::from(h).join("Library/LaunchAgents")).ok_or_else(|| "there is no home folder".to_string())
}

fn escape(text: &str) -> String {
    text.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;")
}

/// The agent that starts the app at `exe` when the user logs in.
fn render(exe: &Path) -> String {
    format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n\
         <!DOCTYPE plist PUBLIC \"-//Apple//DTD PLIST 1.0//EN\" \"http://www.apple.com/DTDs/PropertyList-1.0.dtd\">\n\
         <plist version=\"1.0\">\n\
         <dict>\n\
         \t<key>Label</key>\n\t<string>{LABEL}</string>\n\
         \t<key>ProgramArguments</key>\n\t<array>\n\t\t<string>{}</string>\n\t</array>\n\
         \t<key>RunAtLoad</key>\n\t<true/>\n\
         \t<key>AssociatedBundleIdentifiers</key>\n\t<array>\n\t\t<string>{BUNDLE_ID}</string>\n\t</array>\n\
         </dict>\n\
         </plist>\n",
        escape(&exe.to_string_lossy())
    )
}

fn file_in(dir: &Path) -> PathBuf {
    dir.join(format!("{LABEL}.plist"))
}

fn is_enabled_in(dir: &Path) -> bool {
    file_in(dir).exists()
}

fn enable_in(dir: &Path, exe: &Path) -> Result<(), String> {
    fs::create_dir_all(dir).map_err(|e| format!("could not open {}: {e}", dir.display()))?;
    // Written beside the agent and moved into place, so launchd never reads half a file.
    let tmp = dir.join(format!(".{LABEL}.plist.tmp"));
    fs::write(&tmp, render(exe)).map_err(|e| format!("could not write the login agent: {e}"))?;
    fs::rename(&tmp, file_in(dir)).map_err(|e| format!("could not write the login agent: {e}"))
}

fn disable_in(dir: &Path) -> Result<(), String> {
    match fs::remove_file(file_in(dir)) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(()),
        Err(e) => Err(format!("could not remove the login agent: {e}")),
    }
}

/// Brings an agent that already exists up to date (an older version left one with no app named, or the app has
/// moved). One that does not exist is left alone: the user has not asked to start at login.
fn refresh_in(dir: &Path, exe: &Path) -> Result<bool, String> {
    if !is_enabled_in(dir) || fs::read_to_string(file_in(dir)).is_ok_and(|now| now == render(exe)) {
        return Ok(false);
    }
    enable_in(dir, exe).map(|()| true)
}

fn this_app() -> Result<PathBuf, String> {
    std::env::current_exe().map_err(|e| format!("could not find this app: {e}"))
}

pub fn is_enabled() -> bool {
    agents_dir().is_ok_and(|dir| is_enabled_in(&dir))
}

pub fn set_enabled(on: bool) -> Result<(), String> {
    let dir = agents_dir()?;
    if on { enable_in(&dir, &this_app()?) } else { disable_in(&dir) }
}

/// At start: fixes an agent made by an older version. A development build leaves the real one alone, since its
/// own path is a throwaway.
pub fn refresh() {
    if cfg!(debug_assertions) {
        return;
    }
    if let Err(e) = agents_dir().and_then(|dir| refresh_in(&dir, &this_app()?)) {
        eprintln!("could not update the login agent: {e}");
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const EXE: &str = "/Applications/Vivo.app/Contents/MacOS/vivo-tray";

    #[test]
    fn the_agent_starts_the_app_and_names_it() {
        let plist = render(Path::new(EXE));
        assert!(plist.contains(&format!("<string>{EXE}</string>")));
        assert!(plist.contains("<key>RunAtLoad</key>\n\t<true/>"));
        assert!(plist.contains("<key>AssociatedBundleIdentifiers</key>\n\t<array>\n\t\t<string>dev.vivo.tray</string>"));
    }

    #[test]
    fn a_path_with_markup_is_escaped() {
        assert!(render(Path::new("/Apps/A&B <1>/vivo")).contains("/Apps/A&amp;B &lt;1&gt;/vivo"));
    }

    #[test]
    fn turning_it_on_and_off_makes_and_removes_the_file() {
        let dir = tempfile::tempdir().unwrap();
        let agents = dir.path().join("Library/LaunchAgents");
        assert!(!is_enabled_in(&agents));
        enable_in(&agents, Path::new(EXE)).unwrap();
        assert!(is_enabled_in(&agents));
        assert_eq!(fs::read_to_string(agents.join("Vivo.plist")).unwrap(), render(Path::new(EXE)));
        disable_in(&agents).unwrap();
        assert!(!is_enabled_in(&agents));
        // Turning off what is already off is not an error.
        disable_in(&agents).unwrap();
    }

    #[test]
    fn an_old_agent_that_names_no_app_is_rewritten_and_an_absent_one_is_not_made() {
        let dir = tempfile::tempdir().unwrap();
        assert_eq!(refresh_in(dir.path(), Path::new(EXE)), Ok(false));
        assert!(!is_enabled_in(dir.path()));

        fs::write(file_in(dir.path()), "<plist><dict><key>AssociatedBundleIdentifiers</key><array></array></dict></plist>").unwrap();
        assert_eq!(refresh_in(dir.path(), Path::new(EXE)), Ok(true));
        assert!(fs::read_to_string(file_in(dir.path())).unwrap().contains("dev.vivo.tray"));
        // Already right: nothing to do.
        assert_eq!(refresh_in(dir.path(), Path::new(EXE)), Ok(false));
    }

    #[test]
    fn an_agent_that_points_at_a_moved_app_follows_it() {
        let dir = tempfile::tempdir().unwrap();
        enable_in(dir.path(), Path::new("/old/Vivo.app/Contents/MacOS/vivo-tray")).unwrap();
        assert_eq!(refresh_in(dir.path(), Path::new(EXE)), Ok(true));
        assert!(fs::read_to_string(file_in(dir.path())).unwrap().contains(EXE));
    }
}
