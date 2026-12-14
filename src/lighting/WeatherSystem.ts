import * as THREE from 'three';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import type { WeatherMode } from '../engine/types';
import { SHARED_WORLD_UNIFORMS } from '../world/SharedShaderUniforms';
import type { ElbeWaterSystem } from '../world/ElbeWater';
import type { PostProcessPipeline } from '../engine/PostProcessPipeline';

interface WeatherPresetParams {
  sunElevationDeg: number;
  sunAzimuthDeg: number;
  turbidity: number;
  rayleigh: number;
  mieCoeff: number;
  mieG: number;
  sunColor: string;
  sunIntensity: number;
  hemiSky: string;
  hemiGround: string;
  hemiIntensity: number;
  fogColor: string;
  fogDensity: number;
  heightFogDensity: number;
  wetness: number;
  wind: number;
  nightIntensity: number;
  cloudDensity: number;
  cloudDarkness: number;
  rainOpacity: number;
  skyZenithWater: string;
  skyHorizonWater: string;
}

const PRESETS: Record<WeatherMode, WeatherPresetParams> = {
  golden_hour: {
    sunElevationDeg: 9.5,
    sunAzimuthDeg: 238,
    turbidity: 6.2,
    rayleigh: 2.3,
    mieCoeff: 0.009,
    mieG: 0.84,
    sunColor: '#ffad5c',
    sunIntensity: 3.4,
    hemiSky: '#8ca9d4',
    hemiGround: '#4e392a',
    hemiIntensity: 0.85,
    fogColor: '#d9a476',
    fogDensity: 0.00052,
    heightFogDensity: 0.14,
    wetness: 0.0,
    wind: 0.25,
    nightIntensity: 0.12,
    cloudDensity: 0.45,
    cloudDarkness: 0.12,
    rainOpacity: 0.0,
    skyZenithWater: '#345c8a',
    skyHorizonWater: '#efb072',
  },
  windy_changeable: {
    sunElevationDeg: 42,
    sunAzimuthDeg: 195,
    turbidity: 2.8,
    rayleigh: 1.4,
    mieCoeff: 0.004,
    mieG: 0.76,
    sunColor: '#fff5e4',
    sunIntensity: 3.8,
    hemiSky: '#8dc2f0',
    hemiGround: '#54534c',
    hemiIntensity: 1.05,
    fogColor: '#b7cde0',
    fogDensity: 0.00035,
    heightFogDensity: 0.04,
    wetness: 0.0,
    wind: 1.0,
    nightIntensity: 0.0,
    cloudDensity: 0.68,
    cloudDarkness: 0.28,
    rainOpacity: 0.0,
    skyZenithWater: '#2b67a8',
    skyHorizonWater: '#b9d6ee',
  },
  elbe_fog: {
    sunElevationDeg: 14,
    sunAzimuthDeg: 120,
    turbidity: 8.5,
    rayleigh: 2.0,
    mieCoeff: 0.015,
    mieG: 0.82,
    sunColor: '#ffd9b3',
    sunIntensity: 2.2,
    hemiSky: '#c6d1d8',
    hemiGround: '#595b56',
    hemiIntensity: 0.92,
    fogColor: '#c9d2d8',
    fogDensity: 0.00115,
    heightFogDensity: 1.45,
    wetness: 0.12,
    wind: 0.15,
    nightIntensity: 0.06,
    cloudDensity: 0.55,
    cloudDarkness: 0.15,
    rainOpacity: 0.0,
    skyZenithWater: '#7b92a6',
    skyHorizonWater: '#cbd5dc',
  },
  rain_wet: {
    sunElevationDeg: 24,
    sunAzimuthDeg: 210,
    turbidity: 10.0,
    rayleigh: 2.6,
    mieCoeff: 0.018,
    mieG: 0.78,
    sunColor: '#9fb4c8',
    sunIntensity: 1.55,
    hemiSky: '#68798a',
    hemiGround: '#32363d',
    hemiIntensity: 0.85,
    fogColor: '#5c6975',
    fogDensity: 0.00095,
    heightFogDensity: 0.35,
    wetness: 1.0,
    wind: 0.72,
    nightIntensity: 0.38,
    cloudDensity: 0.92,
    cloudDarkness: 0.65,
    rainOpacity: 0.55,
    skyZenithWater: '#3e4e5e',
    skyHorizonWater: '#6c7c8a',
  },
  night: {
    sunElevationDeg: -4.5,
    sunAzimuthDeg: 270,
    turbidity: 4.0,
    rayleigh: 3.4,
    mieCoeff: 0.006,
    mieG: 0.8,
    sunColor: '#6f8ec9',
    sunIntensity: 0.55,
    hemiSky: '#1b2b4a',
    hemiGround: '#10141c',
    hemiIntensity: 0.48,
    fogColor: '#0e1726',
    fogDensity: 0.00068,
    heightFogDensity: 0.25,
    wetness: 0.18,
    wind: 0.22,
    nightIntensity: 1.0,
    cloudDensity: 0.35,
    cloudDarkness: 0.85,
    rainOpacity: 0.0,
    skyZenithWater: '#091426',
    skyHorizonWater: '#1c2b45',
  },
};

export class WeatherSystem {
  private scene: THREE.Scene;
  private sunLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;
  private sky: Sky;
  private skyScene: THREE.Scene;
  private bakeSky: Sky;
  private pmrem: THREE.PMREMGenerator;
  private envTarget: THREE.WebGLRenderTarget | null = null;
  private activeHdriTex: THREE.DataTexture | null = null;

  private cloudMat: THREE.ShaderMaterial;
  private cloudDome: THREE.Mesh;
  private stars: THREE.Points;
  private rainLines: THREE.LineSegments;
  private rainMat: THREE.ShaderMaterial;
  private streetLightPool: THREE.PointLight[] = [];

  private mode: WeatherMode = 'golden_hour';
  private autoCycle = false;
  private cycleTime = 0; // seconds into full cycle
  private sunDir = new THREE.Vector3();
  private lastBakeTime = -10;
  private envDirty = true;

  constructor(renderer: THREE.WebGLRenderer, scene: THREE.Scene) {
    this.scene = scene;

    // 1. Primary Sun / Moon Directional Light with texel-snapped shadow map
    this.sunLight = new THREE.DirectionalLight('#ffad5c', 3.4);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.near = 2;
    this.sunLight.shadow.camera.far = 320;
    const frustum = 92;
    this.sunLight.shadow.camera.left = -frustum;
    this.sunLight.shadow.camera.right = frustum;
    this.sunLight.shadow.camera.top = frustum;
    this.sunLight.shadow.camera.bottom = -frustum;
    this.sunLight.shadow.bias = -0.00045;
    this.sunLight.shadow.normalBias = 0.035;
    scene.add(this.sunLight);
    scene.add(this.sunLight.target);

    // 2. Hemisphere bounce fill
    this.hemiLight = new THREE.HemisphereLight('#8ca9d4', '#4e392a', 0.85);
    scene.add(this.hemiLight);

    // 3. Fog
    scene.fog = new THREE.FogExp2('#d9a476', 0.00052);

    // 4. Physical Preetham Sky (visible + private PMREM bake scene)
    this.sky = new Sky();
    this.sky.scale.setScalar(8000);
    scene.add(this.sky);

    this.skyScene = new THREE.Scene();
    this.bakeSky = new Sky();
    this.bakeSky.scale.setScalar(1000);
    this.skyScene.add(this.bakeSky);
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.pmrem.compileCubemapShader();

    // 5. Drifting volumetric-style FBM Cloud Dome
    this.cloudMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: SHARED_WORLD_UNIFORMS.uTime,
        uWind: SHARED_WORLD_UNIFORMS.uWindStrength,
        uSunDir: SHARED_WORLD_UNIFORMS.uSunDirection,
        uSunColor: SHARED_WORLD_UNIFORMS.uSunColor,
        uCloudDensity: { value: 0.45 },
        uCloudDarkness: { value: 0.12 },
        uNightIntensity: SHARED_WORLD_UNIFORMS.uNightIntensity,
      },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vDir = normalize(position);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uWind;
        uniform vec3 uSunDir;
        uniform vec3 uSunColor;
        uniform float uCloudDensity;
        uniform float uCloudDarkness;
        uniform float uNightIntensity;
        varying vec3 vDir;

        float hash21(vec2 p) {
          p = fract(p * vec2(127.1, 311.7));
          p += dot(p, p + 45.32);
          return fract(p.x * p.y);
        }
        float noise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
            mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x),
            f.y
          );
        }
        float fbm(vec2 p) {
          float s = 0.0;
          float a = 0.5;
          for (int i = 0; i < 4; i++) {
            s += a * noise(p);
            p = p * 2.04 + vec2(1.7, 9.2);
            a *= 0.5;
          }
          return s;
        }
        void main() {
          if (vDir.y < 0.02) discard;
          vec2 uv = vDir.xz / (vDir.y + 0.14);
          vec2 drift = vec2(uTime * (0.012 + uWind * 0.022), uTime * 0.006);
          float n = fbm(uv * 1.15 + drift);
          float cover = smoothstep(1.0 - uCloudDensity, 1.0 - uCloudDensity + 0.38, n);
          float horizonFade = smoothstep(0.02, 0.22, vDir.y);
          float alpha = cover * horizonFade * 0.85;
          if (alpha < 0.01) discard;

          float sunGlow = pow(max(0.0, dot(normalize(vDir), normalize(uSunDir))), 6.0);
          vec3 litCloud = mix(vec3(0.92, 0.94, 0.98), uSunColor * 1.15, sunGlow * 0.65);
          vec3 stormCloud = vec3(0.24, 0.27, 0.32);
          vec3 nightCloud = vec3(0.08, 0.11, 0.18);
          vec3 col = mix(litCloud, stormCloud, uCloudDarkness);
          col = mix(col, nightCloud, uNightIntensity * 0.85);
          gl_FragColor = vec4(col, alpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      side: THREE.BackSide,
    });
    this.cloudDome = new THREE.Mesh(new THREE.SphereGeometry(3200, 24, 16), this.cloudMat);
    this.cloudDome.frustumCulled = false;
    scene.add(this.cloudDome);

    // 6. Night Starfield
    const starCount = 700;
    const starPos = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(0.15 + Math.random() * 0.85);
      const r = 3000;
      starPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      starPos[i * 3 + 1] = r * Math.cos(phi);
      starPos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
    const starMat = new THREE.PointsMaterial({
      color: '#dce8ff',
      size: 6.5,
      sizeAttenuation: false,
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
    });
    this.stars = new THREE.Points(starGeo, starMat);
    this.stars.frustumCulled = false;
    scene.add(this.stars);

    // 7. GPU Particle Rain Streaks (1,200 streaks wrapped around camera in vertex shader)
    const rainCount = 1200;
    const rainPos = new Float32Array(rainCount * 6);
    for (let i = 0; i < rainCount; i++) {
      const rx = (Math.random() - 0.5) * 44;
      const ry = Math.random() * 26;
      const rz = (Math.random() - 0.5) * 44;
      const len = 0.7 + Math.random() * 0.55;
      rainPos[i * 6] = rx;
      rainPos[i * 6 + 1] = ry;
      rainPos[i * 6 + 2] = rz;
      rainPos[i * 6 + 3] = rx - 0.14;
      rainPos[i * 6 + 4] = ry - len;
      rainPos[i * 6 + 5] = rz - 0.06;
    }
    const rainGeo = new THREE.BufferGeometry();
    rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPos, 3));
    this.rainMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: SHARED_WORLD_UNIFORMS.uTime,
        uOpacity: { value: 0 },
        uPlayerPos: { value: new THREE.Vector3() },
      },
      vertexShader: /* glsl */ `
        uniform float uTime;
        uniform vec3 uPlayerPos;
        void main() {
          vec3 p = position;
          p.y = mod(p.y - uTime * 28.0, 26.0) - 3.0;
          vec3 worldP = p + vec3(uPlayerPos.x, uPlayerPos.y + 4.0, uPlayerPos.z);
          gl_Position = projectionMatrix * viewMatrix * vec4(worldP, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uOpacity;
        void main() {
          if (uOpacity <= 0.01) discard;
          gl_FragColor = vec4(0.75, 0.84, 0.94, uOpacity * 0.45);
        }
      `,
      transparent: true,
      depthWrite: false,
    });
    this.rainLines = new THREE.LineSegments(rainGeo, this.rainMat);
    this.rainLines.frustumCulled = false;
    this.rainLines.visible = false;
    scene.add(this.rainLines);

    // 8. Dynamic Streetlamp PointLight Pool (4 pooled lights nearest to player at night)
    for (let i = 0; i < 4; i++) {
      const pl = new THREE.PointLight('#ffbe70', 0, 28, 1.6);
      scene.add(pl);
      this.streetLightPool.push(pl);
    }

    this.applyPreset(PRESETS.golden_hour);
  }

  setShadowResolution(size: number): void {
    if (this.sunLight.shadow.mapSize.width !== size) {
      this.sunLight.shadow.mapSize.set(size, size);
      this.sunLight.shadow.map?.dispose();
      this.sunLight.shadow.map = null;
    }
  }

  setMode(mode: WeatherMode, postProcess?: PostProcessPipeline, water?: ElbeWaterSystem): void {
    this.mode = mode;
    this.applyPreset(PRESETS[mode], water);
    postProcess?.applyWeatherGrading(mode);
    this.envDirty = true;
  }

  getMode(): WeatherMode {
    return this.mode;
  }

  setAutoCycle(enabled: boolean): void {
    this.autoCycle = enabled;
  }

  isAutoCycle(): boolean {
    return this.autoCycle;
  }

  private applyPreset(p: WeatherPresetParams, water?: ElbeWaterSystem): void {
    const phi = THREE.MathUtils.degToRad(90 - p.sunElevationDeg);
    const theta = THREE.MathUtils.degToRad(p.sunAzimuthDeg);
    this.sunDir.setFromSphericalCoords(1, phi, theta).normalize();

    SHARED_WORLD_UNIFORMS.uSunDirection.value.copy(this.sunDir);
    SHARED_WORLD_UNIFORMS.uSunColor.value.set(p.sunColor);
    SHARED_WORLD_UNIFORMS.uNightIntensity.value = p.nightIntensity;
    SHARED_WORLD_UNIFORMS.uWetness.value = p.wetness;
    SHARED_WORLD_UNIFORMS.uWindStrength.value = p.wind;
    SHARED_WORLD_UNIFORMS.uFogHeightDensity.value = p.heightFogDensity;
    SHARED_WORLD_UNIFORMS.uFogColor.value.set(p.fogColor);

    this.sunLight.color.set(p.sunColor);
    this.sunLight.intensity = p.sunIntensity;
    this.hemiLight.color.set(p.hemiSky);
    this.hemiLight.groundColor.set(p.hemiGround);
    this.hemiLight.intensity = p.hemiIntensity;

    const fog = this.scene.fog as THREE.FogExp2;
    fog.color.set(p.fogColor);
    fog.density = p.fogDensity;

    for (const skyObj of [this.sky, this.bakeSky]) {
      const u = skyObj.material.uniforms;
      u.turbidity.value = p.turbidity;
      u.rayleigh.value = p.rayleigh;
      u.mieCoefficient.value = p.mieCoeff;
      u.mieDirectionalG.value = p.mieG;
      u.sunPosition.value.copy(this.sunDir);
    }

    this.cloudMat.uniforms.uCloudDensity.value = p.cloudDensity;
    this.cloudMat.uniforms.uCloudDarkness.value = p.cloudDarkness;
    (this.stars.material as THREE.PointsMaterial).opacity = p.nightIntensity * 0.9;

    this.rainMat.uniforms.uOpacity.value = p.rainOpacity;
    this.rainLines.visible = p.rainOpacity > 0.02;

    if (water) {
      water.material.uniforms.uSkyZenith.value.set(p.skyZenithWater);
      water.material.uniforms.uSkyHorizon.value.set(p.skyHorizonWater);
    }
  }

  setHdriEnvironment(hdri: THREE.DataTexture | null): void {
    this.activeHdriTex = hdri;
    this.envDirty = true;
  }

  private rebakeEnvironment(): void {
    const newEnv =
      !this.autoCycle && this.activeHdriTex
        ? this.pmrem.fromEquirectangular(this.activeHdriTex)
        : this.pmrem.fromScene(this.skyScene, 0.04);
    this.envTarget?.dispose();
    this.envTarget = newEnv;
    this.scene.environment = newEnv.texture;
    this.scene.environmentIntensity = this.mode === 'night' ? 0.58 : 0.92;
  }

  update(
    dt: number,
    elapsed: number,
    playerX: number,
    playerY: number,
    playerZ: number,
    lampPositions: readonly THREE.Vector3[],
    water?: ElbeWaterSystem,
  ): void {
    SHARED_WORLD_UNIFORMS.uTime.value = elapsed;

    // Optional continuous day-night cycle
    if (this.autoCycle) {
      this.cycleTime = (this.cycleTime + dt) % 90;
      const angle = (this.cycleTime / 90) * Math.PI * 2;
      const elevDeg = Math.sin(angle) * 42 + 10; // -32 .. +52 deg
      const azimDeg = 180 + (this.cycleTime / 90) * 160;
      const nightFactor = Math.max(0, Math.min(1, (-elevDeg + 6) / 14));
      const goldenFactor = Math.max(0, 1 - Math.abs(elevDeg - 8) / 14);

      const phi = THREE.MathUtils.degToRad(90 - elevDeg);
      const theta = THREE.MathUtils.degToRad(azimDeg);
      this.sunDir.setFromSphericalCoords(1, phi, theta).normalize();

      SHARED_WORLD_UNIFORMS.uSunDirection.value.copy(this.sunDir);
      SHARED_WORLD_UNIFORMS.uNightIntensity.value = nightFactor;
      this.sky.material.uniforms.sunPosition.value.copy(this.sunDir);
      this.bakeSky.material.uniforms.sunPosition.value.copy(this.sunDir);
      (this.stars.material as THREE.PointsMaterial).opacity = nightFactor * 0.9;

      this.sunLight.intensity = THREE.MathUtils.lerp(3.6, 0.55, nightFactor);
      this.sunLight.color.lerpColors(
        new THREE.Color('#fff0d4'),
        new THREE.Color('#ff9d4c'),
        goldenFactor,
      );
      if (nightFactor > 0.6) this.sunLight.color.set('#6d8dc9');
      SHARED_WORLD_UNIFORMS.uSunColor.value.copy(this.sunLight.color);

      if (water) {
        water.material.uniforms.uSkyHorizon.value.lerpColors(
          new THREE.Color('#e2aa73'),
          new THREE.Color('#1c2b45'),
          nightFactor,
        );
      }

      if (elapsed - this.lastBakeTime > 3.5) {
        this.envDirty = true;
      }
    }

    if (this.envDirty) {
      this.rebakeEnvironment();
      this.lastBakeTime = elapsed;
      this.envDirty = false;
    }

    // Texel-snapped moving shadow box centered around player
    const snap = 1.5;
    const sx = Math.round(playerX / snap) * snap;
    const sz = Math.round(playerZ / snap) * snap;
    this.sunLight.target.position.set(sx, playerY, sz);
    const lightDist = 140;
    this.sunLight.position.set(
      sx + this.sunDir.x * lightDist,
      playerY + Math.max(22, this.sunDir.y * lightDist),
      sz + this.sunDir.z * lightDist,
    );

    // Center sky & cloud domes on player
    this.sky.position.set(playerX, 0, playerZ);
    this.cloudDome.position.set(playerX, 0, playerZ);
    this.stars.position.set(playerX, 0, playerZ);
    this.rainMat.uniforms.uPlayerPos.value.set(playerX, playerY, playerZ);

    // Update dynamic night streetlamp point-light pool (4 closest lamps)
    const nightAmt = SHARED_WORLD_UNIFORMS.uNightIntensity.value;
    if (nightAmt > 0.25 && lampPositions.length > 0) {
      const closest: { idx: number; d2: number }[] = [];
      for (let i = 0; i < lampPositions.length; i++) {
        const lp = lampPositions[i];
        const d2 = (lp.x - playerX) * (lp.x - playerX) + (lp.z - playerZ) * (lp.z - playerZ);
        if (d2 < 52 * 52) {
          closest.push({ idx: i, d2 });
        }
      }
      closest.sort((a, b) => a.d2 - b.d2);
      for (let slot = 0; slot < this.streetLightPool.length; slot++) {
        const light = this.streetLightPool[slot];
        if (slot < closest.length) {
          const lp = lampPositions[closest[slot].idx];
          light.position.set(lp.x, lp.y - 0.3, lp.z);
          light.intensity = nightAmt * 20;
        } else {
          light.intensity = 0;
        }
      }
    } else {
      for (const l of this.streetLightPool) l.intensity = 0;
    }
  }

  dispose(): void {
    this.envTarget?.dispose();
    this.pmrem.dispose();
    this.cloudDome.geometry.dispose();
    this.cloudMat.dispose();
    this.stars.geometry.dispose();
    (this.stars.material as THREE.Material).dispose();
    this.rainLines.geometry.dispose();
    this.rainMat.dispose();
  }
}
