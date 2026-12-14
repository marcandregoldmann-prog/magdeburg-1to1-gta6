import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import type { VehicleClassId } from '../config/assets';
import type { AssetManager } from '../engine/AssetManager';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import type { WorldData } from '../world/WorldData';
import { SHARED_WORLD_UNIFORMS } from '../world/SharedShaderUniforms';
import { buildVehicleVisuals, type BuiltVehicleVisuals } from './VehicleMeshBuilder';
import { VEHICLE_SPECS, type VehicleSpec } from './VehicleSpecs';

export interface VehicleInstance {
  id: string;
  spec: VehicleSpec;
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
  controller: RAPIER.DynamicRayCastVehicleController;
  visuals: BuiltVehicleVisuals;
  lightsOn: boolean;
  sirenActive: boolean;
  speedKmh: number;
  gear: string;
  driftSlip: number;
  steerAngle: number;
}

export class VehicleManager {
  readonly vehicles: VehicleInstance[] = [];
  private scene: THREE.Scene;
  private physics: PhysicsWorld;
  private assets: AssetManager;
  private worldData: WorldData;
  private nextId = 1;
  private activeVehicleId: string | null = null;

  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly wheelSpinQuat = new THREE.Quaternion();
  private readonly wheelSteerQuat = new THREE.Quaternion();
  private readonly xAxis = new THREE.Vector3(1, 0, 0);
  private readonly yAxis = new THREE.Vector3(0, 1, 0);

  constructor(
    scene: THREE.Scene,
    physics: PhysicsWorld,
    assets: AssetManager,
    worldData: WorldData,
  ) {
    this.scene = scene;
    this.physics = physics;
    this.assets = assets;
    this.worldData = worldData;
  }

  async spawnStarterFleet(): Promise<void> {
    // Spawn all 5 Magdeburg vehicle classes neatly along Domplatz & nearby streets
    const anchors: { cls: VehicleClassId; x: number; z: number }[] = [
      { cls: 'police', x: 18, z: -48 },
      { cls: 'sports', x: -12, z: -68 },
      { cls: 'compact', x: 42, z: -38 },
      { cls: 'suv', x: -24, z: -18 },
      { cls: 'van', x: 58, z: -12 },
    ];
    for (const a of anchors) {
      await this.spawnNearRoad(a.cls, a.x, a.z);
    }
  }

  async spawnNearRoad(classId: VehicleClassId, targetX: number, targetZ: number): Promise<VehicleInstance> {
    const road = this.worldData.findNearestDrivableRoad(targetX, targetZ);
    // Slight forward jitter if another vehicle already sits on the exact spot
    let sx = road.x;
    let sz = road.z;
    for (let attempt = 0; attempt < 6; attempt++) {
      const tooClose = this.vehicles.some((v) => {
        const p = v.body.translation();
        return Math.hypot(p.x - sx, p.z - sz) < 5.5;
      });
      if (!tooClose) break;
      sx += -Math.sin(road.yaw) * 6.5;
      sz += -Math.cos(road.yaw) * 6.5;
    }
    const sy = Math.max(1.2, this.worldData.getGroundHeight(sx, sz)) + 0.95;
    return this.spawnAt(classId, sx, sy, sz, road.yaw);
  }

  async spawnAt(
    classId: VehicleClassId,
    x: number,
    y: number,
    z: number,
    yaw: number,
  ): Promise<VehicleInstance> {
    const spec = VEHICLE_SPECS[classId];
    const id = `${classId}_${this.nextId++}`;

    // Cap total world vehicles at 8 for crisp mobile performance
    if (this.vehicles.length >= 8) {
      const oldest = this.vehicles.find((v) => v.id !== this.activeVehicleId);
      if (oldest) this.removeVehicle(oldest.id);
    }

    const bodyDesc = RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(x, y, z)
      .setRotation({ x: 0, y: Math.sin(yaw * 0.5), z: 0, w: Math.cos(yaw * 0.5) })
      .setLinearDamping(0.08)
      .setAngularDamping(0.45)
      .setCanSleep(false);

    const body = this.physics.world.createRigidBody(bodyDesc);
    const colDesc = RAPIER.ColliderDesc.cuboid(spec.width * 0.46, 0.34, spec.length * 0.46)
      .setTranslation(0, -0.05, 0)
      .setMass(spec.mass)
      .setFriction(0.5)
      .setRestitution(0.05);
    const collider = this.physics.world.createCollider(colDesc, body);

    const controller = this.physics.world.createVehicleController(body);
    controller.indexUpAxis = 1;
    controller.setIndexForwardAxis = 2;

    const wy = 0.05;
    const wheelPositions: [number, number, number][] = [
      [-spec.trackHalf, wy, -spec.wheelBaseHalf], // FL
      [spec.trackHalf, wy, -spec.wheelBaseHalf],  // FR
      [-spec.trackHalf, wy, spec.wheelBaseHalf],  // RL
      [spec.trackHalf, wy, spec.wheelBaseHalf],   // RR
    ];

    for (let i = 0; i < 4; i++) {
      const [wx, wcy, wz] = wheelPositions[i];
      controller.addWheel(
        { x: wx, y: wcy, z: wz },
        { x: 0, y: -1, z: 0 },
        { x: -1, y: 0, z: 0 },
        spec.suspensionRest,
        spec.wheelRadius,
      );
      controller.setWheelSuspensionStiffness(i, spec.suspensionStiffness);
      controller.setWheelSuspensionCompression(i, spec.suspensionDamping * 0.85);
      controller.setWheelSuspensionRelaxation(i, spec.suspensionDamping);
      controller.setWheelMaxSuspensionTravel(i, 0.24);
      controller.setWheelMaxSuspensionForce(i, spec.mass * 24);
      controller.setWheelFrictionSlip(i, i < 2 ? spec.frictionSlipFront : spec.frictionSlipRear);
      controller.setWheelSideFrictionStiffness(i, 1.35);
    }

    const visuals = await buildVehicleVisuals(spec, this.assets, this.scene);
    this.scene.add(visuals.chassisGroup);

    const inst: VehicleInstance = {
      id,
      spec,
      body,
      collider,
      controller,
      visuals,
      lightsOn: false,
      sirenActive: false,
      speedKmh: 0,
      gear: 'N',
      driftSlip: 0,
      steerAngle: 0,
    };

    this.vehicles.push(inst);
    this.syncVisuals(inst, 0);
    return inst;
  }

  removeVehicle(id: string): void {
    const idx = this.vehicles.findIndex((v) => v.id === id);
    if (idx === -1) return;
    const v = this.vehicles[idx];
    this.scene.remove(v.visuals.chassisGroup);
    for (const wm of v.visuals.wheelMeshes) this.scene.remove(wm);
    try {
      this.physics.world.removeVehicleController(v.controller);
      this.physics.world.removeRigidBody(v.body);
    } catch {
      // Ignore already disposed
    }
    this.vehicles.splice(idx, 1);
  }

  setActiveVehicle(id: string | null): void {
    this.activeVehicleId = id;
    if (id) {
      const v = this.getActiveVehicle();
      if (v) v.body.wakeUp();
    }
  }

  getActiveVehicle(): VehicleInstance | null {
    if (!this.activeVehicleId) return null;
    return this.vehicles.find((v) => v.id === this.activeVehicleId) ?? null;
  }

  findNearestVehicle(px: number, py: number, pz: number, maxDist = 5.2): VehicleInstance | null {
    let best: VehicleInstance | null = null;
    let bestD = maxDist;
    for (const v of this.vehicles) {
      const t = v.body.translation();
      const d = Math.hypot(t.x - px, (t.y - py) * 0.5, t.z - pz);
      if (d < bestD) {
        bestD = d;
        best = v;
      }
    }
    return best;
  }

  toggleActiveLights(): void {
    const v = this.getActiveVehicle();
    if (!v) return;
    v.lightsOn = !v.lightsOn;
    if (v.spec.isPolice && !v.lightsOn) v.sirenActive = false;
  }

  toggleActiveSiren(): void {
    const v = this.getActiveVehicle();
    if (!v || !v.spec.isPolice) return;
    v.sirenActive = !v.sirenActive;
    if (v.sirenActive) v.lightsOn = true;
  }

  stepPhysics(
    subDt: number,
    throttle: number,
    brake: number,
    steerInput: number,
    handbrake: boolean,
  ): void {
    for (const v of this.vehicles) {
      const isActive = v.id === this.activeVehicleId;
      const spec = v.spec;
      const ctrl = v.controller;

      // Forward speed along -Z (note Rapier currentVehicleSpeed is negative when moving -Z)
      const fwdSpeedMs = -ctrl.currentVehicleSpeed();
      v.speedKmh = Math.abs(fwdSpeedMs) * 3.6;

      if (isActive) {
        // Speed-sensitive progressive steering
        const speedDamp = 1.0 - Math.min(0.68, v.speedKmh / 190);
        const targetSteer = steerInput * spec.maxSteerRad * speedDamp;
        v.steerAngle += (targetSteer - v.steerAngle) * Math.min(1, subDt * 9.5);
        ctrl.setWheelSteering(0, v.steerAngle);
        ctrl.setWheelSteering(1, v.steerAngle);

        let engine = 0;
        let wheelBrake = 0;

        if (throttle > 0.02 && v.speedKmh < spec.maxSpeedKmh) {
          engine = -throttle * spec.engineForce;
          v.gear = v.speedKmh < 24 ? '1' : v.speedKmh < 54 ? '2' : v.speedKmh < 92 ? '3' : v.speedKmh < 140 ? '4' : '5';
        }

        if (brake > 0.02) {
          if (fwdSpeedMs > 1.8) {
            wheelBrake = brake * spec.brakeForce;
            v.gear = 'B';
          } else {
            // Smooth reverse gear
            engine = brake * spec.engineForce * 0.62;
            v.gear = 'R';
          }
        } else if (throttle <= 0.02 && v.speedKmh < 1.5) {
          v.gear = 'N';
          wheelBrake = 6;
        }

        if (handbrake) {
          ctrl.setWheelFrictionSlip(2, spec.driftSlipRear);
          ctrl.setWheelFrictionSlip(3, spec.driftSlipRear);
          wheelBrake = Math.max(wheelBrake, spec.brakeForce * 0.75);
        } else {
          ctrl.setWheelFrictionSlip(2, spec.frictionSlipRear);
          ctrl.setWheelFrictionSlip(3, spec.frictionSlipRear);
        }

        // AWD / RWD split
        ctrl.setWheelEngineForce(0, spec.id === 'suv' || spec.id === 'compact' ? engine * 0.45 : 0);
        ctrl.setWheelEngineForce(1, spec.id === 'suv' || spec.id === 'compact' ? engine * 0.45 : 0);
        ctrl.setWheelEngineForce(2, spec.id === 'suv' || spec.id === 'compact' ? engine * 0.55 : engine);
        ctrl.setWheelEngineForce(3, spec.id === 'suv' || spec.id === 'compact' ? engine * 0.55 : engine);

        ctrl.setWheelBrake(0, handbrake ? 0 : wheelBrake * 0.7);
        ctrl.setWheelBrake(1, handbrake ? 0 : wheelBrake * 0.7);
        ctrl.setWheelBrake(2, wheelBrake);
        ctrl.setWheelBrake(3, wheelBrake);

        // Compute lateral drift slip for tire screech audio
        const vel = v.body.linvel();
        const rot = v.body.rotation();
        this.tmpQuat.set(rot.x, rot.y, rot.z, rot.w);
        const rightVec = new THREE.Vector3(1, 0, 0).applyQuaternion(this.tmpQuat);
        const lateralSpeed = Math.abs(vel.x * rightVec.x + vel.z * rightVec.z);
        v.driftSlip = v.speedKmh > 18 ? lateralSpeed / Math.max(4, Math.abs(fwdSpeedMs)) : 0;

        // Auto upright recovery if rolled upside down
        const upVec = new THREE.Vector3(0, 1, 0).applyQuaternion(this.tmpQuat);
        if (upVec.y < 0.25 && v.speedKmh < 8) {
          const t = v.body.translation();
          const yaw = Math.atan2(2 * (rot.w * rot.y + rot.x * rot.z), 1 - 2 * (rot.y * rot.y + rot.z * rot.z));
          v.body.setTranslation({ x: t.x, y: t.y + 1.2, z: t.z }, true);
          v.body.setRotation({ x: 0, y: Math.sin(yaw * 0.5), z: 0, w: Math.cos(yaw * 0.5) }, true);
          v.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
        }
      } else {
        // Parked cars hold steady with light parking brake
        for (let i = 0; i < 4; i++) {
          ctrl.setWheelEngineForce(i, 0);
          ctrl.setWheelBrake(i, 14);
        }
        v.driftSlip = 0;
      }

      ctrl.updateVehicle(subDt, undefined, undefined, (col) => col.handle !== v.collider.handle);
    }
  }

  updateVisuals(elapsed: number, brakePressed: boolean): void {
    const night = SHARED_WORLD_UNIFORMS.uNightIntensity.value;
    for (const v of this.vehicles) {
      this.syncVisuals(v, elapsed, v.id === this.activeVehicleId && brakePressed, night);
    }
  }

  private syncVisuals(
    v: VehicleInstance,
    elapsed: number,
    braking = false,
    night = 0.1,
  ): void {
    const t = v.body.translation();
    const r = v.body.rotation();
    this.tmpPos.set(t.x, t.y, t.z);
    this.tmpQuat.set(r.x, r.y, r.z, r.w);

    v.visuals.chassisGroup.position.copy(this.tmpPos);
    v.visuals.chassisGroup.quaternion.copy(this.tmpQuat);

    // Update 4 raycast wheels
    for (let i = 0; i < 4; i++) {
      const wm = v.visuals.wheelMeshes[i];
      if (!wm) continue;
      const conn = v.controller.wheelChassisConnectionPointCs(i);
      const suspLen = v.controller.wheelSuspensionLength(i) ?? v.spec.suspensionRest;
      const steer = v.controller.wheelSteering(i) ?? 0;
      const rotAngle = v.controller.wheelRotation(i) ?? 0;

      if (conn) {
        wm.position
          .set(conn.x, conn.y - suspLen, conn.z)
          .applyQuaternion(this.tmpQuat)
          .add(this.tmpPos);

        this.wheelSteerQuat.setFromAxisAngle(this.yAxis, steer);
        this.wheelSpinQuat.setFromAxisAngle(this.xAxis, rotAngle);
        wm.quaternion.copy(this.tmpQuat).multiply(this.wheelSteerQuat).multiply(this.wheelSpinQuat);
      }
    }

    // Headlights & Taillights
    const headlightsActive = v.lightsOn || (v.id === this.activeVehicleId && night > 0.35);
    const spotIntensity = headlightsActive ? 14 : 0;
    for (const spot of v.visuals.headlightSpots) {
      spot.intensity = spotIntensity;
    }
    v.visuals.headlightBulbs.emissiveIntensity = headlightsActive ? 4.2 : 0.35;
    v.visuals.taillightBulbs.emissiveIntensity = braking ? 5.0 : headlightsActive ? 2.2 : 0.3;

    // Polizei Sachsen-Anhalt Flashing LED Blaulicht + Bloom + Dynamic PointLights
    if (v.spec.isPolice && v.visuals.policeLeftPod && v.visuals.policeRightPod) {
      const activeBlue = v.lightsOn || v.sirenActive;
      if (activeBlue) {
        const pulse = Math.sin(elapsed * 16.0);
        const leftOn = pulse > 0;
        v.visuals.policeLeftPod.emissiveIntensity = leftOn ? 7.5 : 0.4;
        v.visuals.policeRightPod.emissiveIntensity = leftOn ? 0.4 : 7.5;
        if (v.visuals.policeLeftLight) v.visuals.policeLeftLight.intensity = leftOn ? 16 : 0;
        if (v.visuals.policeRightLight) v.visuals.policeRightLight.intensity = leftOn ? 0 : 16;
      } else {
        v.visuals.policeLeftPod.emissiveIntensity = 0.2;
        v.visuals.policeRightPod.emissiveIntensity = 0.2;
        if (v.visuals.policeLeftLight) v.visuals.policeLeftLight.intensity = 0;
        if (v.visuals.policeRightLight) v.visuals.policeRightLight.intensity = 0;
      }
    }
  }

  getVehicleYaw(v: VehicleInstance): number {
    const r = v.body.rotation();
    return Math.atan2(2 * (r.w * r.y + r.x * r.z), 1 - 2 * (r.y * r.y + r.z * r.z));
  }
}
