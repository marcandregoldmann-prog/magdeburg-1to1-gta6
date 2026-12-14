import * as THREE from 'three';
import type { FacadeAtlasSet } from './ProceduralTextures';
import { SHARED_WORLD_UNIFORMS } from './SharedShaderUniforms';

/**
 * Creates a PBR building facade material enhanced with:
 * - Tangent-space Parallax Interior Mapping (Forza / three-fenestra technique)
 * - Hardware-mipmapped seamless UV tiling + sandstone ground-floor plinth shading
 * - Nighttime warm room illumination across ~65% of occupied windows
 * - Distance-based LOD fade to crisp reflective glazing beyond 120m
 * - World-space height-based Elbe river fog
 */
export function createFacadeInteriorMaterial(
  _tag: string,
  atlas: FacadeAtlasSet,
  roomAtlas: THREE.CanvasTexture,
): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    map: atlas.map,
    normalMap: atlas.normalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughnessMap: atlas.roughnessMap,
    roughness: 0.92,
    metalness: 0.08,
    vertexColors: true,
  });

  mat.customProgramCacheKey = () => 'md_facade_interior_v2';

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWindowMask = { value: atlas.windowMask };
    shader.uniforms.uRoomAtlas = { value: roomAtlas };
    shader.uniforms.uNightIntensity = SHARED_WORLD_UNIFORMS.uNightIntensity;
    shader.uniforms.uFogHeightDensity = SHARED_WORLD_UNIFORMS.uFogHeightDensity;
    shader.uniforms.uFogHeightBase = SHARED_WORLD_UNIFORMS.uFogHeightBase;
    shader.uniforms.uFogHeightFalloff = SHARED_WORLD_UNIFORMS.uFogHeightFalloff;
    shader.uniforms.uFogColor = SHARED_WORLD_UNIFORMS.uFogColor;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vMdWorldPos;
varying vec3 vMdWorldNormal;
varying vec2 vMdWallUv;`,
      )
      .replace(
        '#include <uv_vertex>',
        `#include <uv_vertex>
vMdWallUv = uv;`,
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
{
  vec4 wp = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
    wp = instanceMatrix * wp;
  #endif
  wp = modelMatrix * wp;
  vMdWorldPos = wp.xyz;
  vMdWorldNormal = normalize(mat3(modelMatrix) * objectNormal);
}`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform sampler2D uWindowMask;
uniform sampler2D uRoomAtlas;
uniform float uNightIntensity;
uniform float uFogHeightDensity;
uniform float uFogHeightBase;
uniform float uFogHeightFalloff;
uniform vec3 uFogColor;
varying vec3 vMdWorldPos;
varying vec3 vMdWorldNormal;
varying vec2 vMdWallUv;

float mdRoomHash(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}`,
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
// Ground floor rusticated sandstone plinth band (uv.y < 0.25 = bottom 3.2m)
float mdGroundFloorMask = 1.0 - smoothstep(0.22, 0.26, vMdWallUv.y);
float mdWinMask = texture2D(uWindowMask, vMapUv).r;
vec3 mdPlinthTint = vec3(0.74, 0.69, 0.61);
diffuseColor.rgb = mix(diffuseColor.rgb, mdPlinthTint * (0.88 + 0.12 * sin(vMdWallUv.y * 95.0)), mdGroundFloorMask * (1.0 - mdWinMask) * 0.72);

vec3 mdRoomEmit = vec3(0.0);

if (mdWinMask > 0.35) {
  vec2 cellCoord = floor(vMdWallUv * 4.0);
  vec2 cellUv = fract(vMdWallUv * 4.0);
  float seedVal = mdRoomHash(cellCoord + floor(vMdWorldPos.xz * 0.04));

  float camDist = length(cameraPosition - vMdWorldPos);
  float lodAlpha = 1.0 - smoothstep(85.0, 145.0, camDist);

  vec3 N = normalize(vMdWorldNormal);
  vec3 U = abs(N.y) < 0.9 ? normalize(cross(vec3(0.0, 1.0, 0.0), N)) : vec3(1.0, 0.0, 0.0);
  vec3 V = cross(N, U);
  vec3 viewDirW = normalize(vMdWorldPos - cameraPosition);

  float vz = min(-0.08, dot(viewDirW, N));
  vec3 rDir = vec3(dot(viewDirW, U), dot(viewDirW, V), vz);

  // Tangent-space ray intersection with interior room box [-1..1]^2 x [-1.35..0]
  vec3 p = vec3(cellUv * 2.0 - 1.0, 0.0);
  float tx = ((rDir.x > 0.0 ? 1.0 : -1.0) - p.x) / (abs(rDir.x) > 1e-4 ? rDir.x : 1e-4);
  float ty = ((rDir.y > 0.0 ? 1.0 : -1.0) - p.y) / (abs(rDir.y) > 1e-4 ? rDir.y : 1e-4);
  float tz = (-1.35 - p.z) / rDir.z;
  float tHit = min(max(0.0, tx), min(max(0.0, ty), max(0.0, tz)));
  vec3 hitPos = p + rDir * tHit;

  float tileIdx = floor(seedVal * 16.0);
  float txTile = mod(tileIdx, 4.0);
  float tyTile = floor(tileIdx / 4.0);
  vec2 localRoomUv = clamp(hitPos.xy * 0.48 + 0.5, 0.04, 0.96);
  vec2 atlasUv = (vec2(txTile, tyTile) + localRoomUv) * 0.25;

  vec3 roomCol = texture2D(uRoomAtlas, atlasUv).rgb;
  float depthShade = mix(0.62, 1.0, clamp(1.0 + hitPos.z * 0.42, 0.35, 1.0));
  roomCol *= depthShade;

  float ndotv = clamp(dot(-viewDirW, N), 0.0, 1.0);
  float fresnel = pow(1.0 - ndotv, 3.5);
  vec3 glassCol = mix(roomCol, vec3(0.28, 0.36, 0.46), mix(0.30, 0.85, fresnel));
  glassCol = mix(vec3(0.14, 0.19, 0.25), glassCol, lodAlpha);

  diffuseColor.rgb = mix(diffuseColor.rgb, glassCol, mdWinMask);

  float isLit = step(0.34, fract(seedVal * 13.37));
  float warmPhase = fract(seedVal * 29.1);
  vec3 litTint = mix(vec3(1.0, 0.78, 0.44), vec3(1.0, 0.92, 0.76), warmPhase);
  mdRoomEmit = roomCol * litTint * isLit * uNightIntensity * 1.9 * mdWinMask;
}
`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
roughnessFactor = mix(roughnessFactor, 0.06, mdWinMask);`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
totalEmissiveRadiance += mdRoomEmit;`,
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

  return mat;
}
