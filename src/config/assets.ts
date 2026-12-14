export type LandmarkId =
  | 'dom'
  | 'gruene_zitadelle'
  | 'hasselbachplatz'
  | 'sternbruecke'
  | 'jahrtausendturm'
  | 'magdeburger_ring';

export type VehicleClassId = 'compact' | 'sports' | 'suv' | 'van' | 'police';

export interface TextureSetManifest {
  map: string;
  normalMap: string;
  roughnessMap: string;
}

export interface OptionalGlbAsset {
  url: string;
  enabled: boolean;
  scale?: number;
  rotationY?: number;
}

const BASE = import.meta.env.BASE_URL || './';

function assetUrl(relPath: string): string {
  const cleanRel = relPath.replace(/^\/+/, '');
  if (BASE.endsWith('/')) return `${BASE}${cleanRel}`;
  return `${BASE}/${cleanRel}`;
}

function decoderUrl(relPath: string): string {
  const rel = assetUrl(relPath);
  if (typeof window === 'undefined') return rel;
  return new URL(rel, window.location.href).href;
}

export const ASSET_MANIFEST = {
  worldData: assetUrl('data/magdeburg_world.json'),
  decoders: {
    draco: decoderUrl('decoders/draco/'),
    basis: decoderUrl('decoders/basis/'),
  },
  hdris: {
    golden_hour: assetUrl('assets/hdri/golden_hour.bin'),
    windy_changeable: assetUrl('assets/hdri/day_windy.bin'),
    elbe_fog: assetUrl('assets/hdri/day_windy.bin'),
    rain_wet: assetUrl('assets/hdri/day_windy.bin'),
    night: assetUrl('assets/hdri/night.bin'),
  },
  textures: {
    asphalt: {
      map: assetUrl('assets/textures/asphalt_diff.jpg'),
      normalMap: assetUrl('assets/textures/asphalt_nor.jpg'),
      roughnessMap: assetUrl('assets/textures/asphalt_rough.jpg'),
    },
    sandstone: {
      map: assetUrl('assets/textures/sandstone_diff.jpg'),
      normalMap: assetUrl('assets/textures/sandstone_nor.jpg'),
      roughnessMap: assetUrl('assets/textures/sandstone_rough.jpg'),
    },
    brick: {
      map: assetUrl('assets/textures/brick_diff.jpg'),
      normalMap: assetUrl('assets/textures/brick_nor.jpg'),
      roughnessMap: assetUrl('assets/textures/brick_rough.jpg'),
    },
    plaster: {
      map: assetUrl('assets/textures/plaster_diff.jpg'),
      normalMap: assetUrl('assets/textures/plaster_nor.jpg'),
      roughnessMap: assetUrl('assets/textures/plaster_rough.jpg'),
    },
    roof_tiles: {
      map: assetUrl('assets/textures/roof_tiles_diff.jpg'),
      normalMap: assetUrl('assets/textures/roof_tiles_nor.jpg'),
      roughnessMap: assetUrl('assets/textures/roof_tiles_rough.jpg'),
    },
    cobblestone: {
      map: assetUrl('assets/textures/cobblestone_diff.jpg'),
      normalMap: assetUrl('assets/textures/cobblestone_nor.jpg'),
      roughnessMap: assetUrl('assets/textures/cobblestone_rough.jpg'),
    },
    grass: {
      map: assetUrl('assets/textures/grass_diff.jpg'),
      normalMap: assetUrl('assets/textures/grass_nor.jpg'),
      roughnessMap: assetUrl('assets/textures/grass_rough.jpg'),
    },
    concrete: {
      map: assetUrl('assets/textures/concrete_diff.jpg'),
      normalMap: assetUrl('assets/textures/concrete_nor.jpg'),
      roughnessMap: assetUrl('assets/textures/concrete_rough.jpg'),
    },
  } satisfies Record<string, TextureSetManifest>,
  character: {
    url: assetUrl('assets/models/character_player.glb'),
    enabled: true,
    scale: 1.0,
  } satisfies OptionalGlbAsset,
  vehicles: {
    compact: { url: assetUrl('assets/models/vehicle_compact.glb'), enabled: false },
    sports: { url: assetUrl('assets/models/vehicle_sports.glb'), enabled: true, scale: 1.0 },
    suv: { url: assetUrl('assets/models/vehicle_suv.glb'), enabled: false },
    van: { url: assetUrl('assets/models/vehicle_van.glb'), enabled: false },
    police: { url: assetUrl('assets/models/vehicle_police.glb'), enabled: false },
  } satisfies Record<VehicleClassId, OptionalGlbAsset>,
  /**
   * Drop-in .glb overrides for Magdeburg Hero Landmarks.
   * Place files into public/assets/landmarks/<id>.glb and flip enabled: true.
   */
  landmarks: {
    dom: { url: assetUrl('assets/landmarks/dom.glb'), enabled: false, scale: 1.0, rotationY: 0 },
    gruene_zitadelle: { url: assetUrl('assets/landmarks/gruene_zitadelle.glb'), enabled: false, scale: 1.0, rotationY: 0 },
    hasselbachplatz: { url: assetUrl('assets/landmarks/hasselbachplatz.glb'), enabled: false, scale: 1.0, rotationY: 0 },
    sternbruecke: { url: assetUrl('assets/landmarks/sternbruecke.glb'), enabled: false, scale: 1.0, rotationY: 0 },
    jahrtausendturm: { url: assetUrl('assets/landmarks/jahrtausendturm.glb'), enabled: false, scale: 1.0, rotationY: 0 },
    magdeburger_ring: { url: assetUrl('assets/landmarks/magdeburger_ring.glb'), enabled: false, scale: 1.0, rotationY: 0 },
  } satisfies Record<LandmarkId, OptionalGlbAsset>,
} as const;
