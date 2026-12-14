import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { ASSET_MANIFEST } from '../config/assets';
import type { AssetManager } from '../engine/AssetManager';
import type { PhysicsWorld } from '../physics/PhysicsWorld';

type AnimState = 'Idle' | 'Walk' | 'Run';

export class PlayerController {
  readonly group = new THREE.Group();
  readonly weaponSocket = new THREE.Group();

  private body: RAPIER.RigidBody;
  readonly collider: RAPIER.Collider;
  private controller: RAPIER.KinematicCharacterController;

  private mixer: THREE.AnimationMixer | null = null;
  private actions: Partial<Record<AnimState, THREE.AnimationAction>> = {};
  private currentAnim: AnimState = 'Idle';
  private modelWrapper = new THREE.Group();

  private pos = new THREE.Vector3(0, 15, 0);
  private verticalVel = 0;
  private grounded = false;
  private yaw = 0;
  private visible = true;

  private proceduralWalkPhase = 0;
  private proceduralLeftLeg: THREE.Object3D | null = null;
  private proceduralRightLeg: THREE.Object3D | null = null;
  private proceduralLeftArm: THREE.Object3D | null = null;
  private proceduralRightArm: THREE.Object3D | null = null;

  constructor(physics: PhysicsWorld, startX: number, startY: number, startZ: number) {
    this.pos.set(startX, startY, startZ);

    const bodyDesc = RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(startX, startY + 0.92, startZ);
    this.body = physics.world.createRigidBody(bodyDesc);

    const colDesc = RAPIER.ColliderDesc.capsule(0.55, 0.34).setFriction(0.2);
    this.collider = physics.world.createCollider(colDesc, this.body);

    this.controller = physics.world.createCharacterController(0.05);
    this.controller.setUp({ x: 0, y: 1, z: 0 });
    this.controller.enableAutostep(0.42, 0.25, true);
    this.controller.enableSnapToGround(0.35);
    this.controller.setMaxSlopeClimbAngle((52 * Math.PI) / 180);
    this.controller.setMinSlopeSlideAngle((58 * Math.PI) / 180);

    this.group.position.copy(this.pos);
    this.group.add(this.modelWrapper);
    this.buildProceduralFallback();
  }

  async loadCharacterModel(assets: AssetManager): Promise<void> {
    if (!ASSET_MANIFEST.character.enabled) return;
    const gltf = await assets.loadOptionalGlb(ASSET_MANIFEST.character.url);
    if (!gltf) return;

    // Clear procedural fallback
    while (this.modelWrapper.children.length > 0) {
      this.modelWrapper.remove(this.modelWrapper.children[0]);
    }
    this.proceduralLeftLeg = null;
    this.proceduralRightLeg = null;
    this.proceduralLeftArm = null;
    this.proceduralRightArm = null;

    const model = gltf.scene;
    model.traverse((c) => {
      if ((c as THREE.Mesh).isMesh) {
        c.castShadow = true;
        c.receiveShadow = true;
      }
    });

    this.modelWrapper.add(model);

    // Attach weapon socket onto right hand bone if present
    const rightHand = model.getObjectByName('mixamorig:RightHand');
    if (rightHand) {
      this.weaponSocket.position.set(0, 0.08, 0.02);
      this.weaponSocket.rotation.set(Math.PI * 0.5, 0, 0);
      rightHand.add(this.weaponSocket);
    } else {
      this.weaponSocket.position.set(0.28, 1.32, -0.35);
      this.group.add(this.weaponSocket);
    }

    if (gltf.animations && gltf.animations.length > 0) {
      this.mixer = new THREE.AnimationMixer(model);
      for (const clip of gltf.animations) {
        if (clip.name === 'Idle' || clip.name === 'Walk' || clip.name === 'Run') {
          this.actions[clip.name] = this.mixer.clipAction(clip);
        }
      }
      this.actions.Idle?.play();
      this.currentAnim = 'Idle';
    }
  }

  private buildProceduralFallback(): void {
    const jacketMat = new THREE.MeshStandardMaterial({ color: '#243142', roughness: 0.72 });
    const pantsMat = new THREE.MeshStandardMaterial({ color: '#1b2028', roughness: 0.85 });
    const skinMat = new THREE.MeshStandardMaterial({ color: '#d7aa88', roughness: 0.65 });

    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.62, 0.24), jacketMat);
    torso.position.y = 1.18;
    torso.castShadow = true;

    const head = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.26, 0.24), skinMat);
    head.position.y = 1.66;
    head.castShadow = true;

    const lLeg = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.78, 0.19), pantsMat);
    lLeg.position.set(-0.12, 0.45, 0);
    lLeg.castShadow = true;

    const rLeg = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.78, 0.19), pantsMat);
    rLeg.position.set(0.12, 0.45, 0);
    rLeg.castShadow = true;

    const lArm = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.56, 0.15), jacketMat);
    lArm.position.set(-0.31, 1.16, 0);
    lArm.castShadow = true;

    const rArm = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.56, 0.15), jacketMat);
    rArm.position.set(0.31, 1.16, 0);
    rArm.castShadow = true;

    this.weaponSocket.position.set(0, -0.26, -0.2);
    rArm.add(this.weaponSocket);

    this.proceduralLeftLeg = lLeg;
    this.proceduralRightLeg = rLeg;
    this.proceduralLeftArm = lArm;
    this.proceduralRightArm = rArm;

    this.modelWrapper.add(torso, head, lLeg, rLeg, lArm, rArm);
  }

  private switchAnim(next: AnimState): void {
    if (this.currentAnim === next || !this.mixer) return;
    const prevAct = this.actions[this.currentAnim];
    const nextAct = this.actions[next];
    if (nextAct) {
      nextAct.reset().fadeIn(0.16).play();
      prevAct?.fadeOut(0.16);
      this.currentAnim = next;
    }
  }

  setVisible(vis: boolean): void {
    this.visible = vis;
    this.group.visible = vis;
    if (!vis) {
      // Park character collider harmlessly high out of collision while driving
      this.body.setNextKinematicTranslation({ x: this.pos.x, y: this.pos.y + 400, z: this.pos.z });
    }
  }

  teleport(x: number, y: number, z: number, yaw?: number): void {
    this.pos.set(x, y, z);
    this.verticalVel = 0;
    if (yaw !== undefined) this.yaw = yaw;
    this.body.setTranslation({ x, y: y + 0.92, z }, true);
    this.body.setNextKinematicTranslation({ x, y: y + 0.92, z });
    this.group.position.copy(this.pos);
    this.group.rotation.y = this.yaw;
  }

  getPosition(): THREE.Vector3 {
    return this.pos;
  }

  getYaw(): number {
    return this.yaw;
  }

  getColliderHandle(): number {
    return this.collider.handle;
  }

  update(
    dt: number,
    moveX: number,
    moveY: number,
    sprint: boolean,
    jump: boolean,
    aiming: boolean,
    firing: boolean,
    cameraYaw: number,
  ): void {
    if (!this.visible) return;

    const fwdX = -Math.sin(cameraYaw);
    const fwdZ = -Math.cos(cameraYaw);
    const rightX = Math.cos(cameraYaw);
    const rightZ = -Math.sin(cameraYaw);

    let worldDx = fwdX * moveY + rightX * moveX;
    let worldDz = fwdZ * moveY + rightZ * moveX;
    const mag = Math.hypot(worldDx, worldDz);
    if (mag > 1) {
      worldDx /= mag;
      worldDz /= mag;
    }

    const speed = aiming ? 3.1 : sprint ? 8.2 : 4.4;
    const horizVx = worldDx * speed;
    const horizVz = worldDz * speed;

    if (this.grounded) {
      this.verticalVel = jump ? 6.4 : -0.6;
    } else {
      this.verticalVel = Math.max(-28, this.verticalVel - 19.6 * dt);
    }

    const desiredDelta = {
      x: horizVx * dt,
      y: this.verticalVel * dt,
      z: horizVz * dt,
    };

    this.controller.computeColliderMovement(
      this.collider,
      desiredDelta,
      undefined,
      undefined,
      (col) => col.handle !== this.collider.handle,
    );

    const moved = this.controller.computedMovement();
    this.grounded = this.controller.computedGrounded();

    const curT = this.body.translation();
    const nx = curT.x + moved.x;
    const ny = curT.y + moved.y;
    const nz = curT.z + moved.z;

    this.body.setNextKinematicTranslation({ x: nx, y: ny, z: nz });
    this.pos.set(nx, ny - 0.92, nz);

    // Character yaw rotation
    let targetYaw = this.yaw;
    if (aiming || firing) {
      targetYaw = cameraYaw;
    } else if (mag > 0.08) {
      targetYaw = Math.atan2(-worldDx, -worldDz);
    }

    let diff = targetYaw - this.yaw;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    this.yaw += diff * Math.min(1, dt * 13);

    this.group.position.copy(this.pos);
    this.group.rotation.y = this.yaw;

    // Animation state machine
    if (this.mixer) {
      if (mag > 0.12) {
        this.switchAnim(sprint && !aiming ? 'Run' : 'Walk');
      } else {
        this.switchAnim('Idle');
      }
      this.mixer.update(dt);
    } else if (this.proceduralLeftLeg && this.proceduralRightLeg && this.proceduralLeftArm && this.proceduralRightArm) {
      if (mag > 0.1) {
        this.proceduralWalkPhase += dt * (sprint ? 12 : 8);
        const swing = Math.sin(this.proceduralWalkPhase) * (sprint ? 0.65 : 0.42);
        this.proceduralLeftLeg.rotation.x = swing;
        this.proceduralRightLeg.rotation.x = -swing;
        this.proceduralLeftArm.rotation.x = -swing * 0.7;
        this.proceduralRightArm.rotation.x = aiming ? 1.25 : swing * 0.7;
      } else {
        this.proceduralLeftLeg.rotation.x *= 0.85;
        this.proceduralRightLeg.rotation.x *= 0.85;
        this.proceduralLeftArm.rotation.x *= 0.85;
        this.proceduralRightArm.rotation.x = aiming ? 1.35 : this.proceduralRightArm.rotation.x * 0.85;
      }
    }
  }
}
