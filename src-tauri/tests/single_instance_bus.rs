//! On Linux the single-instance plugin finds the running window through the D-Bus name
//! `<identifier>.SingleInstance`. The sandboxed packages must grant that exact name, or each
//! launch from the file manager opens its own window.

use std::path::Path;

fn repo_file(rel: &str) -> String {
    let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("..").join(rel);
    std::fs::read_to_string(&path).unwrap_or_else(|e| panic!("read {rel}: {e}"))
}

fn bus_name() -> String {
    let conf: serde_json::Value = serde_json::from_str(&repo_file("src-tauri/tauri.conf.json"))
        .expect("parse tauri.conf.json");
    format!(
        "{}.SingleInstance",
        conf["identifier"].as_str().expect("identifier")
    )
}

#[test]
fn test_snap_owns_single_instance_bus_name() {
    let snap = repo_file("snap/snapcraft.yaml");
    let name = bus_name();
    assert!(
        snap.lines().any(|l| l.trim() == format!("name: {name}")),
        "snap/snapcraft.yaml needs a dbus slot named {name}"
    );
    assert!(snap.contains("interface: dbus") && snap.contains("bus: session"));
}

#[test]
fn test_flatpak_owns_single_instance_bus_name() {
    let manifest =
        repo_file("packaging/flatpak/io.github.nuncaeslupus.nacho_viewer.NachoViewer.yml");
    let arg = format!("--own-name={}", bus_name());
    assert!(
        manifest.lines().any(|l| l.trim() == format!("- {arg}")),
        "flatpak finish-args need {arg}"
    );
}
