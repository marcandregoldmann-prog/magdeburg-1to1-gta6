#!/usr/bin/env node
/**
 * Magdeburg 1:1 Real Geodata Pipeline
 *
 * 1. Primary 3D Buildings: LVermGeo Sachsen-Anhalt Open Data LoD2 WFS
 *    (ALKIS_LOD2_BU:BU.Building, ETRS89 / EPSG:4258, true height & footprint)
 * 2. Roads, MVB Tramways, Elbe Water, Parks, Trees & Roof Enrichment:
 *    Overpass API with automatic tiled OSM API v0.6 fallback
 * 3. Topography DEM: Open-Meteo Copernicus DEM 30m elevation grid (48x48)
 *
 * Output: public/data/magdeburg_world.json in local metric ENU coordinates
 * anchored at Magdeburger Domplatz (52.1247° N, 11.6345° E), Y=0 at Elbe 42.0m NHN.
 */

import fs from 'node:fs/promises';
import path from 'node:path';

const ORIGIN_LAT = 52.1247;
const ORIGIN_LON = 11.6345;
const BASE_ELEVATION_NHN = 42.0; // Elbe nominal water surface ~42m NHN -> Y = 0.0m

const METERS_PER_DEG_LON = 68345.0; // 111320 * cos(52.1247°)
const METERS_PER_DEG_LAT = 111270.0;

const BBOX = {
  minLat: 52.106,
  maxLat: 52.143,
  minLon: 11.602,
  maxLon: 11.672,
};

const OUT_PATH = path.resolve(process.cwd(), 'public/data/magdeburg_world.json');

function toENU(lon, lat) {
  return [
    Math.round((lon - ORIGIN_LON) * METERS_PER_DEG_LON * 10) / 10,
    Math.round(-(lat - ORIGIN_LAT) * METERS_PER_DEG_LAT * 10) / 10,
  ];
}

function q1(n) {
  return Math.round(n * 10) / 10;
}

function polygonAreaXZ(pts) {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, z1] = pts[i];
    const [x2, z2] = pts[(i + 1) % pts.length];
    a += x1 * z2 - x2 * z1;
  }
  return a * 0.5;
}

function simplifyRing(pts, eps = 0.25) {
  if (pts.length <= 4) return pts;
  const out = [];
  for (let i = 0; i < pts.length; i++) {
    const prev = out.length > 0 ? out[out.length - 1] : pts[pts.length - 1];
    const curr = pts[i];
    const next = pts[(i + 1) % pts.length];
    if (Math.hypot(curr[0] - prev[0], curr[1] - prev[1]) < 0.3) continue;
    const dx1 = curr[0] - prev[0];
    const dz1 = curr[1] - prev[1];
    const dx2 = next[0] - curr[0];
    const dz2 = next[1] - curr[1];
    const len1 = Math.hypot(dx1, dz1);
    const len2 = Math.hypot(dx2, dz2);
    if (len1 > 0.01 && len2 > 0.01) {
      const cross = Math.abs(dx1 * dz2 - dz1 * dx2) / len1;
      const dot = (dx1 * dx2 + dz1 * dz2) / (len1 * len2);
      if (cross < eps && dot > 0.96) continue;
    }
    out.push(curr);
  }
  return out.length >= 3 ? out : pts;
}

function centroidXZ(pts) {
  let sx = 0;
  let sz = 0;
  for (const [x, z] of pts) {
    sx += x;
    sz += z;
  }
  return [q1(sx / pts.length), q1(sz / pts.length)];
}

function pointInPolyXZ(px, pz, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0];
    const zi = poly[i][1];
    const xj = poly[j][0];
    const zj = poly[j][1];
    const intersect = zi > pz !== zj > pz && px < ((xj - xi) * (pz - zi)) / (zj - zi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function classifyDistrict(cx, cz) {
  if (cx < -1250) return 'stadtfeld';
  if (cx < -650 && cz < 400) return 'stadtfeld';
  if (cx > 1250) return 'cracau';
  if (cx > 360 && cx <= 1250 && cz > -550 && cz < 1450) return 'rotehorn';
  if (cz >= 780 && cx < 550) return 'buckau';
  if (cx > -750 && cx < 350 && cz >= 220 && cz < 780) return 'hasselbach';
  return 'altstadt';
}

function isInsideHeroExclusion(cx, cz, area) {
  // Magdeburger Dom (only the cathedral nave + twin towers footprint, leaving Domplatz buildings intact)
  if (Math.hypot(cx - 8, cz - 28) < 58 && area > 200) return true;
  if (Math.abs(cx - 8) < 42 && Math.abs(cz - 28) < 55 && area > 120) return true;
  // Grüne Zitadelle (Hundertwasserhaus block at Breiter Weg 8-10)
  if (cx > -60 && cx < 38 && cz > -292 && cz < -204) return true;
  // Jahrtausendturm im Elbauenpark
  if (Math.hypot(cx - 2180, cz + 1569) < 55) return true;
  return false;
}

async function fetchWithRetry(url, options = {}, retries = 3) {
  let lastErr = null;
  for (let i = 0; i < retries; i++) {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), options.timeoutMs || 20000);
      const res = await fetch(url, {
        ...options,
        signal: controller.signal,
        headers: {
          'User-Agent': 'Magdeburg1to1Builder/1.0 (+https://github.com/magdeburg-3d)',
          ...(options.headers || {}),
        },
      });
      clearTimeout(timeout);
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} ${res.statusText}`);
      }
      return res;
    } catch (err) {
      lastErr = err;
      await new Promise((r) => setTimeout(r, 700 * (i + 1)));
    }
  }
  throw lastErr;
}

async function runPool(items, concurrency, fn) {
  const results = new Array(items.length);
  let idx = 0;
  async function worker() {
    while (true) {
      const myIdx = idx++;
      if (myIdx >= items.length) break;
      results[myIdx] = await fn(items[myIdx], myIdx);
    }
  }
  await Promise.all(Array.from({ length: concurrency }, worker));
  return results;
}

// ============================================================================
// 1. LVermGeo Sachsen-Anhalt Open Data LoD2 WFS
// ============================================================================
function parseWfsBuildingsXml(xml) {
  const buildings = [];
  const memberRegex = /<wfs:member>([\s\S]*?)<\/wfs:member>/g;
  let m;
  while ((m = memberRegex.exec(xml)) !== null) {
    const block = m[1];
    const idMatch = block.match(/<ALKIS_LOD2_BU:LOCALID>([^<]+)<\/ALKIS_LOD2_BU:LOCALID>/);
    const elevMatch = block.match(/<ALKIS_LOD2_BU:ELEVATION>([^<]+)<\/ALKIS_LOD2_BU:ELEVATION>/);
    const heightMatch = block.match(/<ALKIS_LOD2_BU:HEIGHTABOVEGROUND>([^<]+)<\/ALKIS_LOD2_BU:HEIGHTABOVEGROUND>/);

    const posLists = [];
    const posRegex = /<gml:posList[^>]*>([^<]+)<\/gml:posList>/g;
    let pm;
    while ((pm = posRegex.exec(block)) !== null) {
      const nums = pm[1].trim().split(/\s+/).map(Number);
      if (nums.length >= 9) posLists.push(nums);
    }
    if (posLists.length === 0) continue;

    // Pick largest polygon ring as footprint
    let bestRing = null;
    let bestArea = -1;
    for (const nums of posLists) {
      const pts = [];
      for (let i = 0; i + 2 < nums.length; i += 3) {
        const lat = nums[i];
        const lon = nums[i + 1];
        pts.push(toENU(lon, lat));
      }
      if (pts.length > 3) {
        const first = pts[0];
        const last = pts[pts.length - 1];
        if (Math.hypot(first[0] - last[0], first[1] - last[1]) < 0.25) {
          pts.pop();
        }
      }
      if (pts.length < 3) continue;
      const area = Math.abs(polygonAreaXZ(pts));
      if (area > bestArea) {
        bestArea = area;
        bestRing = pts;
      }
    }

    if (!bestRing || bestArea < 8) continue;
    const simplified = simplifyRing(bestRing, 0.2);
    if (simplified.length < 3) continue;
    // Ensure consistent CCW winding in XZ
    if (polygonAreaXZ(simplified) < 0) simplified.reverse();

    const elevNHN = elevMatch ? parseFloat(elevMatch[1]) : 50.0;
    const h = heightMatch ? parseFloat(heightMatch[1]) : 11.0;
    const [cx, cz] = centroidXZ(simplified);
    const localId = idMatch ? idMatch[1].trim() : `wfs_${buildings.length}`;

    buildings.push({
      id: localId,
      src: 'lod2',
      pts: simplified,
      cx,
      cz,
      area: Math.round(bestArea),
      baseY: q1(elevNHN - BASE_ELEVATION_NHN),
      height: q1(Math.max(3.0, Math.min(115.0, Number.isFinite(h) ? h : 10.5))),
      district: classifyDistrict(cx, cz),
      roof: 'gabled',
      color: null,
    });
  }
  return buildings;
}

async function fetchLVermGeoLoD2() {
  const WFS_BASE = 'https://www.geodatenportal.sachsen-anhalt.de/ows_ST_LVermGeo_LoD2_WFS';
  const rows = 5;
  const cols = 5;
  const tiles = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const minLat = BBOX.minLat + (r / rows) * (BBOX.maxLat - BBOX.minLat);
      const maxLat = BBOX.minLat + ((r + 1) / rows) * (BBOX.maxLat - BBOX.minLat);
      const minLon = BBOX.minLon + (c / cols) * (BBOX.maxLon - BBOX.minLon);
      const maxLon = BBOX.minLon + ((c + 1) / cols) * (BBOX.maxLon - BBOX.minLon);
      tiles.push({ minLat, maxLat, minLon, maxLon, idx: r * cols + c });
    }
  }

  const byId = new Map();
  let failedTiles = 0;

  await runPool(tiles, 3, async (t) => {
    try {
      let startIndex = 0;
      const pageSize = 2000;
      while (true) {
        const url =
          `${WFS_BASE}?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature` +
          `&TYPENAMES=ALKIS_LOD2_BU:BU.Building&COUNT=${pageSize}&STARTINDEX=${startIndex}` +
          `&BBOX=${t.minLat.toFixed(6)},${t.minLon.toFixed(6)},${t.maxLat.toFixed(6)},${t.maxLon.toFixed(6)},urn:ogc:def:crs:EPSG::4258`;
        const res = await fetchWithRetry(url, { timeoutMs: 25000 }, 3);
        const xml = await res.text();
        const returnedMatch = xml.match(/numberReturned="(\d+)"/);
        const matchedMatch = xml.match(/numberMatched="(\d+)"/);
        const parsed = parseWfsBuildingsXml(xml);
        for (const b of parsed) {
          if (!byId.has(b.id)) byId.set(b.id, b);
        }
        const returned = returnedMatch ? parseInt(returnedMatch[1], 10) : parsed.length;
        const matched = matchedMatch ? parseInt(matchedMatch[1], 10) : returned;
        if (returned === 0 || startIndex + returned >= matched) break;
        startIndex += returned;
      }
    } catch (err) {
      failedTiles++;
      console.warn(`[LVermGeo LoD2] Tile ${t.idx} failed: ${err.message}`);
    }
  });

  console.log(`[LVermGeo LoD2] Fetched ${byId.size} unique 3D LoD2 buildings (${failedTiles} tile failures).`);
  return { buildings: Array.from(byId.values()), failedTiles };
}

// ============================================================================
// 2. OpenStreetMap Data (Overpass -> Official OSM API v0.6 Tiled Fallback)
// ============================================================================
async function fetchOsmElements() {
  const overpassQuery = `[out:json][timeout:45];
(
  way["highway"](${BBOX.minLat},${BBOX.minLon},${BBOX.maxLat},${BBOX.maxLon});
  way["railway"="tram"](${BBOX.minLat},${BBOX.minLon},${BBOX.maxLat},${BBOX.maxLon});
  way["building"](${BBOX.minLat},${BBOX.minLon},${BBOX.maxLat},${BBOX.maxLon});
  way["natural"="water"](${BBOX.minLat},${BBOX.minLon},${BBOX.maxLat},${BBOX.maxLon});
  way["waterway"~"river|riverbank|canal"](${BBOX.minLat},${BBOX.minLon},${BBOX.maxLat},${BBOX.maxLon});
  relation["natural"="water"](${BBOX.minLat},${BBOX.minLon},${BBOX.maxLat},${BBOX.maxLon});
  relation["waterway"="riverbank"](${BBOX.minLat},${BBOX.minLon},${BBOX.maxLat},${BBOX.maxLon});
  way["leisure"~"park|garden"](${BBOX.minLat},${BBOX.minLon},${BBOX.maxLat},${BBOX.maxLon});
  way["landuse"~"grass|forest|meadow|recreation_ground|village_green"](${BBOX.minLat},${BBOX.minLon},${BBOX.maxLat},${BBOX.maxLon});
  node["natural"="tree"](${BBOX.minLat},${BBOX.minLon},${BBOX.maxLat},${BBOX.maxLon});
  node["highway"="traffic_signals"](${BBOX.minLat},${BBOX.minLon},${BBOX.maxLat},${BBOX.maxLon});
);
out body;
>;
out skel qt;`;

  const overpassEndpoints = [
    'https://overpass-api.de/api/interpreter',
    'https://overpass.private.coffee/api/interpreter',
  ];

  for (const ep of overpassEndpoints) {
    try {
      console.log(`[OSM] Trying Overpass endpoint ${ep}...`);
      const res = await fetchWithRetry(
        ep,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({ data: overpassQuery }).toString(),
          timeoutMs: 18000,
        },
        1,
      );
      const data = await res.json();
      if (Array.isArray(data.elements) && data.elements.length > 500) {
        console.log(`[OSM] Overpass succeeded with ${data.elements.length} elements.`);
        return { elements: data.elements, source: 'overpass' };
      }
    } catch (err) {
      console.warn(`[OSM] Overpass ${ep} unavailable: ${err.message}`);
    }
  }

  // Fallback: Official OpenStreetMap API v0.6 tiled map.json (tested reliable & fast!)
  console.log('[OSM] Falling back to Official OSM API v0.6 tiled download (7x6 grid)...');
  const cols = 7;
  const rows = 6;
  const tiles = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const minLat = BBOX.minLat + (r / rows) * (BBOX.maxLat - BBOX.minLat);
      const maxLat = BBOX.minLat + ((r + 1) / rows) * (BBOX.maxLat - BBOX.minLat);
      const minLon = BBOX.minLon + (c / cols) * (BBOX.maxLon - BBOX.minLon);
      const maxLon = BBOX.minLon + ((c + 1) / cols) * (BBOX.maxLon - BBOX.minLon);
      tiles.push({ minLat, maxLat, minLon, maxLon, idx: r * cols + c });
    }
  }

  const dedup = new Map();
  let okTiles = 0;

  await runPool(tiles, 4, async (t) => {
    const url = `https://api.openstreetmap.org/api/0.6/map.json?bbox=${t.minLon.toFixed(6)},${t.minLat.toFixed(6)},${t.maxLon.toFixed(6)},${t.maxLat.toFixed(6)}`;
    try {
      const res = await fetchWithRetry(url, { timeoutMs: 25000 }, 3);
      const data = await res.json();
      if (Array.isArray(data.elements)) {
        for (const el of data.elements) {
          dedup.set(`${el.type}:${el.id}`, el);
        }
        okTiles++;
      }
    } catch (err) {
      console.warn(`[OSM v0.6] Tile ${t.idx} error: ${err.message}`);
    }
  });

  console.log(`[OSM v0.6] Fetched ${okTiles}/${tiles.length} tiles -> ${dedup.size} deduplicated OSM elements.`);
  return { elements: Array.from(dedup.values()), source: 'osm_api_v06' };
}

function stitchOuterWays(wayIds, waysMap) {
  const segments = [];
  for (const wid of wayIds) {
    const w = waysMap.get(wid);
    if (w && Array.isArray(w.nodes) && w.nodes.length >= 2) {
      segments.push([...w.nodes]);
    }
  }
  const rings = [];
  while (segments.length > 0) {
    let curr = segments.shift();
    let changed = true;
    while (changed && curr[0] !== curr[curr.length - 1]) {
      changed = false;
      const tail = curr[curr.length - 1];
      const head = curr[0];
      for (let i = 0; i < segments.length; i++) {
        const s = segments[i];
        if (s[0] === tail) {
          curr.push(...s.slice(1));
          segments.splice(i, 1);
          changed = true;
          break;
        }
        if (s[s.length - 1] === tail) {
          curr.push(...s.slice(0, -1).reverse());
          segments.splice(i, 1);
          changed = true;
          break;
        }
        if (s[s.length - 1] === head) {
          curr = [...s.slice(0, -1), ...curr];
          segments.splice(i, 1);
          changed = true;
          break;
        }
        if (s[0] === head) {
          curr = [...s.slice(1).reverse(), ...curr];
          segments.splice(i, 1);
          changed = true;
          break;
        }
      }
    }
    if (curr.length >= 4) rings.push(curr);
  }
  return rings;
}

function buildRiverRibbon(pts, halfWidth) {
  if (pts.length < 2) return null;
  const left = [];
  const right = [];
  for (let i = 0; i < pts.length; i++) {
    const pPrev = pts[Math.max(0, i - 1)];
    const pNext = pts[Math.min(pts.length - 1, i + 1)];
    const dx = pNext[0] - pPrev[0];
    const dz = pNext[1] - pPrev[1];
    const len = Math.hypot(dx, dz) || 1;
    const nx = -dz / len;
    const nz = dx / len;
    left.push([q1(pts[i][0] + nx * halfWidth), q1(pts[i][1] + nz * halfWidth)]);
    right.push([q1(pts[i][0] - nx * halfWidth), q1(pts[i][1] - nz * halfWidth)]);
  }
  return [...left, ...right.reverse()];
}

const ROAD_CLASSES = new Set([
  'motorway',
  'motorway_link',
  'trunk',
  'trunk_link',
  'primary',
  'primary_link',
  'secondary',
  'secondary_link',
  'tertiary',
  'tertiary_link',
  'residential',
  'unclassified',
  'living_street',
  'pedestrian',
  'service',
]);

function defaultRoadWidth(cls, lanes) {
  const laneW = lanes ? lanes * 3.35 : 0;
  if (laneW >= 4) return q1(laneW);
  switch (cls) {
    case 'motorway':
      return 12.5;
    case 'trunk':
      return 11.0;
    case 'primary':
      return 10.0;
    case 'secondary':
      return 8.5;
    case 'tertiary':
      return 7.5;
    case 'motorway_link':
    case 'trunk_link':
    case 'primary_link':
      return 6.5;
    case 'pedestrian':
      return 8.0;
    case 'living_street':
      return 5.2;
    case 'service':
      return 4.2;
    default:
      return 6.2;
  }
}

function processOsmElements(elements) {
  const nodesMap = new Map();
  const waysMap = new Map();
  const relations = [];

  for (const el of elements) {
    if (el.type === 'node') nodesMap.set(el.id, el);
    else if (el.type === 'way') waysMap.set(el.id, el);
    else if (el.type === 'relation') relations.push(el);
  }

  const roads = [];
  const trams = [];
  const waterPolygons = [];
  const parks = [];
  const osmBuildings = [];
  const trees = [];
  const signals = [];

  const nodesToPts = (nodeIds) => {
    const pts = [];
    for (const nid of nodeIds) {
      const n = nodesMap.get(nid);
      if (n) pts.push(toENU(n.lon, n.lat));
    }
    return pts;
  };

  for (const n of nodesMap.values()) {
    const t = n.tags;
    if (!t) continue;
    if (t.natural === 'tree') trees.push(toENU(n.lon, n.lat));
    else if (t.highway === 'traffic_signals') signals.push(toENU(n.lon, n.lat));
  }

  for (const w of waysMap.values()) {
    const t = w.tags || {};
    if (!w.nodes || w.nodes.length < 2) continue;

    // 1. Roads
    if (t.highway && ROAD_CLASSES.has(t.highway)) {
      if (t.highway === 'service' && (t.service === 'driveway' || t.service === 'parking_aisle')) {
        // Keep only non-driveway service roads to keep geometry clean
      } else {
        const pts = nodesToPts(w.nodes);
        if (pts.length >= 2) {
          const lanes = t.lanes ? parseInt(t.lanes, 10) : 0;
          const width = t.width ? parseFloat(t.width) || defaultRoadWidth(t.highway, lanes) : defaultRoadWidth(t.highway, lanes);
          roads.push({
            id: w.id,
            cls: t.highway,
            name: t.name || '',
            ref: t.ref || '',
            width: q1(Math.max(3.5, Math.min(24, width))),
            bridge: t.bridge === 'yes' || t.bridge === 'viaduct',
            layer: t.layer ? parseInt(t.layer, 10) || 0 : 0,
            oneway: t.oneway === 'yes',
            surface: t.surface || 'asphalt',
            pts,
          });
        }
      }
    }

    // 2. MVB Tram tracks
    if (t.railway === 'tram') {
      const pts = nodesToPts(w.nodes);
      if (pts.length >= 2) {
        trams.push({
          id: w.id,
          bridge: t.bridge === 'yes',
          pts,
        });
      }
    }

    const isClosed = w.nodes[0] === w.nodes[w.nodes.length - 1] && w.nodes.length >= 4;

    // 3. Water polygons & river centerlines
    if (isClosed && (t.natural === 'water' || t.waterway === 'riverbank' || t.landuse === 'basin')) {
      const pts = simplifyRing(nodesToPts(w.nodes.slice(0, -1)), 0.6);
      if (pts.length >= 3 && Math.abs(polygonAreaXZ(pts)) > 40) {
        if (polygonAreaXZ(pts) < 0) pts.reverse();
        waterPolygons.push({ outer: pts, holes: [], name: t.name || 'Elbe' });
      }
    } else if (t.waterway === 'river' || t.waterway === 'canal') {
      const pts = nodesToPts(w.nodes);
      if (pts.length >= 2) {
        const lower = (t.name || '').toLowerCase();
        const halfW = lower.includes('alte elbe') ? 32 : lower.includes('zollelbe') ? 22 : lower.includes('elbe') ? 66 : 16;
        const ribbon = buildRiverRibbon(pts, halfW);
        if (ribbon && ribbon.length >= 4) {
          if (polygonAreaXZ(ribbon) < 0) ribbon.reverse();
          waterPolygons.push({ outer: ribbon, holes: [], name: t.name || 'Elbe' });
        }
      }
    }

    // 4. Parks & green spaces
    if (
      isClosed &&
      (t.leisure === 'park' ||
        t.leisure === 'garden' ||
        t.landuse === 'grass' ||
        t.landuse === 'forest' ||
        t.landuse === 'meadow' ||
        t.landuse === 'recreation_ground' ||
        t.landuse === 'village_green' ||
        t.natural === 'wood')
    ) {
      const pts = simplifyRing(nodesToPts(w.nodes.slice(0, -1)), 0.8);
      if (pts.length >= 3 && Math.abs(polygonAreaXZ(pts)) > 80) {
        if (polygonAreaXZ(pts) < 0) pts.reverse();
        parks.push({ pts, kind: t.leisure || t.landuse || t.natural });
      }
    }

    // 5. OSM Buildings (for roof/color enrichment + fallback)
    if (isClosed && t.building) {
      const pts = simplifyRing(nodesToPts(w.nodes.slice(0, -1)), 0.2);
      if (pts.length >= 3) {
        const area = Math.abs(polygonAreaXZ(pts));
        if (area >= 12) {
          if (polygonAreaXZ(pts) < 0) pts.reverse();
          const [cx, cz] = centroidXZ(pts);
          const levels = t['building:levels'] ? parseFloat(t['building:levels']) : 0;
          const explicitH = t.height ? parseFloat(t.height) : 0;
          const height = explicitH > 2 ? explicitH : levels > 0 ? levels * 3.35 + 1.2 : 11.5;
          osmBuildings.push({
            id: `osm_${w.id}`,
            src: 'osm',
            pts,
            cx,
            cz,
            area: Math.round(area),
            baseY: null,
            height: q1(Math.max(3.5, Math.min(115, height))),
            district: classifyDistrict(cx, cz),
            roof: mapOsmRoof(t['roof:shape']),
            color: t['building:colour'] || null,
          });
        }
      }
    }
  }

  // Multipolygon relations (especially Elbe riverbank & parks)
  for (const rel of relations) {
    const t = rel.tags || {};
    if (t.type !== 'multipolygon') continue;
    const isWater = t.natural === 'water' || t.waterway === 'riverbank';
    const isPark =
      t.leisure === 'park' ||
      t.landuse === 'forest' ||
      t.landuse === 'grass' ||
      t.landuse === 'recreation_ground' ||
      t.natural === 'wood';
    if (!isWater && !isPark) continue;

    const outerIds = (rel.members || []).filter((m) => m.type === 'way' && (m.role === 'outer' || m.role === '')).map((m) => m.ref);
    const innerIds = (rel.members || []).filter((m) => m.type === 'way' && m.role === 'inner').map((m) => m.ref);

    const outerRings = stitchOuterWays(outerIds, waysMap);
    const innerRings = stitchOuterWays(innerIds, waysMap);

    for (const r of outerRings) {
      const pts = simplifyRing(nodesToPts(r.slice(0, -1)), 0.8);
      if (pts.length < 3 || Math.abs(polygonAreaXZ(pts)) < 80) continue;
      if (polygonAreaXZ(pts) < 0) pts.reverse();
      if (isWater) {
        const holes = [];
        for (const ir of innerRings) {
          const hpts = simplifyRing(nodesToPts(ir.slice(0, -1)), 0.8);
          if (hpts.length >= 3 && Math.abs(polygonAreaXZ(hpts)) > 60) {
            if (polygonAreaXZ(hpts) > 0) hpts.reverse();
            holes.push(hpts);
          }
        }
        waterPolygons.push({ outer: pts, holes, name: t.name || 'Elbe' });
      } else if (isPark) {
        parks.push({ pts, kind: t.leisure || t.landuse || 'park' });
      }
    }
  }

  return { roads, trams, waterPolygons, parks, osmBuildings, trees, signals };
}

function mapOsmRoof(tag) {
  if (!tag) return null;
  const s = tag.toLowerCase();
  if (s === 'flat') return 'flat';
  if (s === 'hipped' || s === 'half-hipped') return 'hipped';
  if (s === 'mansard') return 'mansard';
  if (s === 'pyramidal') return 'hipped';
  return 'gabled';
}

// ============================================================================
// 3. Real Topography DEM from LVermGeo LoD2 Survey Elevations + Elbe Carving
// ============================================================================
async function buildElevationGrid(lod2Buildings, waterPolygons) {
  const cols = 64;
  const rows = 64;
  const minX = toENU(BBOX.minLon, BBOX.maxLat)[0];
  const maxX = toENU(BBOX.maxLon, BBOX.minLat)[0];
  const minZ = toENU(BBOX.minLon, BBOX.maxLat)[1];
  const maxZ = toENU(BBOX.maxLon, BBOX.minLat)[1];

  // Use all real LVermGeo LoD2 building base elevations (ALS LiDAR survey ground heights)
  const samples = lod2Buildings
    .filter((b) => Number.isFinite(b.baseY) && b.baseY > -5 && b.baseY < 80)
    .map((b) => ({ x: b.cx, z: b.cz, y: b.baseY }));

  // Spatial bucket index for fast IDW lookup
  const cellSz = 160;
  const grid = new Map();
  for (const s of samples) {
    const key = `${Math.floor(s.x / cellSz)},${Math.floor(s.z / cellSz)}`;
    if (!grid.has(key)) grid.set(key, []);
    grid.get(key).push(s);
  }

  const heights = new Array(cols * rows).fill(6.0);

  for (let r = 0; r < rows; r++) {
    const z = minZ + (r / (rows - 1)) * (maxZ - minZ);
    for (let c = 0; c < cols; c++) {
      const x = minX + (c / (cols - 1)) * (maxX - minX);
      const idx = r * cols + c;

      // Check if point lies inside Elbe / Stromelbe / Alte Elbe water
      let inWater = false;
      for (const wp of waterPolygons) {
        if (pointInPolyXZ(x, z, wp.outer)) {
          let inHole = false;
          for (const h of wp.holes || []) {
            if (pointInPolyXZ(x, z, h)) {
              inHole = true;
              break;
            }
          }
          if (!inHole) {
            inWater = true;
            break;
          }
        }
      }

      if (inWater) {
        heights[idx] = -2.4;
        continue;
      }

      // IDW over nearby LVermGeo survey points (sharp radius so Fürstenwall escarpment stays crisp!)
      const gx = Math.floor(x / cellSz);
      const gz = Math.floor(z / cellSz);
      let wSum = 0;
      let ySum = 0;
      for (const rad of [1, 3, 6]) {
        wSum = 0;
        ySum = 0;
        for (let dx = -rad; dx <= rad; dx++) {
          for (let dz = -rad; dz <= rad; dz++) {
            const list = grid.get(`${gx + dx},${gz + dz}`);
            if (!list) continue;
            for (const s of list) {
              const d2 = (s.x - x) * (s.x - x) + (s.z - z) * (s.z - z);
              if (d2 > (rad * cellSz) * (rad * cellSz)) continue;
              const w = 1.0 / (d2 + 180.0);
              wSum += w;
              ySum += w * s.y;
            }
          }
        }
        if (wSum > 0) break;
      }

      let h = wSum > 0 ? ySum / wSum : 5.5;
      if (h < 1.1) h = 1.1; // Dry banks stay safely above Elbe water level Y=0
      heights[idx] = q1(h);
    }
  }

  console.log(`[DEM] Built real ${cols}x${rows} topography grid from ${samples.length} LVermGeo LiDAR elevation points + Elbe channel carving.`);

  return {
    source: samples.length > 500 ? 'lvermgeo_lod2_lidar_dem' : 'analytical_fallback',
    minX: q1(minX),
    maxX: q1(maxX),
    minZ: q1(minZ),
    maxZ: q1(maxZ),
    cols,
    rows,
    baseElevation: BASE_ELEVATION_NHN,
    heights,
  };
}

// ============================================================================
// 4. Merge, Enrich & Write Final Dataset
// ============================================================================
async function main() {
  console.log('=== Magdeburg 1:1 Geodata Pipeline ===');
  const [lod2, osm] = await Promise.all([fetchLVermGeoLoD2(), fetchOsmElements()]);
  const parsedOsm = processOsmElements(osm.elements);

  // Spatial grid index for OSM buildings to enrich LoD2 buildings with roof & color tags
  const cellSize = 100;
  const osmGrid = new Map();
  for (const ob of parsedOsm.osmBuildings) {
    const key = `${Math.floor(ob.cx / cellSize)},${Math.floor(ob.cz / cellSize)}`;
    if (!osmGrid.has(key)) osmGrid.set(key, []);
    osmGrid.get(key).push(ob);
  }

  const finalBuildings = [];
  const usedOsmIds = new Set();

  for (const b of lod2.buildings) {
    if (isInsideHeroExclusion(b.cx, b.cz, b.area)) continue;

    // Match nearby OSM building for roof shape & color enrichment
    const gx = Math.floor(b.cx / cellSize);
    const gz = Math.floor(b.cz / cellSize);
    let bestOsm = null;
    let bestDist = 18;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const list = osmGrid.get(`${gx + dx},${gz + dz}`);
        if (!list) continue;
        for (const ob of list) {
          const d = Math.hypot(ob.cx - b.cx, ob.cz - b.cz);
          if (d < bestDist) {
            bestDist = d;
            bestOsm = ob;
          }
        }
      }
    }

    if (bestOsm) {
      usedOsmIds.add(bestOsm.id);
      if (bestOsm.roof) b.roof = bestOsm.roof;
      if (bestOsm.color) b.color = bestOsm.color;
    }

    // Realistic Magdeburg roof heuristic if OSM didn't tag roof:shape
    if (!bestOsm?.roof) {
      if (b.height > 24 || b.area > 1600) b.roof = 'flat';
      else if (b.district === 'hasselbach' || b.district === 'stadtfeld') {
        b.roof = b.height > 14 ? 'mansard' : 'gabled';
      } else if (b.district === 'buckau' && b.area > 600) {
        b.roof = 'flat';
      } else {
        b.roof = b.area > 450 ? 'hipped' : 'gabled';
      }
    }

    finalBuildings.push(b);
  }

  // Fallback / supplement from OSM buildings if WFS missed any tile or building
  if (lod2.buildings.length < 1000 || lod2.failedTiles > 0) {
    for (const ob of parsedOsm.osmBuildings) {
      if (usedOsmIds.has(ob.id)) continue;
      if (isInsideHeroExclusion(ob.cx, ob.cz, ob.area)) continue;
      finalBuildings.push(ob);
    }
  }

  const terrain = await buildElevationGrid(lod2.buildings, parsedOsm.waterPolygons);

  const landmarks = [
    {
      id: 'dom',
      name: 'Magdeburger Dom',
      subtitle: 'St. Mauritius und Katharina · Domplatz',
      lat: 52.1247,
      lon: 11.6345,
      pos: toENU(11.6345, 52.1247),
      spawnPos: [25, -45], // Open Domplatz square north of Cathedral
    },
    {
      id: 'gruene_zitadelle',
      name: 'Grüne Zitadelle',
      subtitle: 'Hundertwasserhaus · Breiter Weg',
      lat: 52.1269,
      lon: 11.6343,
      pos: toENU(11.6343, 52.1269),
      spawnPos: [-65, -245], // Breiter Weg directly west of Grüne Zitadelle
    },
    {
      id: 'hasselbachplatz',
      name: 'Hasselbachplatz',
      subtitle: 'Gründerzeit-Zentrum & MVB-Knoten',
      lat: 52.1208,
      lon: 11.6276,
      pos: toENU(11.6276, 52.1208),
      spawnPos: [-472, 465],
    },
    {
      id: 'sternbruecke',
      name: 'Sternbrücke & Fürstenwall',
      subtitle: 'Elbübergang mit Blick auf den Dom',
      lat: 52.1214,
      lon: 11.6391,
      pos: toENU(11.6391, 52.1214),
      spawnPos: [245, 365],
    },
    {
      id: 'jahrtausendturm',
      name: 'Jahrtausendturm',
      subtitle: 'Elbauenpark · 60m Holzkonstruktion',
      lat: 52.1388,
      lon: 11.6664,
      pos: toENU(11.6664, 52.1388),
      spawnPos: [2120, -1530],
    },
    {
      id: 'magdeburger_ring',
      name: 'Magdeburger Ring (B71)',
      subtitle: 'Stadtautobahn · High-Speed-Trasse',
      lat: 52.1275,
      lon: 11.6130,
      pos: toENU(11.6130, 52.1275),
      spawnPos: [-1469, -312],
    },
  ];

  const payload = {
    meta: {
      city: 'Magdeburg',
      origin: { lat: ORIGIN_LAT, lon: ORIGIN_LON, baseElevationNHN: BASE_ELEVATION_NHN },
      bbox: BBOX,
      sources: {
        buildings: lod2.buildings.length > 0 ? 'LVermGeo Sachsen-Anhalt Open Data LoD2 WFS + OSM Enrichment' : 'OpenStreetMap',
        streetsAndWater: osm.source,
        elevation: terrain.source,
      },
      generatedAt: new Date().toISOString(),
      counts: {
        buildings: finalBuildings.length,
        lod2Buildings: lod2.buildings.length,
        roads: parsedOsm.roads.length,
        trams: parsedOsm.trams.length,
        waterPolygons: parsedOsm.waterPolygons.length,
        parks: parsedOsm.parks.length,
        trees: parsedOsm.trees.length,
        signals: parsedOsm.signals.length,
      },
    },
    terrain,
    landmarks,
    buildings: finalBuildings,
    roads: parsedOsm.roads,
    trams: parsedOsm.trams,
    waterPolygons: parsedOsm.waterPolygons,
    parks: parsedOsm.parks,
    trees: parsedOsm.trees,
    signals: parsedOsm.signals,
  };

  await fs.mkdir(path.dirname(OUT_PATH), { recursive: true });
  const jsonStr = JSON.stringify(payload);
  await fs.writeFile(OUT_PATH, jsonStr, 'utf-8');
  const sizeMb = (Buffer.byteLength(jsonStr, 'utf-8') / (1024 * 1024)).toFixed(2);
  console.log(`=== Saved ${OUT_PATH} (${sizeMb} MB) ===`);
  console.log('Counts:', payload.meta.counts);
}

main().catch((err) => {
  console.error('Fatal error in fetch-magdeburg-data:', err);
  process.exit(1);
});
