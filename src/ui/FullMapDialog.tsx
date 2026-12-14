import { useEffect, useRef } from 'react';
import type { LandmarkId } from '../config/assets';
import type { GameHudSnapshot } from '../engine/types';
import type { WorldData } from '../world/WorldData';

interface FullMapDialogProps {
  open: boolean;
  worldData: WorldData | null;
  hud: GameHudSnapshot;
  onClose: () => void;
  onFastTravel: (id: LandmarkId) => void;
}

export function FullMapDialog({
  open,
  worldData,
  hud,
  onClose,
  onFastTravel,
}: FullMapDialogProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  // Safari fallback for <dialog closedby="any">
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleClose = () => onClose();
    dialog.addEventListener('close', handleClose);

    let handleClick: ((e: MouseEvent) => void) | null = null;
    if (!('closedBy' in HTMLDialogElement.prototype)) {
      handleClick = (event: MouseEvent) => {
        if (event.target !== dialog) return;
        const rect = dialog.getBoundingClientRect();
        const inside =
          rect.top <= event.clientY &&
          event.clientY <= rect.top + rect.height &&
          rect.left <= event.clientX &&
          event.clientX <= rect.left + rect.width;
        if (!inside) dialog.close();
      };
      dialog.addEventListener('click', handleClick);
    }

    return () => {
      dialog.removeEventListener('close', handleClose);
      if (handleClick) dialog.removeEventListener('click', handleClick);
    };
  }, [onClose]);

  useEffect(() => {
    if (!open || !worldData || !canvasRef.current) return;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    const t = worldData.data.terrain;

    const toPx = (x: number, z: number): [number, number] => [
      ((x - t.minX) / (t.maxX - t.minX)) * w,
      ((z - t.minZ) / (t.maxZ - t.minZ)) * h,
    ];

    ctx.fillStyle = '#0d1522';
    ctx.fillRect(0, 0, w, h);

    // Parks
    ctx.fillStyle = '#1b3126';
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

    // Elbe Water
    ctx.fillStyle = '#19456b';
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
    for (const r of worldData.data.roads) {
      if (r.pts.length < 2) continue;
      const major = r.cls === 'motorway' || r.cls === 'trunk' || r.cls === 'primary' || r.cls === 'secondary';
      ctx.strokeStyle = major ? '#647896' : '#2b3648';
      ctx.lineWidth = major ? 1.8 : 0.8;
      ctx.beginPath();
      const [sx, sy] = toPx(r.pts[0][0], r.pts[0][1]);
      ctx.moveTo(sx, sy);
      for (let i = 1; i < r.pts.length; i++) {
        const [px, py] = toPx(r.pts[i][0], r.pts[i][1]);
        ctx.lineTo(px, py);
      }
      ctx.stroke();
    }

    // Landmark pins
    for (const lm of worldData.data.landmarks) {
      const [lx, ly] = toPx(lm.pos[0], lm.pos[1]);
      ctx.fillStyle = '#f5b041';
      ctx.strokeStyle = '#0a0f18';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(lx, ly, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#f5f7fa';
      ctx.font = 'bold 12px sans-serif';
      ctx.fillText(lm.name, lx + 10, ly + 4);
    }

    // Player marker
    const [px, py] = toPx(hud.playerX, hud.playerZ);
    ctx.fillStyle = '#34d399';
    ctx.strokeStyle = '#091018';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(px, py, 6.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }, [open, worldData, hud.playerX, hud.playerZ]);

  const handleCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!worldData || !canvasRef.current) return;
    const rect = canvasRef.current.getBoundingClientRect();
    const u = (e.clientX - rect.left) / rect.width;
    const v = (e.clientY - rect.top) / rect.height;
    const t = worldData.data.terrain;
    const wx = t.minX + u * (t.maxX - t.minX);
    const wz = t.minZ + v * (t.maxZ - t.minZ);

    let closest = worldData.data.landmarks[0];
    let bestD = Infinity;
    for (const lm of worldData.data.landmarks) {
      const d = Math.hypot(lm.pos[0] - wx, lm.pos[1] - wz);
      if (d < bestD) {
        bestD = d;
        closest = lm;
      }
    }
    if (closest && bestD < 450) {
      onFastTravel(closest.id);
      onClose();
    }
  };

  return (
    <dialog
      ref={dialogRef}
      className="md-dialog"
      aria-labelledby="fullmap-title"
      {...({ closedby: 'any' } as Record<string, string>)}
    >
      <div className="dialog-head">
        <h2 id="fullmap-title" className="dialog-title">
          Stadtplan Magdeburg 1:1 & Schnellreise-POIs
        </h2>
        <button type="button" className="hud-btn" onClick={onClose}>
          Schließen
        </button>
      </div>
      <div className="dialog-body">
        <div className="map-dialog-grid">
          <canvas
            ref={canvasRef}
            width={620}
            height={540}
            className="fullmap-canvas"
            onClick={handleCanvasClick}
          />
          <div className="poi-list">
            {(worldData?.data.landmarks ?? []).map((lm) => (
              <button
                key={lm.id}
                type="button"
                className="poi-card"
                onClick={() => {
                  onFastTravel(lm.id);
                  onClose();
                }}
              >
                <span className="poi-name">{lm.name}</span>
                <span className="poi-sub">{lm.subtitle}</span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </dialog>
  );
}
