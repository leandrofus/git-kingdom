import * as THREE from 'three';
import { getFarmlandTextures, getRoofTextures, getStoneTextures, getWoodTextures } from './ProceduralTextures';
import { mergeStaticMeshes } from './Prefab';

/** Collapses each limb and the torso into single meshes while keeping the joints animatable. */
function compactHuman(h: ArticulatedHuman): ArticulatedHuman {
  const limbs = [h.legL, h.legR, h.armL, h.armR];
  for (const limb of limbs) mergeStaticMeshes(limb);
  mergeStaticMeshes(h.group, limbs);
  return h;
}


export interface ArticulatedHuman {
  group: THREE.Group;
  legL: THREE.Object3D;
  legR: THREE.Object3D;
  armL: THREE.Object3D;
  armR: THREE.Object3D;
}

export interface SiegeCatapultRig {
  group: THREE.Group;
  armPivot: THREE.Object3D;
  fireGlow: THREE.Mesh;
}

/**
 * High-poly articulated medieval knight/soldier with sculpted capsule limbs,
 * curved pauldrons, smooth visor helmet + crest plume, curved heater shield,
 * and gleaming sword/halberd/war standard.
 */
export function createArticulatedSoldier(
  factionHex: string,
  weapon: 'sword' | 'spear' | 'banner' = 'sword'
): ArticulatedHuman {
  const group = new THREE.Group();

  const steelMat = new THREE.MeshStandardMaterial({ color: '#d4dce6', metalness: 0.78, roughness: 0.24 });
  const darkSteelMat = new THREE.MeshStandardMaterial({ color: '#424952', metalness: 0.68, roughness: 0.36 });
  const factionMat = new THREE.MeshStandardMaterial({ color: factionHex, roughness: 0.55 });
  const leatherMat = new THREE.MeshStandardMaterial({ color: '#4c321e', roughness: 0.85 });
  const goldMat = new THREE.MeshStandardMaterial({ color: '#e6be58', metalness: 0.8, roughness: 0.22 });

  const makeLeg = (x: number): THREE.Group => {
    const pivot = new THREE.Group();
    pivot.position.set(x, 0.34, 0);
    const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.06, 0.22, 8, 14), darkSteelMat);
    thigh.position.y = -0.14;
    const knee = new THREE.Mesh(new THREE.SphereGeometry(0.068, 12, 10), steelMat);
    knee.position.set(0, -0.18, 0.02);
    const boot = new THREE.Mesh(new THREE.CapsuleGeometry(0.058, 0.09, 6, 12), leatherMat);
    boot.rotation.x = Math.PI / 2;
    boot.position.set(0, -0.3, 0.03);
    pivot.add(thigh, knee, boot);
    return pivot;
  };
  const legL = makeLeg(-0.088);
  const legR = makeLeg(0.088);

  // Sculpted breastplate + waist + faction tabard
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.125, 0.36, 16), steelMat);
  torso.position.y = 0.52;
  torso.castShadow = true;

  const chestPlate = new THREE.Mesh(new THREE.SphereGeometry(0.165, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.55), steelMat);
  chestPlate.position.y = 0.56;
  chestPlate.scale.set(1.0, 0.75, 0.78);

  const tabard = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 0.32, 16), factionMat);
  tabard.position.y = 0.42;

  const belt = new THREE.Mesh(new THREE.TorusGeometry(0.145, 0.028, 8, 20), leatherMat);
  belt.rotation.x = Math.PI / 2;
  belt.position.y = 0.39;

  const cape = new THREE.Mesh(
    new THREE.CylinderGeometry(0.13, 0.21, 0.44, 12, 1, true, Math.PI * 0.65, Math.PI * 0.7),
    new THREE.MeshStandardMaterial({ color: factionHex, roughness: 0.75, side: THREE.DoubleSide })
  );
  cape.position.set(0, 0.46, -0.02);

  // Smooth knight helmet + curved visor + sculpted crest plume
  const headGroup = new THREE.Group();
  headGroup.position.y = 0.81;
  const helm = new THREE.Mesh(new THREE.SphereGeometry(0.13, 18, 14), steelMat);
  const visor = new THREE.Mesh(new THREE.TorusGeometry(0.105, 0.024, 8, 16, Math.PI * 0.75), darkSteelMat);
  visor.rotation.y = -Math.PI * 0.38;
  visor.position.set(0, -0.01, 0.03);
  const plume = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.032, 8, 16, Math.PI * 0.8), factionMat);
  plume.rotation.y = Math.PI / 2;
  plume.position.set(0, 0.06, -0.02);
  headGroup.add(helm, visor, plume);

  // Left arm + curved heater shield
  const armL = new THREE.Group();
  armL.position.set(-0.2, 0.64, 0);
  const pauldronL = new THREE.Mesh(new THREE.SphereGeometry(0.095, 14, 10), steelMat);
  const sleeveL = new THREE.Mesh(new THREE.CapsuleGeometry(0.048, 0.2, 6, 12), darkSteelMat);
  sleeveL.position.y = -0.14;
  armL.add(pauldronL, sleeveL);

  if (weapon !== 'banner') {
    const shield = new THREE.Group();
    shield.position.set(-0.08, -0.18, 0.11);
    const shieldBody = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.12, 0.34, 14, 1, false, -0.9, 1.8), steelMat);
    shieldBody.rotation.y = -Math.PI / 2;
    const shieldFace = new THREE.Mesh(new THREE.CylinderGeometry(0.166, 0.126, 0.28, 14, 1, false, -0.75, 1.5), factionMat);
    shieldFace.rotation.y = -Math.PI / 2;
    const boss = new THREE.Mesh(new THREE.SphereGeometry(0.045, 10, 8), goldMat);
    boss.position.x = -0.16;
    shield.add(shieldBody, shieldFace, boss);
    armL.add(shield);
  }

  // Right arm + weapon
  const armR = new THREE.Group();
  armR.position.set(0.2, 0.64, 0);
  const pauldronR = new THREE.Mesh(new THREE.SphereGeometry(0.095, 14, 10), steelMat);
  const sleeveR = new THREE.Mesh(new THREE.CapsuleGeometry(0.048, 0.2, 6, 12), darkSteelMat);
  sleeveR.position.y = -0.14;
  armR.add(pauldronR, sleeveR);

  if (weapon === 'sword') {
    const sword = new THREE.Group();
    sword.position.set(0, -0.24, 0.12);
    sword.rotation.x = Math.PI / 3;
    const hilt = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.14, 10), leatherMat);
    const pommel = new THREE.Mesh(new THREE.SphereGeometry(0.032, 10, 8), goldMat);
    pommel.position.y = -0.08;
    const guard = new THREE.Mesh(new THREE.CapsuleGeometry(0.018, 0.12, 6, 10), goldMat);
    guard.rotation.z = Math.PI / 2;
    guard.position.y = 0.07;
    const blade = new THREE.Mesh(new THREE.ConeGeometry(0.038, 0.48, 4), steelMat);
    blade.scale.set(1, 1, 0.35);
    blade.position.y = 0.31;
    sword.add(hilt, pommel, guard, blade);
    armR.add(sword);
  } else if (weapon === 'spear') {
    const spear = new THREE.Group();
    spear.position.set(0.03, -0.1, 0.14);
    spear.rotation.x = 0.25;
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.024, 1.2, 10), leatherMat);
    shaft.position.y = 0.28;
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.24, 8), steelMat);
    tip.position.y = 0.98;
    spear.add(shaft, tip);
    armR.add(spear);
  } else {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.028, 1.85, 12), goldMat);
    pole.position.set(0.04, 0.58, 0.08);
    const finial = new THREE.Mesh(new THREE.SphereGeometry(0.055, 12, 10), goldMat);
    finial.position.set(0.04, 1.52, 0.08);
    const crossbar = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.58, 10), goldMat);
    crossbar.rotation.z = Math.PI / 2;
    crossbar.position.set(0.04, 1.38, 0.08);
    const cloth = new THREE.Mesh(
      new THREE.PlaneGeometry(0.5, 0.76, 4, 6),
      new THREE.MeshStandardMaterial({ color: factionHex, side: THREE.DoubleSide, emissive: factionHex, emissiveIntensity: 0.22 })
    );
    cloth.position.set(0.04, 0.98, 0.08);
    armR.add(pole, finial, crossbar, cloth);
  }

  group.add(legL, legR, torso, chestPlate, tabard, belt, cape, headGroup, armL, armR);
  return compactHuman({ group, legL, legR, armL, armR });
}

/**
 * High-poly articulated townsfolk citizen with capsule limbs, tunic, belt, and smooth headwear.
 */
export function createArticulatedCitizen(cloakHex: string, variant: number): ArticulatedHuman {
  const group = new THREE.Group();
  const tunicMat = new THREE.MeshStandardMaterial({ color: cloakHex, roughness: 0.78 });
  const pantsMat = new THREE.MeshStandardMaterial({ color: '#3b322b', roughness: 0.9 });
  const skinMat = new THREE.MeshStandardMaterial({ color: '#e8c4a0', roughness: 0.72 });
  const hairColors = ['#3b2718', '#6b4728', '#c99e57', '#262426', '#9e5332'];
  const hairMat = new THREE.MeshStandardMaterial({ color: hairColors[variant % hairColors.length], roughness: 0.85 });

  const makeLeg = (x: number) => {
    const p = new THREE.Group();
    p.position.set(x, 0.28, 0);
    const l = new THREE.Mesh(new THREE.CapsuleGeometry(0.048, 0.2, 6, 12), pantsMat);
    l.position.y = -0.14;
    p.add(l);
    return p;
  };
  const legL = makeLeg(-0.065);
  const legR = makeLeg(0.065);

  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.155, 0.35, 16), tunicMat);
  torso.position.y = 0.44;
  torso.castShadow = true;

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.115, 16, 14), skinMat);
  head.position.y = 0.71;

  if (variant % 3 === 0) {
    const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.185, 0.195, 0.03, 18), hairMat);
    brim.position.y = 0.79;
    const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.125, 0.12, 16), hairMat);
    crown.position.y = 0.85;
    group.add(brim, crown);
  } else {
    const hair = new THREE.Mesh(new THREE.SphereGeometry(0.122, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.62), hairMat);
    hair.position.y = 0.73;
    group.add(hair);
  }

  const makeArm = (x: number) => {
    const p = new THREE.Group();
    p.position.set(x, 0.56, 0);
    const a = new THREE.Mesh(new THREE.CapsuleGeometry(0.038, 0.18, 6, 10), tunicMat);
    a.position.y = -0.12;
    p.add(a);
    return p;
  };
  const armL = makeArm(-0.155);
  const armR = makeArm(0.155);

  group.add(legL, legR, torso, head, armL, armR);
  return compactHuman({ group, legL, legR, armL, armR });
}

/**
 * High-poly wooden siege catapult with spoked torus wheels, timber grain texture, and hinged throwing arm.
 */
export function createSiegeCatapult(): SiegeCatapultRig {
  const group = new THREE.Group();
  const woodTex = getWoodTextures(2);
  const woodMat = new THREE.MeshStandardMaterial({
    color: '#8f653f',
    map: woodTex.map,
    bumpMap: woodTex.bumpMap,
    bumpScale: 0.04,
    roughness: 0.88,
  });
  const ironMat = new THREE.MeshStandardMaterial({ color: '#3b4047', metalness: 0.75, roughness: 0.35 });

  const base = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.18, 1.6), woodMat);
  base.position.y = 0.32;
  base.castShadow = true;

  // 4 detailed spoked wooden wheels (torus rim + iron tire + 4 spokes + hub)
  for (const [wx, wz] of [[-0.54, -0.52], [0.54, -0.52], [-0.54, 0.52], [0.54, 0.52]]) {
    const wheel = new THREE.Group();
    wheel.position.set(wx, 0.28, wz);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.25, 0.045, 10, 22), woodMat);
    rim.rotation.y = Math.PI / 2;
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.14, 12), ironMat);
    hub.rotation.z = Math.PI / 2;
    for (let s = 0; s < 4; s++) {
      const spoke = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.48, 6), woodMat);
      spoke.rotation.x = (s * Math.PI) / 4;
      wheel.add(spoke);
    }
    wheel.add(rim, hub);
    group.add(wheel);
  }

  for (const sx of [-0.36, 0.36]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.94, 0.14), woodMat);
    post.position.set(sx, 0.78, 0.2);
    post.castShadow = true;
    group.add(post);
  }
  const topBar = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.065, 0.96, 12), ironMat);
  topBar.rotation.z = Math.PI / 2;
  topBar.position.set(0, 1.18, 0.2);

  const armPivot = new THREE.Group();
  armPivot.position.set(0, 0.48, 0.18);
  const beam = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 1.6), woodMat);
  beam.position.set(0, 0, -0.64);
  const cup = new THREE.Mesh(new THREE.SphereGeometry(0.24, 14, 10, 0, Math.PI * 2, Math.PI * 0.45, Math.PI * 0.55), ironMat);
  cup.position.set(0, 0.12, -1.36);
  const fireGlow = new THREE.Mesh(
    new THREE.SphereGeometry(0.2, 14, 12),
    new THREE.MeshBasicMaterial({ color: '#ff852b' })
  );
  fireGlow.position.set(0, 0.22, -1.36);
  armPivot.add(beam, cup, fireGlow);

  group.add(base, topBar, armPivot);
  return { group, armPivot, fireGlow };
}

/**
 * High-poly covered 4-wheeled merchant wagon with smooth arched canopy and spoked wheels.
 */
export function createTradeCaravan(): THREE.Group {
  const g = new THREE.Group();
  const woodTex = getWoodTextures(1);
  const woodMat = new THREE.MeshStandardMaterial({ color: '#8a603b', map: woodTex.map, roughness: 0.88 });
  const canvasMat = new THREE.MeshStandardMaterial({ color: '#f2e8d2', roughness: 0.85 });

  const bed = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.12, 0.86), woodMat);
  bed.position.y = 0.2;
  bed.castShadow = true;

  const canopy = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 0.8, 16, 1, false, 0, Math.PI), canvasMat);
  canopy.rotation.z = Math.PI / 2;
  canopy.rotation.y = Math.PI / 2;
  canopy.position.y = 0.26;
  canopy.castShadow = true;

  for (const [wx, wz] of [[-0.26, -0.26], [0.26, -0.26], [-0.26, 0.26], [0.26, 0.26]]) {
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.025, 8, 16), woodMat);
    rim.rotation.y = Math.PI / 2;
    rim.position.set(wx, 0.16, wz);
    g.add(rim);
  }

  const lantern = new THREE.Mesh(
    new THREE.SphereGeometry(0.065, 10, 8),
    new THREE.MeshBasicMaterial({ color: '#ffd466' })
  );
  lantern.position.set(0, 0.36, -0.46);

  g.add(bed, canopy, lantern);
  mergeStaticMeshes(g);
  return g;
}

/**
 * High-poly medieval galleon / caravel with curved beveled timber hull, raised stern cabin
 * with glowing windows, bowsprit, twin masts, billowing curved sails, crow's nest, and pennon flag.
 */
export function createDetailedGalleon(scale = 1.0, flagHex = '#c9342b'): THREE.Group {
  const g = new THREE.Group();
  const woodTex = getWoodTextures(2);
  const hullMat = new THREE.MeshStandardMaterial({
    color: '#734b2b',
    map: woodTex.map,
    bumpMap: woodTex.bumpMap,
    bumpScale: 0.05,
    roughness: 0.84,
  });
  const deckMat = new THREE.MeshStandardMaterial({
    color: '#a37b50',
    map: woodTex.map,
    roughness: 0.88,
  });
  const darkWoodMat = new THREE.MeshStandardMaterial({ color: '#452c19', roughness: 0.9 });
  const sailMat = new THREE.MeshStandardMaterial({
    color: '#f5ecd7',
    roughness: 0.72,
    side: THREE.DoubleSide,
  });
  const goldMat = new THREE.MeshStandardMaterial({ color: '#e0b853', metalness: 0.7, roughness: 0.25 });
  const glowMat = new THREE.MeshBasicMaterial({ color: '#ffd97a' });

  // Sculpted curved ship hull (pointed bow, rounded belly, flat transom stern)
  const hullShape = new THREE.Shape();
  hullShape.moveTo(0, 1.35); // pointed bow
  hullShape.quadraticCurveTo(0.58, 0.7, 0.56, -0.35);
  hullShape.quadraticCurveTo(0.52, -0.95, 0.36, -1.15);
  hullShape.lineTo(-0.36, -1.15);
  hullShape.quadraticCurveTo(-0.52, -0.95, -0.56, -0.35);
  hullShape.quadraticCurveTo(-0.58, 0.7, 0, 1.35);

  const hullGeo = new THREE.ExtrudeGeometry(hullShape, {
    depth: 0.42,
    bevelEnabled: true,
    bevelThickness: 0.14,
    bevelSize: 0.08,
    bevelSegments: 4,
  });
  hullGeo.rotateX(Math.PI / 2);
  const hull = new THREE.Mesh(hullGeo, hullMat);
  hull.position.y = 0.42;
  hull.castShadow = true;
  hull.receiveShadow = true;

  // Inner planked deck
  const deck = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.06, 1.85), deckMat);
  deck.position.set(0, 0.54, 0.02);

  // Raised stern quarterdeck cabin + warm glowing stern windows
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.42, 0.68), hullMat);
  cabin.position.set(0, 0.72, -0.78);
  cabin.castShadow = true;
  const cabinRoof = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.06, 0.74), darkWoodMat);
  cabinRoof.position.set(0, 0.95, -0.78);
  for (const wx of [-0.2, 0, 0.2]) {
    const win = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.14, 0.05), glowMat);
    win.position.set(wx, 0.74, -1.13);
    g.add(win);
  }

  // Stern brass lantern
  const lanternPole = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.32, 8), goldMat);
  lanternPole.position.set(0, 1.12, -1.12);
  const lantern = new THREE.Mesh(new THREE.SphereGeometry(0.075, 10, 8), glowMat);
  lantern.position.set(0, 1.28, -1.12);

  // Angled bowsprit at front
  const bowsprit = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.045, 0.95, 10), darkWoodMat);
  bowsprit.rotation.x = Math.PI / 2.6;
  bowsprit.position.set(0, 0.62, 1.52);

  // Helper for a mast + crow's nest + yardarm + curved wind-billowed sail
  const addMast = (zPos: number, height: number, sailW: number, sailH: number, hasFlag: boolean) => {
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.055, height, 12), darkWoodMat);
    mast.position.set(0, 0.52 + height / 2, zPos);
    mast.castShadow = true;
    g.add(mast);

    // Yardarm
    const yard = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, sailW + 0.18, 10), darkWoodMat);
    yard.rotation.z = Math.PI / 2;
    yard.position.set(0, 0.52 + height * 0.72, zPos + 0.04);
    g.add(yard);

    // Curved billowing cloth sail (cylinder arc bulging forward with the wind!)
    const sailGeo = new THREE.CylinderGeometry(
      sailW * 0.85,
      sailW * 0.85,
      sailH,
      16,
      4,
      true,
      -0.58,
      1.16
    );
    const sail = new THREE.Mesh(sailGeo, sailMat);
    sail.position.set(0, 0.52 + height * 0.5, zPos - sailW * 0.62);
    sail.castShadow = true;
    g.add(sail);

    // Crow's nest
    const nest = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.1, 0.12, 12), darkWoodMat);
    nest.position.set(0, 0.52 + height * 0.84, zPos);
    g.add(nest);

    if (hasFlag) {
      const flag = new THREE.Mesh(
        new THREE.PlaneGeometry(0.45, 0.18, 4, 2),
        new THREE.MeshStandardMaterial({ color: flagHex, side: THREE.DoubleSide })
      );
      flag.rotation.y = Math.PI / 2;
      flag.position.set(0, 0.52 + height - 0.05, zPos - 0.22);
      g.add(flag);
    }
  };

  addMast(0.08, 2.05, 1.05, 0.95, true); // Mainmast
  addMast(0.75, 1.45, 0.74, 0.68, false); // Foremast

  // Subtle white water wake behind stern
  const wake = new THREE.Mesh(
    new THREE.ConeGeometry(0.55, 1.6, 12, 1, true),
    new THREE.MeshBasicMaterial({ color: '#e6f4fa', transparent: true, opacity: 0.28, side: THREE.DoubleSide })
  );
  wake.rotation.x = Math.PI / 2;
  wake.scale.set(1, 1, 0.05);
  wake.position.set(0, 0.06, -1.9);

  g.add(hull, deck, cabin, cabinRoof, lanternPole, lantern, bowsprit, wake);
  mergeStaticMeshes(g);
  g.scale.setScalar(scale);
  return g;
}

export interface WindmillRig {
  group: THREE.Group;
  blades: THREE.Group;
  active: boolean;
}

/**
 * High-detail rural Windmill with tapered stone/timber tower, thatched roof, and rotating wooden sails.
 */
export function createRuralWindmill(active: boolean, scale = 1.0): WindmillRig {
  const g = new THREE.Group();
  const stoneTex = getStoneTextures(2);
  const roofTex = getRoofTextures(2);
  const woodTex = getWoodTextures(2);

  const wallMat = new THREE.MeshStandardMaterial({
    color: '#dcd2be',
    map: stoneTex.map,
    bumpMap: stoneTex.bumpMap,
    bumpScale: 0.06,
    roughness: 0.85,
  });
  const roofMat = new THREE.MeshStandardMaterial({
    color: '#9c6838',
    map: roofTex.map,
    bumpMap: roofTex.bumpMap,
    bumpScale: 0.06,
    roughness: 0.78,
  });
  const woodMat = new THREE.MeshStandardMaterial({ color: '#6b4728', map: woodTex.map, roughness: 0.9 });
  const sailClothMat = new THREE.MeshStandardMaterial({ color: '#f2e8d2', side: THREE.DoubleSide, roughness: 0.8 });

  const tower = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.92, 2.7, 18), wallMat);
  tower.position.y = 1.35;
  tower.castShadow = true;
  tower.receiveShadow = true;

  const cap = new THREE.Mesh(new THREE.ConeGeometry(0.74, 0.95, 18), roofMat);
  cap.position.y = 3.15;
  cap.castShadow = true;

  const blades = new THREE.Group();
  blades.position.set(0, 2.45, 0.65);
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.22, 12), woodMat);
  hub.rotation.x = Math.PI / 2;
  blades.add(hub);

  for (let i = 0; i < 4; i++) {
    const ang = (i * Math.PI) / 2;
    const armGroup = new THREE.Group();
    armGroup.rotation.z = ang;
    const spar = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.65, 0.06), woodMat);
    spar.position.y = 0.82;
    const cloth = new THREE.Mesh(new THREE.PlaneGeometry(0.36, 1.25), sailClothMat);
    cloth.position.set(0.2, 0.95, 0.02);
    armGroup.add(spar, cloth);
    blades.add(armGroup);
  }

  g.add(tower, cap, blades);
  g.scale.setScalar(scale);
  return { group: g, blades, active };
}

/**
 * Builds a rural fenced farmland plot with furrowed golden wheat (or dry fallow earth if inactive),
 * wooden post-and-rail fence, haystacks, and an optional timber barn.
 */
export function createFarmPlot(
  width: number,
  depth: number,
  isActive: boolean,
  withBarn: boolean
): THREE.Group {
  const g = new THREE.Group();
  const farmTex = getFarmlandTextures(Math.max(1, Math.round(width / 2)));
  const woodTex = getWoodTextures(1);
  const woodMat = new THREE.MeshStandardMaterial({ color: '#6b4829', map: woodTex.map, roughness: 0.92 });

  const soilMat = new THREE.MeshStandardMaterial({
    color: isActive ? '#e3c368' : '#8a7a5c',
    map: farmTex.map,
    bumpMap: farmTex.bumpMap,
    bumpScale: 0.12,
    roughness: 0.94,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  });

  const field = new THREE.Mesh(new THREE.BoxGeometry(width, 0.08, depth), soilMat);
  field.position.y = 0.04;
  field.receiveShadow = true;
  g.add(field);

  // Wooden post-and-rail fence around 3 sides
  const hw = width / 2;
  const hd = depth / 2;
  const railH = 0.24;
  for (const rz of [-hd, hd]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(width, 0.05, 0.05), woodMat);
    rail.position.set(0, railH, rz);
    g.add(rail);
  }
  const sideRail = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, depth), woodMat);
  sideRail.position.set(-hw, railH, 0);
  g.add(sideRail);

  for (const [px, pz] of [[-hw, -hd], [0, -hd], [hw, -hd], [-hw, hd], [0, hd], [hw, hd], [-hw, 0]]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 0.34, 8), woodMat);
    post.position.set(px, 0.17, pz);
    g.add(post);
  }

  // Golden haystacks on active farms
  if (isActive) {
    const hayMat = new THREE.MeshStandardMaterial({ color: '#deb84e', roughness: 0.95 });
    const h1 = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.28, 0.32, 12), hayMat);
    h1.position.set(hw - 0.55, 0.2, -hd + 0.55);
    const hCap = new THREE.Mesh(new THREE.SphereGeometry(0.2, 10, 8), hayMat);
    hCap.position.set(hw - 0.55, 0.36, -hd + 0.55);
    g.add(h1, hCap);
  }

  if (withBarn) {
    const barnMat = new THREE.MeshStandardMaterial({ color: '#8f3f2b', map: woodTex.map, roughness: 0.88 });
    const barn = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.72, 0.88), barnMat);
    barn.position.set(-hw + 0.8, 0.42, -hd + 0.65);
    barn.castShadow = true;
    const roof = new THREE.Mesh(new THREE.ConeGeometry(0.88, 0.52, 4), woodMat);
    roof.position.set(-hw + 0.8, 1.04, -hd + 0.65);
    roof.rotation.y = Math.PI / 4;
    roof.castShadow = true;
    g.add(barn, roof);
  }

  return g;
}

/**
 * Builds a forest-edge Lumberjack Sawmill with stacked cut timber logs.
 */
export function createLumberCamp(scale = 1.0): THREE.Group {
  const g = new THREE.Group();
  const woodTex = getWoodTextures(1);
  const logMat = new THREE.MeshStandardMaterial({ color: '#7a5230', map: woodTex.map, roughness: 0.92 });
  const roofMat = new THREE.MeshStandardMaterial({ color: '#593d24', roughness: 0.9 });

  // Open timber sawmill shed
  for (const [px, pz] of [[-0.45, -0.35], [0.45, -0.35], [-0.45, 0.35], [0.45, 0.35]]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 0.65, 8), logMat);
    post.position.set(px, 0.32, pz);
    g.add(post);
  }
  const roof = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.08, 0.95), roofMat);
  roof.position.y = 0.68;
  roof.rotation.z = 0.14;
  roof.castShadow = true;

  // Stacked cut logs beside the shed
  const logGeo = new THREE.CylinderGeometry(0.08, 0.08, 0.75, 10);
  logGeo.rotateX(Math.PI / 2);
  for (const [lx, ly] of [[0.72, 0.08], [0.9, 0.08], [0.81, 0.22]]) {
    const log = new THREE.Mesh(logGeo, logMat);
    log.position.set(lx, ly, 0);
    g.add(log);
  }

  g.add(roof);
  g.scale.setScalar(scale);
  return g;
}

let cachedFireTex: THREE.CanvasTexture | null = null;
let cachedSmokeTex: THREE.CanvasTexture | null = null;

function getSoftFireTexture(): THREE.CanvasTexture {
  if (!cachedFireTex) {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const ctx = c.getContext('2d')!;
    const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 60);
    g.addColorStop(0.0, 'rgba(255, 255, 230, 1.0)');
    g.addColorStop(0.25, 'rgba(255, 200, 70, 0.92)');
    g.addColorStop(0.55, 'rgba(255, 95, 20, 0.55)');
    g.addColorStop(1.0, 'rgba(180, 30, 0, 0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
    cachedFireTex = new THREE.CanvasTexture(c);
  }
  return cachedFireTex;
}

function getSoftSmokeTexture(): THREE.CanvasTexture {
  if (!cachedSmokeTex) {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const ctx = c.getContext('2d')!;
    // Multi-lobe soft billowy cloud alpha
    const puffs = [
      [64, 64, 48],
      [48, 56, 34],
      [80, 58, 32],
      [62, 46, 30],
      [54, 76, 30],
    ];
    for (const [x, y, r] of puffs) {
      const g = ctx.createRadialGradient(x, y, 2, x, y, r);
      g.addColorStop(0.0, 'rgba(72, 66, 64, 0.55)');
      g.addColorStop(0.5, 'rgba(54, 50, 48, 0.3)');
      g.addColorStop(1.0, 'rgba(38, 35, 34, 0.0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
    cachedSmokeTex = new THREE.CanvasTexture(c);
  }
  return cachedSmokeTex;
}

/**
 * Craggy burning stone boulder wrapped in soft additive flame sprites.
 */
export function createBurningBoulder(scale = 1.0): THREE.Group {
  const g = new THREE.Group();
  const rock = new THREE.Mesh(
    new THREE.DodecahedronGeometry(0.22 * scale, 1),
    new THREE.MeshStandardMaterial({ color: '#38302e', emissive: '#a82c08', emissiveIntensity: 0.7, roughness: 0.9 })
  );
  const fireSprite = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: getSoftFireTexture(),
      blending: THREE.AdditiveBlending,
      transparent: true,
      depthWrite: false,
    })
  );
  fireSprite.scale.setScalar(1.25 * scale);
  g.add(rock, fireSprite);
  return g;
}

/**
 * Detailed flaming ballista bolt / heavy siege arrow with steel tip, timber shaft & fletching.
 */
export function createBallistaBolt(scale = 1.0): THREE.Group {
  const g = new THREE.Group();
  const shaft = new THREE.Mesh(
    new THREE.CylinderGeometry(0.025 * scale, 0.028 * scale, 0.95 * scale, 8),
    new THREE.MeshStandardMaterial({ color: '#6b472a', roughness: 0.9 })
  );
  shaft.rotation.x = Math.PI / 2;

  const tip = new THREE.Mesh(
    new THREE.ConeGeometry(0.065 * scale, 0.24 * scale, 6),
    new THREE.MeshStandardMaterial({ color: '#d6e2f0', metalness: 0.8, roughness: 0.2 })
  );
  tip.rotation.x = Math.PI / 2;
  tip.position.z = 0.56 * scale;

  const fletchMat = new THREE.MeshStandardMaterial({ color: '#e6edf5', side: THREE.DoubleSide });
  for (let i = 0; i < 2; i++) {
    const fin = new THREE.Mesh(new THREE.PlaneGeometry(0.16 * scale, 0.26 * scale), fletchMat);
    fin.position.z = -0.36 * scale;
    fin.rotation.x = Math.PI / 2;
    fin.rotation.z = (i * Math.PI) / 2;
    g.add(fin);
  }

  const glow = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: getSoftFireTexture(),
      color: '#7cd0ff',
      blending: THREE.AdditiveBlending,
      transparent: true,
      depthWrite: false,
    })
  );
  glow.scale.setScalar(0.65 * scale);
  glow.position.z = 0.45 * scale;

  g.add(shaft, tip, glow);
  return g;
}

interface ExplosionInstance {
  group: THREE.Group;
  light: THREE.PointLight;
  flames: Array<{ sprite: THREE.Sprite; vel: THREE.Vector3; baseScale: number }>;
  sparks: Array<{ sprite: THREE.Sprite; vel: THREE.Vector3 }>;
  smokes: Array<{ sprite: THREE.Sprite; vel: THREE.Vector3; rotSpeed: number }>;
  age: number;
  maxAge: number;
}

/**
 * Cinematic volumetric fire & smoke explosion manager (NO flat ground rings, NO solid gray balls!).
 */
export class ExplosionManager {
  private active: ExplosionInstance[] = [];

  constructor(private parent: THREE.Group) {}

  public spawn(pos: THREE.Vector3, scale = 1.0, colorHex = '#ff7024'): void {
    const g = new THREE.Group();
    g.position.copy(pos);

    const fireTex = getSoftFireTexture();
    const smokeTex = getSoftSmokeTexture();

    const light = new THREE.PointLight(colorHex, 6.0 * scale, 16 * scale);
    light.position.y = 0.9;
    g.add(light);

    // 10 layered additive volumetric fire clouds
    const flames: Array<{ sprite: THREE.Sprite; vel: THREE.Vector3; baseScale: number }> = [];
    for (let i = 0; i < 10; i++) {
      const mat = new THREE.SpriteMaterial({
        map: fireTex,
        color: colorHex,
        blending: THREE.AdditiveBlending,
        transparent: true,
        depthWrite: false,
        opacity: 0.95,
      });
      const sp = new THREE.Sprite(mat);
      const baseScale = (1.1 + Math.random() * 1.1) * scale;
      sp.scale.setScalar(baseScale * 0.4);
      const ang = Math.random() * Math.PI * 2;
      const spd = (0.35 + Math.random() * 1.1) * scale;
      const vel = new THREE.Vector3(Math.cos(ang) * spd, (0.9 + Math.random() * 1.6) * scale, Math.sin(ang) * spd);
      g.add(sp);
      flames.push({ sprite: sp, vel, baseScale });
    }

    // 18 glowing ember sparks arcing with gravity
    const sparks: Array<{ sprite: THREE.Sprite; vel: THREE.Vector3 }> = [];
    for (let i = 0; i < 18; i++) {
      const mat = new THREE.SpriteMaterial({
        map: fireTex,
        color: '#ffd266',
        blending: THREE.AdditiveBlending,
        transparent: true,
        depthWrite: false,
      });
      const sp = new THREE.Sprite(mat);
      sp.scale.setScalar((0.22 + Math.random() * 0.22) * scale);
      const ang = Math.random() * Math.PI * 2;
      const spd = (1.6 + Math.random() * 3.4) * scale;
      const vel = new THREE.Vector3(Math.cos(ang) * spd, (2.6 + Math.random() * 3.8) * scale, Math.sin(ang) * spd);
      g.add(sp);
      sparks.push({ sprite: sp, vel });
    }

    // 12 soft billowy rising smoke plumes
    const smokes: Array<{ sprite: THREE.Sprite; vel: THREE.Vector3; rotSpeed: number }> = [];
    for (let i = 0; i < 12; i++) {
      const mat = new THREE.SpriteMaterial({
        map: smokeTex,
        transparent: true,
        depthWrite: false,
        opacity: 0.72,
        rotation: Math.random() * Math.PI * 2,
      });
      const sp = new THREE.Sprite(mat);
      sp.scale.setScalar((0.9 + Math.random() * 0.9) * scale);
      const ang = (i / 12) * Math.PI * 2 + Math.random() * 0.4;
      const vel = new THREE.Vector3(
        Math.cos(ang) * (0.35 + Math.random() * 0.55) * scale,
        (0.9 + Math.random() * 1.1) * scale,
        Math.sin(ang) * (0.35 + Math.random() * 0.55) * scale
      );
      g.add(sp);
      smokes.push({ sprite: sp, vel, rotSpeed: (Math.random() - 0.5) * 0.7 });
    }

    this.parent.add(g);
    this.active.push({ group: g, light, flames, sparks, smokes, age: 0, maxAge: 3.4 });
  }

  public spawnTrailPuff(pos: THREE.Vector3, scale = 0.7): void {
    const g = new THREE.Group();
    g.position.copy(pos);
    const mat = new THREE.SpriteMaterial({
      map: getSoftSmokeTexture(),
      transparent: true,
      depthWrite: false,
      opacity: 0.48,
      rotation: Math.random() * Math.PI * 2,
    });
    const sp = new THREE.Sprite(mat);
    sp.scale.setScalar(scale);
    g.add(sp);
    this.parent.add(g);
    const light = new THREE.PointLight('#000000', 0, 1);
    this.active.push({
      group: g,
      light,
      flames: [],
      sparks: [],
      smokes: [{ sprite: sp, vel: new THREE.Vector3(0, 0.45, 0), rotSpeed: 0.35 }],
      age: 0,
      maxAge: 1.4,
    });
  }

  public update(dt: number): void {
    for (let i = this.active.length - 1; i >= 0; i--) {
      const ex = this.active[i];
      ex.age += dt;
      const p = ex.age / ex.maxAge;

      if (p >= 1) {
        this.parent.remove(ex.group);
        this.active.splice(i, 1);
        continue;
      }

      ex.light.intensity = Math.max(0, (1 - p * 2.8) * 6.0);

      for (const fl of ex.flames) {
        fl.sprite.position.addScaledVector(fl.vel, dt);
        fl.vel.multiplyScalar(0.96);
        const fp = Math.min(1, p * 2.2);
        fl.sprite.scale.setScalar(fl.baseScale * (0.5 + fp * 1.4));
        (fl.sprite.material as THREE.SpriteMaterial).opacity = Math.max(0, (1 - fp) * 0.92);
      }

      for (const s of ex.sparks) {
        s.vel.y -= 7.2 * dt;
        s.sprite.position.addScaledVector(s.vel, dt);
        if (s.sprite.position.y < 0.05) {
          s.sprite.position.y = 0.05;
          s.vel.multiplyScalar(0.25);
        }
        (s.sprite.material as THREE.SpriteMaterial).opacity = Math.max(0, 1 - p * 1.6);
      }

      for (const sm of ex.smokes) {
        sm.sprite.position.addScaledVector(sm.vel, dt);
        sm.vel.x *= 0.98;
        sm.vel.z *= 0.98;
        sm.sprite.scale.addScalar(dt * 1.05);
        const mat = sm.sprite.material as THREE.SpriteMaterial;
        mat.rotation += sm.rotSpeed * dt;
        mat.opacity = Math.max(0, (1 - p) * 0.62);
      }
    }
  }

  public clear(): void {
    for (const ex of this.active) {
      this.parent.remove(ex.group);
    }
    this.active = [];
  }
}

export function animateHumanWalk(h: ArticulatedHuman, t: number, phase: number, speed = 6.0): void {
  const swing = Math.sin(t * speed + phase);
  h.legL.rotation.x = swing * 0.5;
  h.legR.rotation.x = -swing * 0.5;
  h.armL.rotation.x = -swing * 0.3;
  h.armR.rotation.x = swing * 0.3;
}

export function animateSoldierCombat(h: ArticulatedHuman, t: number, phase: number): void {
  const thrust = Math.sin(t * 2.4 + phase);
  h.legL.rotation.x = 0.18;
  h.legR.rotation.x = -0.18;
  h.armL.rotation.x = -0.52;
  h.armR.rotation.x = -0.6 + thrust * 0.42;
}
