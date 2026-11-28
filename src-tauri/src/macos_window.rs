use std::ptr::NonNull;

use block2::RcBlock;
use objc2::MainThreadMarker;
use objc2_app_kit::{
    NSApplicationDidChangeScreenParametersNotification, NSNormalWindowLevel, NSScreen,
    NSStatusWindowLevel, NSWindow, NSWindowCollectionBehavior as Behavior,
};
use objc2_core_foundation::{CFRetained, CFUUID};
use objc2_foundation::{
    NSNotification, NSNotificationCenter, NSNumber, NSOperationQueue, NSPoint, NSRect, NSSize,
    NSString,
};
use tauri::menu::{CheckMenuItem, Submenu};
use tauri::{AppHandle, Emitter, Manager, WebviewWindow};

use crate::config::save_settings;
use crate::AppState;

const DISPLAY_ITEM_PREFIX: &str = "mac_display:";
const FREE_PLACEMENT_ITEM: &str = "mac_display_free";

#[link(name = "ColorSync", kind = "framework")]
extern "C" {
    fn CGDisplayCreateUUIDFromDisplayID(display: u32) -> Option<NonNull<CFUUID>>;
}

struct Display {
    id: String,
    name: String,
    visible_frame: NSRect,
}

struct DisplayMenu(Submenu<tauri::Wry>);

fn displays(mtm: MainThreadMarker) -> Vec<Display> {
    // AppKit returns the primary display first.
    NSScreen::screens(mtm)
        .iter()
        .filter_map(|screen| {
            let number = screen
                .deviceDescription()
                .objectForKey(&NSString::from_str("NSScreenNumber"))?
                .downcast::<NSNumber>()
                .ok()?
                .unsignedIntValue();
            let id = unsafe { CGDisplayCreateUUIDFromDisplayID(number) }
                .map(|uuid| unsafe { CFRetained::from_raw(uuid) })
                .and_then(|uuid| CFUUID::new_string(None, Some(&uuid)))
                .map(|uuid| uuid.to_string())
                .unwrap_or_else(|| number.to_string());
            Some(Display {
                id,
                name: screen.localizedName().to_string(),
                visible_frame: screen.visibleFrame(),
            })
        })
        .collect()
}

fn target_display<'a>(displays: &'a [Display], preferred: Option<&str>) -> Option<&'a Display> {
    preferred
        .and_then(|id| displays.iter().find(|display| display.id == id))
        .or_else(|| displays.first())
}

fn with_native_window<T>(
    window: &WebviewWindow,
    action: impl FnOnce(MainThreadMarker, &NSWindow) -> T,
) -> Option<T> {
    let mtm = MainThreadMarker::new()?;
    let native = window.ns_window().ok()?.cast::<NSWindow>();
    // Tauri owns the NSWindow, and the reference stays on the main thread for this call.
    let native = unsafe { native.as_ref()? };
    Some(action(mtm, native))
}

fn bottom_right_frame(visible: NSRect, size: NSSize) -> NSRect {
    const RIGHT_MARGIN: f64 = 28.0;
    const BOTTOM_MARGIN: f64 = 16.0;
    NSRect::new(
        NSPoint::new(
            (visible.origin.x + visible.size.width - size.width - RIGHT_MARGIN)
                .max(visible.origin.x),
            visible.origin.y + BOTTOM_MARGIN,
        ),
        size,
    )
}

pub fn place(window: &WebviewWindow, preferred: Option<&str>) -> bool {
    with_native_window(window, |mtm, native| {
        let connected = displays(mtm);
        let Some(display) = target_display(&connected, preferred) else {
            return false;
        };
        native
            .setFrameOrigin(bottom_right_frame(display.visible_frame, native.frame().size).origin);
        true
    })
    .unwrap_or(false)
}

pub fn resize_pinned(window: &WebviewWindow, width: f64, height: f64) {
    let window = window.clone();
    let _ = window.clone().run_on_main_thread(move || {
        let preferred = window
            .state::<AppState>()
            .settings
            .lock()
            .unwrap()
            .display_id
            .clone();
        let _ = with_native_window(&window, |mtm, native| {
            let size = NSSize::new(width, height);
            let mut frame = native.frame();
            let connected = displays(mtm);
            if let Some(display) = preferred
                .as_deref()
                .and_then(|id| target_display(&connected, Some(id)))
            {
                frame = bottom_right_frame(display.visible_frame, size);
            } else {
                frame.origin.x += frame.size.width - size.width;
                frame.size = size;
            }
            native.setFrame_display(frame, true);
        });
    });
}

pub fn is_at_display_corner(window: &WebviewWindow, preferred: &str) -> bool {
    with_native_window(window, |mtm, native| {
        let connected = displays(mtm);
        let Some(display) = target_display(&connected, Some(preferred)) else {
            return true;
        };
        let frame = native.frame();
        let expected = bottom_right_frame(display.visible_frame, frame.size).origin;
        (frame.origin.x - expected.x).abs() <= 1.0 && (frame.origin.y - expected.y).abs() <= 1.0
    })
    .unwrap_or(true)
}

pub fn configure_fullscreen(window: &WebviewWindow, always_on_top: bool) {
    let window = window.clone();
    let _ = window.clone().run_on_main_thread(move || {
        let _ = with_native_window(&window, |_, native| {
            let mut behavior = native.collectionBehavior();
            behavior.remove(Behavior::MoveToActiveSpace | Behavior::Managed | Behavior::Transient);
            behavior.insert(Behavior::CanJoinAllSpaces | Behavior::Stationary);
            behavior.remove(
                Behavior::FullScreenPrimary
                    | Behavior::FullScreenAuxiliary
                    | Behavior::FullScreenNone,
            );

            if objc2::available!(macos = 13.0) {
                behavior.remove(Behavior::Primary | Behavior::Auxiliary);
                behavior.insert(Behavior::CanJoinAllApplications);
            } else {
                behavior.insert(Behavior::FullScreenAuxiliary);
            }

            native.setCollectionBehavior(behavior);
            native.setLevel(if always_on_top {
                NSStatusWindowLevel
            } else {
                NSNormalWindowLevel
            });
        });
    });
}

/// Checks whether the frontmost macOS application is a Remote Desktop / screen-sharing client
/// so KuroCat can temporarily yield beneath it without hiding (#40 cross-platform parity).
pub fn frontmost_is_remote_desktop() -> bool {
    use objc2::msg_send;
    use objc2::runtime::{AnyClass, AnyObject};

    unsafe {
        let Some(cls) = AnyClass::get(c"NSWorkspace") else {
            return false;
        };
        let ws: *mut AnyObject = msg_send![cls, sharedWorkspace];
        if ws.is_null() {
            return false;
        }
        let app: *mut AnyObject = msg_send![ws, frontmostApplication];
        if app.is_null() {
            return false;
        }
        let bid_obj: *const NSString = msg_send![app, bundleIdentifier];
        let name_obj: *const NSString = msg_send![app, localizedName];
        let bid = if !bid_obj.is_null() {
            (*bid_obj).to_string()
        } else {
            String::new()
        };
        let name = if !name_obj.is_null() {
            (*name_obj).to_string()
        } else {
            String::new()
        };
        crate::macos_is_remote_desktop_app(&bid, &name)
    }
}

/// Returns the PID of the current frontmost macOS application (0 when unknown).
/// Safe to call from a background thread; never panics.
fn frontmost_application_pid() -> i32 {
    use objc2::msg_send;
    use objc2::runtime::{AnyClass, AnyObject};

    unsafe {
        let Some(cls) = AnyClass::get(c"NSWorkspace") else {
            return 0;
        };
        let ws: *mut AnyObject = msg_send![cls, sharedWorkspace];
        if ws.is_null() {
            return 0;
        }
        let app: *mut AnyObject = msg_send![ws, frontmostApplication];
        if app.is_null() {
            return 0;
        }
        let pid: i32 = msg_send![app, processIdentifier];
        pid
    }
}

/// Window-server / CoreGraphics helpers for fullscreen detection.
///
/// Uses raw `extern "C"` bindings (same precedent as `input_hook.rs`) because the
/// `CGWindowListCopyWindowInfo` dictionary keys are not surfaced by the objc2 crates
/// this project depends on. Every call is defensive: any failure degrades to `false`.
///
/// Status-bar mode no longer hides the desktop pet, so the fullscreen auto-exit
/// watcher that used this module is gone. The helpers are kept (with their unit
/// tests) as a ready-made building block; `allow(dead_code)` keeps `cargo check`
/// clean until something calls them again.
#[allow(dead_code)]
mod fullscreen {
    #![allow(dead_code)]

    use std::ffi::c_void;

    type CGDirectDisplayID = u32;
    type CFIndex = isize;
    type CFArrayRef = *const c_void;
    type CFDictionaryRef = *const c_void;
    type CFNumberRef = *const c_void;
    type CFStringRef = *const c_void;

    /// `kCGWindowListOptionOnScreenOnly` | `kCGWindowListExcludeDesktopElements`.
    const WINDOW_LIST_OPTIONS: u32 = (1 << 0) | (1 << 4);
    const NULL_WINDOW_ID: u32 = 0;
    /// `kCFNumberSInt32Type`.
    const CF_NUMBER_SINT32_TYPE: CFIndex = 3;
    /// Allowed pixel drift when comparing a window to a display's full bounds.
    const FULLSCREEN_TOLERANCE: f64 = 2.0;
    /// Windows at or above this layer belong to system chrome (menu bar 24/25/26,
    /// Dock, screen savers) and are never an app's content window. Real fullscreen
    /// app windows were observed at layer 20, normal windows at layer 0, so the
    /// candidate range is `0..MAX_NORMAL_LAYER`.
    const MAX_NORMAL_LAYER: i32 = 24;
    /// A window that covers at least this fraction of a display's width *and*
    /// height counts as "nearly fullscreen". Only macOS's *native* fullscreen
    /// (green button) should trigger this: such a window covers the whole display
    /// (e.g. 1800x1169 on a 1800x1169 screen = 100%). A merely zoomed / maximised
    /// window keeps the menu bar and is 96.3% tall (1800x1126), so the ratio is
    /// deliberately above that to avoid cancelling status-bar mode by mistake.
    const NEAR_FULL_COVERAGE_RATIO: f64 = 0.99;

    #[repr(C)]
    #[derive(Copy, Clone, Default)]
    struct CgPoint {
        x: f64,
        y: f64,
    }

    #[repr(C)]
    #[derive(Copy, Clone, Default)]
    struct CgSize {
        width: f64,
        height: f64,
    }

    #[repr(C)]
    #[derive(Copy, Clone, Default)]
    struct CgRect {
        origin: CgPoint,
        size: CgSize,
    }

    #[link(name = "CoreGraphics", kind = "framework")]
    extern "C" {
        fn CGWindowListCopyWindowInfo(option: u32, relative_to_window: u32) -> CFArrayRef;
        fn CGRectMakeWithDictionaryRepresentation(dict: CFDictionaryRef, rect: *mut CgRect) -> bool;
        fn CGMainDisplayID() -> CGDirectDisplayID;
        fn CGDisplayBounds(display: CGDirectDisplayID) -> CgRect;
        fn CGGetActiveDisplayList(
            max_displays: u32,
            active_displays: *mut CGDirectDisplayID,
            display_count: *mut u32,
        ) -> i32;

        static kCGWindowOwnerPID: CFStringRef;
        static kCGWindowBounds: CFStringRef;
        static kCGWindowLayer: CFStringRef;
    }

    #[link(name = "CoreFoundation", kind = "framework")]
    extern "C" {
        fn CFArrayGetCount(array: CFArrayRef) -> CFIndex;
        fn CFArrayGetValueAtIndex(array: CFArrayRef, idx: CFIndex) -> *const c_void;
        fn CFDictionaryGetValue(dict: CFDictionaryRef, key: *const c_void) -> *const c_void;
        fn CFNumberGetValue(number: CFNumberRef, the_type: CFIndex, value_ptr: *mut c_void) -> bool;
        fn CFRelease(cf: *const c_void);
    }

    /// Owns a `+1` CFArrayRef so it is always released, including on early return.
    struct OwnedArray(CFArrayRef);

    impl Drop for OwnedArray {
        fn drop(&mut self) {
            if !self.0.is_null() {
                unsafe { CFRelease(self.0) };
            }
        }
    }

    fn read_sint32(value: *const c_void) -> Option<i32> {
        if value.is_null() {
            return None;
        }
        let mut out: i32 = 0;
        let ok = unsafe {
            CFNumberGetValue(
                value,
                CF_NUMBER_SINT32_TYPE,
                &mut out as *mut i32 as *mut c_void,
            )
        };
        if ok {
            Some(out)
        } else {
            None
        }
    }

    /// Full bounds (in global display points) of every active display.
    fn active_display_bounds() -> Vec<CgRect> {
        let mut bounds = Vec::new();
        let mut ids = [0 as CGDirectDisplayID; 16];
        let mut count: u32 = 0;
        let err = unsafe { CGGetActiveDisplayList(ids.len() as u32, ids.as_mut_ptr(), &mut count) };
        if err == 0 && count > 0 {
            for &id in ids.iter().take((count as usize).min(ids.len())) {
                bounds.push(unsafe { CGDisplayBounds(id) });
            }
        }
        if bounds.is_empty() {
            bounds.push(unsafe { CGDisplayBounds(CGMainDisplayID()) });
        }
        bounds
    }

    fn rect_covers(rect: &CgRect, screen: &CgRect) -> bool {
        if rect.size.width < 1.0 || rect.size.height < 1.0 {
            return false;
        }
        (rect.origin.x - screen.origin.x).abs() <= FULLSCREEN_TOLERANCE
            && (rect.origin.y - screen.origin.y).abs() <= FULLSCREEN_TOLERANCE
            && (rect.size.width - screen.size.width).abs() <= FULLSCREEN_TOLERANCE
            && (rect.size.height - screen.size.height).abs() <= FULLSCREEN_TOLERANCE
    }

    /// True when `rect` fills at least `NEAR_FULL_COVERAGE_RATIO` of a display's
    /// width and height. This is the *native fullscreen* signature (the window
    /// covers the entire display, menu bar included) and is measured against
    /// `CGDisplayBounds` so it stays callable from a background thread.
    ///
    /// A zoomed / maximised window that keeps the menu bar (96.3% tall) stays
    /// below the ratio on purpose: it must not cancel status-bar mode.
    fn rect_nearly_covers(rect: &CgRect, screen: &CgRect) -> bool {
        if rect.size.width < 1.0 || rect.size.height < 1.0 {
            return false;
        }
        if screen.size.width < 1.0 || screen.size.height < 1.0 {
            return false;
        }
        // The window must sit on this display. Requiring it to contain the
        // display's centre point rejects same-sized windows that actually belong
        // to an adjacent display (whose bounds start exactly at this display's edge).
        let center_x = screen.origin.x + screen.size.width / 2.0;
        let center_y = screen.origin.y + screen.size.height / 2.0;
        let contains_center = center_x >= rect.origin.x - FULLSCREEN_TOLERANCE
            && center_x <= rect.origin.x + rect.size.width + FULLSCREEN_TOLERANCE
            && center_y >= rect.origin.y - FULLSCREEN_TOLERANCE
            && center_y <= rect.origin.y + rect.size.height + FULLSCREEN_TOLERANCE;
        if !contains_center {
            return false;
        }
        rect.size.width >= screen.size.width * NEAR_FULL_COVERAGE_RATIO
            && rect.size.height >= screen.size.height * NEAR_FULL_COVERAGE_RATIO
    }

    /// True when `rect` either covers `screen` exactly or fills it almost
    /// completely (native fullscreen; a menu-bar-keeping zoom is not enough).
    fn rect_is_fullscreen(rect: &CgRect, screen: &CgRect) -> bool {
        rect_covers(rect, screen) || rect_nearly_covers(rect, screen)
    }

    /// True when `layer` belongs to an application's content window rather than
    /// to system chrome. Normal windows report layer 0 and real fullscreen
    /// windows were observed at layer 20; the menu bar / Dock / panels sit at
    /// layers 24-26 and the desktop lives on a large negative layer.
    fn layer_is_app_content(layer: Option<i32>) -> bool {
        match layer {
            Some(value) => (0..MAX_NORMAL_LAYER).contains(&value),
            None => false,
        }
    }

    /// True when any app content window owned by `front_pid` fills an active
    /// display — the signature of a native fullscreen (or zoomed) application.
    ///
    /// Candidate windows are those for which `layer_is_app_content` holds.
    pub fn frontmost_pid_is_fullscreen(front_pid: i32) -> bool {
        if front_pid <= 0 || front_pid == std::process::id() as i32 {
            return false;
        }
        let screens = active_display_bounds();
        if screens.is_empty() {
            return false;
        }

        let windows = OwnedArray(unsafe {
            CGWindowListCopyWindowInfo(WINDOW_LIST_OPTIONS, NULL_WINDOW_ID)
        });
        if windows.0.is_null() {
            return false;
        }

        let count = unsafe { CFArrayGetCount(windows.0) };
        for index in 0..count {
            let info = unsafe { CFArrayGetValueAtIndex(windows.0, index) } as CFDictionaryRef;
            if info.is_null() {
                continue;
            }
            let Some(pid) = read_sint32(unsafe { CFDictionaryGetValue(info, kCGWindowOwnerPID) })
            else {
                continue;
            };
            if pid != front_pid {
                continue;
            }
            // System chrome (menu bar, Dock, panels) sits at layer >= 24 and is
            // ignored; app content windows (0) and fullscreen windows (20) pass.
            let layer = read_sint32(unsafe { CFDictionaryGetValue(info, kCGWindowLayer) });
            if !layer_is_app_content(layer) {
                continue;
            }
            let bounds_dict =
                unsafe { CFDictionaryGetValue(info, kCGWindowBounds) } as CFDictionaryRef;
            if bounds_dict.is_null() {
                continue;
            }
            let mut rect = CgRect::default();
            if !unsafe { CGRectMakeWithDictionaryRepresentation(bounds_dict, &mut rect) } {
                continue;
            }
            if screens.iter().any(|screen| rect_is_fullscreen(&rect, screen)) {
                return true;
            }
        }
        false
    }

    #[cfg(test)]
    mod tests {
        use super::*;

        fn rect(x: f64, y: f64, width: f64, height: f64) -> CgRect {
            CgRect {
                origin: CgPoint { x, y },
                size: CgSize { width, height },
            }
        }

        /// The real primary display measured on the reporting machine.
        fn primary() -> CgRect {
            rect(0.0, 0.0, 1800.0, 1169.0)
        }

        #[test]
        fn exact_display_bounds_is_fullscreen() {
            assert!(rect_is_fullscreen(&primary(), &primary()));
        }

        #[test]
        fn layer_20_fullscreen_window_is_fullscreen() {
            // Observed while WorkBuddy was in native fullscreen: (0,0) 1800x1169.
            assert!(rect_is_fullscreen(&rect(0.0, 0.0, 1800.0, 1169.0), &primary()));
        }

        #[test]
        fn native_fullscreen_window_triggers_the_switch() {
            // macOS native fullscreen (green button): the window covers the whole
            // display, menu bar included. Must trigger the status-bar exit.
            assert!(rect_is_fullscreen(&rect(0.0, 0.0, 1800.0, 1169.0), &primary()));
            // Same window measured with a 1px sub-pixel drift must still count.
            assert!(rect_is_fullscreen(&rect(0.0, 0.0, 1799.0, 1168.0), &primary()));
        }

        #[test]
        fn zoomed_window_below_menu_bar_is_not_fullscreen() {
            // Real "maximised" window: starts under the 43pt menu bar, 96.3% tall.
            // This is NOT native fullscreen and must keep status-bar mode alive.
            let zoomed = rect(0.0, 43.0, 1800.0, 1126.0);
            assert!(!rect_is_fullscreen(&zoomed, &primary()));
            assert!(!rect_nearly_covers(&zoomed, &primary()));
            // Sanity check on the arithmetic behind the 0.99 threshold.
            assert!((zoomed.size.height / primary().size.height - 0.963).abs() < 0.001);
            assert!(zoomed.size.height / primary().size.height < NEAR_FULL_COVERAGE_RATIO);
        }

        #[test]
        fn small_window_is_not_fullscreen() {
            assert!(!rect_is_fullscreen(&rect(120.0, 200.0, 900.0, 700.0), &primary()));
        }

        #[test]
        fn wide_but_short_window_is_not_fullscreen() {
            // Full width but only ~60% of the height: must not count.
            assert!(!rect_is_fullscreen(&rect(0.0, 400.0, 1800.0, 700.0), &primary()));
        }

        #[test]
        fn tall_but_narrow_window_is_not_fullscreen() {
            // Full height but only ~50% of the width: must not count.
            assert!(!rect_is_fullscreen(&rect(0.0, 0.0, 900.0, 1169.0), &primary()));
        }

        #[test]
        fn window_originating_on_another_display_is_ignored() {
            // Secondary display to the right of the primary; the same size must not
            // be attributed to the primary display.
            assert!(!rect_nearly_covers(&rect(1800.0, 0.0, 1800.0, 1169.0), &primary()));
        }

        #[test]
        fn layer_threshold_excludes_system_chrome() {
            assert!(layer_is_app_content(Some(0)));
            assert!(layer_is_app_content(Some(20)));
            assert!(!layer_is_app_content(Some(24)));
            assert!(!layer_is_app_content(Some(25)));
            assert!(!layer_is_app_content(Some(26)));
            // Desktop / wallpaper windows use a large negative layer.
            assert!(!layer_is_app_content(Some(-2_147_483_623)));
            assert!(!layer_is_app_content(None));
        }
    }
}

/// Detects whether the frontmost macOS application is currently fullscreen on any
/// active display. No longer called (status-bar mode is additive and never hides
/// the desktop pet), kept for future use. Never panics; any failure returns `false`.
#[allow(dead_code)]
pub fn frontmost_app_is_fullscreen() -> bool {
    fullscreen::frontmost_pid_is_fullscreen(frontmost_application_pid())
}

/// Smoothly yields KuroCat from `NSStatusWindowLevel` down to `NSNormalWindowLevel` while a
/// Remote Desktop app is active, then restores `NSStatusWindowLevel` when switching away (#40).
pub fn set_yielded_below_remote_desktop(window: &WebviewWindow, yielded: bool) {
    let window = window.clone();
    let _ = window.clone().run_on_main_thread(move || {
        let _ = with_native_window(&window, |_, native| {
            native.setLevel(if yielded {
                NSNormalWindowLevel
            } else {
                NSStatusWindowLevel
            });
        });
    });
}

pub fn create_display_menu(app: &AppHandle) -> tauri::Result<Submenu<tauri::Wry>> {
    let menu = Submenu::with_id(app, "mac_display_menu", "选择显示器", true)?;
    app.manage(DisplayMenu(menu.clone()));
    refresh_menu(app)?;

    let handle = app.clone();
    let observer = RcBlock::new(move |_: NonNull<NSNotification>| {
        restore_pinned_position(&handle);
        let _ = refresh_menu(&handle);
    });
    // The notification center retains the observer for the lifetime of the app.
    unsafe {
        NSNotificationCenter::defaultCenter().addObserverForName_object_queue_usingBlock(
            Some(NSApplicationDidChangeScreenParametersNotification),
            None,
            Some(&NSOperationQueue::mainQueue()),
            &observer,
        );
    }
    Ok(menu)
}

pub fn refresh_menu(app: &AppHandle) -> tauri::Result<()> {
    let Some(menu) = app.try_state::<DisplayMenu>() else {
        return Ok(());
    };
    let Some(mtm) = MainThreadMarker::new() else {
        return Ok(());
    };
    let preferred = app
        .state::<AppState>()
        .settings
        .lock()
        .unwrap()
        .display_id
        .clone();
    let connected = displays(mtm);
    let selected = preferred
        .as_deref()
        .and_then(|id| target_display(&connected, Some(id)));

    for index in (0..menu.0.items()?.len()).rev() {
        menu.0.remove_at(index)?;
    }
    for (index, display) in connected.iter().enumerate() {
        let label = if index == 0 {
            format!("{}（主显示器）", display.name)
        } else {
            format!("{}（显示器 {}）", display.name, index + 1)
        };
        let item = CheckMenuItem::with_id(
            app,
            format!("{DISPLAY_ITEM_PREFIX}{}", display.id),
            label,
            true,
            selected.is_some_and(|selected| selected.id == display.id),
            None::<&str>,
        )?;
        menu.0.append(&item)?;
    }
    let free = CheckMenuItem::with_id(
        app,
        FREE_PLACEMENT_ITEM,
        "自由摆放",
        true,
        preferred.is_none(),
        None::<&str>,
    )?;
    menu.0.append(&free)
}

pub fn restore_pinned_position(app: &AppHandle) {
    let preferred = app
        .state::<AppState>()
        .settings
        .lock()
        .unwrap()
        .display_id
        .clone();
    if let Some(id) = preferred.as_deref() {
        if let Some(window) = app.get_webview_window("main") {
            place(&window, Some(id));
        }
    }
}

pub fn handle_display_menu(app: &AppHandle, item_id: &str) {
    let preferred = match item_id.strip_prefix(DISPLAY_ITEM_PREFIX) {
        Some(id) => Some(id.to_owned()),
        None if item_id == FREE_PLACEMENT_ITEM => None,
        None => return,
    };
    let Some(window) = app.get_webview_window("main") else {
        return;
    };
    if let Some(id) = preferred.as_deref() {
        if !place(&window, Some(id)) {
            return;
        }
    }
    let position = window.outer_position().ok();
    let state = app.state::<AppState>();
    let updated = {
        let mut settings = state.settings.lock().unwrap();
        settings.display_id = preferred;
        if let Some(position) = position {
            settings.x = Some(position.x);
            settings.y = Some(position.y);
        }
        save_settings(&settings);
        settings.clone()
    };
    let _ = refresh_menu(app);
    let _ = app.emit("kuro-settings", updated);
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct ScreenRects {
    /// Full `NSScreen::frame()` in AppKit logical points (Y-up): `(x, y, w, h)`.
    pub frame: (f64, f64, f64, f64),
    /// Usable `NSScreen::visibleFrame()` (excluding menu bar & Dock) in AppKit logical points (Y-up).
    pub visible_frame: (f64, f64, f64, f64),
}

#[derive(Debug, Clone)]
pub struct DragSnapshot {
    pub origin_x: f64,
    pub origin_y: f64,
    pub width: f64,
    pub height: f64,
    pub min_x: f64,
    pub max_x: f64,
    pub min_y: f64,
    pub max_y: f64,
    /// Height of the primary `NSScreen` (origin `(0, 0)`) in AppKit logical points,
    /// used to convert Quartz Y-down cursor coordinates into AppKit Y-up points.
    pub primary_height: f64,
    /// Per-screen `(frame, visibleFrame)` rectangles in AppKit logical points (Y-up).
    pub screens: Vec<ScreenRects>,
}

#[allow(dead_code)]
pub fn clamp_drag_origin(
    x: f64,
    y: f64,
    win_w: f64,
    win_h: f64,
    bounds: NSRect,
) -> (f64, f64) {
    let (min_x, max_x, min_y, max_y) = crate::macos_drag_bounds(
        win_w,
        win_h,
        bounds.origin.x,
        bounds.origin.y,
        bounds.origin.x + bounds.size.width,
        bounds.origin.y + bounds.size.height,
    );
    (x.clamp(min_x, max_x), y.clamp(min_y, max_y))
}

fn query_drag_snapshot_on_main(app: &AppHandle) -> Option<DragSnapshot> {
    let window = app.get_webview_window("main")?;
    with_native_window(&window, |mtm, native| {
        let frame = native.frame();
        let screens: Vec<ScreenRects> = NSScreen::screens(mtm)
            .iter()
            .map(|screen| {
                let rect = screen.frame();
                let vis = screen.visibleFrame();
                ScreenRects {
                    frame: (
                        rect.origin.x,
                        rect.origin.y,
                        rect.size.width,
                        rect.size.height,
                    ),
                    visible_frame: (vis.origin.x, vis.origin.y, vis.size.width, vis.size.height),
                }
            })
            .collect();
        let screen_frames: Vec<(f64, f64, f64, f64)> = screens.iter().map(|s| s.frame).collect();
        let primary_height = screens
            .iter()
            .find(|s| s.frame.0.abs() < 0.5 && s.frame.1.abs() < 0.5)
            .or_else(|| screens.first())
            .map(|s| s.frame.3)
            .unwrap_or(900.0);
        let (u_min_x, u_min_y, u_max_x, u_max_y) = crate::macos_screens_union(&screen_frames)?;
        let (min_x, max_x, min_y, max_y) = crate::macos_drag_bounds(
            frame.size.width,
            frame.size.height,
            u_min_x,
            u_min_y,
            u_max_x,
            u_max_y,
        );
        Some(DragSnapshot {
            origin_x: frame.origin.x,
            origin_y: frame.origin.y,
            width: frame.size.width,
            height: frame.size.height,
            min_x,
            max_x,
            min_y,
            max_y,
            primary_height,
            screens,
        })
    })
    .flatten()
}

pub fn drag_snapshot(app: &AppHandle) -> Option<DragSnapshot> {
    if MainThreadMarker::new().is_some() {
        return query_drag_snapshot_on_main(app);
    }
    let (tx, rx) = std::sync::mpsc::sync_channel(1);
    let handle = app.clone();
    if app
        .run_on_main_thread(move || {
            let _ = tx.send(query_drag_snapshot_on_main(&handle));
        })
        .is_err()
    {
        return None;
    }
    rx.recv_timeout(std::time::Duration::from_millis(250))
        .ok()
        .flatten()
}

pub fn set_window_origin(app: &AppHandle, x: f64, y: f64) {
    if !x.is_finite() || !y.is_finite() {
        return;
    }
    if MainThreadMarker::new().is_some() {
        if let Some(window) = app.get_webview_window("main") {
            let _ = with_native_window(&window, |_, native| {
                native.setFrameOrigin(NSPoint::new(x, y));
            });
        }
        return;
    }
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        if let Some(window) = handle.get_webview_window("main") {
            let _ = with_native_window(&window, |_, native| {
                native.setFrameOrigin(NSPoint::new(x, y));
            });
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn corners_use_global_appkit_coordinates() {
        let visible = NSRect::new(NSPoint::new(-2304.0, 120.0), NSSize::new(2304.0, 1250.0));
        let frame = bottom_right_frame(visible, NSSize::new(260.0, 410.0));
        assert_eq!(frame.origin, NSPoint::new(-288.0, 136.0));
    }

    #[test]
    fn drag_origin_clamp_respects_appkit_y_up_headroom_and_margins() {
        let union = NSRect::new(NSPoint::new(-2304.0, 0.0), NSSize::new(3816.0, 1416.0));
        let (x, y_top) = clamp_drag_origin(200.0, 2000.0, 420.0, 440.0, union);
        assert_eq!(x, 200.0);
        // 1416 - 440 + round(440 * 0.17) = 1051
        assert_eq!(y_top, 1051.0);

        let (x_left, y_bottom) = clamp_drag_origin(-5000.0, -900.0, 420.0, 440.0, union);
        // -2304 - round(420 * 0.28) = -2422 (allows >=24% deliberate Edge-Peek push)
        assert_eq!(x_left, -2422.0);
        // 0 + round(440 * 0.68) - 440 = -141
        assert_eq!(y_bottom, -141.0);
    }

    #[test]
    fn disconnected_preference_falls_back_to_primary() {
        let screen = |id: &str| Display {
            id: id.to_owned(),
            name: id.to_owned(),
            visible_frame: NSRect::default(),
        };
        let connected = [screen("main"), screen("external")];
        assert_eq!(
            target_display(&connected, Some("external")).unwrap().id,
            "external"
        );
        assert_eq!(
            target_display(&connected, Some("absent")).unwrap().id,
            "main"
        );
    }
}
