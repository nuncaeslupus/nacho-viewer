use crate::config::{self, Config, UserCss};
use crate::document::{self, Document, Svg};
use crate::error::{ErrorKind, IpcError};
use crate::export;
use crate::external;
use crate::help;
use crate::image;
use crate::scope::{self, Scope, TabId};
use crate::updater;
use crate::watch::{self, Registry};
use notify_debouncer_mini::notify::{RecommendedWatcher, RecursiveMode};
use notify_debouncer_mini::Debouncer;
use serde::Serialize;
use std::ffi::OsStr;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard};
use tauri::http::Response;
use tauri::{AppHandle, Emitter, Manager, Runtime, State, WebviewWindow};
use tauri_plugin_dialog::{DialogExt, FilePath, MessageDialogButtons, MessageDialogKind};
use tauri_plugin_opener::OpenerExt;

pub struct AppState {
    scope: Mutex<Scope>,
    watched: Arc<Mutex<Registry>>,
    debouncer: Mutex<Debouncer<RecommendedWatcher>>,
    launch: Mutex<LaunchFiles>,
    /// The Export dialog's last answer: the only path `export_pdf` writes.
    export_path: Mutex<Option<PathBuf>>,
    /// The last PDF saved, so the next Export starts in its folder.
    last_export: Mutex<Option<PathBuf>>,
    config_dir: PathBuf,
    /// Settings changed while the config file is from a newer version: kept for this run only,
    /// since that file is never overwritten.
    session_config: Mutex<Option<Config>>,
}

/// Payload of the `open-files` event.
#[derive(Debug, Clone, Serialize)]
pub struct OpenFiles {
    pub paths: Vec<String>,
}

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

impl AppState {
    pub fn new<R: Runtime>(app: &AppHandle<R>) -> Result<Self, Box<dyn std::error::Error>> {
        let config_dir = config::config_dir().ok_or("no config folder")?;
        let watched = Arc::new(Mutex::new(Registry::default()));
        let handle = app.clone();
        let debouncer = watch::debouncer(watched.clone(), move |changed| {
            let _ = handle.emit("document-changed", changed);
        })?;

        let mut scope = Scope::guarded();
        for recent in config::load(&config_dir.join("config.json")).recent_files {
            scope.allow(Path::new(&recent));
        }
        Ok(Self {
            scope: Mutex::new(scope),
            watched,
            debouncer: Mutex::new(debouncer),
            launch: Mutex::new(LaunchFiles::default()),
            export_path: Mutex::new(None),
            last_export: Mutex::new(None),
            config_dir,
            session_config: Mutex::new(None),
        })
    }

    /// Brings opened files into scope and returns their canonical paths.
    pub fn open<P: AsRef<Path>>(&self, paths: impl IntoIterator<Item = P>) -> Vec<String> {
        open_in_scope(&mut lock(&self.scope), paths)
    }

    /// Dropped files: the `open-files` payload, if there is any file among them.
    pub fn dropped(&self, paths: &[PathBuf]) -> Option<OpenFiles> {
        dropped_files(&mut lock(&self.scope), paths)
    }

    /// The page loaded, at launch or again (a new language, remote images): it has no tabs yet.
    pub fn page_loaded(&self) {
        lock(&self.scope).close_all_tabs();
    }

    /// An `image:` protocol request; the scope lock covers only the check.
    pub fn image(&self, uri_path: &str) -> Response<Vec<u8>> {
        image::respond(|p| lock(&self.scope).check_image(p), uri_path)
    }

    /// Files from this launch's command line, held until the frontend asks for them.
    pub fn open_at_launch<S: AsRef<OsStr>>(&self, args: impl IntoIterator<Item = S>, cwd: &Path) {
        let paths = self.open(document::paths_from_args(args, cwd));
        lock(&self.launch).pending.extend(paths);
    }

    /// Files the OS hands over while running (macOS delivers Finder's Open and Open With as an
    /// Apple Event, not as arguments): the `open-files` payload, or `None` when they were held for
    /// the frontend's first `take_open_files`.
    pub fn opened(&self, urls: &[url::Url]) -> Option<OpenFiles> {
        let paths = self.open(paths_from_urls(urls));
        lock(&self.launch).route(paths)
    }

    /// The settings in force: this run's own, or those on disk.
    fn config(&self) -> Config {
        if let Some(config) = lock(&self.session_config).clone() {
            return config;
        }
        config::load(&self.config_path())
    }

    fn config_path(&self) -> PathBuf {
        self.config_dir.join("config.json")
    }
}

/// Files in `file:` URLs; other schemes and malformed URLs are skipped.
pub fn paths_from_urls(urls: &[url::Url]) -> Vec<PathBuf> {
    urls.iter().filter_map(|u| u.to_file_path().ok()).collect()
}

/// Files from before the frontend listens. An `open-files` event sent in that time would find no
/// listener, so they wait for `take_open_files`; once it has run, they are sent as events.
#[derive(Default)]
struct LaunchFiles {
    pending: Vec<String>,
    taken: bool,
}

impl LaunchFiles {
    fn route(&mut self, paths: Vec<String>) -> Option<OpenFiles> {
        if self.taken {
            return Some(OpenFiles { paths });
        }
        self.pending.extend(paths);
        None
    }

    fn take(&mut self) -> Vec<String> {
        self.taken = true;
        std::mem::take(&mut self.pending)
    }
}

/// The OS asked to open `urls` (macOS only): the same route as a second launch's arguments.
#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
pub fn open_from_os<R: Runtime>(app: &AppHandle<R>, urls: &[url::Url]) {
    let Some(state) = app.try_state::<AppState>() else {
        return;
    };
    if let Some(files) = state.opened(urls) {
        let _ = app.emit("open-files", files);
    }
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

/// A second launch forwards its arguments here (single instance).
pub fn open_from_second_instance<R: Runtime>(app: &AppHandle<R>, argv: Vec<String>, cwd: String) {
    let Some(state) = app.try_state::<AppState>() else {
        return;
    };
    let paths = state.open(document::paths_from_args(
        argv.iter().skip(1),
        Path::new(&cwd),
    ));
    let _ = app.emit("open-files", OpenFiles { paths });
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

// ponytail: `open-files` emitted during setup would arrive before the frontend listens, so the
// launch's own files are fetched once with this command instead.
#[tauri::command]
pub fn take_open_files(state: State<'_, AppState>) -> OpenFiles {
    OpenFiles {
        paths: lock(&state.launch).take(),
    }
}

/// Where Open and Export start: the folder of `near` if it still exists, else `home`. Left unset, GTK
/// starts in the process's working directory.
fn start_folder(near: Option<&Path>, home: Option<PathBuf>) -> Option<PathBuf> {
    near.and_then(Path::parent)
        .filter(|dir| dir.is_dir() && !scope::is_portal_path(dir))
        .map(Path::to_path_buf)
        .or(home)
}

/// File › Open. The native dialog runs here rather than in the frontend, so only files the user
/// picked enter the scope; the frontend holds no dialog permission. Cancelling gives no paths.
#[tauri::command]
pub async fn open_dialog<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, AppState>,
    near: Option<String>,
) -> Result<OpenFiles, IpcError> {
    let mut dialog = app
        .dialog()
        .file()
        .add_filter("Markdown", &scope::MARKDOWN_EXTENSIONS);
    if let Some(window) = app.get_webview_window("main") {
        dialog = dialog.set_parent(&window);
    }
    if let Some(dir) = start_folder(near.as_deref().map(Path::new), app.path().home_dir().ok()) {
        dialog = dialog.set_directory(dir);
    }
    let picked = dialog.blocking_pick_files().unwrap_or_default();
    Ok(picked_files(&mut lock(&state.scope), picked))
}

/// Whether any of these local images lies outside what the page may read, so it can offer to
/// open their folder. A missing image inside it is not blocked.
#[tauri::command]
pub fn images_blocked(paths: Vec<String>, state: State<'_, AppState>) -> bool {
    let scope = lock(&state.scope);
    paths.iter().any(|p| {
        let refused = scope.check_image(Path::new(p));
        // Another type of file, or a folder that is not there, is not a matter of access.
        refused.is_err()
            && image::media_type(Path::new(p)).is_some()
            && scope::resolve(Path::new(p)).is_some()
    })
}

/// The folder picker for a document's blocked images, starting above the document's own folder.
/// Like Open, it runs here, so only a folder the user picked is granted, and only until `tab`
/// closes. `false` on a cancel.
#[tauri::command]
pub async fn image_folder_dialog<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, AppState>,
    document: String,
    tab: TabId,
) -> Result<bool, IpcError> {
    let mut dialog = app.dialog().file();
    if let Some(window) = app.get_webview_window("main") {
        dialog = dialog.set_parent(&window);
    }
    let own = Path::new(&document).parent();
    if let Some(dir) = start_folder(own, app.path().home_dir().ok()) {
        dialog = dialog.set_directory(dir);
    }
    let picked = dialog
        .blocking_pick_folder()
        .and_then(|p| p.into_path().ok());
    Ok(picked.is_some_and(|dir| lock(&state.scope).allow_images(tab, &scope::host_path(&dir))))
}

/// File › Export. Like Open, the dialog runs here, so the frontend can write only where the
/// user chose. Cancelling gives `None`.
#[tauri::command]
pub async fn save_dialog<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, AppState>,
    name: String,
    near: Option<String>,
) -> Result<Option<String>, IpcError> {
    let mut dialog = app
        .dialog()
        .file()
        .add_filter("PDF", &["pdf"])
        .set_file_name(name);
    if let Some(window) = app.get_webview_window("main") {
        dialog = dialog.set_parent(&window);
    }
    // ponytail: remembered for this run only; the recent file's folder after a restart.
    let near = lock(&state.last_export).clone().or(near.map(PathBuf::from));
    if let Some(dir) = start_folder(near.as_deref(), app.path().home_dir().ok()) {
        dialog = dialog.set_directory(dir);
    }
    let typed = dialog.blocking_save_file().and_then(|p| p.into_path().ok());
    // GTK does not add the filter's extension, so `.pdf` is added here, after the dialog's own
    // overwrite check: an existing `name.pdf` has to be confirmed again.
    let picked = typed.and_then(|typed| {
        let full = export::with_pdf_extension(typed.clone());
        if export::needs_overwrite_confirmation(&typed, &full) {
            let mut ask = app
                .dialog()
                .message(format!("{} already exists. Replace it?", full.display()))
                .kind(MessageDialogKind::Warning)
                .buttons(MessageDialogButtons::OkCancelCustom(
                    "Replace".into(),
                    "Cancel".into(),
                ));
            if let Some(window) = app.get_webview_window("main") {
                ask = ask.parent(&window);
            }
            if !ask.blocking_show() {
                return None;
            }
        }
        Some(full)
    });
    let shown = picked.as_ref().map(|p| p.display().to_string());
    if picked.is_some() {
        lock(&state.last_export).clone_from(&picked);
    }
    *lock(&state.export_path) = picked;
    Ok(shown)
}

#[tauri::command]
pub async fn export_pdf<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, AppState>,
    path: String,
    marks: Vec<export::Mark>,
) -> Result<(), IpcError> {
    let path = export::target(lock(&state.export_path).take(), &path)?;
    let window = app
        .get_webview_window("main")
        .ok_or_else(|| IpcError::new(ErrorKind::Io, "no window to export"))?;
    print_to_pdf(window, path, marks).await
}

/// `export::print_to_pdf` off the async workers, since it waits for the webview.
async fn print_to_pdf<R: Runtime>(
    window: WebviewWindow<R>,
    path: PathBuf,
    marks: Vec<export::Mark>,
) -> Result<(), IpcError> {
    tauri::async_runtime::spawn_blocking(move || export::print_to_pdf(&window, &path, &marks))
        .await
        .map_err(|e| IpcError::new(ErrorKind::Io, e.to_string()))?
}

/// The print dialog's Preview: the same PDF as Export, in the app's cache folder, opened in the
/// system's viewer. Only the name's last component is used, so it cannot leave that folder.
/// Not the temp folder: under Flatpak and Snap it is private, and the host's viewer cannot open it.
#[tauri::command]
pub async fn preview_pdf<R: Runtime>(
    app: AppHandle<R>,
    name: String,
    marks: Vec<export::Mark>,
) -> Result<(), IpcError> {
    let io = |e: String| IpcError::new(ErrorKind::Io, e);
    let file = Path::new(&name)
        .file_name()
        .ok_or_else(|| io(format!("{name} is not a file name")))?;
    // One PDF per document name stays in the cache until the next launch (`clear_previews`).
    let dir = app.path().app_cache_dir().map_err(|e| io(e.to_string()))?;
    let dir = preview_dir(&dir);
    std::fs::create_dir_all(&dir).map_err(|e| io(e.to_string()))?;
    let path = export::with_pdf_extension(dir.join(file));
    let window = app
        .get_webview_window("main")
        .ok_or_else(|| io("no window to preview".into()))?;
    print_to_pdf(window, path.clone(), marks).await?;
    app.opener()
        .open_path(path.to_string_lossy(), None::<&str>)
        .map_err(|e| io(e.to_string()))
}

/// The folder previews live in, apart from anything else the cache folder holds, so
/// `clear_previews` can only reach previews.
pub fn preview_dir(cache: &Path) -> PathBuf {
    cache.join("previews")
}

/// Removes the previews a past run left in the cache folder: only top-level `.pdf` files, so
/// whatever else lives there is untouched. A file still open elsewhere (Windows) is skipped.
pub fn clear_previews(dir: &Path) {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        let is_pdf = path
            .extension()
            .is_some_and(|e| e.eq_ignore_ascii_case("pdf"));
        if is_pdf && entry.file_type().is_ok_and(|t| t.is_file()) {
            let _ = std::fs::remove_file(path);
        }
    }
}

/// File › Print through the same page setup as Export; `false` asks the frontend to print itself.
#[tauri::command]
pub async fn print_document<R: Runtime>(app: AppHandle<R>) -> Result<bool, IpcError> {
    let window = app
        .get_webview_window("main")
        .ok_or_else(|| IpcError::new(ErrorKind::Io, "no window to print"))?;
    // The dialog can stay open a long time: wait for it off the async workers.
    tauri::async_runtime::spawn_blocking(move || export::print_dialog(&window))
        .await
        .map_err(|e| IpcError::new(ErrorKind::Io, e.to_string()))?
}

/// Writes the guide, in the UI's `language`, to the app's data folder and brings it into scope.
#[tauri::command]
pub async fn help_file<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, AppState>,
    language: String,
) -> Result<String, IpcError> {
    let failed = |message: String| IpcError::new(ErrorKind::Io, message);
    let dir = app
        .path()
        .app_local_data_dir()
        .map_err(|e| failed(e.to_string()))?
        .join("help");
    let guide = help::write(&dir, &language).map_err(|e| IpcError::from_io(&e, &dir))?;
    state
        .open([guide])
        .pop()
        .ok_or_else(|| failed("the guide could not be opened".into()))
}

/// Called once after first paint; a newer version arrives as `update-available`.
#[tauri::command]
pub async fn check_update<R: Runtime>(app: AppHandle<R>) -> Result<(), IpcError> {
    updater::check(&app).await
}

/// More › Restart to update. Returns only on failure: on success the app restarts.
#[tauri::command]
pub async fn install_update<R: Runtime>(app: AppHandle<R>) -> Result<(), IpcError> {
    updater::install(&app).await
}

/// Brings files into `scope` and returns their canonical paths. A file that is not Markdown is
/// returned too, though the scope refused it: the page tells the user it cannot be opened.
fn open_in_scope<P: AsRef<Path>>(
    scope: &mut Scope,
    paths: impl IntoIterator<Item = P>,
) -> Vec<String> {
    paths
        .into_iter()
        .filter_map(|p| {
            let path = scope::host_path(p.as_ref());
            scope
                .allow(&path)
                .or_else(|| scope::resolve(&path).filter(|p| !p.is_dir()))
        })
        .map(|p| p.display().to_string())
        .collect()
}

/// The dialog's picks enter the scope before they are returned; non-file URLs are dropped.
fn picked_files(scope: &mut Scope, picked: Vec<FilePath>) -> OpenFiles {
    let paths = picked.into_iter().filter_map(|p| p.into_path().ok());
    OpenFiles {
        paths: open_in_scope(scope, paths),
    }
}

/// Only files are emitted, and nothing when there are none.
fn dropped_files(scope: &mut Scope, paths: &[PathBuf]) -> Option<OpenFiles> {
    let paths = open_in_scope(scope, paths);
    (!paths.is_empty()).then_some(OpenFiles { paths })
}

/// A new tab's token, which `read_document` takes and `close_tab` ends.
#[tauri::command]
pub fn open_tab(state: State<'_, AppState>) -> TabId {
    lock(&state.scope).open_tab()
}

/// The tab closed: its folder is no longer readable, unless another tab shows a document in it.
#[tauri::command]
pub fn close_tab(tab: TabId, state: State<'_, AppState>) {
    lock(&state.scope).close_tab(tab);
}

/// Reads a document into `tab`, whose folder grant moves to the document's folder. `load` numbers
/// the tab's loads, so one the tab has moved on from does not move the grant back.
#[tauri::command]
pub async fn read_document(
    path: String,
    tab: TabId,
    load: u64,
    state: State<'_, AppState>,
) -> Result<Document, IpcError> {
    // The scope lock covers only the check; the read itself runs without it.
    let path = {
        let mut scope = lock(&state.scope);
        readmit_recent(&mut scope, || state.config().recent_files, &path);
        scope.load_in_tab(tab, load, Path::new(&path))?
    };
    document::read_file(&path)
}

#[tauri::command]
pub async fn read_svg(path: String, state: State<'_, AppState>) -> Result<Svg, IpcError> {
    let path = lock(&state.scope).check_svg(Path::new(&path))?;
    document::read_svg_file(&path)
}

#[tauri::command]
pub fn watch(path: String, state: State<'_, AppState>) -> Result<(), IpcError> {
    let path = lock(&state.scope).check_document(Path::new(&path))?;
    let Some(folder) = lock(&state.watched).add(&path) else {
        return Ok(());
    };
    let result = lock(&state.debouncer)
        .watcher()
        .watch(&folder, RecursiveMode::NonRecursive);
    result.map_err(|e| {
        // The page never unwatches a failed watch, so its count ends here.
        lock(&state.watched).remove(&path);
        IpcError::new(ErrorKind::Io, format!("{}: {e}", folder.display()))
    })
}

#[tauri::command]
pub fn unwatch(path: String, state: State<'_, AppState>) {
    // The page passes the canonical path it was given; it is the registry key even when the
    // file and its folder are gone and `resolve` can no longer find them.
    let path = PathBuf::from(&path);
    let path = scope::resolve(&path).unwrap_or(path);
    let folder = lock(&state.watched).remove(&path);
    if let Some(folder) = folder {
        let _ = lock(&state.debouncer).watcher().unwatch(&folder);
    }
}

#[tauri::command]
pub fn get_config(state: State<'_, AppState>) -> Config {
    state.config()
}

/// Drops the recent files that were never opened. One already stored stays even when it does not
/// resolve now: its drive may be unplugged or its network share not mounted.
fn keep_recents(scope: &Scope, stored: &[String], recents: &mut Vec<String>) {
    recents.retain(|p| stored.contains(p) || scope.is_opened(Path::new(p)));
}

/// Gives a stored recent file that did not resolve at launch the access it would have had, now
/// that its folder is back.
fn readmit_recent(scope: &mut Scope, stored: impl FnOnce() -> Vec<String>, path: &str) {
    let refused = scope
        .check_document(Path::new(path))
        .is_err_and(|e| e.kind == ErrorKind::NotPermitted);
    if refused && stored().iter().any(|p| p == path) {
        scope.allow(Path::new(path));
    }
}

#[tauri::command]
pub fn set_config(mut config: Config, state: State<'_, AppState>) -> Result<(), IpcError> {
    // Recent files grant read access at the next launch, so only opened files may be stored.
    keep_recents(
        &lock(&state.scope),
        &state.config().recent_files,
        &mut config.recent_files,
    );
    let config = config.normalized();
    if config::save_unless_newer(&state.config_path(), &config)? {
        *lock(&state.session_config) = None;
    } else {
        *lock(&state.session_config) = Some(config);
    }
    Ok(())
}

#[tauri::command]
pub fn read_user_css(state: State<'_, AppState>) -> Result<UserCss, IpcError> {
    config::read_user_css(&state.config_dir.join("user.css"))
}

#[tauri::command]
pub fn open_external(url: String, app: AppHandle) -> Result<(), IpcError> {
    let url = external::check_url(&url)?;
    app.opener()
        .open_url(url.as_str(), None::<&str>)
        .map_err(|e| IpcError::new(ErrorKind::Io, e.to_string()))
}

/// Only an open document may be shown, so the page cannot probe other paths. The file
/// manager can be slow to answer, so the call waits off the main thread.
#[tauri::command]
pub async fn reveal_file(
    path: String,
    state: State<'_, AppState>,
    app: AppHandle,
) -> Result<(), IpcError> {
    let path = lock(&state.scope).check_document(Path::new(&path))?;
    let io = |e: String| IpcError::new(ErrorKind::Io, e);
    tauri::async_runtime::spawn_blocking(move || crate::reveal::reveal(&app, &path))
        .await
        .map_err(|e| io(e.to_string()))?
        .map_err(io)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn test_clear_previews_removes_only_top_level_pdfs() {
        let dir = tempfile::tempdir().unwrap();
        let d = dir.path();
        std::fs::create_dir_all(d.join("sub")).unwrap();
        for f in ["a.pdf", "B.PDF", "keep.txt", "sub/c.pdf"] {
            std::fs::write(d.join(f), "x").unwrap();
        }
        clear_previews(d);
        assert!(!d.join("a.pdf").exists() && !d.join("B.PDF").exists());
        assert!(d.join("keep.txt").exists() && d.join("sub/c.pdf").exists());
        clear_previews(&d.join("missing"));
    }

    #[test]
    fn test_previews_live_in_their_own_folder() {
        let cache = tempfile::tempdir().unwrap();
        let c = cache.path();
        let previews = preview_dir(c);
        std::fs::create_dir_all(&previews).unwrap();
        std::fs::write(previews.join("doc.pdf"), "x").unwrap();
        std::fs::write(c.join("other.dat"), "x").unwrap();
        clear_previews(&previews);
        assert!(!previews.join("doc.pdf").exists());
        assert!(c.join("other.dat").exists());
    }

    #[test]
    fn test_set_config_keeps_stored_recents_that_do_not_resolve() {
        let dir = tempfile::tempdir().unwrap();
        let dir = dunce::canonicalize(dir.path()).unwrap();
        let away = dir.join("usb/a.md").display().to_string();
        let never = dir.join("never.md").display().to_string();
        fs::write(&never, "# n").unwrap();
        let mut scope = Scope::default();

        let stored = vec![away.clone()];
        let mut recents = vec![away.clone(), never.clone()];
        keep_recents(&scope, &stored, &mut recents);
        assert_eq!(recents, stored);

        // Still away: not found. Back again: readable, as if it had been there at launch.
        let mut check = |path: &str| {
            readmit_recent(&mut scope, || stored.clone(), path);
            scope.check_document(Path::new(path))
        };
        assert_eq!(check(&away).unwrap_err().kind, ErrorKind::NotFound);
        fs::create_dir(dir.join("usb")).unwrap();
        fs::write(&away, "# a").unwrap();
        assert!(check(&away).is_ok());
        assert_eq!(check(&never).unwrap_err().kind, ErrorKind::NotPermitted);
    }

    #[test]
    fn test_opened_urls_become_paths_and_other_urls_are_skipped() {
        let dir = tempfile::tempdir().unwrap();
        let doc = dir.path().join("My Notes").join("a.md");
        let urls = [
            url::Url::from_file_path(&doc).unwrap(),
            "https://example.com/a.md".parse().unwrap(),
        ];
        assert!(urls[0].as_str().contains("My%20Notes"));
        assert_eq!(paths_from_urls(&urls), [doc]);
    }

    #[test]
    fn test_files_opened_by_the_os_wait_for_the_frontend_then_become_events() {
        let mut launch = LaunchFiles::default();
        // Before the frontend's first fetch an event would be lost, so the file is held.
        assert!(launch.route(vec!["/n/a.md".into()]).is_none());
        assert_eq!(launch.take(), ["/n/a.md"]);
        let sent = launch.route(vec!["/n/b.md".into()]).unwrap();
        assert_eq!(sent.paths, ["/n/b.md"]);
        assert!(launch.take().is_empty());
    }

    #[test]
    fn test_open_dialog_picks_enter_scope_before_return() {
        let dir = tempfile::tempdir().unwrap();
        // The app's paths are plain (no `\\?\` prefix on Windows), so are the expected ones.
        let dir = dunce::canonicalize(dir.path()).unwrap();
        let doc = dir.join("a.md");
        fs::write(&doc, "# a").unwrap();
        let mut scope = Scope::default();
        assert!(scope.check_document(&doc).is_err());

        let picked = vec![
            FilePath::Path(doc.clone()),
            FilePath::Url("https://a.org/x.md".parse().unwrap()),
            FilePath::Path(dir.clone()),
        ];
        let opened = picked_files(&mut scope, picked);
        assert_eq!(opened.paths, [doc.display().to_string()]);
        assert!(scope.is_opened(&doc));
        assert!(picked_files(&mut scope, Vec::new()).paths.is_empty());
    }

    #[test]
    fn test_start_folder_prefers_the_file_folder_then_home() {
        let dir = tempfile::tempdir().unwrap();
        let home = PathBuf::from("/home/someone");
        let doc = dir.path().join("a.md");
        assert_eq!(
            start_folder(Some(&doc), Some(home.clone())).as_deref(),
            Some(dir.path())
        );
        let gone = dir.path().join("gone/a.md");
        assert_eq!(
            start_folder(Some(&gone), Some(home.clone())),
            Some(home.clone())
        );
        assert_eq!(start_folder(None, Some(home.clone())), Some(home));
        assert_eq!(start_folder(None, None), None);
    }

    #[test]
    fn test_drop_emits_files_and_admits_only_markdown() {
        let dir = tempfile::tempdir().unwrap();
        // The app's paths are plain (no `\\?\` prefix on Windows), so are the expected ones.
        let dir = dunce::canonicalize(dir.path()).unwrap();
        let doc = dir.join("a.md");
        fs::write(&doc, "# a").unwrap();
        let mut scope = Scope::default();

        // A file that is not Markdown reaches the page, for its notice, but not the scope.
        let other = dir.join("b.txt");
        fs::write(&other, "b").unwrap();

        let dropped = [
            dir.clone(),
            PathBuf::from("rel.md"),
            doc.clone(),
            other.clone(),
        ];
        let event = dropped_files(&mut scope, &dropped).unwrap();
        assert_eq!(event.paths, [&doc, &other].map(|p| p.display().to_string()));
        assert!(scope.is_opened(&doc));
        assert!(!scope.is_opened(&other));
        assert!(dropped_files(&mut scope, std::slice::from_ref(&dir)).is_none());
    }
}
