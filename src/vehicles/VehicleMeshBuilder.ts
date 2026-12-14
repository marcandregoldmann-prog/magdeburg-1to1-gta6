import * as THREE from 'three';
import { ASSET_MANIFEST } from '../config/assets';
import type { AssetManager } from '../engine/AssetManager';
import type { VehicleSpec } from './VehicleSpecs';

export interface BuiltVehicleVisuals {
  chassisGroup: THREE.Group;
  wheelMeshes: THREE.Object3D[]; // [FL, FR, RL, RR]
  headlightSpots: THREE.SpotLight[];
  headlightBulbs: THREE.MeshStandardMaterial;
  taillightBulbs: THREE.MeshStandardMaterial;
  policeLeftPod?: THREE.MeshStandardMaterial;
  policeRightPod?: THREE.MeshStandardMaterial;
  policeLeftLight?: THREE.PointLight;
  policeRightLight?: THREE.PointLight;
}

function makePoliceDecalTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 160;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#dce2e8';
  ctx.fillRect(0, 0, 512, 160);
  // Polizei Sachsen-Anhalt Blau-Silber + neon-yellow stripe
  ctx.fillStyle = '#1250a3';
  ctx.fillRect(0, 20, 512, 92);
  ctx.fillStyle = '#d9f018';
  ctx.fillRect(0, 112, 512, 18);
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 66px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('POLIZEI', 256, 66);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makePlateTexture(text: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#f5f6f7';
  ctx.fillRect(0, 0, 256, 64);
  ctx.fillStyle = '#0e4596';
  ctx.fillRect(0, 0, 32, 64);
  ctx.strokeStyle = '#181b1f';
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, 252, 60);
  ctx.fillStyle = '#121518';
  ctx.font = '800 32px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 144, 34);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createWheelMesh(radius: number, width: number, isSports: boolean): THREE.Group {
  const g = new THREE.Group();
  const tireMat = new THREE.MeshStandardMaterial({ color: '#1b1d20', roughness: 0.85, metalness: 0.06 });
  const rimMat = new THREE.MeshStandardMaterial({
    color: isSports ? '#d8dce0' : '#b7bec6',
    roughness: 0.24,
    metalness: 0.88,
  });

  const tire = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, width, 20), tireMat);
  tire.rotation.z = Math.PI / 2;
  tire.castShadow = true;
  g.add(tire);

  const rim = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.64, radius * 0.64, width + 0.012, 12), rimMat);
  rim.rotation.z = Math.PI / 2;
  g.add(rim);

  // Brake caliper & spokes
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.2, radius * 0.2, width + 0.03, 8), rimMat);
  hub.rotation.z = Math.PI / 2;
  g.add(hub);

  for (let s = 0; s < 5; s++) {
    const spoke = new THREE.Mesh(new THREE.BoxGeometry(width + 0.02, radius * 1.15, 0.045), rimMat);
    spoke.rotation.x = (s / 5) * Math.PI;
    g.add(spoke);
  }
  return g;
}

export async function buildVehicleVisuals(
  spec: VehicleSpec,
  assets: AssetManager,
  scene: THREE.Scene,
): Promise<BuiltVehicleVisuals> {
  const chassisGroup = new THREE.Group();
  const glbCfg = ASSET_MANIFEST.vehicles[spec.id];

  const headlightBulbs = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    emissive: new THREE.Color('#fff5dd'),
    emissiveIntensity: 0.4,
    roughness: 0.15,
  });
  const taillightBulbs = new THREE.MeshStandardMaterial({
    color: '#6b0c12',
    emissive: new THREE.Color('#ff1a24'),
    emissiveIntensity: 0.35,
    roughness: 0.2,
  });

  // Try optional / CC0 GLB first (e.g. sports car ferrari.glb)
  if (glbCfg.enabled) {
    const gltf = await assets.loadOptionalGlb(glbCfg.url);
    if (gltf) {
      const model = gltf.scene.clone(true);
      const wheelMeshes: THREE.Object3D[] = [];
      const wheelNames = ['wheel_fl', 'wheel_fr', 'wheel_rl', 'wheel_rr'];

      for (const wn of wheelNames) {
        const wNode = model.getObjectByName(wn);
        if (wNode) {
          wNode.visible = false; // Hide embedded wheel; we use Rapier-aligned wheels
        }
      }

      model.traverse((child) => {
        if ((child as THREE.Mesh).isMesh) {
          child.castShadow = true;
          child.receiveShadow = true;
        }
      });

      // Lower GLB slightly so chassis aligns cleanly with Rapier collider center
      model.position.y = -0.35;
      chassisGroup.add(model);

      for (let i = 0; i < 4; i++) {
        const wm = createWheelMesh(spec.wheelRadius, spec.wheelWidth, true);
        scene.add(wm);
        wheelMeshes.push(wm);
      }

      const spots = attachHeadlights(chassisGroup, spec.length, spec.width);
      return {
        chassisGroup,
        wheelMeshes,
        headlightSpots: spots,
        headlightBulbs,
        taillightBulbs,
      };
    }
  }

  // High-craft PBR Procedural Vehicle Builder (supports all 5 classes + Polizei livery)
  const paintMat = new THREE.MeshPhysicalMaterial({
    color: spec.primaryColor,
    metalness: spec.id === 'van' ? 0.18 : 0.62,
    roughness: spec.id === 'van' ? 0.38 : 0.24,
    clearcoat: 1.0,
    clearcoatRoughness: 0.12,
  });

  const trimMat = new THREE.MeshStandardMaterial({
    color: spec.secondaryColor,
    roughness: 0.52,
    metalness: 0.35,
  });

  const glassMat = new THREE.MeshPhysicalMaterial({
    color: '#111a24',
    roughness: 0.06,
    metalness: 0.15,
    clearcoat: 1.0,
    transparent: true,
    opacity: 0.88,
  });

  const halfL = spec.length * 0.5;
  const halfW = spec.width * 0.5;
  const bodyH = spec.id === 'van' ? 1.15 : spec.id === 'suv' ? 0.66 : 0.52;

  // Lower sculpted body shell
  const lowerBody = new THREE.Mesh(new THREE.BoxGeometry(spec.width, bodyH, spec.length), paintMat);
  lowerBody.position.y = 0.08;
  lowerBody.castShadow = true;
  lowerBody.receiveShadow = true;
  chassisGroup.add(lowerBody);

  // Dark rocker panels & bumpers
  const bumperF = new THREE.Mesh(new THREE.BoxGeometry(spec.width * 0.98, 0.24, 0.22), trimMat);
  bumperF.position.set(0, -0.06, -halfL + 0.04);
  const bumperR = new THREE.Mesh(new THREE.BoxGeometry(spec.width * 0.98, 0.24, 0.22), trimMat);
  bumperR.position.set(0, -0.06, halfL - 0.04);
  chassisGroup.add(bumperF, bumperR);

  // Cabin / Greenhouse tailored to vehicle class
  const cabinLen =
    spec.id === 'van'
      ? spec.length * 0.82
      : spec.id === 'suv'
        ? spec.length * 0.58
        : spec.id === 'compact'
          ? spec.length * 0.56
          : spec.length * 0.48;
  const cabinH = spec.id === 'van' ? 0.72 : spec.id === 'suv' ? 0.56 : 0.44;
  const cabinZ = spec.id === 'van' ? 0.26 : spec.id === 'sports' ? 0.18 : 0.12;

  const cabinMesh = new THREE.Mesh(
    new THREE.BoxGeometry(spec.width * 0.86, cabinH, cabinLen),
    spec.id === 'van' ? paintMat : glassMat,
  );
  cabinMesh.position.set(0, bodyH * 0.5 + cabinH * 0.5 + 0.04, cabinZ);
  cabinMesh.castShadow = true;
  chassisGroup.add(cabinMesh);

  // Painted Roof Cap
  const roofCap = new THREE.Mesh(
    new THREE.BoxGeometry(spec.width * 0.82, 0.07, cabinLen * 0.9),
    spec.isPolice ? paintMat : spec.id === 'sports' ? trimMat : paintMat,
  );
  roofCap.position.set(0, bodyH * 0.5 + cabinH + 0.05, cabinZ);
  chassisGroup.add(roofCap);

  // Side mirrors
  for (const side of [-1, 1]) {
    const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.11, 0.12), trimMat);
    mirror.position.set(side * (halfW + 0.06), bodyH * 0.5 + 0.12, -0.45);
    chassisGroup.add(mirror);
  }

  // Headlights & Taillights (glowing emissive + Bloom)
  for (const side of [-1, 1]) {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.14, 0.08), headlightBulbs);
    hl.position.set(side * (halfW - 0.28), 0.12, -halfL - 0.01);
    chassisGroup.add(hl);

    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.14, 0.08), taillightBulbs);
    tl.position.set(side * (halfW - 0.28), 0.15, halfL + 0.01);
    chassisGroup.add(tl);
  }

  // German License Plates (MD / LSA)
  const plateTex = makePlateTexture(spec.isPolice ? 'LSA 4110' : 'MD  2026');
  const plateMat = new THREE.MeshStandardMaterial({ map: plateTex, roughness: 0.45 });
  const plateF = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.13, 0.03), plateMat);
  plateF.position.set(0, -0.02, -halfL - 0.02);
  const plateR = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.13, 0.03), plateMat);
  plateR.position.set(0, -0.02, halfL + 0.02);
  chassisGroup.add(plateF, plateR);

  // Special Polizei Sachsen-Anhalt Blau-Silber Livery & LED Blaulichtbalken
  let policeLeftPod: THREE.MeshStandardMaterial | undefined;
  let policeRightPod: THREE.MeshStandardMaterial | undefined;
  let policeLeftLight: THREE.PointLight | undefined;
  let policeRightLight: THREE.PointLight | undefined;

  if (spec.isPolice) {
    // Blue hood & door livery decals
    const hoodStripe = new THREE.Mesh(
      new THREE.BoxGeometry(spec.width * 0.88, 0.03, 1.35),
      new THREE.MeshPhysicalMaterial({ color: '#1250a3', roughness: 0.25, clearcoat: 1.0 }),
    );
    hoodStripe.position.set(0, bodyH * 0.5 + 0.09, -halfL + 0.8);
    chassisGroup.add(hoodStripe);

    const decalTex = makePoliceDecalTexture();
    const decalMat = new THREE.MeshStandardMaterial({ map: decalTex, roughness: 0.35, metalness: 0.2 });
    for (const side of [-1, 1]) {
      const doorPanel = new THREE.Mesh(new THREE.BoxGeometry(0.03, bodyH * 0.72, 2.3), decalMat);
      doorPanel.position.set(side * (halfW + 0.005), 0.08, 0.05);
      chassisGroup.add(doorPanel);
    }

    // Roof LED Lightbar
    const roofY = bodyH * 0.5 + cabinH + 0.14;
    const barBase = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.08, 0.28), trimMat);
    barBase.position.set(0, roofY, cabinZ - 0.15);
    chassisGroup.add(barBase);

    policeLeftPod = new THREE.MeshStandardMaterial({
      color: '#1b6dff',
      emissive: new THREE.Color('#2480ff'),
      emissiveIntensity: 0.3,
      roughness: 0.15,
    });
    policeRightPod = new THREE.MeshStandardMaterial({
      color: '#1b6dff',
      emissive: new THREE.Color('#2480ff'),
      emissiveIntensity: 0.3,
      roughness: 0.15,
    });

    const leftPod = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.12, 0.26), policeLeftPod);
    leftPod.position.set(-0.34, roofY + 0.06, cabinZ - 0.15);
    const rightPod = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.12, 0.26), policeRightPod);
    rightPod.position.set(0.34, roofY + 0.06, cabinZ - 0.15);
    chassisGroup.add(leftPod, rightPod);

    policeLeftLight = new THREE.PointLight('#2b88ff', 0, 26, 1.5);
    policeLeftLight.position.set(-0.4, roofY + 0.45, cabinZ - 0.15);
    policeRightLight = new THREE.PointLight('#1e70ff', 0, 26, 1.5);
    policeRightLight.position.set(0.4, roofY + 0.45, cabinZ - 0.15);
    chassisGroup.add(policeLeftLight, policeRightLight);
  }

  const wheelMeshes: THREE.Object3D[] = [];
  for (let i = 0; i < 4; i++) {
    const wm = createWheelMesh(spec.wheelRadius, spec.wheelWidth, spec.id === 'sports');
    scene.add(wm);
    wheelMeshes.push(wm);
  }

  const spots = attachHeadlights(chassisGroup, spec.length, spec.width);

  return {
    chassisGroup,
    wheelMeshes,
    headlightSpots: spots,
    headlightBulbs,
    taillightBulbs,
    policeLeftPod,
    policeRightPod,
    policeLeftLight,
    policeRightLight,
  };
}

function attachHeadlights(
  chassisGroup: THREE.Group,
  length: number,
  width: number,
): THREE.SpotLight[] {
  const spots: THREE.SpotLight[] = [];
  for (const side of [-1, 1]) {
    const spot = new THREE.SpotLight('#fff4de', 0, 55, Math.PI * 0.22, 0.45, 1.3);
    spot.position.set(side * (width * 0.34), 0.15, -length * 0.49);
    spot.target.position.set(side * (width * 0.3), -1.1, -length * 0.5 - 16);
    chassisGroup.add(spot);
    chassisGroup.add(spot.target);
    spots.push(spot);
  }
  return spots;
}
