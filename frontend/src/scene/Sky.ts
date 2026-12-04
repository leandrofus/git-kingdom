import * as THREE from 'three';

/**
 * Procedural sky dome: altitude gradient, HDR sun disc + halo (feeds bloom), wispy high-altitude
 * cirrus, horizon haze and twinkling stars. It is also rendered into a PMREM cube so every PBR
 * material gets matching image-based lighting and reflections.
 */

export interface SkyPreset {
  zenith: string;
  horizon: string;
  ground: string;
  sunColor: string;
  sunIntensity: number;
  /** Sun direction expressed as elevation/azimuth in degrees. */
  sunElevation: number;
  sunAzimuth: number;
  hemiSky: string;
  hemiGround: string;
  hemiIntensity: number;
  envIntensity: number;
  fogDensity: number;
  exposure: number;
  stars: number;
  cirrus: number;
  haze: number;
}

export const SKY_PRESETS: Record<string, SkyPreset> = {
  clear: {
    zenith: '#2a63b8',
    horizon: '#cfe3f2',
    ground: '#3a5568',
    sunColor: '#fff0d2',
    sunIntensity: 3.0,
    sunElevation: 38,
    sunAzimuth: 40,
    hemiSky: '#bcd8f5',
    hemiGround: '#4b5a36',
    hemiIntensity: 0.55,
    envIntensity: 0.7,
    fogDensity: 0.0046,
    exposure: 1.0,
    stars: 0,
    cirrus: 0.55,
    haze: 0.35,
  },
  golden: {
    zenith: '#2b3f7a',
    horizon: '#ffb36b',
    ground: '#4a3a3a',
    sunColor: '#ffc078',
    sunIntensity: 3.3,
    sunElevation: 14,
    sunAzimuth: 32,
    hemiSky: '#ffd2a1',
    hemiGround: '#4d3a2c',
    hemiIntensity: 0.55,
    envIntensity: 0.75,
    fogDensity: 0.0052,
    exposure: 1.05,
    stars: 0.15,
    cirrus: 0.8,
    haze: 0.55,
  },
  rain: {
    zenith: '#2c3846',
    horizon: '#7d8c99',
    ground: '#2b343c',
    sunColor: '#b9c8d8',
    sunIntensity: 1.35,
    sunElevation: 46,
    sunAzimuth: 40,
    hemiSky: '#8d9fb2',
    hemiGround: '#2d3528',
    hemiIntensity: 0.6,
    envIntensity: 0.55,
    fogDensity: 0.0095,
    exposure: 1.0,
    stars: 0,
    cirrus: 0.0,
    haze: 0.8,
  },
  storm: {
    zenith: '#141c27',
    horizon: '#4c5866',
    ground: '#1b2129',
    sunColor: '#9fb3cc',
    sunIntensity: 1.1,
    sunElevation: 46,
    sunAzimuth: 40,
    hemiSky: '#66798f',
    hemiGround: '#1f251d',
    hemiIntensity: 0.55,
    envIntensity: 0.45,
    fogDensity: 0.011,
    exposure: 1.05,
    stars: 0,
    cirrus: 0.0,
    haze: 0.9,
  },
  wildfire: {
    zenith: '#3a3f5c',
    horizon: '#d9a27a',
    ground: '#2a1a16',
    sunColor: '#ffb47a',
    sunIntensity: 2.6,
    sunElevation: 20,
    sunAzimuth: 36,
    hemiSky: '#d8c0a8',
    hemiGround: '#3b2a1b',
    hemiIntensity: 0.5,
    envIntensity: 0.6,
    fogDensity: 0.0052,
    exposure: 1.02,
    stars: 0.05,
    cirrus: 0.5,
    haze: 0.7,
  },
  fog: {
    zenith: '#6f8496',
    horizon: '#c3cfd8',
    ground: '#55626c',
    sunColor: '#e3ebf2',
    sunIntensity: 1.5,
    sunElevation: 34,
    sunAzimuth: 40,
    hemiSky: '#c5d2dd',
    hemiGround: '#4b5548',
    hemiIntensity: 0.75,
    envIntensity: 0.6,
    fogDensity: 0.014,
    exposure: 1.0,
    stars: 0,
    cirrus: 0.0,
    haze: 1.0,
  },
  plague: {
    zenith: '#232b22',
    horizon: '#8b9a6a',
    ground: '#262b20',
    sunColor: '#cfd9a0',
    sunIntensity: 1.6,
    sunElevation: 30,
    sunAzimuth: 40,
    hemiSky: '#a6b383',
    hemiGround: '#2b2f22',
    hemiIntensity: 0.6,
    envIntensity: 0.5,
    fogDensity: 0.0105,
    exposure: 1.0,
    stars: 0,
    cirrus: 0.2,
    haze: 0.85,
  },
  // City-mode moods
  forge_dusk: {
    zenith: '#1f2758',
    horizon: '#d88a68',
    ground: '#1d1714',
    sunColor: '#ffc08a',
    sunIntensity: 2.8,
    sunElevation: 21,
    sunAzimuth: 30,
    hemiSky: '#8494de',
    hemiGround: '#2e2620',
    hemiIntensity: 0.8,
    envIntensity: 0.8,
    fogDensity: 0.0032,
    exposure: 1.08,
    stars: 0.35,
    cirrus: 0.6,
    haze: 0.35,
  },
  twilight: {
    zenith: '#101a46',
    horizon: '#8d8fc8',
    ground: '#151b2e',
    sunColor: '#ffcfa0',
    sunIntensity: 2.3,
    sunElevation: 17,
    sunAzimuth: 210,
    hemiSky: '#97a3cf',
    hemiGround: '#2a2a33',
    hemiIntensity: 0.7,
    envIntensity: 0.75,
    fogDensity: 0.0055,
    exposure: 1.1,
    stars: 1.0,
    cirrus: 0.45,
    haze: 0.35,
  },
  mist_ruins: {
    zenith: '#3e5655',
    horizon: '#a9c4bb',
    ground: '#2e3d39',
    sunColor: '#dbeee0',
    sunIntensity: 1.7,
    sunElevation: 26,
    sunAzimuth: 50,
    hemiSky: '#b4d0c4',
    hemiGround: '#33402f',
    hemiIntensity: 0.75,
    envIntensity: 0.6,
    fogDensity: 0.0105,
    exposure: 1.05,
    stars: 0,
    cirrus: 0.1,
    haze: 0.95,
  },
};

const SKY_VERT = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = normalize(position);
    vec4 p = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * p;
    gl_Position.z = gl_Position.w; // pin to far plane
  }
`;

const SKY_FRAG = /* glsl */ `
  uniform vec3 uZenith;
  uniform vec3 uHorizon;
  uniform vec3 uGround;
  uniform vec3 uSunColor;
  uniform vec3 uSunDir;
  uniform float uStars;
  uniform float uCirrus;
  uniform float uHaze;
  uniform float uTime;
  varying vec3 vDir;

  float hash(vec3 p) {
    p = fract(p * 0.3183099 + 0.1);
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }
  float vnoise(vec3 x) {
    vec3 i = floor(x);
    vec3 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(hash(i + vec3(0,0,0)), hash(i + vec3(1,0,0)), f.x),
                   mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
               mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x),
                   mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
  }
  float fbm(vec3 p) {
    float s = 0.0, a = 0.5;
    for (int i = 0; i < 5; i++) { s += vnoise(p) * a; p *= 2.03; a *= 0.5; }
    return s;
  }

  void main() {
    vec3 d = normalize(vDir);
    float h = d.y;

    // Altitude gradient with a soft luminous horizon band
    float up = pow(clamp(h, 0.0, 1.0), 0.48);
    vec3 col = mix(uHorizon, uZenith, up);
    float below = clamp(-h * 3.0, 0.0, 1.0);
    col = mix(col, uGround, below);
    col += uHorizon * 0.18 * exp(-abs(h) * 12.0) * (0.6 + uHaze);

    // Sun disc + Mie halo (HDR → bloom)
    float sd = max(dot(d, normalize(uSunDir)), 0.0);
    float halo = pow(sd, 8.0) * 0.35 + pow(sd, 64.0) * 0.6;
    float disc = smoothstep(0.9993, 0.9997, sd) * 18.0;
    col += uSunColor * (halo * (1.0 - uHaze * 0.4) + disc * (1.0 - uHaze * 0.85));
    // warm forward scattering near the horizon around the sun
    col += uSunColor * pow(sd, 3.0) * exp(-max(h, 0.0) * 5.0) * 0.25;

    // Drifting cirrus streaks
    if (uCirrus > 0.0 && h > 0.0) {
      vec3 cp = d / max(h + 0.12, 0.05);
      cp.xz += vec2(uTime * 0.004, uTime * 0.0015);
      float c = fbm(vec3(cp.x * 1.1, 0.0, cp.z * 3.2));
      c = smoothstep(0.52, 0.82, c) * smoothstep(0.0, 0.25, h) * uCirrus;
      vec3 cloudCol = mix(vec3(1.0), uSunColor, 0.35) * (1.0 + pow(sd, 6.0) * 1.5);
      col = mix(col, cloudCol, c * 0.55);
    }

    // Stars
    if (uStars > 0.0 && h > 0.0) {
      vec3 sp = d * 320.0;
      vec3 cell = floor(sp);
      float r = hash(cell);
      float star = step(0.9965, r) * smoothstep(0.55, 0.0, length(fract(sp) - 0.5));
      float tw = 0.6 + 0.4 * sin(uTime * 2.0 + r * 50.0);
      col += vec3(1.0, 0.95, 0.85) * star * tw * uStars * smoothstep(0.0, 0.3, h) * 2.5;
    }

    gl_FragColor = vec4(col, 1.0);
  }
`;

export class SkySystem {
  readonly dome: THREE.Mesh;
  readonly material: THREE.ShaderMaterial;
  readonly sunDir = new THREE.Vector3();
  private envScene = new THREE.Scene();
  private envDome: THREE.Mesh;
  private pmrem: THREE.PMREMGenerator;
  private envRT: THREE.WebGLRenderTarget | null = null;
  preset: SkyPreset = SKY_PRESETS.clear;

  constructor(renderer: THREE.WebGLRenderer) {
    this.material = new THREE.ShaderMaterial({
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        uZenith: { value: new THREE.Color() },
        uHorizon: { value: new THREE.Color() },
        uGround: { value: new THREE.Color() },
        uSunColor: { value: new THREE.Color() },
        uSunDir: { value: new THREE.Vector3(0, 1, 0) },
        uStars: { value: 0 },
        uCirrus: { value: 0 },
        uHaze: { value: 0 },
        uTime: { value: 0 },
      },
    });
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(260, 48, 24), this.material);
    this.dome.frustumCulled = false;
    this.dome.renderOrder = -1000;
    this.envDome = new THREE.Mesh(new THREE.SphereGeometry(50, 48, 24), this.material);
    this.envScene.add(this.envDome);
    this.pmrem = new THREE.PMREMGenerator(renderer);
  }

  apply(preset: SkyPreset): void {
    this.preset = preset;
    const u = this.material.uniforms;
    (u.uZenith.value as THREE.Color).set(preset.zenith);
    (u.uHorizon.value as THREE.Color).set(preset.horizon);
    (u.uGround.value as THREE.Color).set(preset.ground);
    (u.uSunColor.value as THREE.Color).set(preset.sunColor);
    u.uStars.value = preset.stars;
    u.uCirrus.value = preset.cirrus;
    u.uHaze.value = preset.haze;
    const el = THREE.MathUtils.degToRad(preset.sunElevation);
    const az = THREE.MathUtils.degToRad(preset.sunAzimuth);
    this.sunDir.set(Math.cos(el) * Math.cos(az), Math.sin(el), Math.cos(el) * Math.sin(az)).normalize();
    (u.uSunDir.value as THREE.Vector3).copy(this.sunDir);
  }

  /** Re-bakes the image-based lighting cube from the current sky. */
  bakeEnvironment(): THREE.Texture {
    const prevStars = this.material.uniforms.uStars.value;
    this.material.uniforms.uStars.value = 0;
    if (this.envRT) this.envRT.dispose();
    this.envRT = this.pmrem.fromScene(this.envScene, 0.02);
    this.material.uniforms.uStars.value = prevStars;
    return this.envRT.texture;
  }

  update(t: number, camera: THREE.Camera): void {
    this.material.uniforms.uTime.value = t;
    this.dome.position.copy(camera.position);
  }
}
