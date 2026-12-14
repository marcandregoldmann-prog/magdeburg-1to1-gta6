import { useEffect, useMemo, useRef } from 'react';
import type { GameHudSnapshot } from '../engine/types';
import type { WorldData } from '../world/WorldData';

interface MiniMapProps {
  worldData: WorldData | null;
  hud: GameHudSnapshot;
  onOpenFullMap: () => void;
}

const BASE_SIZE = 960;

export function MiniMap({ worldData, hud, onOpenFullMap }: MiniMapProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  // Pre-render the complete Magdeburg vector layer (Elbe, parks, roads) once
  const baseMap = useMemo(() => {
    if (!worldData) return null;
    const t = worldData.data.terrain;
    const off = document.createElement('canvas');
    off.width = BASE_SIZE;
    off.height = BASE_SIZE;
    const ctx = off.getContext('2d');
    if (!ctx) return null;

    const toPx = (x: number, z: number): [number, number] => [
      ((x - t.minX) / (t.maxX - t.minX)) * BASE_SIZE,
      ((z - t.minZ) / (t.maxZ - t.minZ)) * BASE_SIZE,
    ];

    ctx.fillStyle = '#0f1622';
    ctx.fillRect(0, 0, BASE_SIZE, BASE_SIZE);

    // Parks
    ctx.fillStyle = '#1b2c25';
    for (const p of worldData.data.parks) {
      if (p.pts.length < 3) continue;
      ctx.beginPath();
      const [sx, sy] = toPx(p.pts[0][0], p.pts[0][1]);
      ctx.moveTo(sx, sy);
      for (let i = 1; i < p.pts.length; i++) {
        const [px, py] = toPx(p.pts[i][0], p.pts[i][1]);
        ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
    }

    // Elbe, Stromelbe & Alte Elbe water
    ctx.fillStyle = '#163653';
    for (const wp of worldData.data.waterPolygons) {
      if (wp.outer.length < 3) continue;
      ctx.beginPath();
      const [sx, sy] = toPx(wp.outer[0][0], wp.outer[0][1]);
      ctx.moveTo(sx, sy);
      for (let i = 1; i < wp.outer.length; i++) {
        const [px, py] = toPx(wp.outer[i][0], wp.outer[i][1]);
        ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
    }

    // Roads
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const r of worldData.data.roads) {
      if (r.pts.length < 2) continue;
      const major =
        r.cls === 'motorway' ||
        r.cls === 'trunk' ||
        r.cls === 'primary' ||
        r.cls === 'secondary';
      ctx.strokeStyle =
        r.cls === 'motorway' || r.cls === 'trunk'
          ? '#6f8bb8'
          : major
            ? '#52627a'
            : '#2d3748';
      ctx.lineWidth = major ? 2.4 : 1.1;
      ctx.beginPath();
      const [sx, sy] = toPx(r.pts[0][0], r.pts[0][1]);
      ctx.moveTo(sx, sy);
      for (let i = 1; i < r.pts.length; i++) {
        const [px, py] = toPx(r.pts[i][0], r.pts[i][1]);
        ctx.lineTo(px, py);
      }
      ctx.stroke();
    }

    return { canvas: off, terrain: t };
  }, [worldData]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !baseMap || !worldData) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    const t = baseMap.terrain;

    const worldToBase = (x: number, z: number): [number, number] => [
      ((x - t.minX) / (t.maxX - t.minX)) * BASE_SIZE,
      ((z - t.minZ) / (t.maxZ - t.minZ)) * BASE_SIZE,
    ];

    ctx.clearRect(0, 0, w, h);
    ctx.save();
    ctx.translate(w * 0.5, h * 0.5);
    // Rotate radar opposite camera yaw so UP on mini-map is player's look direction
    ctx.rotate(hud.cameraYaw);

    const zoom = 2.6;
    const [bx, by] = worldToBase(hud.playerX, hud.playerZ);
    ctx.scale(zoom, zoom);
    ctx.drawImage(baseMap.canvas, -bx, -by);

    // Landmark pins
    const pxPerMeterX = BASE_SIZE / (t.maxX - t.minX);
    const pxPerMeterZ = BASE_SIZE / (t.maxZ - t.minZ);
    for (const lm of worldData.data.landmarks) {
      const dx = (lm.pos[0] - hud.playerX) * pxPerMeterX;
      const dz = (lm.pos[1] - hud.playerZ) * pxPerMeterZ;
      ctx.fillStyle = '#f5b041';
      ctx.beginPath();
      ctx.arc(dx, dz, 2.3, 0, Math.PI * 2);
      ctx.fill();
    }

    // Spawned vehicles
    for (const v of hud.vehiclesOnMap) {
      const dx = (v.x - hud.playerX) * pxPerMeterX;
      const dz = (v.z - hud.playerZ) * pxPerMeterZ;
      ctx.fillStyle = v.isPolice ? '#60a5fa' : '#e2e8f0';
      ctx.fillRect(dx - 1.5, dz - 1.5, 3, 3);
    }

    ctx.restore();

    // Player arrow at center
    ctx.save();
    ctx.translate(w * 0.5, h * 0.5);
    ctx.rotate(hud.cameraYaw - hud.playerYaw);
    ctx.fillStyle = '#f5b041';
    ctx.strokeStyle = '#090d14';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(0, -8);
    ctx.lineTo(6, 7);
    ctx.lineTo(0, 4);
    ctx.lineTo(-6, 7);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // North indicator on radar rim
    const nr = w * 0.42;
    const nx = w * 0.5 + Math.sin(hud.cameraYaw) * nr;
    const ny = h * 0.5 - Math.cos(hud.cameraYaw) * nr;
    ctx.fillStyle = '#f5b041';
    ctx.font = 'bold 10px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('N', nx, ny);
  }, [baseMap, worldData, hud.playerX, hud.playerZ, hud.playerYaw, hud.cameraYaw, hud.vehiclesOnMap]);

  return (
    <div className="minimap-wrap">
      <button
        type="button"
        className="minimap-btn"
        onClick={onOpenFullMap}
        aria-label="Magdeburg-Karte und Schnellreise öffnen"
      >
        <canvas ref={canvasRef} width={148} height={148} className="minimap-canvas" />
        <span className="minimap-label">Karte · POI</span>
      </button>
    </div>
  );
}
