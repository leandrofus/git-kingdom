import * as THREE from 'three';
import { mulberry32 } from './Noise';

/**
 * Procedural PBR texture library. Every set is generated once from seamless periodic noise:
 * an albedo map, a height field turned into a tangent-space normal map (Sobel), and the raw
 * height kept as bump map for backwards compatibility.
 */

export interface PBRTextureSet {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
}

const cache = new Map<string, PBRTextureSet>();
let cachedLeafBump: THREE.CanvasTexture | null = null;
let cachedWaterBump: THREE.CanvasTexture | null = null;

// ---------------------------------------------------------------------------
// Seamless periodic value noise
// ---------------------------------------------------------------------------

function hash2(x: number, y: number, seed: number): number {
  let h = (x * 374761393 + y * 668265263 + seed * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
}

/** Seamless fBm in [0,1] for texture coordinates u,v in [0,1). */
function tileFbm(u: number, v: number, basePeriod: number, octaves: number, seed: number, stretchX = 1, stretchY = 1): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let period = basePeriod;
  for (let o = 0; o < octaves; o++) {
    const px = period * stretchX;
    const py = period * stretchY;
    // Stretch is applied by using different periods per axis on a square lattice.
    sum += tileNoiseAniso(u * px, v * py, px, py, seed + o * 31) * amp;
    norm += amp;
    amp *= 0.5;
    period *= 2;
  }
  return sum / norm;
}

function tileNoiseAniso(x: number, y: number, px: number, py: number, seed: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const x0 = ((xi % px) + px) % px;
  const y0 = ((yi % py) + py) % py;
  const x1 = (x0 + 1) % px;
  const y1 = (y0 + 1) % py;
  const a = hash2(x0, y0, seed);
  const b = hash2(x1, y0, seed);
  const c = hash2(x0, y1, seed);
  const d = hash2(x1, y1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

// ---------------------------------------------------------------------------
// Texture assembly helpers
// ---------------------------------------------------------------------------

interface PixelSample {
  r: number;
  g: number;
  b: number;
  h: number;
}

function buildSet(
  key: string,
  size: number,
  repeat: number,
  normalStrength: number,
  sample: (u: number, v: number, x: number, y: number) => PixelSample
): PBRTextureSet {
  const cached = cache.get(key);
  if (cached) {
    return cloneWithRepeat(cached, repeat);
  }
  const albedo = new Uint8ClampedArray(new ArrayBuffer(size * size * 4));
  const height = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const s = sample(x / size, y / size, x, y);
      const i = (y * size + x) * 4;
      albedo[i] = s.r;
      albedo[i + 1] = s.g;
      albedo[i + 2] = s.b;
      albedo[i + 3] = 255;
      height[y * size + x] = s.h;
    }
  }

  const colC = toCanvas(albedo, size);
  const bump = new Uint8ClampedArray(new ArrayBuffer(size * size * 4));
  const normal = new Uint8ClampedArray(new ArrayBuffer(size * size * 4));
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = y * size + x;
      const hv = Math.max(0, Math.min(1, height[idx]));
      bump[idx * 4] = bump[idx * 4 + 1] = bump[idx * 4 + 2] = hv * 255;
      bump[idx * 4 + 3] = 255;
      // Sobel gradient with wrap-around for seamless tiling
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;
      const ym = (y - 1 + size) % size;
      const yp = (y + 1) % size;
      const tl = height[ym * size + xm];
      const t = height[ym * size + x];
      const tr = height[ym * size + xp];
      const l = height[y * size + xm];
      const r = height[y * size + xp];
      const bl = height[yp * size + xm];
      const b = height[yp * size + x];
      const br = height[yp * size + xp];
      const dx = (tr + 2 * r + br - (tl + 2 * l + bl)) * normalStrength;
      const dy = (bl + 2 * b + br - (tl + 2 * t + tr)) * normalStrength;
      const nz = 1;
      const len = Math.hypot(dx, dy, nz);
      normal[idx * 4] = (-dx / len * 0.5 + 0.5) * 255;
      normal[idx * 4 + 1] = (dy / len * 0.5 + 0.5) * 255;
      normal[idx * 4 + 2] = (nz / len * 0.5 + 0.5) * 255;
      normal[idx * 4 + 3] = 255;
    }
  }
  const set: PBRTextureSet = {
    map: toTexture(colC, repeat, true),
    bumpMap: toTexture(toCanvas(bump, size), repeat, false),
    normalMap: toTexture(toCanvas(normal, size), repeat, false),
  };
  cache.set(key, set);
  return set;
}

function cloneWithRepeat(set: PBRTextureSet, repeat: number): PBRTextureSet {
  if (set.map.repeat.x === repeat) return set;
  const c = (t: THREE.CanvasTexture) => {
    const n = t.clone();
    n.repeat.set(repeat, repeat);
    n.needsUpdate = true;
    return n;
  };
  return { map: c(set.map), bumpMap: c(set.bumpMap), normalMap: c(set.normalMap) };
}

function toCanvas(data: Uint8ClampedArray<ArrayBuffer>, size: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.putImageData(new ImageData(data, size, size), 0, 0);
  return c;
}

function toTexture(canvas: HTMLCanvasElement, repeat: number, isColor: boolean): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat, repeat);
  tex.anisotropy = 8;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const clamp255 = (v: number) => Math.max(0, Math.min(255, v));

// ---------------------------------------------------------------------------
// Material sets
// ---------------------------------------------------------------------------

/** Irregular ashlar masonry: staggered blocks of random width, chipped edges, recessed mortar. */
export function getStoneTextures(repeat = 2): PBRTextureSet {
  const rows = 8;
  // Precompute row layouts (seamless: block widths in each row sum to 1)
  const rnd = mulberry32(77);
  const layout: number[][] = [];
  for (let r = 0; r < rows; r++) {
    const cuts: number[] = [0];
    let acc = 0;
    while (acc < 1) {
      const w = 0.16 + rnd() * 0.2;
      acc += w;
      if (acc > 0.9) {
        acc = 1;
      }
      cuts.push(Math.min(1, acc));
    }
    const off = rnd();
    layout.push(cuts.map((c) => c + off));
  }

  return buildSet('stone', 512, repeat, 2.2, (u, v) => {
    const rowF = v * rows;
    const r = Math.floor(rowF);
    const fy = rowF - r;
    const cuts = layout[r];
    const off = cuts[0];
    let uu = u;
    if (uu < off) uu += 1;
    if (uu >= off + 1) uu -= 1;
    let bi = 0;
    for (let i = 0; i < cuts.length - 1; i++) {
      if (uu >= cuts[i] && uu < cuts[i + 1]) {
        bi = i;
        break;
      }
    }
    const x0 = cuts[bi];
    const x1 = cuts[bi + 1];
    const bw = x1 - x0;
    const fx = (uu - x0) / bw;
    // Distance to block edge in uv units, with organic chipping
    const chip = tileFbm(u, v, 24, 3, 9) * 0.35;
    const ex = Math.min(fx, 1 - fx) * bw * rows * 0.9;
    const ey = Math.min(fy, 1 - fy);
    const edge = Math.min(ex, ey) - chip * 0.12;
    const mortar = edge < 0.06;
    const bevel = Math.min(1, Math.max(0, (edge - 0.06) / 0.12));

    const blockSeed = hash2(r, bi, 5);
    const grain = tileFbm(u, v, 32, 4, 3);
    const speck = tileFbm(u, v, 128, 2, 4);
    if (mortar) {
      const m = 118 + grain * 30;
      return { r: m, g: m * 0.97, b: m * 0.92, h: 0.1 + grain * 0.05 };
    }
    const base = 168 + blockSeed * 52 + (grain - 0.5) * 50 + (speck - 0.5) * 20;
    const warm = (hash2(r, bi, 11) - 0.5) * 14;
    const h = 0.45 + bevel * 0.4 + (grain - 0.5) * 0.25 + (speck - 0.5) * 0.08;
    return { r: clamp255(base + warm), g: clamp255(base - 3), b: clamp255(base - 10 - warm * 0.5), h };
  });
}

/** Overlapping fish-scale / slate shingles with per-tile shade and moss-free crisp overlap. */
export function getRoofTextures(repeat = 3): PBRTextureSet {
  const rows = 12;
  const cols = 9;
  return buildSet('roof', 512, repeat, 3.2, (u, v) => {
    const rowF = v * rows;
    const r = Math.floor(rowF);
    const fy = rowF - r; // 0 = top of course (under previous), 1 = exposed lower edge
    const off = (r % 2) * 0.5;
    const colF = u * cols + off;
    const c = Math.floor(colF);
    const fx = colF - c;
    const dx = (fx - 0.5) * 2;
    const bottom = 0.98 - 0.3 * dx * dx; // rounded exposed lower edge
    const grain = tileFbm(u, v, 64, 3, 8);
    if (fy > bottom || Math.abs(dx) > 0.95) {
      const g = 60 + grain * 25;
      return { r: g, g, b: g, h: 0.08 };
    }
    const tileShade = hash2(((c % cols) + cols) % cols, r, 21);
    const slope = fy / bottom; // tiles thicken toward the exposed edge
    const lum = 160 + tileShade * 75 + (grain - 0.5) * 40 - (1 - slope) * 30;
    const edgeDark = Math.abs(dx) > 0.84 ? -28 : 0;
    const h = 0.22 + slope * 0.62 + (grain - 0.5) * 0.12;
    const l = clamp255(lum + edgeDark);
    return { r: l, g: l, b: l, h };
  });
}

/** Weathered planks with flowing grain, knots and dark seams. */
export function getWoodTextures(repeat = 2): PBRTextureSet {
  const planks = 6;
  return buildSet('wood', 512, repeat, 2.0, (u, v) => {
    const pF = v * planks;
    const p = Math.floor(pF);
    const fy = pF - p;
    const seam = fy < 0.035 || fy > 0.965;
    const shift = hash2(p, 0, 3);
    const warp = tileFbm(u, v, 8, 3, 17) * 0.5;
    const grainLines = Math.sin((fy * 7 + warp * 6 + shift * 10) * Math.PI * 2) * 0.5 + 0.5;
    const fine = tileFbm(u, v, 64, 2, 19, 1, 4);
    const knotN = tileFbm(u, v, 6, 2, 23);
    const knot = knotN > 0.72 ? (knotN - 0.72) * 3 : 0;
    const tone = 0.78 + shift * 0.22;
    let base = 150 * tone + grainLines * 34 + (fine - 0.5) * 30 - knot * 70;
    if (seam) base *= 0.45;
    const h = seam ? 0.05 : 0.55 + grainLines * 0.18 + (fine - 0.5) * 0.15 - knot * 0.2;
    return { r: clamp255(base * 1.25), g: clamp255(base * 0.98), b: clamp255(base * 0.72), h };
  });
}

/** Lime plaster for half-timbered upper floors. */
export function getPlasterTextures(repeat = 2): PBRTextureSet {
  return buildSet('plaster', 256, repeat, 1.4, (u, v) => {
    const n = tileFbm(u, v, 8, 5, 41);
    const s = tileFbm(u, v, 64, 2, 43);
    const l = 222 + (n - 0.5) * 34 + (s - 0.5) * 14;
    return { r: clamp255(l + 4), g: clamp255(l), b: clamp255(l - 10), h: 0.5 + (n - 0.5) * 0.5 + (s - 0.5) * 0.25 };
  });
}

/** Vertical furrowed bark. */
export function getBarkTextures(repeat = 1): PBRTextureSet {
  return buildSet('bark', 256, repeat, 3.0, (u, v) => {
    const n = tileFbm(u, v, 6, 4, 51, 3, 0.5);
    const ridges = Math.pow(Math.abs(Math.sin((u * 14 + n * 2.2) * Math.PI)), 0.6);
    const fine = tileFbm(u, v, 48, 2, 53);
    const l = 70 + ridges * 70 + (fine - 0.5) * 30;
    return { r: clamp255(l * 1.15), g: clamp255(l * 0.92), b: clamp255(l * 0.72), h: ridges * 0.8 + fine * 0.2 };
  });
}

/** High-frequency neutral micro-detail for terrain (multiplies the biome vertex colors). */
export function getTerrainDetailTextures(): PBRTextureSet {
  return buildSet('terrain', 512, 22, 2.6, (u, v) => {
    const a = tileFbm(u, v, 16, 4, 61);
    const b = tileFbm(u, v, 96, 2, 63);
    const blades = tileFbm(u, v, 192, 1, 65, 1, 3);
    const l = 222 + (a - 0.5) * 38 + (b - 0.5) * 34 + (blades - 0.5) * 22;
    return { r: clamp255(l), g: clamp255(l), b: clamp255(l - 4), h: a * 0.5 + b * 0.3 + blades * 0.2 };
  });
}

/** Leaf clump bump (kept for API compatibility). */
export function getLeafBumpTexture(): THREE.CanvasTexture {
  if (!cachedLeafBump) {
    const set = buildSet('leaf', 256, 3, 2.5, (u, v) => {
      const n = tileFbm(u, v, 24, 3, 71);
      const cells = tileFbm(u, v, 48, 1, 73);
      const h = Math.pow(n, 1.3) * 0.7 + cells * 0.3;
      const l = 160 + h * 80;
      return { r: l, g: l, b: l, h };
    });
    cachedLeafBump = set.bumpMap;
  }
  return cachedLeafBump;
}

/** Plowed furrows with wheat stalks. */
export function getFarmlandTextures(repeat = 2): PBRTextureSet {
  const rows = 16;
  return buildSet('farm', 256, repeat, 3.0, (u, v) => {
    const fy = (v * rows) % 1;
    const ridge = Math.sin(fy * Math.PI);
    const stalks = tileFbm(u, v, 128, 2, 81, 1, 0.25);
    const n = tileFbm(u, v, 8, 3, 83);
    const furrow = ridge < 0.35;
    if (furrow) {
      const l = 95 + n * 30;
      return { r: clamp255(l * 1.25), g: clamp255(l * 0.98), b: clamp255(l * 0.6), h: ridge * 0.3 };
    }
    const l = 190 + (stalks - 0.5) * 70 + (n - 0.5) * 30;
    return { r: clamp255(l * 1.05), g: clamp255(l * 0.86), b: clamp255(l * 0.42), h: 0.3 + ridge * 0.5 + (stalks - 0.5) * 0.3 };
  });
}

/** Rippling ocean bump (legacy). */
export function getWaterBumpTexture(): THREE.CanvasTexture {
  if (!cachedWaterBump) {
    const set = buildSet('water', 256, 18, 1.5, (u, v) => {
      const n = tileFbm(u, v, 8, 4, 91);
      const l = 128 + (n - 0.5) * 120;
      return { r: l, g: l, b: l, h: n };
    });
    cachedWaterBump = set.bumpMap;
  }
  return cachedWaterBump;
}

