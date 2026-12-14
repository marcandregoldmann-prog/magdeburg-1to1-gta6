import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { WorldData } from './WorldData';
import { SHARED_WORLD_UNIFORMS } from './SharedShaderUniforms';

export interface ElbeWaterSystem {
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
  dispose: () => void;
}

export function createElbeWater(worldData: WorldData): ElbeWaterSystem {
  const geometries: THREE.BufferGeometry[] = [];

  for (const wp of worldData.data.waterPolygons) {
    if (wp.outer.length < 3) continue;
    const shape = new THREE.Shape();
    shape.moveTo(wp.outer[0][0], -wp.outer[0][1]);
    for (let i = 1; i < wp.outer.length; i++) {
      shape.lineTo(wp.outer[i][0], -wp.outer[i][1]);
    }
    shape.closePath();

    for (const hole of wp.holes || []) {
      if (hole.length < 3) continue;
      const path = new THREE.Path();
      path.moveTo(hole[0][0], -hole[0][1]);
      for (let i = 1; i < hole.length; i++) {
        path.lineTo(hole[i][0], -hole[i][1]);
      }
      path.closePath();
      shape.holes.push(path);
    }

    const g = new THREE.ShapeGeometry(shape, 1);
    g.rotateX(-Math.PI / 2);
    geometries.push(g);
  }

  // Fallback river plane if polygon list were ever empty
  if (geometries.length === 0) {
    const fallback = new THREE.PlaneGeometry(180, 4000);
    fallback.rotateX(-Math.PI / 2);
    fallback.translate(380, 0, 0);
    geometries.push(fallback);
  }

  const merged = mergeGeometries(geometries, false);
  for (const g of geometries) g.dispose();

  const material = new THREE.ShaderMaterial({
    uniforms: {
      uTime: SHARED_WORLD_UNIFORMS.uTime,
      uSunDirection: SHARED_WORLD_UNIFORMS.uSunDirection,
      uSunColor: SHARED_WORLD_UNIFORMS.uSunColor,
      uNightIntensity: SHARED_WORLD_UNIFORMS.uNightIntensity,
      uFogHeightDensity: SHARED_WORLD_UNIFORMS.uFogHeightDensity,
      uFogHeightBase: SHARED_WORLD_UNIFORMS.uFogHeightBase,
      uFogHeightFalloff: SHARED_WORLD_UNIFORMS.uFogHeightFalloff,
      uFogColor: SHARED_WORLD_UNIFORMS.uFogColor,
      uSkyZenith: { value: new THREE.Color('#274a7a') },
      uSkyHorizon: { value: new THREE.Color('#e8a363') },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        // Subtle animated Elbe swell
        wp.y += sin(wp.x * 0.18 + uTime * 1.4) * 0.045 + cos(wp.z * 0.14 + uTime * 1.1) * 0.045;
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uSunDirection;
      uniform vec3 uSunColor;
      uniform float uNightIntensity;
      uniform float uFogHeightDensity;
      uniform float uFogHeightBase;
      uniform float uFogHeightFalloff;
      uniform vec3 uFogColor;
      uniform vec3 uSkyZenith;
      uniform vec3 uSkyHorizon;
      varying vec3 vWorldPos;

      float hash21(vec2 p) {
        p = fract(p * vec2(127.1, 311.7));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      float noise2(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float a = hash21(i);
        float b = hash21(i + vec2(1.0, 0.0));
        float c = hash21(i + vec2(0.0, 1.0));
        float d = hash21(i + vec2(1.0, 1.0));
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
      }

      float fbmWater(vec2 p) {
        float v = 0.0;
        float amp = 0.5;
        for (int i = 0; i < 3; i++) {
          v += amp * noise2(p);
          p *= 2.07;
          amp *= 0.5;
        }
        return v;
      }

      void main() {
        // Real Elbe river flows South -> North (-Z)
        vec2 uv1 = vWorldPos.xz * 0.095 + vec2(0.0, uTime * 0.42);
        vec2 uv2 = vWorldPos.xz * 0.21 + vec2(uTime * 0.14, uTime * 0.72);

        float eps = 0.18;
        float h0 = fbmWater(uv1) * 0.65 + fbmWater(uv2) * 0.35;
        float hx = fbmWater(uv1 + vec2(eps, 0.0)) * 0.65 + fbmWater(uv2 + vec2(eps, 0.0)) * 0.35;
        float hz = fbmWater(uv1 + vec2(0.0, eps)) * 0.65 + fbmWater(uv2 + vec2(0.0, eps)) * 0.35;

        vec3 N = normalize(vec3((h0 - hx) * 1.45, 1.0, (h0 - hz) * 1.45));
        vec3 V = normalize(cameraPosition - vWorldPos);
        vec3 L = normalize(uSunDirection);

        float ndotv = clamp(dot(N, V), 0.0, 1.0);
        float fresnel = 0.03 + 0.97 * pow(1.0 - ndotv, 4.2);

        vec3 reflDir = reflect(-V, N);
        float skyGrad = clamp(reflDir.y * 1.8, 0.0, 1.0);
        vec3 reflCol = mix(uSkyHorizon, uSkyZenith, skyGrad);

        // Specular sunlight path on river ripples
        vec3 H = normalize(L + V);
        float spec = pow(max(0.0, dot(N, H)), 140.0) * 2.2;
        float broadSpec = pow(max(0.0, dot(N, H)), 24.0) * 0.28;
        vec3 sunGlint = uSunColor * (spec + broadSpec) * (1.0 - uNightIntensity * 0.8);

        // Authentic Central European Elbe river hue (deep olive-slate-teal)
        vec3 deepWater = mix(vec3(0.045, 0.085, 0.095), vec3(0.015, 0.025, 0.045), uNightIntensity);
        vec3 shallowWater = mix(vec3(0.085, 0.135, 0.13), vec3(0.02, 0.035, 0.055), uNightIntensity);
        vec3 bodyCol = mix(deepWater, shallowWater, h0 * 0.6);

        // Night bridge & city golden shimmer reflection
        float cityShimmer = pow(max(0.0, h0), 2.2) * uNightIntensity * 0.35;
        vec3 nightGlow = vec3(1.0, 0.72, 0.35) * cityShimmer;

        vec3 col = mix(bodyCol, reflCol, fresnel * 0.85) + sunGlint + nightGlow;

        // Atmospheric distance + Elbe height fog
        float dist = length(cameraPosition - vWorldPos);
        float baseFog = 1.0 - exp(-dist * 0.00085);
        float heightFog = uFogHeightDensity > 0.001
          ? clamp(exp(-max(0.0, vWorldPos.y - uFogHeightBase) * uFogHeightFalloff) * (1.0 - exp(-dist * 0.0042 * uFogHeightDensity)) * 1.2, 0.0, 0.94)
          : 0.0;
        col = mix(col, uFogColor, clamp(max(baseFog * 0.65, heightFog), 0.0, 0.94));

        gl_FragColor = vec4(col, 1.0);
      }
    `,
    transparent: false,
  });

  const mesh = new THREE.Mesh(merged, material);
  mesh.position.y = 0.0;
  mesh.receiveShadow = true;
  mesh.name = 'ElbeWater';

  return {
    mesh,
    material,
    dispose: () => {
      merged.dispose();
      material.dispose();
    },
  };
}
