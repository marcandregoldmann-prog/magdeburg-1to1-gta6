import RAPIER from '@dimforge/rapier3d-compat';

export interface RaycastHit {
  distance: number;
  point: { x: number; y: number; z: number };
  normal: { x: number; y: number; z: number };
  colliderHandle: number;
  rigidBody: RAPIER.RigidBody | null;
}

export class PhysicsWorld {
  readonly world: RAPIER.World;
  private accumulator = 0;
  private readonly fixedDt = 1 / 60;

  private constructor(world: RAPIER.World) {
    this.world = world;
  }

  static async create(): Promise<PhysicsWorld> {
    await RAPIER.init();
    const gravity = new RAPIER.Vector3(0, -9.81, 0);
    const world = new RAPIER.World(gravity);
    return new PhysicsWorld(world);
  }

  /**
   * Builds a static trimesh collider for the terrain + bridge ramps so cars,
   * characters, and raycasts align 1:1 with the rendered surface.
   */
  addStaticTrimesh(vertices: Float32Array, indices: Uint32Array): RAPIER.Collider {
    const desc = RAPIER.ColliderDesc.trimesh(vertices, indices)
      .setFriction(0.95)
      .setRestitution(0.0);
    return this.world.createCollider(desc);
  }

  addStaticCuboid(
    cx: number,
    cy: number,
    cz: number,
    hx: number,
    hy: number,
    hz: number,
    yaw = 0,
  ): RAPIER.Collider {
    const desc = RAPIER.ColliderDesc.cuboid(hx, hy, hz)
      .setTranslation(cx, cy, cz)
      .setRotation({
        x: 0,
        y: Math.sin(yaw * 0.5),
        z: 0,
        w: Math.cos(yaw * 0.5),
      })
      .setFriction(0.6)
      .setRestitution(0.05);
    return this.world.createCollider(desc);
  }

  removeCollider(collider: RAPIER.Collider): void {
    try {
      this.world.removeCollider(collider, true);
    } catch {
      // Collider already removed
    }
  }

  castRay(
    ox: number,
    oy: number,
    oz: number,
    dx: number,
    dy: number,
    dz: number,
    maxToi: number,
    excludeColliderHandle?: number,
    excludeBodyHandle?: number,
  ): RaycastHit | null {
    const ray = new RAPIER.Ray({ x: ox, y: oy, z: oz }, { x: dx, y: dy, z: dz });
    const hit = this.world.castRayAndGetNormal(
      ray,
      maxToi,
      true,
      undefined,
      undefined,
      excludeColliderHandle !== undefined
        ? this.world.getCollider(excludeColliderHandle) ?? undefined
        : undefined,
      excludeBodyHandle !== undefined
        ? this.world.getRigidBody(excludeBodyHandle) ?? undefined
        : undefined,
    );
    if (!hit) return null;
    const t = hit.timeOfImpact;
    const col = hit.collider;
    return {
      distance: t,
      point: {
        x: ox + dx * t,
        y: oy + dy * t,
        z: oz + dz * t,
      },
      normal: {
        x: hit.normal.x,
        y: hit.normal.y,
        z: hit.normal.z,
      },
      colliderHandle: col.handle,
      rigidBody: col.parent() ?? null,
    };
  }

  step(dt: number, beforeSubstep?: (subDt: number) => void): void {
    const clampedDt = Math.min(dt, 0.05);
    this.accumulator += clampedDt;
    let steps = 0;
    while (this.accumulator >= this.fixedDt && steps < 4) {
      beforeSubstep?.(this.fixedDt);
      this.world.timestep = this.fixedDt;
      this.world.step();
      this.accumulator -= this.fixedDt;
      steps++;
    }
    if (steps === 4) {
      this.accumulator = 0;
    }
  }
}
