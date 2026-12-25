use crate::error::IpcError;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::fs;
use std::io::{self, Write};
use std::path::{Path, PathBuf};

pub const VERSION: u64 = 1;
pub const MAX_RECENT_FILES: usize = 10;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Theme {
    System,
    Light,
    Dark,
}

/// `$XDG_CONFIG_HOME/nacho-viewer/config.json`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Config {
    pub version: u64,
    pub theme: Theme,
    pub default_zoom: u32,
    pub remote_images: bool,
    /// The sheet fills the window instead of keeping a book's line length.
    pub wide_sheet: bool,
    /// Settings › Style: the document's faces and spacing; an unknown one reads as Classic.
    pub style: String,
    /// Settings › Language: `auto` follows the system; the frontend knows the codes.
    pub language: String,
    pub recent_files: Vec<String>,
}

impl Default for Config {
    fn default() -> Self {
        Self {
            version: VERSION,
            theme: Theme::System,
            default_zoom: 100,
            remote_images: false,
            wide_sheet: false,
            style: "classic".into(),
            language: "auto".into(),
            recent_files: Vec::new(),
        }
    }
}

impl Config {
    pub fn normalized(mut self) -> Self {
        self.version = VERSION;
        self.default_zoom = self.default_zoom.clamp(50, 300);
        self.recent_files.truncate(MAX_RECENT_FILES);
        self
    }
}

#[derive(Debug, Serialize)]
pub struct UserCss {
    pub css: Option<String>,
}

/// The app's settings folder, `$XDG_CONFIG_HOME/nacho-viewer` (or the platform's equivalent).
/// Settings from before the rename are carried over on first use.
pub fn config_dir() -> Option<PathBuf> {
    let base = dirs::config_dir()?;
    Some(settings_dir(
        &base.join(OLD_DIR),
        &base.join("nacho-viewer"),
    ))
}

/// `new`, after carrying the old folder over. While that has failed, the old folder: its
/// settings still apply, rather than the defaults.
fn settings_dir(old: &Path, new: &Path) -> PathBuf {
    carry_over(old, new);
    if new.exists() || !old.is_dir() {
        new.to_path_buf()
    } else {
        old.to_path_buf()
    }
}

/// The settings folder's name before the app was renamed (D-32).
const OLD_DIR: &str = "glossmark";

/// Copies the settings and user.css from the folder used before the rename into `new`, once:
/// only while `new` does not exist. The old folder is left as it was. The files go to a staging
/// folder that becomes `new` only once every copy succeeded, so a failed copy (a full disk) is
/// retried next time instead of leaving a half-made folder whose defaults would undo the user's
/// settings.
fn carry_over(old: &Path, new: &Path) {
    if new.exists() || !old.is_dir() {
        return;
    }
    let staging = new.with_extension("migrating");
    let _ = fs::remove_dir_all(&staging);
    let copied = fs::create_dir_all(&staging).is_ok()
        && ["config.json", "user.css"].iter().all(|name| {
            let from = old.join(name);
            !from.is_file() || fs::copy(&from, staging.join(name)).is_ok()
        });
    if !copied || fs::rename(&staging, new).is_err() {
        let _ = fs::remove_dir_all(&staging);
    }
}

/// Reads the config. A missing or unreadable file gives the defaults and is left alone; a file
/// that is not JSON, or has no known version, is moved aside to a fresh backup first; a single
/// value that cannot be read costs only its own setting. A newer
/// version (an older build run once) keeps the settings this build knows and ignores the rest;
/// it is copied to `config.json.v<N>.bak` first, since saving from this build drops what it
/// cannot read.
pub fn load(path: &Path) -> Config {
    let Ok(text) = fs::read_to_string(path) else {
        return Config::default();
    };
    if let Some(version) = newer_version(&text) {
        // Reuse a backup that already holds this text; otherwise take the next free name.
        let mut names = (0..1000).map(|n| match n {
            0 => path.with_extension(format!("json.v{version}.bak")),
            n => path.with_extension(format!("json.v{version}.{n}.bak")),
        });
        let free = names.find(|p| match fs::read_to_string(p) {
            Ok(old) => old == text,
            Err(_) => fs::symlink_metadata(p).is_err(),
        });
        if let Some(bak) = free.filter(|p| !p.exists()) {
            let _ = fs::copy(path, bak);
        }
    }
    parse(&text).unwrap_or_else(|| {
        if let Some(bak) = free_backup(path) {
            let _ = fs::rename(path, bak);
        }
        Config::default()
    })
}

/// Whether the file at `path` was written by a newer version of the app. A missing file is not;
/// any other read error is passed on, so the file is not overwritten blind.
pub fn is_from_newer_version(path: &Path) -> Result<bool, IpcError> {
    match fs::read_to_string(path) {
        Ok(text) => Ok(newer_version(&text).is_some()),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(false),
        Err(e) => Err(IpcError::from_io(&e, path)),
    }
}

/// Saves unless the file on disk is from a newer version: that file is never overwritten, since
/// this build would drop the settings it cannot read. `Ok(false)` means nothing was written and
/// the change applies to this run only.
pub fn save_unless_newer(path: &Path, config: &Config) -> Result<bool, IpcError> {
    if is_from_newer_version(path)? {
        return Ok(false);
    }
    save(path, config).map(|()| true)
}

/// `config.json.bak`, or `config.json.1.bak`, `config.json.2.bak`, … if that is taken.
fn free_backup(path: &Path) -> Option<PathBuf> {
    (0..1000)
        .map(|n| match n {
            0 => path.with_extension("json.bak"),
            n => path.with_extension(format!("json.{n}.bak")),
        })
        .find(|p| fs::symlink_metadata(p).is_err())
}

fn newer_version(text: &str) -> Option<u64> {
    let value: Value = serde_json::from_str(text).ok()?;
    value.get("version")?.as_u64().filter(|v| *v > VERSION)
}

fn parse(text: &str) -> Option<Config> {
    let value: Value = serde_json::from_str(text).ok()?;
    let version = value.get("version")?.as_u64()?;
    if version < VERSION {
        return None;
    }
    // Each field this build knows is taken on its own, so one value it cannot read (a typo, or a
    // newer version's theme) costs only that setting.
    let mut merged = serde_json::to_value(Config::default()).ok()?;
    for (key, field) in value.as_object()? {
        if merged.get(key).is_none() {
            continue;
        }
        let mut trial = merged.clone();
        trial[key] = field.clone();
        if serde_json::from_value::<Config>(trial.clone()).is_ok() {
            merged = trial;
        }
    }
    serde_json::from_value::<Config>(merged)
        .ok()
        .map(Config::normalized)
}

pub fn save(path: &Path, config: &Config) -> Result<(), IpcError> {
    let io_err = |e: io::Error| IpcError::from_io(&e, path);
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir).map_err(io_err)?;
    }
    let tmp = path.with_extension("json.tmp");
    let text = serde_json::to_string_pretty(config).expect("config serialises");
    // On disk before the rename, so a crash leaves the old file or the new one, never an empty one.
    fs::File::create(&tmp)
        .and_then(|mut file| {
            file.write_all(text.as_bytes())?;
            file.sync_all()
        })
        .map_err(io_err)?;
    fs::rename(&tmp, path).map_err(io_err)
}

pub fn read_user_css(path: &Path) -> Result<UserCss, IpcError> {
    match fs::read(path) {
        Ok(bytes) => Ok(UserCss {
            css: Some(String::from_utf8_lossy(&bytes).into_owned()),
        }),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(UserCss { css: None }),
        Err(e) => Err(IpcError::from_io(&e, path)),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_config_remote_images_off_by_default() {
        assert!(!Config::default().remote_images);
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("config.json"), r#"{"version": 1}"#).unwrap();
        assert!(!load(&dir.path().join("config.json")).remote_images);
    }

    #[test]
    fn test_config_unknown_version_falls_back_to_defaults() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("config.json");

        assert_eq!(load(&path), Config::default());

        let texts = [r#"{"version": 0, "theme": "dark"}"#, "{not json", "{}"];
        for text in texts {
            fs::write(&path, text).unwrap();
            assert_eq!(load(&path), Config::default(), "{text}");
            assert!(!path.exists());
        }
        // Each bad file gets its own backup; none is overwritten.
        for (bak, text) in ["config.json.bak", "config.json.1.bak", "config.json.2.bak"]
            .iter()
            .zip(texts)
        {
            assert_eq!(fs::read_to_string(dir.path().join(bak)).unwrap(), text);
        }
    }

    #[test]
    fn test_one_bad_value_costs_only_that_setting() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("config.json");
        let text = r#"{"version": 1, "theme": "sepia", "defaultZoom": 150, "recentFiles": ["/r/a.md"], "language": 3}"#;
        fs::write(&path, text).unwrap();
        let config = load(&path);
        assert_eq!(config.theme, Theme::System);
        assert_eq!(config.language, "auto");
        assert_eq!(config.default_zoom, 150);
        assert_eq!(config.recent_files, ["/r/a.md"]);
        assert_eq!(fs::read_to_string(&path).unwrap(), text);
        assert!(!dir.path().join("config.json.bak").exists());
    }

    #[test]
    fn test_config_from_a_newer_version_keeps_known_settings() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("config.json");
        let text = r#"{"version": 2, "theme": "dark", "remoteImages": true, "newThing": 3}"#;
        fs::write(&path, text).unwrap();
        let config = load(&path);
        assert_eq!(config.theme, Theme::Dark);
        assert!(config.remote_images);
        assert_eq!(fs::read_to_string(&path).unwrap(), text);
        assert!(!dir.path().join("config.json.bak").exists());
        // Saving from this build drops `newThing`, so the newer file is kept aside, once.
        let bak = dir.path().join("config.json.v2.bak");
        assert_eq!(fs::read_to_string(&bak).unwrap(), text);
        save(&path, &config).unwrap();
        load(&path);
        assert_eq!(fs::read_to_string(&bak).unwrap(), text);
        // A different newer file gets its own backup; the same one is not copied again.
        let other = r#"{"version": 2, "theme": "light"}"#;
        fs::write(&path, other).unwrap();
        load(&path);
        load(&path);
        let bak1 = dir.path().join("config.json.v2.1.bak");
        assert_eq!(fs::read_to_string(&bak1).unwrap(), other);
        assert!(!dir.path().join("config.json.v2.2.bak").exists());

        // A value this build cannot read costs only that setting.
        fs::write(
            &path,
            r#"{"version": 2, "theme": "sepia", "remoteImages": true}"#,
        )
        .unwrap();
        let config = load(&path);
        assert_eq!(config.theme, Theme::System);
        assert!(config.remote_images);
        assert!(path.exists());
    }

    #[test]
    fn test_config_newer_version_is_never_overwritten() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("config.json");
        let text = r#"{"version": 2, "theme": "dark", "newThing": 3}"#;
        fs::write(&path, text).unwrap();
        assert!(is_from_newer_version(&path).unwrap());
        let config = Config {
            theme: Theme::Light,
            ..load(&path)
        };
        assert!(!save_unless_newer(&path, &config).unwrap());
        assert_eq!(fs::read_to_string(&path).unwrap(), text);
        assert!(!dir.path().join("config.json.bak").exists());

        // A current file, or none, is saved as usual.
        fs::write(&path, r#"{"version": 1}"#).unwrap();
        assert!(!is_from_newer_version(&path).unwrap());
        assert!(save_unless_newer(&path, &config).unwrap());
        assert_eq!(load(&path).theme, Theme::Light);
        // An unreadable file (here a directory) is an error, not permission to overwrite.
        let unreadable = dir.path().join("dir.json");
        fs::create_dir(&unreadable).unwrap();
        assert!(save_unless_newer(&unreadable, &config).is_err());
        assert!(unreadable.is_dir());
        let fresh = dir.path().join("new.json");
        assert!(save_unless_newer(&fresh, &config).unwrap());
    }

    #[test]
    fn test_config_falls_back_to_glossmark_folder() {
        let base = tempfile::tempdir().unwrap();
        let (old, new) = (base.path().join(OLD_DIR), base.path().join("nacho-viewer"));
        fs::create_dir(&old).unwrap();
        fs::write(
            old.join("config.json"),
            r#"{"version": 1, "theme": "dark"}"#,
        )
        .unwrap();
        fs::write(old.join("user.css"), "body { color: red }").unwrap();

        // Only the old folder: its settings and user.css are read through the new one.
        carry_over(&old, &new);
        assert_eq!(load(&new.join("config.json")).theme, Theme::Dark);
        assert_eq!(
            read_user_css(&new.join("user.css")).unwrap().css.as_deref(),
            Some("body { color: red }")
        );
        assert!(
            old.join("config.json").is_file(),
            "the old folder is left as it was"
        );

        // Both folders: the new one wins and is not overwritten.
        fs::write(
            new.join("config.json"),
            r#"{"version": 1, "theme": "light"}"#,
        )
        .unwrap();
        carry_over(&old, &new);
        assert_eq!(load(&new.join("config.json")).theme, Theme::Light);
    }

    #[test]
    fn test_config_failed_carry_over_is_retried() {
        let base = tempfile::tempdir().unwrap();
        let (old, new) = (base.path().join(OLD_DIR), base.path().join("nacho-viewer"));
        fs::create_dir(&old).unwrap();
        fs::write(
            old.join("config.json"),
            r#"{"version": 1, "theme": "dark", "remoteImages": false}"#,
        )
        .unwrap();

        // A file where the staging folder goes makes the copy fail: no half-made new folder,
        // and the old settings stay in force, remote images included.
        let blocker = new.with_extension("migrating");
        fs::write(&blocker, "").unwrap();
        let dir = settings_dir(&old, &new);
        assert!(!new.exists());
        assert!(!load(&dir.join("config.json")).remote_images);

        fs::remove_file(&blocker).unwrap();
        assert_eq!(settings_dir(&old, &new), new);
        assert_eq!(load(&new.join("config.json")).theme, Theme::Dark);
        assert!(!load(&new.join("config.json")).remote_images);
        assert!(!blocker.exists());
    }

    #[test]
    fn test_config_read_error_keeps_file() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("config.json");
        fs::create_dir(&path).unwrap(); // EISDIR on read
        assert_eq!(load(&path), Config::default());
        assert!(path.is_dir());
        assert!(!dir.path().join("config.json.bak").exists());
    }

    #[test]
    fn test_config_round_trips_and_normalises() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("nacho-viewer/config.json");
        let config = Config {
            theme: Theme::Dark,
            default_zoom: 1000,
            remote_images: false,
            recent_files: (0..12).map(|i| format!("/r/{i}.md")).collect(),
            ..Config::default()
        };
        save(&path, &config.clone().normalized()).unwrap();
        let loaded = load(&path);
        assert_eq!(loaded.default_zoom, 300);
        assert_eq!(loaded.recent_files.len(), MAX_RECENT_FILES);
        assert_eq!(loaded.theme, Theme::Dark);
        assert!(!loaded.remote_images);

        fs::write(&path, r#"{"version": 1, "theme": "light"}"#).unwrap();
        assert_eq!(load(&path).default_zoom, 100);
    }

    #[test]
    fn test_user_css_absent_is_null() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("user.css");
        assert_eq!(read_user_css(&path).unwrap().css, None);
        fs::write(&path, "body{}").unwrap();
        assert_eq!(read_user_css(&path).unwrap().css.as_deref(), Some("body{}"));
    }
}
