import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { assetNoise, mulberry32, smoothstep } from './Noise';
import { applyWind, bakePrefab, type Prefab } from './Prefab';
import { getBarkTextures } from './ProceduralTextures';

/**
 * High-poly organic asset library: sculpted broadleaf trees, drooping conifers, cherry
 * blossoms, bushes, mossy boulders, grass tufts with wildflowers and volumetric clouds.
 * Shapes are noise-displaced and carry baked ambient occlusion in vertex colors.
 */

// ---------------------------------------------------------------------------
// Geometry helpers
// ---------------------------------------------------------------------------

/** Smooth, welded icosphere ready for displacement. */
export function weldedSphere(radius: number, detail: number): THREE.BufferGeometry {
  let g: THREE.BufferGeometry = new THREE.IcosahedronGeometry(radius, detail);
  g.deleteAttribute('normal');
  g.deleteAttribute('uv');
  g = mergeVertices(g, 1e-4);
  return g;
}

/** Tapered tube following a curve: ring radius interpolates r0 → r1. */
export function taperedTube(points: THREE.Vector3[], r0: number, r1: number, radial = 10, segments = 8, closeTop = true): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(points);
  const frames = curve.computeFrenetFrames(segments, false);
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const p = curve.getPointAt(t);
    const N = frames.normals[i];
    const B = frames.binormals[i];
    const r = r0 + (r1 - r0) * Math.pow(t, 0.8);
    for (let j = 0; j <= radial; j++) {
      const a = (j / radial) * Math.PI * 2;
      const wob = 1 + assetNoise.noise3(p.x * 6, p.y * 6 + j * 0.4, p.z * 6) * 0.08;
      const cx = Math.cos(a) * r * wob;
      const cy = Math.sin(a) * r * wob;
      pos.push(p.x + N.x * cx + B.x * cy, p.y + N.y * cx + B.y * cy, p.z + N.z * cx + B.z * cy);
      uv.push(j / radial, t * 2);
    }
  }
  for (let i = 0; i < segments; i++) {
    for (let j = 0; j < radial; j++) {
      const a = i * (radial + 1) + j;
      const b = a + radial + 1;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  if (closeTop) {
    const top = curve.getPointAt(1);
    const ci = pos.length / 3;
    pos.push(top.x, top.y, top.z);
    uv.push(0.5, 2);
    const ring = segments * (radial + 1);
    for (let j = 0; j < radial; j++) idx.push(ring + j, ring + j + 1, ci);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Displace along normal with layered noise. */
function displaceRadial(g: THREE.BufferGeometry, center: THREE.Vector3, freq: number, amp: number, seed: number, ridged = false): void {
  const p = g.attributes.position as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const dir = v.clone().sub(center);
    const len = dir.length() || 1;
    dir.divideScalar(len);
    let n = assetNoise.fbm3(v.x * freq + seed, v.y * freq - seed * 0.7, v.z * freq + seed * 1.3, 4);
    if (ridged) n = 0.5 - Math.abs(n);
    const d = len * (1 + n * amp);
    p.setXYZ(i, center.x + dir.x * d, center.y + dir.y * d, center.z + dir.z * d);
  }
  p.needsUpdate = true;
}

function setVertexColors(g: THREE.BufferGeometry, fn: (x: number, y: number, z: number, nx: number, ny: number, nz: number, out: THREE.Color) => void): void {
  g.computeVertexNormals();
  const p = g.attributes.position as THREE.BufferAttribute;
  const n = g.attributes.normal as THREE.BufferAttribute;
  const cols = new Float32Array(p.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    fn(p.getX(i), p.getY(i), p.getZ(i), n.getX(i), n.getY(i), n.getZ(i), c);
    cols[i * 3] = c.r;
    cols[i * 3 + 1] = c.g;
    cols[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
}

function mesh(g: THREE.BufferGeometry, m: THREE.Material, cast = true): THREE.Mesh {
  const me = new THREE.Mesh(g, m);
  me.castShadow = cast;
  me.receiveShadow = true;
  return me;
}

// ---------------------------------------------------------------------------
// Shared materials
// ---------------------------------------------------------------------------

let barkMat: THREE.MeshStandardMaterial | null = null;
let foliageMat: THREE.MeshStandardMaterial | null = null;
let rockMat: THREE.MeshStandardMaterial | null = null;
let grassMat: THREE.MeshStandardMaterial | null = null;

function getBarkMaterial(): THREE.MeshStandardMaterial {
  if (!barkMat) {
    const t = getBarkTextures(1);
    barkMat = new THREE.MeshStandardMaterial({
      color: '#7a5a40',
      map: t.map,
      normalMap: t.normalMap,
      normalScale: new THREE.Vector2(1.2, 1.2),
      roughness: 0.95,
    });
  }
  return barkMat;
}

export function getFoliageMaterial(): THREE.MeshStandardMaterial {
  if (!foliageMat) {
    foliageMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.78,
      metalness: 0.0,
      emissive: new THREE.Color('#0d1a08'),
    });
    foliageMat.userData.tintable = true;
    applyWind(foliageMat, 0.028, 1.4);
  }
  return foliageMat;
}

function getRockMaterial(): THREE.MeshStandardMaterial {
  if (!rockMat) {
    rockMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0.02 });
    rockMat.userData.tintable = true;
  }
  return rockMat;
}

function getGrassMaterial(): THREE.MeshStandardMaterial {
  if (!grassMat) {
    grassMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide });
    grassMat.userData.tintable = true;
    applyWind(grassMat, 0.55, 2.2);
  }
  return grassMat;
}

// ---------------------------------------------------------------------------
// Trees
// ---------------------------------------------------------------------------

interface Palette {
  deep: string;
  mid: string;
  light: string;
}

const OAK: Palette = { deep: '#1f4a22', mid: '#3f7d34', light: '#8cc152' };
const CHERRY: Palette = { deep: '#a0456a', mid: '#e08fb0', light: '#ffd6e6' };
const AUTUMN: Palette = { deep: '#7a3518', mid: '#c96a26', light: '#f2b84b' };
const PINE: Palette = { deep: '#0f2e22', mid: '#1f5138', light: '#4f8c5a' };

function canopyLobe(center: THREE.Vector3, radius: number, detail: number, seed: number, treeTop: number, treeBottom: number, pal: Palette): THREE.BufferGeometry {
  const g = weldedSphere(radius, detail);
  g.translate(center.x, center.y, center.z);
  displaceRadial(g, center, 2.6 / radius, 0.32, seed);
  // Flatten undersides a bit so canopies read as layered clumps
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    if (y < center.y - radius * 0.35) p.setY(i, center.y - radius * 0.35 - (center.y - radius * 0.35 - y) * 0.45);
  }
  const deep = new THREE.Color(pal.deep);
  const mid = new THREE.Color(pal.mid);
  const light = new THREE.Color(pal.light);
  setVertexColors(g, (x, y, z, nx, ny, nz, out) => {
    const hT = smoothstep(treeBottom, treeTop, y);
    const outward = Math.max(0, (x * nx + z * nz) / (Math.hypot(x, z) + 1e-3));
    const sky = Math.max(0, ny);
    const ao = 0.35 + 0.65 * (hT * 0.6 + outward * 0.25 + sky * 0.3);
    const n = assetNoise.noise3(x * 4 + seed, y * 4, z * 4) * 0.5 + 0.5;
    out.copy(deep).lerp(mid, Math.min(1, ao)).lerp(light, Math.max(0, sky * hT - 0.35) * 0.9 * n);
    out.multiplyScalar(0.75 + ao * 0.45);
  });
  return g;
}

function buildBroadleaf(seed: number, pal: Palette, detail: number, lobes: number): THREE.Group {
  const rnd = mulberry32(seed);
  const g = new THREE.Group();
  const bark = getBarkMaterial();
  const lean = (rnd() - 0.5) * 0.12;
  const trunkPts = [
    new THREE.Vector3(0, -0.1, 0),
    new THREE.Vector3(lean * 0.5, 0.35, (rnd() - 0.5) * 0.05),
    new THREE.Vector3(lean, 0.75, (rnd() - 0.5) * 0.08),
    new THREE.Vector3(lean * 1.2, 1.1, 0),
  ];
  g.add(mesh(taperedTube(trunkPts, 0.13, 0.06, 9, 6), bark));

  // Root flare
  const flare = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.22, 9, 1, true), bark);
  flare.position.y = 0.02;
  g.add(flare);

  const top = 2.05;
  const bottom = 0.75;
  const centers: THREE.Vector3[] = [new THREE.Vector3(lean * 1.2, 1.55, 0)];
  for (let i = 0; i < lobes - 1; i++) {
    const a = (i / (lobes - 1)) * Math.PI * 2 + rnd() * 0.6;
    const r = 0.38 + rnd() * 0.18;
    centers.push(new THREE.Vector3(Math.cos(a) * r + lean, 1.25 + rnd() * 0.45, Math.sin(a) * r));
  }
  centers.push(new THREE.Vector3(lean, 1.92, 0));

  // Branches reaching into the outer lobes
  for (let i = 1; i < Math.min(4, centers.length - 1); i++) {
    const c = centers[i];
    const pts = [
      new THREE.Vector3(lean * 0.9, 0.85, 0),
      new THREE.Vector3(c.x * 0.5, 1.05, c.z * 0.5),
      new THREE.Vector3(c.x * 0.85, c.y - 0.05, c.z * 0.85),
    ];
    g.add(mesh(taperedTube(pts, 0.045, 0.02, 6, 4), bark, false));
  }

  const fol = getFoliageMaterial();
  centers.forEach((c, i) => {
    const r = i === 0 ? 0.62 : i === centers.length - 1 ? 0.45 : 0.42 + rnd() * 0.12;
    g.add(mesh(canopyLobe(c, r, detail, seed * 0.13 + i * 1.7, top, bottom, pal), fol));
  });
  return g;
}

function buildConifer(seed: number, tiers: number): THREE.Group {
  const g = new THREE.Group();
  const bark = getBarkMaterial();
  g.add(mesh(taperedTube([new THREE.Vector3(0, -0.1, 0), new THREE.Vector3(0, 0.6, 0), new THREE.Vector3(0, 1.4, 0)], 0.09, 0.03, 8, 4), bark));

  const fol = getFoliageMaterial();
  const deep = new THREE.Color(PINE.deep);
  const mid = new THREE.Color(PINE.mid);
  const light = new THREE.Color(PINE.light);
  const totalH = 2.3;
  for (let t = 0; t < tiers; t++) {
    const f = t / (tiers - 1);
    const radius = 0.62 * (1 - f * 0.72) + 0.06;
    const h = 0.75 - f * 0.25;
    const y = 0.42 + f * (totalH - 0.95);
    let cone: THREE.BufferGeometry = new THREE.ConeGeometry(radius, h, 18, 4, false);
    cone.deleteAttribute('normal');
    cone.deleteAttribute('uv');
    cone = mergeVertices(cone, 1e-4);
    const p = cone.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i);
      let yy = p.getY(i);
      const z = p.getZ(i);
      const rr = Math.hypot(x, z);
      const a = Math.atan2(z, x);
      // Jagged needle clumps around the rim + drooping skirt
      const jag = 1 + (assetNoise.noise2(a * 2.2 + seed + t * 3, t) * 0.18 + Math.sin(a * 9 + t) * 0.06) * (rr / radius);
      const droop = (rr / radius) * (rr / radius) * 0.16;
      yy -= droop;
      const s = jag;
      p.setXYZ(i, x * s, yy + y, z * s);
    }
    setVertexColors(cone, (x, yy, z, _nx, ny, _nz, out) => {
      const local = smoothstep(y - h / 2, y + h / 2, yy);
      const outward = Math.min(1, Math.hypot(x, z) / radius);
      const ao = 0.3 + 0.7 * (local * 0.5 + outward * 0.35 + Math.max(0, ny) * 0.25);
      const n = assetNoise.noise3(x * 6, yy * 6 + seed, z * 6) * 0.5 + 0.5;
      const c = deep.clone().lerp(mid, Math.min(1, ao)).lerp(light, Math.max(0, ao - 0.75) * 1.6 * n);
      c.multiplyScalar(0.7 + 0.5 * ao + f * 0.08);
      out.copy(c);
    });
    g.add(mesh(cone, fol));
  }
  return g;
}
const _c = new THREE.Color();

// ---------------------------------------------------------------------------
// Rocks, bushes, grass
// ---------------------------------------------------------------------------

function buildRock(seed: number, detail: number): THREE.Group {
  const rnd = mulberry32(seed);
  const g = weldedSphere(0.5, detail);
  const center = new THREE.Vector3();
  displaceRadial(g, center, 2.2, 0.45, seed, true);
  g.scale(1 + rnd() * 0.5, 0.55 + rnd() * 0.3, 1 + rnd() * 0.3);
  // Planar cuts for strata / fractured faces
  const p = g.attributes.position as THREE.BufferAttribute;
  const cutN = new THREE.Vector3(rnd() - 0.5, 0.6, rnd() - 0.5).normalize();
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const d = v.dot(cutN) - 0.22;
    if (d > 0) v.addScaledVector(cutN, -d * 0.85);
    if (v.y < -0.12) v.y = -0.12 + (v.y + 0.12) * 0.2;
    p.setXYZ(i, v.x, v.y, v.z);
  }
  const stone = new THREE.Color('#8a8780');
  const dark = new THREE.Color('#4a4844');
  const moss = new THREE.Color('#5d7a35');
  const lichen = new THREE.Color('#b8a868');
  setVertexColors(g, (x, y, z, _nx, ny, _nz, out) => {
    const n = assetNoise.fbm3(x * 5 + seed, y * 5, z * 5, 3);
    const crev = smoothstep(-0.25, 0.25, n);
    out.copy(dark).lerp(stone, 0.35 + crev * 0.65);
    const mossAmt = smoothstep(0.45, 0.85, ny) * smoothstep(-0.2, 0.3, assetNoise.noise3(x * 3, y * 3 + seed, z * 3));
    out.lerp(moss, mossAmt * 0.45);
    if (n > 0.38) out.lerp(lichen, 0.4);
  });
  const grp = new THREE.Group();
  grp.add(mesh(g, getRockMaterial()));
  return grp;
}

function buildBush(seed: number, pal: Palette): THREE.Group {
  const rnd = mulberry32(seed);
  const grp = new THREE.Group();
  const fol = getFoliageMaterial();
  const n = 3 + Math.floor(rnd() * 2);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const c = new THREE.Vector3(Math.cos(a) * 0.22, 0.22 + rnd() * 0.1, Math.sin(a) * 0.22);
    grp.add(mesh(canopyLobe(c, 0.28 + rnd() * 0.08, 2, seed + i, 0.6, 0.0, pal), fol));
  }
  grp.add(mesh(canopyLobe(new THREE.Vector3(0, 0.36, 0), 0.3, 2, seed + 9, 0.6, 0.0, pal), fol));
  return grp;
}

function buildGrassTuft(seed: number, flowers: boolean): THREE.Group {
  const rnd = mulberry32(seed);
  const pos: number[] = [];
  const col: number[] = [];
  const base = new THREE.Color('#2f5a1f');
  const tip = new THREE.Color('#a8cf5a');
  const blades = 11;
  for (let b = 0; b < blades; b++) {
    const a = rnd() * Math.PI * 2;
    const r = rnd() * 0.12;
    const bx = Math.cos(a) * r;
    const bz = Math.sin(a) * r;
    const h = 0.22 + rnd() * 0.2;
    const w = 0.022 + rnd() * 0.012;
    const lean = 0.08 + rnd() * 0.1;
    const dir = rnd() * Math.PI * 2;
    const ldx = Math.cos(dir) * lean;
    const ldz = Math.sin(dir) * lean;
    const px = -Math.sin(dir) * w;
    const pz = Math.cos(dir) * w;
    // 3-segment curved blade
    const segs = 3;
    const ring: Array<[number, number, number, number]> = [];
    for (let s = 0; s <= segs; s++) {
      const t = s / segs;
      const off = t * t;
      ring.push([bx + ldx * off, t * h, bz + ldz * off, 1 - t * 0.92]);
    }
    for (let s = 0; s < segs; s++) {
      const [x0, y0, z0, w0] = ring[s];
      const [x1, y1, z1, w1] = ring[s + 1];
      const quad = [
        [x0 - px * w0, y0, z0 - pz * w0, s / segs],
        [x0 + px * w0, y0, z0 + pz * w0, s / segs],
        [x1 + px * w1, y1, z1 + pz * w1, (s + 1) / segs],
        [x1 - px * w1, y1, z1 - pz * w1, (s + 1) / segs],
      ];
      for (const k of [0, 1, 2, 0, 2, 3]) {
        const q = quad[k];
        pos.push(q[0], q[1], q[2]);
        _c.copy(base).lerp(tip, q[3]);
        col.push(_c.r, _c.g, _c.b);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  // Point normals upward so blades shade like a soft lawn instead of flickering
  const nrm = g.attributes.normal as THREE.BufferAttribute;
  for (let i = 0; i < nrm.count; i++) nrm.setXYZ(i, nrm.getX(i) * 0.3, 1, nrm.getZ(i) * 0.3);
  const grp = new THREE.Group();
  grp.add(mesh(g, getGrassMaterial(), false));

  if (flowers) {
    const palette = ['#f2f2f2', '#ffd23f', '#e8476a', '#9c6ade', '#ff8a3d'];
    const fc = new THREE.Color(palette[Math.floor(rnd() * palette.length)]);
    for (let i = 0; i < 3; i++) {
      const fg = new THREE.IcosahedronGeometry(0.035, 1);
      const cols = new Float32Array(fg.attributes.position.count * 3);
      for (let k = 0; k < cols.length; k += 3) {
        cols[k] = fc.r;
        cols[k + 1] = fc.g;
        cols[k + 2] = fc.b;
      }
      fg.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
      fg.scale(1, 0.6, 1);
      fg.translate((rnd() - 0.5) * 0.18, 0.3 + rnd() * 0.12, (rnd() - 0.5) * 0.18);
      grp.add(mesh(fg, getGrassMaterial(), false));
    }
  }
  return grp;
}

// ---------------------------------------------------------------------------
// Prefab cache
// ---------------------------------------------------------------------------

const prefabCache = new Map<string, Prefab>();

function cached(key: string, make: () => THREE.Object3D): Prefab {
  let p = prefabCache.get(key);
  if (!p) {
    p = bakePrefab(make());
    prefabCache.set(key, p);
  }
  return p;
}

export type TreeKind = 'oak' | 'pine' | 'cherry' | 'autumn';

/** Returns a set of tree variants for a kind (instanced with random rotation/scale/tint). */
export function getTreePrefabs(kind: TreeKind, quality: 'high' | 'low' = 'high'): Prefab[] {
  const detail = quality === 'high' ? 2 : 1;
  const out: Prefab[] = [];
  for (let v = 0; v < 3; v++) {
    const seed = 101 + v * 37;
    if (kind === 'pine') {
      out.push(cached(`pine-${v}-${quality}`, () => buildConifer(seed, quality === 'high' ? 5 : 4)));
    } else {
      const pal = kind === 'cherry' ? CHERRY : kind === 'autumn' ? AUTUMN : OAK;
      out.push(cached(`${kind}-${v}-${quality}`, () => buildBroadleaf(seed, pal, detail, quality === 'high' ? 5 : 4)));
    }
  }
  return out;
}

export function getRockPrefabs(): Prefab[] {
  return [0, 1, 2, 3].map((v) => cached(`rock-${v}`, () => buildRock(500 + v * 13, 3)));
}

export function getBushPrefabs(): Prefab[] {
  return [0, 1].map((v) => cached(`bush-${v}`, () => buildBush(700 + v * 11, OAK)));
}

export function getGrassPrefabs(): Prefab[] {
  return [
    cached('grass-0', () => buildGrassTuft(900, false)),
    cached('grass-1', () => buildGrassTuft(901, false)),
    cached('grass-2', () => buildGrassTuft(902, true)),
  ];
}

/** Picks a tree palette for a hex foliage color (used by city themes). */
export function treeKindForColor(hex: string): TreeKind {
  const c = new THREE.Color(hex);
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl);
  if (hsl.h > 0.85 || (hsl.h < 0.03 && hsl.s > 0.3)) return 'cherry';
  if (hsl.h < 0.13) return 'autumn';
  return 'oak';
}

// ---------------------------------------------------------------------------
// Clouds
// ---------------------------------------------------------------------------

let cloudMat: THREE.MeshStandardMaterial | null = null;

export function getCloudMaterial(): THREE.MeshStandardMaterial {
  if (!cloudMat) {
    cloudMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 1,
      metalness: 0,
      emissive: new THREE.Color('#5c6b80'),
      emissiveIntensity: 0.35,
      transparent: true,
      opacity: 0.94,
    });
  }
  return cloudMat;
}

/** A sculpted cumulus: many displaced puffs, flat shaded base, sunlit crowns. */
export function buildCloud(seed: number, size = 1): THREE.Mesh {
  const rnd = mulberry32(seed);
  const lobes = 7 + Math.floor(rnd() * 5);
  const geoms: THREE.BufferGeometry[] = [];
  const len = 4.5 * size;
  for (let i = 0; i < lobes; i++) {
    const t = i / (lobes - 1);
    const x = (t - 0.5) * len + (rnd() - 0.5) * 0.8;
    const bulge = Math.sin(t * Math.PI);
    const r = (0.9 + bulge * 1.2 + rnd() * 0.5) * size;
    const c = new THREE.Vector3(x, r * 0.35 + rnd() * 0.3 * size, (rnd() - 0.5) * 1.6 * size);
    const g = weldedSphere(r, 3);
    g.translate(c.x, c.y, c.z);
    displaceRadial(g, c, 1.1 / r, 0.16, seed + i * 3.1);
    geoms.push(g);
  }
  // Merge lobes (non-indexed) and flatten the base
  const merged = new THREE.BufferGeometry();
  const all: number[] = [];
  for (const g of geoms) {
    const ng = g.toNonIndexed();
    all.push(...(ng.attributes.position.array as Float32Array));
  }
  for (let i = 1; i < all.length; i += 3) {
    if (all[i] < 0) all[i] *= 0.12;
  }
  merged.setAttribute('position', new THREE.Float32BufferAttribute(all, 3));
  const welded = mergeVertices(merged, 1e-3);
  welded.computeVertexNormals();
  const top = new THREE.Color('#ffffff');
  const belly = new THREE.Color('#9eb0c6');
  setVertexColors(welded, (_x, y, _z, _nx, ny, _nz, out) => {
    const k = smoothstep(-0.2, 2.2 * size, y) * 0.75 + Math.max(0, ny) * 0.25;
    out.copy(belly).lerp(top, k);
  });
  const m = new THREE.Mesh(welded, getCloudMaterial());
  m.castShadow = true;
  return m;
}
