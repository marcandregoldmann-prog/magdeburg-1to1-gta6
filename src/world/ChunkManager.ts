import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { AssetManager } from '../engine/AssetManager';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import { createFacadeInteriorMaterial } from './InteriorMappingMaterial';
import type { ProceduralTexturePack } from './ProceduralTextures';
import { patchWorldMaterial, SHARED_WORLD_UNIFORMS } from './SharedShaderUniforms';
import type { BuildingFootprint, ParkPolygon, RoadPolyline, TramPolyline, WorldData } from './WorldData';

const CHUNK_SIZE = 250;
const VISUAL_RADIUS = 3; // 7x7 chunks (~1.75km diameter around player)
const PHYSICS_RADIUS = 1; // 3x3 chunks (750m around player)

interface ChunkVisualData {
  key: string;
  cx: number;
  cz: number;
  group: THREE.Group;
  geometries: THREE.BufferGeometry[];
  lampPositions: THREE.Vector3[];
}

interface ChunkBucket {
  buildings: BuildingFootprint[];
  roads: RoadPolyline[];
  trams: TramPolyline[];
  parks: ParkPolygon[];
  trees: [number, number][];
  signals: [number, number][];
}

// Authentic Magdeburg district facade tints
const DISTRICT_TINTS: Record<string, string[]> = {
  hasselbach: ['#efd7aa', '#dfb589', '#e5c1a3', '#f2e8d4', '#d8cfbe', '#cc8e73'],
  stadtfeld: ['#ead4ad', '#e3c499', '#eddcc5', '#d7c3aa', '#d1997c', '#c8cfbc'],
  altstadt: ['#ece5d8', '#dfd7c8', '#d5cdc0', '#e8d8bd', '#c9d1d6', '#e3cbb5'],
  buckau: ['#b86e5c', '#a35b4c', '#985e53', '#c48f78', '#8d5649', '#b58d78'],
  rotehorn: ['#e8decb', '#d9cbb3', '#c8d2bc', '#e2c9a6'],
  cracau: ['#eae0cf', '#dfd0b8', '#d4c3aa', '#c9d2c0'],
};

function hashInt(n: number): number {
  let x = (n ^ 61) ^ (n >>> 16);
  x = x + (x << 3);
  x = x ^ (x >>> 4);
  x = Math.imul(x, 0x27d4eb2d);
  x = x ^ (x >>> 15);
  return (x >>> 0) / 4294967296;
}

function buildWallAndRoofGeometries(
  b: BuildingFootprint,
  worldData: WorldData,
): { wall: THREE.BufferGeometry; roof: THREE.BufferGeometry; isFlat: boolean } | null {
  const pts = b.pts;
  if (pts.length < 3) return null;

  // Base Y synced to terrain height (with minimum skirt -1.8m so hillside foundations never float)
  const terrainY = worldData.getGroundHeight(b.cx, b.cz);
  const topY = terrainY + b.height;
  const minY = terrainY - 2.2;
  const hTotal = topY - minY;
  if (hTotal <= 1.0) return null;

  // Choose harmonious Magdeburg tint
  const seed = Math.abs(Math.round(b.cx * 13 + b.cz * 37));
  const palette = DISTRICT_TINTS[b.district] || DISTRICT_TINTS.altstadt;
  const tintHex = b.color && /^#[0-9a-fA-F]{6}$/.test(b.color) ? b.color : palette[seed % palette.length];
  const col = new THREE.Color(tintHex);

  // Build wall quads
  const pos: number[] = [];
  const norm: number[] = [];
  const uv: number[] = [];
  const colors: number[] = [];

  let perim = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x0, z0] = pts[i];
    const [x1, z1] = pts[(i + 1) % pts.length];
    const ex = x1 - x0;
    const ez = z1 - z0;
    const len = Math.hypot(ex, ez);
    if (len < 0.15) continue;

    // Outward normal for CCW XZ polygon
    const nx = ez / len;
    const nz = -ex / len;

    const u0 = perim / 12.0;
    const u1 = (perim + len) / 12.0;
    perim += len;

    const vBot = 0.0;
    const vTop = b.height / 12.8;

    // Two triangles (CCW from outside)
    pos.push(
      x0, minY, z0,
      x1, minY, z1,
      x1, topY, z1,
      x0, minY, z0,
      x1, topY, z1,
      x0, topY, z0,
    );

    for (let k = 0; k < 6; k++) {
      norm.push(nx, 0, nz);
      colors.push(col.r, col.g, col.b);
    }

    uv.push(
      u0, vBot,
      u1, vBot,
      u1, vTop,
      u0, vBot,
      u1, vTop,
      u0, vTop,
    );
  }

  if (pos.length === 0) return null;
  const wall = new THREE.BufferGeometry();
  wall.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  wall.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
  wall.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  wall.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));

  // Build Roof geometry
  const rPos: number[] = [];
  const rUv: number[] = [];
  const rCol: number[] = [];

  const isFlat = b.roof === 'flat' || b.area > 1800;
  const roofColor = isFlat
    ? new THREE.Color('#4d5156')
    : b.district === 'altstadt' && seed % 3 === 0
      ? new THREE.Color('#474c52') // Slate roof
      : new THREE.Color(seed % 2 === 0 ? '#934836' : '#803d2e'); // Classic Magdeburg terracotta clay tile

  // Triangulate roof polygon
  const shapePts = pts.map(([x, z]) => new THREE.Vector2(x, -z));
  const tris = THREE.ShapeUtils.triangulateShape(shapePts, []);

  if (isFlat) {
    // Slightly raised parapet / bitumen roof cap
    for (const [a, c, d] of tris) {
      const pA = pts[a];
      const pB = pts[c];
      const pC = pts[d];
      rPos.push(pA[0], topY, pA[1], pB[0], topY, pB[1], pC[0], topY, pC[1]);
      rUv.push(pA[0] * 0.1, pA[1] * 0.1, pB[0] * 0.1, pB[1] * 0.1, pC[0] * 0.1, pC[1] * 0.1);
      for (let k = 0; k < 3; k++) rCol.push(roofColor.r, roofColor.g, roofColor.b);
    }
  } else {
    // Authentic pitched / mansard skirt + raised ridge cap
    const insetFactor = b.roof === 'mansard' ? 0.34 : 0.62;
    const roofPeakH = b.roof === 'mansard' ? Math.min(3.4, Math.sqrt(b.area) * 0.22) : Math.min(4.4, Math.sqrt(b.area) * 0.28);
    const peakY = topY + roofPeakH;
    const innerPts: [number, number][] = pts.map(([x, z]) => [
      x + (b.cx - x) * insetFactor,
      z + (b.cz - z) * insetFactor,
    ]);

    // Sloped perimeter roof faces with eaves overhang
    for (let i = 0; i < pts.length; i++) {
      const next = (i + 1) % pts.length;
      const o0x = pts[i][0] + (pts[i][0] - b.cx) * 0.03;
      const o0z = pts[i][1] + (pts[i][1] - b.cz) * 0.03;
      const o1x = pts[next][0] + (pts[next][0] - b.cx) * 0.03;
      const o1z = pts[next][1] + (pts[next][1] - b.cz) * 0.03;
      const i0x = innerPts[i][0];
      const i0z = innerPts[i][1];
      const i1x = innerPts[next][0];
      const i1z = innerPts[next][1];

      rPos.push(
        o0x, topY - 0.05, o0z,
        o1x, topY - 0.05, o1z,
        i1x, peakY, i1z,
        o0x, topY - 0.05, o0z,
        i1x, peakY, i1z,
        i0x, peakY, i0z,
      );
      rUv.push(0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1);
      for (let k = 0; k < 6; k++) rCol.push(roofColor.r, roofColor.g, roofColor.b);
    }

    // Top flat cap on mansard/hipped deck
    for (const [a, c, d] of tris) {
      const pA = innerPts[a];
      const pB = innerPts[c];
      const pC = innerPts[d];
      rPos.push(pA[0], peakY, pA[1], pB[0], peakY, pB[1], pC[0], peakY, pC[1]);
      rUv.push(pA[0] * 0.1, pA[1] * 0.1, pB[0] * 0.1, pB[1] * 0.1, pC[0] * 0.1, pC[1] * 0.1);
      for (let k = 0; k < 3; k++) rCol.push(roofColor.r * 0.85, roofColor.g * 0.85, roofColor.b * 0.85);
    }
  }

  const roof = new THREE.BufferGeometry();
  roof.setAttribute('position', new THREE.Float32BufferAttribute(rPos, 3));
  roof.setAttribute('uv', new THREE.Float32BufferAttribute(rUv, 2));
  roof.setAttribute('color', new THREE.Float32BufferAttribute(rCol, 3));
  roof.computeVertexNormals();

  return { wall, roof, isFlat };
}

function buildRibbonGeometry(
  pts: [number, number][],
  halfWidth: number,
  yOffset: number,
  worldData: WorldData,
  uvRepeatLen: number,
  tintHex: string,
): THREE.BufferGeometry | null {
  if (pts.length < 2) return null;
  const col = new THREE.Color(tintHex);
  const pos: number[] = [];
  const norm: number[] = [];
  const uv: number[] = [];
  const colors: number[] = [];

  let distAcc = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const [x0, z0] = pts[i];
    const [x1, z1] = pts[i + 1];
    const dx = x1 - x0;
    const dz = z1 - z0;
    const segLen = Math.hypot(dx, dz);
    if (segLen < 0.25) continue;

    const nx = -dz / segLen;
    const nz = dx / segLen;

    const y0 = worldData.getGroundHeight(x0, z0) + yOffset;
    const y1 = worldData.getGroundHeight(x1, z1) + yOffset;

    const lx0 = x0 + nx * halfWidth;
    const lz0 = z0 + nz * halfWidth;
    const rx0 = x0 - nx * halfWidth;
    const rz0 = z0 - nz * halfWidth;

    const lx1 = x1 + nx * halfWidth;
    const lz1 = z1 + nz * halfWidth;
    const rx1 = x1 - nx * halfWidth;
    const rz1 = z1 - nz * halfWidth;

    const v0 = distAcc / uvRepeatLen;
    const v1 = (distAcc + segLen) / uvRepeatLen;
    distAcc += segLen;

    pos.push(
      lx0, y0, lz0,
      rx0, y0, rz0,
      rx1, y1, rz1,
      lx0, y0, lz0,
      rx1, y1, rz1,
      lx1, y1, lz1,
    );

    for (let k = 0; k < 6; k++) {
      norm.push(0, 1, 0);
      colors.push(col.r, col.g, col.b);
    }

    uv.push(
      0, v0,
      1, v0,
      1, v1,
      0, v0,
      1, v1,
      0, v1,
    );
  }

  if (pos.length === 0) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return geo;
}

function buildTramRailGeometry(pts: [number, number][], worldData: WorldData): THREE.BufferGeometry | null {
  if (pts.length < 2) return null;
  const gaugeHalf = 0.7175; // Real Magdeburg MVB standard gauge = 1435mm
  const railHalf = 0.055;
  const pos: number[] = [];
  const norm: number[] = [];
  const uv: number[] = [];
  const colors: number[] = [];

  for (let i = 0; i < pts.length - 1; i++) {
    const [x0, z0] = pts[i];
    const [x1, z1] = pts[i + 1];
    const dx = x1 - x0;
    const dz = z1 - z0;
    const len = Math.hypot(dx, dz);
    if (len < 0.25) continue;
    const nx = -dz / len;
    const nz = dx / len;
    const y0 = worldData.getGroundHeight(x0, z0) + 0.135;
    const y1 = worldData.getGroundHeight(x1, z1) + 0.135;

    for (const side of [-1, 1]) {
      const cx0 = x0 + nx * side * gaugeHalf;
      const cz0 = z0 + nz * side * gaugeHalf;
      const cx1 = x1 + nx * side * gaugeHalf;
      const cz1 = z1 + nz * side * gaugeHalf;

      pos.push(
        cx0 + nx * railHalf, y0, cz0 + nz * railHalf,
        cx0 - nx * railHalf, y0, cz0 - nz * railHalf,
        cx1 - nx * railHalf, y1, cz1 - nz * railHalf,
        cx0 + nx * railHalf, y0, cz0 + nz * railHalf,
        cx1 - nx * railHalf, y1, cz1 - nz * railHalf,
        cx1 + nx * railHalf, y1, cz1 + nz * railHalf,
      );
      for (let k = 0; k < 6; k++) {
        norm.push(0, 1, 0);
        colors.push(0.75, 0.78, 0.82);
      }
      uv.push(0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1);
    }
  }

  if (pos.length === 0) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return geo;
}

export class ChunkManager {
  readonly group = new THREE.Group();
  private worldData: WorldData;
  private physics: PhysicsWorld;
  private buckets = new Map<string, ChunkBucket>();
  private activeVisualChunks = new Map<string, ChunkVisualData>();
  private activePhysicsChunks = new Map<string, RAPIER.Collider[]>();

  private facadeMaterials: Record<'gruenderzeit' | 'altstadt' | 'buckau', THREE.MeshStandardMaterial>;
  private roofTileMat: THREE.MeshStandardMaterial;
  private flatRoofMat: THREE.MeshStandardMaterial;
  private roadMat: THREE.MeshStandardMaterial;
  private sidewalkMat: THREE.MeshStandardMaterial;
  private parkMat: THREE.MeshStandardMaterial;
  private railMat: THREE.MeshStandardMaterial;

  private treeTrunkGeo: THREE.BufferGeometry;
  private treeCanopyGeo: THREE.BufferGeometry;
  private treeTrunkMat: THREE.MeshStandardMaterial;
  private treeCanopyMat: THREE.MeshStandardMaterial;

  private lampPoleGeo: THREE.BufferGeometry;
  private lampHeadGeo: THREE.BufferGeometry;
  private lampPoleMat: THREE.MeshStandardMaterial;
  private lampHeadMat: THREE.MeshStandardMaterial;

  private lastCenterKey = '';
  private activeLampHeadPositions: THREE.Vector3[] = [];

  constructor(
    worldData: WorldData,
    assets: AssetManager,
    physics: PhysicsWorld,
    procTex: ProceduralTexturePack,
  ) {
    this.worldData = worldData;
    this.physics = physics;
    this.group.name = 'MagdeburgChunks';

    this.facadeMaterials = {
      gruenderzeit: createFacadeInteriorMaterial('gruenderzeit', procTex.gruenderzeit, procTex.roomAtlas),
      altstadt: createFacadeInteriorMaterial('altstadt', procTex.altstadt, procTex.roomAtlas),
      buckau: createFacadeInteriorMaterial('buckau', procTex.buckau, procTex.roomAtlas),
    };

    this.roofTileMat = patchWorldMaterial(
      new THREE.MeshStandardMaterial({
        roughness: 0.78,
        metalness: 0.05,
        vertexColors: true,
      }),
      { keyTag: 'roof_tile' },
    );

    this.flatRoofMat = patchWorldMaterial(
      new THREE.MeshStandardMaterial({
        roughness: 0.9,
        metalness: 0.05,
        vertexColors: true,
      }),
      { keyTag: 'roof_flat' },
    );

    this.roadMat = patchWorldMaterial(
      new THREE.MeshStandardMaterial({
        map: procTex.roadMarkings,
        roughness: 0.82,
        metalness: 0.04,
        vertexColors: true,
      }),
      { wettable: true, keyTag: 'road' },
    );

    this.sidewalkMat = patchWorldMaterial(
      new THREE.MeshStandardMaterial({
        map: procTex.sidewalkMap,
        normalMap: procTex.sidewalkNormal,
        roughness: 0.88,
        metalness: 0.02,
        vertexColors: true,
      }),
      { wettable: true, keyTag: 'sidewalk' },
    );

    this.parkMat = patchWorldMaterial(
      new THREE.MeshStandardMaterial({
        color: '#3f6234',
        roughness: 0.95,
        metalness: 0.0,
        vertexColors: true,
      }),
      { wettable: false, keyTag: 'park' },
    );

    this.railMat = patchWorldMaterial(
      new THREE.MeshStandardMaterial({
        color: '#9aa4af',
        roughness: 0.3,
        metalness: 0.88,
        vertexColors: true,
      }),
      { keyTag: 'tram_rail' },
    );

    // Enrich Roof, Road, and Park materials asynchronously with downloaded Poly Haven PBR maps
    void assets.loadPbrSet('roof_tiles', 1, 1).then((t) => {
      if (t.map) this.roofTileMat.map = t.map;
      if (t.normalMap) this.roofTileMat.normalMap = t.normalMap;
      if (t.roughnessMap) this.roofTileMat.roughnessMap = t.roughnessMap;
      this.roofTileMat.needsUpdate = true;
    });
    void assets.loadPbrSet('asphalt', 1, 1).then((t) => {
      if (t.normalMap) this.roadMat.normalMap = t.normalMap;
      if (t.roughnessMap) this.roadMat.roughnessMap = t.roughnessMap;
      this.roadMat.needsUpdate = true;
    });
    void assets.loadPbrSet('grass', 1, 1).then((t) => {
      if (t.map) this.parkMat.map = t.map;
      if (t.normalMap) this.parkMat.normalMap = t.normalMap;
      this.parkMat.needsUpdate = true;
    });

    // Shared instanced tree geometries
    this.treeTrunkGeo = new THREE.CylinderGeometry(0.18, 0.28, 3.2, 6);
    this.treeTrunkGeo.translate(0, 1.6, 0);

    const c1 = new THREE.IcosahedronGeometry(2.3, 1);
    c1.translate(0, 4.6, 0);
    const c2 = new THREE.IcosahedronGeometry(1.75, 1);
    c2.translate(0.95, 3.8, 0.5);
    const c3 = new THREE.IcosahedronGeometry(1.6, 1);
    c3.translate(-0.85, 4.0, -0.4);
    this.treeCanopyGeo = mergeGeometries([c1, c2, c3], false);
    c1.dispose();
    c2.dispose();
    c3.dispose();

    this.treeTrunkMat = patchWorldMaterial(
      new THREE.MeshStandardMaterial({ color: '#4d3a2c', roughness: 0.92 }),
      { keyTag: 'tree_trunk' },
    );
    this.treeCanopyMat = patchWorldMaterial(
      new THREE.MeshStandardMaterial({ color: '#436934', roughness: 0.86, flatShading: true }),
      { windSway: 0.85, keyTag: 'tree_canopy' },
    );

    // Shared instanced Magdeburg streetlamp geometries
    const poleV = new THREE.CylinderGeometry(0.08, 0.13, 6.4, 6);
    poleV.translate(0, 3.2, 0);
    const arm = new THREE.BoxGeometry(0.09, 0.09, 1.45);
    arm.translate(0, 6.32, 0.65);
    this.lampPoleGeo = mergeGeometries([poleV, arm], false);
    poleV.dispose();
    arm.dispose();

    this.lampHeadGeo = new THREE.BoxGeometry(0.28, 0.12, 0.45);
    this.lampHeadGeo.translate(0, 6.24, 1.25);

    this.lampPoleMat = patchWorldMaterial(
      new THREE.MeshStandardMaterial({ color: '#2b323a', roughness: 0.45, metalness: 0.72 }),
      { keyTag: 'lamp_pole' },
    );

    this.lampHeadMat = new THREE.MeshStandardMaterial({
      color: '#f5e4bc',
      emissive: new THREE.Color('#ffbe6b'),
      emissiveIntensity: 0.1,
      roughness: 0.3,
    });
    this.lampHeadMat.customProgramCacheKey = () => 'md_lamp_head_v1';
    this.lampHeadMat.onBeforeCompile = (shader) => {
      shader.uniforms.uNightIntensity = SHARED_WORLD_UNIFORMS.uNightIntensity;
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\nuniform float uNightIntensity;`)
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>\ntotalEmissiveRadiance = vec3(1.0, 0.78, 0.42) * (0.2 + uNightIntensity * 4.2);`,
        );
    };

    this.bucketWorldData();
  }

  private getBucket(cx: number, cz: number): ChunkBucket {
    const key = `${cx},${cz}`;
    let b = this.buckets.get(key);
    if (!b) {
      b = { buildings: [], roads: [], trams: [], parks: [], trees: [], signals: [] };
      this.buckets.set(key, b);
    }
    return b;
  }

  private bucketWorldData(): void {
    const d = this.worldData.data;

    for (const b of d.buildings) {
      const cx = Math.floor(b.cx / CHUNK_SIZE);
      const cz = Math.floor(b.cz / CHUNK_SIZE);
      this.getBucket(cx, cz).buildings.push(b);
    }

    for (const r of d.roads) {
      const mid = r.pts[Math.floor(r.pts.length / 2)];
      const cx = Math.floor(mid[0] / CHUNK_SIZE);
      const cz = Math.floor(mid[1] / CHUNK_SIZE);
      this.getBucket(cx, cz).roads.push(r);
    }

    for (const tr of d.trams) {
      const mid = tr.pts[Math.floor(tr.pts.length / 2)];
      const cx = Math.floor(mid[0] / CHUNK_SIZE);
      const cz = Math.floor(mid[1] / CHUNK_SIZE);
      this.getBucket(cx, cz).trams.push(tr);
    }

    for (const p of d.parks) {
      if (p.pts.length < 3) continue;
      const cx = Math.floor(p.pts[0][0] / CHUNK_SIZE);
      const cz = Math.floor(p.pts[0][1] / CHUNK_SIZE);
      this.getBucket(cx, cz).parks.push(p);
    }

    for (const t of d.trees) {
      const cx = Math.floor(t[0] / CHUNK_SIZE);
      const cz = Math.floor(t[1] / CHUNK_SIZE);
      this.getBucket(cx, cz).trees.push(t);
    }

    for (const s of d.signals) {
      const cx = Math.floor(s[0] / CHUNK_SIZE);
      const cz = Math.floor(s[1] / CHUNK_SIZE);
      this.getBucket(cx, cz).signals.push(s);
    }
  }

  update(playerX: number, playerZ: number): void {
    const pCx = Math.floor(playerX / CHUNK_SIZE);
    const pCz = Math.floor(playerZ / CHUNK_SIZE);
    const centerKey = `${pCx},${pCz}`;
    if (centerKey === this.lastCenterKey) return;
    this.lastCenterKey = centerKey;

    const neededVisual = new Set<string>();
    const neededPhysics = new Set<string>();

    for (let dx = -VISUAL_RADIUS; dx <= VISUAL_RADIUS; dx++) {
      for (let dz = -VISUAL_RADIUS; dz <= VISUAL_RADIUS; dz++) {
        const cx = pCx + dx;
        const cz = pCz + dz;
        const key = `${cx},${cz}`;
        neededVisual.add(key);
        if (Math.abs(dx) <= PHYSICS_RADIUS && Math.abs(dz) <= PHYSICS_RADIUS) {
          neededPhysics.add(key);
        }
      }
    }

    // Unload distant visual chunks
    for (const [key, vis] of this.activeVisualChunks) {
      if (!neededVisual.has(key)) {
        this.group.remove(vis.group);
        for (const g of vis.geometries) g.dispose();
        this.activeVisualChunks.delete(key);
      }
    }

    // Unload distant physics colliders
    for (const [key, cols] of this.activePhysicsChunks) {
      if (!neededPhysics.has(key)) {
        for (const c of cols) this.physics.removeCollider(c);
        this.activePhysicsChunks.delete(key);
      }
    }

    // Load newly visible chunks
    for (const key of neededVisual) {
      if (!this.activeVisualChunks.has(key)) {
        const [cxStr, czStr] = key.split(',');
        const cx = parseInt(cxStr, 10);
        const cz = parseInt(czStr, 10);
        this.loadVisualChunk(key, cx, cz);
      }
    }

    // Load newly adjacent physics colliders
    for (const key of neededPhysics) {
      if (!this.activePhysicsChunks.has(key)) {
        this.loadPhysicsChunk(key);
      }
    }

    // Refresh lamp head cache for dynamic night pool lights
    this.activeLampHeadPositions = [];
    for (const vis of this.activeVisualChunks.values()) {
      for (const p of vis.lampPositions) {
        this.activeLampHeadPositions.push(p);
      }
    }
  }

  getActiveChunkCount(): number {
    return this.activeVisualChunks.size;
  }

  getActiveLampPositions(): readonly THREE.Vector3[] {
    return this.activeLampHeadPositions;
  }

  private loadVisualChunk(key: string, cx: number, cz: number): void {
    const bucket = this.buckets.get(key);
    const chunkGroup = new THREE.Group();
    chunkGroup.name = `chunk_${key}`;
    const geometries: THREE.BufferGeometry[] = [];
    const lampPositions: THREE.Vector3[] = [];

    if (!bucket) {
      this.group.add(chunkGroup);
      this.activeVisualChunks.set(key, { key, cx, cz, group: chunkGroup, geometries, lampPositions });
      return;
    }

    // 1. Buildings merged per material style + roof bucket
    const wallLists: Record<'gruenderzeit' | 'altstadt' | 'buckau', THREE.BufferGeometry[]> = {
      gruenderzeit: [],
      altstadt: [],
      buckau: [],
    };
    const tileRoofList: THREE.BufferGeometry[] = [];
    const flatRoofList: THREE.BufferGeometry[] = [];

    for (const b of bucket.buildings) {
      const built = buildWallAndRoofGeometries(b, this.worldData);
      if (!built) continue;
      const style: 'gruenderzeit' | 'altstadt' | 'buckau' =
        b.district === 'hasselbach' || b.district === 'stadtfeld'
          ? 'gruenderzeit'
          : b.district === 'buckau'
            ? 'buckau'
            : 'altstadt';
      wallLists[style].push(built.wall);
      if (built.isFlat) flatRoofList.push(built.roof);
      else tileRoofList.push(built.roof);
    }

    for (const style of ['gruenderzeit', 'altstadt', 'buckau'] as const) {
      const list = wallLists[style];
      if (list.length === 0) continue;
      const merged = mergeGeometries(list, false);
      for (const g of list) g.dispose();
      const mesh = new THREE.Mesh(merged, this.facadeMaterials[style]);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      chunkGroup.add(mesh);
      geometries.push(merged);
    }

    if (tileRoofList.length > 0) {
      const merged = mergeGeometries(tileRoofList, false);
      for (const g of tileRoofList) g.dispose();
      const mesh = new THREE.Mesh(merged, this.roofTileMat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      chunkGroup.add(mesh);
      geometries.push(merged);
    }

    if (flatRoofList.length > 0) {
      const merged = mergeGeometries(flatRoofList, false);
      for (const g of flatRoofList) g.dispose();
      const mesh = new THREE.Mesh(merged, this.flatRoofMat);
      mesh.receiveShadow = true;
      chunkGroup.add(mesh);
      geometries.push(merged);
    }

    // 2. Roads + Sidewalks + Tram Rails
    const roadList: THREE.BufferGeometry[] = [];
    const sidewalkList: THREE.BufferGeometry[] = [];
    const lampTransforms: { x: number; y: number; z: number; yaw: number }[] = [];

    for (let rIdx = 0; rIdx < bucket.roads.length; rIdx++) {
      const r = bucket.roads[rIdx];
      const isPed = r.cls === 'pedestrian' || r.cls === 'living_street';
      const isMajor =
        r.cls === 'motorway' ||
        r.cls === 'trunk' ||
        r.cls === 'primary' ||
        r.cls === 'secondary' ||
        r.cls === 'tertiary';

      if (isPed) {
        const g = buildRibbonGeometry(r.pts, r.width * 0.5, 0.08, this.worldData, 6, '#d0cabd');
        if (g) sidewalkList.push(g);
      } else {
        // Sidewalk apron underneath drivable street
        if (isMajor || r.cls === 'residential') {
          const sw = buildRibbonGeometry(
            r.pts,
            r.width * 0.5 + (isMajor ? 2.4 : 1.5),
            0.055,
            this.worldData,
            5,
            '#b8b3a8',
          );
          if (sw) sidewalkList.push(sw);
        }
        const tint = r.cls === 'motorway' || r.cls === 'trunk' ? '#c8ccd2' : '#d2d4d8';
        const g = buildRibbonGeometry(r.pts, r.width * 0.5, 0.11, this.worldData, 14, tint);
        if (g) roadList.push(g);
      }

      // Place streetlamps along major & residential streets
      if ((isMajor || r.cls === 'residential') && r.pts.length >= 2 && rIdx % 2 === 0) {
        const p0 = r.pts[0];
        const p1 = r.pts[1];
        const dx = p1[0] - p0[0];
        const dz = p1[1] - p0[1];
        const len = Math.hypot(dx, dz);
        if (len > 4) {
          const nx = -dz / len;
          const nz = dx / len;
          const side = rIdx % 4 === 0 ? 1 : -1;
          const lx = p0[0] + nx * (r.width * 0.5 + 0.8) * side;
          const lz = p0[1] + nz * (r.width * 0.5 + 0.8) * side;
          const ly = this.worldData.getGroundHeight(lx, lz);
          if (ly > 0.6) {
            const yaw = Math.atan2(-nx * side, -nz * side);
            lampTransforms.push({ x: lx, y: ly, z: lz, yaw });
          }
        }
      }
    }

    if (sidewalkList.length > 0) {
      const merged = mergeGeometries(sidewalkList, false);
      for (const g of sidewalkList) g.dispose();
      const mesh = new THREE.Mesh(merged, this.sidewalkMat);
      mesh.receiveShadow = true;
      chunkGroup.add(mesh);
      geometries.push(merged);
    }

    if (roadList.length > 0) {
      const merged = mergeGeometries(roadList, false);
      for (const g of roadList) g.dispose();
      const mesh = new THREE.Mesh(merged, this.roadMat);
      mesh.receiveShadow = true;
      chunkGroup.add(mesh);
      geometries.push(merged);
    }

    // 3. MVB Tram Rails
    const tramList: THREE.BufferGeometry[] = [];
    for (const tr of bucket.trams) {
      const g = buildTramRailGeometry(tr.pts, this.worldData);
      if (g) tramList.push(g);
    }
    if (tramList.length > 0) {
      const merged = mergeGeometries(tramList, false);
      for (const g of tramList) g.dispose();
      const mesh = new THREE.Mesh(merged, this.railMat);
      chunkGroup.add(mesh);
      geometries.push(merged);
    }

    // 4. Park overlays
    const parkList: THREE.BufferGeometry[] = [];
    for (const p of bucket.parks) {
      if (p.pts.length < 3 || p.pts.length > 180) continue;
      const shapePts = p.pts.map(([x, z]) => new THREE.Vector2(x, -z));
      const tris = THREE.ShapeUtils.triangulateShape(shapePts, []);
      if (tris.length === 0) continue;
      const pos: number[] = [];
      const norm: number[] = [];
      const uv: number[] = [];
      const cols: number[] = [];
      const pc = p.kind === 'forest' || p.kind === 'wood' ? new THREE.Color('#35562b') : new THREE.Color('#4a703b');
      for (const [a, c, d] of tris) {
        const pts3 = [p.pts[a], p.pts[c], p.pts[d]];
        for (const [px, pz] of pts3) {
          const py = this.worldData.getGroundHeight(px, pz) + 0.04;
          pos.push(px, py, pz);
          norm.push(0, 1, 0);
          uv.push(px * 0.05, pz * 0.05);
          cols.push(pc.r, pc.g, pc.b);
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
      parkList.push(g);
    }
    if (parkList.length > 0) {
      const merged = mergeGeometries(parkList, false);
      for (const g of parkList) g.dispose();
      const mesh = new THREE.Mesh(merged, this.parkMat);
      mesh.receiveShadow = true;
      chunkGroup.add(mesh);
      geometries.push(merged);
    }

    // 5. Instanced 3D Trees
    if (bucket.trees.length > 0) {
      const count = Math.min(bucket.trees.length, 220);
      const trunkInst = new THREE.InstancedMesh(this.treeTrunkGeo, this.treeTrunkMat, count);
      const canopyInst = new THREE.InstancedMesh(this.treeCanopyGeo, this.treeCanopyMat, count);
      canopyInst.castShadow = true;
      canopyInst.receiveShadow = true;

      const dummy = new THREE.Object3D();
      const tmpCol = new THREE.Color();
      for (let i = 0; i < count; i++) {
        const [tx, tz] = bucket.trees[i];
        const ty = this.worldData.getGroundHeight(tx, tz);
        const s = 0.78 + hashInt(Math.round(tx * 11 + tz * 23)) * 0.55;
        dummy.position.set(tx, Math.max(0.8, ty), tz);
        dummy.rotation.set(0, hashInt(i * 19 + cx * 7) * Math.PI * 2, 0);
        dummy.scale.set(s, s, s);
        dummy.updateMatrix();
        trunkInst.setMatrixAt(i, dummy.matrix);
        canopyInst.setMatrixAt(i, dummy.matrix);

        tmpCol.setHSL(0.25 + (hashInt(i * 31) - 0.5) * 0.05, 0.36, 0.28 + hashInt(i * 17) * 0.12);
        canopyInst.setColorAt(i, tmpCol);
      }
      trunkInst.instanceMatrix.needsUpdate = true;
      canopyInst.instanceMatrix.needsUpdate = true;
      if (canopyInst.instanceColor) canopyInst.instanceColor.needsUpdate = true;
      chunkGroup.add(trunkInst, canopyInst);
    }

    // 6. Instanced Streetlamps
    if (lampTransforms.length > 0) {
      const maxLamps = Math.min(lampTransforms.length, 48);
      const poleInst = new THREE.InstancedMesh(this.lampPoleGeo, this.lampPoleMat, maxLamps);
      const headInst = new THREE.InstancedMesh(this.lampHeadGeo, this.lampHeadMat, maxLamps);
      const dummy = new THREE.Object3D();

      for (let i = 0; i < maxLamps; i++) {
        const l = lampTransforms[i];
        dummy.position.set(l.x, l.y, l.z);
        dummy.rotation.set(0, l.yaw, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        poleInst.setMatrixAt(i, dummy.matrix);
        headInst.setMatrixAt(i, dummy.matrix);
        lampPositions.push(new THREE.Vector3(l.x, l.y + 6.0, l.z));
      }
      poleInst.instanceMatrix.needsUpdate = true;
      headInst.instanceMatrix.needsUpdate = true;
      chunkGroup.add(poleInst, headInst);
    }

    this.group.add(chunkGroup);
    this.activeVisualChunks.set(key, { key, cx, cz, group: chunkGroup, geometries, lampPositions });
  }

  private loadPhysicsChunk(key: string): void {
    const bucket = this.buckets.get(key);
    const cols: RAPIER.Collider[] = [];
    if (bucket) {
      for (const b of bucket.buildings) {
        if (b.pts.length < 3 || b.area < 16) continue;
        // Fit oriented bounding box from longest edge of building footprint
        let bestLen2 = 0;
        let angle = 0;
        for (let i = 0; i < b.pts.length; i++) {
          const p0 = b.pts[i];
          const p1 = b.pts[(i + 1) % b.pts.length];
          const dx = p1[0] - p0[0];
          const dz = p1[1] - p0[1];
          const l2 = dx * dx + dz * dz;
          if (l2 > bestLen2) {
            bestLen2 = l2;
            angle = Math.atan2(dz, dx);
          }
        }
        const cosA = Math.cos(-angle);
        const sinA = Math.sin(-angle);
        let minU = Infinity;
        let maxU = -Infinity;
        let minV = Infinity;
        let maxV = -Infinity;
        for (const [px, pz] of b.pts) {
          const rx = px - b.cx;
          const rz = pz - b.cz;
          const u = rx * cosA - rz * sinA;
          const v = rx * sinA + rz * cosA;
          if (u < minU) minU = u;
          if (u > maxU) maxU = u;
          if (v < minV) minV = v;
          if (v > maxV) maxV = v;
        }
        const hx = Math.max(0.8, (maxU - minU) * 0.48);
        const hz = Math.max(0.8, (maxV - minV) * 0.48);
        const midU = (minU + maxU) * 0.5;
        const midV = (minV + maxV) * 0.5;
        const wx = b.cx + (midU * Math.cos(angle) - midV * Math.sin(angle));
        const wz = b.cz + (midU * Math.sin(angle) + midV * Math.cos(angle));
        const gy = this.worldData.getGroundHeight(wx, wz);
        const hy = b.height * 0.5;

        cols.push(this.physics.addStaticCuboid(wx, gy + hy, wz, hx, hy, hz, -angle));
      }
    }
    this.activePhysicsChunks.set(key, cols);
  }

  dispose(): void {
    for (const vis of this.activeVisualChunks.values()) {
      this.group.remove(vis.group);
      for (const g of vis.geometries) g.dispose();
    }
    for (const cols of this.activePhysicsChunks.values()) {
      for (const c of cols) this.physics.removeCollider(c);
    }
    this.activeVisualChunks.clear();
    this.activePhysicsChunks.clear();
    for (const m of Object.values(this.facadeMaterials)) m.dispose();
    this.roofTileMat.dispose();
    this.flatRoofMat.dispose();
    this.roadMat.dispose();
    this.sidewalkMat.dispose();
    this.parkMat.dispose();
    this.railMat.dispose();
    this.treeTrunkGeo.dispose();
    this.treeCanopyGeo.dispose();
    this.treeTrunkMat.dispose();
    this.treeCanopyMat.dispose();
    this.lampPoleGeo.dispose();
    this.lampHeadGeo.dispose();
    this.lampPoleMat.dispose();
    this.lampHeadMat.dispose();
  }
}
