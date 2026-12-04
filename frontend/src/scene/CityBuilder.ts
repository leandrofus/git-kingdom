import * as THREE from 'three';
import type { Settlement } from '../api/client';
import {
  createArticulatedCitizen,
  createDetailedGalleon,
  createFarmPlot,
  createLumberCamp,
  createRuralWindmill,
  type ArticulatedHuman,
} from './EntityModels';
import { getRoofTextures, getStoneTextures, getTerrainDetailTextures, getWoodTextures } from './ProceduralTextures';
import {
  buildAcademyTower,
  buildCastle,
  buildCottage,
  buildForge,
  buildLighthouse,
  buildMarket,
  buildMonument,
  buildRuin,
  buildTavern,
  buildTemple,
  buildWatchtower,
  createArchMaterials,
  type ArchMaterials,
} from './Architecture';
import { bakePrefab, makeGlowMaterial, mergeStaticMeshes, PrefabBatcher, type Prefab } from './Prefab';
import { getTreePrefabs, type TreeKind } from './Nature';

export interface CityCitizen {
  human: ArticulatedHuman;
  mesh: THREE.Group;
  axis: 'x' | 'z';
  lane: number;
  min: number;
  max: number;
  speed: number;
  dir: number;
  phase: number;
  baseY: number;
}

export interface CityDynamicRefs {
  group: THREE.Group;
  citizens: CityCitizen[];
  spinners: THREE.Object3D[];
  flags: THREE.Mesh[];
  embers: THREE.Points | null;
  skyColor: string;
  fogColor: string;
  sunColor: string;
  sunIntensity: number;
  layoutName: string;
  cityExtent: number;
  archKey: string;
}

export type CityLayout = 'radial' | 'canal' | 'terraced' | 'harbor_crescent' | 'twin_bastion';

interface ArchTheme {
  groundColor: string;
  plazaColor: string;
  roadColor: string;
  wallColor: string;
  roofColor: string;
  accentColor: string;
  glowColor: string;
  skyColor: string;
  fogColor: string;
  sunColor: string;
  sunIntensity: number;
  treeColor: string;
}

const THEMES: Record<string, ArchTheme> = {
  forge: {
    groundColor: '#3f423b',
    plazaColor: '#6e6058',
    roadColor: '#7a6b61',
    wallColor: '#9a918a',
    roofColor: '#9c3a24',
    accentColor: '#ff6a2b',
    glowColor: '#ff8a3d',
    skyColor: '#1a1110',
    fogColor: '#211412',
    sunColor: '#ffaa70',
    sunIntensity: 1.8,
    treeColor: '#5c4632',
  },
  merchant: {
    groundColor: '#69854f',
    plazaColor: '#dcd0b8',
    roadColor: '#c4b599',
    wallColor: '#eee4d0',
    roofColor: '#c96a38',
    accentColor: '#e0a93b',
    glowColor: '#ffdf8c',
    skyColor: '#162534',
    fogColor: '#1b2d3e',
    sunColor: '#fff1d0',
    sunIntensity: 2.1,
    treeColor: '#437340',
  },
  academy: {
    groundColor: '#374a4f',
    plazaColor: '#515d73',
    roadColor: '#62708a',
    wallColor: '#d7dfed',
    roofColor: '#3e5c99',
    accentColor: '#75c4ff',
    glowColor: '#96dbff',
    skyColor: '#0c1426',
    fogColor: '#121d33',
    sunColor: '#cfe0ff',
    sunIntensity: 1.7,
    treeColor: '#2e5d56',
  },
  harbor: {
    groundColor: '#5b7a52',
    plazaColor: '#bdb29d',
    roadColor: '#a69a84',
    wallColor: '#e6dfd0',
    roofColor: '#2c857d',
    accentColor: '#47b8ad',
    glowColor: '#ffe394',
    skyColor: '#102230',
    fogColor: '#152b3d',
    sunColor: '#fff2d9',
    sunIntensity: 2.0,
    treeColor: '#386b4a',
  },
  citadel: {
    groundColor: '#4f6344',
    plazaColor: '#9e9b93',
    roadColor: '#87847c',
    wallColor: '#ccc5b8',
    roofColor: '#7d3951',
    accentColor: '#c99e4c',
    glowColor: '#ffd67d',
    skyColor: '#131a24',
    fogColor: '#19222e',
    sunColor: '#f7e7cc',
    sunIntensity: 1.9,
    treeColor: '#355433',
  },
  grove: {
    groundColor: '#4d7845',
    plazaColor: '#cfc9b6',
    roadColor: '#b3ab94',
    wallColor: '#ebe2d0',
    roofColor: '#3c7a50',
    accentColor: '#e38ca6',
    glowColor: '#ffe5a3',
    skyColor: '#122329',
    fogColor: '#182e36',
    sunColor: '#fff4d9',
    sunIntensity: 2.05,
    treeColor: '#d97b96',
  },
  monolith: {
    groundColor: '#34383d',
    plazaColor: '#4d535c',
    roadColor: '#5e6570',
    wallColor: '#757c87',
    roofColor: '#8f7d58',
    accentColor: '#d9b566',
    glowColor: '#f2cc70',
    skyColor: '#0e1219',
    fogColor: '#141a24',
    sunColor: '#e8dbc2',
    sunIntensity: 1.65,
    treeColor: '#405248',
  },
  ruins: {
    groundColor: '#44543d',
    plazaColor: '#6f756b',
    roadColor: '#61675d',
    wallColor: '#888e83',
    roofColor: '#515e4b',
    accentColor: '#7fb593',
    glowColor: '#8cd9b2',
    skyColor: '#121c1b',
    fogColor: '#182624',
    sunColor: '#c8d9d0',
    sunIntensity: 1.4,
    treeColor: '#305434',
  },
};

const LAYOUTS: CityLayout[] = ['radial', 'canal', 'terraced', 'harbor_crescent', 'twin_bastion'];

function seededRand(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function hashString(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

function shiftColor(hex: string, dh: number, ds: number, dl: number): THREE.Color {
  const c = new THREE.Color(hex);
  c.offsetHSL(dh, ds, dl);
  return c;
}

/**
 * Creates a true extruded triangular pitched roof with overhanging eaves and timber ridge beam
 * instead of a low-poly 4-sided pyramid!
 */
function createGabledRoof(
  width: number,
  depth: number,
  height: number,
  roofMat: THREE.Material,
  woodMat: THREE.Material
): THREE.Group {
  const g = new THREE.Group();
  const halfW = width * 0.5 + 0.16;
  const shape = new THREE.Shape();
  shape.moveTo(-halfW, 0);
  shape.lineTo(halfW, 0);
  shape.lineTo(0, height);
  shape.closePath();

  const extrudeLen = depth + 0.28;
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: extrudeLen,
    bevelEnabled: true,
    bevelThickness: 0.03,
    bevelSize: 0.03,
    bevelSegments: 2,
  });
  geo.translate(0, 0, -extrudeLen / 2);

  const roofMesh = new THREE.Mesh(geo, roofMat);
  roofMesh.castShadow = true;
  roofMesh.receiveShadow = true;

  // Timber ridge beam along peak
  const ridge = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, extrudeLen + 0.12, 10), woodMat);
  ridge.rotation.x = Math.PI / 2;
  ridge.position.y = height + 0.02;

  g.add(roofMesh, ridge);
  return g;
}

/**
 * Creates a detailed wrought-iron street lantern with curved bracket & warm glow.
 */
function createStreetLantern(ironMat: THREE.Material, glowMat: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.11, 0.28, 12), ironMat);
  base.position.y = 0.14;
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.05, 1.45, 10), ironMat);
  pole.position.y = 0.95;
  const arm = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.04, 0.04), ironMat);
  arm.position.set(0.12, 1.64, 0);
  const cap = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.14, 8), ironMat);
  cap.position.set(0.24, 1.6, 0);
  const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.06, 0.18, 8), glowMat);
  lamp.position.set(0.24, 1.46, 0);
  g.add(base, pole, arm, cap, lamp);
  return g;
}

/**
 * Builds a high-detail architectural 3D diorama for a single settlement (GitHub repo).
 */
export function buildCityDiorama(s: Settlement): CityDynamicRefs {
  const archKey = s.kind === 'ruins' ? 'ruins' : THEMES[s.architecture] ? s.architecture : 'monolith';
  const baseTheme = THEMES[archKey];
  const seed = hashString(s.id + ':' + s.displayName + ':' + s.language);
  const rand = seededRand(seed);

  let layout: CityLayout = LAYOUTS[seed % LAYOUTS.length];
  if (archKey === 'harbor' && seed % 2 === 0) layout = 'harbor_crescent';

  const hueShift = (rand() - 0.5) * 0.14;
  const lightShift = (rand() - 0.5) * 0.08;

  const group = new THREE.Group();
  const citizens: CityCitizen[] = [];
  const spinners: THREE.Object3D[] = [];
  const flags: THREE.Mesh[] = [];

  const stoneTex = getStoneTextures(2);
  const roofTex = getRoofTextures(3);
  const woodTex = getWoodTextures(2);
  const terrainTex = getTerrainDetailTextures();

  const wallMat = new THREE.MeshStandardMaterial({
    color: shiftColor(baseTheme.wallColor, hueShift * 0.3, 0, lightShift),
    map: stoneTex.map,
    bumpMap: stoneTex.bumpMap,
    bumpScale: 0.09,
    roughness: 0.8,
  });
  const roofMat = new THREE.MeshStandardMaterial({
    color: shiftColor(baseTheme.roofColor, hueShift, 0.04, lightShift),
    map: roofTex.map,
    bumpMap: roofTex.bumpMap,
    bumpScale: 0.08,
    roughness: 0.54,
    metalness: 0.08,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: shiftColor(baseTheme.accentColor, hueShift * 0.5, 0, 0),
    roughness: 0.4,
    metalness: 0.32,
  });
  const glowMat = makeGlowMaterial(baseTheme.glowColor, 2.4);
  const batch = new PrefabBatcher();
  const archMats = createArchMaterials(shiftColor(baseTheme.roofColor, hueShift, 0.04, lightShift).getStyle(), archKey === 'ruins', {
    wallHex: shiftColor(baseTheme.wallColor, hueShift * 0.3, 0, lightShift).getStyle(),
    clothHex: baseTheme.accentColor,
    glowHex: baseTheme.glowColor,
  });
  archMats.roof.userData.tintable = true;
  const catalog = buildCityCatalog(archKey, archMats);
  const catalogTotal = catalog.reduce((acc, c) => acc + c.weight, 0);
  const pickBuilding = (r: number): CatalogEntry => {
    let x = r * catalogTotal;
    for (const c of catalog) {
      x -= c.weight;
      if (x <= 0) return c;
    }
    return catalog[catalog.length - 1];
  };
  const treeKind: TreeKind = archKey === 'forge' ? 'pine' : archKey === 'grove' ? 'cherry' : archKey === 'ruins' ? 'autumn' : 'oak';
  const treeSet = getTreePrefabs(treeKind);
  const pineSet = getTreePrefabs('pine');
  const addTree = (x: number, y: number, z: number, sc: number) => {
    const usePine = treeKind !== 'pine' && rand() < 0.3;
    const set = usePine ? pineSet : treeSet;
    const v = 0.88 + rand() * 0.22;
    batch.addTRS(set[Math.floor(rand() * set.length)], x, y, z, rand() * Math.PI * 2, sc, sc * (0.9 + rand() * 0.25), sc, new THREE.Color(v, v * (0.97 + rand() * 0.06), v * 0.95));
  };
  const woodMat = new THREE.MeshStandardMaterial({
    color: '#7a5638',
    map: woodTex.map,
    bumpMap: woodTex.bumpMap,
    bumpScale: 0.06,
    roughness: 0.86,
  });
  const darkWoodMat = new THREE.MeshStandardMaterial({
    color: '#47301e',
    map: woodTex.map,
    roughness: 0.9,
  });
  const ironMat = new THREE.MeshStandardMaterial({ color: '#383d45', metalness: 0.78, roughness: 0.32 });
  const darkStoneMat = new THREE.MeshStandardMaterial({
    color: '#575b61',
    map: stoneTex.map,
    bumpMap: stoneTex.bumpMap,
    bumpScale: 0.09,
    roughness: 0.86,
  });
  const roadMat = new THREE.MeshStandardMaterial({
    color: baseTheme.roadColor,
    map: stoneTex.map,
    bumpMap: stoneTex.bumpMap,
    bumpScale: 0.06,
    roughness: 0.88,
  });
  const plazaMat = new THREE.MeshStandardMaterial({
    color: baseTheme.plazaColor,
    map: stoneTex.map,
    bumpMap: stoneTex.bumpMap,
    bumpScale: 0.06,
    roughness: 0.85,
  });

  // True logarithmic scale from real repo magnitude (personal 2-star repo vs 180k-star linux!)
  const logMag = Math.log10(Math.max(1, s.stars + s.forks * 2 + 1));
  // Half-extent: ~16 (tiny repo) -> ~26 (small) -> ~42 (1k stars) -> ~76 (180k-star mega-repo like linux!)
  const cityExtent = Math.round(Math.min(78, Math.max(16, 15 + logMag * 11.2 + (s.tier - 1) * 2)));
  const wallHalf = Math.round(cityExtent * 0.72);
  const landmarkBoost = 0.85 + logMag * 0.26;

  // Warm plaza point light so buildings & streets glow richly at close range
  const plazaLight = new THREE.PointLight(baseTheme.glowColor, 2.8, cityExtent * 1.4);
  plazaLight.position.set(0, 7.5, 0);
  group.add(plazaLight);

  // 1. Sprawling Organic Countryside Terrain (NO circular disc! Stretches smoothly to the misty horizon)
  const terrainSize = cityExtent * 4.8;
  const terrainGeo = new THREE.PlaneGeometry(terrainSize, terrainSize, 96, 96);
  terrainGeo.rotateX(-Math.PI / 2);
  const tPos = terrainGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < tPos.count; i++) {
    const vx = tPos.getX(i);
    const vz = tPos.getZ(i);
    const distFromCity = Math.max(Math.abs(vx), Math.abs(vz));
    // Keep the urban core flat, then rise gently into natural surrounding hills beyond the city!
    if (distFromCity > cityExtent + 4) {
      const hillFactor = Math.min(1, (distFromCity - (cityExtent + 4)) / 36);
      const h =
        (Math.sin(vx * 0.065 + seed * 0.01) * Math.cos(vz * 0.06 - seed * 0.01) * 5.2 +
          Math.sin((vx + vz) * 0.11) * 2.1 +
          2.8) *
        hillFactor;
      tPos.setY(i, Math.max(0, h));
    }
  }
  terrainGeo.computeVertexNormals();

  const earth = new THREE.Mesh(
    terrainGeo,
    new THREE.MeshStandardMaterial({
      color: shiftColor(baseTheme.groundColor, hueShift * 0.25, 0, lightShift * 0.5),
      map: terrainTex.map,
      bumpMap: terrainTex.bumpMap,
      bumpScale: 0.08,
      roughness: 0.92,
    })
  );
  earth.receiveShadow = true;
  group.add(earth);

  const elevationAt = (x: number, z: number): number => {
    if (layout === 'terraced') {
      const boxDist = Math.max(Math.abs(x), Math.abs(z));
      if (boxDist < 8.5) return 2.2;
      if (boxDist < wallHalf * 0.65) return 1.05;
      return 0.08;
    }
    return 0.08;
  };

  // 2. Rectangular / Organic Urban Geography scaled to cityExtent
  const roadLen = cityExtent * 2.15;
  if (layout === 'terraced') {
    const midSize = wallHalf * 1.3;
    const midTier = new THREE.Mesh(new THREE.BoxGeometry(midSize, 1.05, midSize), plazaMat);
    midTier.position.y = 0.52;
    midTier.receiveShadow = true;

    const topTier = new THREE.Mesh(new THREE.BoxGeometry(17, 1.15, 17), darkStoneMat);
    topTier.position.y = 1.62;
    topTier.receiveShadow = true;
    group.add(midTier, topTier);

    for (const [sx, sz, rot] of [
      [0, 9.6, 0],
      [0, -9.6, Math.PI],
      [9.6, 0, Math.PI / 2],
      [-9.6, 0, -Math.PI / 2],
    ]) {
      const stairs = new THREE.Mesh(new THREE.BoxGeometry(3.2, 1.25, 3.6), roadMat);
      stairs.position.set(sx, 1.12, sz);
      stairs.rotation.y = rot;
      stairs.rotation.x = 0.32;
      group.add(stairs);
    }
  } else if (layout === 'canal') {
    const waterColor = archKey === 'forge' ? '#e8501c' : '#1b5a73';
    const canal = new THREE.Mesh(
      new THREE.BoxGeometry(5.2, 0.24, terrainSize * 0.75),
      new THREE.MeshStandardMaterial({ color: waterColor, roughness: 0.15, metalness: 0.34 })
    );
    canal.position.set(0, 0.04, 0);
    group.add(canal);

    for (const bz of [-Math.round(wallHalf * 0.7), 0, Math.round(wallHalf * 0.7)]) {
      const bridge = new THREE.Mesh(new THREE.BoxGeometry(7.6, 0.45, 3.0), plazaMat);
      bridge.position.set(0, 0.48, bz);
      bridge.castShadow = true;
      for (const rz of [-1.38, 1.38]) {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(7.6, 0.55, 0.22), darkStoneMat);
        rail.position.set(0, 0.85, bz + rz);
        group.add(rail);
      }
      group.add(bridge);
    }

    for (const sx of [-4.0, 4.0]) {
      const quay = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.16, roadLen), roadMat);
      quay.position.set(sx, 0.08, 0);
      group.add(quay);
    }
  } else if (layout === 'harbor_crescent') {
    const bayZ = wallHalf + 6;
    const bayWater = new THREE.Mesh(
      new THREE.BoxGeometry(terrainSize * 0.85, 0.22, 34),
      new THREE.MeshStandardMaterial({ color: '#174c63', roughness: 0.16, metalness: 0.36 })
    );
    bayWater.position.set(0, 0.03, bayZ + 12);
    group.add(bayWater);

    const seawall = new THREE.Mesh(new THREE.BoxGeometry(cityExtent * 2.2, 0.6, 2.2), darkStoneMat);
    seawall.position.set(0, 0.3, bayZ - 5);
    group.add(seawall);

    const pierCount = Math.min(5, Math.max(3, s.tier + 1));
    for (let p = 0; p < pierCount; p++) {
      const px = (p - (pierCount - 1) / 2) * 7.5;
      const pier = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.35, 11.5), woodMat);
      pier.position.set(px, 0.26, bayZ + 1.5);
      pier.castShadow = true;
      group.add(pier);
      for (const pz of [bayZ - 2, bayZ + 2, bayZ + 6]) {
        const bollard = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.55, 10), darkWoodMat);
        bollard.position.set(px - 0.95, 0.55, pz);
        group.add(bollard);
      }
    }

    const boatCount = Math.min(6, Math.max(2, Math.floor(s.forks / 4) + 2));
    for (let i = 0; i < boatCount; i++) {
      const boat = createDetailedGalleon(1.45, baseTheme.accentColor);
      boat.position.set((i - (boatCount - 1) / 2) * 6.8, 0.14, bayZ + 7.5 + (i % 2) * 2.2);
      boat.rotation.y = (i % 2 === 0 ? 1 : -1) * 0.2;
      group.add(boat);
    }
  } else if (layout === 'twin_bastion') {
    for (const px of [-9.5, 9.5]) {
      const p = new THREE.Mesh(new THREE.BoxGeometry(12, 0.22, 12), plazaMat);
      p.position.set(px, 0.11, 0);
      p.receiveShadow = true;
      group.add(p);
    }
    const causeway = new THREE.Mesh(new THREE.BoxGeometry(roadLen, 0.22, 3.6), roadMat);
    causeway.position.set(0, 0.11, 0);
    const crossRoad = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.16, roadLen), roadMat);
    crossRoad.position.set(0, 0.08, 0);
    group.add(causeway, crossRoad);
  } else {
    // Grand Rectangular Central Square + Boulevards
    const plaza = new THREE.Mesh(new THREE.BoxGeometry(14.5, 0.16, 14.5), plazaMat);
    plaza.position.y = 0.08;
    plaza.receiveShadow = true;

    const roadNS = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.12, roadLen), roadMat);
    roadNS.position.y = 0.06;
    const roadEW = new THREE.Mesh(new THREE.BoxGeometry(roadLen, 0.12, 3.2), roadMat);
    roadEW.position.y = 0.06;

    for (const off of [-1.68, 1.68]) {
      const curbNS = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, roadLen), darkStoneMat);
      curbNS.position.set(off, 0.1, 0);
      const curbEW = new THREE.Mesh(new THREE.BoxGeometry(roadLen, 0.2, 0.2), darkStoneMat);
      curbEW.position.set(0, 0.1, off);
      group.add(curbNS, curbEW);
    }
    group.add(plaza, roadNS, roadEW);
  }

  // Secondary ring avenues for large cities (Tier >= 3 or cityExtent >= 34)
  if (cityExtent >= 34) {
    const ringOff = Math.round(wallHalf * 0.52);
    for (const v of [-ringOff, ringOff]) {
      const hRoad = new THREE.Mesh(new THREE.BoxGeometry(wallHalf * 1.9, 0.1, 2.2), roadMat);
      hRoad.position.set(0, 0.05, v);
      const vRoad = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.1, wallHalf * 1.9), roadMat);
      vRoad.position.set(v, 0.05, 0);
      group.add(hRoad, vRoad);
    }
  }

  // 3. Central Landmark(s)
  const landmark = buildCentralLandmark(
    archKey,
    s.tier,
    wallMat,
    roofMat,
    accentMat,
    glowMat,
    woodMat,
    darkStoneMat,
    spinners,
    flags,
    archMats
  );
  if (layout === 'twin_bastion' || layout === 'canal') {
    landmark.position.set(-9.5, layout === 'twin_bastion' ? 0.22 : 0.08, 0);
    const secondary = buildSecondaryLandmark(archKey, wallMat, roofMat, accentMat, glowMat, woodMat, spinners);
    secondary.position.set(9.5, layout === 'twin_bastion' ? 0.22 : 0.08, 0);
    group.add(secondary);
  } else {
    landmark.position.set(0, elevationAt(0, 0), 0);
  }
  landmark.scale.setScalar(landmarkBoost);
  group.add(landmark);

  // 4. Rectangular Crenellated City Walls (Mega-repos >= 52 extent get DOUBLE concentric fortress walls!)
  if (archKey !== 'ruins' && (cityExtent >= 24 || s.kind === 'fortress' || archKey === 'citadel')) {
    buildRectangularWallsAndGates(group, wallHalf, wallMat, darkStoneMat, ironMat, layout === 'harbor_crescent', archMats);
    if (cityExtent >= 52) {
      const innerWallHalf = Math.round(wallHalf * 0.48);
      buildRectangularWallsAndGates(group, innerWallHalf, darkStoneMat, wallMat, ironMat, false, archMats);
    }
  }

  // 5. Sprawling Multi-District Urban Grid (inner fortified city + outer suburbs!)
  const plotCoords: Array<{ x: number; z: number; rot: number; inner: boolean }> = [];
  const step = 3.8;
  for (let x = -cityExtent; x <= cityExtent; x += step) {
    for (let z = -cityExtent; z <= cityExtent; z += step) {
      const absX = Math.abs(x);
      const absZ = Math.abs(z);
      // Organic irregular outer city silhouette (not a circle, not a rigid box!)
      const edgeNoise = Math.sin(x * 0.18 + seed) * 4.5 + Math.cos(z * 0.17 - seed) * 4.5;
      if (absX > cityExtent + edgeNoise || absZ > cityExtent + edgeNoise) continue;

      // Clear central plaza & main avenues
      if (absX < 2.6 || absZ < 2.6) continue;
      if (layout === 'radial' && absX < 8.0 && absZ < 8.0) continue;
      if (layout === 'terraced' && absX < 9.2 && absZ < 9.2) continue;
      if (layout === 'canal' && (absX < 5.6 || (Math.abs(x + 9.5) < 4.5 && absZ < 4.5) || (Math.abs(x - 9.5) < 4.5 && absZ < 4.5))) continue;
      if (layout === 'twin_bastion' && ((Math.abs(x + 9.5) < 6.4 && absZ < 6.4) || (Math.abs(x - 9.5) < 6.4 && absZ < 6.4))) continue;
      if (layout === 'harbor_crescent' && (z > wallHalf - 2.5 || (absX < 7.8 && absZ < 7.8))) continue;

      // Keep clear of the rectangular wall perimeter itself
      const onWallBand =
        (Math.abs(absX - wallHalf) < 2.2 && absZ <= wallHalf + 2.2) ||
        (Math.abs(absZ - wallHalf) < 2.2 && absX <= wallHalf + 2.2);
      if (onWallBand) continue;

      // Keep clear of secondary avenues in large cities
      if (cityExtent >= 34) {
        const ringOff = Math.round(wallHalf * 0.52);
        if (Math.abs(absX - ringOff) < 1.9 || Math.abs(absZ - ringOff) < 1.9) continue;
      }

      const inner = absX < wallHalf && absZ < wallHalf;
      plotCoords.push({ x, z, rot: Math.floor(rand() * 4) * (Math.PI / 2), inner });
    }
  }

  // Sort inner plots first so the fortified core fills richly before spilling into outer suburbs
  plotCoords.sort((a, b) => Number(b.inner) - Number(a.inner));

  const buildingBudget = Math.min(plotCoords.length, Math.min(340, Math.round(14 + Math.pow(logMag + 0.6, 2.35) * 9.5)));
  for (let i = 0; i < plotCoords.length; i++) {
    const p = plotCoords[i];
    const py = elevationAt(p.x, p.z);
    if (i < buildingBudget && (p.inner || rand() < 0.58)) {
      const entry = pickBuilding(rand());
      const k = 0.86 + rand() * 0.24;
      const roofTint = new THREE.Color(k, k * (0.94 + rand() * 0.1), k * (0.9 + rand() * 0.14));
      batch.addTRS(entry.prefab, p.x + (rand() - 0.5) * 0.45, py - 0.12 * entry.scale, p.z + (rand() - 0.5) * 0.45, p.rot, entry.scale, entry.scale, entry.scale, roofTint);
    } else if (rand() < 0.45) {
      addTree(p.x, py, p.z, 0.95 + rand() * 0.5);
    }
  }

  // 6. Wrought-Iron Street Lanterns along the main boulevards
  for (let dist = -wallHalf + 4; dist <= wallHalf - 4; dist += 7) {
    if (Math.abs(dist) < 7) continue;
    const l1 = createStreetLantern(ironMat, glowMat);
    l1.position.set(dist, elevationAt(dist, 2.1), 2.1);
    l1.rotation.y = Math.PI / 2;
    group.add(l1);

    const l2 = createStreetLantern(ironMat, glowMat);
    l2.position.set(-2.1, elevationAt(-2.1, dist), dist);
    group.add(l2);
  }

  // Issue Alert Braziers
  const issueBraziers = Math.min(6, Math.ceil(s.openIssues / 10));
  for (let i = 0; i < issueBraziers; i++) {
    const ang = (i / Math.max(1, issueBraziers)) * Math.PI * 2 + 0.35;
    const br = new THREE.Group();
    const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.22, 0.55, 14), ironMat);
    bowl.position.y = 0.27;
    const fire = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.62, 12), new THREE.MeshBasicMaterial({ color: '#ff5226' }));
    fire.position.y = 0.72;
    br.add(bowl, fire);
    const bx = Math.cos(ang) * 6.5;
    const bz = Math.sin(ang) * 6.5;
    br.position.set(bx, elevationAt(bx, bz), bz);
    br.name = 'issue-brazier';
    group.add(br);
  }

  // 6b. Rural Farmlands, Barns, Spinning Windmills & Sawmills outside the city walls!
  if (archKey !== 'ruins') {
    const isActiveRepo = !s.archived;
    const ruralRing = wallHalf + 6.5;
    const farmCoords: Array<[number, number, number]> = [
      [-ruralRing, -9, 0],
      [-ruralRing, 9, Math.PI / 2],
      [ruralRing, -9, Math.PI],
      [ruralRing, 9, -Math.PI / 2],
      [-9, -ruralRing, 0],
      [9, -ruralRing, 0],
    ];
    if (layout !== 'harbor_crescent') {
      farmCoords.push([-9, ruralRing, Math.PI], [9, ruralRing, Math.PI]);
    }
    farmCoords.forEach(([fx, fz, rot], idx) => {
      const plot = createFarmPlot(6.2, 4.8, isActiveRepo, idx % 2 === 0);
      plot.position.set(fx, 0.06, fz);
      plot.rotation.y = rot;
      group.add(plot);

      if (idx === 0 || idx === 3) {
        const wm = createRuralWindmill(isActiveRepo, 1.35);
        wm.group.position.set(fx + (fx < 0 ? -4.2 : 4.2), 0.06, fz);
        wm.group.rotation.y = fx < 0 ? Math.PI / 2 : -Math.PI / 2;
        if (isActiveRepo) {
          wm.blades.userData.spinAxis = 'z';
          spinners.push(wm.blades);
        }
        group.add(wm.group);
      } else if (idx === 1) {
        const saw = createLumberCamp(1.85);
        saw.position.set(fx - 4.4, 0.06, fz + 2.5);
        group.add(saw);
      }
    });
  }

  // Surrounding countryside forests scattered naturally in the hills around the city
  for (let i = 0; i < 65; i++) {
    const ang = (i / 65) * Math.PI * 2 + rand() * 0.2;
    if (layout === 'harbor_crescent' && Math.sin(ang) > 0.35) continue;
    if (layout === 'canal' && Math.abs(Math.cos(ang)) < 0.16) continue;
    const r = cityExtent + 6 + rand() * 24;
    const tx = Math.cos(ang) * r;
    const tz = Math.sin(ang) * r;
    addTree(tx, 0.1, tz, 1.1 + rand() * 0.8);
  }

  // 7. Articulated Citizens walking the avenues
  const citizenCount = archKey === 'ruins' ? 6 : Math.min(72, 10 + Math.floor(cityExtent * 0.85));
  for (let i = 0; i < citizenCount; i++) {
    const human = createArticulatedCitizen(archKey === 'ruins' ? '#8cd9b2' : baseTheme.accentColor, i);
    const cMesh = human.group;
    const axis: 'x' | 'z' = layout === 'canal' ? 'z' : i % 2 === 0 ? 'x' : 'z';
    const lane = layout === 'canal' ? (i % 2 === 0 ? -4.0 : 4.0) + (rand() - 0.5) * 1.0 : (rand() - 0.5) * 2.1;
    const maxRange = axis === 'z' && layout === 'harbor_crescent' ? wallHalf - 4 : cityExtent - 2;
    const minRange = -(cityExtent - 2);
    const cx = axis === 'x' ? (rand() - 0.5) * (cityExtent * 1.6) : lane;
    const cz = axis === 'z' ? (rand() - 0.5) * (cityExtent * 1.4) : lane;
    const baseY = elevationAt(cx, cz) + 0.02;
    cMesh.position.set(cx, baseY, cz);
    group.add(cMesh);
    citizens.push({
      human,
      mesh: cMesh,
      axis,
      lane,
      min: minRange,
      max: maxRange,
      speed: 1.15 + rand() * 1.15,
      dir: rand() > 0.5 ? 1 : -1,
      phase: rand() * Math.PI * 2,
      baseY,
    });
  }

  // 8. Atmospheric Particles
  const pCount = archKey === 'forge' || archKey === 'academy' || archKey === 'ruins' ? 180 : 90;
  const pos = new Float32Array(pCount * 3);
  for (let i = 0; i < pCount; i++) {
    pos[i * 3] = (rand() - 0.5) * cityExtent * 2.2;
    pos[i * 3 + 1] = 0.5 + rand() * 14;
    pos[i * 3 + 2] = (rand() - 0.5) * cityExtent * 2.2;
  }
  const pGeo = new THREE.BufferGeometry();
  pGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const embers = new THREE.Points(
    pGeo,
    new THREE.PointsMaterial({ color: baseTheme.glowColor, size: 0.2, transparent: true, opacity: 0.72 })
  );
  group.add(embers);

  // Instanced high-poly districts + collapse remaining static scenery into a few draw calls
  batch.build(group);
  mergeStaticMeshes(group, [
    ...spinners,
    ...flags,
    ...citizens.map((c) => c.mesh),
    plazaLight,
    embers,
  ]);

  return {
    group,
    citizens,
    spinners,
    flags,
    embers,
    skyColor: baseTheme.skyColor,
    fogColor: baseTheme.fogColor,
    sunColor: baseTheme.sunColor,
    sunIntensity: baseTheme.sunIntensity,
    layoutName: layout,
    cityExtent,
    archKey,
  };
}

/**
 * Builds rectangular crenellated curtain walls with 4 corner bastions & 4 grand arched gatehouses.
 */
function buildRectangularWallsAndGates(
  group: THREE.Group,
  half: number,
  wallMat: THREE.Material,
  darkStoneMat: THREE.Material,
  ironMat: THREE.Material,
  openFront: boolean,
  am: ArchMaterials
): void {
  // 4 Massive Corner Bastions
  for (const [cx, cz] of [[-half, -half], [half, -half], [-half, half], [half, half]]) {
    if (openFront && cz > 0) continue;
    // High-poly corbelled bastion tower from the architecture kit
    const bastion = buildWatchtower(am, 1.05);
    bastion.scale.setScalar(5.4);
    bastion.position.set(cx, -0.5, cz);
    bastion.rotation.y = Math.atan2(cx, cz);
    group.add(bastion);
  }

  // Helper to build one straight fortified side with a central Arched Gatehouse
  const buildSide = (x: number, z: number, rotY: number) => {
    const sideGroup = new THREE.Group();
    sideGroup.position.set(x, 0, z);
    sideGroup.rotation.y = rotY;

    // Two wall wings flanking the central 4.2-wide gate opening
    const wingLen = Math.max(2, half - 2.3);
    for (const dir of [-1, 1]) {
      const wx = dir * (2.3 + wingLen / 2);
      const wall = new THREE.Mesh(new THREE.BoxGeometry(wingLen, 2.3, 1.05), wallMat);
      wall.position.set(wx, 1.15, 0);
      wall.castShadow = true;
      wall.receiveShadow = true;
      sideGroup.add(wall);

      // Merlons along the wing
      const count = Math.floor(wingLen / 1.1);
      for (let m = 0; m < count; m++) {
        const mx = dir * (2.6 + m * 1.1);
        const merlon = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.45, 0.36), darkStoneMat);
        merlon.position.set(mx, 2.52, 0.34);
        sideGroup.add(merlon);
      }
    }

    // Central Arched Gatehouse with twin flanking towers & iron portcullis
    for (const sx of [-2.1, 2.1]) {
      const gt = buildWatchtower(am, 0.95);
      gt.scale.setScalar(3.3);
      gt.position.set(sx, -0.3, 0);
      gt.rotation.y = Math.PI;
      sideGroup.add(gt);
    }
    const lintel = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.95, 1.3), darkStoneMat);
    lintel.position.set(0, 3.0, 0);
    for (let b = -1.2; b <= 1.2; b += 0.4) {
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 1.1, 6), ironMat);
      bar.position.set(b, 2.15, 0);
      sideGroup.add(bar);
    }
    sideGroup.add(lintel);
    group.add(sideGroup);
  };

  buildSide(0, -half, 0); // North
  if (!openFront) buildSide(0, half, Math.PI); // South
  buildSide(half, 0, -Math.PI / 2); // East
  buildSide(-half, 0, Math.PI / 2); // West
}

function buildSecondaryLandmark(
  arch: string,
  wallMat: THREE.Material,
  roofMat: THREE.Material,
  accentMat: THREE.Material,
  glowMat: THREE.Material,
  woodMat: THREE.Material,
  spinners: THREE.Object3D[]
): THREE.Group {
  const g = new THREE.Group();
  if (arch === 'merchant' || arch === 'grove') {
    const tower = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.48, 4.5, 20), wallMat);
    tower.position.y = 2.25;
    tower.castShadow = true;
    const cap = new THREE.Mesh(new THREE.ConeGeometry(1.18, 1.3, 20), roofMat);
    cap.position.y = 5.15;

    const blades = new THREE.Group();
    blades.position.set(0, 3.85, 1.18);
    for (let i = 0; i < 4; i++) {
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.28, 2.3, 0.08), woodMat);
      arm.rotation.z = (i * Math.PI) / 2;
      arm.position.set(Math.sin((i * Math.PI) / 2) * 1.15, Math.cos((i * Math.PI) / 2) * 1.15, 0);
      blades.add(arm);
    }
    spinners.push(blades);
    g.add(tower, cap, blades);
    return g;
  }

  const basin = new THREE.Mesh(new THREE.CylinderGeometry(2.7, 3.0, 0.7, 28), wallMat);
  basin.position.y = 0.35;
  const water = new THREE.Mesh(
    new THREE.CylinderGeometry(2.25, 2.25, 0.2, 28),
    new THREE.MeshStandardMaterial({ color: '#2b8099', roughness: 0.14, metalness: 0.32 })
  );
  water.position.y = 0.65;
  const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.58, 3.3, 14), accentMat);
  spire.position.y = 2.05;
  const orb = new THREE.Mesh(new THREE.OctahedronGeometry(0.44, 1), glowMat);
  orb.position.y = 4.1;
  spinners.push(orb);
  g.add(basin, water, spire, orb);
  return g;
}

function buildCentralLandmark(
  arch: string,
  tier: number,
  wallMat: THREE.Material,
  roofMat: THREE.Material,
  accentMat: THREE.Material,
  glowMat: THREE.Material,
  woodMat: THREE.Material,
  darkStoneMat: THREE.Material,
  spinners: THREE.Object3D[],
  flags: THREE.Mesh[],
  am: ArchMaterials
): THREE.Group {
  const g = new THREE.Group();
  const s = 0.92 + tier * 0.12;
  const S = 4.6 + tier * 0.25;

  if (arch === 'forge') {
    // Monumental foundry: the high-poly smithy at civic scale, crowned by a turning bronze cog
    const forge = buildForge(am, 1.25);
    forge.scale.setScalar(S);
    g.add(forge);
    const cog = new THREE.Mesh(gearGeometry(1.25, 1.02, 14, 0.32, 0.42), accentMat);
    cog.position.set(-1.1 * (S / 5), (0.22 + 0.5 + 0.28) * S + 1.25, 0);
    cog.userData.spinAxis = 'z';
    cog.castShadow = true;
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.5, 16), darkStoneMat);
    hub.rotation.x = Math.PI / 2;
    cog.add(hub);
    spinners.push(cog);
    g.add(cog);
    return g;
  }

  if (arch === 'academy') {
    const tower = buildAcademyTower(am, 1.35);
    tower.scale.setScalar(S);
    g.add(tower);
    const topY = (0.22 + 1.45 * 1.35 + 0.12 + 0.62) * S;
    const astrolabe = new THREE.Group();
    astrolabe.position.y = topY + 1.9;
    const ring1 = new THREE.Mesh(new THREE.TorusGeometry(1.55, 0.07, 12, 48), accentMat);
    const ring2 = new THREE.Mesh(new THREE.TorusGeometry(1.2, 0.06, 12, 48), accentMat);
    ring2.rotation.x = Math.PI / 2;
    const ring3 = new THREE.Mesh(new THREE.TorusGeometry(0.9, 0.05, 12, 48), accentMat);
    ring3.rotation.y = Math.PI / 2;
    const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.62, 1), makeGlowMaterial('#96dbff', 3.5));
    astrolabe.add(ring1, ring2, ring3, crystal);
    spinners.push(astrolabe);
    g.add(astrolabe);
    return g;
  }

  if (arch === 'harbor') {
    const lh = buildLighthouse(am, 1.35);
    lh.scale.setScalar(S);
    g.add(lh);
    const lanternY = (0.22 + 1.35 * 1.35 + 0.13) * S;
    const beamGroup = new THREE.Group();
    beamGroup.position.y = lanternY;
    const beamMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#ffe599').multiplyScalar(1.6),
      transparent: true,
      opacity: 0.18,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const beam = new THREE.Mesh(new THREE.ConeGeometry(1.85, 14, 24, 1, true), beamMat);
    beam.rotation.z = Math.PI / 2;
    beam.position.x = 7.4;
    beamGroup.add(beam);
    spinners.push(beamGroup);
    g.add(beamGroup);
    return g;
  }

  if (arch === 'merchant') {
    const hall = new THREE.Mesh(new THREE.BoxGeometry(5.8, 2.7 * s, 4.4), wallMat);
    hall.position.y = 1.35 * s;
    hall.castShadow = true;
    const roof = createGabledRoof(5.8, 4.4, 2.0, roofMat, woodMat);
    roof.position.y = 2.7 * s;
    const clockTower = new THREE.Mesh(new THREE.BoxGeometry(1.9, 5.4 * s, 1.9), wallMat);
    clockTower.position.set(0, 2.7 * s, 0);
    clockTower.castShadow = true;
    const clockFace = new THREE.Mesh(new THREE.CylinderGeometry(0.58, 0.58, 1.98, 24), glowMat);
    clockFace.rotation.x = Math.PI / 2;
    clockFace.position.set(0, 4.5 * s, 0);
    const spire = new THREE.Mesh(new THREE.ConeGeometry(1.38, 1.9, 16), accentMat);
    spire.position.set(0, 5.4 * s + 0.95, 0);
    for (const sx of [-2.0, 0, 2.0]) {
      const awning = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.14, 1.25), sx === 0 ? accentMat : roofMat);
      awning.position.set(sx, 1.4, 2.7);
      awning.rotation.x = 0.25;
      g.add(awning);
    }
    g.add(hall, roof, clockTower, clockFace, spire);
    return g;
  }

  if (arch === 'grove') {
    const pool = new THREE.Mesh(
      new THREE.CylinderGeometry(4.9, 4.9, 0.18, 40),
      new THREE.MeshStandardMaterial({ color: '#2b7d7a', roughness: 0.14, metalness: 0.32 })
    );
    pool.position.y = 0.12;
    const deck = new THREE.Mesh(new THREE.CylinderGeometry(3.45, 3.65, 0.52, 24), woodMat);
    deck.position.y = 0.4;
    const tier1 = new THREE.Mesh(new THREE.CylinderGeometry(2.65, 2.85, 1.85, 24), wallMat);
    tier1.position.y = 1.52;
    const roof1 = new THREE.Mesh(new THREE.ConeGeometry(3.9, 1.15, 24), roofMat);
    roof1.position.y = 2.95;
    const tier2 = new THREE.Mesh(new THREE.CylinderGeometry(1.75, 1.95, 1.65 * s, 24), wallMat);
    tier2.position.y = 3.65 + 0.42 * s;
    const roof2 = new THREE.Mesh(new THREE.ConeGeometry(2.85, 1.45, 24), roofMat);
    roof2.position.y = 4.65 + 0.82 * s;
    const lantern = new THREE.Mesh(new THREE.SphereGeometry(0.44, 16, 14), glowMat);
    lantern.position.y = 5.65 + 0.82 * s;
    g.add(pool, deck, tier1, roof1, tier2, roof2, lantern);
    return g;
  }

  if (arch === 'ruins') {
    for (let i = 0; i < 6; i++) {
      const ang = (i / 6) * Math.PI * 2;
      const colH = 1.8 + (i % 3) * 1.1;
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.44, colH, 16), wallMat);
      col.position.set(Math.cos(ang) * 3.0, colH / 2, Math.sin(ang) * 3.0);
      col.rotation.z = (i % 2 === 0 ? 1 : -1) * 0.08;
      col.castShadow = true;
      g.add(col);
    }
    const altar = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.95, 2.3), darkStoneMat);
    altar.position.y = 0.47;
    const wisp = new THREE.Mesh(new THREE.OctahedronGeometry(0.46, 1), glowMat);
    wisp.position.y = 2.25;
    spinners.push(wisp);
    g.add(altar, wisp);
    return g;
  }

  // Grand Citadel: the overworld royal castle at civic scale, with a streaming royal banner
  const castle = buildCastle(am, 1.15, true);
  castle.scale.setScalar(S * 0.95);
  g.add(castle);
  const spireTop = (0.24 + 1.1 * 1.15 + 0.42 * 1.15 + 0.95) * S * 0.95;
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 2.6, 10), accentMat);
  pole.position.y = spireTop + 1.2;
  const flag = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 0.75, 8, 3), accentMat);
  flag.geometry.translate(0.8, 0, 0);
  flag.position.set(0.05, spireTop + 2.05, 0);
  flags.push(flag);
  g.add(pole, flag);
  return g;
}

interface CatalogEntry {
  prefab: Prefab;
  weight: number;
  scale: number;
}

/**
 * Bakes the city's building catalogue from the high-poly architecture kit. Each entry is
 * instanced across the districts, so hundreds of detailed buildings cost a few draw calls.
 */
function buildCityCatalog(archKey: string, m: ArchMaterials): CatalogEntry[] {
  const S = 3.0;
  const out: CatalogEntry[] = [];
  const add = (obj: THREE.Group, weight: number, scale = S) => out.push({ prefab: bakePrefab(obj), weight, scale });
  if (archKey === 'ruins') {
    for (let v = 0; v < 4; v++) add(buildRuin(m, 31 + v * 17), 1, 3.3);
    add(buildMonument(m, 0.8), 0.2);
    return out;
  }
  for (let v = 0; v < 6; v++) add(buildCottage(m, 1.05 + (v % 3) * 0.22, 11 + v * 7), 1.0);
  add(buildTavern(m, 1.0), 0.8);
  add(buildTavern(m, 1.35), 0.5);
  add(buildMarket(m, 5), 0.5);
  add(buildMarket(m, 9), 0.4);
  add(buildTemple(m, 1.15), 0.22);
  add(buildWatchtower(m, archKey === 'citadel' ? 1.45 : 1.1), archKey === 'citadel' ? 0.7 : 0.25);
  add(buildMonument(m, 1.0), 0.1);
  if (archKey === 'forge') {
    add(buildForge(m, 1.1), 1.0);
    add(buildForge(m, 1.45), 0.6);
  } else if (archKey === 'academy') {
    add(buildAcademyTower(m, 1.15), 0.55);
    add(buildAcademyTower(m, 1.5), 0.3);
  } else if (archKey === 'harbor') {
    add(buildLighthouse(m, 1.0), 0.12);
  }
  return out;
}


/** Toothed cog wheel with a bored hub, extruded with a soft bevel. */
function gearGeometry(rOuter: number, rRoot: number, teeth: number, thickness: number, hole: number): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  const step = (Math.PI * 2) / teeth;
  for (let i = 0; i < teeth; i++) {
    const a0 = i * step;
    const pts: Array<[number, number]> = [
      [rRoot, a0],
      [rOuter, a0 + step * 0.18],
      [rOuter, a0 + step * 0.48],
      [rRoot, a0 + step * 0.66],
    ];
    pts.forEach(([r, a], k) => {
      const x = Math.cos(a) * r;
      const y = Math.sin(a) * r;
      if (i === 0 && k === 0) shape.moveTo(x, y);
      else shape.lineTo(x, y);
    });
  }
  shape.closePath();
  const h = new THREE.Path();
  h.absarc(0, 0, hole, 0, Math.PI * 2, true);
  shape.holes.push(h);
  // spokes as additional holes between hub and rim
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * Math.PI * 2;
    const p = new THREE.Path();
    p.absarc(Math.cos(a) * rRoot * 0.62, Math.sin(a) * rRoot * 0.62, rRoot * 0.2, 0, Math.PI * 2, true);
    shape.holes.push(p);
  }
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: true,
    bevelThickness: 0.04,
    bevelSize: 0.03,
    bevelSegments: 2,
    curveSegments: 12,
  });
  g.translate(0, 0, -thickness / 2);
  return g;
}
