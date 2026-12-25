// Release builds on Windows must not open a console window behind the app.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod backend;
mod system_audio;

use std::sync::Mutex;

use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, State, WebviewWindow, WindowEvent};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

const OVERLAY: &str = "overlay";
const STATUS_EVENT: &str = "overlay-status";
const MARK_EVENT: &str = "mark-important";
/// Space left under the subtitle window, in logical pixels.
const BOTTOM_MARGIN: f64 = 24.0;

/// Both windows and the global shortcuts change the subtitle window, so its state lives here.
#[derive(Clone, Copy, Default, serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct OverlayStatus {
    visible: bool,
    /// Locked means the mouse goes through the window to whatever is underneath.
    locked: bool,
    /// False when another program already owns one of the shortcuts.
    shortcuts: bool,
}

type SharedStatus = Mutex<OverlayStatus>;

enum Change {
    ToggleVisible,
    ToggleLocked,
}

fn change_overlay(app: &AppHandle, change: Change) -> Result<OverlayStatus, String> {
    let overlay = app
        .get_webview_window(OVERLAY)
        .ok_or("The subtitle window is not available")?;
    let state = app.state::<SharedStatus>();
    let mut status = *state.lock().map_err(|error| error.to_string())?;
    match change {
        Change::ToggleVisible => {
            status.visible = !status.visible;
            if status.visible {
                overlay.show()
            } else {
                overlay.hide()
            }
        }
        Change::ToggleLocked => {
            status.locked = !status.locked;
            overlay.set_ignore_cursor_events(status.locked)
        }
    }
    .map_err(|error| error.to_string())?;
    // Not held during the window calls above, which may wait for the main thread.
    *state.lock().map_err(|error| error.to_string())? = status;
    app.emit(STATUS_EVENT, status)
        .map_err(|error| error.to_string())?;
    Ok(status)
}

#[tauri::command]
fn overlay_status(state: State<'_, SharedStatus>) -> Result<OverlayStatus, String> {
    state
        .lock()
        .map(|status| *status)
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn overlay_toggle_visible(app: AppHandle) -> Result<OverlayStatus, String> {
    change_overlay(&app, Change::ToggleVisible)
}

#[tauri::command]
fn overlay_toggle_locked(app: AppHandle) -> Result<OverlayStatus, String> {
    change_overlay(&app, Change::ToggleLocked)
}

/// Puts the subtitle window at the bottom centre of the main screen, above the taskbar.
/// The size comes from tauri.conf.json: Linux reports no size for a window not yet shown.
fn place_at_bottom(window: &WebviewWindow, width: f64, height: f64) -> tauri::Result<()> {
    if let Some(monitor) = window.primary_monitor()? {
        let area = monitor.work_area();
        let scale = monitor.scale_factor();
        let x = area.position.x + (area.size.width as i32 - (width * scale) as i32) / 2;
        let y =
            area.position.y + area.size.height as i32 - ((height + BOTTOM_MARGIN) * scale) as i32;
        window.set_position(PhysicalPosition::new(x, y))?;
    }
    Ok(())
}

fn main() {
    // Ctrl+Alt, because Alt+Shift and Ctrl+Shift switch keyboard layouts on Windows.
    let toggle_visible = Shortcut::new(Some(Modifiers::CONTROL | Modifiers::ALT), Code::KeyS);
    let toggle_locked = Shortcut::new(Some(Modifiers::CONTROL | Modifiers::ALT), Code::KeyL);
    let mark = Shortcut::new(Some(Modifiers::CONTROL | Modifiers::ALT), Code::KeyM);

    tauri::Builder::default()
        .manage(SharedStatus::default())
        .manage(system_audio::SharedRunning::default())
        .manage(backend::Backend::default())
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(move |app, shortcut, event| {
                    if event.state() != ShortcutState::Pressed {
                        return;
                    }
                    if *shortcut == mark {
                        if let Err(error) = app.emit(MARK_EVENT, ()) {
                            eprintln!("Shortcut failed: {error}");
                        }
                        return;
                    }
                    let change = if *shortcut == toggle_visible {
                        Change::ToggleVisible
                    } else if *shortcut == toggle_locked {
                        Change::ToggleLocked
                    } else {
                        return;
                    };
                    if let Err(error) = change_overlay(app, change) {
                        eprintln!("Shortcut failed: {error}");
                    }
                })
                .build(),
        )
        .invoke_handler(tauri::generate_handler![
            overlay_status,
            overlay_toggle_visible,
            overlay_toggle_locked,
            system_audio::system_audio_devices,
            system_audio::system_audio_start,
            system_audio::system_audio_stop,
            backend::backend_start,
            backend::backend_stop,
            backend::ai_key_saved,
            backend::ai_key_save
        ])
        .setup(move |app| {
            // Another program may hold a shortcut; the buttons still work, so keep going.
            let mut shortcuts = true;
            for shortcut in [toggle_visible, toggle_locked, mark] {
                if let Err(error) = app.global_shortcut().register(shortcut) {
                    eprintln!("Could not register a shortcut: {error}");
                    shortcuts = false;
                }
            }
            let overlay = app
                .get_webview_window(OVERLAY)
                .ok_or("The subtitle window is missing from tauri.conf.json")?;
            if let Some(config) = app.config().app.windows.iter().find(|w| w.label == OVERLAY) {
                place_at_bottom(&overlay, config.width, config.height)?;
            }
            overlay.show()?;
            *app.state::<SharedStatus>()
                .lock()
                .map_err(|error| error.to_string())? = OverlayStatus {
                visible: true,
                locked: false,
                shortcuts,
            };
            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                if window.label() == OVERLAY {
                    // Closing it (Alt+F4) only hides it, so it can be shown again.
                    api.prevent_close();
                    let visible = window
                        .state::<SharedStatus>()
                        .lock()
                        .is_ok_and(|status| status.visible);
                    if visible {
                        if let Err(error) =
                            change_overlay(window.app_handle(), Change::ToggleVisible)
                        {
                            eprintln!("Could not hide the subtitle window: {error}");
                        }
                    }
                } else {
                    window.app_handle().exit(0);
                }
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running LinguaLive");
}
