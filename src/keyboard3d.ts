import * as THREE from 'three';
import {
  getKeyboardLayout,
  resolveKeyByVk,
  type KeyboardLayoutId,
  type KeySpec,
} from './keyboardLayout';
import type { KeyboardOrientation } from './catEngine';

export class Spring1D {
  public x: number;
  public v = 0;
  public hz: number;
  public damping: number;

  constructor(x = 0, hz = 2, damping = 0.7) {
    this.x = x;
    this.hz = hz;
    this.damping = damping;
  }

  public step(target: number, dt: number): number {
    const w = 2 * Math.PI * this.hz;
    const n = Math.max(1, Math.ceil(dt * 240));
    const h = dt / n;
    for (let i = 0; i < n; i++) {
      this.v += (w * w * (target - this.x) - 2 * this.damping * w * this.v) * h;
      this.x += this.v * h;
    }
    return this.x;
  }

  public kick(v: number): void {
    this.v += v;
  }

  public set(x: number): void {
    this.x = x;
    this.v = 0;
  }
}

export class Spring3D {
  public x: THREE.Vector3;
  public v = new THREE.Vector3();
  public hz: number;
  public damping: number;

  constructor(x: THREE.Vector3, hz = 3.2, damping = 0.78) {
    this.x = x.clone();
    this.hz = hz;
    this.damping = damping;
  }

  public step(target: THREE.Vector3, dt: number): THREE.Vector3 {
    const w = 2 * Math.PI * this.hz;
    const n = Math.max(1, Math.ceil(dt * 240));
    const h = dt / n;
    for (let i = 0; i < n; i++) {
      this.v.x += (w * w * (target.x - this.x.x) - 2 * this.damping * w * this.v.x) * h;
      this.v.y += (w * w * (target.y - this.x.y) - 2 * this.damping * w * this.v.y) * h;
      this.v.z += (w * w * (target.z - this.x.z) - 2 * this.damping * w * this.v.z) * h;
      this.x.x += this.v.x * h;
      this.x.y += this.v.y * h;
      this.x.z += this.v.z * h;
    }
    return this.x;
  }
}

export const approach = (rate: number, dt: number): number => 1 - Math.exp(-rate * dt);
export const clamp = (v: number, a: number, b: number): number => Math.max(a, Math.min(b, v));
export const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
export const smoothstep = (a: number, b: number, x: number): number => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/**
 * Lightweight static BufferGeometry merger (position + normal + optional vertex color)
 * to collapse static multi-mesh props (headset, keyboard chassis, whiskers, mouse seams) into single draw calls.
 */
export function mergeStaticGeometries(
  parts: Array<{ geo: THREE.BufferGeometry; matrix?: THREE.Matrix4; color?: string }>,
): THREE.BufferGeometry {
  let totalVerts = 0;
  let totalIndices = 0;
  let hasColor = false;

  const prepared = parts.map(({ geo, matrix, color }) => {
    const g = geo.clone();
    if (matrix) g.applyMatrix4(matrix);
    if (!g.attributes.normal) g.computeVertexNormals();
    if (color !== undefined) hasColor = true;
    const pos = g.attributes.position;
    const idx = g.getIndex();
    totalVerts += pos.count;
    totalIndices += idx ? idx.count : pos.count;
    return { g, color };
  });

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const colors = hasColor ? new Float32Array(totalVerts * 3) : null;
  const indices = totalVerts > 65535 ? new Uint32Array(totalIndices) : new Uint16Array(totalIndices);
  const tmpCol = new THREE.Color();

  let vOffset = 0;
  let iOffset = 0;
  for (const { g, color } of prepared) {
    const pos = g.attributes.position;
    const nrm = g.attributes.normal;
    const count = pos.count;
    for (let i = 0; i < count; i++) {
      const dst = (vOffset + i) * 3;
      positions[dst] = pos.getX(i);
      positions[dst + 1] = pos.getY(i);
      positions[dst + 2] = pos.getZ(i);
      normals[dst] = nrm.getX(i);
      normals[dst + 1] = nrm.getY(i);
      normals[dst + 2] = nrm.getZ(i);
    }
    if (colors) {
      tmpCol.set(color ?? '#ffffff');
      for (let i = 0; i < count; i++) {
        const dst = (vOffset + i) * 3;
        colors[dst] = tmpCol.r;
        colors[dst + 1] = tmpCol.g;
        colors[dst + 2] = tmpCol.b;
      }
    }
    const idx = g.getIndex();
    if (idx) {
      for (let i = 0; i < idx.count; i++) {
        indices[iOffset++] = idx.getX(i) + vOffset;
      }
    } else {
      for (let i = 0; i < count; i++) {
        indices[iOffset++] = vOffset + i;
      }
    }
    vOffset += count;
    g.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  if (colors) {
    merged.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  }
  merged.setIndex(new THREE.BufferAttribute(indices, 1));
  return merged;
}

/** Dynamic variable-radius 3D tube rebuilt cleanly in place each frame (zero GC churn, precomputed trig). */
export class TaperTube3D {
  public readonly mesh: THREE.Mesh;
  private readonly n: number;
  private readonly m: number;
  private readonly pts: THREE.Vector3[];
  private readonly cosTable: Float32Array;
  private readonly sinTable: Float32Array;
  private readonly T = new THREE.Vector3();
  private readonly N = new THREE.Vector3();
  private readonly B = new THREE.Vector3();
  private readonly tmp = new THREE.Vector3();

  constructor(segments: number, radial: number, material: THREE.Material, renderOrder = 0) {
    this.n = segments;
    this.m = radial;
    this.cosTable = new Float32Array(radial);
    this.sinTable = new Float32Array(radial);
    for (let j = 0; j < radial; j++) {
      const a = (j / radial) * Math.PI * 2;
      this.cosTable[j] = Math.cos(a);
      this.sinTable[j] = Math.sin(a);
    }

    const geo = new THREE.BufferGeometry();
    const count = (segments + 1) * radial;
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    geo.setAttribute(
      'along',
      new THREE.BufferAttribute(
        Float32Array.from({ length: count }, (_, k) => Math.floor(k / radial) / segments),
        1,
      ),
    );
    const index: number[] = [];
    for (let i = 0; i < segments; i++) {
      for (let j = 0; j < radial; j++) {
        const a = i * radial + j;
        const b = i * radial + ((j + 1) % radial);
        const c = a + radial;
        const d = b + radial;
        index.push(a, b, c, b, d, c);
      }
    }
    geo.setIndex(index);
    this.mesh = new THREE.Mesh(geo, material);
    this.mesh.renderOrder = renderOrder;
    this.mesh.frustumCulled = false;
    this.pts = Array.from({ length: segments + 1 }, () => new THREE.Vector3());
  }

  public update(
    point: (t: number, out: THREE.Vector3) => void,
    radius: (t: number) => number,
    grow: number | ((t: number) => number) = 0,
  ): void {
    const { n, m, pts, cosTable, sinTable, T, N, B, tmp } = this;
    for (let i = 0; i <= n; i++) point(i / n, pts[i]);
    const pos = this.mesh.geometry.attributes.position.array as Float32Array;
    const nrm = this.mesh.geometry.attributes.normal.array as Float32Array;
    const isGrowFn = typeof grow === 'function';
    for (let i = 0; i <= n; i++) {
      T.subVectors(pts[Math.min(n, i + 1)], pts[Math.max(0, i - 1)]).normalize();
      if (i === 0) {
        tmp.set(0, 1, 0);
        if (Math.abs(T.dot(tmp)) > 0.9) tmp.set(1, 0, 0);
        N.crossVectors(T, tmp).normalize();
      } else {
        B.crossVectors(N, T);
        N.crossVectors(T, B).normalize();
      }
      B.crossVectors(T, N).normalize();
      const u = i / n;
      const gVal = isGrowFn ? (grow as (t: number) => number)(u) : (grow as number);
      const r = Math.max(0.0008, radius(u) + gVal);
      const px = pts[i].x;
      const py = pts[i].y;
      const pz = pts[i].z;
      const nx = N.x;
      const ny = N.y;
      const nz = N.z;
      const bx = B.x;
      const by = B.y;
      const bz = B.z;
      for (let j = 0; j < m; j++) {
        const ca = cosTable[j];
        const sa = sinTable[j];
        const c = ca * r;
        const s = sa * r;
        const k = (i * m + j) * 3;
        pos[k] = px + nx * c + bx * s;
        pos[k + 1] = py + ny * c + by * s;
        pos[k + 2] = pz + nz * c + bz * s;
        nrm[k] = nx * ca + bx * sa;
        nrm[k + 1] = ny * ca + by * sa;
        nrm[k + 2] = nz * ca + bz * sa;
      }
    }
    this.mesh.geometry.attributes.position.needsUpdate = true;
    this.mesh.geometry.attributes.normal.needsUpdate = true;
  }
}

interface KeyEntry3D {
  spec: KeySpec;
  index: number;
  x: number;
  z: number;
  scaleX: number;
  scaleY: number;
  scaleZ: number;
  down: boolean;
  depth: number;
  glow: number;
}

interface KeyAtlasData {
  tex: THREE.CanvasTexture;
  rects: Map<string, [number, number, number, number]>;
  /** Safe neutral (cream, legend-free) UV rect used when a legend lookup misses. */
  fallback: [number, number, number, number];
}

interface AtlasTile {
  key: string;
  label: string;
  subLabel: string;
  icon: string | null;
  accent: 'base' | 'mod' | 'orange' | 'red';
}

const keyAtlasCache = new Map<string, KeyAtlasData>();
const miscTextureCache = new Map<string, THREE.CanvasTexture>();
/** Max anisotropy for the keycap atlas; set from the renderer when available, else 8. */
let atlasMaxAnisotropy = 8;

/**
 * Packs all unique keycap legends for a layout + orientation into ONE compact CanvasTexture atlas
 * (192x192 per tile for 3K Retina, linear-filtered without mipmaps -> ~14 MB VRAM instead of ~38 MB!), collapsing
 * 67-108 separate keycap textures and 201-324 draw calls into just 2 InstancedMesh draw calls total!
 */
/** Keys whose legend is a printed vector icon rather than text (K3 Max F-row + utilities). */
const ICON_KEY_IDS = new Set([
  'f1', 'f2', 'f3', 'f4', 'f5', 'f6', 'f7', 'f8', 'f9', 'f10', 'f11', 'f12',
  'prt', 'light',
]);

/** Icon-only keys: the glyph replaces the legend entirely (no text below it). */
const ICON_ONLY_IDS = new Set(['prt', 'light']);

function iconOf(spec: KeySpec, layoutId: KeyboardLayoutId): string | null {
  // Only the 75% replica prints vector glyphs; the 65% / 108% layouts keep text legends.
  if (layoutId !== '75') return null;
  return ICON_KEY_IDS.has(spec.id) ? spec.id : null;
}

/** `CanvasRenderingContext2D.roundRect` is Safari 16+; fall back to arcs on older WebKit. */
function roundRectPath(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  g.beginPath();
  if (typeof g.roundRect === 'function') {
    g.roundRect(x, y, w, h, r);
    return;
  }
  const rr = Math.min(r, w * 0.5, h * 0.5);
  g.moveTo(x + rr, y);
  g.lineTo(x + w - rr, y);
  g.arcTo(x + w, y, x + w, y + rr, rr);
  g.lineTo(x + w, y + h - rr);
  g.arcTo(x + w, y + h, x + w - rr, y + h, rr);
  g.lineTo(x + rr, y + h);
  g.arcTo(x, y + h, x, y + h - rr, rr);
  g.lineTo(x, y + rr);
  g.arcTo(x, y, x + rr, y, rr);
  g.closePath();
}

/**
 * Draws one Keychron-style function glyph centred on the current origin.
 * Stroke-based so it survives being minified to ~10px on the desktop model.
 */
function drawKeyIcon(g: CanvasRenderingContext2D, id: string, color: string): void {
  g.save();
  g.strokeStyle = color;
  g.fillStyle = color;
  g.lineWidth = 12;
  g.lineCap = 'round';
  g.lineJoin = 'round';

  const sun = (rayInner: number, rayOuter: number, rays: number, dot: boolean) => {
    g.beginPath();
    g.arc(0, 0, 23, 0, Math.PI * 2);
    g.stroke();
    for (let i = 0; i < rays; i++) {
      const a = (i / rays) * Math.PI * 2 - Math.PI / 2;
      const x0 = Math.cos(a) * rayInner;
      const y0 = Math.sin(a) * rayInner;
      if (dot) {
        g.beginPath();
        g.arc(x0, y0, 5, 0, Math.PI * 2);
        g.fill();
      } else {
        g.beginPath();
        g.moveTo(x0, y0);
        g.lineTo(Math.cos(a) * rayOuter, Math.sin(a) * rayOuter);
        g.stroke();
      }
    }
  };

  const speaker = (waves: number) => {
    g.beginPath();
    g.moveTo(-42, -14);
    g.lineTo(-24, -14);
    g.lineTo(-4, -36);
    g.lineTo(-4, 36);
    g.lineTo(-24, 14);
    g.lineTo(-42, 14);
    g.closePath();
    g.fill();
    for (let i = 0; i < waves; i++) {
      g.beginPath();
      g.arc(2, 0, 20 + i * 17, -Math.PI / 3, Math.PI / 3);
      g.stroke();
    }
  };

  const triangle = (dir: 1 | -1, x: number) => {
    g.beginPath();
    g.moveTo(x - 15 * dir, -20);
    g.lineTo(x + 15 * dir, 0);
    g.lineTo(x - 15 * dir, 20);
    g.closePath();
    g.fill();
  };

  const keyboardRect = () => {
    roundRectPath(g, -44, -18, 88, 44, 10);
    g.stroke();
  };

  switch (id) {
    case 'f1': // brightness down
      sun(30, 0, 8, true);
      break;
    case 'f2': // brightness up
      sun(32, 50, 8, false);
      break;
    case 'f3': { // mission control / window switcher: two offset panes
      roundRectPath(g, -38, -32, 52, 42, 8);
      g.stroke();
      roundRectPath(g, -10, -6, 52, 42, 8);
      g.stroke();
      break;
    }
    case 'f4': { // launchpad: 3x3 grid
      const s = 13;
      const gap = 21;
      for (let r = -1; r <= 1; r++) {
        for (let c = -1; c <= 1; c++) {
          roundRectPath(g, c * gap - s / 2, r * gap - s / 2, s, s, 4);
          g.fill();
        }
      }
      break;
    }
    case 'f5': // backlight down
      keyboardRect();
      g.beginPath();
      g.moveTo(-16, 4);
      g.lineTo(0, 20);
      g.lineTo(16, 4);
      g.stroke();
      break;
    case 'f6': // backlight up
      keyboardRect();
      g.beginPath();
      g.moveTo(-16, 20);
      g.lineTo(0, 4);
      g.lineTo(16, 20);
      g.stroke();
      break;
    case 'f7': // previous track
      triangle(-1, 6);
      triangle(-1, 34);
      break;
    case 'f8': // play / pause
      triangle(1, -18);
      g.beginPath();
      g.moveTo(12, -20);
      g.lineTo(12, 20);
      g.moveTo(30, -20);
      g.lineTo(30, 20);
      g.stroke();
      break;
    case 'f9': // next track
      triangle(1, -34);
      triangle(1, -6);
      break;
    case 'f10': // mute
      speaker(0);
      break;
    case 'f11': // volume down
      speaker(1);
      break;
    case 'f12': // volume up
      speaker(2);
      break;
    case 'prt': { // screenshot / snip
      roundRectPath(g, -34, -34, 68, 68, 10);
      g.stroke();
      g.beginPath();
      g.moveTo(-14, -14);
      g.lineTo(14, 14);
      g.moveTo(14, -14);
      g.lineTo(-14, 14);
      g.stroke();
      break;
    }
    case 'light': { // backlight bulb
      g.beginPath();
      g.arc(0, -6, 26, 0, Math.PI * 2);
      g.stroke();
      g.beginPath();
      g.moveTo(-11, 24);
      g.lineTo(11, 24);
      g.moveTo(-7, 36);
      g.lineTo(7, 36);
      g.stroke();
      break;
    }
    default:
      break;
  }
  g.restore();
}

/** Normalises a KeySpec accent into the four atlas colour classes. */
function accentOf(spec: KeySpec): 'base' | 'mod' | 'orange' | 'red' {
  return spec.accent === 'orange'
    ? 'orange'
    : spec.accent === 'red'
      ? 'red'
      : spec.accent === 'mod'
        ? 'mod'
        : 'base';
}

/** Legend text actually printed on the cap (space is blank). */
function legendOf(spec: KeySpec, layoutId: KeyboardLayoutId): { label: string; subLabel: string } {
  const icon = iconOf(spec, layoutId);
  return {
    label: spec.id === 'space' || ICON_ONLY_IDS.has(spec.id) ? '' : spec.label,
    // Icon keys print their glyph instead of a shifted symbol.
    subLabel: icon ? '' : spec.subLabel ?? '',
  };
}

/** Single source of truth for atlas tile keys — must be identical when writing AND reading. */
function atlasKeyOf(spec: KeySpec, layoutId: KeyboardLayoutId): string {
  const { label, subLabel } = legendOf(spec, layoutId);
  return `${label}|${subLabel}|${iconOf(spec, layoutId) ?? ''}|${accentOf(spec)}`;
}

function getKeycapAtlas(
  layoutId: KeyboardLayoutId,
  keys: readonly KeySpec[],
  rotated180: boolean,
): KeyAtlasData {  const cacheKey = `${layoutId}|${rotated180 ? 1 : 0}`;
  const cached = keyAtlasCache.get(cacheKey);
  if (cached) return cached;

  // Evict previously cached layout atlases so switching 65%/108% never leaks GPU VRAM!
  for (const [oldKey, oldEntry] of keyAtlasCache) {
    if (oldKey !== cacheKey) {
      oldEntry.tex.dispose();
      keyAtlasCache.delete(oldKey);
    }
  }

  const unique: AtlasTile[] = [];
  const seen = new Set<string>();
  for (const spec of keys) {
    const accent = accentOf(spec);
    const { label, subLabel } = legendOf(spec, layoutId);
    const icon = iconOf(spec, layoutId);
    const tk = `${label}|${subLabel}|${icon ?? ''}|${accent}`;
    if (!seen.has(tk)) {
      seen.add(tk);
      unique.push({ key: tk, label, subLabel, icon, accent });
    }
  }

  // Place accent tiles (orange + K3 Max red) on their own isolated bottom row so
  // texture filtering never bleeds their colour onto the cream keys!
  const nonAccent = unique.filter((u) => u.accent !== 'orange' && u.accent !== 'red');
  const accentOnly = unique.filter((u) => u.accent === 'orange' || u.accent === 'red');

  // Reserve one legend-free cream tile as the safe fallback for any lookup miss.
  // (Without this, a miss would sample the red accent row and paint keys solid red.)
  const FALLBACK_KEY = '__blank__';
  nonAccent.push({ key: FALLBACK_KEY, label: '', subLabel: '', icon: null, accent: 'base' });

  const CELL = 192;
  const cols = nonAccent.length <= 56 ? 8 : 12;
  const nonAccentRows = Math.ceil(nonAccent.length / cols);
  const totalRows = Math.max(1, nonAccentRows + (accentOnly.length > 0 ? 1 : 0));
  const atlasW = cols * CELL;
  const atlasH = totalRows * CELL;

  const c = document.createElement('canvas');
  c.width = atlasW;
  c.height = atlasH;
  const g = c.getContext('2d')!;
  g.fillStyle = '#f7f5ef';
  g.fillRect(0, 0, atlasW, atlasH);

  const rects = new Map<string, [number, number, number, number]>();
  const PAD = 15;

  const paintTile = (item: AtlasTile, col: number, row: number) => {
    const ox = col * CELL;
    const oy = row * CELL;

    g.fillStyle =
      item.accent === 'orange'
        ? '#f59b2e'
        : item.accent === 'red'
          ? '#e0443c'
          : item.accent === 'mod'
            ? '#d7d7d1'
            : '#f7f5ef';
    g.fillRect(ox, oy, CELL, CELL);

    // Top-lit gradient for the low-profile chiclet keycap.
    const grad = g.createLinearGradient(0, oy + PAD, 0, oy + CELL - PAD);
    grad.addColorStop(0, 'rgba(255,255,255,0.34)');
    grad.addColorStop(0.55, 'rgba(255,255,255,0.04)');
    grad.addColorStop(1, 'rgba(0,0,0,0.10)');
    g.fillStyle = grad;
    g.fillRect(ox, oy, CELL, CELL);

    // Subtle concave dish highlight: a soft radial sheen just above centre.
    const dish = g.createRadialGradient(
      ox + CELL * 0.5, oy + CELL * 0.40, CELL * 0.04,
      ox + CELL * 0.5, oy + CELL * 0.50, CELL * 0.46,
    );
    dish.addColorStop(0, 'rgba(255,255,255,0.18)');
    dish.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = dish;
    g.fillRect(ox, oy, CELL, CELL);

    // Faint inner rim shadow makes the recessed top face read at a glance.
    const rim = CELL * 0.055;
    g.strokeStyle = 'rgba(0,0,0,0.06)';
    g.lineWidth = rim;
    g.strokeRect(
      ox + PAD + rim * 0.5,
      oy + PAD + rim * 0.5,
      CELL - PAD * 2 - rim,
      CELL - PAD * 2 - rim,
    );

    const inkColor = item.accent === 'orange' || item.accent === 'red' ? '#ffffff' : '#2b2d34';
    if (item.icon || item.label || item.subLabel) {
      g.save();
      g.translate(ox + CELL * 0.5, oy + CELL * 0.5);
      if (rotated180) g.rotate(Math.PI);
      const len = item.label.length;
      const stacked = Boolean(item.icon || item.subLabel);
      // Two-line legends (75% shifted symbols / F-row icons) use smaller, stacked glyphs.
      const fontSize = stacked
        ? len >= 4 ? 40 : len === 3 ? 46 : len === 2 ? 54 : 64
        : len >= 4 ? 44 : len === 3 ? 52 : len === 2 ? 64 : 78;
      g.fillStyle = inkColor;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      if (item.icon) {
        g.save();
        g.translate(0, -CELL * 0.17);
        g.scale(0.62, 0.62);
        drawKeyIcon(g, item.icon, inkColor);
        g.restore();
      } else if (item.subLabel) {
        g.font = `600 38px "Segoe UI", system-ui, sans-serif`;
        g.fillText(item.subLabel, 0, -CELL * 0.19);
      }
      if (item.label) {
        const maxW = CELL - PAD * 2 - 10;
        let fs = fontSize;
        g.font = `700 ${fs}px "Segoe UI", system-ui, sans-serif`;
        const w = g.measureText(item.label).width;
        if (w > maxW) {
          fs = Math.max(20, Math.floor(fs * (maxW / w)));
          g.font = `700 ${fs}px "Segoe UI", system-ui, sans-serif`;
        }
        g.fillText(item.label, 0, stacked ? CELL * 0.13 : 3);
      }
      g.restore();
    }

    // CanvasTexture uses flipY = true: canvas y=0 -> v=1, y=atlasH -> v=0
    const u0 = (ox + PAD) / atlasW;
    const du = (CELL - PAD * 2) / atlasW;
    const v0 = 1.0 - (oy + CELL - PAD) / atlasH;
    const dv = (CELL - PAD * 2) / atlasH;
    rects.set(item.key, [u0, v0, du, dv]);
  };

  for (let i = 0; i < nonAccent.length; i++) {
    paintTile(nonAccent[i], i % cols, Math.floor(i / cols));
  }
  if (accentOnly.length > 0) {
    const accentRow = totalRows - 1;
    // Neutral backdrop: each tile fully repaints its own cell, so a red tile
    // sitting next to an orange tile stays crisp (no colour bleed).
    g.fillStyle = '#f7f5ef';
    g.fillRect(0, accentRow * CELL, atlasW, CELL);
    for (let i = 0; i < accentOnly.length; i++) {
      paintTile(accentOnly[i], i % cols, accentRow);
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.generateMipmaps = false;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = atlasMaxAnisotropy;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  const entry: KeyAtlasData = {
    tex,
    rects,
    fallback: rects.get(FALLBACK_KEY) ?? [0, 0, 0.1, 0.1],
  };
  keyAtlasCache.set(cacheKey, entry);
  return entry;
}

export function disposeKeyboardCaches(): void {
  for (const entry of keyAtlasCache.values()) {
    entry.tex.dispose();
  }
  keyAtlasCache.clear();
  for (const tex of miscTextureCache.values()) {
    tex.dispose();
  }
  miscTextureCache.clear();
}

function makeSoftShadowTexture(): THREE.CanvasTexture {
  const hit = miscTextureCache.get('shadow:desk');
  if (hit) return hit;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(128, 128, 22, 128, 128, 122);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.44)');
  grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.20)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  miscTextureCache.set('shadow:desk', tex);
  return tex;
}

function makePrivacyTexture(): THREE.CanvasTexture {
  const hit = miscTextureCache.get('privacy:shield');
  if (hit) return hit;
  const pCanvas = document.createElement('canvas');
  pCanvas.width = 512;
  pCanvas.height = 160;
  const pg = pCanvas.getContext('2d')!;
  pg.fillStyle = 'rgba(15, 20, 32, 0.88)';
  pg.fillRect(0, 0, 512, 160);
  pg.strokeStyle = 'rgba(244, 114, 182, 0.65)';
  pg.lineWidth = 6;
  pg.strokeRect(6, 6, 500, 148);
  pg.font = 'bold 34px "Segoe UI", "PingFang SC", sans-serif';
  pg.fillStyle = '#fbcfe8';
  pg.textAlign = 'center';
  pg.textBaseline = 'middle';
  pg.fillText('🔒 密码防偷窥 · 已隐藏按键', 256, 80);
  const pTex = new THREE.CanvasTexture(pCanvas);
  pTex.colorSpace = THREE.SRGBColorSpace;
  miscTextureCache.set('privacy:shield', pTex);
  return pTex;
}

function makeMouseLabelTexture(char: 'L' | 'R', rotated180: boolean): THREE.CanvasTexture {
  const key = `mouse:${char}:${rotated180 ? 1 : 0}`;
  const hit = miscTextureCache.get(key);
  if (hit) return hit;
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const g = c.getContext('2d')!;
  g.save();
  g.translate(32, 32);
  if (rotated180) g.rotate(Math.PI);
  g.font = '800 36px "Segoe UI", system-ui, sans-serif';
  g.fillStyle = 'rgba(42, 46, 56, 0.56)';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(char, 0, 2);
  g.restore();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  miscTextureCache.set(key, tex);
  return tex;
}

/**
 * Trace a simplified Apple silhouette (a bitten body + a leaf) into a 2D context.
 * Coordinates are normalised around the origin in a ~100x100 box.
 */
function traceAppleSilhouette(g: CanvasRenderingContext2D, scale: number, color: string): void {
  g.scale(scale, scale);
  g.fillStyle = color;
  g.beginPath();
  g.moveTo(0, -30);
  g.bezierCurveTo(-13, -38, -31, -31, -39, -15);
  g.bezierCurveTo(-49, 5, -40, 32, -21, 40);
  g.bezierCurveTo(-11, 45, -4, 39, 4, 40);
  g.bezierCurveTo(12, 41, 17, 47, 27, 43);
  g.bezierCurveTo(40, 39, 47, 26, 46, 12);
  // Bite: concave notch in the upper-right edge.
  g.bezierCurveTo(45, 3, 35, -1, 31, 6);
  g.bezierCurveTo(35, -5, 41, -13, 39, -19);
  g.bezierCurveTo(37, -26, 31, -30, 24, -30);
  g.bezierCurveTo(16, -30, 10, -26, 4, -28);
  g.bezierCurveTo(2, -29, 1, -30, 0, -30);
  g.closePath();
  g.fill();
  // Leaf
  g.beginPath();
  g.moveTo(3, -31);
  g.bezierCurveTo(5, -45, 17, -53, 28, -50);
  g.bezierCurveTo(24, -38, 14, -33, 3, -31);
  g.closePath();
  g.fill();
}

/** Grey Apple-logo silhouette for the 3D Magic Mouse palm rest. */
function makeAppleLogoTexture(): THREE.CanvasTexture {
  const key = 'mouse:apple-logo';
  const hit = miscTextureCache.get(key);
  if (hit) return hit;
  const S = 128;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const g = c.getContext('2d')!;
  g.clearRect(0, 0, S, S);
  g.save();
  g.translate(S / 2, S / 2 + 3);
  traceAppleSilhouette(g, 1.05, 'rgba(205, 205, 201, 0.42)'); // very faint — a real Magic Mouse logo is a subtle etch, and the app's near-horizontal camera foreshortens any surface mark
  g.restore();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  miscTextureCache.set(key, tex);
  return tex;
}

function makeRoundedSlabGeo(w: number, d: number, h: number, r: number, y: number): THREE.ExtrudeGeometry {
  const s = new THREE.Shape();
  const x0 = -w / 2;
  const z0 = -d / 2;
  s.moveTo(x0 + r, z0);
  s.lineTo(x0 + w - r, z0);
  s.quadraticCurveTo(x0 + w, z0, x0 + w, z0 + r);
  s.lineTo(x0 + w, z0 + d - r);
  s.quadraticCurveTo(x0 + w, z0 + d, x0 + w - r, z0 + d);
  s.lineTo(x0 + r, z0 + d);
  s.quadraticCurveTo(x0, z0 + d, x0, z0 + d - r);
  s.lineTo(x0, z0 + r);
  s.quadraticCurveTo(x0, z0, x0 + r, z0);
  const g = new THREE.ExtrudeGeometry(s, { depth: h, bevelEnabled: false, curveSegments: 6 });
  g.rotateX(Math.PI / 2);
  g.translate(0, y + h, 0);
  return g;
}

function createInstancedKeyTopMaterial(atlasTex: THREE.CanvasTexture): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uAtlas: { value: atlasTex },
    },
    vertexShader: `
      attribute vec4 aUvRect;
      attribute vec3 aTint;
      varying vec2 vAtlasUv;
      varying vec3 vTint;
      void main() {
        vAtlasUv = aUvRect.xy + uv * aUvRect.zw;
        vTint = aTint;
        vec4 mvPosition = vec4(position, 1.0);
        #ifdef USE_INSTANCING
          mvPosition = instanceMatrix * mvPosition;
        #endif
        mvPosition = modelViewMatrix * mvPosition;
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: `
      uniform sampler2D uAtlas;
      varying vec2 vAtlasUv;
      varying vec3 vTint;
      void main() {
        vec4 texel = texture2D(uAtlas, vAtlasUv);
        gl_FragColor = vec4(texel.rgb * vTint, 1.0);
        #include <colorspace_fragment>
      }
    `,
  });
}

/**
 * KuroCat's iconic clean desktop gear in real 3D:
 * - Slightly canted matte-charcoal mechanical keyboard rendered with 2 InstancedMeshes + 1 Texture Atlas
 * - Cordless oval split-plate L/R mini mouse with engraved L/R & dual-color highlight
 */
export class KeyboardAndMouse3D {
  public readonly boardGroup = new THREE.Group();
  public readonly mouseGroup = new THREE.Group();
  public readonly deskGroup = new THREE.Group();

  private readonly capSideGeo: THREE.CylinderGeometry;
  private readonly capTopBaseGeo: THREE.PlaneGeometry;
  private readonly capSideMat = new THREE.MeshBasicMaterial({ color: '#ffffff' });
  private readonly chassisMat = new THREE.MeshBasicMaterial({ vertexColors: true });
  private readonly kbShadowMat: THREE.MeshBasicMaterial;
  private readonly shadowTex = makeSoftShadowTexture();

  private readonly sideColorBase = new THREE.Color('#dad7cd');
  private readonly sideColorMod = new THREE.Color('#c4c0b4');
  private readonly sideColorOrange = new THREE.Color('#c4741a');
  private readonly sideColorRed = new THREE.Color('#a81c1c');
  private readonly whiteColor = new THREE.Color('#ffffff');

  private keys = new Map<string, KeyEntry3D>();
  private activeKeys = new Set<KeyEntry3D>();
  private sideInstanced: THREE.InstancedMesh | null = null;
  private topInstanced: THREE.InstancedMesh | null = null;
  private topTintAttr: THREE.InstancedBufferAttribute | null = null;
  private topTintArray: Float32Array | null = null;
  private boardDisposables: Array<{ dispose(): void }> = [];

  private layoutId: KeyboardLayoutId = '65';
  private orientation: KeyboardOrientation = 'cat';
  private hitColor = new THREE.Color('#d4f044');
  private rightBtnColor = new THREE.Color('#ff7b3b');
  private boardH = 0.115;
  private capH = 0.056;
  private boardWidth = 2.4;

  // Scratch objects (zero per-frame GC allocations)
  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpScale = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpMat = new THREE.Matrix4();
  private readonly tmpCol = new THREE.Color();

  // Cordless 3D KuroCat Mini Mouse
  private readonly mouseShape = new THREE.Group();
  private readonly mouseBodyMat: THREE.MeshBasicMaterial;
  private readonly leftBtnMat: THREE.MeshBasicMaterial;
  private readonly rightBtnMat: THREE.MeshBasicMaterial;
  private readonly wheelMat: THREE.MeshBasicMaterial;
  private readonly mouseLabelLMat: THREE.MeshBasicMaterial;
  private readonly mouseLabelRMat: THREE.MeshBasicMaterial;
  private readonly mouseHome = new THREE.Vector3(-1.32, 0.015, 1.04);
  private readonly mouseOffset = new THREE.Vector3();
  private readonly mouseTarget = new THREE.Vector3();
  private readonly mouseFollow = new Spring3D(new THREE.Vector3(), 5.5, 0.78);
  private leftPress = 0;
  private rightPress = 0;
  private wheelGlow = 0;
  private lastDeskHopY = Number.NaN;

  private privacyPlate: THREE.Mesh | null = null;
  private privacyMat: THREE.MeshBasicMaterial;

  constructor(scene: THREE.Scene, maxAnisotropy = 8) {
    // Use the renderer's real anisotropy when provided; fall back to 8.
    atlasMaxAnisotropy = Number.isFinite(maxAnisotropy) ? Math.max(1, maxAnisotropy) : 8;

    // Open-ended 4-sided beveled keycap frustum (no invisible underside!)
    this.capSideGeo = new THREE.CylinderGeometry(Math.SQRT1_2 * 0.80, Math.SQRT1_2, 1, 4, 1, true);
    this.capSideGeo.rotateY(Math.PI / 4);
    this.capSideGeo.translate(0, 0.5, 0);

    // Exact square top face matching the frustum top corners (+-0.40 at y=1.0)
    this.capTopBaseGeo = new THREE.PlaneGeometry(0.80, 0.80);
    this.capTopBaseGeo.rotateX(-Math.PI / 2);
    this.capTopBaseGeo.translate(0, 1.0, 0);

    this.kbShadowMat = new THREE.MeshBasicMaterial({
      map: this.shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.72,
    });
    this.privacyMat = new THREE.MeshBasicMaterial({
      map: makePrivacyTexture(),
      transparent: true,
      opacity: 0,
      depthTest: false,
    });

    // Subtle playful KuroCat keyboard tilt matching original catEngine.ts
    this.boardGroup.position.set(0.24, 0.015, 1.08);
    this.boardGroup.rotation.set(0.06, -0.042, 0);
    this.deskGroup.add(this.boardGroup);

    // Build Cordless KuroCat Oval Split-Plate Mini Mouse
    this.mouseGroup.position.copy(this.mouseHome);
    this.mouseShape.rotation.y = -0.10;
    this.mouseGroup.add(this.mouseShape);

    const MW = 0.165;
    const MH = 0.098;
    const ML = 0.228;
    const domeGeo = new THREE.SphereGeometry(1, 28, 16, 0, Math.PI * 2, 0, Math.PI / 2);
    const q = domeGeo.attributes.position;
    const colors: number[] = [];
    const topC = new THREE.Color('#f7f7f2');
    const sideC = new THREE.Color('#cbc8be');
    const c = new THREE.Color();
    for (let i = 0; i < q.count; i++) {
      const x = q.getX(i);
      const y = q.getY(i);
      const z = q.getZ(i);
      q.setXYZ(i, x * (1 - 0.07 * z), y * (1 - 0.12 * z), z);
      c.copy(sideC).lerp(topC, smoothstep(0.08, 0.76, y));
      colors.push(c.r, c.g, c.b);
    }
    domeGeo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));

    const mouseShadow = new THREE.Mesh(
      new THREE.PlaneGeometry(MW * 3.1, ML * 2.8),
      new THREE.MeshBasicMaterial({ map: this.shadowTex, transparent: true, depthWrite: false, opacity: 0.78 }),
    );
    mouseShadow.rotation.x = -Math.PI / 2;
    mouseShadow.position.set(0, 0.002, 0.012);

    const baseSkirt = new THREE.Mesh(
      new THREE.CylinderGeometry(MW * 0.96, MW * 0.92, 0.018, 24),
      new THREE.MeshBasicMaterial({ color: '#b7b5ac' }),
    );
    baseSkirt.scale.set(1, 1, ML / MW);
    baseSkirt.position.y = 0.008;

    this.mouseBodyMat = new THREE.MeshBasicMaterial({ vertexColors: true, color: '#ffffff' });
    const dome = new THREE.Mesh(domeGeo, this.mouseBodyMat);
    dome.scale.set(MW, MH, ML);
    dome.position.y = 0.012;

    const onTop = (x: number, z: number) =>
      0.012 +
      MH *
        (1 - (0.12 * z) / ML) *
        Math.sqrt(Math.max(0, 1 - (x / (MW * (1 - (0.07 * z) / ML))) ** 2 - (z / ML) ** 2));

    // Magic Mouse has NO vertical left/right button seam — the whole top is one
    // continuous glass touch surface. The only real seam is the subtle front
    // edge of the touch surface / battery cover near the nose. Keep just that
    // single faint horizontal line; a vertical seam reads as a generic mouse.
    const seamMat = new THREE.MeshBasicMaterial({ color: '#b9babf', depthTest: true });
    const hSeam = new TaperTube3D(14, 4, seamMat, 6);
    hSeam.update(
      (t, out) => {
        const x = mix(-MW * 0.88, MW * 0.88, t);
        const z = -ML * 0.62 + 0.010 * Math.cos(Math.PI * (t - 0.5));
        out.set(x, onTop(x, z) + 0.003, z);
      },
      () => 0.0026,
    );
    const seamsMesh = new THREE.Mesh(hSeam.mesh.geometry, seamMat);
    hSeam.mesh.geometry.dispose();
    seamsMesh.renderOrder = 6;

    this.wheelMat = new THREE.MeshBasicMaterial({ color: '#555966', depthTest: true });
    const wheel = new THREE.Mesh(new THREE.SphereGeometry(1, 14, 8), this.wheelMat);
    wheel.scale.set(0.016, 0.013, 0.036);
    wheel.position.set(0, onTop(0, ML * 0.44) + 0.005, ML * 0.44);
    wheel.renderOrder = 7;
    // The Magic Mouse has no scroll wheel: keep the mesh for scroll-flash
    // bookkeeping but never draw it, so the logo reads as the only top mark.
    wheel.visible = false;

    // Curved surface-hugging LMB (+X in cat-facing) & RMB (-X in cat-facing) highlight plates
    const makeBtnPatch = (sideSign: -1 | 1) => {
      const geo = new THREE.PlaneGeometry(1, 1, 8, 8);
      const pos = geo.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const u = pos.getX(i) + 0.5;
        const v = pos.getY(i) + 0.5;
        const ang = (1 - v) * (Math.PI * 0.46);
        const rad = 0.08 + u * 0.85;
        const x = sideSign * Math.max(0.010, Math.cos(ang) * rad * MW * 0.92);
        const z = Math.max(0.004, Math.sin(ang) * rad * ML * 0.92);
        pos.setXYZ(i, x, onTop(x, z) + 0.004, z);
      }
      geo.computeVertexNormals();
      return geo;
    };

    this.leftBtnMat = new THREE.MeshBasicMaterial({
      color: '#d4f044',
      transparent: true,
      opacity: 0,
      depthTest: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const leftBtn = new THREE.Mesh(makeBtnPatch(1), this.leftBtnMat);
    leftBtn.renderOrder = 5;
    leftBtn.visible = false;

    this.rightBtnMat = new THREE.MeshBasicMaterial({
      color: '#ff7b3b',
      transparent: true,
      opacity: 0,
      depthTest: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const rightBtn = new THREE.Mesh(makeBtnPatch(-1), this.rightBtnMat);
    rightBtn.renderOrder = 5;
    rightBtn.visible = false;

    // Magic Mouse has no L/R legends: keep these materials hidden so the logo
    // is the only mark on the palm rest. Press feedback uses leftBtn/rightBtn.
    this.mouseLabelLMat = new THREE.MeshBasicMaterial({
      map: makeMouseLabelTexture('L', true),
      transparent: true,
      opacity: 0,
      depthTest: true,
      depthWrite: false,
    });
    this.mouseLabelRMat = new THREE.MeshBasicMaterial({
      map: makeMouseLabelTexture('R', true),
      transparent: true,
      opacity: 0,
      depthTest: true,
      depthWrite: false,
    });
    const lblGeo = new THREE.PlaneGeometry(0.068, 0.068);
    lblGeo.rotateX(-Math.PI / 2);
    const lblL = new THREE.Mesh(lblGeo, this.mouseLabelLMat);
    lblL.position.set(MW * 0.42, onTop(MW * 0.42, ML * 0.48) + 0.009, ML * 0.48);
    lblL.renderOrder = 8;
    const lblR = new THREE.Mesh(lblGeo, this.mouseLabelRMat);
    lblR.position.set(-MW * 0.42, onTop(-MW * 0.42, ML * 0.48) + 0.009, ML * 0.48);
    lblR.renderOrder = 8;

    // Apple logo on the palm rest, just below centre. Kept clear of the
    // button seam (z ~ -0.01) and the hidden L/R labels so it reads cleanly.
    const logoMat = new THREE.MeshBasicMaterial({
      map: makeAppleLogoTexture(),
      transparent: true,
      depthTest: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    // Lay the decal flat on the dome: a tilted plane floats visibly above the
    // shell at this camera angle. The app camera is nearly horizontal, so any
    // surface mark is foreshortened — keep the logo small and very faint (see
    // makeAppleLogoTexture) so it reads as a subtle etch, not a grey blob.
    const logoGeo = new THREE.PlaneGeometry(0.055, 0.055, 10, 10);
    logoGeo.rotateX(-Math.PI / 2);
    const lp = logoGeo.attributes.position;
    const logoZ = -ML * 0.15;
    for (let i = 0; i < lp.count; i += 1) {
      const x = lp.getX(i);
      const z = lp.getZ(i) + logoZ;
      lp.setY(i, onTop(x, z) + 0.005);
      lp.setZ(i, z);
    }
    lp.needsUpdate = true;
    logoGeo.computeVertexNormals();
    const logo = new THREE.Mesh(logoGeo, logoMat);
    logo.renderOrder = 9;

    this.mouseShape.add(
      mouseShadow,
      baseSkirt,
      dome,
      leftBtn,
      rightBtn,
      seamsMesh,
      wheel,
      lblL,
      lblR,
      logo,
    );
    this.mouseShape.userData.leftBtn = leftBtn;
    this.mouseShape.userData.rightBtn = rightBtn;
    this.deskGroup.add(this.mouseGroup);

    scene.add(this.deskGroup);
    this.rebuildBoard('65', 'cat');
  }

  public setAccentColors(primaryHex: string, rightHex: string): void {
    this.hitColor.set(primaryHex);
    this.rightBtnColor.set(rightHex);
    this.leftBtnMat.color.set(primaryHex);
    this.rightBtnMat.color.set(rightHex);
  }

  public setStyle(style: '3d' | '2d'): void {
    const is3D = style === '3d';
    this.mouseBodyMat.vertexColors = is3D;
    this.mouseBodyMat.color.set(is3D ? '#ffffff' : '#f4f4f0');
    this.mouseBodyMat.needsUpdate = true;
  }

  public rebuildBoard(layoutId: KeyboardLayoutId, orientation: KeyboardOrientation): void {
    // Skip redundant rebuild if nothing changed and meshes already exist
    if (this.sideInstanced && this.layoutId === layoutId && this.orientation === orientation) {
      return;
    }

    this.layoutId = layoutId;
    this.orientation = orientation;
    this.keys.clear();
    this.activeKeys.clear();

    while (this.boardGroup.children.length > 0) {
      this.boardGroup.remove(this.boardGroup.children[0]);
    }
    for (const d of this.boardDisposables) {
      d.dispose();
    }
    this.boardDisposables.length = 0;

    const layout = getKeyboardLayout(layoutId);
    const is108 = layoutId === '108';
    const isCatFacing = orientation === 'cat';

    // Keep mouse cat-facing in both keyboard orientations (#92) so the paw rests on the palm heel without covering RMB
    this.mouseShape.rotation.y = -0.10;
    this.mouseLabelLMat.map = makeMouseLabelTexture('L', true);
    this.mouseLabelRMat.map = makeMouseLabelTexture('R', true);
    this.mouseLabelLMat.needsUpdate = true;
    this.mouseLabelRMat.needsUpdate = true;

    const U = is108 ? 0.122 : 0.150;
    const CAP = U * 0.87;
    const W = layout.totalUnits * U + 0.14;
    const D = layout.totalRows * U + 0.14;
    this.boardWidth = W;
    this.boardH = 0.112;
    this.capH = is108 ? 0.048 : 0.056;

    this.boardGroup.position.set(0.24, 0.015, 1.08);
    this.mouseHome.set(is108 ? -1.46 : -1.16, 0.015, 0.96);

    // Soft grounded desk shadow under keyboard
    const kbShadowGeo = new THREE.PlaneGeometry(W * 1.18, D * 1.38);
    const kbShadow = new THREE.Mesh(kbShadowGeo, this.kbShadowMat);
    kbShadow.rotation.x = -Math.PI / 2;
    kbShadow.position.set(0, 0.002, 0.025);
    this.boardDisposables.push(kbShadowGeo);

    // Merge baseChassis + topBezel + plate into 1 single vertex-colored draw call!
    const baseGeo = makeRoundedSlabGeo(W, D, this.boardH, 0.068, 0);
    const bezelGeo = makeRoundedSlabGeo(W - 0.014, D - 0.014, 0.014, 0.060, this.boardH - 0.008);
    const plateGeo = makeRoundedSlabGeo(W - 0.062, D - 0.062, 0.008, 0.044, this.boardH + 0.004);
    const chassisGeo = mergeStaticGeometries([
      // Light aluminium deck to match the user's white/silver Keychron K3 Max.
      // The base is a touch darker than the bezel so the side wall still reads
      // as a solid slab under the keycaps.
      { geo: baseGeo, color: '#c9c9c3' },
      { geo: bezelGeo, color: '#e4e4de' },
      { geo: plateGeo, color: '#b6b6b0' },
    ]);
    baseGeo.dispose();
    bezelGeo.dispose();
    plateGeo.dispose();
    const chassisMesh = new THREE.Mesh(chassisGeo, this.chassisMat);
    this.boardDisposables.push(chassisGeo);
    this.boardGroup.add(kbShadow, chassisMesh);

    // Single Texture Atlas + 2 InstancedMeshes for ALL 67 or 108 keycaps (2 draw calls total!)
    const keyCount = layout.keys.length;
    const atlas = getKeycapAtlas(layoutId, layout.keys, isCatFacing);

    const sideInst = new THREE.InstancedMesh(this.capSideGeo, this.capSideMat, keyCount);
    sideInst.frustumCulled = false;

    const topGeo = this.capTopBaseGeo.clone();
    const uvRects = new Float32Array(keyCount * 4);
    const tints = new Float32Array(keyCount * 3);
    const uvAttr = new THREE.InstancedBufferAttribute(uvRects, 4);
    const tintAttr = new THREE.InstancedBufferAttribute(tints, 3);
    tintAttr.setUsage(THREE.DynamicDrawUsage);
    topGeo.setAttribute('aUvRect', uvAttr);
    topGeo.setAttribute('aTint', tintAttr);

    const topMat = createInstancedKeyTopMaterial(atlas.tex);
    const topInst = new THREE.InstancedMesh(topGeo, topMat, keyCount);
    topInst.frustumCulled = false;
    this.boardDisposables.push(topGeo, topMat);

    const baseY = this.boardH + 0.008;
    for (let i = 0; i < keyCount; i++) {
      const spec = layout.keys[i];
      const rY = spec.rowY ?? spec.row;
      const rSpan = spec.rowSpan ?? 1;
      const uCenter = spec.uStart + spec.uWidth * 0.5;
      const rCenter = rY + rSpan * 0.5;

      const screenU = isCatFacing ? layout.totalUnits - uCenter : uCenter;
      const screenR = isCatFacing ? layout.totalRows - rCenter : rCenter;

      const x = (screenU - layout.totalUnits * 0.5) * U;
      const z = (screenR - layout.totalRows * 0.5) * U;
      const scaleX = Math.max(0.06, spec.uWidth * U - (U - CAP));
      const scaleY = this.capH;
      const scaleZ = Math.max(0.06, rSpan * U - (U - CAP));

      this.tmpPos.set(x, baseY, z);
      this.tmpScale.set(scaleX, scaleY, scaleZ);
      this.tmpMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
      sideInst.setMatrixAt(i, this.tmpMat);
      topInst.setMatrixAt(i, this.tmpMat);

      const accent = accentOf(spec);
      sideInst.setColorAt(
        i,
        accent === 'orange'
          ? this.sideColorOrange
          : accent === 'red'
            ? this.sideColorRed
            : accent === 'mod'
              ? this.sideColorMod
              : this.sideColorBase,
      );

      const rect = atlas.rects.get(atlasKeyOf(spec, layoutId)) ?? atlas.fallback;
      uvRects[i * 4] = rect[0];
      uvRects[i * 4 + 1] = rect[1];
      uvRects[i * 4 + 2] = rect[2];
      uvRects[i * 4 + 3] = rect[3];

      tints[i * 3] = 1;
      tints[i * 3 + 1] = 1;
      tints[i * 3 + 2] = 1;

      this.keys.set(spec.id, {
        spec,
        index: i,
        x,
        z,
        scaleX,
        scaleY,
        scaleZ,
        down: false,
        depth: 0,
        glow: 0,
      });
    }

    sideInst.instanceMatrix.needsUpdate = true;
    if (sideInst.instanceColor) sideInst.instanceColor.needsUpdate = true;
    topInst.instanceMatrix.needsUpdate = true;
    this.sideInstanced = sideInst;
    this.topInstanced = topInst;
    this.topTintAttr = tintAttr;
    this.topTintArray = tints;
    this.boardGroup.add(sideInst, topInst);

    // Privacy dark frosted shield over the 3D keyboard
    const privGeo = new THREE.PlaneGeometry(W - 0.08, D - 0.08);
    this.boardDisposables.push(privGeo);
    this.privacyPlate = new THREE.Mesh(privGeo, this.privacyMat);
    this.privacyPlate.rotation.x = -Math.PI / 2;
    this.privacyPlate.position.set(0, this.boardH + this.capH + 0.025, 0);
    this.privacyPlate.renderOrder = 30;
    this.privacyPlate.visible = false;
    this.boardGroup.add(this.privacyPlate);

    this.deskGroup.updateMatrixWorld(false);
    this.boardGroup.updateMatrixWorld(false);
  }

  public getLayoutId(): KeyboardLayoutId {
    return this.layoutId;
  }

  public getOrientation(): KeyboardOrientation {
    return this.orientation;
  }

  public getBoardWidth(): number {
    return this.boardWidth;
  }

  public resolveKey(vk: number): KeyEntry3D | null {
    const spec = resolveKeyByVk(vk, this.layoutId);
    if (!spec) return null;
    return this.keys.get(spec.id) || null;
  }

  public getKeyById(id: string): KeyEntry3D | null {
    return this.keys.get(id) || null;
  }

  public setKeyDown(id: string, down: boolean): void {
    const k = this.keys.get(id);
    if (!k) return;
    if (k.down !== down) {
      k.down = down;
      this.activeKeys.add(k);
    } else if (down) {
      this.activeKeys.add(k);
    }
  }

  public releaseAllKeys(): void {
    for (const k of this.keys.values()) {
      if (k.down) {
        k.down = false;
        this.activeKeys.add(k);
      }
    }
  }

  public keyTopWorld(id: string, out = new THREE.Vector3()): THREE.Vector3 {
    const k = this.keys.get(id);
    this.deskGroup.updateMatrixWorld(false);
    this.boardGroup.updateMatrixWorld(false);
    if (!k) return out.set(0.24, this.boardH + this.capH, 1.08);
    return out
      .set(k.x, this.boardH + 0.008 + this.capH - k.depth, k.z)
      .applyMatrix4(this.boardGroup.matrixWorld);
  }

  public isRightEdgeTailKey(id: string): boolean {
    const k = this.keys.get(id);
    if (!k) return false;
    return k.x >= this.boardWidth * 0.22;
  }

  public setMouseNormalized(nx: number, ny: number): void {
    this.mouseTarget.set((nx - 0.5) * 0.22, 0, (ny - 0.5) * 0.14);
  }

  public pulseScrollWheel(): void {
    this.wheelGlow = 1;
  }

  public mouseTopWorld(out = new THREE.Vector3()): THREE.Vector3 {
    this.deskGroup.updateMatrixWorld(false);
    this.mouseGroup.updateMatrixWorld(false);
    this.mouseShape.updateMatrixWorld(false);
    return out.set(0, 0.115, -0.05).applyMatrix4(this.mouseShape.matrixWorld);
  }

  public update(
    dt: number,
    leftDown: boolean,
    rightDown: boolean,
    deskHopY: number,
    privacyAlpha: number,
  ): void {
    if (deskHopY !== this.lastDeskHopY) {
      this.deskGroup.position.y = deskHopY;
      this.lastDeskHopY = deskHopY;
    }

    // Only animate keys that are actually pressed or rebounding/fading (0-3 keys instead of 67-108!)
    if (this.activeKeys.size > 0 && this.sideInstanced && this.topInstanced && this.topTintAttr && this.topTintArray) {
      let matrixDirty = false;
      let tintDirty = false;
      const baseY = this.boardH + 0.008;
      const kDownDepth = approach(62, dt);
      const kUpDepth = approach(24, dt);
      const kDownGlow = approach(44, dt);
      const kUpGlow = approach(6.5, dt);

      for (const k of this.activeKeys) {
        const targetDepth = k.down ? 0.032 : 0;
        k.depth += (targetDepth - k.depth) * (k.down ? kDownDepth : kUpDepth);
        k.glow += ((k.down ? 1 : 0) - k.glow) * (k.down ? kDownGlow : kUpGlow);

        const settled = !k.down && k.depth < 0.00025 && k.glow < 0.002;
        if (settled) {
          k.depth = 0;
          k.glow = 0;
          this.activeKeys.delete(k);
        }

        this.tmpPos.set(k.x, baseY - k.depth, k.z);
        this.tmpScale.set(k.scaleX, k.scaleY, k.scaleZ);
        this.tmpMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
        this.sideInstanced.setMatrixAt(k.index, this.tmpMat);
        this.topInstanced.setMatrixAt(k.index, this.tmpMat);
        matrixDirty = true;

        this.tmpCol.copy(this.whiteColor).lerp(this.hitColor, k.glow * 0.90);
        const off = k.index * 3;
        this.topTintArray[off] = this.tmpCol.r;
        this.topTintArray[off + 1] = this.tmpCol.g;
        this.topTintArray[off + 2] = this.tmpCol.b;
        tintDirty = true;
      }

      if (matrixDirty) {
        this.sideInstanced.instanceMatrix.needsUpdate = true;
        this.topInstanced.instanceMatrix.needsUpdate = true;
      }
      if (tintDirty) {
        this.topTintAttr.needsUpdate = true;
      }
    }

    if (this.privacyPlate) {
      this.privacyPlate.visible = privacyAlpha > 0.02;
      this.privacyMat.opacity = privacyAlpha;
    }

    this.mouseTarget.multiplyScalar(1 - approach(1.6, dt));
    this.mouseOffset.copy(this.mouseFollow.step(this.mouseTarget, dt));
    this.mouseGroup.position.copy(this.mouseHome).add(this.mouseOffset);

    this.leftPress += ((leftDown ? 1 : 0) - this.leftPress) * approach(32, dt);
    this.rightPress += ((rightDown ? 1 : 0) - this.rightPress) * approach(32, dt);
    if (this.leftPress < 0.002 && !leftDown) this.leftPress = 0;
    if (this.rightPress < 0.002 && !rightDown) this.rightPress = 0;
    this.wheelGlow = Math.max(0, this.wheelGlow - dt * 3.8);

    // Hide transparent L/R click highlight patches completely when not pressed (saves 2 alpha draw calls!)
    const leftBtn = this.mouseShape.userData.leftBtn as THREE.Mesh | undefined;
    const rightBtn = this.mouseShape.userData.rightBtn as THREE.Mesh | undefined;
    this.leftBtnMat.opacity = 0.88 * this.leftPress;
    this.rightBtnMat.opacity = 0.88 * this.rightPress;
    if (leftBtn) leftBtn.visible = this.leftPress > 0.005;
    if (rightBtn) rightBtn.visible = this.rightPress > 0.005;

    this.wheelMat.color.set('#555966').lerp(this.hitColor, this.wheelGlow);

    const anyPress = Math.max(this.leftPress, this.rightPress);
    this.mouseShape.scale.set(1 + 0.03 * anyPress, 1 - 0.10 * anyPress, 1);
  }

  public dispose(): void {
    this.deskGroup.traverse((obj: THREE.Object3D) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
      const mat = mesh.material;
      if (Array.isArray(mat)) {
        for (const m of mat) m.dispose();
      } else if (mat) {
        mat.dispose();
      }
    });
    for (const d of this.boardDisposables) {
      d.dispose();
    }
    this.boardDisposables.length = 0;
    this.capSideGeo.dispose();
    this.capTopBaseGeo.dispose();
    this.capSideMat.dispose();
    this.chassisMat.dispose();
    this.kbShadowMat.dispose();
    disposeKeyboardCaches();
  }
}
