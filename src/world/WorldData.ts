import { ASSET_MANIFEST } from '../config/assets';
import type { LandmarkMeta } from '../engine/types';

export type DistrictId =
  | 'altstadt'
  | 'hasselbach'
  | 'stadtfeld'
  | 'buckau'
  | 'rotehorn'
  | 'cracau';

export type RoofType = 'gabled' | 'hipped' | 'mansard' | 'flat';

export interface BuildingFootprint {
  id: string;
  src: 'lod2' | 'osm';
  pts: [number, number][];
  cx: number;
  cz: number;
  area: number;
  baseY: number | null;
  height: number;
  district: DistrictId;
  roof: RoofType;
  color: string | null;
}

export interface RoadPolyline {
  id: number;
  cls: string;
  name: string;
  ref: string;
  width: number;
  bridge: boolean;
  layer: number;
  oneway: boolean;
  surface: string;
  pts: [number, number][];
}

export interface TramPolyline {
  id: number;
  bridge: boolean;
  pts: [number, number][];
}

export interface WaterPolygon {
  outer: [number, number][];
  holes: [number, number][][];
  name: string;
}

export interface ParkPolygon {
  pts: [number, number][];
  kind: string;
}

export interface TerrainGrid {
  source: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  cols: number;
  rows: number;
  baseElevation: number;
  heights: number[];
}

export interface MagdeburgWorldJson {
  meta: {
    city: string;
    origin: { lat: number; lon: number; baseElevationNHN: number };
    sources: { buildings: string; streetsAndWater: string; elevation: string };
    counts: {
      buildings: number;
      lod2Buildings: number;
      roads: number;
      trams: number;
      waterPolygons: number;
      parks: number;
      trees: number;
      signals: number;
    };
  };
  terrain: TerrainGrid;
  landmarks: LandmarkMeta[];
  buildings: BuildingFootprint[];
  roads: RoadPolyline[];
  trams: TramPolyline[];
  waterPolygons: WaterPolygon[];
  parks: ParkPolygon[];
  trees: [number, number][];
  signals: [number, number][];
}

interface BridgeDeckProfile {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  deckY: number;
  rampLen: number;
  axis: 'x' | 'z';
}

// Smooth drivable bridge & B71 expressway elevation profiles over the Elbe & crossings
const BRIDGE_PROFILES: BridgeDeckProfile[] = [
  // Sternbrücke (Stromelbe -> Rotehorninsel)
  { minX: 255, maxX: 465, minZ: 342, maxZ: 392, deckY: 8.6, rampLen: 48, axis: 'x' },
  // Anna-Ebert-Brücke (Alte Elbe)
  { minX: 985, maxX: 1170, minZ: 332, maxZ: 378, deckY: 7.4, rampLen: 42, axis: 'x' },
  // Strombrücke (Central Altstadt -> Werder / Cracau)
  { minX: 250, maxX: 525, minZ: -255, maxZ: -195, deckY: 8.8, rampLen: 55, axis: 'x' },
];

export class WorldData {
  readonly data: MagdeburgWorldJson;
  private roadBuckets = new Map<string, RoadPolyline[]>();
  private readonly bucketSize = 150;

  constructor(data: MagdeburgWorldJson) {
    this.data = data;
    this.indexRoads();
  }

  static async load(): Promise<WorldData> {
    const res = await fetch(ASSET_MANIFEST.worldData);
    if (!res.ok) {
      throw new Error(`Konnte ${ASSET_MANIFEST.worldData} nicht laden (${res.status})`);
    }
    const json = (await res.json()) as MagdeburgWorldJson;
    return new WorldData(json);
  }

  private indexRoads(): void {
    for (const road of this.data.roads) {
      const seen = new Set<string>();
      for (const [x, z] of road.pts) {
        const bx = Math.floor(x / this.bucketSize);
        const bz = Math.floor(z / this.bucketSize);
        for (let dx = -1; dx <= 1; dx++) {
          for (let dz = -1; dz <= 1; dz++) {
            const key = `${bx + dx},${bz + dz}`;
            if (seen.has(key)) continue;
            seen.add(key);
            let list = this.roadBuckets.get(key);
            if (!list) {
              list = [];
              this.roadBuckets.set(key, list);
            }
            list.push(road);
          }
        }
      }
    }
  }

  /**
   * Bilinear DEM height + smooth bridge ramp decks so vehicles can cross the Elbe seamlessly.
   */
  getGroundHeight(x: number, z: number): number {
    const t = this.data.terrain;
    const u = Math.max(0, Math.min(1, (x - t.minX) / (t.maxX - t.minX)));
    const v = Math.max(0, Math.min(1, (z - t.minZ) / (t.maxZ - t.minZ)));

    const fx = u * (t.cols - 1);
    const fz = v * (t.rows - 1);
    const c0 = Math.floor(fx);
    const r0 = Math.floor(fz);
    const c1 = Math.min(t.cols - 1, c0 + 1);
    const r1 = Math.min(t.rows - 1, r0 + 1);
    const tx = fx - c0;
    const tz = fz - r0;

    const h00 = t.heights[r0 * t.cols + c0];
    const h10 = t.heights[r0 * t.cols + c1];
    const h01 = t.heights[r1 * t.cols + c0];
    const h11 = t.heights[r1 * t.cols + c1];

    const h0 = h00 + (h10 - h00) * tx;
    const h1 = h01 + (h11 - h01) * tx;
    let baseH = h0 + (h1 - h0) * tz;

    // Raise over drivable river bridges
    for (const bp of BRIDGE_PROFILES) {
      if (x >= bp.minX && x <= bp.maxX && z >= bp.minZ && z <= bp.maxZ) {
        const edgeDist = Math.min(x - bp.minX, bp.maxX - x);
        const ramp = Math.min(1, Math.max(0, edgeDist / bp.rampLen));
        const smooth = ramp * ramp * (3 - 2 * ramp);
        baseH = Math.max(baseH, baseH + (bp.deckY - baseH) * smooth);
      }
    }

    return baseH;
  }

  getDistrictLabel(x: number, z: number): string {
    if (Math.hypot(x, z) < 125) return 'Altstadt · Domplatz';
    if (Math.hypot(x + 14, z + 245) < 110) return 'Altstadt · Grüne Zitadelle';
    if (Math.hypot(x + 472, z - 434) < 160) return 'Hasselbachplatz';
    if (Math.hypot(x - 314, z - 367) < 150) return 'Sternbrücke · Fürstenwall';
    if (Math.hypot(x - 2180, z + 1569) < 350) return 'Cracau · Elbauenpark';
    if (x < -1300) return 'Magdeburger Ring (B71) · Stadtfeld';
    if (x < -650 && z < 400) return 'Stadtfeld Ost';
    if (x > 1250) return 'Cracau';
    if (x > 360 && x <= 1250 && z > -550 && z < 1450) return 'Stadtpark Rotehorn';
    if (z >= 780 && x < 550) return 'Buckau';
    if (x > -750 && x < 350 && z >= 220 && z < 780) return 'Hasselbachplatz-Viertel';
    return 'Altstadt · Breiter Weg';
  }

  /**
   * Finds the nearest drivable asphalt road center and heading angle for clean vehicle spawning.
   */
  findNearestDrivableRoad(
    targetX: number,
    targetZ: number,
  ): { x: number; y: number; z: number; yaw: number; roadName: string } {
    const bx = Math.floor(targetX / this.bucketSize);
    const bz = Math.floor(targetZ / this.bucketSize);

    const candidates: RoadPolyline[] = [];
    for (let rad = 0; rad <= 2; rad++) {
      for (let dx = -rad; dx <= rad; dx++) {
        for (let dz = -rad; dz <= rad; dz++) {
          const list = this.roadBuckets.get(`${bx + dx},${bz + dz}`);
          if (list) candidates.push(...list);
        }
      }
      if (candidates.length > 0) break;
    }

    let bestDist2 = Infinity;
    let bestX = targetX;
    let bestZ = targetZ;
    let bestYaw = 0;
    let bestName = 'Magdeburg Straße';

    const drivable = new Set([
      'motorway',
      'trunk',
      'primary',
      'secondary',
      'tertiary',
      'residential',
      'unclassified',
      'living_street',
    ]);

    for (const r of candidates) {
      if (!drivable.has(r.cls) || r.pts.length < 2) continue;
      for (let i = 0; i < r.pts.length - 1; i++) {
        const [ax, az] = r.pts[i];
        const [cx, cz] = r.pts[i + 1];
        const vx = cx - ax;
        const vz = cz - az;
        const len2 = vx * vx + vz * vz;
        if (len2 < 0.2) continue;
        const t = Math.max(0, Math.min(1, ((targetX - ax) * vx + (targetZ - az) * vz) / len2));
        const px = ax + vx * t;
        const pz = az + vz * t;
        const d2 = (px - targetX) * (px - targetX) + (pz - targetZ) * (pz - targetZ);
        if (d2 < bestDist2) {
          bestDist2 = d2;
          bestX = px;
          bestZ = pz;
          bestYaw = Math.atan2(-vx, -vz); // Three.js forward is -Z when yaw=0
          bestName = r.name || r.ref || r.cls;
        }
      }
    }

    const groundY = this.getGroundHeight(bestX, bestZ);
    return { x: bestX, y: Math.max(1.2, groundY), z: bestZ, yaw: bestYaw, roadName: bestName };
  }
}
