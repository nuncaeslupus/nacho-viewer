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

// The Snap Store holds any upload that declares a session-bus dbus slot for manual review,
// so 0.1.10 ships the Snap without it (a second launch opens its own window there). When the
// store approves the slot, put it back in snapcraft.yaml and turn this into the check that the
// slot names the bus name above.
#[test]
fn test_snap_declares_no_dbus_slot_until_store_approval() {
    let snap = repo_file("snap/snapcraft.yaml");
    assert!(
        !snap.contains("interface: dbus"),
        "a dbus slot needs Snap Store approval first; see the comment above"
    );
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
