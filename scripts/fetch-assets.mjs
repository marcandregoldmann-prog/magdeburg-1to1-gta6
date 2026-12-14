#!/usr/bin/env node
/**
 * Fetches CC0 Poly Haven PBR textures & HDRIs, copies local Three.js Draco/Basis decoders,
 * and downloads CC0/MIT GLB models locally into public/assets/ to eliminate CORS issues.
 */

import fs from 'node:fs/promises';
import path from 'node:path';

const ROOT = process.cwd();

async function ensureDir(p) {
  await fs.mkdir(p, { recursive: true });
}

async function copyDir(src, dst) {
  await ensureDir(dst);
  const entries = await fs.readdir(src, { withFileTypes: true });
  for (const e of entries) {
    const s = path.join(src, e.name);
    const d = path.join(dst, e.name);
    if (e.isDirectory()) await copyDir(s, d);
    else await fs.copyFile(s, d);
  }
}

async function downloadFile(url, destPath) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 30000);
  const res = await fetch(url, {
    signal: controller.signal,
    headers: { 'User-Agent': 'Magdeburg1to1Assets/1.0' },
  });
  clearTimeout(timeout);
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  const buf = Buffer.from(await res.arrayBuffer());
  await ensureDir(path.dirname(destPath));
  await fs.writeFile(destPath, buf);
  return buf.length;
}

async function fetchPolyHavenTexture(assetId, outKey) {
  try {
    const res = await fetch(`https://api.polyhaven.com/files/${assetId}`, {
      headers: { 'User-Agent': 'Magdeburg1to1Assets/1.0' },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const files = await res.json();
    const jobs = [
      ['Diffuse', `${outKey}_diff.jpg`],
      ['nor_gl', `${outKey}_nor.jpg`],
      ['Rough', `${outKey}_rough.jpg`],
    ];
    for (const [channel, fileName] of jobs) {
      const url = files?.[channel]?.['1k']?.jpg?.url || files?.[channel]?.['1k']?.png?.url;
      if (!url) continue;
      const dest = path.join(ROOT, 'public/assets/textures', fileName);
      const bytes = await downloadFile(url, dest);
      console.log(`  [Texture] ${fileName} (${Math.round(bytes / 1024)} KB)`);
    }
  } catch (err) {
    console.warn(`  [Texture Warning] ${assetId}: ${err.message} (procedural fallback ready)`);
  }
}

async function fetchPolyHavenHdri(assetId, outName) {
  try {
    const res = await fetch(`https://api.polyhaven.com/files/${assetId}`, {
      headers: { 'User-Agent': 'Magdeburg1to1Assets/1.0' },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const files = await res.json();
    const url = files?.hdri?.['1k']?.hdr?.url;
    if (!url) throw new Error('No 1k hdr URL');
    const binName = outName.replace(/\.hdr$/i, '.bin');
    const dest = path.join(ROOT, 'public/assets/hdri', binName);
    const bytes = await downloadFile(url, dest);
    console.log(`  [HDRI] ${binName} (${Math.round(bytes / 1024)} KB)`);
  } catch (err) {
    console.warn(`  [HDRI Warning] ${assetId}: ${err.message} (Preetham live baker ready)`);
  }
}

async function main() {
  console.log('=== Magdeburg 1:1 External Asset & Decoder Pipeline ===');

  // 1. Copy local Three.js Draco & Basis decoders
  const threeLibs = path.join(ROOT, 'node_modules/three/examples/jsm/libs');
  try {
    await copyDir(path.join(threeLibs, 'draco/gltf'), path.join(ROOT, 'public/decoders/draco'));
    await copyDir(path.join(threeLibs, 'basis'), path.join(ROOT, 'public/decoders/basis'));
    console.log('[Decoders] Copied Draco + Basis Universal decoders into public/decoders/.');
  } catch (err) {
    console.warn('[Decoders Warning] Could not copy decoders:', err.message);
  }

  // 2. Poly Haven CC0 PBR Textures
  console.log('[Poly Haven] Fetching CC0 PBR texture sets...');
  await Promise.all([
    fetchPolyHavenTexture('asphalt_02', 'asphalt'),
    fetchPolyHavenTexture('large_sandstone_blocks_01', 'sandstone'),
    fetchPolyHavenTexture('brick_4', 'brick'),
    fetchPolyHavenTexture('clay_plaster', 'plaster'),
    fetchPolyHavenTexture('clay_roof_tiles_02', 'roof_tiles'),
    fetchPolyHavenTexture('cobblestone_01', 'cobblestone'),
    fetchPolyHavenTexture('grass_ground', 'grass'),
    fetchPolyHavenTexture('brushed_concrete', 'concrete'),
  ]);

  // 3. Poly Haven CC0 HDRIs
  console.log('[Poly Haven] Fetching CC0 1K HDRIs...');
  await Promise.all([
    fetchPolyHavenHdri('belfast_sunset_puresky', 'golden_hour.hdr'),
    fetchPolyHavenHdri('kloofendal_48d_partly_cloudy_puresky', 'day_windy.hdr'),
    fetchPolyHavenHdri('kloppenheim_02_puresky', 'night.hdr'),
  ]);

  // 4. CC0/MIT GLB Models (Character + Sports Car)
  const glbJobs = [
    {
      name: 'character_player.glb',
      url: 'https://raw.githubusercontent.com/mrdoob/three.js/dev/examples/models/gltf/Soldier.glb',
    },
    {
      name: 'vehicle_sports.glb',
      url: 'https://raw.githubusercontent.com/mrdoob/three.js/dev/examples/models/gltf/ferrari.glb',
    },
  ];
  for (const job of glbJobs) {
    try {
      const dest = path.join(ROOT, 'public/assets/models', job.name);
      const bytes = await downloadFile(job.url, dest);
      console.log(`  [GLB] ${job.name} (${Math.round(bytes / 1024)} KB)`);
    } catch (err) {
      console.warn(`  [GLB Warning] ${job.name}: ${err.message} (procedural fallback ready)`);
    }
  }

  // 5. Landmark Drop-In Directory
  const landmarksDir = path.join(ROOT, 'public/assets/landmarks');
  await ensureDir(landmarksDir);
  await fs.writeFile(
    path.join(landmarksDir, 'README.md'),
    `# Custom Landmark .glb Overrides

Lege hier eigene \`*.glb\` / Draco-komprimierte 3D-Modelle ab, um die prozeduralen Hero-Wahrzeichen automatisch zu ersetzen:

- \`dom.glb\` — Magdeburger Dom (St. Mauritius und Katharina)
- \`gruene_zitadelle.glb\` — Grüne Zitadelle (Hundertwasserhaus)
- \`hasselbachplatz.glb\` — Hasselbachplatz
- \`sternbruecke.glb\` — Sternbrücke & Fürstenwall
- \`jahrtausendturm.glb\` — Jahrtausendturm im Elbauenpark
- \`magdeburger_ring.glb\` — Magdeburger Ring (B71)

Aktiviere den Override anschließend im Manifest \`src/config/assets.ts\` (Flag \`enabled: true\`).
`,
    'utf-8',
  );

  console.log('=== Asset fetch pipeline complete ===');
}

main().catch((err) => {
  console.error('Asset fetch failed:', err);
  process.exit(1);
});
