import * as THREE from 'three';
import type { DrivingCameraMode } from './types';

export interface CameraTargetState {
  x: number;
  y: number;
  z: number;
  headingYaw: number;
  speedKmh: number;
  mode: 'foot' | 'vehicle';
  aiming: boolean;
  drivingCameraMode: DrivingCameraMode;
}

export type RaycastFn = (
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  maxDist: number,
) => number | null;

export class CameraRig {
  readonly camera: THREE.PerspectiveCamera;
  yaw = Math.PI; // Facing -Z (towards Domplatz buildings / Grüne Zitadelle) or adjust at spawn
  pitch = 0.22;

  private smoothPos = new THREE.Vector3(0, 18, 12);
  private smoothLook = new THREE.Vector3(0, 15, 0);
  private currentFov = 62;
  private recoilPitch = 0;
  private recoilYaw = 0;

  private readonly tmpRight = new THREE.Vector3();
  private readonly desiredCam = new THREE.Vector3();
  private readonly desiredLook = new THREE.Vector3();

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(62, aspect, 0.25, 3200);
    // Initial angle looking toward Dom & Domplatz
    this.yaw = 0.42;
    this.pitch = 0.24;
  }

  setAspect(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  applyLookDelta(dx: number, dy: number, sensitivity = 0.0042): void {
    this.yaw -= dx * sensitivity;
    this.pitch = Math.max(-0.35, Math.min(1.18, this.pitch + dy * sensitivity));
  }

  addRecoilKick(pitchRad: number, yawRad: number): void {
    this.recoilPitch += pitchRad;
    this.recoilYaw += yawRad;
  }

  snapTo(x: number, y: number, z: number, yaw?: number): void {
    if (yaw !== undefined) this.yaw = yaw;
    this.smoothLook.set(x, y + 1.5, z);
    const cosP = Math.cos(this.pitch);
    this.smoothPos.set(
      x + Math.sin(this.yaw) * cosP * 5.2,
      y + 1.5 + Math.sin(this.pitch) * 5.2,
      z + Math.cos(this.yaw) * cosP * 5.2,
    );
    this.camera.position.copy(this.smoothPos);
    this.camera.lookAt(this.smoothLook);
  }

  update(dt: number, target: CameraTargetState, raycast?: RaycastFn): void {
    // Decay recoil impulse smoothly
    const decay = Math.exp(-14 * dt);
    this.recoilPitch *= decay;
    this.recoilYaw *= decay;

    const effYaw = this.yaw + this.recoilYaw;
    const effPitch = Math.max(-0.38, Math.min(1.22, this.pitch + this.recoilPitch));

    // Gently auto-follow vehicle heading when driving unless user is dragging camera
    if (target.mode === 'vehicle' && target.speedKmh > 6) {
      let diff = target.headingYaw - this.yaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.yaw += diff * Math.min(1, dt * 2.1);
    }

    if (target.mode === 'vehicle' && target.drivingCameraMode === 'hood') {
      // Hood camera mounted cleanly over windshield/bonnet
      const fwdX = -Math.sin(target.headingYaw);
      const fwdZ = -Math.cos(target.headingYaw);
      this.desiredCam.set(
        target.x + fwdX * 0.45,
        target.y + 1.55,
        target.z + fwdZ * 0.45,
      );
      this.desiredLook.set(
        target.x + fwdX * 26,
        target.y + 1.25,
        target.z + fwdZ * 26,
      );
      this.smoothPos.lerp(this.desiredCam, 1 - Math.exp(-26 * dt));
      this.smoothLook.lerp(this.desiredLook, 1 - Math.exp(-26 * dt));
    } else {
      let dist = 4.6;
      let targetHeight = 1.55;
      let shoulderRight = 0.45;

      if (target.mode === 'foot') {
        if (target.aiming) {
          dist = 2.35;
          targetHeight = 1.62;
          shoulderRight = 0.72; // Classic GTA Over-The-Shoulder ADS offset
        } else {
          dist = 4.6;
          targetHeight = 1.55;
          shoulderRight = 0.36;
        }
      } else {
        targetHeight = 1.45;
        shoulderRight = 0;
        dist = target.drivingCameraMode === 'wide' ? 8.2 : 5.6;
      }

      const cosP = Math.cos(effPitch);
      const sinP = Math.sin(effPitch);
      const sinY = Math.sin(effYaw);
      const cosY = Math.cos(effYaw);

      // Forward look vector from camera to target
      this.tmpRight.set(cosY, 0, -sinY);

      const pivotX = target.x + this.tmpRight.x * shoulderRight;
      const pivotY = target.y + targetHeight;
      const pivotZ = target.z + this.tmpRight.z * shoulderRight;

      const offsetX = sinY * cosP;
      const offsetY = sinP;
      const offsetZ = cosY * cosP;

      let actualDist = dist;
      if (raycast) {
        const hitDist = raycast(pivotX, pivotY, pivotZ, offsetX, offsetY, offsetZ, dist + 0.35);
        if (hitDist !== null && hitDist < dist) {
          actualDist = Math.max(0.85, hitDist - 0.35);
        }
      }

      this.desiredCam.set(
        pivotX + offsetX * actualDist,
        pivotY + offsetY * actualDist,
        pivotZ + offsetZ * actualDist,
      );

      // Look slightly ahead during ADS so crosshair lines up cleanly with world point
      const lookFwd = target.mode === 'foot' && target.aiming ? 14 : 2.5;
      this.desiredLook.set(
        pivotX - sinY * cosP * lookFwd,
        pivotY - sinP * lookFwd,
        pivotZ - cosY * cosP * lookFwd,
      );

      const posFactor = 1 - Math.exp(-(target.mode === 'vehicle' ? 14 : 18) * dt);
      const lookFactor = 1 - Math.exp(-22 * dt);
      this.smoothPos.lerp(this.desiredCam, posFactor);
      this.smoothLook.lerp(this.desiredLook, lookFactor);
    }

    this.camera.position.copy(this.smoothPos);
    this.camera.lookAt(this.smoothLook);

    // Dynamic FOV: ADS zoom vs high-speed driving warp
    let desiredFov = 62;
    if (target.mode === 'foot' && target.aiming) {
      desiredFov = 42;
    } else if (target.mode === 'vehicle') {
      const speedNorm = Math.min(1, Math.max(0, target.speedKmh / 160));
      desiredFov = 62 + speedNorm * 16;
    }
    this.currentFov += (desiredFov - this.currentFov) * (1 - Math.exp(-9 * dt));
    if (Math.abs(this.camera.fov - this.currentFov) > 0.04) {
      this.camera.fov = this.currentFov;
      this.camera.updateProjectionMatrix();
    }
  }
}
