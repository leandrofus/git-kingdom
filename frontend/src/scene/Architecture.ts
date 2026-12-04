import * as THREE from 'three';
import { mulberry32 } from './Noise';
import { makeGlowMaterial } from './Prefab';
import { getPlasterTextures, getRoofTextures, getStoneTextures, getWoodTextures } from './ProceduralTextures';

/**
 * High-detail medieval architecture kit for the overworld. Every building is authored from
 * dozens of parts (foundations, jettied half-timbered floors, slab roofs with eaves, arched
 * glowing windows, crenellations, corbels, finials...) and is later merged per settlement.
 * Local frame: +Z is the front door, facing the settlement plaza. Footprints stay within ~0.8.
 */

export interface ArchMaterials {
  stone: THREE.Material;
  darkStone: THREE.Material;
  plaster: THREE.Material;
  timber: THREE.Material;
  wood: THREE.Material;
  roof: THREE.Material;
  cloth: THREE.Material;
  glow: THREE.Material;
  fire: THREE.Material;
  gold: THREE.Material;
  iron: THREE.Material;
}

let sharedMats: Omit<ArchMaterials, 'stone' | 'roof' | 'cloth'> | null = null;

/** Builds the per-settlement material set (roof/cloth tinted by architecture, stone by state). */
export function createArchMaterials(
  accentHex: string,
  ruined: boolean,
  opts: { wallHex?: string; clothHex?: string; glowHex?: string } = {}
): ArchMaterials {
  if (!sharedMats) {
    const stoneTex = getStoneTextures(1);
    const woodTex = getWoodTextures(1);
    const plasterTex = getPlasterTextures(1);
    sharedMats = {
      darkStone: new THREE.MeshStandardMaterial({
        color: '#7d7870',
        map: stoneTex.map,
        normalMap: stoneTex.normalMap,
        normalScale: new THREE.Vector2(0.9, 0.9),
        roughness: 0.88,
      }),
      plaster: new THREE.MeshStandardMaterial({
        color: '#efe6d2',
        map: plasterTex.map,
        normalMap: plasterTex.normalMap,
        normalScale: new THREE.Vector2(0.5, 0.5),
        roughness: 0.9,
      }),
      timber: new THREE.MeshStandardMaterial({
        color: '#4a3222',
        map: woodTex.map,
        normalMap: woodTex.normalMap,
        roughness: 0.82,
      }),
      wood: new THREE.MeshStandardMaterial({
        color: '#9a7048',
        map: woodTex.map,
        normalMap: woodTex.normalMap,
        roughness: 0.85,
      }),
      glow: makeGlowMaterial('#ffc46b', 2.6),
      fire: makeGlowMaterial('#ff6a24', 4.0),
      gold: new THREE.MeshStandardMaterial({ color: '#e8bf5a', metalness: 1.0, roughness: 0.28 }),
      iron: new THREE.MeshStandardMaterial({ color: '#3a3f47', metalness: 0.85, roughness: 0.42 }),
    };
  }
  const stoneTex = getStoneTextures(1);
  const roofTex = getRoofTextures(1);
  const stone = new THREE.MeshStandardMaterial({
    color: opts.wallHex ?? (ruined ? '#8a8d86' : '#e4dac6'),
    map: stoneTex.map,
    normalMap: stoneTex.normalMap,
    normalScale: new THREE.Vector2(1, 1),
    roughness: 0.86,
  });
  const roof = new THREE.MeshStandardMaterial({
    color: accentHex,
    map: roofTex.map,
    normalMap: roofTex.normalMap,
    normalScale: new THREE.Vector2(1.4, 1.4),
    roughness: 0.62,
    metalness: 0.04,
  });
  const cloth = new THREE.MeshStandardMaterial({ color: opts.clothHex ?? accentHex, roughness: 0.75, side: THREE.DoubleSide });
  const glow = opts.glowHex ? makeGlowMaterial(opts.glowHex, 2.6) : sharedMats.glow;
  return { ...sharedMats, stone, roof, cloth, glow };
}

// ---------------------------------------------------------------------------
// Geometry cache + primitive helpers
// ---------------------------------------------------------------------------

const geoCache = new Map<string, THREE.BufferGeometry>();
function cachedGeo(key: string, make: () => THREE.BufferGeometry): THREE.BufferGeometry {
  let g = geoCache.get(key);
  if (!g) {
    g = make();
    geoCache.set(key, g);
  }
  return g;
}

const r3 = (n: number) => Math.round(n * 1000) / 1000;

function add(parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0, ry = 0, cast = true): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.rotation.y = ry;
  m.castShadow = cast;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

function box(p: THREE.Object3D, w: number, h: number, d: number, mat: THREE.Material, x = 0, y = 0, z = 0, ry = 0, cast = true): THREE.Mesh {
  return add(p, cachedGeo(`box${r3(w)},${r3(h)},${r3(d)}`, () => new THREE.BoxGeometry(w, h, d)), mat, x, y, z, ry, cast);
}

function cyl(p: THREE.Object3D, rt: number, rb: number, h: number, seg: number, mat: THREE.Material, x = 0, y = 0, z = 0, open = false): THREE.Mesh {
  return add(p, cachedGeo(`cyl${r3(rt)},${r3(rb)},${r3(h)},${seg},${open}`, () => new THREE.CylinderGeometry(rt, rb, h, seg, 1, open)), mat, x, y, z);
}

function cone(p: THREE.Object3D, r: number, h: number, seg: number, mat: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh {
  return add(p, cachedGeo(`cone${r3(r)},${r3(h)},${seg}`, () => new THREE.ConeGeometry(r, h, seg, 3)), mat, x, y, z);
}

function torus(p: THREE.Object3D, r: number, tube: number, mat: THREE.Material, x = 0, y = 0, z = 0, seg = 28): THREE.Mesh {
  const m = add(p, cachedGeo(`tor${r3(r)},${r3(tube)},${seg}`, () => new THREE.TorusGeometry(r, tube, 6, seg)), mat, x, y, z, 0, false);
  m.rotation.x = Math.PI / 2;
  return m;
}

function sphere(p: THREE.Object3D, r: number, mat: THREE.Material, x = 0, y = 0, z = 0, seg = 12): THREE.Mesh {
  return add(p, cachedGeo(`sph${r3(r)},${seg}`, () => new THREE.SphereGeometry(r, seg, Math.max(6, Math.floor(seg * 0.75)))), mat, x, y, z, 0, false);
}

/** Round-topped (romanesque) window pane or door leaf, extruded. */
function archGeo(w: number, h: number, depth: number): THREE.BufferGeometry {
  return cachedGeo(`arch${r3(w)},${r3(h)},${r3(depth)}`, () => {
    const s = new THREE.Shape();
    const rr = w / 2;
    const straight = Math.max(0, h - rr);
    s.moveTo(-rr, 0);
    s.lineTo(rr, 0);
    s.lineTo(rr, straight);
    s.absarc(0, straight, rr, 0, Math.PI, false);
    s.lineTo(-rr, 0);
    const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false, curveSegments: 10 });
    g.translate(0, 0, -depth / 2);
    return g;
  });
}

/** Arched window: stone surround, glowing pane, mullion cross, sill. Faces +Z at given position. */
function archWindow(p: THREE.Object3D, m: ArchMaterials, w: number, h: number, x: number, y: number, z: number, ry = 0, frame: THREE.Material = m.timber): void {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.rotation.y = ry;
  add(g, archGeo(w + 0.035, h + 0.03, 0.02), frame, 0, -0.015, 0, 0, false);
  add(g, archGeo(w, h, 0.024), m.glow, 0, 0, 0.004, 0, false);
  box(g, 0.012, h * 0.92, 0.03, frame, 0, h * 0.46, 0.008, 0, false);
  box(g, w, 0.012, 0.03, frame, 0, h * 0.45, 0.008, 0, false);
  box(g, w + 0.06, 0.018, 0.04, frame, 0, -0.012, 0.012, 0, false);
  p.add(g);
}

/** Rectangular shuttered window for cottages. */
function cottageWindow(p: THREE.Object3D, m: ArchMaterials, w: number, h: number, x: number, y: number, z: number, ry = 0): void {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.rotation.y = ry;
  box(g, w + 0.03, h + 0.03, 0.016, m.timber, 0, 0, -0.004, 0, false);
  box(g, w, h, 0.02, m.glow, 0, 0, 0, 0, false);
  box(g, 0.01, h, 0.026, m.timber, 0, 0, 0.004, 0, false);
  box(g, w, 0.01, 0.026, m.timber, 0, 0, 0.004, 0, false);
  // shutters
  box(g, w * 0.5, h + 0.02, 0.012, m.roof, -w * 0.78, 0, 0.004, 0, false);
  box(g, w * 0.5, h + 0.02, 0.012, m.roof, w * 0.78, 0, 0.004, 0, false);
  box(g, w + 0.07, 0.016, 0.04, m.timber, 0, -h / 2 - 0.012, 0.012, 0, false);
  p.add(g);
}

function door(p: THREE.Object3D, m: ArchMaterials, w: number, h: number, x: number, y: number, z: number, ry = 0): void {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.rotation.y = ry;
  add(g, archGeo(w + 0.05, h + 0.03, 0.022), m.darkStone, 0, -0.01, -0.004, 0, false);
  add(g, archGeo(w, h, 0.03), m.wood, 0, 0, 0.002, 0, false);
  for (const yy of [h * 0.25, h * 0.6]) box(g, w * 0.9, 0.014, 0.036, m.iron, 0, yy, 0.004, 0, false);
  sphere(g, 0.012, m.gold, w * 0.28, h * 0.45, 0.02, 6);
  box(g, w + 0.1, 0.03, 0.08, m.darkStone, 0, 0.015, 0.03, 0, false);
  p.add(g);
}

/**
 * Pitched slab roof with eaves, ridge beam and plaster gable ends. Ridge runs along Z.
 */
function gabledRoof(p: THREE.Object3D, m: ArchMaterials, w: number, d: number, h: number, y: number, overhang = 0.07, x = 0, z = 0, ry = 0): void {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.rotation.y = ry;
  const halfW = w / 2 + overhang;
  const angle = Math.atan2(h, w / 2);
  const slabLen = halfW / Math.cos(angle) + 0.02;
  const thick = 0.035;
  for (const side of [-1, 1]) {
    const slab = box(g, slabLen, thick, d + overhang * 2, m.roof, 0, 0, 0);
    slab.rotation.z = -side * angle;
    // place so the slab's upper surface passes through the ridge and drops past the wall line
    const cx = side * (halfW / 2 - 0.01);
    const cy = h - Math.tan(angle) * Math.abs(cx) + thick * 0.6;
    slab.position.set(cx, cy, 0);
    // fascia board under eave
    box(g, 0.02, 0.05, d + overhang * 2, m.timber, side * (halfW - 0.005), h - Math.tan(angle) * halfW - 0.005, 0, 0, false);
  }
  // Gable ends
  const tri = cachedGeo(`gable${r3(w)},${r3(h)}`, () => {
    const s = new THREE.Shape();
    s.moveTo(-w / 2, 0);
    s.lineTo(w / 2, 0);
    s.lineTo(0, h);
    s.lineTo(-w / 2, 0);
    const eg = new THREE.ExtrudeGeometry(s, { depth: 0.02, bevelEnabled: false });
    eg.translate(0, 0, -0.01);
    return eg;
  });
  for (const zs of [-1, 1]) {
    add(g, tri, m.plaster, 0, 0, zs * (d / 2 - 0.005));
    // king post + collar timber on the gable
    box(g, 0.022, h * 0.85, 0.016, m.timber, 0, h * 0.42, zs * (d / 2 + 0.008), 0, false);
    box(g, w * 0.62, 0.02, 0.016, m.timber, 0, h * 0.38, zs * (d / 2 + 0.008), 0, false);
  }
  const ridge = cyl(g, 0.022, 0.022, d + overhang * 2 + 0.04, 8, m.timber, 0, h + 0.02, 0);
  ridge.rotation.x = Math.PI / 2;
  p.add(g);
}

/** Conical tower roof with flared eave ring and gilded finial. */
function conicalRoof(p: THREE.Object3D, m: ArchMaterials, r: number, h: number, y: number, x = 0, z = 0, seg = 28): void {
  cone(p, r, h, seg, m.roof, x, y + h / 2, z);
  torus(p, r * 0.97, 0.018, m.timber, x, y + 0.01, z, seg);
  sphere(p, Math.max(0.018, r * 0.09), m.gold, x, y + h + 0.01, z, 10);
  cone(p, Math.max(0.008, r * 0.04), r * 0.5, 6, m.gold, x, y + h + r * 0.25, z);
}

/** Merlons around a circle (tower top). */
function crenelRing(p: THREE.Object3D, m: ArchMaterials, r: number, y: number, count: number, x = 0, z = 0, mat: THREE.Material = m.stone): void {
  const mw = ((Math.PI * 2 * r) / count) * 0.55;
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    const b = box(p, mw, 0.07, 0.05, mat, x + Math.cos(a) * r, y + 0.035, z + Math.sin(a) * r);
    b.rotation.y = -a + Math.PI / 2;
  }
}

/** Merlons along a straight edge from (x0,z0) to (x1,z1). */
function crenelLine(p: THREE.Object3D, m: ArchMaterials, x0: number, z0: number, x1: number, z1: number, y: number, step = 0.1, mat: THREE.Material = m.stone): void {
  const len = Math.hypot(x1 - x0, z1 - z0);
  const n = Math.max(2, Math.floor(len / step));
  const ry = Math.atan2(-(z1 - z0), x1 - x0);
  for (let i = 0; i <= n; i += 2) {
    const t = i / n;
    box(p, step * 0.9, 0.07, 0.05, mat, x0 + (x1 - x0) * t, y + 0.035, z0 + (z1 - z0) * t, ry);
  }
}

/** Half-timber frame on a wall face (XY plane, facing +Z). */
function timberFrame(p: THREE.Object3D, m: ArchMaterials, w: number, h: number, x: number, y: number, z: number, ry: number, posts = 3): void {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.rotation.y = ry;
  const t = 0.022;
  box(g, w, t, t, m.timber, 0, 0, 0, 0, false);
  box(g, w, t, t, m.timber, 0, h, 0, 0, false);
  for (let i = 0; i <= posts; i++) {
    const px = -w / 2 + (w * i) / posts;
    box(g, t, h, t, m.timber, px, h / 2, 0, 0, false);
  }
  // diagonal braces in the outer bays
  const bay = w / posts;
  const diag = Math.hypot(bay, h);
  const ang = Math.atan2(h, bay);
  for (const side of [-1, 1]) {
    const brace = box(g, diag, t * 0.9, t * 0.9, m.timber, side * (w / 2 - bay / 2), h / 2, 0, 0, false);
    brace.rotation.z = side * ang;
  }
  p.add(g);
}

function chimney(p: THREE.Object3D, m: ArchMaterials, x: number, y: number, z: number, h: number): void {
  box(p, 0.09, h, 0.09, m.darkStone, x, y + h / 2, z);
  box(p, 0.12, 0.025, 0.12, m.darkStone, x, y + h, z);
  box(p, 0.05, 0.03, 0.05, m.darkStone, x, y + h + 0.03, z);
}

function foundation(p: THREE.Object3D, m: ArchMaterials, w: number, d: number, h = 0.26): void {
  box(p, w, h, d, m.darkStone, 0, h / 2, 0);
}

// ---------------------------------------------------------------------------
// Buildings
// ---------------------------------------------------------------------------

/** Jettied half-timbered cottage (3 silhouettes). */
export function buildCottage(m: ArchMaterials, lv: number, seed: number): THREE.Group {
  const rnd = mulberry32(seed);
  const g = new THREE.Group();
  const variant = Math.floor(rnd() * 3);
  const base = 0.24;

  if (variant === 2) {
    // Round tower-house with conical roof and lean-to
    const r = 0.27;
    const h = 0.62 * lv;
    cyl(g, r + 0.03, r + 0.04, base, 20, m.darkStone, 0, base / 2, 0);
    cyl(g, r, r, h, 24, m.stone, 0, base + h / 2, 0);
    torus(g, r + 0.005, 0.016, m.timber, 0, base + h * 0.55, 0);
    conicalRoof(g, m, r + 0.07, 0.48, base + h, 0, 0);
    door(g, m, 0.13, 0.2, 0, base, r + 0.004);
    for (const a of [0.9, 2.2, -0.9]) {
      archWindow(g, m, 0.07, 0.12, Math.sin(a) * (r + 0.006), base + h * 0.7, Math.cos(a) * (r + 0.006), a, m.darkStone);
    }
    // lean-to shed
    box(g, 0.26, 0.26, 0.3, m.plaster, -0.36, base + 0.13, -0.02);
    const shed = box(g, 0.32, 0.03, 0.36, m.roof, -0.37, base + 0.3, -0.02);
    shed.rotation.z = 0.35;
    chimney(g, m, 0.12, base + h - 0.05, -0.14, 0.32);
    return g;
  }

  const w = variant === 1 ? 0.5 : 0.58;
  const d = variant === 1 ? 0.5 : 0.46;
  const h1 = 0.3 * lv;
  const h2 = 0.28 * lv;
  const jetty = 0.035;
  foundation(g, m, w + 0.04, d + 0.04, base);
  // Ground floor: masonry
  box(g, w, h1, d, m.stone, 0, base + h1 / 2, 0);
  // Jetty floor beam
  box(g, w + jetty * 2 + 0.02, 0.035, d + jetty * 2 + 0.02, m.timber, 0, base + h1 + 0.017, 0);
  // Upper floor: plaster + timber frame
  const uw = w + jetty * 2;
  const ud = d + jetty * 2;
  box(g, uw, h2, ud, m.plaster, 0, base + h1 + 0.035 + h2 / 2, 0);
  const y2 = base + h1 + 0.035;
  timberFrame(g, m, uw, h2, 0, y2, ud / 2 + 0.006, 0, 3);
  timberFrame(g, m, uw, h2, 0, y2, -ud / 2 - 0.006, Math.PI, 3);
  timberFrame(g, m, ud, h2, uw / 2 + 0.006, y2, 0, Math.PI / 2, 2);
  timberFrame(g, m, ud, h2, -uw / 2 - 0.006, y2, 0, -Math.PI / 2, 2);
  // Roof (ridge along Z for variant 0, along X for variant 1)
  const roofH = 0.32 + rnd() * 0.08;
  if (variant === 0) {
    gabledRoof(g, m, ud, uw, roofH, y2 + h2, 0.07, 0, 0, Math.PI / 2);
  } else {
    gabledRoof(g, m, uw, ud, roofH + 0.06, y2 + h2, 0.07);
    // dormer
    const dg = new THREE.Group();
    dg.position.set(0, y2 + h2 + 0.06, ud / 2 - 0.08);
    box(dg, 0.16, 0.14, 0.16, m.plaster, 0, 0.07, 0);
    cottageWindow(dg, m, 0.08, 0.08, 0, 0.07, 0.082);
    gabledRoof(dg, m, 0.16, 0.18, 0.09, 0.14, 0.03, 0, 0.01);
    g.add(dg);
  }
  // Door + windows
  door(g, m, 0.12, 0.19, -w * 0.22, base, d / 2 + 0.004);
  cottageWindow(g, m, 0.09, 0.08, w * 0.2, base + h1 * 0.55, d / 2 + 0.006);
  cottageWindow(g, m, 0.09, 0.09, -uw * 0.25, y2 + h2 * 0.5, ud / 2 + 0.012);
  cottageWindow(g, m, 0.09, 0.09, uw * 0.25, y2 + h2 * 0.5, ud / 2 + 0.012);
  cottageWindow(g, m, 0.09, 0.09, 0, y2 + h2 * 0.5, -ud / 2 - 0.012, Math.PI);
  cottageWindow(g, m, 0.08, 0.08, uw / 2 + 0.012, y2 + h2 * 0.5, 0, Math.PI / 2);
  chimney(g, m, w * 0.28, y2 + h2 - 0.05, -d * 0.2, roofH + 0.18);
  // Flower box + barrel
  box(g, 0.13, 0.03, 0.04, m.wood, w * 0.2, base + h1 * 0.55 - 0.06, d / 2 + 0.03);
  cyl(g, 0.045, 0.04, 0.1, 12, m.wood, w / 2 + 0.06, base - 0.02 + 0.05, d / 2 - 0.05);
  torus(g, 0.046, 0.006, m.iron, w / 2 + 0.06, base + 0.06, d / 2 - 0.05, 12);
  return g;
}

/** Two-storey inn with hanging sign, porch and twin chimneys. */
export function buildTavern(m: ArchMaterials, lv: number): THREE.Group {
  const g = new THREE.Group();
  const base = 0.24;
  const w = 0.74;
  const d = 0.52;
  const h1 = 0.32 * lv;
  const h2 = 0.3 * lv;
  foundation(g, m, w + 0.04, d + 0.04, base);
  box(g, w, h1, d, m.stone, 0, base + h1 / 2, 0);
  const y2 = base + h1;
  box(g, w + 0.05, 0.035, d + 0.05, m.timber, 0, y2 + 0.017, 0);
  box(g, w + 0.03, h2, d + 0.03, m.plaster, 0, y2 + 0.035 + h2 / 2, 0);
  timberFrame(g, m, w + 0.03, h2, 0, y2 + 0.035, (d + 0.03) / 2 + 0.006, 0, 4);
  timberFrame(g, m, w + 0.03, h2, 0, y2 + 0.035, -(d + 0.03) / 2 - 0.006, Math.PI, 4);
  timberFrame(g, m, d + 0.03, h2, (w + 0.03) / 2 + 0.006, y2 + 0.035, 0, Math.PI / 2, 2);
  timberFrame(g, m, d + 0.03, h2, -(w + 0.03) / 2 - 0.006, y2 + 0.035, 0, -Math.PI / 2, 2);
  const roofY = y2 + 0.035 + h2;
  gabledRoof(g, m, d + 0.03, w + 0.03, 0.34, roofY, 0.08, 0, 0, Math.PI / 2);
  chimney(g, m, -w * 0.32, roofY - 0.05, 0.02, 0.42);
  chimney(g, m, w * 0.32, roofY - 0.05, -0.04, 0.38);
  // Ground floor: wide door + bay windows
  door(g, m, 0.15, 0.22, 0, base, d / 2 + 0.004);
  for (const sx of [-0.24, 0.24]) {
    archWindow(g, m, 0.12, 0.13, sx, base + h1 * 0.42, d / 2 + 0.006, 0, m.timber);
  }
  for (const sx of [-0.27, -0.09, 0.09, 0.27]) {
    cottageWindow(g, m, 0.08, 0.09, sx, y2 + 0.035 + h2 * 0.5, (d + 0.03) / 2 + 0.012);
    cottageWindow(g, m, 0.08, 0.09, sx, y2 + 0.035 + h2 * 0.5, -(d + 0.03) / 2 - 0.012, Math.PI);
  }
  // Porch roof on posts
  const porch = box(g, 0.42, 0.025, 0.16, m.roof, 0, base + h1 * 0.92, d / 2 + 0.08);
  porch.rotation.x = 0.3;
  for (const sx of [-0.19, 0.19]) box(g, 0.022, h1 * 0.85, 0.022, m.timber, sx, base + h1 * 0.42, d / 2 + 0.15);
  // Hanging sign on iron bracket
  box(g, 0.16, 0.012, 0.012, m.iron, w / 2 + 0.07, y2 - 0.02, d / 2 - 0.05);
  const sign = box(g, 0.012, 0.09, 0.12, m.cloth, w / 2 + 0.13, y2 - 0.08, d / 2 - 0.05);
  sign.rotation.y = 0;
  // Barrels and crates
  for (const [bx, bz] of [[-w / 2 - 0.06, d / 2 - 0.05], [-w / 2 - 0.06, d / 2 - 0.16]]) {
    cyl(g, 0.045, 0.04, 0.1, 12, m.wood, bx, base - 0.02 + 0.05, bz);
    torus(g, 0.046, 0.006, m.iron, bx, base + 0.06, bz, 12);
  }
  box(g, 0.09, 0.09, 0.09, m.wood, w / 2 + 0.07, base + 0.025, -d / 2 + 0.08, 0.4);
  return g;
}

/** Twin market stalls with striped awnings and wares. */
export function buildMarket(m: ArchMaterials, seed: number): THREE.Group {
  const rnd = mulberry32(seed);
  const g = new THREE.Group();
  box(g, 0.86, 0.2, 0.66, m.darkStone, 0, 0.1, 0);
  const goodsMats = [
    new THREE.MeshStandardMaterial({ color: '#d1452f', roughness: 0.6 }),
    new THREE.MeshStandardMaterial({ color: '#f0b733', roughness: 0.6 }),
    new THREE.MeshStandardMaterial({ color: '#7bb342', roughness: 0.6 }),
  ];
  for (const sx of [-0.22, 0.22]) {
    const s = new THREE.Group();
    s.position.set(sx, 0.2, (rnd() - 0.5) * 0.08);
    for (const [px, pz] of [[-0.16, -0.14], [0.16, -0.14], [-0.16, 0.14], [0.16, 0.14]]) {
      box(s, 0.02, 0.38, 0.02, m.timber, px, 0.19, pz);
    }
    box(s, 0.34, 0.12, 0.3, m.wood, 0, 0.06, 0.02);
    box(s, 0.38, 0.02, 0.34, m.timber, 0, 0.125, 0.02);
    // striped awning (alternating cloth / plaster strips)
    for (let i = 0; i < 6; i++) {
      const strip = box(s, 0.065, 0.016, 0.42, i % 2 === 0 ? m.cloth : m.plaster, -0.16 + i * 0.065, 0.42, 0.04);
      strip.rotation.x = 0.28;
    }
    // valance scallops
    for (let i = 0; i < 6; i++) {
      sphere(s, 0.03, i % 2 === 0 ? m.cloth : m.plaster, -0.16 + i * 0.065, 0.355, 0.24, 8);
    }
    // wares
    for (let i = 0; i < 7; i++) {
      sphere(s, 0.024 + rnd() * 0.01, goodsMats[i % 3], -0.12 + (i % 4) * 0.08, 0.15, -0.04 + Math.floor(i / 4) * 0.09, 8);
    }
    cyl(s, 0.05, 0.04, 0.03, 12, m.wood, 0.1, 0.145, 0.09);
    g.add(s);
  }
  // Sacks and a cart wheel
  for (let i = 0; i < 3; i++) sphere(g, 0.05, m.plaster, -0.36 + i * 0.07, 0.24, 0.27, 10);
  const wheel = torus(g, 0.08, 0.012, m.wood, 0.38, 0.28, 0.26, 16);
  wheel.rotation.set(0, 0.4, 0.2);
  return g;
}

/** Chapel with nave, bell tower, octagonal spire, rose window and buttresses. */
export function buildTemple(m: ArchMaterials, lv: number): THREE.Group {
  const g = new THREE.Group();
  const base = 0.24;
  const w = 0.42;
  const d = 0.72;
  const h = 0.48 * lv;
  foundation(g, m, w + 0.08, d + 0.06, base);
  box(g, w, h, d, m.stone, 0, base + h / 2, -0.04);
  gabledRoof(g, m, w, d, 0.3, base + h, 0.05, 0, -0.04);
  // Buttresses + lancet windows along the nave
  for (const side of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      const z = -0.3 + i * 0.25;
      const b = box(g, 0.05, h * 0.82, 0.05, m.darkStone, side * (w / 2 + 0.025), base + h * 0.41, z);
      b.rotation.x = 0;
      archWindow(g, m, 0.07, 0.2, side * (w / 2 + 0.006), base + h * 0.35, z + 0.12, side * Math.PI / 2, m.darkStone);
    }
  }
  // Front bell tower
  const tw = 0.26;
  const th = h + 0.34 * lv;
  box(g, tw, th, tw, m.stone, 0, base + th / 2, d / 2 - 0.02);
  // belfry openings
  for (const [ox, oz, ry] of [[0, tw / 2 + 0.004, 0], [tw / 2 + 0.004, 0, Math.PI / 2], [-tw / 2 - 0.004, 0, -Math.PI / 2]] as const) {
    archWindow(g, m, 0.09, 0.14, ox, base + th - 0.2, d / 2 - 0.02 + oz, ry, m.darkStone);
  }
  crenelLine(g, m, -tw / 2, d / 2 - 0.02 + tw / 2, tw / 2, d / 2 - 0.02 + tw / 2, base + th, 0.045);
  // Octagonal spire + gilded cross
  cone(g, tw * 0.62, 0.62 * lv, 8, m.roof, 0, base + th + 0.31 * lv, d / 2 - 0.02);
  box(g, 0.012, 0.12, 0.012, m.gold, 0, base + th + 0.62 * lv + 0.06, d / 2 - 0.02);
  box(g, 0.06, 0.012, 0.012, m.gold, 0, base + th + 0.62 * lv + 0.08, d / 2 - 0.02);
  // Rose window + portal
  const rose = add(g, cachedGeo('rose', () => new THREE.CylinderGeometry(0.07, 0.07, 0.02, 20)), m.glow, 0, base + th * 0.6, d / 2 - 0.02 + tw / 2 + 0.006, 0, false);
  rose.rotation.x = Math.PI / 2;
  torus(g, 0.075, 0.01, m.darkStone, 0, base + th * 0.6, d / 2 - 0.02 + tw / 2 + 0.012, 20).rotation.x = 0;
  door(g, m, 0.12, 0.2, 0, base, d / 2 - 0.02 + tw / 2 + 0.004);
  return g;
}

/** Stone watchtower with timber hoarding gallery and conical cap. */
export function buildWatchtower(m: ArchMaterials, lv: number): THREE.Group {
  const g = new THREE.Group();
  const base = 0.22;
  const h = 1.15 * lv;
  cyl(g, 0.3, 0.33, base, 20, m.darkStone, 0, base / 2, 0);
  cyl(g, 0.21, 0.27, h, 24, m.stone, 0, base + h / 2, 0);
  for (const f of [0.33, 0.66]) torus(g, 0.27 - 0.06 * f + 0.006, 0.014, m.darkStone, 0, base + h * f, 0);
  // arrow slits
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.4;
    const rr = 0.27 - 0.06 * 0.5;
    const s = box(g, 0.022, 0.09, 0.02, m.glow, Math.sin(a) * rr, base + h * 0.5, Math.cos(a) * rr, a, false);
    s.rotation.y = a;
  }
  door(g, m, 0.11, 0.18, 0, base, 0.265);
  // Corbels + hoarding
  const top = base + h;
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    box(g, 0.03, 0.06, 0.06, m.darkStone, Math.cos(a) * 0.22, top - 0.03, Math.sin(a) * 0.22, -a);
  }
  cyl(g, 0.28, 0.27, 0.16, 20, m.wood, 0, top + 0.08, 0, true);
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    box(g, 0.02, 0.17, 0.02, m.timber, Math.cos(a) * 0.282, top + 0.085, Math.sin(a) * 0.282);
    const ws = box(g, 0.05, 0.05, 0.012, m.glow, Math.cos(a + 0.31) * 0.278, top + 0.09, Math.sin(a + 0.31) * 0.278, 0, false);
    ws.rotation.y = -(a + 0.31) + Math.PI / 2;
  }
  cyl(g, 0.21, 0.21, 0.16, 16, m.stone, 0, top + 0.08, 0);
  conicalRoof(g, m, 0.34, 0.5, top + 0.16, 0, 0, 24);
  return g;
}

/** Wizard academy: tapered tower, balcony, spiral windows, onion-like dome. */
export function buildAcademyTower(m: ArchMaterials, lv: number): THREE.Group {
  const g = new THREE.Group();
  const base = 0.22;
  const h = 1.45 * lv;
  cyl(g, 0.36, 0.4, base, 24, m.darkStone, 0, base / 2, 0);
  cyl(g, 0.22, 0.3, h, 28, m.stone, 0, base + h / 2, 0);
  for (let i = 0; i < 7; i++) {
    const f = 0.15 + i * 0.11;
    const a = i * 1.25;
    const rr = 0.3 - 0.08 * f + 0.004;
    archWindow(g, m, 0.06, 0.11, Math.sin(a) * rr, base + h * f, Math.cos(a) * rr, a, m.darkStone);
  }
  torus(g, 0.25, 0.02, m.gold, 0, base + h * 0.72, 0);
  // balcony with railing
  const by = base + h * 0.8;
  cyl(g, 0.33, 0.27, 0.05, 28, m.darkStone, 0, by, 0);
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    box(g, 0.012, 0.08, 0.012, m.iron, Math.cos(a) * 0.31, by + 0.065, Math.sin(a) * 0.31);
  }
  torus(g, 0.31, 0.008, m.iron, 0, by + 0.105, 0);
  // upper drum + dome
  const top = base + h;
  cyl(g, 0.2, 0.22, 0.12, 24, m.stone, 0, top + 0.06, 0);
  const dome = add(g, cachedGeo('acadDome', () => {
    const pts: THREE.Vector2[] = [];
    for (let i = 0; i <= 16; i++) {
      const t = i / 16;
      const r = Math.sin(t * Math.PI * 0.85) * 0.26 * (1 - t * 0.35) + (1 - t) * 0.02;
      pts.push(new THREE.Vector2(Math.max(0.001, r), t * 0.42));
    }
    return new THREE.LatheGeometry(pts, 28);
  }), m.roof, 0, top + 0.12, 0);
  dome.castShadow = true;
  cone(g, 0.02, 0.18, 8, m.gold, 0, top + 0.62, 0);
  return g;
}

/** Harbor lighthouse with striped shaft, gallery and lantern room. */
export function buildLighthouse(m: ArchMaterials, lv: number): THREE.Group {
  const g = new THREE.Group();
  const base = 0.22;
  const h = 1.35 * lv;
  cyl(g, 0.34, 0.38, base, 8, m.darkStone, 0, base / 2, 0);
  const bands = 5;
  for (let i = 0; i < bands; i++) {
    const f0 = i / bands;
    const r0 = 0.27 - 0.1 * f0;
    const r1 = 0.27 - 0.1 * (f0 + 1 / bands);
    cyl(g, r1, r0, h / bands, 24, i % 2 === 0 ? m.plaster : m.roof, 0, base + h * (f0 + 0.5 / bands), 0);
  }
  door(g, m, 0.1, 0.17, 0, base, 0.265);
  const top = base + h;
  cyl(g, 0.24, 0.2, 0.04, 24, m.darkStone, 0, top + 0.02, 0);
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    box(g, 0.01, 0.08, 0.01, m.iron, Math.cos(a) * 0.225, top + 0.08, Math.sin(a) * 0.225);
  }
  torus(g, 0.225, 0.007, m.iron, 0, top + 0.12, 0);
  cyl(g, 0.13, 0.13, 0.18, 16, m.glow, 0, top + 0.13, 0);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    box(g, 0.012, 0.19, 0.012, m.iron, Math.cos(a) * 0.135, top + 0.13, Math.sin(a) * 0.135);
  }
  const cap = add(g, cachedGeo('lhCap', () => new THREE.SphereGeometry(0.16, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2)), m.roof, 0, top + 0.22, 0);
  cap.castShadow = true;
  sphere(g, 0.025, m.gold, 0, top + 0.39, 0, 8);
  return g;
}

/** Smithy: stone hall, glowing furnace mouth, tall ember-crowned stack, anvil, woodpile. */
export function buildForge(m: ArchMaterials, lv: number): THREE.Group {
  const g = new THREE.Group();
  const base = 0.22;
  const w = 0.64;
  const d = 0.5;
  const h = 0.4 * lv;
  foundation(g, m, w + 0.04, d + 0.04, base);
  box(g, w, h, d, m.darkStone, 0, base + h / 2, 0);
  gabledRoof(g, m, d, w, 0.28, base + h, 0.07, 0, 0, Math.PI / 2);
  // Furnace mouth with iron surround
  add(g, archGeo(0.22, 0.2, 0.03), m.iron, -0.1, base, d / 2 + 0.003, 0, false);
  add(g, archGeo(0.17, 0.16, 0.035), m.fire, -0.1, base + 0.005, d / 2 + 0.006, 0, false);
  // Stack
  const sh = h + 0.62;
  cyl(g, 0.08, 0.11, sh, 16, m.darkStone, w * 0.3, base + sh / 2, -d * 0.15);
  torus(g, 0.085, 0.015, m.iron, w * 0.3, base + sh - 0.04, -d * 0.15, 16);
  cyl(g, 0.065, 0.065, 0.02, 14, m.fire, w * 0.3, base + sh + 0.005, -d * 0.15);
  // Side windows
  archWindow(g, m, 0.08, 0.12, w * 0.2, base + h * 0.45, d / 2 + 0.006, 0, m.iron);
  archWindow(g, m, 0.08, 0.12, w / 2 + 0.006, base + h * 0.45, 0, Math.PI / 2, m.iron);
  // Anvil on block, quench barrel, woodpile
  cyl(g, 0.04, 0.05, 0.07, 10, m.wood, 0.2, base + 0.0, d / 2 + 0.12);
  box(g, 0.09, 0.03, 0.04, m.iron, 0.2, base + 0.05, d / 2 + 0.12);
  cone(g, 0.02, 0.05, 6, m.iron, 0.255, base + 0.05, d / 2 + 0.12).rotation.z = -Math.PI / 2;
  cyl(g, 0.05, 0.045, 0.09, 12, m.wood, -w / 2 - 0.07, base - 0.02 + 0.045, d / 2 - 0.06);
  const logGeo = cachedGeo('log', () => new THREE.CylinderGeometry(0.022, 0.022, 0.2, 8).rotateZ(Math.PI / 2));
  for (let i = 0; i < 5; i++) {
    add(g, logGeo, m.wood, -w / 2 - 0.02 + (i % 3) * 0.0, base - 0.08 + 0.022 + Math.floor(i / 3) * 0.04, -d / 2 + 0.06 + (i % 3) * 0.045, Math.PI / 2);
  }
  return g;
}

/** Royal castle keep: curtain plinth, crenellated keep, four corbelled corner towers, central spire. */
export function buildCastle(m: ArchMaterials, lv: number, grand: boolean): THREE.Group {
  const g = new THREE.Group();
  const base = 0.24;
  const kw = 0.82;
  const kh = 1.1 * lv;
  // Talus plinth (battered base)
  const plinth = add(g, cachedGeo('castlePlinth', () => new THREE.CylinderGeometry(0.66, 0.74, base + 0.06, 4, 1)), m.darkStone, 0, (base + 0.06) / 2, 0, Math.PI / 4);
  plinth.castShadow = true;
  box(g, kw, kh, kw, m.stone, 0, base + kh / 2, 0);
  // String courses
  for (const f of [0.34, 0.68]) box(g, kw + 0.02, 0.025, kw + 0.02, m.darkStone, 0, base + kh * f, 0);
  // Keep crenellations + walkway
  const top = base + kh;
  box(g, kw + 0.05, 0.03, kw + 0.05, m.darkStone, 0, top + 0.015, 0);
  const e = (kw + 0.04) / 2;
  crenelLine(g, m, -e, e, e, e, top + 0.03, 0.065);
  crenelLine(g, m, -e, -e, e, -e, top + 0.03, 0.065);
  crenelLine(g, m, e, -e, e, e, top + 0.03, 0.065);
  crenelLine(g, m, -e, -e, -e, e, top + 0.03, 0.065);
  // Windows on all faces (two rows)
  for (let face = 0; face < 4; face++) {
    const ry = (face * Math.PI) / 2;
    const nx = Math.sin(ry);
    const nz = Math.cos(ry);
    for (const row of [0.5, 0.78]) {
      for (const off of [-0.2, 0.2]) {
        const px = nx * (kw / 2 + 0.006) + Math.cos(ry) * off;
        const pz = nz * (kw / 2 + 0.006) - Math.sin(ry) * off;
        archWindow(g, m, 0.08, 0.15, px, base + kh * row, pz, ry, m.darkStone);
      }
    }
  }
  // Gatehouse: projecting arch with portcullis glow
  box(g, 0.34, 0.42, 0.12, m.stone, 0, base + 0.21, kw / 2 + 0.05);
  add(g, archGeo(0.2, 0.28, 0.13), m.fire, 0, base, kw / 2 + 0.056, 0, false);
  for (let i = -2; i <= 2; i++) box(g, 0.01, 0.27, 0.012, m.iron, i * 0.035, base + 0.135, kw / 2 + 0.118, 0, false);
  crenelLine(g, m, -0.17, kw / 2 + 0.1, 0.17, kw / 2 + 0.1, base + 0.42, 0.045);
  // Corner towers
  const tr = 0.17;
  const th = kh * 1.28;
  for (const [cx, cz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const x = cx * (kw / 2);
    const z = cz * (kw / 2);
    cyl(g, tr, tr + 0.03, th, 24, m.stone, x, base + th / 2, z);
    // corbel ring + overhanging parapet
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      box(g, 0.025, 0.05, 0.05, m.darkStone, x + Math.cos(a) * (tr + 0.01), base + th - 0.025, z + Math.sin(a) * (tr + 0.01), -a);
    }
    cyl(g, tr + 0.04, tr + 0.04, 0.06, 24, m.stone, x, base + th + 0.03, z);
    crenelRing(g, m, tr + 0.03, base + th + 0.06, 10, x, z);
    conicalRoof(g, m, tr + 0.05, 0.52 * (grand ? 1.2 : 1), base + th + 0.06, x, z, 28);
    for (const f of [0.35, 0.65]) {
      const a = Math.atan2(cz, cx);
      const s = box(g, 0.02, 0.07, 0.02, m.glow, x + Math.cos(a) * (tr + 0.012), base + th * f, z + Math.sin(a) * (tr + 0.012), 0, false);
      s.rotation.y = -a + Math.PI / 2;
    }
  }
  // Central donjon tower with spire
  const dr = 0.19;
  const dh = 0.42 * lv;
  cyl(g, dr, dr + 0.02, dh, 24, m.stone, 0, top + dh / 2, 0);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    archWindow(g, m, 0.05, 0.1, Math.sin(a) * (dr + 0.01), top + dh * 0.5, Math.cos(a) * (dr + 0.01), a, m.darkStone);
  }
  torus(g, dr + 0.01, 0.014, m.gold, 0, top + dh, 0);
  conicalRoof(g, m, dr + 0.06, grand ? 0.95 : 0.72, top + dh, 0, 0, 32);
  if (grand) {
    // Grand palace: flanking great hall wings with their own roofs
    for (const sx of [-1, 1]) {
      const wx = sx * (kw / 2 + 0.22);
      box(g, 0.36, kh * 0.55, 0.56, m.stone, wx, base + (kh * 0.55) / 2, 0.05);
      gabledRoof(g, m, 0.36, 0.56, 0.26, base + kh * 0.55, 0.05, wx, 0.05);
      for (const oz of [-0.12, 0.12]) archWindow(g, m, 0.07, 0.13, wx + sx * 0.186, base + kh * 0.3, 0.05 + oz, sx * Math.PI / 2, m.darkStone);
    }
  }
  return g;
}

/** Obelisk monument on a stepped plinth with glowing rune band and brazier bowls. */
export function buildMonument(m: ArchMaterials, lv: number): THREE.Group {
  const g = new THREE.Group();
  box(g, 0.56, 0.12, 0.56, m.darkStone, 0, 0.06, 0);
  box(g, 0.44, 0.1, 0.44, m.stone, 0, 0.17, 0);
  box(g, 0.3, 0.12, 0.3, m.darkStone, 0, 0.28, 0);
  const oh = 0.9 * lv;
  const ob = add(g, cachedGeo(`obelisk${r3(oh)}`, () => new THREE.CylinderGeometry(0.06, 0.1, oh, 4, 1)), m.stone, 0, 0.34 + oh / 2, 0, Math.PI / 4);
  ob.castShadow = true;
  add(g, cachedGeo('pyramidion', () => new THREE.ConeGeometry(0.085, 0.12, 4)), m.gold, 0, 0.34 + oh + 0.05, 0, Math.PI / 4);
  const band = add(g, cachedGeo('runeBand', () => new THREE.CylinderGeometry(0.093, 0.096, 0.03, 4, 1)), m.glow, 0, 0.34 + oh * 0.25, 0, Math.PI / 4, false);
  band.castShadow = false;
  for (const [bx, bz] of [[-0.23, 0.23], [0.23, 0.23], [-0.23, -0.23], [0.23, -0.23]]) {
    cyl(g, 0.012, 0.016, 0.16, 8, m.iron, bx, 0.2, bz);
    cyl(g, 0.04, 0.02, 0.03, 12, m.iron, bx, 0.29, bz);
    sphere(g, 0.028, m.fire, bx, 0.31, bz, 8);
  }
  return g;
}

/** Curtain wall segment with merlons, walkway and a small flanking turret. */
export function buildWallSegment(m: ArchMaterials, lv: number): THREE.Group {
  const g = new THREE.Group();
  const len = 0.92;
  const h = 0.42 * lv;
  box(g, len + 0.04, 0.1, 0.24, m.darkStone, 0, 0.05, 0);
  box(g, len, h, 0.16, m.stone, 0, 0.1 + h / 2, 0);
  box(g, len, 0.025, 0.2, m.darkStone, 0, 0.1 + h + 0.012, 0);
  crenelLine(g, m, -len / 2, 0.08, len / 2, 0.08, 0.1 + h + 0.025, 0.07);
  crenelLine(g, m, -len / 2, -0.08, len / 2, -0.08, 0.1 + h + 0.025, 0.07);
  // buttresses
  for (const x of [-0.3, 0, 0.3]) {
    const b = box(g, 0.06, h * 0.7, 0.05, m.darkStone, x, 0.1 + h * 0.35, 0.1);
    b.rotation.x = -0.12;
  }
  // turret
  const tx = len / 2;
  const th = h + 0.28;
  cyl(g, 0.12, 0.14, th, 20, m.stone, tx, 0.1 + th / 2, 0);
  crenelRing(g, m, 0.12, 0.1 + th, 9, tx, 0);
  conicalRoof(g, m, 0.15, 0.3, 0.1 + th + 0.06, tx, 0, 20);
  const slit = box(g, 0.02, 0.07, 0.02, m.glow, tx, 0.1 + th * 0.6, 0.125, 0, false);
  slit.castShadow = false;
  return g;
}

/** Overgrown ruin: broken columns, toppled drums, collapsed arch and rubble. */
export function buildRuin(m: ArchMaterials, seed: number): THREE.Group {
  const rnd = mulberry32(seed);
  const g = new THREE.Group();
  box(g, 0.78, 0.08, 0.6, m.darkStone, 0, 0.04, 0, rnd() * 0.3);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.4;
    const hh = 0.22 + rnd() * 0.45;
    const col = cyl(g, 0.055, 0.065, hh, 14, m.stone, Math.cos(a) * 0.28, 0.08 + hh / 2, Math.sin(a) * 0.22);
    col.rotation.z = (rnd() - 0.5) * 0.25;
    box(g, 0.15, 0.04, 0.15, m.darkStone, Math.cos(a) * 0.28, 0.1, Math.sin(a) * 0.22);
    if (hh > 0.45) box(g, 0.14, 0.035, 0.14, m.stone, Math.cos(a) * 0.28, 0.08 + hh + 0.017, Math.sin(a) * 0.22);
  }
  // Collapsed arch fragment
  const arc = add(g, cachedGeo('ruinArc', () => new THREE.TorusGeometry(0.2, 0.045, 8, 16, Math.PI * 0.62)), m.stone, -0.05, 0.12, -0.16);
  arc.rotation.z = 0.25;
  // Fallen drums and rubble
  const drum = cyl(g, 0.055, 0.055, 0.14, 14, m.stone, 0.22, 0.12, 0.2);
  drum.rotation.z = Math.PI / 2;
  drum.rotation.y = rnd();
  for (let i = 0; i < 6; i++) {
    const rb = add(g, cachedGeo(`rubble${i % 3}`, () => new THREE.DodecahedronGeometry(0.035 + (i % 3) * 0.012, 0)), m.stone, (rnd() - 0.5) * 0.6, 0.1, (rnd() - 0.5) * 0.45);
    rb.rotation.set(rnd() * 3, rnd() * 3, rnd() * 3);
  }
  return g;
}
