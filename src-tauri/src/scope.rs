use crate::error::IpcError;
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};

/// What the frontend may read: the files the user opened, and what lies under the folders of the
/// open tabs. A folder is readable exactly while a tab shows a document in it.
#[derive(Debug, Default)]
pub struct Scope {
    files: HashSet<PathBuf>,
    /// The open tabs by token. Tokens are never reused, so a late call for a closed tab finds
    /// nothing.
    tabs: HashMap<TabId, Tab>,
    last_tab: TabId,
    /// Extra broad folders beyond a filesystem root, e.g. the home folder and its parent.
    broad: Vec<PathBuf>,
}

/// The token of an open tab.
pub type TabId = u64;

#[derive(Debug, Default)]
struct Tab {
    /// The folder of the document the tab shows: the frontend may read images, SVGs and linked
    /// Markdown from it.
    folder: Option<PathBuf>,
    /// Folders the user picked for images that lie outside the document's own: images and SVGs
    /// only (D-35).
    image_folders: Vec<PathBuf>,
    /// The page's number for the newest load seen. Reads run concurrently, so an older one can
    /// arrive late; it must not take the tab back to the folder it left.
    load: u64,
}

impl Scope {
    /// A scope that treats the user's home folder (and the folder holding it) as too broad to
    /// grant recursively.
    pub fn guarded() -> Self {
        let home = dirs::home_dir().and_then(|h| resolve(&h));
        let broad = home
            .iter()
            .flat_map(|h| [Some(h.clone()), h.parent().map(Path::to_path_buf)])
            .flatten()
            .collect();
        Self {
            broad,
            ..Self::default()
        }
    }

    /// Makes a Markdown file the user opened, now or in an earlier run, readable as a document
    /// and returns its canonical path. Its folder stays closed until a tab loads the file
    /// (`load_in_tab`). Anything but a Markdown file is refused.
    pub fn allow(&mut self, path: &Path) -> Option<PathBuf> {
        let path = resolve(path).filter(|p| is_markdown(p) && !p.is_dir())?;
        self.files.insert(path.clone());
        Some(path)
    }

    /// A new tab, which grants nothing until it loads a document.
    pub fn open_tab(&mut self) -> TabId {
        self.last_tab += 1;
        self.tabs.insert(self.last_tab, Tab::default());
        self.last_tab
    }

    /// Checks `path` as `check_document` does and moves the tab's grant to its folder; a refused
    /// path leaves the tab without one. The document stays readable after the tab closes (as a
    /// recent file does), so going back or reopening it grants the folder again.
    pub fn load_in_tab(&mut self, id: TabId, load: u64, path: &Path) -> Result<PathBuf, IpcError> {
        let checked = self.check_document(path);
        let tab = self
            .tabs
            .get_mut(&id)
            .ok_or_else(|| IpcError::not_permitted(path))?;
        if load >= tab.load {
            tab.load = load;
            tab.folder = checked
                .as_ref()
                .ok()
                .and_then(|p| p.parent())
                .map(Path::to_path_buf);
        }
        let path = checked?;
        self.files.insert(path.clone());
        Ok(path)
    }

    /// Opens a folder the user picked to the tab's images and SVGs, until the tab closes. `false`
    /// when it is not a folder or the tab is gone.
    pub fn allow_images(&mut self, id: TabId, folder: &Path) -> bool {
        let folder = resolve(folder).filter(|p| p.is_dir());
        let (Some(folder), Some(tab)) = (folder, self.tabs.get_mut(&id)) else {
            return false;
        };
        tab.image_folders.push(folder);
        true
    }

    /// The tab's grants end with it.
    pub fn close_tab(&mut self, id: TabId) {
        self.tabs.remove(&id);
    }

    /// The page was loaded anew: the tabs of the one before are gone, and it could not close them.
    pub fn close_all_tabs(&mut self) {
        self.tabs.clear();
    }

    pub fn is_opened(&self, path: &Path) -> bool {
        resolve(path).is_some_and(|p| self.files.contains(&p))
    }

    /// The canonical path of a document the frontend may read, or `not_permitted`.
    pub fn check_document(&self, path: &Path) -> Result<PathBuf, IpcError> {
        // A relative path is never permitted; an absolute one that does not resolve has lost
        // its folder, which a recent file renamed away from is the common case of.
        let resolved = resolve(path).ok_or_else(|| match path.is_absolute() {
            true => IpcError::not_found(path),
            false => IpcError::not_permitted(path),
        })?;
        if self.files.contains(&resolved) || (is_markdown(&resolved) && self.in_folders(&resolved))
        {
            Ok(resolved)
        } else {
            Err(IpcError::not_permitted(path))
        }
    }

    /// The canonical path of an image (by extension) under an open tab's folder or one picked for
    /// its images, or `not_permitted`.
    pub fn check_image(&self, path: &Path) -> Result<PathBuf, IpcError> {
        resolve(path)
            .filter(|p| crate::image::media_type(p).is_some() && self.has_images(p))
            .ok_or_else(|| IpcError::not_permitted(path))
    }

    /// The canonical path of an SVG, by the same rule as `check_image`, or `not_permitted`.
    pub fn check_svg(&self, path: &Path) -> Result<PathBuf, IpcError> {
        resolve(path)
            .filter(|p| has_extension(p, &["svg"]) && self.has_images(p))
            .ok_or_else(|| IpcError::not_permitted(path))
    }

    fn in_folders(&self, path: &Path) -> bool {
        self.tabs
            .values()
            .filter_map(|t| t.folder.as_deref())
            .any(|folder| self.holds(folder, path))
    }

    fn has_images(&self, path: &Path) -> bool {
        self.in_folders(path)
            || self
                .tabs
                .values()
                .flat_map(|t| &t.image_folders)
                .any(|folder| self.holds(folder, path))
    }

    /// Whether a grant of `folder` covers `path`.
    fn holds(&self, folder: &Path, path: &Path) -> bool {
        if self.is_broad(folder) {
            path.parent() == Some(folder)
        } else {
            path != folder && path.starts_with(folder)
        }
    }

    /// Folders too broad to grant as a tree (a filesystem root, the home folder): only their
    /// direct children are readable, never what lies below.
    fn is_broad(&self, folder: &Path) -> bool {
        folder.parent().is_none() || self.broad.iter().any(|b| b == folder)
    }
}

/// Under Flatpak a file the desktop hands over arrives as `/run/flatpak/doc/<id>/<name>`, a
/// portal copy without its folder. Its real path, when the sandbox can read it (`home:ro`),
/// brings back the document's images, links and live reload, and the dialogs' start folder.
pub fn host_path(path: &Path) -> PathBuf {
    portal_doc_id(path)
        .and_then(portal_host_path)
        .filter(|real| real.exists())
        .unwrap_or_else(|| path.to_path_buf())
}

fn portal_doc_id(path: &Path) -> Option<&str> {
    path.strip_prefix(PORTAL_DOCS).ok()?.iter().next()?.to_str()
}

const PORTAL_DOCS: &str = "/run/flatpak/doc";

#[cfg(target_os = "linux")]
fn portal_host_path(id: &str) -> Option<PathBuf> {
    use gtk::gio;
    use gtk::glib::{prelude::ToVariant, VariantTy};
    use std::os::unix::ffi::OsStrExt;

    let bus = gio::bus_get_sync(gio::BusType::Session, gio::Cancellable::NONE).ok()?;
    let reply = bus
        .call_sync(
            Some("org.freedesktop.portal.Documents"),
            "/org/freedesktop/portal/documents",
            "org.freedesktop.portal.Documents",
            "GetHostPaths",
            Some(&(vec![id],).to_variant()),
            Some(VariantTy::new("(a{say})").ok()?),
            gio::DBusCallFlags::NONE,
            1000,
            gio::Cancellable::NONE,
        )
        .ok()?;
    let (paths,): (std::collections::HashMap<String, Vec<u8>>,) = reply.get()?;
    // A bytestring: the path with a trailing NUL.
    let bytes = paths.get(id)?;
    let bytes = bytes.strip_suffix(&[0]).unwrap_or(bytes);
    Some(PathBuf::from(std::ffi::OsStr::from_bytes(bytes)))
}

#[cfg(not(target_os = "linux"))]
fn portal_host_path(_: &str) -> Option<PathBuf> {
    None
}

/// The host cannot see a portal folder, so a dialog must not start in one.
pub fn is_portal_path(path: &Path) -> bool {
    path.starts_with(PORTAL_DOCS)
}

/// The canonical form of an absolute path, with `..` and symlinks resolved, and on Windows
/// without the `\\?\` prefix where the plain form means the same file. A missing file
/// resolves through its parent folder, so it can still be in scope (and then `not_found`).
pub fn resolve(path: &Path) -> Option<PathBuf> {
    if !path.is_absolute() {
        return None;
    }
    dunce::canonicalize(path).ok().or_else(|| {
        let parent = dunce::canonicalize(path.parent()?).ok()?;
        Some(parent.join(path.file_name()?))
    })
}

pub const MARKDOWN_EXTENSIONS: [&str; 2] = ["md", "markdown"];

fn is_markdown(path: &Path) -> bool {
    has_extension(path, &MARKDOWN_EXTENSIONS)
}

fn has_extension(path: &Path, extensions: &[&str]) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| extensions.iter().any(|x| e.eq_ignore_ascii_case(x)))
}

#[cfg(test)]
/// Opens `path` as the user does and loads it in a new tab.
pub fn open(scope: &mut Scope, path: &Path) -> TabId {
    scope.allow(path).unwrap();
    let tab = scope.open_tab();
    scope.load_in_tab(tab, 1, path).unwrap();
    tab
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::document::{read_document, read_svg, MAX_SVG_BYTES};
    use crate::error::ErrorKind;
    use std::fs;

    /// A small deterministic generator (SplitMix64), so a failing sequence can be replayed.
    struct Rng(u64);

    impl Rng {
        fn below(&mut self, n: usize) -> usize {
            self.0 = self.0.wrapping_add(0x9e37_79b9_7f4a_7c15);
            let mut z = self.0;
            z = (z ^ (z >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
            z = (z ^ (z >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
            ((z ^ (z >> 31)) % n as u64) as usize
        }
    }

    #[test]
    fn test_grants_match_open_tabs() {
        let root = tempfile::tempdir().unwrap();
        let root = dunce::canonicalize(root.path()).unwrap();
        let folders: Vec<PathBuf> = (0..4).map(|i| root.join(format!("f{i}"))).collect();
        for folder in &folders {
            fs::create_dir(folder).unwrap();
            for name in ["a.md", "b.md", "pic.png", "data.txt"] {
                fs::write(folder.join(name), "x").unwrap();
            }
        }
        let outside = root.join("never-opened.md");
        fs::write(&outside, "x").unwrap();

        for seed in 0..200 {
            let mut rng = Rng(seed);
            let mut scope = Scope::default();
            let mut registry = crate::watch::Registry::default();
            // The model: each open tab, its newest load, the folder it should grant and the ones
            // picked for its images.
            let mut tabs: Vec<(TabId, u64, Option<usize>, Vec<usize>)> = Vec::new();
            for step in 0..60 {
                let f = rng.below(folders.len());
                let doc = folders[f].join(["a.md", "b.md"][rng.below(2)]);
                let pick = (!tabs.is_empty()).then(|| rng.below(tabs.len().max(1)));
                match (rng.below(10), pick) {
                    // Opened by the user, with no tab yet, or never one.
                    (0, _) => assert!(scope.allow(&doc).is_some()),
                    (1, _) => assert!(scope.allow(&folders[f].join("data.txt")).is_none()),
                    (2, _) => tabs.push((scope.open_tab(), 0, None, Vec::new())),
                    (3 | 4, Some(t)) => {
                        scope.allow(&doc);
                        let (id, load, folder, _) = &mut tabs[t];
                        *load += 1;
                        scope.load_in_tab(*id, *load, &doc).unwrap();
                        *folder = Some(f);
                    }
                    // A load the tab has moved on from arrives late.
                    (5, Some(t)) if tabs[t].1 > 0 => {
                        let _ = scope.load_in_tab(tabs[t].0, tabs[t].1 - 1, &doc);
                    }
                    (6, Some(t)) => {
                        let (id, load, folder, _) = &mut tabs[t];
                        *load += 1;
                        assert!(scope.load_in_tab(*id, *load, &outside).is_err());
                        *folder = None;
                    }
                    // A watch that fails is counted, then dropped, and leaves the grants alone.
                    (7, _) => {
                        registry.add(&doc);
                        registry.remove(&doc);
                    }
                    (8, Some(t)) => {
                        let (id, load, ..) = tabs.swap_remove(t);
                        scope.close_tab(id);
                        // Its read was still in flight.
                        assert!(scope.load_in_tab(id, load + 1, &doc).is_err());
                        assert!(!scope.allow_images(id, &folders[f]));
                    }
                    (9, Some(t)) => {
                        assert!(scope.allow_images(tabs[t].0, &folders[f]));
                        tabs[t].3.push(f);
                    }
                    _ => {}
                }
                for (i, folder) in folders.iter().enumerate() {
                    assert_eq!(
                        scope.check_image(&folder.join("pic.png")).is_ok(),
                        tabs.iter()
                            .any(|(_, _, granted, picked)| *granted == Some(i)
                                || picked.contains(&i)),
                        "seed {seed}, step {step}, folder {i}: {tabs:?}"
                    );
                }
            }
            scope.close_all_tabs();
            for folder in &folders {
                assert!(scope.check_image(&folder.join("pic.png")).is_err());
            }
        }
    }

    #[test]
    fn test_resolve_gives_plain_paths_the_page_can_join() {
        // On Windows `fs::canonicalize` gives `\\?\C:\…`, which the page turns into `//?/C:/…`
        // when it resolves an image beside the document.
        let root = tempfile::tempdir().unwrap();
        let doc = root.path().join("a.md");
        fs::write(&doc, "# a").unwrap();
        for path in [doc.clone(), root.path().join("missing.md")] {
            let resolved = resolve(&path).unwrap();
            assert!(
                !resolved.to_string_lossy().starts_with(r"\\?\"),
                "{resolved:?}"
            );
        }
    }

    #[test]
    fn test_check_document_missing_folder_not_found() {
        let root = tempfile::tempdir().unwrap();
        let gone = root.path().join("renamed-away/readme.md");
        let err = Scope::default().check_document(&gone).unwrap_err();
        assert_eq!(err.kind, ErrorKind::NotFound);
        assert!(err.message.contains("moved or renamed"), "{}", err.message);
        let err = Scope::default()
            .check_document(Path::new("readme.md"))
            .unwrap_err();
        assert_eq!(err.kind, ErrorKind::NotPermitted);
    }

    #[test]
    fn test_recent_file_grants_no_folder_until_opened() {
        let root = tempfile::tempdir().unwrap();
        let notes = dunce::canonicalize(root.path()).unwrap().join("notes");
        fs::create_dir_all(&notes).unwrap();
        fs::write(notes.join("readme.md"), "# hi").unwrap();
        fs::write(notes.join("pic.png"), "x").unwrap();
        fs::write(notes.join("other.md"), "# o").unwrap();

        let mut scope = Scope::default();
        scope.allow(&notes.join("readme.md")).unwrap();
        assert!(scope.check_document(&notes.join("readme.md")).is_ok());
        assert!(scope.check_image(&notes.join("pic.png")).is_err());
        assert!(scope.check_document(&notes.join("other.md")).is_err());

        open(&mut scope, &notes.join("readme.md"));
        assert!(scope.check_image(&notes.join("pic.png")).is_ok());
    }

    #[test]
    fn test_revoked_folder_is_closed_until_a_document_is_opened_again() {
        let root = tempfile::tempdir().unwrap();
        let notes = dunce::canonicalize(root.path()).unwrap().join("notes");
        fs::create_dir_all(&notes).unwrap();
        fs::write(notes.join("readme.md"), "# hi").unwrap();
        fs::write(notes.join("pic.png"), "x").unwrap();

        let mut scope = Scope::default();
        let tab = open(&mut scope, &notes.join("readme.md"));
        scope.close_tab(tab);
        assert!(scope.check_image(&notes.join("pic.png")).is_err());
        assert!(scope.check_document(&notes.join("readme.md")).is_ok());
        open(&mut scope, &notes.join("readme.md"));
        assert!(scope.check_image(&notes.join("pic.png")).is_ok());
    }

    #[test]
    fn test_linked_document_stays_readable_after_the_outer_folder_is_revoked() {
        let root = tempfile::tempdir().unwrap();
        let notes = dunce::canonicalize(root.path()).unwrap().join("notes");
        fs::create_dir_all(notes.join("sub")).unwrap();
        fs::write(notes.join("a.md"), "# a").unwrap();
        fs::write(notes.join("sub/b.md"), "# b").unwrap();
        fs::write(notes.join("sub/pic.png"), "x").unwrap();

        let mut scope = Scope::default();
        let tab = open(&mut scope, &notes.join("a.md"));
        // `b.md` is reached through a link: the folder grant admits it, and loading it records it.
        let linked = scope.load_in_tab(tab, 2, &notes.join("sub/b.md")).unwrap();
        assert!(!scope.in_folders(&notes.join("a.md")));
        assert!(scope.check_document(&linked).is_ok());
        assert!(scope.check_image(&notes.join("sub/pic.png")).is_ok());
    }

    #[test]
    fn test_folder_picked_for_images_opens_only_images_until_the_tab_closes() {
        let root = tempfile::tempdir().unwrap();
        let root = dunce::canonicalize(root.path()).unwrap();
        for dir in ["docs/guide", "docs/images/deep", "home/deep"] {
            fs::create_dir_all(root.join(dir)).unwrap();
        }
        let page = root.join("docs/guide/page.md");
        fs::write(&page, "![](../images/x.png)").unwrap();
        let picture = root.join("docs/images/deep/x.png");

        let mut scope = Scope {
            broad: vec![root.join("home")],
            ..Scope::default()
        };
        let tab = open(&mut scope, &page);
        assert!(scope.check_image(&picture).is_err());
        assert!(!scope.allow_images(tab, &page));
        assert!(scope.allow_images(tab, &root.join("docs/images")));
        // A reload keeps what the user picked.
        scope.load_in_tab(tab, 2, &page).unwrap();
        assert!(scope.check_image(&picture).is_ok());
        assert!(scope.check_svg(&picture.with_extension("svg")).is_ok());
        assert!(scope.check_document(&picture.with_extension("md")).is_err());
        assert!(scope.check_image(&root.join("docs/other.png")).is_err());

        // The home folder is still never granted as a tree.
        assert!(scope.allow_images(tab, &root.join("home")));
        assert!(scope.check_image(&root.join("home/a.png")).is_ok());
        assert!(scope.check_image(&root.join("home/deep/a.png")).is_err());

        scope.close_tab(tab);
        assert!(scope.check_image(&picture).is_err());
        assert!(!scope.allow_images(tab, &root.join("docs/images")));
    }

    #[test]
    fn test_broad_folder_is_not_granted_recursively() {
        let root = tempfile::tempdir().unwrap();
        let home = dunce::canonicalize(root.path()).unwrap();
        fs::create_dir_all(home.join("deep/er")).unwrap();
        fs::write(home.join("notes.md"), "# n").unwrap();
        fs::write(home.join("pic.png"), "x").unwrap();
        fs::write(home.join("deep/er/secret.png"), "x").unwrap();

        let mut scope = Scope {
            broad: vec![home.clone()],
            ..Scope::default()
        };
        open(&mut scope, &home.join("notes.md"));
        assert!(scope.check_image(&home.join("pic.png")).is_ok());
        assert!(scope.check_image(&home.join("deep/er/secret.png")).is_err());
    }

    #[test]
    fn test_read_document_outside_scope_not_permitted() {
        let root = tempfile::tempdir().unwrap();
        let root = dunce::canonicalize(root.path()).unwrap();
        let notes = root.join("notes");
        let secret = root.join("secret");
        fs::create_dir_all(notes.join("sub")).unwrap();
        fs::create_dir_all(&secret).unwrap();
        for p in [
            notes.join("readme.md"),
            notes.join("other.md"),
            notes.join("sub/deep.md"),
            notes.join("id_rsa"),
            secret.join("diary.md"),
        ] {
            fs::write(p, "# hi").unwrap();
        }

        let mut scope = Scope::default();
        open(&mut scope, &notes.join("readme.md"));

        for ok in ["readme.md", "other.md", "sub/deep.md"] {
            assert!(read_document(&scope, &notes.join(ok)).is_ok(), "{ok}");
        }
        assert_eq!(
            read_document(&scope, &notes.join("missing.md"))
                .unwrap_err()
                .kind,
            ErrorKind::NotFound
        );

        let mut denied = vec![
            secret.join("diary.md"),
            secret.join("missing.md"),
            notes.join("id_rsa"),
            notes.join("../secret/diary.md"),
            notes.join("sub/../../secret/diary.md"),
            PathBuf::from("notes/readme.md"),
            notes.clone(),
        ];
        #[cfg(unix)]
        {
            std::os::unix::fs::symlink(secret.join("diary.md"), notes.join("link.md")).unwrap();
            std::os::unix::fs::symlink(&secret, notes.join("linkdir")).unwrap();
            denied.push(notes.join("link.md"));
            denied.push(notes.join("linkdir/diary.md"));
        }
        let allowed: Vec<_> = denied
            .iter()
            .filter(|p| !matches!(read_document(&scope, p), Err(e) if e.kind == ErrorKind::NotPermitted))
            .collect();
        assert!(
            allowed.is_empty(),
            "out_of_scope_reads_allowed: {allowed:?}"
        );
    }

    #[test]
    fn test_read_svg_scoped_capped_regular_files_only() {
        let root = tempfile::tempdir().unwrap();
        let root = dunce::canonicalize(root.path()).unwrap();
        let notes = root.join("notes");
        let secret = root.join("secret");
        fs::create_dir_all(notes.join("img")).unwrap();
        fs::create_dir_all(&secret).unwrap();
        fs::write(notes.join("readme.md"), "# hi").unwrap();
        fs::write(notes.join("img/flow.svg"), "<svg/>").unwrap();
        fs::write(notes.join("img/flow.png"), "png").unwrap();
        fs::write(secret.join("x.svg"), "<svg/>").unwrap();
        fs::File::create(notes.join("big.svg"))
            .unwrap()
            .set_len(MAX_SVG_BYTES + 1)
            .unwrap();

        let mut scope = Scope::default();
        open(&mut scope, &notes.join("readme.md"));

        assert_eq!(
            read_svg(&scope, &notes.join("img/flow.svg")).unwrap().svg,
            "<svg/>"
        );
        let kind = |p: PathBuf| read_svg(&scope, &p).unwrap_err().kind;
        assert_eq!(kind(notes.join("big.svg")), ErrorKind::TooLarge);
        assert_eq!(kind(notes.join("missing.svg")), ErrorKind::NotFound);
        for denied in [
            notes.join("img/flow.png"),
            notes.join("readme.md"),
            secret.join("x.svg"),
            notes.join("../secret/x.svg"),
        ] {
            assert_eq!(kind(denied.clone()), ErrorKind::NotPermitted, "{denied:?}");
        }
        #[cfg(unix)]
        {
            let fifo = notes.join("pipe.svg");
            let status = std::process::Command::new("mkfifo")
                .arg(&fifo)
                .status()
                .unwrap();
            assert!(status.success());
            assert_eq!(kind(fifo), ErrorKind::NotPermitted);
        }
    }

    #[test]
    fn test_portal_paths_are_recognised_and_others_pass_through() {
        let doc = Path::new("/run/flatpak/doc/f0c39a09/notes.md");
        assert_eq!(portal_doc_id(doc), Some("f0c39a09"));
        assert!(is_portal_path(doc.parent().unwrap()));
        let plain = Path::new("/home/someone/notes.md");
        assert_eq!(portal_doc_id(plain), None);
        assert!(!is_portal_path(plain));
        assert_eq!(host_path(plain), plain);
        assert_eq!(portal_doc_id(Path::new("/run/flatpak/docs/x/a.md")), None);
    }
}
