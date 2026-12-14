import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import { ASSET_MANIFEST, type LandmarkId } from '../../config/assets';
import type { AssetManager } from '../../engine/AssetManager';
import type { PhysicsWorld } from '../../physics/PhysicsWorld';
import { patchWorldMaterial, SHARED_WORLD_UNIFORMS } from '../SharedShaderUniforms';
import type { WorldData } from '../WorldData';

export interface HeroLandmarksResult {
  group: THREE.Group;
  updateNightLights: (nightIntensity: number) => void;
  dispose: () => void;
}

function makeSignTexture(topLine: string, bottomLine: string, bg: string, fg: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 192;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 192);
  ctx.strokeStyle = fg;
  ctx.lineWidth = 10;
  ctx.strokeRect(10, 10, 492, 172);
  ctx.fillStyle = fg;
  ctx.font = '800 54px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(topLine, 256, 84);
  ctx.font = '700 34px sans-serif';
  ctx.fillText(bottomLine, 256, 144);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export async function createHeroLandmarks(
  worldData: WorldData,
  assets: AssetManager,
  physics: PhysicsWorld,
): Promise<HeroLandmarksResult> {
  const root = new THREE.Group();
  root.name = 'MagdeburgHeroLandmarks';

  const colliders: RAPIER.Collider[] = [];
  const nightLights: { light: THREE.PointLight; baseIntensity: number }[] = [];
  const emissiveMaterials: { mat: THREE.MeshStandardMaterial; baseEmit: number }[] = [];
  const disposables: { dispose: () => void }[] = [];

  const sandstoneTex = await assets.loadPbrSet('sandstone', 3, 3);
  const plasterTex = await assets.loadPbrSet('plaster', 2, 2);

  const sandstoneMat = patchWorldMaterial(
    new THREE.MeshStandardMaterial({
      color: '#d9c095',
      map: sandstoneTex.map ?? undefined,
      normalMap: sandstoneTex.normalMap ?? undefined,
      roughness: 0.86,
      metalness: 0.04,
    }),
    { keyTag: 'hero_sandstone' },
  );
  const copperRoofMat = patchWorldMaterial(
    new THREE.MeshStandardMaterial({
      color: '#4e7c6d',
      roughness: 0.58,
      metalness: 0.25,
    }),
    { keyTag: 'hero_copper' },
  );
  const darkSlateMat = patchWorldMaterial(
    new THREE.MeshStandardMaterial({
      color: '#394047',
      roughness: 0.72,
      metalness: 0.15,
    }),
    { keyTag: 'hero_slate' },
  );
  const pinkStuccoMat = patchWorldMaterial(
    new THREE.MeshStandardMaterial({
      color: '#e57b72',
      map: plasterTex.map ?? undefined,
      normalMap: plasterTex.normalMap ?? undefined,
      roughness: 0.82,
    }),
    { keyTag: 'hero_pink' },
  );
  const goldMat = patchWorldMaterial(
    new THREE.MeshStandardMaterial({
      color: '#f5be3e',
      roughness: 0.16,
      metalness: 0.94,
    }),
    { keyTag: 'hero_gold' },
  );
  const steelMat = patchWorldMaterial(
    new THREE.MeshStandardMaterial({
      color: '#6b7783',
      roughness: 0.36,
      metalness: 0.78,
    }),
    { keyTag: 'hero_steel' },
  );
  const timberMat = patchWorldMaterial(
    new THREE.MeshStandardMaterial({
      color: '#9c6c42',
      roughness: 0.78,
      metalness: 0.06,
    }),
    { keyTag: 'hero_timber' },
  );
  const glassGlowMat = new THREE.MeshStandardMaterial({
    color: '#253342',
    emissive: new THREE.Color('#ffbe66'),
    emissiveIntensity: 0.08,
    roughness: 0.15,
    metalness: 0.4,
  });
  emissiveMaterials.push({ mat: glassGlowMat, baseEmit: 2.2 });

  disposables.push(
    sandstoneMat,
    copperRoofMat,
    darkSlateMat,
    pinkStuccoMat,
    goldMat,
    steelMat,
    timberMat,
    glassGlowMat,
  );

  // Helper to check optional drop-in .glb override from public/assets/landmarks/<id>.glb
  const tryLoadOverride = async (id: LandmarkId, wx: number, wy: number, wz: number): Promise<boolean> => {
    const cfg = ASSET_MANIFEST.landmarks[id];
    if (!cfg.enabled) return false;
    const gltf = await assets.loadOptionalGlb(cfg.url);
    if (!gltf) return false;
    const obj = gltf.scene;
    obj.position.set(wx, wy, wz);
    obj.scale.setScalar(cfg.scale ?? 1.0);
    obj.rotation.y = cfg.rotationY ?? 0;
    obj.traverse((c) => {
      if ((c as THREE.Mesh).isMesh) {
        c.castShadow = true;
        c.receiveShadow = true;
      }
    });
    root.add(obj);
    return true;
  };

  // =========================================================================
  // 1. MAGDEBURGER DOM (St. Mauritius und Katharina)
  // =========================================================================
  {
    const domX = 10;
    const domZ = 34;
    const domY = worldData.getGroundHeight(domX, domZ);
    if (!(await tryLoadOverride('dom', domX, domY, domZ))) {
      const domGroup = new THREE.Group();
      domGroup.position.set(domX, domY, domZ);
      domGroup.rotation.y = -0.14; // Aligned cleanly along Domplatz -> Elbe axis

      // Foundation plinth
      const plinth = new THREE.Mesh(new THREE.BoxGeometry(92, 3, 40), sandstoneMat);
      plinth.position.set(16, 1.0, 0);
      plinth.receiveShadow = true;
      domGroup.add(plinth);

      // Main Gothic Nave + Clerestory
      const nave = new THREE.Mesh(new THREE.BoxGeometry(68, 32, 26), sandstoneMat);
      nave.position.set(16, 17, 0);
      nave.castShadow = true;
      nave.receiveShadow = true;
      domGroup.add(nave);

      // Side Aisles
      for (const side of [-1, 1]) {
        const aisle = new THREE.Mesh(new THREE.BoxGeometry(58, 17, 7), sandstoneMat);
        aisle.position.set(14, 9.5, side * 15.5);
        aisle.castShadow = true;
        aisle.receiveShadow = true;
        domGroup.add(aisle);

        // Gothic flying buttress piers along nave flanks
        for (let bx = -12; bx <= 40; bx += 8.6) {
          const pier = new THREE.Mesh(new THREE.BoxGeometry(2.2, 24, 2.8), sandstoneMat);
          pier.position.set(bx, 13, side * 18.2);
          pier.castShadow = true;
          domGroup.add(pier);

          const pinnacle = new THREE.Mesh(new THREE.ConeGeometry(1.1, 5.5, 4), sandstoneMat);
          pinnacle.position.set(bx, 27.6, side * 18.2);
          pinnacle.rotation.y = Math.PI * 0.25;
          domGroup.add(pinnacle);

          // Glowing Gothic lancet window slits
          const win = new THREE.Mesh(new THREE.BoxGeometry(2.1, 10.5, 0.35), glassGlowMat);
          win.position.set(bx + 4.3, 22, side * 13.05);
          domGroup.add(win);
        }
      }

      // Transept cross wing
      const transept = new THREE.Mesh(new THREE.BoxGeometry(16, 33, 44), sandstoneMat);
      transept.position.set(28, 17.5, 0);
      transept.castShadow = true;
      domGroup.add(transept);

      // Pitched copper-patina nave roof
      const naveRoof = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 18.5, 70, 4, 1, false, Math.PI * 0.25), copperRoofMat);
      naveRoof.rotation.z = Math.PI / 2;
      naveRoof.scale.set(1, 1, 0.65);
      naveRoof.position.set(16, 39.5, 0);
      naveRoof.castShadow = true;
      domGroup.add(naveRoof);

      // Polygonal Choir Apse facing the Elbe (East end)
      const choir = new THREE.Mesh(new THREE.CylinderGeometry(12.5, 13.0, 31, 8), sandstoneMat);
      choir.position.set(53, 16.5, 0);
      choir.castShadow = true;
      domGroup.add(choir);

      const choirRoof = new THREE.Mesh(new THREE.ConeGeometry(13.2, 12, 8), copperRoofMat);
      choirRoof.position.set(53, 38, 0);
      domGroup.add(choirRoof);

      // West Facade Twin Gothic Towers (101m North, 99m South!)
      const towerSpecs = [
        { z: -9.5, totalH: 101 },
        { z: 9.5, totalH: 99 },
      ];
      for (const ts of towerSpecs) {
        const baseH = 58;
        const spireH = ts.totalH - baseH - 12;

        const shaft = new THREE.Mesh(new THREE.BoxGeometry(12.5, baseH, 12.5), sandstoneMat);
        shaft.position.set(-21, baseH * 0.5, ts.z);
        shaft.castShadow = true;
        shaft.receiveShadow = true;
        domGroup.add(shaft);

        // Octagonal Gothic belfry lantern stage
        const belfry = new THREE.Mesh(new THREE.CylinderGeometry(5.6, 6.2, 13, 8), sandstoneMat);
        belfry.position.set(-21, baseH + 6.5, ts.z);
        belfry.castShadow = true;
        domGroup.add(belfry);

        // Soaring octagonal Gothic sandstone spire
        const spire = new THREE.Mesh(new THREE.ConeGeometry(5.5, spireH, 8), sandstoneMat);
        spire.position.set(-21, baseH + 13 + spireH * 0.5, ts.z);
        spire.castShadow = true;
        domGroup.add(spire);

        // Tower lancet louvers
        const louver = new THREE.Mesh(new THREE.BoxGeometry(0.4, 14, 3.6), glassGlowMat);
        louver.position.set(-27.3, 46, ts.z);
        domGroup.add(louver);
      }

      // West Portal + Rose Window facing Domplatz
      const westBlock = new THREE.Mesh(new THREE.BoxGeometry(11, 34, 11), sandstoneMat);
      westBlock.position.set(-20, 17, 0);
      domGroup.add(westBlock);

      const roseWin = new THREE.Mesh(new THREE.CylinderGeometry(4.2, 4.2, 0.5, 16), glassGlowMat);
      roseWin.rotation.z = Math.PI / 2;
      roseWin.position.set(-25.6, 25, 0);
      domGroup.add(roseWin);

      // Architectural night floodlights illuminating the Gothic sandstone towers
      const uplight1 = new THREE.PointLight('#ffaa55', 0, 140, 1.4);
      uplight1.position.set(-34, 14, -6);
      const uplight2 = new THREE.PointLight('#ffaa55', 0, 140, 1.4);
      uplight2.position.set(-34, 14, 10);
      domGroup.add(uplight1, uplight2);
      nightLights.push({ light: uplight1, baseIntensity: 18 }, { light: uplight2, baseIntensity: 18 });

      root.add(domGroup);
      colliders.push(physics.addStaticCuboid(domX + 12, domY + 18, domZ, 44, 18, 17, -0.14));
      colliders.push(physics.addStaticCuboid(domX - 20, domY + 30, domZ, 7, 30, 16, -0.14));
    }
  }

  // =========================================================================
  // 2. GRÜNE ZITADELLE VON MAGDEBURG (Hundertwasserhaus)
  // =========================================================================
  {
    const gzX = -14;
    const gzZ = -245;
    const gzY = worldData.getGroundHeight(gzX, gzZ);
    if (!(await tryLoadOverride('gruene_zitadelle', gzX, gzY, gzZ))) {
      const gzGroup = new THREE.Group();
      gzGroup.position.set(gzX, gzY, gzZ);

      // Courtyard perimeter wings (iconic coral-pink Hundertwasser architecture)
      const wings = [
        { x: 0, z: -26, w: 66, h: 19, d: 14 },
        { x: 0, z: 26, w: 66, h: 17, d: 14 },
        { x: -27, z: 0, w: 14, h: 20, d: 52 },
        { x: 27, z: 0, w: 14, h: 18, d: 52 },
      ];
      for (const wg of wings) {
        const m = new THREE.Mesh(new THREE.BoxGeometry(wg.w, wg.h, wg.d), pinkStuccoMat);
        m.position.set(wg.x, wg.h * 0.5, wg.z);
        m.castShadow = true;
        m.receiveShadow = true;
        gzGroup.add(m);

        // Lush planted green roof garden layer
        const greenRoof = new THREE.Mesh(
          new THREE.BoxGeometry(wg.w - 1, 1.2, wg.d - 1),
          patchWorldMaterial(new THREE.MeshStandardMaterial({ color: '#467437', roughness: 0.92 }), { keyTag: 'gz_green' }),
        );
        greenRoof.position.set(wg.x, wg.h + 0.5, wg.z);
        gzGroup.add(greenRoof);
      }

      // Corner towers with golden Hundertwasser onion domes
      const towers = [
        { x: -29, z: -28, h: 29, r: 4.4 },
        { x: 29, z: -28, h: 26, r: 3.8 },
        { x: -29, z: 28, h: 25, r: 3.6 },
        { x: 22, z: 28, h: 23, r: 3.2 },
      ];
      for (const tw of towers) {
        const body = new THREE.Mesh(new THREE.CylinderGeometry(tw.r, tw.r * 1.08, tw.h, 12), pinkStuccoMat);
        body.position.set(tw.x, tw.h * 0.5, tw.z);
        body.castShadow = true;
        gzGroup.add(body);

        const neck = new THREE.Mesh(new THREE.CylinderGeometry(tw.r * 0.5, tw.r * 0.85, 2.2, 12), goldMat);
        neck.position.set(tw.x, tw.h + 1.1, tw.z);
        gzGroup.add(neck);

        const dome = new THREE.Mesh(new THREE.SphereGeometry(tw.r * 1.05, 14, 12), goldMat);
        dome.scale.set(1, 1.18, 1);
        dome.position.set(tw.x, tw.h + 3.6, tw.z);
        dome.castShadow = true;
        gzGroup.add(dome);

        const finial = new THREE.Mesh(new THREE.ConeGeometry(0.45, 3.2, 8), goldMat);
        finial.position.set(tw.x, tw.h + 7.2, tw.z);
        gzGroup.add(finial);
      }

      // Dancing Hundertwasser windows + colorful mosaic columns on West facade (Breiter Weg)
      const colPalette = ['#3178b5', '#e4b838', '#3c8c53', '#d9534f', '#f4f0e6'];
      const frameMats = colPalette.map((c) => {
        const m = new THREE.MeshStandardMaterial({ color: c, roughness: 0.45 });
        disposables.push(m);
        return m;
      });
      for (let i = 0; i < 14; i++) {
        const zOff = -22 + i * 3.4;
        const yOff = 5.5 + ((i * 7) % 3) * 4.2 + (i % 2) * 0.8;
        const frame = new THREE.Mesh(
          new THREE.BoxGeometry(0.45, 2.7, 2.1),
          frameMats[i % frameMats.length],
        );
        frame.position.set(-34.1, yOff, zOff);
        gzGroup.add(frame);

        const pane = new THREE.Mesh(new THREE.BoxGeometry(0.55, 2.0, 1.4), glassGlowMat);
        pane.position.set(-34.12, yOff, zOff);
        gzGroup.add(pane);
      }

      // Golden courtyard entrance pillars
      for (let kz = -16; kz <= 16; kz += 8) {
        const col = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.72, 6.5, 10), goldMat);
        col.position.set(-34.5, 3.25, kz);
        gzGroup.add(col);
      }

      const gzLight = new THREE.PointLight('#ff9472', 0, 85, 1.5);
      gzLight.position.set(-38, 12, 0);
      gzGroup.add(gzLight);
      nightLights.push({ light: gzLight, baseIntensity: 12 });

      root.add(gzGroup);
      colliders.push(physics.addStaticCuboid(gzX, gzY + 9, gzZ - 26, 33, 9, 7, 0));
      colliders.push(physics.addStaticCuboid(gzX, gzY + 8.5, gzZ + 26, 33, 8.5, 7, 0));
      colliders.push(physics.addStaticCuboid(gzX - 27, gzY + 10, gzZ, 7, 10, 26, 0));
      colliders.push(physics.addStaticCuboid(gzX + 27, gzY + 9, gzZ, 7, 9, 26, 0));
    }
  }

  // =========================================================================
  // 3. HASSELBACHPLATZ (Grand Gründerzeit Roundabout & Fountain)
  // =========================================================================
  {
    const hpX = -472;
    const hpZ = 434;
    const hpY = worldData.getGroundHeight(hpX, hpZ);
    if (!(await tryLoadOverride('hasselbachplatz', hpX, hpY, hpZ))) {
      const hpGroup = new THREE.Group();
      hpGroup.position.set(hpX, hpY, hpZ);

      const island = new THREE.Mesh(new THREE.CylinderGeometry(16.5, 17.5, 0.45, 28), sandstoneMat);
      island.position.y = 0.22;
      island.receiveShadow = true;
      hpGroup.add(island);

      const basinRim = new THREE.Mesh(new THREE.TorusGeometry(6.2, 0.55, 10, 24), sandstoneMat);
      basinRim.rotation.x = Math.PI / 2;
      basinRim.position.y = 0.65;
      hpGroup.add(basinRim);

      const waterDisc = new THREE.Mesh(
        new THREE.CylinderGeometry(5.9, 5.9, 0.25, 24),
        new THREE.MeshStandardMaterial({ color: '#1d5669', roughness: 0.12, metalness: 0.35 }),
      );
      waterDisc.position.y = 0.55;
      hpGroup.add(waterDisc);

      const obelisk = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.5, 7.2, 8), sandstoneMat);
      obelisk.position.y = 3.8;
      obelisk.castShadow = true;
      hpGroup.add(obelisk);

      const finial = new THREE.Mesh(new THREE.SphereGeometry(0.7, 10, 10), goldMat);
      finial.position.y = 7.7;
      hpGroup.add(finial);

      const hpLight = new THREE.PointLight('#ffd28a', 0, 70, 1.5);
      hpLight.position.y = 8.8;
      hpGroup.add(hpLight);
      nightLights.push({ light: hpLight, baseIntensity: 10 });

      root.add(hpGroup);
      colliders.push(physics.addStaticCuboid(hpX, hpY + 1.5, hpZ, 6.5, 1.5, 6.5, 0));
    }
  }

  // =========================================================================
  // 4. STERNBRÜCKE & FÜRSTENWALL (Steel Parabolic Arch Bridge + Dom Vista)
  // =========================================================================
  {
    const sbX = 360;
    const sbZ = 367;
    if (!(await tryLoadOverride('sternbruecke', sbX, 0, sbZ))) {
      const sbGroup = new THREE.Group();
      const deckY = 8.6;

      // Twin steel parabolic arches spanning Stromelbe (x: 280..445)
      for (const zSide of [-8.2, 8.2]) {
        const curvePts: THREE.Vector3[] = [];
        for (let i = 0; i <= 24; i++) {
          const t = i / 24;
          const x = 278 + t * 168;
          const archH = Math.sin(t * Math.PI) * 21.5;
          curvePts.push(new THREE.Vector3(x, deckY + archH, sbZ + zSide));
        }
        const archCurve = new THREE.CatmullRomCurve3(curvePts);
        const archMesh = new THREE.Mesh(new THREE.TubeGeometry(archCurve, 28, 0.72, 8, false), steelMat);
        archMesh.castShadow = true;
        sbGroup.add(archMesh);

        // Vertical steel suspender cables + bridge deck railings
        for (let x = 292; x <= 432; x += 14) {
          const t = (x - 278) / 168;
          const h = Math.sin(t * Math.PI) * 21.5;
          const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, h, 5), steelMat);
          cable.position.set(x, deckY + h * 0.5, sbZ + zSide);
          sbGroup.add(cable);
        }

        const rail = new THREE.Mesh(new THREE.BoxGeometry(176, 1.1, 0.25), steelMat);
        rail.position.set(362, deckY + 0.65, sbZ + zSide);
        sbGroup.add(rail);
      }

      // Crosswind portal bracing above arches
      for (let x = 320; x <= 404; x += 28) {
        const t = (x - 278) / 168;
        const h = Math.sin(t * Math.PI) * 21.5;
        const brace = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.65, 16.4), steelMat);
        brace.position.set(x, deckY + h, sbZ);
        sbGroup.add(brace);
      }

      // Massive stone bridge piers in Elbe riverbed
      for (const px of [276, 448]) {
        const pier = new THREE.Mesh(new THREE.BoxGeometry(5.5, 13, 19), sandstoneMat);
        pier.position.set(px, 3.0, sbZ);
        pier.castShadow = true;
        sbGroup.add(pier);
      }

      // Fürstenwall historic sandstone retaining bastion wall along the Elbe escarpment
      const fwWall = new THREE.Mesh(new THREE.BoxGeometry(7.5, 10.5, 290), sandstoneMat);
      fwWall.position.set(168, 7.2, 110);
      fwWall.castShadow = true;
      fwWall.receiveShadow = true;
      sbGroup.add(fwWall);

      const sbLight = new THREE.PointLight('#ffcf87', 0, 120, 1.4);
      sbLight.position.set(362, deckY + 14, sbZ);
      sbGroup.add(sbLight);
      nightLights.push({ light: sbLight, baseIntensity: 14 });

      root.add(sbGroup);
      // Bridge side railing colliders so cars stay safely on deck over Stromelbe
      colliders.push(physics.addStaticCuboid(362, deckY + 1.4, sbZ - 8.4, 88, 1.4, 0.4, 0));
      colliders.push(physics.addStaticCuboid(362, deckY + 1.4, sbZ + 8.4, 88, 1.4, 0.4, 0));
    }
  }

  // =========================================================================
  // 5. JAHRTAUSENDTURM IM ELBAUENPARK (60m Slanted Timber Geodesic Cone)
  // =========================================================================
  {
    const jtX = 2180;
    const jtZ = -1569;
    const jtY = worldData.getGroundHeight(jtX, jtZ);
    if (!(await tryLoadOverride('jahrtausendturm', jtX, jtY, jtZ))) {
      const jtGroup = new THREE.Group();
      jtGroup.position.set(jtX, jtY, jtZ);

      // Slanted timber shell (leaning toward West/Elbe)
      const tiltGroup = new THREE.Group();
      tiltGroup.rotation.z = 0.14;

      const towerCone = new THREE.Mesh(new THREE.CylinderGeometry(3.8, 18.5, 54, 16, 1), timberMat);
      towerCone.position.y = 27;
      towerCone.castShadow = true;
      towerCone.receiveShadow = true;
      tiltGroup.add(towerCone);

      // Structural dark timber/steel diagonal rings
      for (let ringY = 8; ringY <= 48; ringY += 8) {
        const r = 18.5 - (ringY / 54) * 14.7 + 0.35;
        const ring = new THREE.Mesh(new THREE.TorusGeometry(r, 0.38, 6, 20), darkSlateMat);
        ring.rotation.x = Math.PI / 2;
        ring.position.y = ringY;
        tiltGroup.add(ring);
      }

      // Summit panoramic observation deck & spire
      const crown = new THREE.Mesh(new THREE.CylinderGeometry(5.2, 4.2, 4.5, 16), glassGlowMat);
      crown.position.y = 54.5;
      tiltGroup.add(crown);

      const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.45, 7.5, 6), steelMat);
      spire.position.y = 60.5;
      tiltGroup.add(spire);

      jtGroup.add(tiltGroup);

      const jtLight = new THREE.PointLight('#ffaa60', 0, 110, 1.4);
      jtLight.position.set(-10, 56, 0);
      jtGroup.add(jtLight);
      nightLights.push({ light: jtLight, baseIntensity: 14 });

      root.add(jtGroup);
      colliders.push(physics.addStaticCuboid(jtX, jtY + 14, jtZ, 15, 14, 15, 0));
    }
  }

  // =========================================================================
  // 6. MAGDEBURGER RING (B71) (Expressway Gantries, Jersey Median & Guardrails)
  // =========================================================================
  {
    const b71X = -1469;
    const b71Z = -312;
    const b71Y = worldData.getGroundHeight(b71X, b71Z);
    if (!(await tryLoadOverride('magdeburger_ring', b71X, b71Y, b71Z))) {
      const ringGroup = new THREE.Group();
      const signTex1 = makeSignTexture('B 71  Magdeburger Ring', 'Zentrum · Domplatz · A2', '#1d56a8', '#ffffff');
      const signTex2 = makeSignTexture('Ausfahrt Stadtfeld', 'Olvenstedter Str. · 300 m', '#f1c232', '#111111');
      disposables.push(signTex1, signTex2);

      const signMat1 = new THREE.MeshStandardMaterial({ map: signTex1, roughness: 0.4, emissive: '#103160', emissiveIntensity: 0.25 });
      const signMat2 = new THREE.MeshStandardMaterial({ map: signTex2, roughness: 0.4, emissive: '#6e5610', emissiveIntensity: 0.2 });
      disposables.push(signMat1, signMat2);

      // Two expressway overhead sign gantries along B71
      for (const [gx, gz, sMat] of [
        [b71X, b71Z - 45, signMat1],
        [b71X + 4, b71Z + 120, signMat2],
      ] as const) {
        const gy = worldData.getGroundHeight(gx, gz);
        const gantry = new THREE.Group();
        gantry.position.set(gx, gy, gz);

        for (const px of [-11.5, 11.5]) {
          const post = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.3, 8.5, 8), steelMat);
          post.position.set(px, 4.25, 0);
          post.castShadow = true;
          gantry.add(post);
        }

        const truss = new THREE.Mesh(new THREE.BoxGeometry(24, 0.75, 0.75), steelMat);
        truss.position.set(0, 8.2, 0);
        gantry.add(truss);

        const board = new THREE.Mesh(new THREE.BoxGeometry(9.2, 3.2, 0.2), sMat);
        board.position.set(0, 7.6, 0.45);
        gantry.add(board);

        ringGroup.add(gantry);
      }

      // Steel median barrier along 400m high-speed B71 straightaway
      for (let dz = -200; dz <= 200; dz += 40) {
        const gz = b71Z + dz;
        const gy = worldData.getGroundHeight(b71X, gz);
        const barrier = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.85, 38), steelMat);
        barrier.position.set(b71X + 0.5, gy + 0.42, gz);
        ringGroup.add(barrier);
      }

      root.add(ringGroup);
    }
  }

  return {
    group: root,
    updateNightLights: (nightIntensity: number) => {
      for (const nl of nightLights) {
        nl.light.intensity = nl.baseIntensity * nightIntensity;
      }
      for (const em of emissiveMaterials) {
        em.mat.emissiveIntensity = 0.08 + em.baseEmit * nightIntensity;
      }
      void SHARED_WORLD_UNIFORMS;
    },
    dispose: () => {
      for (const c of colliders) physics.removeCollider(c);
      for (const d of disposables) d.dispose();
    },
  };
}
