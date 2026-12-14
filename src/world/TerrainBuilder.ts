import * as THREE from 'three';
import type { WorldData } from './WorldData';
import type { AssetManager } from '../engine/AssetManager';
import { patchWorldMaterial } from './SharedShaderUniforms';

export interface TerrainMeshResult {
  mesh: THREE.Mesh;
  colliderVertices: Float32Array;
  colliderIndices: Uint32Array;
  dispose: () => void;
}

export async function createTerrainMesh(
  worldData: WorldData,
  assets: AssetManager,
): Promise<TerrainMeshResult> {
  const t = worldData.data.terrain;
  const segsX = 140;
  const segsZ = 140;
  const sizeX = t.maxX - t.minX;
  const sizeZ = t.maxZ - t.minZ;

  const geo = new THREE.PlaneGeometry(sizeX, sizeZ, segsX, segsZ);
  geo.rotateX(-Math.PI / 2);

  const centerX = (t.minX + t.maxX) * 0.5;
  const centerZ = (t.minZ + t.maxZ) * 0.5;
  geo.translate(centerX, 0, centerZ);

  const posAttr = geo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(posAttr.count * 3);

  const colDryGrass = new THREE.Color('#4f643e');
  const colSandBank = new THREE.Color('#7c7361');
  const colUrbanEarth = new THREE.Color('#5f625c');
  const tmp = new THREE.Color();

  for (let i = 0; i < posAttr.count; i++) {
    const wx = posAttr.getX(i);
    const wz = posAttr.getZ(i);
    const wy = worldData.getGroundHeight(wx, wz);
    posAttr.setY(i, wy);

    if (wy < 1.1) {
      tmp.copy(colSandBank);
    } else if (wx > 340 && wx < 1260) {
      // Rotehorninsel & Elbauenpark grassy floodplains
      tmp.copy(colDryGrass);
    } else if (wx > 1260 && wz < -800) {
      // Elbauenpark green hills
      tmp.copy(colDryGrass);
    } else {
      // Urban Magdeburg ground blend
      const slopeMix = Math.min(1, Math.max(0, (wy - 2.0) / 8.0));
      tmp.copy(colSandBank).lerp(colUrbanEarth, slopeMix);
    }

    colors[i * 3] = tmp.r;
    colors[i * 3 + 1] = tmp.g;
    colors[i * 3 + 2] = tmp.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();

  // Tile grass/concrete ground texture cleanly
  const uvAttr = geo.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < uvAttr.count; i++) {
    uvAttr.setXY(i, uvAttr.getX(i) * 140, uvAttr.getY(i) * 140);
  }

  const grassTex = await assets.loadPbrSet('grass', 1, 1);

  const mat = patchWorldMaterial(
    new THREE.MeshStandardMaterial({
      map: grassTex.map ?? undefined,
      normalMap: grassTex.normalMap ?? undefined,
      roughnessMap: grassTex.roughnessMap ?? undefined,
      roughness: 0.94,
      metalness: 0.02,
      vertexColors: true,
    }),
    { wettable: true, keyTag: 'terrain' },
  );

  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.name = 'MagdeburgTerrain';

  const indexAttr = geo.index!;
  const colliderVertices = new Float32Array(posAttr.array as Float32Array);
  const colliderIndices = new Uint32Array(indexAttr.array as ArrayLike<number>);

  return {
    mesh,
    colliderVertices,
    colliderIndices,
    dispose: () => {
      geo.dispose();
      mat.dispose();
    },
  };
}
