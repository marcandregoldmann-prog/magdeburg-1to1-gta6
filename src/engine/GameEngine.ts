import * as THREE from 'three';
import { ASSET_MANIFEST, type LandmarkId, type VehicleClassId } from '../config/assets';
import { SoundEngine } from '../audio/SoundEngine';
import { InputManager } from '../input/InputManager';
import { WeatherSystem } from '../lighting/WeatherSystem';
import { PhysicsWorld } from '../physics/PhysicsWorld';
import { PlayerController } from '../player/PlayerController';
import { VehicleManager, type VehicleInstance } from '../vehicles/VehicleManager';
import { WeaponSystem } from '../weapons/WeaponSystem';
import { ChunkManager } from '../world/ChunkManager';
import { createElbeWater, type ElbeWaterSystem } from '../world/ElbeWater';
import { createHeroLandmarks, type HeroLandmarksResult } from '../world/landmarks/HeroLandmarks';
import { createProceduralTexturePack, type ProceduralTexturePack } from '../world/ProceduralTextures';
import { createTerrainMesh, type TerrainMeshResult } from '../world/TerrainBuilder';
import { WorldData } from '../world/WorldData';
import { AssetManager } from './AssetManager';
import { CameraRig } from './CameraRig';
import { PostProcessPipeline } from './PostProcessPipeline';
import { debugStore } from '../debug/DebugStore';
import type {
  DrivingCameraMode,
  GameHudSnapshot,
  LoadProgressState,
  QualityPreset,
  VehicleSteerControlMode,
  WeaponId,
  WeatherMode,
} from './types';

export type { LoadProgressState };

export class GameEngine {
  readonly canvas: HTMLCanvasElement;
  readonly renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly cameraRig: CameraRig;
  readonly postProcess: PostProcessPipeline;
  readonly assets: AssetManager;
  readonly sound: SoundEngine;
  readonly input: InputManager;
  readonly weather: WeatherSystem;

  private worldData!: WorldData;
  private physics!: PhysicsWorld;
  private terrain!: TerrainMeshResult;
  private water!: ElbeWaterSystem;
  private procTex!: ProceduralTexturePack;
  private chunks!: ChunkManager;
  private landmarks!: HeroLandmarksResult;
  private player!: PlayerController;
  private vehicles!: VehicleManager;
  private weapons!: WeaponSystem;

  private playerMode: 'foot' | 'vehicle' = 'foot';
  private drivingCameraMode: DrivingCameraMode = 'wide';
  private quality: QualityPreset = 'sharp_2k';
  private steerMode: VehicleSteerControlMode = 'buttons';
  private showPerf = false;

  private rafId = 0;
  private running = false;
  private lastTime = 0;
  private elapsed = 0;
  private hudEmitAccum = 0;
  private fpsFrames = 0;
  private fpsTime = 0;
  private currentFps = 60;
  private webglErrors: string[] = [];
  private isSoftwareGpu = false;

  private onHudUpdate: ((snap: GameHudSnapshot) => void) | null = null;
  private onToggleMapModal: (() => void) | null = null;

  constructor(
    canvas: HTMLCanvasElement,
    callbacks: {
      onHudUpdate?: (snap: GameHudSnapshot) => void;
      onToggleMapModal?: () => void;
    } = {},
  ) {
    this.canvas = canvas;
    this.onHudUpdate = callbacks.onHudUpdate ?? null;
    this.onToggleMapModal = callbacks.onToggleMapModal ?? null;

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: false,
      powerPreference: 'high-performance',
      stencil: false,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const gl = this.renderer.getContext();
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    const rName = dbg
      ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '')
      : String(gl.getParameter(gl.RENDERER) || '');
    this.isSoftwareGpu = /SwiftShader|llvmpipe|Software/i.test(rName);
    debugStore.setWebGLInfo(this.renderer.capabilities.isWebGL2, rName);

    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.webglErrors.push('WebGL context lost');
      debugStore.setContextLost(true);
    });
    canvas.addEventListener('webglcontextrestored', () => {
      debugStore.setContextLost(false);
    });

    this.scene = new THREE.Scene();
    this.cameraRig = new CameraRig(window.innerWidth / Math.max(1, window.innerHeight));
    this.postProcess = new PostProcessPipeline(this.renderer, this.scene, this.cameraRig.camera);
    this.assets = new AssetManager(this.renderer);
    this.sound = new SoundEngine();
    this.weather = new WeatherSystem(this.renderer, this.scene);
    if (this.isSoftwareGpu) {
      this.weather.setShadowResolution(1024);
    }

    this.input = new InputManager({
      onInteract: () => this.interactVehicle(),
      onCameraCycle: () => this.cycleDrivingCamera(),
      onWeaponCycle: () => this.cycleWeapon(),
      onLightsToggle: () => this.toggleLights(),
      onSirenToggle: () => this.toggleSiren(),
      onReload: () => this.reloadWeapon(),
      onToggleMap: () => this.onToggleMapModal?.(),
      onSelectWeaponIndex: (idx) => this.weapons?.selectWeaponByIndex(idx),
    });
    this.input.attachCanvas(canvas);

    this.handleResize();
    window.addEventListener('resize', this.handleResize);
  }

  private handleResize = (): void => {
    const w = window.innerWidth;
    const h = Math.max(1, window.innerHeight);
    this.cameraRig.setAspect(w / h);
    this.postProcess.resize(w, h);
  };

  async init(onProgress: (state: LoadProgressState) => void): Promise<void> {
    try {
      onProgress({ ready: false, progress: 8, stage: 'Lade reale 1:1 Magdeburg-Geodaten (LVermGeo LoD2 & OSM)...' });
      this.worldData = await WorldData.load();
      debugStore.log(
        'info',
        `Geodaten: ${this.worldData.data.meta.counts.buildings} Gebäude, ${this.worldData.data.meta.counts.roads} Straßen`,
      );

      onProgress({ ready: false, progress: 26, stage: 'Initialisiere Rapier3D-Physik-Engine (WASM)...' });
      this.physics = await PhysicsWorld.create();

      onProgress({ ready: false, progress: 42, stage: 'Erzeuge Elbufer-Topographie & GLSL-Elbwasser...' });
      this.terrain = await createTerrainMesh(this.worldData, this.assets);
      this.scene.add(this.terrain.mesh);
      this.physics.addStaticTrimesh(this.terrain.colliderVertices, this.terrain.colliderIndices);

      this.water = createElbeWater(this.worldData);
      this.scene.add(this.water.mesh);

      onProgress({ ready: false, progress: 58, stage: 'Synthetisiere PBR-Fassaden & Interior-Mapping-Atlanten...' });
      this.procTex = createProceduralTexturePack(this.renderer);
      this.chunks = new ChunkManager(this.worldData, this.assets, this.physics, this.procTex);
      this.scene.add(this.chunks.group);

      onProgress({ ready: false, progress: 72, stage: 'Konstruiere 6 Magdeburger Hero-Wahrzeichen...' });
      this.landmarks = await createHeroLandmarks(this.worldData, this.assets, this.physics);
      this.scene.add(this.landmarks.group);

      // Spawn directly at Magdeburger Domplatz looking across the square toward the twin spires
      const startX = -24;
      const startZ = -32;
      const startY = Math.max(1.5, this.worldData.getGroundHeight(startX, startZ)) + 0.15;

      onProgress({ ready: false, progress: 84, stage: 'Lade Charakter-Rig, Waffen & 5 Fahrzeugklassen...' });
      this.player = new PlayerController(this.physics, startX, startY, startZ);
      this.scene.add(this.player.group);
      await this.player.loadCharacterModel(this.assets);

      this.weapons = new WeaponSystem(
        this.scene,
        this.physics,
        this.sound,
        this.player.weaponSocket,
      );

      this.vehicles = new VehicleManager(this.scene, this.physics, this.assets, this.worldData);
      await this.vehicles.spawnStarterFleet();

      onProgress({ ready: false, progress: 94, stage: 'Streame Domplatz-Chunks & lade HDRI-Himmel...' });
      this.chunks.update(startX, startZ);
      await Promise.all([
        this.assets.loadHdri(ASSET_MANIFEST.hdris.golden_hour),
        this.assets.loadHdri(ASSET_MANIFEST.hdris.windy_changeable),
        this.assets.loadHdri(ASSET_MANIFEST.hdris.night),
      ]);
      this.setWeather('golden_hour');
      this.cameraRig.snapTo(startX, startY, startZ, Math.PI + 0.24);

      this.exposeDebugApi();
      debugStore.log('info', 'Szene bereit am Magdeburger Domplatz');
      onProgress({ ready: true, progress: 100, stage: 'Bereit am Magdeburger Domplatz!' });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.webglErrors.push(message);
      onProgress({ ready: false, progress: 0, stage: 'Fehler beim Laden', error: message });
      throw err;
    }
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.lastTime = performance.now();
    this.emitHudSnapshot();
    const tick = (now: number) => {
      if (!this.running) return;
      const rawDt = Math.max(0.001, (now - this.lastTime) / 1000);
      const dt = Math.min(0.05, rawDt);
      this.lastTime = now;
      this.elapsed += dt;
      this.updateFrame(dt, rawDt);
      if (this.isSoftwareGpu) {
        window.setTimeout(() => {
          if (this.running) this.rafId = requestAnimationFrame(tick);
        }, 120);
      } else {
        this.rafId = requestAnimationFrame(tick);
      }
    };
    this.rafId = requestAnimationFrame(tick);
  }

  private updateFrame(dt: number, rawDt: number): void {
    this.input.update();
    const { dx, dy } = this.input.consumeLookDelta();
    this.cameraRig.applyLookDelta(dx, dy);

    const activeVeh = this.vehicles.getActiveVehicle();
    if (this.playerMode === 'vehicle' && !activeVeh) {
      this.playerMode = 'foot';
      this.player.setVisible(true);
    }

    if (this.playerMode === 'foot') {
      this.player.update(
        dt,
        this.input.moveX,
        this.input.moveY,
        this.input.sprint,
        this.input.jump,
        this.input.aim,
        this.input.fire,
        this.cameraRig.yaw,
      );
    }

    // Physics fixed-timestep sub-stepping
    this.physics.step(dt, (subDt) => {
      this.vehicles.stepPhysics(
        subDt,
        this.playerMode === 'vehicle' ? this.input.throttle : 0,
        this.playerMode === 'vehicle' ? this.input.brake : 0,
        this.playerMode === 'vehicle' ? this.input.steer : 0,
        this.playerMode === 'vehicle' ? this.input.handbrake : false,
      );
    });

    this.vehicles.updateVisuals(this.elapsed, this.playerMode === 'vehicle' && this.input.brake > 0.1);

    // Determine active player world position
    let focusX = 0;
    let focusY = 12;
    let focusZ = 0;
    let headingYaw = this.player.getYaw();
    let speedKmh = 0;

    if (this.playerMode === 'vehicle' && activeVeh) {
      const t = activeVeh.body.translation();
      focusX = t.x;
      focusY = t.y;
      focusZ = t.z;
      headingYaw = this.vehicles.getVehicleYaw(activeVeh);
      speedKmh = activeVeh.speedKmh;
      this.player.teleport(t.x, t.y + 400, t.z);
    } else {
      const p = this.player.getPosition();
      focusX = p.x;
      focusY = p.y;
      focusZ = p.z;
    }

    // Weapons (on foot only)
    this.weapons.update(
      dt,
      this.playerMode === 'foot',
      this.input.fire,
      this.input.aim,
      this.cameraRig,
      this.player.getPosition(),
      this.player.getColliderHandle(),
    );

    // Camera Rig with Rapier obstacle raycast
    const excludeBody = this.playerMode === 'vehicle' && activeVeh ? activeVeh.body.handle : undefined;
    const excludeCol = this.playerMode === 'foot' ? this.player.getColliderHandle() : undefined;
    this.cameraRig.update(
      dt,
      {
        x: focusX,
        y: focusY,
        z: focusZ,
        headingYaw,
        speedKmh,
        mode: this.playerMode,
        aiming: this.input.aim,
        drivingCameraMode: this.drivingCameraMode,
      },
      (ox, oy, oz, rdx, rdy, rdz, maxD) => {
        const hit = this.physics.castRay(ox, oy, oz, rdx, rdy, rdz, maxD, excludeCol, excludeBody);
        return hit ? hit.distance : null;
      },
    );

    // Chunk streaming, atmosphere, night landmarks & audio
    this.chunks.update(focusX, focusZ);
    this.weather.update(
      dt,
      this.elapsed,
      focusX,
      focusY,
      focusZ,
      this.chunks.getActiveLampPositions(),
      this.water,
    );
    this.landmarks.updateNightLights(
      this.weather.getMode() === 'night'
        ? 1.0
        : this.weather.getMode() === 'rain_wet'
          ? 0.38
          : this.weather.getMode() === 'golden_hour'
            ? 0.14
            : 0.0,
    );

    this.sound.updateVehicleAudio(
      this.playerMode === 'vehicle' && Boolean(activeVeh),
      activeVeh?.spec.id ?? null,
      speedKmh,
      this.input.throttle,
      activeVeh?.driftSlip ?? 0,
      Boolean(activeVeh?.sirenActive),
      dt,
    );

    this.postProcess.render(dt);

    // FPS counter (true wall-clock) & throttled HUD snapshot (20 Hz)
    this.fpsFrames++;
    this.fpsTime += rawDt;
    if (this.fpsTime >= 0.5) {
      this.currentFps = Math.max(1, Math.round(this.fpsFrames / this.fpsTime));
      this.fpsFrames = 0;
      this.fpsTime = 0;
    }

    this.hudEmitAccum += rawDt;
    if (this.hudEmitAccum >= 0.05) {
      this.hudEmitAccum = 0;
      this.emitHudSnapshot();
    }
  }

  private emitHudSnapshot(): void {
    if (!this.onHudUpdate) return;
    const activeVeh = this.vehicles.getActiveVehicle();
    const pPos =
      this.playerMode === 'vehicle' && activeVeh
        ? activeVeh.body.translation()
        : this.player.getPosition();

    const nearVeh: VehicleInstance | null =
      this.playerMode === 'foot'
        ? this.vehicles.findNearestVehicle(pPos.x, pPos.y, pPos.z, 5.2)
        : null;

    const vehiclesOnMap = this.vehicles.vehicles.map((v) => {
      const t = v.body.translation();
      return {
        id: v.id,
        classId: v.spec.id,
        label: v.spec.label,
        x: t.x,
        z: t.z,
        yaw: this.vehicles.getVehicleYaw(v),
        isPolice: v.spec.isPolice,
      };
    });

    const snap: GameHudSnapshot = {
      playerMode: this.playerMode,
      playerX: pPos.x,
      playerY: pPos.y,
      playerZ: pPos.z,
      playerYaw:
        this.playerMode === 'vehicle' && activeVeh
          ? this.vehicles.getVehicleYaw(activeVeh)
          : this.player.getYaw(),
      cameraYaw: this.cameraRig.yaw,
      district: this.worldData.getDistrictLabel(pPos.x, pPos.z),
      nearbyVehicle: nearVeh
        ? { id: nearVeh.id, label: nearVeh.spec.label, classId: nearVeh.spec.id }
        : null,
      activeVehicle:
        this.playerMode === 'vehicle' && activeVeh
          ? {
              id: activeVeh.id,
              classId: activeVeh.spec.id,
              label: activeVeh.spec.label,
              speedKmh: Math.round(activeVeh.speedKmh),
              gear: activeVeh.gear,
              lightsOn: activeVeh.lightsOn,
              sirenActive: activeVeh.sirenActive,
              isPolice: activeVeh.spec.isPolice,
              cameraMode: this.drivingCameraMode,
            }
          : null,
      weapon: this.weapons.getHudState(this.input.aim),
      weather: this.weather.getMode(),
      autoCycle: this.weather.isAutoCycle(),
      quality: this.quality,
      steerMode: this.steerMode,
      muted: this.sound.isMuted(),
      showPerf: this.showPerf,
      fps: this.currentFps,
      drawCalls: this.postProcess.sceneDrawCalls,
      triangles: this.postProcess.sceneTriangles,
      activeChunks: this.chunks.getActiveChunkCount(),
      renderResolution: this.postProcess.getResolutionLabel(),
      vehiclesOnMap,
      dataSources: {
        buildings: this.worldData.data.meta.sources.buildings,
        streetsAndWater: this.worldData.data.meta.sources.streetsAndWater,
        elevation: this.worldData.data.meta.sources.elevation,
        buildingCount: this.worldData.data.meta.counts.buildings,
        roadCount: this.worldData.data.meta.counts.roads,
      },
    };

    this.onHudUpdate(snap);
  }

  // --- Interactive Actions ---
  getWorldData(): WorldData {
    return this.worldData;
  }

  setWeather(mode: WeatherMode): void {
    this.weather.setMode(mode, this.postProcess, this.water);
    const hdriUrl = ASSET_MANIFEST.hdris[mode];
    void this.assets.loadHdri(hdriUrl).then((tex) => {
      if (this.weather.getMode() === mode) {
        this.weather.setHdriEnvironment(tex);
      }
    });
    this.emitHudSnapshot();
  }

  setAutoCycle(enabled: boolean): void {
    this.weather.setAutoCycle(enabled);
    this.emitHudSnapshot();
  }

  setQuality(preset: QualityPreset): void {
    this.quality = preset;
    const { shadowMapSize } = this.postProcess.setQuality(preset);
    this.weather.setShadowResolution(shadowMapSize);
    this.emitHudSnapshot();
  }

  setSteerMode(mode: VehicleSteerControlMode): void {
    this.steerMode = mode;
    this.emitHudSnapshot();
  }

  setMuted(muted: boolean): void {
    this.sound.setMuted(muted);
    this.emitHudSnapshot();
  }

  setShowPerf(show: boolean): void {
    this.showPerf = show;
    this.emitHudSnapshot();
  }

  interactVehicle(): void {
    this.sound.unlock();
    if (this.playerMode === 'vehicle') {
      const veh = this.vehicles.getActiveVehicle();
      this.vehicles.setActiveVehicle(null);
      this.playerMode = 'foot';
      if (veh) {
        const t = veh.body.translation();
        const yaw = this.vehicles.getVehicleYaw(veh);
        // Step out cleanly to the left driver door
        const leftX = -Math.cos(yaw) * (veh.spec.width * 0.5 + 1.15);
        const leftZ = Math.sin(yaw) * (veh.spec.width * 0.5 + 1.15);
        const ex = t.x + leftX;
        const ez = t.z + leftZ;
        const ey = Math.max(t.y - 0.3, this.worldData.getGroundHeight(ex, ez) + 0.15);
        this.player.teleport(ex, ey, ez, yaw);
      }
      this.player.setVisible(true);
      this.sound.playDoorToggle();
      this.emitHudSnapshot();
      return;
    }

    const p = this.player.getPosition();
    const near = this.vehicles.findNearestVehicle(p.x, p.y, p.z, 5.2);
    if (near) {
      this.vehicles.setActiveVehicle(near.id);
      this.playerMode = 'vehicle';
      this.player.setVisible(false);
      this.sound.playDoorToggle();
      this.emitHudSnapshot();
    }
  }

  async spawnVehicle(classId: VehicleClassId, autoEnter = false): Promise<void> {
    this.sound.unlock();
    const activeVeh = this.vehicles.getActiveVehicle();
    const p =
      this.playerMode === 'vehicle' && activeVeh
        ? activeVeh.body.translation()
        : this.player.getPosition();

    // Place on nearest road slightly ahead of player
    const fwdX = -Math.sin(this.cameraRig.yaw) * 6;
    const fwdZ = -Math.cos(this.cameraRig.yaw) * 6;
    const spawned = await this.vehicles.spawnNearRoad(classId, p.x + fwdX, p.z + fwdZ);

    if (autoEnter) {
      this.vehicles.setActiveVehicle(spawned.id);
      this.playerMode = 'vehicle';
      this.player.setVisible(false);
    }
    this.emitHudSnapshot();
  }

  cycleDrivingCamera(): void {
    const order: DrivingCameraMode[] = ['wide', 'close', 'hood'];
    const next = order[(order.indexOf(this.drivingCameraMode) + 1) % order.length];
    this.drivingCameraMode = next;
    this.emitHudSnapshot();
  }

  toggleLights(): void {
    this.sound.unlock();
    this.vehicles.toggleActiveLights();
    this.emitHudSnapshot();
  }

  toggleSiren(): void {
    this.sound.unlock();
    this.vehicles.toggleActiveSiren();
    this.emitHudSnapshot();
  }

  cycleWeapon(): void {
    this.weapons.cycleWeapon();
    this.emitHudSnapshot();
  }

  selectWeapon(id: WeaponId): void {
    this.weapons.selectWeapon(id);
    this.emitHudSnapshot();
  }

  reloadWeapon(): void {
    this.weapons.reload();
    this.emitHudSnapshot();
  }

  fastTravelToLandmark(id: LandmarkId): void {
    const lm = this.worldData.data.landmarks.find((l) => l.id === id);
    if (!lm) return;
    const [sx, sz] = lm.spawnPos;
    const sy = Math.max(1.4, this.worldData.getGroundHeight(sx, sz)) + 0.3;

    // Aim camera directly toward the landmark
    const toLmYaw = Math.atan2(-(lm.pos[0] - sx), -(lm.pos[1] - sz));

    const activeVeh = this.vehicles.getActiveVehicle();
    if (this.playerMode === 'vehicle' && activeVeh) {
      const road = this.worldData.findNearestDrivableRoad(sx, sz);
      activeVeh.body.setTranslation({ x: road.x, y: road.y + 1.0, z: road.z }, true);
      activeVeh.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      activeVeh.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
      activeVeh.body.setRotation(
        { x: 0, y: Math.sin(road.yaw * 0.5), z: 0, w: Math.cos(road.yaw * 0.5) },
        true,
      );
      this.chunks.update(road.x, road.z);
      this.cameraRig.snapTo(road.x, road.y + 1.0, road.z, toLmYaw);
    } else {
      this.player.teleport(sx, sy, sz, toLmYaw);
      this.chunks.update(sx, sz);
      this.cameraRig.snapTo(sx, sy, sz, toLmYaw);
    }
    this.emitHudSnapshot();
  }

  private exposeDebugApi(): void {
    (window as unknown as Record<string, unknown>).__MAGDEBURG_GAME__ = {
      getState: () => ({
        playerMode: this.playerMode,
        playerPos:
          this.playerMode === 'vehicle' && this.vehicles.getActiveVehicle()
            ? this.vehicles.getActiveVehicle()!.body.translation()
            : this.player.getPosition(),
        district: this.worldData.getDistrictLabel(
          this.player.getPosition().x,
          this.player.getPosition().z,
        ),
        weather: this.weather.getMode(),
        quality: this.quality,
        fps: this.currentFps,
        drawCalls: this.postProcess.sceneDrawCalls,
        activeChunks: this.chunks.getActiveChunkCount(),
        vehicleCount: this.vehicles.vehicles.length,
        activeVehicle: this.vehicles.getActiveVehicle()?.spec.id ?? null,
        speedKmh: this.vehicles.getActiveVehicle()?.speedKmh ?? 0,
        webglErrors: this.webglErrors,
      }),
      setWeather: (m: WeatherMode) => this.setWeather(m),
      setQuality: (q: QualityPreset) => this.setQuality(q),
      fastTravel: (id: LandmarkId) => this.fastTravelToLandmark(id),
      spawnVehicle: (cls: VehicleClassId, enter = true) => this.spawnVehicle(cls, enter),
      interactVehicle: () => this.interactVehicle(),
      toggleLights: () => this.toggleLights(),
      toggleSiren: () => this.toggleSiren(),
      selectWeapon: (w: WeaponId) => this.selectWeapon(w),
      triggerAction: (opts: { throttle?: number; fire?: boolean }) => {
        if (opts.throttle !== undefined) {
          this.input.setTouchVehicle(opts.throttle, 0, 0, false);
        }
        if (opts.fire !== undefined) {
          this.input.setTouchFire(opts.fire);
        }
      },
    };
  }

  dispose(): void {
    this.running = false;
    cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this.handleResize);
    this.input.dispose();
    this.chunks?.dispose();
    this.landmarks?.dispose();
    this.terrain?.dispose();
    this.water?.dispose();
    this.procTex?.dispose();
    this.weather.dispose();
    this.assets.dispose();
    this.postProcess.dispose();
    this.renderer.dispose();
  }
}
