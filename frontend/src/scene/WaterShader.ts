import * as THREE from 'three';

const WATER_VERTEX_SHADER = /* glsl */ `
  uniform float uTime;
  varying vec3 vWorldPos;
  varying vec2 vUv;

  void main() {
    vUv = uv;
    vec4 worldPosition = modelMatrix * vec4(position, 1.0);

    // Subtle multi-directional GPU ocean swells (small amplitude so beaches never clip)
    float w1 = sin(worldPosition.x * 0.16 + uTime * 1.1) * 0.022;
    float w2 = cos(worldPosition.z * 0.14 - uTime * 0.85) * 0.018;
    float w3 = sin((worldPosition.x + worldPosition.z) * 0.24 + uTime * 1.45) * 0.012;
    worldPosition.y += w1 + w2 + w3;

    vWorldPos = worldPosition.xyz;
    gl_Position = projectionMatrix * viewMatrix * worldPosition;
  }
`;

const WATER_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform vec3 uSkyColor;
  uniform vec3 uFogColor;
  uniform float uFogDensity;
  uniform sampler2D uHeightMap;
  uniform float uIslandSize;
  uniform float uWaterLevel;

  varying vec3 vWorldPos;
  varying vec2 vUv;

  vec3 toLinear(vec3 c) { return pow(c, vec3(2.2)); }

  // Smooth procedural multi-wave height for analytical normal perturbation
  float waveHeight(vec2 p, float t) {
    float h = 0.0;
    h += sin(p.x * 0.95 + t * 1.35 + sin(p.y * 0.45)) * 0.32;
    h += cos(p.y * 1.15 - t * 1.1 + cos(p.x * 0.55)) * 0.28;
    h += sin((p.x * 0.7 - p.y * 0.85) * 1.8 + t * 1.9) * 0.16;
    h += cos((p.x * 1.2 + p.y * 0.9) * 2.7 - t * 2.4) * 0.09;
    return h;
  }

  vec3 computeWaveNormal(vec2 p, float t) {
    float eps = 0.08;
    float hC = waveHeight(p, t);
    float hX = waveHeight(p + vec2(eps, 0.0), t);
    float hZ = waveHeight(p + vec2(0.0, eps), t);
    return normalize(vec3((hC - hX) * 1.35, 1.0, (hC - hZ) * 1.35));
  }

  void main() {
    vec2 p = vWorldPos.xz;
    vec3 N = computeWaveNormal(p, uTime);
    vec3 V = normalize(cameraPosition - vWorldPos);
    vec3 L = normalize(uSunDir);

    // Sample seabed elevation from the island heightmap DataTexture (0..1 -> -2..6 world units)
    vec2 islandUv = (p / uIslandSize) + 0.5;
    float seabedElev = -1.6;
    if (islandUv.x >= 0.0 && islandUv.x <= 1.0 && islandUv.y >= 0.0 && islandUv.y <= 1.0) {
      float encoded = texture2D(uHeightMap, islandUv).r;
      seabedElev = encoded * 8.0 - 2.0;
    }

    // Water depth beneath this fragment
    float depth = max(0.0, uWaterLevel - seabedElev);

    // Rich ocean depth color gradient: abyssal blue -> marine teal -> sunlit turquoise shallows
    vec3 deepColor = toLinear(vec3(0.03, 0.2, 0.32));
    vec3 midColor = toLinear(vec3(0.05, 0.38, 0.52));
    vec3 shallowColor = toLinear(vec3(0.16, 0.72, 0.72));

    float shallowMix = smoothstep(0.0, 0.55, depth);
    float deepMix = smoothstep(0.45, 1.8, depth);
    vec3 waterCol = mix(shallowColor, midColor, shallowMix);
    waterCol = mix(waterCol, deepColor, deepMix);

    // Subtle caustic shimmer in shallow turquoise water
    float caustic = sin(p.x * 3.2 + uTime * 2.1) * cos(p.y * 3.0 - uTime * 1.7);
    float caustic2 = sin(p.x * 5.1 - uTime * 1.3 + p.y * 2.0) * cos(p.y * 4.7 + uTime * 1.9);
    waterCol += toLinear(vec3(0.3, 0.45, 0.42)) * max(0.0, caustic * caustic2) * (1.0 - shallowMix) * 1.4;

    // Fresnel sky reflection (Schlick approximation)
    float fresnel = pow(1.0 - max(dot(N, V), 0.0), 4.0);
    fresnel = clamp(0.08 + fresnel * 0.78, 0.0, 0.88);
    vec3 reflColor = mix(uSkyColor * 1.15, uSunColor * 0.9, 0.18);
    vec3 col = mix(waterCol, reflColor, fresnel);

    // Diffuse wave lighting
    float diff = max(dot(N, L), 0.0);
    col *= (0.72 + 0.38 * diff);

    // Crisp sun specular glitter dancing on wave crests
    vec3 H = normalize(L + V);
    float specBroad = pow(max(dot(N, H), 0.0), 48.0) * 0.45;
    float specSharp = pow(max(dot(N, H), 0.0), 320.0) * 5.0;
    col += uSunColor * (specBroad + specSharp);

    // Animated shoreline surf & foam rings hugging the beaches
    float shoreBand = 1.0 - smoothstep(0.0, 0.36, depth);
    float surfWave = sin(depth * 26.0 - uTime * 2.6 + waveHeight(p * 0.8, uTime * 0.5) * 3.0);
    float foam = smoothstep(0.35, 0.82, surfWave) * shoreBand;
    float edgeFoam = 1.0 - smoothstep(0.0, 0.09, depth);
    float totalFoam = clamp(foam * 0.65 + edgeFoam * 0.88, 0.0, 0.92);
    col = mix(col, vec3(0.85, 0.92, 0.95) * (0.75 + 0.35 * max(dot(vec3(0.0, 1.0, 0.0), L), 0.0)), totalFoam);

    // Exponential distance fog matching Three.js FogExp2 so ocean melts into the horizon
    float camDist = length(cameraPosition - vWorldPos);
    float fogFactor = 1.0 - exp(-pow(camDist * uFogDensity, 2.0));
    col = mix(col, uFogColor, clamp(fogFactor, 0.0, 1.0));

    // Smooth coastal alpha fade right at the wet sand edge to eliminate any hard clipping seam
    float alpha = mix(0.68, 0.96, smoothstep(0.0, 0.16, depth));
    alpha = max(alpha, totalFoam);

    gl_FragColor = vec4(col, alpha);
  }
`;

export function createOceanMaterial(): THREE.ShaderMaterial {
  // Default 1x1 deep water heightmap until an island is loaded
  const defaultData = new Uint8Array([0, 0, 0, 255]);
  const defaultTex = new THREE.DataTexture(defaultData, 1, 1, THREE.RGBAFormat);
  defaultTex.needsUpdate = true;

  return new THREE.ShaderMaterial({
    vertexShader: WATER_VERTEX_SHADER,
    fragmentShader: WATER_FRAGMENT_SHADER,
    transparent: true,
    depthWrite: true,
    uniforms: {
      uTime: { value: 0 },
      uSunDir: { value: new THREE.Vector3(38, 56, 30).normalize() },
      uSunColor: { value: new THREE.Color('#fff1d4') },
      uSkyColor: { value: new THREE.Color('#1d4466') },
      uFogColor: { value: new THREE.Color('#102538') },
      uFogDensity: { value: 0.0058 },
      uHeightMap: { value: defaultTex },
      uIslandSize: { value: 82.0 },
      uWaterLevel: { value: 0.16 },
    },
  });
}

/**
 * Encodes the island's smoothed heightGrid into a GPU DataTexture so the water shader
 * computes exact seabed depth, shallow turquoise caustics, and animated shoreline foam!
 */
export function buildHeightDataTexture(heightGrid: Float32Array, width: number, height: number): THREE.DataTexture {
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    // Map world elevation [-2.0 .. 6.0] -> [0 .. 255]
    const norm = Math.min(1, Math.max(0, (heightGrid[i] + 2.0) / 8.0));
    const byte = Math.round(norm * 255);
    data[i * 4] = byte;
    data[i * 4 + 1] = byte;
    data[i * 4 + 2] = byte;
    data[i * 4 + 3] = 255;
  }
  const tex = new THREE.DataTexture(data, width, height, THREE.RGBAFormat);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.flipY = false;
  tex.needsUpdate = true;
  return tex;
}
