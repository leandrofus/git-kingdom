import * as THREE from 'three';
import { SelectionMarker } from './SelectionMarker';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { KingdomResponse, Settlement, WarCampaign } from '../api/client';
import { buildCityDiorama, type CityDynamicRefs } from './CityBuilder';
import {
  animateHumanWalk,
  animateSoldierCombat,
  createArticulatedSoldier,
  createBallistaBolt,
  createBurningBoulder,
  createDetailedGalleon,
  createFarmPlot,
  createLumberCamp,
  createRuralWindmill,
  createSiegeCatapult,
  createTradeCaravan,
  ExplosionManager,
  type ArticulatedHuman,
  type SiegeCatapultRig,
  type WindmillRig,
} from './EntityModels';
import { getStoneTextures, getTerrainDetailTextures } from './ProceduralTextures';
import { buildHeightDataTexture, createOceanMaterial } from './WaterShader';
import { SKY_PRESETS, SkySystem, type SkyPreset } from './Sky';
import { PostFX } from './PostFX';
import { makeGlowMaterial, mergeStaticMeshes, PrefabBatcher, windUniforms } from './Prefab';
import { SimplexNoise, smoothstep } from './Noise';
import {
  buildCloud,
  getBushPrefabs,
  getGrassPrefabs,
  getRockPrefabs,
  getTreePrefabs,
  type TreeKind,
} from './Nature';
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
  buildWallSegment,
  buildWatchtower,
  createArchMaterials,
} from './Architecture';

const TILE_DEEP_WATER = 0;
const TILE_WATER = 1;
const TILE_SAND = 2;
const TILE_PLAINS = 3;
const TILE_FOREST = 4;
const TILE_HILLS = 5;
const TILE_MOUNTAIN = 6;
const TILE_VOLCANIC = 7;
const _tmpCol = new THREE.Color();

interface AnimatedShip {
  mesh: THREE.Group;
  angle: number;
  radius: number;
  speed: number;
}

interface AnimatedCloud {
  mesh: THREE.Group;
  speed: number;
  baseY: number;
  phase: number;
}

interface AnimatedCaravan {
  mesh: THREE.Group;
  points: THREE.Vector3[];
  progress: number;
  speed: number;
  dir: number;
}

interface ActiveWarVisual {
  campaign: WarCampaign;
  legion: THREE.Group;
  soldiers: ArticulatedHuman[];
  defendersGroup: THREE.Group;
  defenders: ArticulatedHuman[];
  siegeCamp: THREE.Group;
  catapult: SiegeCatapultRig;
  projectile: THREE.Group;
  defenderBolt: THREE.Group;
  path: THREE.Vector3[];
  cycle: number;
  cycleSpeed: number;
  volleyPhase: number;
  prevVolleyPhase: number;
  prevDefPhase: number;
  trailTimer: number;
  currentTarget: THREE.Vector3;
  currentDefTarget: THREE.Vector3;
}

export class KingdomScene {
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private worldGroup = new THREE.Group();
  private weatherGroup = new THREE.Group();
  private cityGroup = new THREE.Group();
  private cityRefs: CityDynamicRefs | null = null;
  private inCityMode = false;
  private savedCameraPos = new THREE.Vector3(44, 38, 44);
  private savedControlsTarget = new THREE.Vector3(0, 1.2, 0);
  private lastClickTime = 0;
  private lastClickedSettlementId: string | null = null;

  private waterMesh: THREE.Mesh;
  private waterMaterial: THREE.ShaderMaterial;
  private sunLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;
  private rimLight: THREE.DirectionalLight;
  private selection = new SelectionMarker();
  private sky: SkySystem;
  private postfx: PostFX;
  private terrainNoise = new SimplexNoise(7);
  /** Fine (upsampled + sculpted) terrain height field that every prop is placed on. */
  private fineHeights: Float32Array = new Float32Array(0);
  private fineW = 0;
  private fineH = 0;
  private fineStep = 1;
  private flatMask: Float32Array = new Float32Array(0);
  private adaptiveTimer = 0;
  private adaptiveFrames = 0;
  private pixelRatio = Math.min(window.devicePixelRatio, 2);

  private ships: AnimatedShip[] = [];
  private clouds: AnimatedCloud[] = [];
  private flags: THREE.Mesh[] = [];
  private beacons: THREE.Mesh[] = [];
  private windmills: WindmillRig[] = [];
  private growingGroups: Array<{ group: THREE.Group; progress: number }> = [];
  private caravans: AnimatedCaravan[] = [];
  private warsGroup = new THREE.Group();
  private activeWars: ActiveWarVisual[] = [];
  private explosions: ExplosionManager;
  private cityExplosions: ExplosionManager;
  private citySiegeSoldiers: ArticulatedHuman[] = [];
  private citySiegeCatapults: SiegeCatapultRig[] = [];
  private citySiegeProjectiles: Array<{
    mesh: THREE.Group;
    start: THREE.Vector3;
    baseEnd: THREE.Vector3;
    end: THREE.Vector3;
    phase: number;
    prevPhase: number;
    catapultIdx: number;
  }> = [];
  private weatherParticles: THREE.Points | null = null;
  private weatherKind: string = 'clear';

  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2();
  private pointerDownPos = { x: 0, y: 0 };
  private settlementHitboxes: THREE.Mesh[] = [];
  private settlementMap = new Map<string, Settlement>();

  private gridWidth = 128;
  private gridHeight = 128;
  private worldScale = 0.65; // 128 * 0.65 ≈ 83 world units wide — crisp, dense miniature scale
  private heightGrid: Float32Array = new Float32Array(0);

  private flyTarget: THREE.Vector3 | null = null;
  private clock = new THREE.Clock();
  private rafId = 0;

  public onSelectSettlement?: (settlement: Settlement | null) => void;
  public onEnterSettlement?: (settlement: Settlement) => void;

  constructor(private canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2('#cfe3f2', 0.0046);

    this.camera = new THREE.PerspectiveCamera(38, window.innerWidth / window.innerHeight, 0.5, 600);
    this.camera.position.set(44, 38, 44);

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.06;
    this.controls.maxPolarAngle = Math.PI / 2.22;
    this.controls.minPolarAngle = 0.25;
    this.controls.minDistance = 10;
    this.controls.maxDistance = 115;
    this.controls.target.set(0, 1.2, 0);

    // Rich atmospheric lighting
    this.hemiLight = new THREE.HemisphereLight('#dce9f7', '#263325', 0.9);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight('#fff1d4', 1.9);
    this.sunLight.position.set(38, 56, 30);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(4096, 4096);
    this.sunLight.shadow.camera.near = 5;
    this.sunLight.shadow.camera.far = 220;
    this.setShadowExtent(50);
    this.sunLight.shadow.bias = -0.00025;
    this.sunLight.shadow.normalBias = 0.025;
    this.sunLight.shadow.radius = 3;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    this.rimLight = new THREE.DirectionalLight('#8fb7da', 0.35);
    this.rimLight.position.set(-36, 22, -32);
    this.scene.add(this.rimLight);

    this.sky = new SkySystem(this.renderer);
    this.scene.add(this.sky.dome);
    this.postfx = new PostFX(this.renderer, this.scene, this.camera);

    // Custom GLSL Ocean Water Shader (Fresnel reflections, sun glitter, depth caustics & shore foam!)
    const waterGeo = new THREE.PlaneGeometry(360, 360, 96, 96);
    waterGeo.rotateX(-Math.PI / 2);
    this.waterMaterial = createOceanMaterial();
    this.waterMesh = new THREE.Mesh(waterGeo, this.waterMaterial);
    this.waterMesh.position.y = 0.16;
    this.scene.add(this.waterMesh);

    this.scene.add(this.selection.group);

    this.scene.add(this.worldGroup);
    this.scene.add(this.weatherGroup);
    this.scene.add(this.warsGroup);
    this.cityGroup.visible = false;
    this.scene.add(this.cityGroup);

    this.explosions = new ExplosionManager(this.warsGroup);
    this.cityExplosions = new ExplosionManager(this.cityGroup);

    this.createClouds();
    this.applySkyPreset(SKY_PRESETS.clear);
    this.bindEvents();
    this.animate();
  }

  private setShadowExtent(d: number): void {
    const cam = this.sunLight.shadow.camera;
    cam.left = -d;
    cam.right = d;
    cam.top = d;
    cam.bottom = -d;
    cam.updateProjectionMatrix();
  }

  /** Applies a sky mood: dome, image-based lighting, sun, hemisphere, fog, exposure and water tint. */
  private applySkyPreset(preset: SkyPreset): void {
    this.sky.apply(preset);
    this.scene.environment = this.sky.bakeEnvironment();
    this.scene.environmentIntensity = preset.envIntensity;
    this.scene.background = null;
    this.sunLight.position.copy(this.sky.sunDir).multiplyScalar(90);
    this.sunLight.color.set(preset.sunColor);
    this.sunLight.intensity = preset.sunIntensity;
    this.hemiLight.color.set(preset.hemiSky);
    this.hemiLight.groundColor.set(preset.hemiGround);
    this.hemiLight.intensity = preset.hemiIntensity;
    this.rimLight.color.set(preset.zenith).lerp(new THREE.Color('#ffffff'), 0.4);
    this.scene.fog = new THREE.FogExp2(preset.horizon, preset.fogDensity);
    this.renderer.toneMappingExposure = preset.exposure;

    const u = this.waterMaterial.uniforms;
    (u.uSunDir.value as THREE.Vector3).copy(this.sky.sunDir);
    (u.uSunColor.value as THREE.Color).set(preset.sunColor).multiplyScalar(Math.min(1.4, preset.sunIntensity / 2.2));
    (u.uFogColor.value as THREE.Color).set(preset.horizon);
    u.uFogDensity.value = preset.fogDensity;
    (u.uSkyColor.value as THREE.Color).set(preset.zenith).lerp(new THREE.Color(preset.horizon), 0.55);
  }

  public loadKingdom(kingdom: KingdomResponse, preserveCamera = false): void {
    if (this.inCityMode) {
      this.exitCity();
    }
    this.clearWorld();
    this.gridWidth = kingdom.island.width;
    this.gridHeight = kingdom.island.height;
    this.worldScale = this.gridWidth > 64 ? 0.64 : 1.0;
    this.settlementMap.clear();
    this.settlementHitboxes = [];
    this.flags = [];
    this.beacons = [];
    this.windmills = [];
    this.growingGroups = [];
    this.ships = [];
    this.caravans = [];
    this.selection.hide();

    const occupied = new Set<string>();
    for (const s of kingdom.settlements) {
      for (let dy = -3; dy <= 3; dy++) {
        for (let dx = -3; dx <= 3; dx++) {
          occupied.add(`${s.x + dx},${s.y + dy}`);
        }
      }
      for (const b of s.buildings) {
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            occupied.add(`${b.x + dx},${b.y + dy}`);
          }
        }
      }
    }
    for (const road of kingdom.roads) {
      for (const p of road.points) {
        occupied.add(`${p.x},${p.y}`);
      }
    }

    this.computeSmoothHeightGrid(kingdom.island.tiles, this.gridWidth, this.gridHeight, kingdom.seed, kingdom.settlements);
    // Upload island heightmap to GPU water shader for exact seabed depth, caustics & shoreline foam!
    const oldTex = this.waterMaterial.uniforms.uHeightMap.value as THREE.DataTexture | undefined;
    if (oldTex) oldTex.dispose();
    this.waterMaterial.uniforms.uHeightMap.value = buildHeightDataTexture(this.heightGrid, this.gridWidth, this.gridHeight);
    this.waterMaterial.uniforms.uIslandSize.value = (this.gridWidth - 1) * this.worldScale;
    this.buildSmoothTerrain(kingdom.island.tiles, this.gridWidth, this.gridHeight);
    this.buildForestsAndDetails(
      kingdom.island.tiles,
      this.gridWidth,
      this.gridHeight,
      occupied,
      kingdom.seed,
      kingdom.settlements,
      kingdom.viewingYear,
      kingdom.foundedYear,
      kingdom.currentYear
    );
    this.buildRoadsAndCaravans(kingdom);
    this.buildSettlements(kingdom.settlements, preserveCamera);
    this.buildRuralZones(kingdom);
    this.buildWars(kingdom.wars || []);
    this.buildShips(Math.min(8, Math.max(3, Math.floor(kingdom.stats.totalForks / 4) + 3)));
    this.applyWeather(kingdom.weather.condition);

    if (!preserveCamera) {
      this.flyTarget = new THREE.Vector3(0, 1.4, 0);
    }
  }

  public focusSettlement(settlement: Settlement): void {
    const pos = this.gridToWorld(settlement.x, settlement.y);
    const h = this.sampleHeight(settlement.x, settlement.y);
    this.flyTarget = new THREE.Vector3(pos.x, h + 1.2, pos.z);
    // Measure the settlement's built height so the gem floats just above its tallest spire
    let top = h + 2.5;
    const hit = this.settlementHitboxes.find((hb) => hb.userData.settlementId === settlement.id);
    const box = new THREE.Box3();
    hit?.parent?.updateMatrixWorld(true);
    hit?.parent?.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || o === hit || !m.geometry) return;
      if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
      box.copy(m.geometry.boundingBox!).applyMatrix4(m.matrixWorld);
      top = Math.max(top, box.max.y);
    });
    const radius = Math.max(2.2, settlement.radius * 0.6);
    this.selection.show(pos.x, h, pos.z, radius, Number.isFinite(top) ? Math.min(top - h, 11) : 4, (wx, wz) => this.sampleHeightWorld(wx, wz));
  }

  public clearSelection(): void {
    this.selection.hide();
  }

  public enterCity(settlement: Settlement): string {
    if (!this.inCityMode) {
      this.savedCameraPos.copy(this.camera.position);
      this.savedControlsTarget.copy(this.controls.target);
    }

    // Clear previous city diorama
    while (this.cityGroup.children.length > 0) {
      this.cityGroup.remove(this.cityGroup.children.pop()!);
    }

    const built = buildCityDiorama(settlement);
    this.cityRefs = built;
    this.cityGroup.add(built.group);
    this.cityGroup.visible = true;

    // Hide overworld & clouds so the city diorama is crisp and focused
    this.worldGroup.visible = false;
    this.weatherGroup.visible = false;
    this.warsGroup.visible = false;
    this.waterMesh.visible = false;
    this.selection.hide();
    for (const c of this.clouds) c.mesh.visible = false;

    // If this city is currently under siege, spawn the FULL ENEMY SIEGE ARMY & DEFENDING GARRISON!
    this.citySiegeProjectiles = [];
    this.citySiegeSoldiers = [];
    this.citySiegeCatapults = [];
    this.cityExplosions.clear();
    const underSiege = this.activeWars.some((w) => w.campaign.defenderId === settlement.id);
    if (underSiege) {
      const wallHalf = Math.round(built.cityExtent * 0.72);
      const campZ = -(wallHalf + 11);

      // Enemy War Tents & Campfires outside the North Wall
      const tentMat = new THREE.MeshStandardMaterial({ color: '#a82922', roughness: 0.85 });
      for (const tx of [-9.5, -5.5, 5.5, 9.5]) {
        const tent = new THREE.Mesh(new THREE.ConeGeometry(1.4, 2.1, 4), tentMat);
        tent.position.set(tx, 1.05, campZ - 3.5);
        tent.rotation.y = Math.PI / 4;
        tent.castShadow = true;
        this.cityGroup.add(tent);
      }

      // 8 Articulated Crimson Enemy Knights & Standard Bearers advancing on the North Gate
      const enemyForm: Array<{ x: number; z: number; w: 'sword' | 'spear' | 'banner' }> = [
        { x: 0, z: campZ + 2.2, w: 'banner' },
        { x: -2.4, z: campZ + 2.6, w: 'sword' },
        { x: 2.4, z: campZ + 2.6, w: 'sword' },
        { x: -4.8, z: campZ + 2.0, w: 'spear' },
        { x: 4.8, z: campZ + 2.0, w: 'spear' },
        { x: -1.6, z: campZ + 0.5, w: 'spear' },
        { x: 1.6, z: campZ + 0.5, w: 'spear' },
        { x: 0, z: campZ - 0.8, w: 'sword' },
      ];
      for (const ef of enemyForm) {
        const s = createArticulatedSoldier('#cc3129', ef.w);
        s.group.position.set(ef.x, 0.08, ef.z);
        s.group.scale.setScalar(1.35);
        this.cityGroup.add(s.group);
        this.citySiegeSoldiers.push(s);
      }

      // 2 Articulated Siege Catapults launching flaming boulders over the North Wall!
      const catXs = [-5.2, 5.2];
      catXs.forEach((cx, idx) => {
        const cat = createSiegeCatapult();
        cat.group.position.set(cx, 0.08, campZ - 1.2);
        cat.group.scale.setScalar(1.55);
        this.cityGroup.add(cat.group);
        this.citySiegeCatapults.push(cat);

        const fb = createBurningBoulder(1.25);
        this.cityGroup.add(fb);
        const start = new THREE.Vector3(cx, 1.8, campZ - 1.2);
        const baseEnd = new THREE.Vector3(cx * 0.65, 0.8, -(wallHalf - 5.5));
        this.citySiegeProjectiles.push({
          mesh: fb,
          start,
          baseEnd,
          end: baseEnd.clone(),
          phase: idx * 0.5,
          prevPhase: idx * 0.5,
          catapultIdx: idx,
        });
      });

      // 6 Articulated Blue/Gold Defending City Guards holding the North Gate!
      for (let i = 0; i < 6; i++) {
        const dx = (i - 2.5) * 1.4;
        const guard = createArticulatedSoldier('#2c6bb8', i % 2 === 0 ? 'spear' : 'sword');
        guard.group.position.set(dx, 0.08, -(wallHalf - 1.8));
        guard.group.rotation.y = Math.PI; // Facing North toward the enemy army!
        guard.group.scale.setScalar(1.3);
        this.cityGroup.add(guard.group);
        this.citySiegeSoldiers.push(guard);
      }
    }

    // Apply city atmosphere & camera scaled to the repo's immensity (cityExtent: 20..54)
    const ext = built.cityExtent;
    const cityMood: Record<string, string> = {
      forge: 'forge_dusk',
      academy: 'twilight',
      ruins: 'mist_ruins',
      merchant: 'golden',
      monolith: 'golden',
    };
    const mood = SKY_PRESETS[cityMood[built.archKey] ?? 'clear'];
    this.applySkyPreset({ ...mood, fogDensity: Math.max(0.0022, mood.fogDensity * (1.0 - ext * 0.009)) });
    this.setShadowExtent(Math.min(95, ext * 1.25));

    this.controls.minDistance = 6;
    this.controls.maxDistance = ext * 2.5;
    this.camera.position.set(ext * 0.95, ext * 0.72, ext * 0.95);
    this.controls.target.set(0, 1.5, 0);
    this.flyTarget = null;
    this.inCityMode = true;
    return built.layoutName;
  }

  public exitCity(): void {
    if (!this.inCityMode) return;
    this.inCityMode = false;
    this.cityRefs = null;
    while (this.cityGroup.children.length > 0) {
      this.cityGroup.remove(this.cityGroup.children.pop()!);
    }
    this.cityGroup.visible = false;

    this.worldGroup.visible = true;
    this.weatherGroup.visible = true;
    this.warsGroup.visible = true;
    this.waterMesh.visible = true;
    for (const c of this.clouds) c.mesh.visible = true;

    this.applyWeather(this.weatherKind);
    this.controls.minDistance = 10;
    this.controls.maxDistance = 115;
    this.camera.position.copy(this.savedCameraPos);
    this.controls.target.copy(this.savedControlsTarget);
    this.flyTarget = null;
  }

  public isInCityMode(): boolean {
    return this.inCityMode;
  }

  public declareWar(attacker: Settlement, defender: Settlement): WarCampaign {
    const steps = 28;
    const pts: Array<{ x: number; y: number }> = [];
    for (let i = 0; i <= steps; i++) {
      const f = i / steps;
      pts.push({
        x: Math.round(attacker.x + (defender.x - attacker.x) * f),
        y: Math.round(attacker.y + (defender.y - attacker.y) * f),
      });
    }
    const campaign: WarCampaign = {
      id: `war-live-${Date.now()}`,
      name: `Asedio de ${defender.displayName}`,
      cause: 'ambition',
      phase: 'marching',
      attackerId: attacker.id,
      defenderId: defender.id,
      attackerName: attacker.displayName,
      defenderName: defender.displayName,
      attackerStrength: attacker.population + attacker.stars * 2,
      defenderStrength: defender.population + defender.stars * 2,
      durationDays: 1,
      path: pts,
    };
    this.spawnWarVisual(campaign, 0);
    return campaign;
  }

  public callTruce(): void {
    this.activeWars = [];
    while (this.warsGroup.children.length > 0) {
      this.warsGroup.remove(this.warsGroup.children.pop()!);
    }
    this.citySiegeProjectiles = [];
    // Brief warm golden lighting for peace treaty
    this.sunLight.color.set('#ffe7a8');
    this.sunLight.intensity = 2.1;
  }

  public focusWar(war: WarCampaign): void {
    const def = this.settlementMap.get(war.defenderId);
    if (def) {
      this.focusSettlement(def);
    }
  }

  private buildWars(wars: WarCampaign[]): void {
    this.activeWars = [];
    while (this.warsGroup.children.length > 0) {
      this.warsGroup.remove(this.warsGroup.children.pop()!);
    }
    wars.forEach((w) => {
      // Encamp all active wars directly in prolonged Siege outside the defender city (no endless patrols!)
      this.spawnWarVisual(w, 0.5);
    });
  }

  private spawnWarVisual(campaign: WarCampaign, initialCycle: number): void {
    const worldPts: THREE.Vector3[] = [];
    for (const pt of campaign.path) {
      const pos = this.gridToWorld(pt.x, pt.y);
      const elev = Math.max(0.4, this.sampleHeight(pt.x, pt.y));
      worldPts.push(new THREE.Vector3(pos.x, elev + 0.05, pos.z));
    }
    if (worldPts.length < 2) return;

    // Articulated Medieval Legion (1 Standard Bearer + 4 Knights with swords/spears/shields)
    const legion = new THREE.Group();
    const soldiers: ArticulatedHuman[] = [];
    const formation: Array<{ x: number; z: number; weapon: 'sword' | 'spear' | 'banner' }> = [
      { x: 0, z: 0.35, weapon: 'banner' },
      { x: -0.52, z: -0.2, weapon: 'sword' },
      { x: 0.52, z: -0.2, weapon: 'sword' },
      { x: -0.55, z: -0.78, weapon: 'spear' },
      { x: 0.55, z: -0.78, weapon: 'spear' },
    ];
    for (const f of formation) {
      const s = createArticulatedSoldier('#c9342b', f.weapon);
      s.group.position.set(f.x, 0, f.z);
      s.group.scale.setScalar(1.25);
      legion.add(s.group);
      soldiers.push(s);
    }

    // Siege Camp (tents + glowing brazier + articulated wooden Siege Catapult!)
    const siegeCamp = new THREE.Group();
    const tentMat = new THREE.MeshStandardMaterial({ color: '#a82c24', roughness: 0.85 });
    for (const [tx, tz] of [[-1.35, -0.8], [1.35, -0.8]]) {
      const tent = new THREE.Mesh(new THREE.ConeGeometry(0.55, 0.82, 4), tentMat);
      tent.position.set(tx, 0.41, tz);
      tent.rotation.y = Math.PI / 4;
      tent.castShadow = true;
      siegeCamp.add(tent);
    }
    const catapult = createSiegeCatapult();
    catapult.group.position.set(0, 0, -1.25);
    catapult.group.scale.setScalar(1.1);
    siegeCamp.add(catapult.group);
    siegeCamp.visible = false;

    const projectile = createBurningBoulder(1.1);
    projectile.visible = false;

    const defenderBolt = createBallistaBolt(1.1);
    defenderBolt.visible = false;

    // Defending Blue/Gold City Garrison standing guard in front of the besieged city
    const defendersGroup = new THREE.Group();
    const defenders: ArticulatedHuman[] = [];
    for (const [dx, dz] of [[0, 0], [-0.55, 0.25], [0.55, 0.25]]) {
      const g = createArticulatedSoldier('#2c6bb8', dx === 0 ? 'banner' : 'spear');
      g.group.position.set(dx, 0, dz);
      g.group.scale.setScalar(1.2);
      defendersGroup.add(g.group);
      defenders.push(g);
    }
    const defIdx = Math.max(0, worldPts.length - 2);
    defendersGroup.position.copy(worldPts[defIdx]);
    defendersGroup.lookAt(worldPts[Math.max(0, worldPts.length - 6)]);

    this.warsGroup.add(legion, defendersGroup, siegeCamp, projectile, defenderBolt);
    this.activeWars.push({
      campaign,
      legion,
      soldiers,
      defendersGroup,
      defenders,
      siegeCamp,
      catapult,
      projectile,
      defenderBolt,
      path: worldPts,
      cycle: initialCycle,
      cycleSpeed: 1 / 48,
      volleyPhase: 0.2,
      prevVolleyPhase: 0.2,
      prevDefPhase: 0.7,
      trailTimer: 0,
      currentTarget: worldPts[worldPts.length - 1].clone(),
      currentDefTarget: worldPts[Math.max(0, worldPts.length - 6)].clone(),
    });
  }

  private gridToWorld(gx: number, gy: number): { x: number; z: number } {
    return {
      x: (gx - (this.gridWidth - 1) / 2) * this.worldScale,
      z: (gy - (this.gridHeight - 1) / 2) * this.worldScale,
    };
  }

  private rawTileHeight(tile: number): number {
    switch (tile) {
      case TILE_DEEP_WATER:
        return -1.4;
      case TILE_WATER:
        return -0.25;
      case TILE_SAND:
        return 0.42;
      case TILE_PLAINS:
        return 0.92;
      case TILE_FOREST:
        return 1.15;
      case TILE_HILLS:
        return 2.35;
      case TILE_MOUNTAIN:
        return 4.55;
      case TILE_VOLCANIC:
        return 5.8;
      default:
        return -1.2;
    }
  }

  private computeSmoothHeightGrid(
    tiles: number[],
    w: number,
    h: number,
    seed: number,
    settlements: Settlement[]
  ): void {
    const raw = new Float32Array(w * h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const t = tiles[y * w + x];
        const micro = Math.sin(x * 0.45 + seed * 0.01) * Math.cos(y * 0.42 - seed * 0.01) * 0.14;
        raw[y * w + x] = this.rawTileHeight(t) + (t >= TILE_SAND ? micro : 0);
      }
    }

    const pass1 = new Float32Array(w * h);
    const pass2 = new Float32Array(w * h);

    const blur = (src: Float32Array, dst: Float32Array) => {
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          let sum = 0;
          let weight = 0;
          for (let dy = -1; dy <= 1; dy++) {
            const ny = Math.min(h - 1, Math.max(0, y + dy));
            for (let dx = -1; dx <= 1; dx++) {
              const nx = Math.min(w - 1, Math.max(0, x + dx));
              const wt = dx === 0 && dy === 0 ? 4 : dx === 0 || dy === 0 ? 2 : 1;
              sum += src[ny * w + nx] * wt;
              weight += wt;
            }
          }
          dst[y * w + x] = sum / weight;
        }
      }
    };

    blur(raw, pass1);
    blur(pass1, pass2);

    // Gently flatten a plateau around each settlement proportional to its radius
    const flat = new Float32Array(w * h);
    for (const s of settlements) {
      const cx = Math.min(w - 1, Math.max(0, s.x));
      const cy = Math.min(h - 1, Math.max(0, s.y));
      const platR = Math.min(8, Math.max(3, s.radius));
      const targetElev = Math.max(0.75, Math.min(1.65, pass2[cy * w + cx]));
      for (let dy = -platR; dy <= platR; dy++) {
        for (let dx = -platR; dx <= platR; dx++) {
          const nx = cx + dx;
          const ny = cy + dy;
          if (nx < 1 || ny < 1 || nx >= w - 1 || ny >= h - 1) continue;
          const dist = Math.hypot(dx, dy);
          if (dist > platR + 0.2) continue;
          const blend = Math.max(0, 1 - dist / (platR + 0.2));
          const idx = ny * w + nx;
          flat[idx] = Math.max(flat[idx], Math.min(1, blend * 1.8));
          if (tiles[idx] >= TILE_SAND && tiles[idx] <= TILE_HILLS) {
            pass2[idx] = pass2[idx] * (1 - blend) + targetElev * blend;
          }
        }
      }
    }

    this.heightGrid = pass2;
    this.flatMask = flat;
    this.terrainNoise = new SimplexNoise(seed || 7);
    this.buildFineHeights(w, h);
  }

  /** Catmull-Rom bicubic sample of a coarse grid at fractional grid coords. */
  private bicubic(grid: Float32Array, w: number, h: number, gx: number, gy: number): number {
    const x1 = Math.floor(gx);
    const y1 = Math.floor(gy);
    const tx = gx - x1;
    const ty = gy - y1;
    const cr = (p0: number, p1: number, p2: number, p3: number, t: number) =>
      p1 + 0.5 * t * (p2 - p0 + t * (2 * p0 - 5 * p1 + 4 * p2 - p3 + t * (3 * (p1 - p2) + p3 - p0)));
    const row = (yy: number) => {
      const y = Math.min(h - 1, Math.max(0, yy)) * w;
      const g = (xx: number) => grid[y + Math.min(w - 1, Math.max(0, xx))];
      return cr(g(x1 - 1), g(x1), g(x1 + 1), g(x1 + 2), tx);
    };
    return cr(row(y1 - 1), row(y1), row(y1 + 1), row(y1 + 2), ty);
  }

  /**
   * Upsamples the tile heights 3x and sculpts them: ridged multifractal crags on mountains,
   * rolling fBm on hills, subtle undulation on plains; settlement plateaus stay flat.
   */
  private buildFineHeights(w: number, h: number): void {
    const R = 3;
    const fw = (w - 1) * R + 1;
    const fh = (h - 1) * R + 1;
    this.fineW = fw;
    this.fineH = fh;
    this.fineStep = this.worldScale / R;
    const out = new Float32Array(fw * fh);
    const n = this.terrainNoise;
    for (let j = 0; j < fh; j++) {
      for (let i = 0; i < fw; i++) {
        const gx = i / R;
        const gy = j / R;
        const base = this.bicubic(this.heightGrid, w, h, gx, gy);
        const flat = Math.min(1, this.bicubic(this.flatMask, w, h, gx, gy));
        const wx = (gx - (w - 1) / 2) * this.worldScale;
        const wz = (gy - (h - 1) / 2) * this.worldScale;
        const mount = smoothstep(1.9, 4.4, base);
        const hill = smoothstep(0.95, 2.3, base) * (1 - mount);
        const land = smoothstep(0.32, 0.75, base);
        const roll = n.fbm2(wx * 0.085, wz * 0.085, 5);
        let detail = roll * (0.07 * land + 0.45 * hill);
        if (mount > 0) {
          // Ridged crests + domain-warped gullies give alpine relief instead of a plateau
          const warpX = n.fbm2(wx * 0.04 + 5, wz * 0.04, 3) * 6;
          const warpZ = n.fbm2(wx * 0.04, wz * 0.04 - 9, 3) * 6;
          const ridge = n.ridged2((wx + warpX) * 0.05 + 13.1, (wz + warpZ) * 0.05 - 7.7, 5, 2.0, 0.45);
          const peaks = Math.pow(ridge, 1.6);
          detail += mount * (peaks * 5.2 - 1.9) * (0.5 + 0.5 * mount);
        }
        if (base < 0.16) detail += n.fbm2(wx * 0.12, wz * 0.12, 3) * 0.18;
        out[j * fw + i] = base + detail * (1 - flat * 0.92);
      }
    }
    this.fineHeights = out;
  }

  private sampleHeight(gx: number, gy: number): number {
    const p = this.gridToWorld(gx, gy);
    return this.sampleHeightWorld(p.x, p.z);
  }

  private sampleHeightWorld(wx: number, wz: number): number {
    if (this.fineHeights.length === 0) return 0.5;
    const halfW = ((this.fineW - 1) * this.fineStep) / 2;
    const halfH = ((this.fineH - 1) * this.fineStep) / 2;
    const fx = Math.min(this.fineW - 1.001, Math.max(0, (wx + halfW) / this.fineStep));
    const fy = Math.min(this.fineH - 1.001, Math.max(0, (wz + halfH) / this.fineStep));
    const x0 = Math.floor(fx);
    const y0 = Math.floor(fy);
    const tx = fx - x0;
    const ty = fy - y0;
    const W = this.fineW;
    const h00 = this.fineHeights[y0 * W + x0];
    const h10 = this.fineHeights[y0 * W + x0 + 1];
    const h01 = this.fineHeights[(y0 + 1) * W + x0];
    const h11 = this.fineHeights[(y0 + 1) * W + x0 + 1];
    // Match the triangle split used by PlaneGeometry so props sit exactly on the surface
    if (tx + ty <= 1) {
      return h00 + (h10 - h00) * tx + (h01 - h00) * ty;
    }
    return h11 + (h01 - h11) * (1 - tx) + (h10 - h11) * (1 - ty);
  }

  private terrainPalette = {
    deep: new THREE.Color('#1b3f52'),
    seabed: new THREE.Color('#4c8f8c'),
    wetSand: new THREE.Color('#b59f76'),
    sand: new THREE.Color('#e8d8aa'),
    grassA: new THREE.Color('#4f8a34'),
    grassB: new THREE.Color('#8bb84a'),
    dry: new THREE.Color('#a7a456'),
    forest: new THREE.Color('#2f5a26'),
    heather: new THREE.Color('#7a7f4b'),
    rock: new THREE.Color('#8a857c'),
    rockDark: new THREE.Color('#4f4b47'),
    basalt: new THREE.Color('#3b3736'),
    snow: new THREE.Color('#f3f6fa'),
  };

  private terrainColor(tile: number, h: number, slope: number, wx: number, wz: number, out: THREE.Color): void {
    const P = this.terrainPalette;
    const n = this.terrainNoise;
    const patch = n.fbm2(wx * 0.05 + 40, wz * 0.05 - 12, 3) * 0.5 + 0.5;
    const fine = n.noise2(wx * 0.6, wz * 0.6) * 0.5 + 0.5;

    if (h < 0.1) {
      out.copy(P.deep).lerp(P.seabed, smoothstep(-1.4, 0.1, h));
      return;
    }
    if (h < 0.5) {
      out.copy(P.wetSand).lerp(P.sand, smoothstep(0.18, 0.34, h));
      out.lerp(P.grassB, smoothstep(0.42, 0.5, h) * 0.5);
      out.multiplyScalar(0.94 + fine * 0.1);
      return;
    }
    // Vegetated base: two grass tones blended by large patches, dry meadows, darker forest floor
    out.copy(P.grassA).lerp(P.grassB, patch);
    out.lerp(P.dry, smoothstep(0.62, 0.9, patch) * 0.55);
    if (tile === TILE_FOREST) out.lerp(P.forest, 0.65);
    out.lerp(P.heather, smoothstep(1.7, 2.6, h) * 0.75);
    // Rock on steep slopes and high ground
    const rockAmt = Math.max(smoothstep(0.38, 0.66, slope), smoothstep(2.5, 3.3, h) * 0.92);
    if (rockAmt > 0) {
      _tmpCol.copy(tile === TILE_VOLCANIC ? P.basalt : P.rockDark).lerp(P.rock, fine * 0.7 + patch * 0.3);
      out.lerp(_tmpCol, rockAmt);
    }
    // Snow caps only on the summits, settling on gentle ledges with a noisy snow line
    const snowLine = 5.4 + (patch - 0.5) * 1.1;
    const snow = smoothstep(snowLine, snowLine + 0.6, h) * (1 - smoothstep(0.45, 0.8, slope));
    if (snow > 0) out.lerp(P.snow, snow);
    out.multiplyScalar(0.93 + fine * 0.12);
  }

  private buildSmoothTerrain(tiles: number[], w: number, h: number): void {
    const fw = this.fineW;
    const fh = this.fineH;
    const planeW = (fw - 1) * this.fineStep;
    const planeH = (fh - 1) * this.fineStep;
    const geo = new THREE.PlaneGeometry(planeW, planeH, fw - 1, fh - 1);
    geo.rotateX(-Math.PI / 2);

    const posAttr = geo.attributes.position as THREE.BufferAttribute;
    const colors = new Float32Array(posAttr.count * 3);
    const H = this.fineHeights;
    const step = this.fineStep;
    const c = new THREE.Color();
    const R = (fw - 1) / (w - 1);

    for (let j = 0; j < fh; j++) {
      for (let i = 0; i < fw; i++) {
        const idx = j * fw + i;
        const elev = H[idx];
        posAttr.setY(idx, elev);
        const hl = H[j * fw + Math.max(0, i - 1)];
        const hr = H[j * fw + Math.min(fw - 1, i + 1)];
        const hu = H[Math.max(0, j - 1) * fw + i];
        const hd = H[Math.min(fh - 1, j + 1) * fw + i];
        const gxN = (hr - hl) / (2 * step);
        const gzN = (hd - hu) / (2 * step);
        const slope = 1 - 1 / Math.sqrt(1 + gxN * gxN + gzN * gzN);
        const tile = tiles[Math.min(h - 1, Math.round(j / R)) * w + Math.min(w - 1, Math.round(i / R))];
        this.terrainColor(tile, elev, slope * 1.6, posAttr.getX(idx), posAttr.getZ(idx), c);
        colors[idx * 3] = c.r;
        colors[idx * 3 + 1] = c.g;
        colors[idx * 3 + 2] = c.b;
      }
    }

    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();

    const terrainTex = getTerrainDetailTextures();
    const mat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      map: terrainTex.map,
      normalMap: terrainTex.normalMap,
      normalScale: new THREE.Vector2(0.7, 0.7),
      roughness: 0.93,
      metalness: 0.0,
    });

    const terrainMesh = new THREE.Mesh(geo, mat);
    terrainMesh.receiveShadow = true;
    terrainMesh.castShadow = true;
    this.worldGroup.add(terrainMesh);

    // Skirt: a sculpted seabed apron beyond the island so the coastline never ends in a hard edge
    const skirt = new THREE.Mesh(
      new THREE.RingGeometry(planeW * 0.45, 300, 64, 1),
      new THREE.MeshStandardMaterial({ color: '#173b4d', roughness: 1 })
    );
    skirt.rotation.x = -Math.PI / 2;
    skirt.position.y = -1.5;
    this.worldGroup.add(skirt);
  }

  private buildForestsAndDetails(
    tiles: number[],
    w: number,
    h: number,
    occupied: Set<string>,
    seed: number,
    settlements: Settlement[],
    viewingYear: number,
    foundedYear: number,
    currentYear: number
  ): void {
    const trees: Array<{ x: number; y: number; z: number; scale: number; rot: number; tint: number }> = [];
    const rocks: Array<{ x: number; y: number; z: number; scale: number; rot: number }> = [];

    // Era progression 0.0 (primeval untouched island) -> 1.0 (present day)
    const span = Math.max(1, currentYear - foundedYear);
    const eraFrac = Math.min(1, Math.max(0, (viewingYear - foundedYear) / span));

    for (let gy = 2; gy < h - 2; gy++) {
      for (let gx = 2; gx < w - 2; gx++) {
        if (occupied.has(`${gx},${gy}`)) continue;
        const t = tiles[gy * w + gx];
        const elev = this.heightGrid[gy * w + gx];
        if (elev < 0.65) continue;

        // Dynamic forest clearing around growing active cities; regrowth around ruins!
        let clearedByCity = false;
        let reclaimedByRuins = false;
        for (const s of settlements) {
          const d = Math.hypot(gx - s.x, gy - s.y);
          if (s.kind === 'ruins') {
            if (d < 6.5) reclaimedByRuins = true;
          } else {
            const clearRadius = s.radius + 1.5 + Math.min(4.5, s.buildings.length * 0.18);
            if (d < clearRadius) {
              clearedByCity = true;
              break;
            }
          }
        }
        if (clearedByCity) continue;

        const hash = Math.abs(Math.sin(gx * 12.9898 + gy * 78.233 + seed * 0.01) * 43758.5453) % 1;
        // Early eras have thicker primeval wilderness; as civilization grows, outer forests thin & shift organically
        const timeWave = Math.sin(gx * 0.09 + viewingYear * 0.65) * Math.cos(gy * 0.09 - viewingYear * 0.5) * 0.14;
        const forestDensity = (0.72 - eraFrac * 0.18 + timeWave) + (reclaimedByRuins ? 0.28 : 0);
        const plainsDensity = (0.18 - eraFrac * 0.12 + Math.max(0, timeWave)) + (reclaimedByRuins ? 0.25 : 0);

        if ((t === TILE_FOREST && hash < forestDensity) || (t === TILE_PLAINS && hash < plainsDensity)) {
          const pos = this.gridToWorld(gx, gy);
          const jx = (hash - 0.35) * 0.45;
          const jz = (((hash * 13) % 1) - 0.5) * 0.45;
          // Trees grow slightly taller over the eras
          const maturity = 0.72 + eraFrac * 0.35;
          trees.push({
            x: pos.x + jx,
            y: elev - 0.04,
            z: pos.z + jz,
            scale: (0.55 + hash * 0.55) * maturity,
            rot: hash * Math.PI * 2,
            tint: (hash - 0.5) * 0.08 + (reclaimedByRuins ? -0.04 : 0),
          });
          // Dense old-growth: a second, younger tree fills the cell in forests
          const h2 = (hash * 7.77) % 1;
          if (t === TILE_FOREST && h2 < forestDensity * 0.85) {
            trees.push({
              x: pos.x - jx * 0.8 + (h2 - 0.5) * 0.3,
              y: elev - 0.04,
              z: pos.z - jz * 0.8 + 0.18,
              scale: (0.45 + h2 * 0.5) * maturity,
              rot: h2 * Math.PI * 2,
              tint: (h2 - 0.5) * 0.08,
            });
          }
        } else if (t === TILE_HILLS && elev < 2.2 && hash < 0.1) {
          const pos = this.gridToWorld(gx, gy);
          rocks.push({
            x: pos.x,
            y: elev - 0.02,
            z: pos.z,
            scale: 0.24 + hash * 1.1,
            rot: hash * Math.PI * 2,
          });
        }
      }
    }

    // Sculpted high-poly vegetation, instanced: broadleaf oaks, conifers on high ground,
    // autumn groves reclaiming ruins, bushes, mossy boulders and wildflower grass tufts.
    const batch = new PrefabBatcher();
    const oaks = getTreePrefabs('oak');
    const pines = getTreePrefabs('pine');
    const autumn = getTreePrefabs('autumn');
    const tint = new THREE.Color();
    trees.forEach((tr, i) => {
      const hsh = Math.abs(Math.sin(i * 12.9898 + tr.x * 3.1) * 43758.5453) % 1;
      const elev = this.sampleHeightWorld(tr.x, tr.z);
      let kind: TreeKind = 'oak';
      if (elev > 1.75 || (elev > 1.25 && hsh < 0.55) || hsh < 0.22) kind = 'pine';
      if (tr.tint < -0.035 && hsh > 0.72) kind = 'autumn';
      const set = kind === 'pine' ? pines : kind === 'autumn' ? autumn : oaks;
      const prefab = set[Math.floor(hsh * 997) % set.length];
      const sc = tr.scale * (kind === 'pine' ? 0.56 : 0.5);
      tint.setRGB(1 + tr.tint * 2.2, 1 + tr.tint * 1.4, 1 - tr.tint);
      batch.addTRS(prefab, tr.x, elev - 0.03, tr.z, tr.rot, sc, sc * (0.92 + hsh * 0.18), sc, tint.clone());
    });

    // Boulders on hills, scree on mountain flanks
    const rockSet = getRockPrefabs();
    rocks.forEach((rk, i) => {
      const elev = this.sampleHeightWorld(rk.x, rk.z);
      const g = 0.85 + ((i * 0.37) % 0.3);
      batch.addTRS(rockSet[i % rockSet.length], rk.x, elev - 0.04, rk.z, rk.rot, rk.scale * 0.9, rk.scale * 0.8, rk.scale * 0.9, new THREE.Color(g, g, g * 0.97));
    });

    // Fine scatter pass: bushes, grass + flowers, mountain scree (dense on the fine grid)
    const bushes = getBushPrefabs();
    const grass = getGrassPrefabs();
    const n = this.terrainNoise;
    const stepF = this.worldScale * 0.5;
    const half = ((w - 1) * this.worldScale) / 2;
    let k = 0;
    for (let wz = -half + 1; wz < half - 1; wz += stepF) {
      for (let wx = -half + 1; wx < half - 1; wx += stepF) {
        k++;
        const hsh = Math.abs(Math.sin(k * 78.233 + seed * 0.13) * 43758.5453) % 1;
        const jx = wx + (hsh - 0.5) * stepF * 0.9;
        const jz = wz + ((hsh * 7.31) % 1 - 0.5) * stepF * 0.9;
        const elev = this.sampleHeightWorld(jx, jz);
        if (elev < 0.55) continue;
        const gx = Math.round(jx / this.worldScale + (w - 1) / 2);
        const gy = Math.round(jz / this.worldScale + (h - 1) / 2);
        if (occupied.has(`${gx},${gy}`)) continue;
        const t = tiles[gy * w + gx];
        const meadow = n.fbm2(jx * 0.11 + 3, jz * 0.11, 3);
        if ((t === TILE_PLAINS || t === TILE_FOREST) && elev < 2.0) {
          if (meadow > -0.05 && hsh < 0.42) {
            const g = grass[Math.floor(hsh * 1000) % grass.length];
            const sc = 0.3 + ((hsh * 13.7) % 1) * 0.22;
            tint.setRGB(0.92 + meadow * 0.15, 1, 0.85 - meadow * 0.1);
            batch.addTRS(g, jx, elev - 0.02, jz, hsh * 6.28, sc, sc, sc, tint.clone());
          } else if (hsh > 0.965) {
            const sc = 0.32 + ((hsh * 31.1) % 1) * 0.25;
            batch.addTRS(bushes[k % bushes.length], jx, elev - 0.04, jz, hsh * 6.28, sc, sc, sc, new THREE.Color(1, 1, 1));
          }
        } else if (elev > 1.9 && elev < 4.2 && hsh > 0.93) {
          const sc = 0.12 + ((hsh * 17.3) % 1) * 0.35;
          batch.addTRS(rockSet[k % rockSet.length], jx, elev - 0.03, jz, hsh * 6.28, sc, sc * 0.7, sc, new THREE.Color(0.95, 0.94, 0.92));
        }
      }
    }
    batch.build(this.worldGroup);
  }

  private buildRoadsAndCaravans(kingdom: KingdomResponse): void {
    const roadTex = getStoneTextures(1);
    const roadMat = new THREE.MeshStandardMaterial({
      color: '#b8a88c',
      map: roadTex.map,
      bumpMap: roadTex.bumpMap,
      bumpScale: 0.04,
      roughness: 0.92,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    });

    for (const road of kingdom.roads) {
      const worldPts: THREE.Vector3[] = [];
      for (const pt of road.points) {
        const elev = this.sampleHeight(pt.x, pt.y);
        if (elev >= 0.32) {
          const pos = this.gridToWorld(pt.x, pt.y);
          worldPts.push(new THREE.Vector3(pos.x, elev + 0.08, pos.z));
        }
      }
      if (worldPts.length < 2) continue;

      // Build a continuous smooth terrain-hugging ribbon mesh (zero stepping-stone gaps!)
      const sampled: THREE.Vector3[] = [];
      const stride = Math.max(1, Math.floor(worldPts.length / 26));
      for (let i = 0; i < worldPts.length; i += stride) {
        sampled.push(worldPts[i]);
      }
      if (sampled[sampled.length - 1] !== worldPts[worldPts.length - 1]) {
        sampled.push(worldPts[worldPts.length - 1]);
      }

      if (sampled.length >= 2) {
        const curve = new THREE.CatmullRomCurve3(sampled);
        const segs = Math.min(200, Math.max(24, worldPts.length * 3));
        const curvePts = curve.getPoints(segs);
        const halfWidth = 0.25;

        const positions: number[] = [];
        const uvs: number[] = [];
        const indices: number[] = [];

        for (let i = 0; i < curvePts.length; i++) {
          const cur = curvePts[i];
          const prev = curvePts[Math.max(0, i - 1)];
          const next = curvePts[Math.min(curvePts.length - 1, i + 1)];
          const tx = next.x - prev.x;
          const tz = next.z - prev.z;
          const len = Math.hypot(tx, tz) || 1;
          const nx = -tz / len;
          const nz = tx / len;

          const lx = cur.x + nx * halfWidth;
          const lz = cur.z + nz * halfWidth;
          const rx = cur.x - nx * halfWidth;
          const rz = cur.z - nz * halfWidth;

          // Sample center + both edges and take the highest + clearance so the road NEVER clips into slopes!
          const cy = this.sampleHeightWorld(cur.x, cur.z);
          const ly = this.sampleHeightWorld(lx, lz);
          const ry = this.sampleHeightWorld(rx, rz);
          const deckY = Math.max(cy, ly, ry) + 0.14;

          positions.push(lx, deckY, lz, rx, deckY, rz);
          const v = i * 0.3;
          uvs.push(0, v, 1, v);

          if (i < curvePts.length - 1) {
            const base = i * 2;
            indices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
          }
        }

        const ribbonGeo = new THREE.BufferGeometry();
        ribbonGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        ribbonGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
        ribbonGeo.setIndex(indices);
        ribbonGeo.computeVertexNormals();

        const ribbonMesh = new THREE.Mesh(ribbonGeo, roadMat);
        ribbonMesh.receiveShadow = true;
        this.worldGroup.add(ribbonMesh);
      }

      // Spawn at most 4 calm trade wagons on long roads
      if (worldPts.length >= 12 && this.caravans.length < 4) {
        const caravan = createTradeCaravan();
        this.worldGroup.add(caravan);
        this.caravans.push({
          mesh: caravan,
          points: worldPts,
          progress: Math.random(),
          speed: 0.018 + Math.random() * 0.012,
          dir: Math.random() > 0.5 ? 1 : -1,
        });
      }
    }
  }

  private buildSettlements(settlements: Settlement[], preserveCamera = false): void {
    const beaconMat = makeGlowMaterial('#7cc4ff', 3.2);
    const poleMat = new THREE.MeshStandardMaterial({ color: '#dfb85c', metalness: 1, roughness: 0.3 });

    for (const s of settlements) {
      this.settlementMap.set(s.id, s);
      const group = new THREE.Group();
      const accentColor = this.architectureColor(s.architecture);
      const ruined = s.kind === 'ruins';
      const mats = createArchMaterials(accentColor, ruined);
      const dynamic: THREE.Object3D[] = [];

      // Scale central palace/keep monumentally for mega-repos (e.g. linux 180k+ stars -> ~2.6x taller!)
      const repoLogMag = Math.log10(Math.max(1, s.stars + s.forks * 2 + 1));
      const monumentBoost = 0.95 + repoLogMag * 0.36;
      const center = this.gridToWorld(s.x, s.y);
      const centerElev = this.sampleHeight(s.x, s.y);

      s.buildings.forEach((b, bi) => {
        const pos = this.gridToWorld(b.x, b.y);
        const elev = this.sampleHeight(b.x, b.y);
        if (elev < 0.45 || elev > 2.35) return;

        const isKeep = b.kind === 'palace' || b.kind === 'keep';
        const lv = (0.72 + b.level * 0.2) * (isKeep ? monumentBoost : 1);
        const seed = (b.x * 73856093) ^ (b.y * 19349663) ^ (bi * 83492791);
        // Doors face the plaza; walls run tangentially around the town
        const facing = Math.atan2(center.x - pos.x, center.z - pos.z);

        let model: THREE.Group;
        let rot = facing + ((seed % 7) - 3) * 0.04;
        if (b.kind === 'ruin' || ruined) {
          model = buildRuin(mats, seed);
        } else if (isKeep) {
          model = buildCastle(mats, lv, b.kind === 'palace' || s.kind === 'capital');
        } else if (b.kind === 'academy' || (s.architecture === 'academy' && b.kind === 'tower')) {
          model = buildAcademyTower(mats, lv);
        } else if (b.kind === 'harbor' || (s.architecture === 'harbor' && b.kind === 'tower')) {
          model = buildLighthouse(mats, lv);
        } else if (b.kind === 'tower') {
          model = buildWatchtower(mats, lv);
        } else if (b.kind === 'forge') {
          model = buildForge(mats, lv);
        } else if (b.kind === 'tavern') {
          model = buildTavern(mats, lv);
        } else if (b.kind === 'market') {
          model = buildMarket(mats, seed);
        } else if (b.kind === 'temple') {
          model = buildTemple(mats, lv);
        } else if (b.kind === 'monument') {
          model = buildMonument(mats, lv);
        } else if (b.kind === 'wall') {
          model = buildWallSegment(mats, lv);
          rot = facing + Math.PI / 2;
        } else {
          model = buildCottage(mats, lv, seed);
        }

        model.position.set(pos.x, elev - 0.14, pos.z);
        model.rotation.y = rot;
        model.scale.setScalar(1.38);
        group.add(model);

        if (isKeep && !ruined) {
          // Royal banner high above the donjon spire
          const topY = 0.24 + 1.1 * lv + 0.42 * lv + (b.kind === 'palace' || s.kind === 'capital' ? 0.95 : 0.72);
          const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.6, 6), poleMat);
          pole.position.set(0, topY + 0.3, 0);
          const flag = new THREE.Mesh(
            new THREE.PlaneGeometry(0.42, 0.2, 8, 2),
            new THREE.MeshStandardMaterial({ color: accentColor, side: THREE.DoubleSide, roughness: 0.7 })
          );
          flag.geometry.translate(0.21, 0, 0);
          flag.position.set(0.01, topY + 0.48, 0);
          flag.userData.dynamic = true;
          this.flags.push(flag);
          model.add(pole, flag);
          dynamic.push(flag);
        }
        if (b.kind === 'academy' || (s.architecture === 'academy' && b.kind === 'tower')) {
          const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.11, 0), beaconMat);
          crystal.position.set(0, 0.22 + 1.45 * lv + 0.95, 0);
          crystal.userData.dynamic = true;
          this.beacons.push(crystal);
          model.add(crystal);
          dynamic.push(crystal);
        }
      });

      // Floating nameplate sprite for capital & cities
      let label: THREE.Sprite | null = null;
      if (s.kind === 'capital' || s.kind === 'city' || s.tier >= 2) {
        label = this.createNameplate(s.displayName, s.kind === 'capital');
        label.position.set(center.x, centerElev + 4.6 + (s.kind === 'capital' ? monumentBoost * 0.8 : 0), center.z);
        group.add(label);
      }

      // Clickable hitbox
      const hitbox = new THREE.Mesh(
        new THREE.CylinderGeometry(Math.max(1.5, s.radius * 0.52), Math.max(1.5, s.radius * 0.52), 4.0, 12),
        new THREE.MeshBasicMaterial({ visible: false })
      );
      hitbox.position.set(center.x, centerElev + 2.0, center.z);
      hitbox.userData.settlementId = s.id;
      this.settlementHitboxes.push(hitbox);
      group.add(hitbox);

      // Collapse thousands of authored parts into a few merged meshes per material
      mergeStaticMeshes(group, [hitbox, ...(label ? [label] : []), ...dynamic]);

      this.worldGroup.add(group);
      if (preserveCamera) {
        group.scale.set(1, 0.15, 1);
        this.growingGroups.push({ group, progress: 0 });
      }
    }
  }

  private buildRuralZones(kingdom: KingdomResponse): void {
    const rural = new THREE.Group();
    const blades: THREE.Object3D[] = [];
    this.buildRuralZonesInto(kingdom, rural, blades);
    mergeStaticMeshes(rural, blades);
    this.worldGroup.add(rural);
  }

  private buildRuralZonesInto(kingdom: KingdomResponse, target: THREE.Group, blades: THREE.Object3D[]): void {
    const nowMs = Date.parse(kingdom.syncedAt) || Date.now();
    const tiles = kingdom.island.tiles;
    const w = this.gridWidth;
    const h = this.gridHeight;

    for (const s of kingdom.settlements) {
      if (s.kind === 'ruins') continue;

      const lastPushMs = s.lastPushedAt ? Date.parse(s.lastPushedAt) : nowMs;
      const daysSincePush = (nowMs - lastPushMs) / (1000 * 60 * 60 * 24);
      const isActive = !s.archived && daysSincePush < 180;

      // Rural plots scale with population & tier (2-5 plots per settlement)
      const plotTarget = Math.min(5, Math.max(2, Math.floor(Math.log10(Math.max(10, s.population)) * 1.4)));
      const beltR = Math.max(3, Math.min(10, Math.round(Math.sqrt(s.buildings.length) * 1.15) + 2));

      let placed = 0;
      let hasWindmill = false;
      let hasSawmill = false;

      for (let attempt = 0; attempt < 16 && placed < plotTarget; attempt++) {
        const ang = (attempt / 16) * Math.PI * 2 + (s.x * 0.3);
        const gx = Math.round(s.x + Math.cos(ang) * beltR);
        const gy = Math.round(s.y + Math.sin(ang) * beltR);
        if (gx < 4 || gy < 4 || gx >= w - 4 || gy >= h - 4) continue;

        const tile = tiles[gy * w + gx];
        const pos = this.gridToWorld(gx, gy);
        const elev = this.sampleHeightWorld(pos.x, pos.z);
        if (elev < 0.55 || elev > 1.85) continue;

        if (tile === TILE_PLAINS) {
          const farm = createFarmPlot(1.9, 1.55, isActive, placed === 0);
          farm.position.set(pos.x, elev + 0.02, pos.z);
          farm.rotation.y = (attempt % 4) * (Math.PI / 2);
          target.add(farm);

          if (!hasWindmill && placed === 1) {
            const wm = createRuralWindmill(isActive, 0.52);
            wm.group.position.set(pos.x + 1.15, this.sampleHeightWorld(pos.x + 1.15, pos.z), pos.z);
            target.add(wm.group);
            blades.push(wm.blades);
            this.windmills.push(wm);
            hasWindmill = true;
          }
          placed++;
        } else if (tile === TILE_FOREST && !hasSawmill) {
          const camp = createLumberCamp(0.85);
          camp.position.set(pos.x, elev, pos.z);
          camp.rotation.y = ang;
          target.add(camp);
          hasSawmill = true;
          placed++;
        }
      }
    }
  }

  private createNameplate(text: string, isCapital: boolean): THREE.Sprite {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 56;
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, c.width, c.height);

    ctx.fillStyle = isCapital ? 'rgba(20, 26, 34, 0.86)' : 'rgba(15, 22, 30, 0.72)';
    ctx.strokeStyle = isCapital ? 'rgba(201, 158, 76, 0.78)' : 'rgba(235, 225, 205, 0.25)';
    ctx.lineWidth = 2;

    const pad = 12;
    ctx.beginPath();
    ctx.roundRect(pad, 10, c.width - pad * 2, 36, 8);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = isCapital ? '#f3d999' : '#ebe1cd';
    ctx.font = `${isCapital ? '600 18px' : '500 15px'} "Plus Jakarta Sans", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const trimmed = text.length > 20 ? text.slice(0, 19) + '…' : text;
    ctx.fillText(trimmed, c.width / 2, 28);

    const tex = new THREE.CanvasTexture(c);
    tex.minFilter = THREE.LinearFilter;
    tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
    const sprite = new THREE.Sprite(mat);
    sprite.scale.set(isCapital ? 5.2 : 4.2, isCapital ? 1.15 : 0.92, 1);
    return sprite;
  }

  private architectureColor(arch: string): string {
    switch (arch) {
      case 'forge':
        return '#c25438';
      case 'merchant':
        return '#d49a3a';
      case 'academy':
        return '#5478bd';
      case 'harbor':
        return '#369991';
      case 'citadel':
        return '#8f4a62';
      case 'grove':
        return '#52945e';
      default:
        return '#b8a57a';
    }
  }

  private buildShips(count: number): void {
    const flagColors = ['#c9342b', '#2c6bb8', '#d49a3a', '#369991'];
    for (let i = 0; i < count; i++) {
      const ship = createDetailedGalleon(1.05, flagColors[i % flagColors.length]);
      this.worldGroup.add(ship);

      this.ships.push({
        mesh: ship,
        angle: (i / count) * Math.PI * 2,
        radius: 39.0 + (i % 3) * 3.5,
        speed: 0.045 + (i % 2) * 0.02,
      });
    }
  }

  private createClouds(): void {
    for (let i = 0; i < 14; i++) {
      const g = new THREE.Group();
      const cloud = buildCloud(4242 + i * 17, 0.55 + (i % 4) * 0.14);
      g.add(cloud);
      const baseY = 19 + (i % 3) * 3.5;
      // Keep cumulus drifting around the island rim so the kingdom stays readable
      const ang = (i / 14) * Math.PI * 2 + 0.3;
      const rad = 36 + (i % 3) * 9;
      g.position.set(Math.cos(ang) * rad, baseY, Math.sin(ang) * rad);
      g.rotation.y = (i * 0.7) % Math.PI;
      this.scene.add(g);
      this.clouds.push({ mesh: g, speed: 0.55 + (i % 3) * 0.22, baseY, phase: i * 1.1 });
    }
  }

  private applyWeather(condition: string): void {
    this.weatherKind = condition;
    while (this.weatherGroup.children.length > 0) {
      this.weatherGroup.remove(this.weatherGroup.children.pop()!);
    }
    this.weatherParticles = null;

    const preset = SKY_PRESETS[condition] ?? SKY_PRESETS.clear;
    this.applySkyPreset(preset);
    this.setShadowExtent(50);

    switch (condition) {
      case 'golden':
        this.spawnParticles(240, '#ffdc73', 0.26);
        break;
      case 'storm':
      case 'rain':
        this.spawnParticles(condition === 'storm' ? 900 : 600, '#a9c8e6', 0.14);
        break;
      case 'wildfire':
        this.spawnParticles(320, '#ff6d3b', 0.24);
        break;
      case 'plague':
        this.spawnParticles(200, '#b7d36a', 0.2);
        break;
      default:
        break;
    }

    // Storm clouds darken; clear skies keep bright cumulus
    const cloudTint = condition === 'storm' || condition === 'rain' ? 0.55 : condition === 'wildfire' ? 0.75 : 1;
    for (const c of this.clouds) {
      c.mesh.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) (m.material as THREE.MeshStandardMaterial).color.setScalar(cloudTint);
      });
    }
  }

  private spawnParticles(count: number, colorHex: string, size: number): void {
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 80;
      positions[i * 3 + 1] = 1 + Math.random() * 20;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 80;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({
      color: new THREE.Color(colorHex).multiplyScalar(this.weatherKind === 'rain' || this.weatherKind === 'storm' ? 1 : 2.2),
      size,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
    });
    this.weatherParticles = new THREE.Points(geo, mat);
    this.weatherGroup.add(this.weatherParticles);
  }

  private clearWorld(): void {
    while (this.worldGroup.children.length > 0) {
      this.worldGroup.remove(this.worldGroup.children.pop()!);
    }
    while (this.warsGroup.children.length > 0) {
      this.warsGroup.remove(this.warsGroup.children.pop()!);
    }
    this.activeWars = [];
  }

  private bindEvents(): void {
    window.addEventListener('resize', this.handleResize);
    this.canvas.addEventListener('pointerdown', (e) => {
      this.pointerDownPos = { x: e.clientX, y: e.clientY };
    });
    this.canvas.addEventListener('pointerup', (e) => {
      const dist = Math.hypot(e.clientX - this.pointerDownPos.x, e.clientY - this.pointerDownPos.y);
      if (dist > 6) return;

      if (this.inCityMode) return;
      const rect = this.canvas.getBoundingClientRect();
      this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

      this.raycaster.setFromCamera(this.pointer, this.camera);
      const hits = this.raycaster.intersectObjects(this.settlementHitboxes, false);
      if (hits.length > 0) {
        const sid = hits[0].object.userData.settlementId as string;
        const settlement = this.settlementMap.get(sid) || null;
        if (settlement) {
          const now = performance.now();
          if (this.lastClickedSettlementId === sid && now - this.lastClickTime < 380) {
            this.lastClickedSettlementId = null;
            this.onEnterSettlement?.(settlement);
            return;
          }
          this.lastClickedSettlementId = sid;
          this.lastClickTime = now;
          this.focusSettlement(settlement);
          this.onSelectSettlement?.(settlement);
        }
      }
    });
  }

  private handleResize = (): void => {
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.postfx.setSize(window.innerWidth, window.innerHeight);
  };

  /** Dynamic resolution: trades pixel density for frame rate on weaker GPUs. */
  private adaptResolution(dt: number): void {
    this.adaptiveTimer += dt;
    this.adaptiveFrames++;
    if (this.adaptiveTimer < 2) return;
    const fps = this.adaptiveFrames / this.adaptiveTimer;
    this.adaptiveTimer = 0;
    this.adaptiveFrames = 0;
    const max = Math.min(window.devicePixelRatio, 2);
    let next = this.pixelRatio;
    if (fps < 40) next = Math.max(0.6, this.pixelRatio - 0.2);
    else if (fps > 57) next = Math.min(max, this.pixelRatio + 0.1);
    if (Math.abs(next - this.pixelRatio) > 0.01) {
      this.pixelRatio = next;
      this.renderer.setPixelRatio(next);
      this.postfx.setSize(window.innerWidth, window.innerHeight);
    }
  }

  private renderFrame(dt: number, t: number): void {
    windUniforms.uWindTime.value = t;
    this.sky.update(t, this.camera);
    this.postfx.render(dt, t);
    if (!this.lowFps) this.adaptResolution(dt);
  }

  /** Set when running in a software renderer (headless captures) to skip adaptive resolution. */
  public lowFps = false;

  private animate = (): void => {
    this.rafId = requestAnimationFrame(this.animate);
    const dt = Math.min(this.clock.getDelta(), 0.05);
    const t = this.clock.elapsedTime;
    this.selection.update(dt, t);

    if (this.inCityMode && this.cityRefs) {
      for (const sp of this.cityRefs.spinners) {
        if (sp.userData.spinAxis === 'z') {
          sp.rotation.z -= dt * 0.9;
        } else {
          sp.rotation.y += dt * 0.9;
        }
      }
      for (let i = 0; i < this.cityRefs.flags.length; i++) {
        this.cityRefs.flags[i].rotation.y = Math.sin(t * 3.8 + i) * 0.32;
      }
      for (const c of this.cityRefs.citizens) {
        const step = c.speed * c.dir * dt;
        if (c.axis === 'x') {
          c.mesh.position.x += step;
          c.mesh.rotation.y = c.dir > 0 ? Math.PI / 2 : -Math.PI / 2;
          if (c.mesh.position.x > c.max) c.dir = -1;
          if (c.mesh.position.x < c.min) c.dir = 1;
        } else {
          c.mesh.position.z += step;
          c.mesh.rotation.y = c.dir > 0 ? 0 : Math.PI;
          if (c.mesh.position.z > c.max) c.dir = -1;
          if (c.mesh.position.z < c.min) c.dir = 1;
        }
        c.mesh.position.y = c.baseY;
        animateHumanWalk(c.human, t, c.phase, 6.5);
      }
      if (this.cityRefs.embers) {
        const pos = this.cityRefs.embers.geometry.attributes.position as THREE.BufferAttribute;
        for (let i = 0; i < pos.count; i++) {
          let y = pos.getY(i) + dt * 0.85;
          if (y > 12) y = 0.5;
          pos.setY(i, y);
        }
        pos.needsUpdate = true;
      }
      // City-mode Enemy Siege Army, slow weighty Catapult volleys & Defending Guards!
      this.citySiegeSoldiers.forEach((s, idx) => animateSoldierCombat(s, t, idx * 0.85));
      for (const p of this.citySiegeProjectiles) {
        p.prevPhase = p.phase;
        p.phase = (p.phase + dt * 0.14) % 1;
        // Pick a fresh scattered impact point across the city walls & northern district on every new shot
        if (p.phase < p.prevPhase) {
          p.end.set(
            p.baseEnd.x + (Math.random() - 0.5) * 14,
            p.baseEnd.y,
            p.baseEnd.z + (Math.random() - 0.5) * 10
          );
        }
        const inFlight = p.phase < 0.48;
        const flightP = Math.min(1, p.phase / 0.48);

        const cat = this.citySiegeCatapults[p.catapultIdx];
        if (cat) {
          if (p.phase < 0.08) {
            cat.armPivot.rotation.x = -(p.phase / 0.08) * 1.15;
            cat.fireGlow.visible = false;
          } else {
            const reload = Math.min(1, (p.phase - 0.08) / 0.65);
            cat.armPivot.rotation.x = -1.15 * (1 - reload);
            cat.fireGlow.visible = reload > 0.75;
          }
        }

        if (inFlight) {
          p.mesh.visible = true;
          p.mesh.position.lerpVectors(p.start, p.end, flightP);
          p.mesh.position.y += Math.sin(flightP * Math.PI) * 11.5;
          p.mesh.rotation.x += dt * 3;
          p.mesh.rotation.y += dt * 2;
          if (Math.random() < dt * 10) {
            this.cityExplosions.spawnTrailPuff(p.mesh.position.clone(), 0.75);
          }
        } else {
          p.mesh.visible = false;
        }

        if (p.prevPhase < 0.48 && p.phase >= 0.48) {
          this.cityExplosions.spawn(p.end.clone(), 1.35, '#ff6a1f');
        }
      }
      this.cityExplosions.update(dt);
      this.controls.update();
      this.renderFrame(dt, t);
      return;
    }


    // Prolonged War Campaigns: manual war marches ONCE then stays encamped in Siege (no endless patrols!)
    for (const w of this.activeWars) {
      const lastIdx = w.path.length - 1;
      const siegeStopIdx = Math.max(0, lastIdx - 6);
      const targetPos = w.path[lastIdx];

      if (w.cycle < 0.35) {
        w.cycle = Math.min(0.35, w.cycle + dt * 0.045);
        const prog = w.cycle / 0.35;
        const fIdx = prog * siegeStopIdx;
        const i0 = Math.floor(fIdx);
        const i1 = Math.min(siegeStopIdx, i0 + 1);
        w.legion.position.lerpVectors(w.path[i0], w.path[i1], fIdx - i0);
        w.legion.lookAt(w.path[i1]);
        w.soldiers.forEach((s, idx) => animateHumanWalk(s, t, idx * 0.9, 8.0));
        w.siegeCamp.visible = false;
        w.projectile.visible = false;
        w.defenderBolt.visible = false;
      } else {
        // Steady Prolonged Siege Camp outside the defender city walls
        const campPos = w.path[siegeStopIdx];
        w.legion.position.copy(campPos);
        w.legion.lookAt(targetPos);
        w.soldiers.forEach((s, idx) => animateSoldierCombat(s, t, idx * 1.1));
        w.defenders.forEach((d, idx) => animateSoldierCombat(d, t, idx * 1.3 + 0.5));

        w.siegeCamp.visible = true;
        w.siegeCamp.position.copy(campPos);
        w.siegeCamp.lookAt(targetPos);

        w.prevVolleyPhase = w.volleyPhase;
        // Slow, weighty siege cadence (~7.5s per volley: 0..0.46 flight, 0.46..1.0 reload pause)
        w.volleyPhase = (w.volleyPhase + dt * 0.135) % 1;
        // Scatter each new catapult volley across the defender city's perimeter & roofs
        if (w.volleyPhase < w.prevVolleyPhase) {
          const sx = targetPos.x + (Math.random() - 0.5) * 3.6;
          const sz = targetPos.z + (Math.random() - 0.5) * 3.6;
          w.currentTarget.set(sx, this.sampleHeightWorld(sx, sz) + 0.35, sz);
        }
        const boulderInFlight = w.volleyPhase < 0.46;
        const bFlight = Math.min(1, w.volleyPhase / 0.46);

        if (w.volleyPhase < 0.08) {
          w.catapult.armPivot.rotation.x = -(w.volleyPhase / 0.08) * 1.15;
          w.catapult.fireGlow.visible = false;
        } else {
          const reload = Math.min(1, (w.volleyPhase - 0.08) / 0.68);
          w.catapult.armPivot.rotation.x = -1.15 * (1 - reload);
          w.catapult.fireGlow.visible = reload > 0.72;
        }

        if (boulderInFlight) {
          w.projectile.visible = true;
          w.projectile.position.lerpVectors(campPos, w.currentTarget, bFlight);
          w.projectile.position.y += Math.sin(bFlight * Math.PI) * 6.4 + 0.6;
          w.projectile.rotation.x += dt * 3;
          w.projectile.rotation.y += dt * 2;
          w.trailTimer += dt;
          if (w.trailTimer > 0.12) {
            w.trailTimer = 0;
            this.explosions.spawnTrailPuff(w.projectile.position.clone(), 0.55);
          }
        } else {
          w.projectile.visible = false;
        }

        if (w.prevVolleyPhase < 0.46 && w.volleyPhase >= 0.46) {
          this.explosions.spawn(w.currentTarget.clone().add(new THREE.Vector3(0, 0.2, 0)), 1.25, '#ff6a1f');
        }

        // Defender flaming ballista bolt scatters across the enemy siege camp
        const defPhase = (w.volleyPhase + 0.5) % 1;
        if (defPhase < w.prevDefPhase) {
          const dx = campPos.x + (Math.random() - 0.5) * 2.8;
          const dz = campPos.z + (Math.random() - 0.5) * 2.8;
          w.currentDefTarget.set(dx, this.sampleHeightWorld(dx, dz) + 0.3, dz);
        }
        const boltInFlight = defPhase < 0.36;
        if (boltInFlight) {
          const dFlight = defPhase / 0.36;
          const prevPos = w.defenderBolt.position.clone();
          w.defenderBolt.visible = true;
          w.defenderBolt.position.lerpVectors(targetPos, w.currentDefTarget, dFlight);
          w.defenderBolt.position.y += Math.sin(dFlight * Math.PI) * 3.8 + 0.85;
          if (dFlight > 0.02) {
            w.defenderBolt.lookAt(
              w.defenderBolt.position.x + (w.defenderBolt.position.x - prevPos.x),
              w.defenderBolt.position.y + (w.defenderBolt.position.y - prevPos.y),
              w.defenderBolt.position.z + (w.defenderBolt.position.z - prevPos.z)
            );
          }
        } else {
          w.defenderBolt.visible = false;
        }
        if (w.prevDefPhase < 0.36 && defPhase >= 0.36) {
          this.explosions.spawn(w.currentDefTarget.clone().add(new THREE.Vector3(0, 0.15, 0)), 0.75, '#6ec8ff');
        }
        w.prevDefPhase = defPhase;
      }
    }
    this.explosions.update(dt);

    // Advance GPU Ocean Water Shader clock (zero CPU vertex loop!)
    this.waterMaterial.uniforms.uTime.value = t;

    for (const ship of this.ships) {
      ship.angle += ship.speed * dt;
      const sx = Math.cos(ship.angle) * ship.radius;
      const sz = Math.sin(ship.angle) * ship.radius;
      ship.mesh.position.set(sx, 0.1 + Math.sin(t * 1.8 + ship.angle) * 0.03, sz);
      ship.mesh.rotation.y = -ship.angle;
      ship.mesh.rotation.z = Math.sin(t * 1.5 + ship.angle) * 0.04;
    }

    for (const c of this.clouds) {
      const r = Math.hypot(c.mesh.position.x, c.mesh.position.z);
      const a = Math.atan2(c.mesh.position.z, c.mesh.position.x) + (c.speed * dt) / Math.max(20, r);
      c.mesh.position.x = Math.cos(a) * r;
      c.mesh.position.z = Math.sin(a) * r;
      c.mesh.position.y = c.baseY + Math.sin(t * 0.45 + c.phase) * 0.3;
    }

    for (let i = 0; i < this.flags.length; i++) {
      this.flags[i].rotation.y = Math.sin(t * 3.5 + i) * 0.35;
    }

    for (let i = 0; i < this.beacons.length; i++) {
      this.beacons[i].rotation.y = t * 1.4 + i;
      this.beacons[i].position.y += Math.sin(t * 2.2 + i) * 0.002;
    }

    // Active rural windmills gently spin in the breeze; dormant repos stand still!
    for (let i = 0; i < this.windmills.length; i++) {
      if (this.windmills[i].active) {
        this.windmills[i].blades.rotation.z -= dt * 0.95;
      }
    }

    // Smooth rising growth animation during timeline scrubbing
    for (let i = this.growingGroups.length - 1; i >= 0; i--) {
      const gg = this.growingGroups[i];
      gg.progress = Math.min(1, gg.progress + dt * 2.6);
      const eased = 1 - Math.pow(1 - gg.progress, 3);
      gg.group.scale.y = 0.15 + eased * 0.85;
      if (gg.progress >= 1) {
        gg.group.scale.y = 1;
        this.growingGroups.splice(i, 1);
      }
    }

    // Trade caravans walking along roads
    for (const cv of this.caravans) {
      cv.progress += cv.speed * cv.dir * dt;
      if (cv.progress >= 1) {
        cv.progress = 1;
        cv.dir = -1;
      } else if (cv.progress <= 0) {
        cv.progress = 0;
        cv.dir = 1;
      }
      const fIdx = cv.progress * (cv.points.length - 1);
      const i0 = Math.floor(fIdx);
      const i1 = Math.min(cv.points.length - 1, i0 + 1);
      const frac = fIdx - i0;
      cv.mesh.position.lerpVectors(cv.points[i0], cv.points[i1], frac);
      cv.mesh.lookAt(cv.points[i1]);
    }

    if (this.weatherParticles) {
      const pos = this.weatherParticles.geometry.attributes.position as THREE.BufferAttribute;
      const isRising = this.weatherKind === 'wildfire' || this.weatherKind === 'golden';
      const vy = isRising ? 1.5 : -10.5;
      for (let i = 0; i < pos.count; i++) {
        let y = pos.getY(i) + vy * dt;
        if (isRising && y > 22) y = 1;
        if (!isRising && y < 0.5) y = 22;
        pos.setY(i, y);
      }
      pos.needsUpdate = true;
    }

    if (this.flyTarget) {
      this.controls.target.lerp(this.flyTarget, 0.08);
      if (this.controls.target.distanceTo(this.flyTarget) < 0.05) {
        this.flyTarget = null;
      }
    }

    this.controls.update();
    this.renderFrame(dt, t);
  };

  public dispose(): void {
    cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this.handleResize);
    this.controls.dispose();
    this.renderer.dispose();
  }
}
