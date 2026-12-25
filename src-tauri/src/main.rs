// No console window behind the app on Windows; debug builds keep it for their output.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod commands;
mod config;
mod document;
mod error;
mod export;
mod external;
mod help;
mod image;
mod navigation;
#[cfg(target_os = "linux")]
mod pdf_links;
mod reveal;
mod scope;
mod updater;
mod watch;

use commands::AppState;
use tauri::webview::PageLoadEvent;
use tauri::{DragDropEvent, Emitter, Manager, WindowEvent};

fn main() {
    // WebKitGTK's DMA-BUF renderer freezes the page (slow scrolling, dead clicks) on some
    // GPU drivers, NVIDIA under Wayland among them. The fallback renders fine everywhere, so
    // it is the default; a user who sets the variable keeps their choice.
    #[cfg(target_os = "linux")]
    if std::env::var_os("WEBKIT_DISABLE_DMABUF_RENDERER").is_none() {
        // SAFETY: first statement of main, before any thread exists.
        unsafe { std::env::set_var("WEBKIT_DISABLE_DMABUF_RENDERER", "1") };
    }
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(
            commands::open_from_second_instance,
        ))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(navigation::guard())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .on_page_load(|webview, payload| {
            if payload.event() == PageLoadEvent::Started {
                if let Some(state) = webview.try_state::<AppState>() {
                    state.page_loaded();
                }
            }
        })
        .setup(|app| {
            if let Ok(cache) = app.path().app_cache_dir() {
                commands::clear_previews(&commands::preview_dir(&cache));
                // Before previews had their own folder they sat in the cache folder itself.
                commands::clear_previews(&cache);
            }
            let state = AppState::new(app.handle())?;
            let cwd = std::env::current_dir()?;
            state.open_at_launch(std::env::args_os().skip(1), &cwd);
            app.manage(state);
            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::DragDrop(DragDropEvent::Drop { paths, .. }) = event {
                if let Some(state) = window.try_state::<AppState>() {
                    // Emitted after the scope grows, so the tabs' reads cannot race it.
                    if let Some(files) = state.dropped(paths) {
                        let _ = window.emit("open-files", files);
                    }
                }
            }
        })
        .register_asynchronous_uri_scheme_protocol(image::SCHEME, |ctx, request, responder| {
            let app = ctx.app_handle().clone();
            let path = request.uri().path().to_owned();
            // Reads off the webview's thread.
            tauri::async_runtime::spawn_blocking(move || {
                responder.respond(match app.try_state::<AppState>() {
                    Some(state) => state.image(&path),
                    None => image::unavailable(),
                });
            });
        })
        .invoke_handler(tauri::generate_handler![
            commands::take_open_files,
            commands::open_dialog,
            commands::save_dialog,
            commands::images_blocked,
            commands::image_folder_dialog,
            commands::export_pdf,
            commands::preview_pdf,
            commands::print_document,
            commands::open_tab,
            commands::close_tab,
            commands::read_document,
            commands::read_svg,
            commands::watch,
            commands::unwatch,
            commands::get_config,
            commands::set_config,
            commands::read_user_css,
            commands::open_external,
            commands::reveal_file,
            commands::help_file,
            commands::check_update,
            commands::install_update,
        ])
        .build(tauri::generate_context!())
        .expect("error while building Nacho Viewer")
        .run(on_run_event);
}

/// macOS hands Finder's Open and Open With to the running app as an event, not as arguments.
#[cfg_attr(not(target_os = "macos"), allow(unused_variables))]
fn on_run_event(app: &tauri::AppHandle, event: tauri::RunEvent) {
    #[cfg(target_os = "macos")]
    if let tauri::RunEvent::Opened { urls } = event {
        commands::open_from_os(app, &urls);
    }
}
