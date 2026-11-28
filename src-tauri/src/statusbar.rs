//! Runtime tray-icon rendering for KuroCat's status-bar mode.
//!
//! The webview renders the live cat into a PNG and sends it here. This module
//! decodes it and swaps the tray icon. Status-bar mode is purely additive: the
//! desktop pet window stays visible and animated, so nothing here touches window
//! visibility. Every operation is best-effort: a malformed frame or a failing
//! icon swap must never panic or stall the application.

use crate::AppState;
use base64::Engine;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::image::Image;
use tauri::{AppHandle, Emitter, Manager};

const TRAY_ID: &str = "kuro-tray";
const DEFAULT_ICON: &[u8] = include_bytes!("../icons/tray-icon.png");
const STATUSBAR_ICON: &[u8] =
    include_bytes!("../icons/statusbar/kurocat-statusbar-compact-88x88.png");
const MIN_ICON_SET_INTERVAL_MS: u64 = 60;
const MAX_PNG_BASE64_CHARS: usize = 96 * 1024;

static LAST_ICON_SET_MS: AtomicU64 = AtomicU64::new(0);

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

/// Optional diagnostics: when `KUROCAT_STATUSBAR_FRAME_LOG` names a file, every
/// accepted tray frame appends `"<ms> <hash> <len>\n"`.
///
/// Used to verify that the tray glyph really animates: the frontend skips the
/// IPC call for frames whose pixels did not change, so every logged line is one
/// distinct icon image.
fn log_frame_if_enabled(png_base64: &str) {
    use std::io::Write;
    use std::sync::OnceLock;
    static LOG_PATH: OnceLock<Option<String>> = OnceLock::new();
    let path = LOG_PATH.get_or_init(|| std::env::var("KUROCAT_STATUSBAR_FRAME_LOG").ok());
    let Some(path) = path else { return };
    // FNV-1a over the payload: cheap, and identical frames hash identically.
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    for byte in png_base64.as_bytes() {
        hash ^= u64::from(*byte);
        hash = hash.wrapping_mul(0x0000_0100_0000_01b3);
    }
    if let Ok(mut file) = std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(path)
    {
        let _ = writeln!(file, "{} {:016x} {}", now_ms(), hash, png_base64.len());
    }
}

/// Applies a status-bar mode change from the tray menu, settings patch or MCP.
///
/// The desktop pet is never hidden: the user asked for the menu-bar glyph and
/// the desktop cat to be visible at the same time. Keeping the window on screen
/// also keeps its WKWebView fully active, so the render loop that feeds the tray
/// icon runs at full speed (a hidden window gets its timers throttled to 1 Hz).
pub fn apply_statusbar_mode(app: &AppHandle, enabled: bool) {
    let state = app.state::<AppState>();
    let previous = state.statusbar_mode.swap(enabled, Ordering::SeqCst);

    if enabled {
        // Safety net: the desktop pet must stay on screen. A hidden window has
        // its WebView timers throttled to 1 Hz by macOS, which froze the tray
        // glyph; `set_pet_visible` is guarded so nothing can hide it again while
        // the mode is on, but a window left hidden by an earlier toggle (OBS
        // capture, pause guard) must be brought back here.
        if let Some(win) = app.get_webview_window("main") {
            let _ = win.show();
        }
    }

    // Always reapply the icon: startup restoration and language rebuilds need
    // it even when the atomic flag already carries the requested value.
    if let Some(tray) = app.tray_by_id(TRAY_ID) {
        let bytes = if enabled { STATUSBAR_ICON } else { DEFAULT_ICON };
        if let Ok(image) = Image::from_bytes(bytes) {
            let _ = tray.set_icon(Some(image));
        }
    }

    if previous != enabled {
        let _ = app.emit("kuro-statusbar-mode", enabled);
    }
}

/// Decodes a PNG data payload and swaps the tray icon. Returns an error only
/// for diagnostics inside the command wrapper; callers never propagate it.
fn set_icon_from_png(app: &AppHandle, png_base64: &str) -> Result<(), String> {
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(png_base64.as_bytes())
        .map_err(|err| err.to_string())?;
    let image = Image::from_bytes(&bytes).map_err(|err| err.to_string())?;
    let tray = app
        .tray_by_id(TRAY_ID)
        .ok_or_else(|| "tray icon not available".to_string())?;
    tray.set_icon(Some(image)).map_err(|err| err.to_string())
}

/// Frontend entry point: `invoke('set_statusbar_icon', { pngBase64 })`.
/// Stale, oversized or throttled frames are ignored; failures are silent.
#[tauri::command]
pub fn set_statusbar_icon(app: AppHandle, png_base64: String) {
    if png_base64.is_empty() || png_base64.len() > MAX_PNG_BASE64_CHARS {
        return;
    }
    if !app.state::<AppState>().statusbar_mode.load(Ordering::Relaxed) {
        return;
    }
    let now = now_ms();
    if now.saturating_sub(LAST_ICON_SET_MS.load(Ordering::Relaxed)) < MIN_ICON_SET_INTERVAL_MS {
        return;
    }
    if set_icon_from_png(&app, &png_base64).is_ok() {
        LAST_ICON_SET_MS.store(now, Ordering::Relaxed);
        log_frame_if_enabled(&png_base64);
    }
}
