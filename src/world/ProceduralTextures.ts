import * as THREE from 'three';

export interface FacadeAtlasSet {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  windowMask: THREE.CanvasTexture;
}

export interface ProceduralTexturePack {
  gruenderzeit: FacadeAtlasSet;
  altstadt: FacadeAtlasSet;
  buckau: FacadeAtlasSet;
  roomAtlas: THREE.CanvasTexture;
  roadMarkings: THREE.CanvasTexture;
  sidewalkMap: THREE.CanvasTexture;
  sidewalkNormal: THREE.CanvasTexture;
  dispose: () => void;
}

function seededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function buildNormalFromHeight(
  heightField: Float32Array,
  size: number,
  strength = 2.6,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const d = img.data;

  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) % size;
    const yp = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;

      const tl = heightField[ym * size + xm];
      const t = heightField[ym * size + x];
      const tr = heightField[ym * size + xp];
      const l = heightField[y * size + xm];
      const r = heightField[y * size + xp];
      const bl = heightField[yp * size + xm];
      const b = heightField[yp * size + x];
      const br = heightField[yp * size + xp];

      const dx = tr + 2 * r + br - (tl + 2 * l + bl);
      const dy = bl + 2 * b + br - (tl + 2 * t + tr);

      let nx = -dx * strength;
      let ny = dy * strength;
      let nz = 1.0;
      const len = Math.hypot(nx, ny, nz);
      nx /= len;
      ny /= len;
      nz /= len;

      const idx = (y * size + x) * 4;
      d[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      d[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      d[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      d[idx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createFacadeAtlas(
  style: 'gruenderzeit' | 'altstadt' | 'buckau',
  anisotropy: number,
): FacadeAtlasSet {
  const size = 1024;
  const cols = 4;
  const rows = 4;
  const cell = size / cols; // 256px

  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const ctx = colorCanvas.getContext('2d')!;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rctx = roughCanvas.getContext('2d')!;

  const maskCanvas = document.createElement('canvas');
  maskCanvas.width = size;
  maskCanvas.height = size;
  const mctx = maskCanvas.getContext('2d')!;

  const hField = new Float32Array(size * size);
  const rand = seededRand(style === 'gruenderzeit' ? 101 : style === 'altstadt' ? 202 : 303);

  // Base wall neutral (tinted per-building by vertex color!)
  ctx.fillStyle = style === 'buckau' ? '#b37b6d' : style === 'gruenderzeit' ? '#e7dfd2' : '#eae6df';
  ctx.fillRect(0, 0, size, size);

  rctx.fillStyle = style === 'buckau' ? '#d4d4d4' : '#cccccc';
  rctx.fillRect(0, 0, size, size);

  mctx.fillStyle = '#000000';
  mctx.fillRect(0, 0, size, size);

  // Fine plaster / brick texture grain
  if (style === 'buckau') {
    // Clinker brick courses
    const brickH = 10;
    const brickW = 24;
    for (let y = 0; y < size; y += brickH) {
      const rowIdx = Math.floor(y / brickH);
      const offset = (rowIdx % 2) * (brickW * 0.5);
      ctx.fillStyle = 'rgba(72, 58, 52, 0.35)';
      ctx.fillRect(0, y, size, 2);
      for (let x = -brickW; x < size; x += brickW) {
        const shade = (rand() - 0.5) * 28;
        ctx.fillStyle = `rgb(${Math.round(168 + shade)}, ${Math.round(108 + shade * 0.6)}, ${Math.round(92 + shade * 0.5)})`;
        ctx.fillRect(x + offset + 1, y + 2, brickW - 2, brickH - 2);
      }
    }
  } else {
    // Subtle plaster / sandstone speckles
    for (let i = 0; i < 6500; i++) {
      const px = rand() * size;
      const py = rand() * size;
      const a = 0.03 + rand() * 0.05;
      ctx.fillStyle = rand() > 0.5 ? `rgba(255,255,255,${a})` : `rgba(40,32,24,${a})`;
      ctx.fillRect(px, py, 3, 2);
    }
  }

  // Note: Canvas Y=0 is TOP (UV v=1), Canvas Y=size is BOTTOM (UV v=0, ground floor!)
  for (let row = 0; row < rows; row++) {
    const isGroundFloor = row === rows - 1;
    const y0 = row * cell;

    // Horizontal architectural floor cornice / belt course
    if (style === 'gruenderzeit') {
      ctx.fillStyle = isGroundFloor ? '#cfc2ab' : '#dfd4c1';
      ctx.fillRect(0, y0, size, 18);
      ctx.fillStyle = 'rgba(40,30,20,0.22)';
      ctx.fillRect(0, y0 + 18, size, 5);
    } else if (style === 'altstadt') {
      ctx.fillStyle = '#d4cec2';
      ctx.fillRect(0, y0, size, 12);
    } else {
      ctx.fillStyle = '#8b5e50';
      ctx.fillRect(0, y0, size, 10);
    }

    // Ground floor sandstone rustication / shop plinth
    if (isGroundFloor) {
      if (style === 'gruenderzeit') {
        ctx.fillStyle = '#c8baa2';
        ctx.fillRect(0, y0 + 18, size, cell - 18);
        for (let sy = y0 + 24; sy < y0 + cell; sy += 26) {
          ctx.fillStyle = 'rgba(40,30,20,0.18)';
          ctx.fillRect(0, sy, size, 3);
        }
      } else if (style === 'altstadt') {
        ctx.fillStyle = '#cbc6bc';
        ctx.fillRect(0, y0 + 12, size, cell - 12);
      }
    }

    for (let col = 0; col < cols; col++) {
      const x0 = col * cell;
      if (isGroundFloor) {
        // Storefront / tall ground arch window
        const wx = x0 + 34;
        const wy = y0 + 44;
        const ww = cell - 68;
        const wh = cell - 52;

        // Stone reveal
        ctx.fillStyle = style === 'buckau' ? '#63483f' : '#c0b29b';
        ctx.fillRect(wx - 10, wy - 10, ww + 20, wh + 10);

        // Glass cutout
        ctx.fillStyle = '#1b2630';
        ctx.fillRect(wx, wy, ww, wh);
        mctx.fillStyle = '#ffffff';
        mctx.fillRect(wx, wy, ww, wh);
        rctx.fillStyle = '#121212';
        rctx.fillRect(wx, wy, ww, wh);

        // Mullion frame
        ctx.fillStyle = style === 'gruenderzeit' ? '#3a2d22' : '#4a4f55';
        ctx.fillRect(wx + ww * 0.5 - 3, wy, 6, wh);
        ctx.fillRect(wx, wy + 46, ww, 6);
        mctx.fillStyle = '#000000';
        mctx.fillRect(wx + ww * 0.5 - 3, wy, 6, wh);
        mctx.fillRect(wx, wy + 46, ww, 6);
      } else {
        // Upper floor window bay
        const wx = x0 + 54;
        const wy = y0 + 54;
        const ww = cell - 108;
        const wh = cell - 96;

        // Gründerzeit pediment & side pilasters
        if (style === 'gruenderzeit') {
          ctx.fillStyle = '#f2eadc';
          ctx.fillRect(wx - 16, wy - 20, ww + 32, 16);
          ctx.fillStyle = '#e8decb';
          ctx.fillRect(wx - 12, wy - 4, ww + 24, wh + 14);
          // Sill
          ctx.fillStyle = '#efe7d6';
          ctx.fillRect(wx - 16, wy + wh + 6, ww + 32, 12);
          ctx.fillStyle = 'rgba(30,20,10,0.25)';
          ctx.fillRect(wx - 16, wy + wh + 18, ww + 32, 5);
        } else if (style === 'altstadt') {
          ctx.fillStyle = '#dedad2';
          ctx.fillRect(wx - 8, wy - 8, ww + 16, wh + 16);
          ctx.fillStyle = '#c8c3b8';
          ctx.fillRect(wx - 12, wy + wh + 4, ww + 24, 9);
        } else {
          // Buckau dark steel lintel & sill
          ctx.fillStyle = '#5c4b44';
          ctx.fillRect(wx - 8, wy - 10, ww + 16, 10);
          ctx.fillRect(wx - 10, wy + wh + 2, ww + 20, 10);
        }

        // Glass area
        ctx.fillStyle = '#19222c';
        ctx.fillRect(wx, wy, ww, wh);
        mctx.fillStyle = '#ffffff';
        mctx.fillRect(wx, wy, ww, wh);
        rctx.fillStyle = '#121212';
        rctx.fillRect(wx, wy, ww, wh);

        // Classic German Kreuzstockfenster (cross mullions)
        const frameCol = style === 'buckau' ? '#2c3035' : '#e8e2d8';
        ctx.fillStyle = frameCol;
        ctx.fillRect(wx, wy, ww, 5);
        ctx.fillRect(wx, wy + wh - 5, ww, 5);
        ctx.fillRect(wx, wy, 5, wh);
        ctx.fillRect(wx + ww - 5, wy, 5, wh);
        ctx.fillRect(wx + ww * 0.5 - 3, wy, 6, wh);
        ctx.fillRect(wx, wy + wh * 0.36 - 3, ww, 6);

        mctx.fillStyle = '#000000';
        mctx.fillRect(wx, wy, ww, 5);
        mctx.fillRect(wx, wy + wh - 5, ww, 5);
        mctx.fillRect(wx, wy, 5, wh);
        mctx.fillRect(wx + ww - 5, wy, 5, wh);
        mctx.fillRect(wx + ww * 0.5 - 3, wy, 6, wh);
        mctx.fillRect(wx, wy + wh * 0.36 - 3, ww, 6);
      }
    }
  }

  // Derive heightfield for crisp relief normal map from color luminance + recessed windows
  const colPixels = ctx.getImageData(0, 0, size, size).data;
  const maskPixels = mctx.getImageData(0, 0, size, size).data;
  for (let i = 0; i < size * size; i++) {
    const lum = (colPixels[i * 4] * 0.3 + colPixels[i * 4 + 1] * 0.59 + colPixels[i * 4 + 2] * 0.11) / 255;
    const isWin = maskPixels[i * 4] > 128;
    hField[i] = isWin ? 0.1 : 0.45 + lum * 0.55;
  }

  const map = new THREE.CanvasTexture(colorCanvas);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = anisotropy;
  map.colorSpace = THREE.SRGBColorSpace;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.anisotropy = anisotropy;
  roughnessMap.colorSpace = THREE.NoColorSpace;

  const windowMask = new THREE.CanvasTexture(maskCanvas);
  windowMask.wrapS = THREE.RepeatWrapping;
  windowMask.wrapT = THREE.RepeatWrapping;
  windowMask.anisotropy = anisotropy;
  windowMask.colorSpace = THREE.NoColorSpace;

  const normalMap = buildNormalFromHeight(hField, size, 2.8);
  normalMap.anisotropy = anisotropy;

  return { map, normalMap, roughnessMap, windowMask };
}

/**
 * Generates a 4x4 grid (16 distinct furnished rooms) for Tangent-Space Parallax Interior Mapping.
 */
function createRoomAtlas(anisotropy: number): THREE.CanvasTexture {
  const size = 1024;
  const cell = size / 4; // 256px per room
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rand = seededRand(909);

  const wallPalettes = [
    ['#e6d8c3', '#c8b498', '#6b5341'],
    ['#d5dfe5', '#a9bcc7', '#4a535e'],
    ['#edd9be', '#cfad82', '#7a4d34'],
    ['#dfe3d5', '#b4bea6', '#5c5243'],
  ];

  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 4; c++) {
      const x0 = c * cell;
      const y0 = r * cell;
      const pal = wallPalettes[(r * 4 + c) % wallPalettes.length];

      // Ambient gradient back wall
      const grad = ctx.createLinearGradient(x0, y0, x0, y0 + cell);
      grad.addColorStop(0, '#f4ebd9');
      grad.addColorStop(0.22, pal[0]);
      grad.addColorStop(0.75, pal[1]);
      grad.addColorStop(1, pal[2]);
      ctx.fillStyle = grad;
      ctx.fillRect(x0, y0, cell, cell);

      // Ceiling & floor perspective bands
      ctx.fillStyle = 'rgba(255,250,235,0.45)';
      ctx.fillRect(x0, y0, cell, 36);
      ctx.fillStyle = 'rgba(42,28,18,0.65)';
      ctx.fillRect(x0, y0 + cell - 42, cell, 42);

      // Side wall shading strips
      ctx.fillStyle = 'rgba(20,18,16,0.28)';
      ctx.fillRect(x0, y0, 24, cell);
      ctx.fillRect(x0 + cell - 24, y0, 24, cell);

      // Ceiling pendant lamp glow
      const lx = x0 + cell * (0.35 + rand() * 0.3);
      const ly = y0 + 52 + rand() * 14;
      const lamp = ctx.createRadialGradient(lx, ly, 4, lx, ly, 78);
      lamp.addColorStop(0, 'rgba(255, 242, 200, 0.96)');
      lamp.addColorStop(0.25, 'rgba(255, 210, 130, 0.55)');
      lamp.addColorStop(1, 'rgba(255, 190, 100, 0.0)');
      ctx.fillStyle = lamp;
      ctx.fillRect(x0, y0, cell, cell);

      // Lamp fixture
      ctx.fillStyle = '#332b24';
      ctx.fillRect(lx - 2, y0, 4, ly - y0);
      ctx.fillStyle = '#fff3cf';
      ctx.beginPath();
      ctx.arc(lx, ly, 9, 0, Math.PI * 2);
      ctx.fill();

      // Furniture silhouettes (bookshelf, painting, sofa/desk)
      if ((r + c) % 2 === 0) {
        // Framed wall art
        ctx.fillStyle = '#3c3128';
        ctx.fillRect(x0 + 78, y0 + 84, 72, 46);
        ctx.fillStyle = '#c48d5a';
        ctx.fillRect(x0 + 83, y0 + 89, 62, 36);
        // Sofa / sideboard
        ctx.fillStyle = '#4f3d33';
        ctx.fillRect(x0 + 48, y0 + 178, 152, 42);
      } else {
        // Bookshelf & warm floor lamp
        ctx.fillStyle = '#47362b';
        ctx.fillRect(x0 + 36, y0 + 76, 62, 142);
        ctx.fillStyle = '#a48163';
        for (let sy = y0 + 88; sy < y0 + 210; sy += 24) {
          ctx.fillRect(x0 + 42, sy, 50, 12);
        }
        ctx.fillStyle = '#3b332d';
        ctx.fillRect(x0 + 132, y0 + 174, 82, 44);
      }

      // Subtle sheer curtains near window edges
      ctx.fillStyle = 'rgba(248, 244, 236, 0.22)';
      ctx.fillRect(x0, y0, 28, cell);
      ctx.fillRect(x0 + cell - 28, y0, 28, cell);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = anisotropy;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createRoadMarkingsTexture(anisotropy: number): THREE.CanvasTexture {
  const w = 512;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const rand = seededRand(404);

  // Mid-dark Central European asphalt
  ctx.fillStyle = '#33373d';
  ctx.fillRect(0, 0, w, h);

  // Subtle tire wear tracks
  ctx.fillStyle = 'rgba(20,22,25,0.28)';
  ctx.fillRect(w * 0.2, 0, w * 0.14, h);
  ctx.fillRect(w * 0.66, 0, w * 0.14, h);

  // Aggregate mineral grain
  for (let i = 0; i < 8000; i++) {
    const x = rand() * w;
    const y = rand() * h;
    const v = 42 + Math.floor(rand() * 34);
    ctx.fillStyle = `rgb(${v},${v + 1},${v + 3})`;
    ctx.fillRect(x, y, 2, 2);
  }

  // Crisp edge lines & dashed German center line (Leitlinie)
  ctx.fillStyle = 'rgba(235, 236, 232, 0.85)';
  ctx.fillRect(14, 0, 10, h);
  ctx.fillRect(w - 24, 0, 10, h);

  ctx.fillStyle = 'rgba(240, 240, 236, 0.9)';
  for (let y = 24; y < h; y += 128) {
    ctx.fillRect(w * 0.5 - 6, y, 12, 68);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = anisotropy;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createSidewalkTextures(anisotropy: number): {
  map: THREE.CanvasTexture;
  normal: THREE.CanvasTexture;
} {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const hField = new Float32Array(size * size);
  const rand = seededRand(505);

  ctx.fillStyle = '#9a978e';
  ctx.fillRect(0, 0, size, size);

  // German Bernburger Gehwegplatten (square concrete pavers + mosaic border)
  const step = 64;
  for (let y = 0; y < size; y += step) {
    for (let x = 0; x < size; x += step) {
      const tint = Math.round((rand() - 0.5) * 14);
      ctx.fillStyle = `rgb(${156 + tint}, ${152 + tint}, ${144 + tint})`;
      ctx.fillRect(x + 2, y + 2, step - 4, step - 4);
    }
  }

  const px = ctx.getImageData(0, 0, size, size).data;
  for (let i = 0; i < size * size; i++) {
    hField[i] = px[i * 4] / 255;
  }

  const map = new THREE.CanvasTexture(canvas);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = anisotropy;
  map.colorSpace = THREE.SRGBColorSpace;

  const normal = buildNormalFromHeight(hField, size, 2.0);
  normal.anisotropy = anisotropy;
  return { map, normal };
}

export function createProceduralTexturePack(renderer: THREE.WebGLRenderer): ProceduralTexturePack {
  const anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const gruenderzeit = createFacadeAtlas('gruenderzeit', anisotropy);
  const altstadt = createFacadeAtlas('altstadt', anisotropy);
  const buckau = createFacadeAtlas('buckau', anisotropy);
  const roomAtlas = createRoomAtlas(anisotropy);
  const roadMarkings = createRoadMarkingsTexture(anisotropy);
  const sidewalk = createSidewalkTextures(anisotropy);

  return {
    gruenderzeit,
    altstadt,
    buckau,
    roomAtlas,
    roadMarkings,
    sidewalkMap: sidewalk.map,
    sidewalkNormal: sidewalk.normal,
    dispose: () => {
      for (const s of [gruenderzeit, altstadt, buckau]) {
        s.map.dispose();
        s.normalMap.dispose();
        s.roughnessMap.dispose();
        s.windowMask.dispose();
      }
      roomAtlas.dispose();
      roadMarkings.dispose();
      sidewalk.map.dispose();
      sidewalk.normal.dispose();
    },
  };
}
