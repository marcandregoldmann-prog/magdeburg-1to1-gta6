import * as THREE from 'three';

export const SHARED_WORLD_UNIFORMS = {
  uTime: { value: 0 },
  uNightIntensity: { value: 0.08 }, // 0 = day, 1 = full night
  uWetness: { value: 0.0 }, // 0 = dry, 1 = wet puddles
  uWindStrength: { value: 0.25 },
  uFogHeightDensity: { value: 0.0 }, // dense over Elbe during morning fog
  uFogHeightBase: { value: 3.5 },
  uFogHeightFalloff: { value: 0.14 },
  uFogColor: { value: new THREE.Color('#c8baa8') },
  uSunDirection: { value: new THREE.Vector3(-0.7, 0.24, 0.65).normalize() },
  uSunColor: { value: new THREE.Color('#ffbe73') },
};

/**
 * Patches any MeshStandardMaterial / MeshPhysicalMaterial with:
 * - World-space height-based Elbe river fog (inside #include <fog_fragment>)
 * - Optional dynamic wet asphalt puddles (lowers roughness in procedural puddle patches)
 */
export function patchWorldMaterial(
  material: THREE.MeshStandardMaterial,
  options: { wettable?: boolean; windSway?: number; keyTag?: string } = {},
): THREE.MeshStandardMaterial {
  const wettable = Boolean(options.wettable);
  const hasWind = (options.windSway ?? 0) > 0;

  material.customProgramCacheKey = () =>
    `md_world_${wettable ? 'w' : 'd'}_${hasWind ? 'wind' : 'still'}`;

  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = SHARED_WORLD_UNIFORMS.uTime;
    shader.uniforms.uWetness = SHARED_WORLD_UNIFORMS.uWetness;
    shader.uniforms.uWindStrength = SHARED_WORLD_UNIFORMS.uWindStrength;
    shader.uniforms.uFogHeightDensity = SHARED_WORLD_UNIFORMS.uFogHeightDensity;
    shader.uniforms.uFogHeightBase = SHARED_WORLD_UNIFORMS.uFogHeightBase;
    shader.uniforms.uFogHeightFalloff = SHARED_WORLD_UNIFORMS.uFogHeightFalloff;
    shader.uniforms.uFogColor = SHARED_WORLD_UNIFORMS.uFogColor;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uTime;
uniform float uWindStrength;
varying vec3 vMdWorldPos;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
${
  hasWind
    ? `
  float swayPhase = position.y * 0.45 + uTime * (1.8 + uWindStrength * 2.2);
  #ifdef USE_INSTANCING
    vec4 instOrigin = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
    swayPhase += instOrigin.x * 0.13 + instOrigin.z * 0.17;
  #endif
  float heightMask = clamp((position.y - 1.2) * 0.16, 0.0, 1.2);
  transformed.x += sin(swayPhase) * heightMask * uWindStrength * 0.850;
  transformed.z += cos(swayPhase * 0.83) * heightMask * uWindStrength * 0.638;
`
    : ''
}`,
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
{
  vec4 mdWp = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
    mdWp = instanceMatrix * mdWp;
  #endif
  mdWp = modelMatrix * mdWp;
  vMdWorldPos = mdWp.xyz;
}`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uWetness;
uniform float uFogHeightDensity;
uniform float uFogHeightBase;
uniform float uFogHeightFalloff;
uniform vec3 uFogColor;
varying vec3 vMdWorldPos;
float mdHash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float mdNoise2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = mdHash21(i);
  float b = mdHash21(i + vec2(1.0, 0.0));
  float c = mdHash21(i + vec2(0.0, 1.0));
  float d = mdHash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
${
  wettable
    ? `
if (uWetness > 0.01) {
  float n1 = mdNoise2(vMdWorldPos.xz * 0.12);
  float n2 = mdNoise2(vMdWorldPos.xz * 0.37 + 11.4);
  float puddle = smoothstep(0.46, 0.68, n1 * 0.65 + n2 * 0.35);
  float targetRough = mix(0.32, 0.045, puddle);
  roughnessFactor = mix(roughnessFactor, targetRough, uWetness);
  diffuseColor.rgb *= mix(1.0, mix(0.68, 0.56, puddle), uWetness);
}
`
    : ''
}`,
      )
      .replace(
        '#include <fog_fragment>',
        `#include <fog_fragment>
if (uFogHeightDensity > 0.001) {
  float viewDist = length(cameraPosition - vMdWorldPos);
  float hAbove = max(0.0, vMdWorldPos.y - uFogHeightBase);
  float heightAtten = exp(-hAbove * uFogHeightFalloff);
  float distFactor = 1.0 - exp(-viewDist * 0.0042 * uFogHeightDensity);
  float hFog = clamp(heightAtten * distFactor * 1.15, 0.0, 0.92);
  gl_FragColor.rgb = mix(gl_FragColor.rgb, uFogColor, hFog);
}`,
      );
  };

  return material;
}
