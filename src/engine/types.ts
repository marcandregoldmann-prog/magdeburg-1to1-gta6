import type { LandmarkId, VehicleClassId } from '../config/assets';

export type WeatherMode =
  | 'golden_hour'
  | 'windy_changeable'
  | 'elbe_fog'
  | 'rain_wet'
  | 'night';

export type QualityPreset = 'sharp_2k' | 'balanced' | 'performance';

export type WeaponId = 'pistol' | 'smg' | 'rifle';

export type DrivingCameraMode = 'wide' | 'close' | 'hood';

export type VehicleSteerControlMode = 'buttons' | 'joystick';

export interface LoadProgressState {
  ready: boolean;
  progress: number; // 0..100
  stage: string;
  error?: string;
}

export interface VehicleHudSummary {
  id: string;
  classId: VehicleClassId;
  label: string;
  x: number;
  z: number;
  yaw: number;
  isPolice: boolean;
}

export interface GameHudSnapshot {
  playerMode: 'foot' | 'vehicle';
  playerX: number;
  playerY: number;
  playerZ: number;
  playerYaw: number;
  cameraYaw: number;
  district: string;
  nearbyVehicle: {
    id: string;
    label: string;
    classId: VehicleClassId;
  } | null;
  activeVehicle: {
    id: string;
    classId: VehicleClassId;
    label: string;
    speedKmh: number;
    gear: string;
    lightsOn: boolean;
    sirenActive: boolean;
    isPolice: boolean;
    cameraMode: DrivingCameraMode;
  } | null;
  weapon: {
    id: WeaponId;
    name: string;
    ammo: number;
    magSize: number;
    reloading: boolean;
    aiming: boolean;
    spreadRadius: number;
    hitMarkerTimer: number;
  };
  weather: WeatherMode;
  autoCycle: boolean;
  quality: QualityPreset;
  steerMode: VehicleSteerControlMode;
  muted: boolean;
  showPerf: boolean;
  fps: number;
  drawCalls: number;
  triangles: number;
  activeChunks: number;
  renderResolution: string;
  vehiclesOnMap: VehicleHudSummary[];
  dataSources: {
    buildings: string;
    streetsAndWater: string;
    elevation: string;
    buildingCount: number;
    roadCount: number;
  };
}

export interface LandmarkMeta {
  id: LandmarkId;
  name: string;
  subtitle: string;
  lat: number;
  lon: number;
  pos: [number, number];
  spawnPos: [number, number];
}
