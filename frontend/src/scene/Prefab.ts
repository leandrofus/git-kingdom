import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Prefab pipeline: author detailed models as ordinary THREE.Group hierarchies, then
 * bake them into one geometry per material. Baked prefabs are drawn with InstancedMesh
 * (vegetation, rocks, repeated buildings) and static scenery is merged in place, so
 * high-poly models cost a handful of draw calls instead of thousands.
 */

export interface PrefabPart {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  castShadow: boolean;
  receiveShadow: boolean;
  /** Per-instance color is applied to this part only (e.g. roofs tinted by faction). */
  tintable: boolean;
}

export interface Prefab {
  parts: PrefabPart[];
}

const _m = new THREE.Matrix4();
const _inv = new THREE.Matrix4();

/** Normalize a geometry so any set of geometries can be merged together. */
function normalizeGeometry(src: THREE.BufferGeometry, matrix: THREE.Matrix4, withColor: boolean): THREE.BufferGeometry {
  let g = src.index ? src.toNonIndexed() : src.clone();
  g.applyMatrix4(matrix);
  if (!g.attributes.normal) g.computeVertexNormals();
  const count = g.attributes.position.count;
  if (!g.attributes.uv) {
    g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(count * 2), 2));
  }
  if (withColor) {
    if (!g.attributes.color) {
      const c = new Float32Array(count * 3).fill(1);
      g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
    }
  } else if (g.attributes.color) {
    g.deleteAttribute('color');
  }
  for (const name of Object.keys(g.attributes)) {
    if (name !== 'position' && name !== 'normal' && name !== 'uv' && name !== 'color') {
      g.deleteAttribute(name);
    }
  }
  g.morphAttributes = {};
  g.clearGroups();
  return g;
}

function materialNeedsColor(mat: THREE.Material): boolean {
  return (mat as THREE.MeshStandardMaterial).vertexColors === true;
}

/**
 * Bakes every Mesh under `root` (relative to root's own frame) into one merged geometry per material.
 */
export function bakePrefab(root: THREE.Object3D): Prefab {
  root.updateMatrixWorld(true);
  _inv.copy(root.matrixWorld).invert();
  const buckets = new Map<THREE.Material, { geoms: THREE.BufferGeometry[]; cast: boolean; receive: boolean }>();

  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || (mesh as unknown as THREE.InstancedMesh).isInstancedMesh) return;
    if (!mesh.visible) return;
    const mat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    _m.multiplyMatrices(_inv, mesh.matrixWorld);
    const g = normalizeGeometry(mesh.geometry, _m, materialNeedsColor(mat));
    let b = buckets.get(mat);
    if (!b) {
      b = { geoms: [], cast: false, receive: false };
      buckets.set(mat, b);
    }
    b.geoms.push(g);
    b.cast ||= mesh.castShadow;
    b.receive ||= mesh.receiveShadow;
  });

  const parts: PrefabPart[] = [];
  for (const [material, b] of buckets) {
    const merged = b.geoms.length === 1 ? b.geoms[0] : mergeGeometries(b.geoms, false);
    for (const g of b.geoms) if (g !== merged) g.dispose();
    if (!merged) continue;
    merged.computeBoundingSphere();
    parts.push({
      geometry: merged,
      material,
      castShadow: b.cast,
      receiveShadow: b.receive || true,
      tintable: material.userData.tintable === true,
    });
  }
  return { parts };
}

/** Collects instance transforms of many prefabs and emits InstancedMeshes. */
export class PrefabBatcher {
  private entries = new Map<Prefab, Array<{ matrix: THREE.Matrix4; color?: THREE.Color }>>();

  add(prefab: Prefab, matrix: THREE.Matrix4, color?: THREE.Color): void {
    let list = this.entries.get(prefab);
    if (!list) {
      list = [];
      this.entries.set(prefab, list);
    }
    list.push({ matrix: matrix.clone(), color });
  }

  addTRS(prefab: Prefab, x: number, y: number, z: number, rotY: number, sx: number, sy = sx, sz = sx, color?: THREE.Color): void {
    _q.setFromAxisAngle(_up, rotY);
    _p.set(x, y, z);
    _s.set(sx, sy, sz);
    _m.compose(_p, _q, _s);
    this.add(prefab, _m, color);
  }

  build(target: THREE.Object3D): THREE.InstancedMesh[] {
    const out: THREE.InstancedMesh[] = [];
    const white = new THREE.Color(1, 1, 1);
    for (const [prefab, list] of this.entries) {
      if (list.length === 0) continue;
      for (const part of prefab.parts) {
        const im = new THREE.InstancedMesh(part.geometry, part.material, list.length);
        im.castShadow = part.castShadow;
        im.receiveShadow = part.receiveShadow;
        for (let i = 0; i < list.length; i++) {
          im.setMatrixAt(i, list[i].matrix);
          if (part.tintable) im.setColorAt(i, list[i].color ?? white);
        }
        im.instanceMatrix.needsUpdate = true;
        if (im.instanceColor) im.instanceColor.needsUpdate = true;
        im.computeBoundingSphere();
        target.add(im);
        out.push(im);
      }
    }
    this.entries.clear();
    return out;
  }
}

const _q = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);

/**
 * Collapses all static meshes under `root` into one merged mesh per material (in root's frame).
 * Objects in `keep` (and their subtrees), sprites, points, lights and named dynamic props stay live.
 */
export function mergeStaticMeshes(root: THREE.Object3D, keep: Iterable<THREE.Object3D> = []): void {
  const keepSet = new Set<THREE.Object3D>(keep);
  root.updateMatrixWorld(true);
  _inv.copy(root.matrixWorld).invert();

  const victims: THREE.Mesh[] = [];
  const visit = (obj: THREE.Object3D) => {
    if (keepSet.has(obj) || obj.userData.dynamic === true || obj.name === 'issue-brazier') return;
    const mesh = obj as THREE.Mesh;
    if (mesh.isMesh && !(mesh as unknown as THREE.InstancedMesh).isInstancedMesh && mesh.visible) {
      const mat = Array.isArray(mesh.material) ? null : mesh.material;
      if (mat && !(mat as THREE.Material).transparent) victims.push(mesh);
    }
    for (const c of obj.children) visit(c);
  };
  for (const c of root.children) visit(c);
  if (victims.length < 2) return;

  const buckets = new Map<THREE.Material, { geoms: THREE.BufferGeometry[]; cast: boolean; receive: boolean }>();
  for (const mesh of victims) {
    const mat = mesh.material as THREE.Material;
    _m.multiplyMatrices(_inv, mesh.matrixWorld);
    const g = normalizeGeometry(mesh.geometry, _m, materialNeedsColor(mat));
    let b = buckets.get(mat);
    if (!b) {
      b = { geoms: [], cast: false, receive: false };
      buckets.set(mat, b);
    }
    b.geoms.push(g);
    b.cast ||= mesh.castShadow;
    b.receive ||= mesh.receiveShadow;
    mesh.parent?.remove(mesh);
  }

  for (const [mat, b] of buckets) {
    // Split huge buckets so frustum culling still helps on giant cities.
    const CHUNK = 900;
    for (let i = 0; i < b.geoms.length; i += CHUNK) {
      const slice = b.geoms.slice(i, i + CHUNK);
      const merged = slice.length === 1 ? slice[0] : mergeGeometries(slice, false);
      if (!merged) continue;
      for (const g of slice) if (g !== merged) g.dispose();
      merged.computeBoundingSphere();
      const m = new THREE.Mesh(merged, mat);
      m.castShadow = b.cast;
      m.receiveShadow = true;
      root.add(m);
    }
  }
}

/** HDR emissive material: values above 1.0 feed the bloom pass so windows, fires and crystals glow. */
export function makeGlowMaterial(hex: THREE.ColorRepresentation, intensity = 2.5): THREE.MeshBasicMaterial {
  const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(hex).multiplyScalar(intensity) });
  mat.userData.glow = true;
  return mat;
}

/** Shared animation clock for vertex-shader wind on foliage, grass, banners and clouds. */
export const windUniforms = { uWindTime: { value: 0 } };

/**
 * Injects a gentle wind sway into a standard material. Displacement grows with local height,
 * and the phase is taken from the instance position so each tree moves on its own.
 */
export function applyWind(material: THREE.Material, strength = 0.05, frequency = 1.6): void {
  const prev = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    prev?.call(material, shader, renderer);
    shader.uniforms.uWindTime = windUniforms.uWindTime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uWindTime;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        {
          vec3 wOrigin = vec3(0.0);
          #ifdef USE_INSTANCING
            wOrigin = instanceMatrix[3].xyz;
          #endif
          float wPhase = wOrigin.x * 0.37 + wOrigin.z * 0.29;
          float wH = max(0.0, transformed.y);
          float sway = sin(uWindTime * ${frequency.toFixed(3)} + wPhase) * 0.7 + sin(uWindTime * ${(frequency * 2.3).toFixed(3)} + wPhase * 1.7) * 0.3;
          transformed.x += sway * ${strength.toFixed(4)} * wH * wH;
          transformed.z += cos(uWindTime * ${(frequency * 0.8).toFixed(3)} + wPhase) * ${(strength * 0.5).toFixed(4)} * wH * wH;
        }`
      );
  };
  material.customProgramCacheKey = () => `wind-${strength}-${frequency}`;
}
