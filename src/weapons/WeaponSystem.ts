import * as THREE from 'three';
import type { SoundEngine } from '../audio/SoundEngine';
import type { CameraRig } from '../engine/CameraRig';
import type { WeaponId } from '../engine/types';
import type { PhysicsWorld } from '../physics/PhysicsWorld';

export interface WeaponSpec {
  id: WeaponId;
  name: string;
  magSize: number;
  fireInterval: number;
  reloadTime: number;
  spread: number;
  recoilPitch: number;
  recoilYaw: number;
  impulse: number;
  tracerColor: string;
}

export const WEAPON_SPECS: Record<WeaponId, WeaponSpec> = {
  pistol: {
    id: 'pistol',
    name: 'P99 Pistole',
    magSize: 15,
    fireInterval: 0.24,
    reloadTime: 1.25,
    spread: 0.01,
    recoilPitch: 0.026,
    recoilYaw: 0.008,
    impulse: 280,
    tracerColor: '#ffe38c',
  },
  smg: {
    id: 'smg',
    name: 'MP5 Maschinenpistole',
    magSize: 32,
    fireInterval: 0.085,
    reloadTime: 1.55,
    spread: 0.026,
    recoilPitch: 0.015,
    recoilYaw: 0.012,
    impulse: 185,
    tracerColor: '#ffc25c',
  },
  rifle: {
    id: 'rifle',
    name: 'G36 Sturmgewehr',
    magSize: 30,
    fireInterval: 0.115,
    reloadTime: 1.75,
    spread: 0.016,
    recoilPitch: 0.022,
    recoilYaw: 0.011,
    impulse: 420,
    tracerColor: '#ffda75',
  },
};

const WEAPON_ORDER: WeaponId[] = ['pistol', 'smg', 'rifle'];

interface ActiveTracer {
  mesh: THREE.Mesh;
  start: THREE.Vector3;
  end: THREE.Vector3;
  t: number;
  duration: number;
}

interface ImpactParticle {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
}

export class WeaponSystem {
  private scene: THREE.Scene;
  private physics: PhysicsWorld;
  private sound: SoundEngine;

  private activeId: WeaponId = 'pistol';
  private ammoMap: Record<WeaponId, number> = {
    pistol: 15,
    smg: 32,
    rifle: 30,
  };
  private cooldown = 0;
  private reloadTimer = 0;
  private hitMarkerTimer = 0;
  private prevFire = false;

  private weaponMeshes: Record<WeaponId, THREE.Group>;
  private muzzleLight: THREE.PointLight;
  private muzzleSprite: THREE.Sprite;
  private muzzleTimer = 0;

  private tracers: ActiveTracer[] = [];
  private particles: ImpactParticle[] = [];
  private tracerGeo = new THREE.CylinderGeometry(0.018, 0.018, 1.0, 6);
  private sparkGeo = new THREE.BoxGeometry(0.06, 0.06, 0.06);

  constructor(
    scene: THREE.Scene,
    physics: PhysicsWorld,
    sound: SoundEngine,
    weaponSocket: THREE.Object3D,
  ) {
    this.scene = scene;
    this.physics = physics;
    this.sound = sound;

    this.tracerGeo.rotateX(Math.PI / 2);

    this.weaponMeshes = {
      pistol: this.buildWeaponModel('pistol'),
      smg: this.buildWeaponModel('smg'),
      rifle: this.buildWeaponModel('rifle'),
    };
    for (const id of WEAPON_ORDER) {
      this.weaponMeshes[id].visible = id === this.activeId;
      weaponSocket.add(this.weaponMeshes[id]);
    }

    this.muzzleLight = new THREE.PointLight('#ffaa3b', 0, 14, 1.5);
    scene.add(this.muzzleLight);

    const flashTex = this.createFlashTexture();
    const spriteMat = new THREE.SpriteMaterial({
      map: flashTex,
      color: '#ffce6b',
      blending: THREE.AdditiveBlending,
      transparent: true,
      depthWrite: false,
      opacity: 0,
    });
    this.muzzleSprite = new THREE.Sprite(spriteMat);
    this.muzzleSprite.scale.set(0.65, 0.65, 0.65);
    this.muzzleSprite.visible = false;
    scene.add(this.muzzleSprite);
  }

  private createFlashTexture(): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const ctx = c.getContext('2d')!;
    const g = ctx.createRadialGradient(64, 64, 2, 64, 64, 62);
    g.addColorStop(0, 'rgba(255,255,235,1)');
    g.addColorStop(0.25, 'rgba(255,200,90,0.85)');
    g.addColorStop(1, 'rgba(255,120,20,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
    return new THREE.CanvasTexture(c);
  }

  private buildWeaponModel(id: WeaponId): THREE.Group {
    const g = new THREE.Group();
    const gunMetal = new THREE.MeshStandardMaterial({ color: '#20242a', roughness: 0.38, metalness: 0.85 });
    const gripMat = new THREE.MeshStandardMaterial({ color: '#141619', roughness: 0.82 });

    if (id === 'pistol') {
      const slide = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.06, 0.24), gunMetal);
      slide.position.set(0, 0.04, -0.06);
      const grip = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.13, 0.07), gripMat);
      grip.position.set(0, -0.04, 0.02);
      grip.rotation.x = 0.2;
      g.add(slide, grip);
    } else if (id === 'smg') {
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.08, 0.36), gunMetal);
      body.position.set(0, 0.04, -0.1);
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.18, 6), gunMetal);
      barrel.rotation.x = Math.PI / 2;
      barrel.position.set(0, 0.04, -0.34);
      const mag = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.18, 0.055), gripMat);
      mag.position.set(0, -0.08, -0.12);
      mag.rotation.x = -0.2;
      g.add(body, barrel, mag);
    } else {
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.09, 0.48), gunMetal);
      body.position.set(0, 0.04, -0.14);
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.28, 6), gunMetal);
      barrel.rotation.x = Math.PI / 2;
      barrel.position.set(0, 0.04, -0.48);
      const stock = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.1, 0.22), gripMat);
      stock.position.set(0, 0.02, 0.18);
      const mag = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.19, 0.07), gripMat);
      mag.position.set(0, -0.09, -0.16);
      mag.rotation.x = -0.15;
      g.add(body, barrel, stock, mag);
    }

    return g;
  }

  selectWeapon(id: WeaponId): void {
    this.activeId = id;
    this.reloadTimer = 0;
    for (const k of WEAPON_ORDER) {
      this.weaponMeshes[k].visible = k === id;
    }
  }

  selectWeaponByIndex(idx: number): void {
    const id = WEAPON_ORDER[idx % WEAPON_ORDER.length];
    if (id) this.selectWeapon(id);
  }

  cycleWeapon(): void {
    const nextIdx = (WEAPON_ORDER.indexOf(this.activeId) + 1) % WEAPON_ORDER.length;
    this.selectWeapon(WEAPON_ORDER[nextIdx]);
  }

  reload(): void {
    const spec = WEAPON_SPECS[this.activeId];
    if (this.reloadTimer > 0 || this.ammoMap[this.activeId] === spec.magSize) return;
    this.reloadTimer = spec.reloadTime;
  }

  getHudState(aiming: boolean): {
    id: WeaponId;
    name: string;
    ammo: number;
    magSize: number;
    reloading: boolean;
    aiming: boolean;
    spreadRadius: number;
    hitMarkerTimer: number;
  } {
    const spec = WEAPON_SPECS[this.activeId];
    return {
      id: this.activeId,
      name: spec.name,
      ammo: this.ammoMap[this.activeId],
      magSize: spec.magSize,
      reloading: this.reloadTimer > 0,
      aiming,
      spreadRadius: (aiming ? 0.5 : 1.0) * (12 + this.cooldown * 75),
      hitMarkerTimer: this.hitMarkerTimer,
    };
  }

  update(
    dt: number,
    canShoot: boolean,
    firePressed: boolean,
    aiming: boolean,
    cameraRig: CameraRig,
    playerPos: THREE.Vector3,
    playerColliderHandle: number,
  ): void {
    this.cooldown = Math.max(0, this.cooldown - dt);
    this.hitMarkerTimer = Math.max(0, this.hitMarkerTimer - dt);

    if (this.muzzleTimer > 0) {
      this.muzzleTimer = Math.max(0, this.muzzleTimer - dt);
      const frac = this.muzzleTimer / 0.055;
      this.muzzleLight.intensity = frac * 14;
      (this.muzzleSprite.material as THREE.SpriteMaterial).opacity = frac;
      if (this.muzzleTimer <= 0) this.muzzleSprite.visible = false;
    }

    if (this.reloadTimer > 0) {
      this.reloadTimer -= dt;
      if (this.reloadTimer <= 0) {
        this.reloadTimer = 0;
        this.ammoMap[this.activeId] = WEAPON_SPECS[this.activeId].magSize;
      }
    }

    // Update projectile tracers
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const tr = this.tracers[i];
      tr.t += dt;
      if (tr.t >= tr.duration) {
        this.scene.remove(tr.mesh);
        (tr.mesh.material as THREE.Material).dispose();
        this.tracers.splice(i, 1);
      } else {
        const frac = tr.t / tr.duration;
        tr.mesh.position.lerpVectors(tr.start, tr.end, frac);
        (tr.mesh.material as THREE.MeshBasicMaterial).opacity = 1 - frac * 0.7;
      }
    }

    // Update impact sparks
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.scene.remove(p.mesh);
        (p.mesh.material as THREE.Material).dispose();
        this.particles.splice(i, 1);
      } else {
        p.vel.y -= 14 * dt;
        p.mesh.position.addScaledVector(p.vel, dt);
        p.mesh.scale.setScalar(Math.max(0.1, p.life / p.maxLife));
      }
    }

    const spec = WEAPON_SPECS[this.activeId];
    const semiTrigger = this.activeId === 'pistol' ? firePressed && !this.prevFire : firePressed;
    this.prevFire = firePressed;

    if (canShoot && semiTrigger && this.cooldown <= 0 && this.reloadTimer <= 0) {
      if (this.ammoMap[this.activeId] <= 0) {
        this.reload();
        return;
      }
      this.fireShot(spec, aiming, cameraRig, playerPos, playerColliderHandle);
    }
  }

  private fireShot(
    spec: WeaponSpec,
    aiming: boolean,
    cameraRig: CameraRig,
    playerPos: THREE.Vector3,
    playerColliderHandle: number,
  ): void {
    this.ammoMap[this.activeId]--;
    this.cooldown = spec.fireInterval;
    this.sound.playGunshot(this.activeId);

    const cam = cameraRig.camera;
    const camForward = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion);
    const spreadMult = aiming ? 0.35 : 1.0;
    camForward.x += (Math.random() - 0.5) * spec.spread * spreadMult;
    camForward.y += (Math.random() - 0.5) * spec.spread * spreadMult;
    camForward.z += (Math.random() - 0.5) * spec.spread * spreadMult;
    camForward.normalize();

    const camOrigin = cam.position.clone().addScaledVector(camForward, 1.4);
    const hit = this.physics.castRay(
      camOrigin.x,
      camOrigin.y,
      camOrigin.z,
      camForward.x,
      camForward.y,
      camForward.z,
      220,
      playerColliderHandle,
    );

    const endPt = hit
      ? new THREE.Vector3(hit.point.x, hit.point.y, hit.point.z)
      : camOrigin.clone().addScaledVector(camForward, 150);

    // Muzzle origin near character's right hand
    const muzzleWorld = new THREE.Vector3();
    this.weaponMeshes[this.activeId].getWorldPosition(muzzleWorld);
    if (muzzleWorld.lengthSq() < 0.001) {
      muzzleWorld.set(playerPos.x + 0.3, playerPos.y + 1.4, playerPos.z);
    }
    const toEnd = endPt.clone().sub(muzzleWorld).normalize();
    muzzleWorld.addScaledVector(toEnd, 0.42);

    this.muzzleLight.position.copy(muzzleWorld);
    this.muzzleLight.intensity = 15;
    this.muzzleSprite.position.copy(muzzleWorld);
    this.muzzleSprite.visible = true;
    this.muzzleTimer = 0.055;

    // Glowing projectile tracer
    const tracerMat = new THREE.MeshBasicMaterial({
      color: spec.tracerColor,
      transparent: true,
      opacity: 0.95,
    });
    const tracerMesh = new THREE.Mesh(this.tracerGeo, tracerMat);
    const dist = muzzleWorld.distanceTo(endPt);
    tracerMesh.scale.set(1, 1, Math.min(7.5, Math.max(1.2, dist * 0.14)));
    tracerMesh.position.copy(muzzleWorld);
    tracerMesh.lookAt(endPt);
    this.scene.add(tracerMesh);
    this.tracers.push({
      mesh: tracerMesh,
      start: muzzleWorld,
      end: endPt,
      t: 0,
      duration: Math.max(0.05, Math.min(0.22, dist / 340)),
    });

    // Apply physical impact & sparks
    if (hit) {
      this.hitMarkerTimer = 0.14;
      if (hit.rigidBody && !hit.rigidBody.isFixed() && !hit.rigidBody.isKinematic()) {
        hit.rigidBody.wakeUp();
        hit.rigidBody.applyImpulseAtPoint(
          {
            x: camForward.x * spec.impulse,
            y: camForward.y * spec.impulse + 35,
            z: camForward.z * spec.impulse,
          },
          hit.point,
          true,
        );
      }

      const n = new THREE.Vector3(hit.normal.x, hit.normal.y, hit.normal.z);
      for (let i = 0; i < 8; i++) {
        const sparkMat = new THREE.MeshBasicMaterial({
          color: i % 2 === 0 ? '#ffcf6b' : '#ff7b29',
        });
        const spark = new THREE.Mesh(this.sparkGeo, sparkMat);
        spark.position.set(hit.point.x + n.x * 0.06, hit.point.y + n.y * 0.06, hit.point.z + n.z * 0.06);
        this.scene.add(spark);
        this.particles.push({
          mesh: spark,
          vel: new THREE.Vector3(
            n.x * 4.5 + (Math.random() - 0.5) * 6,
            n.y * 4.5 + Math.random() * 4.2,
            n.z * 4.5 + (Math.random() - 0.5) * 6,
          ),
          life: 0.28 + Math.random() * 0.18,
          maxLife: 0.45,
        });
      }
    }

    cameraRig.addRecoilKick(
      spec.recoilPitch * (aiming ? 0.65 : 1.0),
      (Math.random() - 0.5) * spec.recoilYaw,
    );
  }
}
