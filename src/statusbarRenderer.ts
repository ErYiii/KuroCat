/**
 * Status-bar (macOS menu bar) dynamic icon renderer.
 *
 * The desktop cat engine keeps its full animation state (gaze springs, key
 * bubbles, paw smear trails). This module samples the existing 2D canvas into
 * a tiny offscreen canvas, exports a PNG and hands it to Rust, which swaps the
 * tray icon at runtime. All failures are swallowed on purpose: a tray icon
 * frame must never break the desktop pet.
 */

import { invoke } from '@tauri-apps/api/core';
import type { KuroCatEngine } from './catEngine';

const PNG_DATA_PREFIX = 'data:image/png;base64,';
const ICON_COMMAND = 'set_statusbar_icon';
// Wide status-bar glyph: cat + full keyboard + mouse laid out horizontally.
// The tray status item width is driven by the PNG width, so this renders wider
// than tall on purpose.
const DEFAULT_ICON_WIDTH = 88;
const DEFAULT_ICON_HEIGHT = 88;
const DEFAULT_INTERVAL_MS = 75;
const MIN_FRAME_INTERVAL_MS = 66;
const MAX_PNG_BASE64_CHARS = 96 * 1024;
/** If the desktop rAF loop has not painted for this long, drive a frame here. */
const STALE_FRAME_MS = 250;

export interface StatusbarRendererOptions {
  /** The live 2D engine whose animation state is reused (never replaced). */
  engine: KuroCatEngine;
  /** Icon width in device pixels. Defaults to 176 (wide cat + keyboard + mouse). */
  width?: number;
  /** Icon height in device pixels. Defaults to 44 (Retina @2x). */
  height?: number;
  /** Wall-clock interval between icon frames. Defaults to 75ms (~13 FPS). */
  intervalMs?: number;
}

export interface StatusbarRenderer {
  /** Start or stop the thumbnail pipeline. */
  setEnabled(enabled: boolean): void;
  /** Ask for a frame immediately after real input (still respects the throttle). */
  requestFrame(): void;
  /** True while the pipeline is active. */
  isEnabled(): boolean;
  /** Release the timer. Called once when the webview is torn down. */
  dispose(): void;
}

/** FNV-1a style content hash; skips PNG encoding for unchanged frames. */
function hashPixels(data: Uint8ClampedArray): number {
  let hash = 2166136261;
  for (let i = 0; i < data.length; i += 4) {
    hash ^= data[i];
    hash = Math.imul(hash, 16777619);
    hash ^= data[i + 1];
    hash = Math.imul(hash, 16777619);
    hash ^= data[i + 2];
    hash = Math.imul(hash, 16777619);
    hash ^= data[i + 3];
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/**
 * Creates a self-contained status-bar renderer.
 *
 * Callers must stop the engine's own rAF loop (`engine.stop()`) before enabling
 * this renderer, because `tickOnce()` becomes the single source of animation
 * frames while the webview window is hidden.
 */
export function createStatusbarRenderer(options: StatusbarRendererOptions): StatusbarRenderer {
  const iconW = Math.max(16, Math.min(512, Math.round(options.width ?? DEFAULT_ICON_WIDTH)));
  const iconH = Math.max(16, Math.min(256, Math.round(options.height ?? DEFAULT_ICON_HEIGHT)));
  const intervalMs = Math.max(
    MIN_FRAME_INTERVAL_MS,
    Math.min(250, Math.round(options.intervalMs ?? DEFAULT_INTERVAL_MS)),
  );

  const iconCanvas = document.createElement('canvas');
  iconCanvas.width = iconW;
  iconCanvas.height = iconH;
  const iconCtx = iconCanvas.getContext('2d', { willReadFrequently: true });

  let enabled = false;
  let disposed = false;
  let timer: number | null = null;
  let firstFrameTimer: number | null = null;
  let lastTickAt = 0;
  let lastHash = -1;
  let sending = false;
  let pendingFrameId = 0;

  const clearFirstFrame = (): void => {
    if (firstFrameTimer !== null) {
      window.clearTimeout(firstFrameTimer);
      firstFrameTimer = null;
    }
  };

  /**
   * Samples the live 2D canvas into the tray icon. Every operation that can
   * touch a WebView backing store is inside one try/catch: a hidden or
   * transitioning canvas may be invalidated by the window-hide IPC, and a
   * synchronous readback failure must never escape into the UI event loop.
   */
  const capture = (): void => {
    if (!iconCtx || sending || disposed || !enabled) return;
    // Status-bar mode paints the compact glyph on its own square offscreen
    // canvas, so the desktop window can keep showing the full scene.
    const source = options.engine.getStatusbarSourceCanvas();
    const sourceW = source.width;
    const sourceH = source.height;
    // A hidden / 3D-switched canvas can carry a zeroed backing store. Sampling
    // it is useless and can stall WKWebView, so bail out before any 2D work.
    if (sourceW < 8 || sourceH < 8 || iconCanvas.width < 8 || iconCanvas.height < 8) return;

    let pngBase64 = '';
    try {
      iconCtx.clearRect(0, 0, iconW, iconH);
      iconCtx.save();
      iconCtx.imageSmoothingEnabled = true;
      iconCtx.imageSmoothingQuality = 'high';
      // Keep pupils, key-bubble labels and smear trails legible after heavy
      // downscaling. This only affects the thumbnail, never the desktop canvas.
      iconCtx.filter = 'contrast(1.16) saturate(1.1)';

      // The tray glyph must look exactly like the desktop pet: cat above the
      // keyboard with paws resting on the keys. Uniformly downscale the whole
      // scene (never stitch regions side by side).
      //
      // The crop is derived from the *layout* (cat + keyboard rectangles), never
      // from a pixel scan: a scan would include the animated cursor trail and
      // the cat's pose, making the glyph breathe (grow / shrink) every second.
      // A layout-based crop is stable and keeps the pet at full size.
      //
      // Compact mode samples its own square offscreen canvas, so the whole
      // image is already the glyph: blow it up edge to edge.
      const compact = Boolean(options.engine.statusbarCompact);
      if (compact) {
        iconCtx.drawImage(source, 0, 0, sourceW, sourceH, 0, 0, iconW, iconH);
      } else {
        const regions = options.engine.getStatusbarRegions();
        const cropX = Math.max(0, Math.min(sourceW, regions.keyboard.x));
        const cropY = Math.max(0, Math.min(sourceH, regions.cat.y));
        const cropRight = Math.min(
          sourceW,
          Math.max(regions.keyboard.x + regions.keyboard.w, regions.cat.x + regions.cat.w),
        );
        const cropBottom = Math.min(
          sourceH,
          Math.max(regions.keyboard.y + regions.keyboard.h, regions.cat.y + regions.cat.h),
        );
        const cropW = Math.max(1, cropRight - cropX);
        const cropH = Math.max(1, cropBottom - cropY);
        const fit = Math.min(iconW / cropW, iconH / cropH);
        const drawW = Math.max(1, Math.round(cropW * fit));
        const drawH = Math.max(1, Math.round(cropH * fit));
        const drawX = Math.floor((iconW - drawW) / 2);
        const drawY = Math.floor((iconH - drawH) / 2);
        iconCtx.drawImage(source, cropX, cropY, cropW, cropH, drawX, drawY, drawW, drawH);
      }
      iconCtx.restore();

      const pixels = iconCtx.getImageData(0, 0, iconW, iconH).data;
      const hash = hashPixels(pixels);
      if (hash === lastHash) return;
      lastHash = hash;

      const dataUrl = iconCanvas.toDataURL('image/png');
      pngBase64 = dataUrl.startsWith(PNG_DATA_PREFIX)
        ? dataUrl.slice(PNG_DATA_PREFIX.length)
        : '';
    } catch {
      // Silent degradation: keep the last icon and never interrupt the loop.
      return;
    }
    if (!pngBase64 || pngBase64.length > MAX_PNG_BASE64_CHARS) return;

    const frameId = ++pendingFrameId;
    sending = true;
    // Watchdog: an IPC command that never settles must not permanently suppress
    // future frames. The id guard prevents a stale settle from clearing a newer
    // in-flight frame.
    let watchdog: number | null = null;
    watchdog = window.setTimeout(() => {
      if (sending && pendingFrameId === frameId) sending = false;
    }, 1000);
    const settle = (): void => {
      if (watchdog !== null) {
        window.clearTimeout(watchdog);
        watchdog = null;
      }
      if (pendingFrameId === frameId) sending = false;
    };
    try {
      void invoke(ICON_COMMAND, { pngBase64 })
        .catch(() => {
          // Silent degradation: the tray keeps the last successfully applied icon.
        })
        .finally(settle);
    } catch {
      settle();
    }
  };

  const tick = (force: boolean): void => {
    if (!enabled || disposed || !iconCtx) return;
    const now = performance.now();
    const minimumGap = force ? MIN_FRAME_INTERVAL_MS : intervalMs;
    if (now - lastTickAt < minimumGap) return;
    lastTickAt = now;
    try {
      // The desktop window stays visible in status-bar mode, so its rAF loop
      // already renders both the full scene and the compact offscreen glyph.
      // Only drive the engine from here when that loop has stalled (occluded or
      // minimised window), otherwise the animation would advance twice per frame.
      if (now - options.engine.lastPresentAt > STALE_FRAME_MS) options.engine.tickOnce(now);
      capture();
    } catch {
      // Never let a status-bar frame interrupt the main pet loop.
    }
  };

  const setEnabled = (next: boolean): void => {
    if (disposed || enabled === next) return;
    enabled = next;
    clearFirstFrame();
    if (timer !== null) {
      window.clearInterval(timer);
      timer = null;
    }
    if (!enabled) {
      lastHash = -1;
      return;
    }
    lastTickAt = 0;
    // Never sample in the caller's stack. Enabling is triggered by the mode
    // event while Rust is still hiding the main window; a synchronous
    // getImageData/toDataURL there can block WKWebView. Defer one macrotask so
    // window visibility and event dispatch settle before the first frame.
    firstFrameTimer = window.setTimeout(() => {
      firstFrameTimer = null;
      if (enabled && !disposed) tick(true);
    }, 0);
    timer = window.setInterval(() => tick(false), intervalMs);
  };

  return {
    setEnabled,
    requestFrame: () => {
      if (enabled) tick(true);
    },
    isEnabled: () => enabled,
    dispose: () => {
      clearFirstFrame();
      if (timer !== null) window.clearInterval(timer);
      timer = null;
      enabled = false;
      disposed = true;
    },
  };
}
