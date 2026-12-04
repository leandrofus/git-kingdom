import * as THREE from 'three';

/**
 * Selection marker for the overworld: an animated heraldic ground seal
 * (double ring, rotating rune ticks, outward pulse), a faint light column
 * and a floating gilded gem. All parts are HDR/additive so they bloom.
 */
export class SelectionMarker {
  public readonly group = new THREE.Group();
  private readonly seal: THREE.Mesh;
  private readonly column: THREE.Mesh;
  private readonly gem: THREE.Group;
  private readonly uniforms = {
    uTime: { value: 0 },
    uAppear: { value: 0 },
    uColor: { value: new THREE.Color('#ffc861') },
  };
  private appearT = 1;
  private gemBaseY = 4;

  constructor() {
    this.group.visible = false;
    this.group.renderOrder = 5;

    // Ground seal: an annulus draped over the terrain, pattern drawn in the fragment shader
    this.seal = new THREE.Mesh(
      new THREE.RingGeometry(0.55, 1.0, 160, 4),
      new THREE.ShaderMaterial({
        uniforms: this.uniforms,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        polygonOffset: true,
        polygonOffsetFactor: -4,
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          void main() {
            vUv = vec2(position.x, -position.z);
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          uniform float uTime;
          uniform float uAppear;
          uniform vec3 uColor;
          varying vec2 vUv;
          float band(float r, float center, float width, float soft) {
            return 1.0 - smoothstep(width, width + soft, abs(r - center));
          }
          void main() {
            float r = length(vUv);
            if (r > 1.0 || r < 0.55) discard;
            float ang = atan(vUv.y, vUv.x);
            float grow = smoothstep(0.0, 1.0, uAppear);

            float outer = band(r, 0.93 * mix(1.25, 1.0, grow), 0.02, 0.012);
            float inner = band(r, 0.78, 0.008, 0.01);

            // rotating rune ticks between the rings
            float tickA = ang + uTime * 0.35;
            float ticks = smoothstep(0.72, 0.8, abs(fract(tickA * 40.0 / 6.28318) - 0.5) * 2.0);
            ticks *= band(r, 0.86, 0.018, 0.008);

            // four counter-rotating chevrons on the outer ring
            float chevA = ang - uTime * 0.6;
            float chev = smoothstep(0.86, 0.97, cos(chevA * 4.0)) * band(r, 0.985, 0.012, 0.012);

            // pulse wave travelling outward
            float wave = fract(uTime * 0.45);
            float pulse = band(r, wave * 0.92, 0.004, 0.03) * (1.0 - wave) * 0.8;

            // soft fill fading toward the centre
            float fill = smoothstep(0.6, 0.97, r) * 0.18;

            float a = clamp((outer * 1.4 + inner * 0.9 + ticks * 0.9 + chev * 1.6 + pulse + fill) * grow, 0.0, 1.5);
            gl_FragColor = vec4(uColor * 3.0 * a, clamp(a, 0.0, 1.0));
          }
        `,
      })
    );
    this.seal.geometry.rotateX(-Math.PI / 2);
    this.group.add(this.seal);

    // Light column: open cylinder, bright at the base, fading upward, faint streaks
    const colGeo = new THREE.CylinderGeometry(1, 1, 1, 48, 1, true);
    colGeo.translate(0, 0.5, 0);
    this.column = new THREE.Mesh(
      colGeo,
      new THREE.ShaderMaterial({
        uniforms: this.uniforms,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          uniform float uTime;
          uniform float uAppear;
          uniform vec3 uColor;
          varying vec2 vUv;
          void main() {
            float fade = pow(clamp(1.0 - vUv.y, 0.0, 1.0), 2.2);
            float streak = 0.55 + 0.45 * sin(vUv.x * 6.28318 * 9.0 + uTime * 1.3) * sin(vUv.y * 9.0 - uTime * 2.0);
            float a = clamp(fade * streak * 0.16 * smoothstep(0.0, 1.0, uAppear), 0.0, 1.0);
            gl_FragColor = vec4(uColor * 1.6 * a, a);
          }
        `,
      })
    );
    this.group.add(this.column);

    // Floating gem: elongated bipyramid with a glowing core and a thin halo ring
    this.gem = new THREE.Group();
    const gold = new THREE.MeshStandardMaterial({
      color: '#f2c45a',
      metalness: 1,
      roughness: 0.22,
      emissive: '#7a4a10',
      emissiveIntensity: 0.6,
      flatShading: true,
    });
    const top = new THREE.Mesh(new THREE.ConeGeometry(0.34, 0.5, 6), gold);
    top.position.y = 0.25;
    const bottom = new THREE.Mesh(new THREE.ConeGeometry(0.34, 0.95, 6), gold);
    bottom.rotation.x = Math.PI;
    bottom.position.y = -0.475;
    const core = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.2, 0),
      new THREE.MeshBasicMaterial({ color: new THREE.Color('#fff1b8').multiplyScalar(3.2) })
    );
    core.scale.set(1, 1.7, 1);
    const halo = new THREE.Mesh(
      new THREE.TorusGeometry(0.62, 0.025, 8, 64),
      new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffd27a').multiplyScalar(2.4) })
    );
    halo.rotation.x = Math.PI / 2;
    halo.name = 'halo';
    this.gem.add(top, bottom, core, halo);
    this.group.add(this.gem);
  }

  /** Places the marker on a settlement of the given footprint radius (world units). */
  show(
    x: number,
    groundY: number,
    z: number,
    radius: number,
    height: number,
    heightAt: (wx: number, wz: number) => number
  ): void {
    this.group.position.set(x, groundY, z);
    // Drape the ring over the terrain (geometry lives in unit space, scaled by radius)
    const geo = this.seal.geometry as THREE.BufferGeometry;
    const pos = geo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const ux = pos.getX(i);
      const uz = pos.getZ(i);
      const hy = heightAt(x + ux * radius, z + uz * radius);
      pos.setY(i, ((Number.isFinite(hy) ? hy : groundY) - groundY + 0.16) / radius);
    }
    pos.needsUpdate = true;
    geo.computeBoundingSphere();
    this.seal.scale.setScalar(radius);
    this.column.scale.set(radius * 0.92, height + 1.5, radius * 0.92);
    this.gemBaseY = height + 0.45;
    this.gem.scale.setScalar(Math.min(1.6, 0.8 + radius * 0.12));
    this.group.visible = true;
    this.appearT = 0;
  }

  hide(): void {
    this.group.visible = false;
  }

  update(dt: number, t: number): void {
    if (!this.group.visible) return;
    this.appearT = Math.min(1, this.appearT + dt * 2.2);
    this.uniforms.uTime.value = t;
    this.uniforms.uAppear.value = this.appearT;
    // overshoot drop-in, then a gentle bob and spin
    const drop = (1 - this.appearT) ** 3 * 3;
    this.gem.position.y = this.gemBaseY + drop + Math.sin(t * 2.1) * 0.14;
    this.gem.rotation.y = t * 1.2;
    const halo = this.gem.getObjectByName('halo');
    if (halo) halo.rotation.z = -t * 2.0;
  }
}
