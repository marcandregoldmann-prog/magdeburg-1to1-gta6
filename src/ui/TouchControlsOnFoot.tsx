import { useRef, useState } from 'react';
import type { GameHudSnapshot } from '../engine/types';

interface TouchControlsOnFootProps {
  hud: GameHudSnapshot;
  onMove: (x: number, y: number) => void;
  onLookDelta: (dx: number, dy: number) => void;
  onFire: (active: boolean) => void;
  onAimToggle: (active: boolean) => void;
  onJump: (active: boolean) => void;
  onWeaponCycle: () => void;
  onEnterVehicle: () => void;
}

export function TouchControlsOnFoot({
  hud,
  onMove,
  onLookDelta,
  onFire,
  onAimToggle,
  onJump,
  onWeaponCycle,
  onEnterVehicle,
}: TouchControlsOnFootProps) {
  const [joyState, setJoyState] = useState<{
    active: boolean;
    cx: number;
    cy: number;
    kx: number;
    ky: number;
  }>({ active: false, cx: 0, cy: 0, kx: 0, ky: 0 });

  const joyPointerId = useRef<number | null>(null);
  const joyCenter = useRef<{ x: number; y: number }>({ x: 0, y: 0 });

  const lookPointerId = useRef<number | null>(null);
  const lookLast = useRef<{ x: number; y: number }>({ x: 0, y: 0 });

  const firePointerId = useRef<number | null>(null);
  const fireLast = useRef<{ x: number; y: number }>({ x: 0, y: 0 });

  const MAX_RADIUS = 48;

  const handleJoyDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (joyPointerId.current !== null) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    joyPointerId.current = e.pointerId;
    joyCenter.current = { x: e.clientX, y: e.clientY };
    setJoyState({ active: true, cx: e.clientX, cy: e.clientY, kx: 0, ky: 0 });
    onMove(0, 0);
  };

  const handleJoyMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (joyPointerId.current !== e.pointerId) return;
    const dx = e.clientX - joyCenter.current.x;
    const dy = e.clientY - joyCenter.current.y;
    const dist = Math.hypot(dx, dy);
    const clamped = Math.min(dist, MAX_RADIUS);
    const ang = Math.atan2(dy, dx);
    const kx = dist > 0.01 ? Math.cos(ang) * clamped : 0;
    const ky = dist > 0.01 ? Math.sin(ang) * clamped : 0;
    setJoyState((s) => ({ ...s, kx, ky }));
    onMove(kx / MAX_RADIUS, -ky / MAX_RADIUS);
  };

  const handleJoyUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (joyPointerId.current !== e.pointerId) return;
    joyPointerId.current = null;
    setJoyState({ active: false, cx: 0, cy: 0, kx: 0, ky: 0 });
    onMove(0, 0);
  };

  const handleLookDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (lookPointerId.current !== null) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    lookPointerId.current = e.pointerId;
    lookLast.current = { x: e.clientX, y: e.clientY };
  };

  const handleLookMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (lookPointerId.current !== e.pointerId) return;
    const dx = e.clientX - lookLast.current.x;
    const dy = e.clientY - lookLast.current.y;
    lookLast.current = { x: e.clientX, y: e.clientY };
    onLookDelta(dx, dy);
  };

  const handleLookUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (lookPointerId.current !== e.pointerId) return;
    lookPointerId.current = null;
  };

  return (
    <div className="touch-layer">
      {/* Left half: Dynamic Floating Virtual Joystick */}
      <div
        className="touch-left-zone"
        onPointerDown={handleJoyDown}
        onPointerMove={handleJoyMove}
        onPointerUp={handleJoyUp}
        onPointerCancel={handleJoyUp}
      />

      {/* Right half: Direct Touch-Drag Camera Pan & Aim */}
      <div
        className="touch-right-look-zone"
        onPointerDown={handleLookDown}
        onPointerMove={handleLookMove}
        onPointerUp={handleLookUp}
        onPointerCancel={handleLookUp}
      />

      {!joyState.active && <div className="joystick-idle-hint">BEWEGEN</div>}

      {joyState.active && (
        <div className="joystick-base" style={{ left: joyState.cx, top: joyState.cy }}>
          <div
            className="joystick-knob"
            style={{
              transform: `translate(calc(-50% + ${joyState.kx}px), calc(-50% + ${joyState.ky}px))`,
            }}
          />
        </div>
      )}

      {/* Right Thumb Ergonomic Action Cluster */}
      <div className="action-pad">
        {hud.nearbyVehicle && (
          <div className="action-row">
            <button
              type="button"
              className="touch-pill-btn highlight"
              onClick={onEnterVehicle}
            >
              Einsteigen · {hud.nearbyVehicle.label}
            </button>
          </div>
        )}

        <div className="action-row">
          <button
            type="button"
            className={`touch-btn ${hud.weapon.aiming ? 'active' : ''}`}
            onPointerDown={(e) => {
              e.stopPropagation();
              onAimToggle(!hud.weapon.aiming);
            }}
          >
            Zielen
          </button>

          <button
            type="button"
            className="touch-btn"
            onPointerDown={(e) => {
              e.stopPropagation();
              onJump(true);
            }}
            onPointerUp={() => onJump(false)}
            onPointerCancel={() => onJump(false)}
          >
            Sprung
          </button>
        </div>

        <div className="action-row">
          <button
            type="button"
            className="touch-btn"
            onClick={onWeaponCycle}
          >
            <span>Waffe</span>
            <span style={{ fontSize: 10, opacity: 0.8 }}>
              {hud.weapon.ammo}/{hud.weapon.magSize}
            </span>
          </button>

          <button
            type="button"
            className="touch-btn primary"
            onPointerDown={(e) => {
              e.stopPropagation();
              e.currentTarget.setPointerCapture(e.pointerId);
              firePointerId.current = e.pointerId;
              fireLast.current = { x: e.clientX, y: e.clientY };
              onFire(true);
            }}
            onPointerMove={(e) => {
              if (firePointerId.current !== e.pointerId) return;
              const dx = e.clientX - fireLast.current.x;
              const dy = e.clientY - fireLast.current.y;
              fireLast.current = { x: e.clientX, y: e.clientY };
              onLookDelta(dx, dy);
            }}
            onPointerUp={(e) => {
              if (firePointerId.current === e.pointerId) {
                firePointerId.current = null;
                onFire(false);
              }
            }}
            onPointerCancel={() => {
              firePointerId.current = null;
              onFire(false);
            }}
          >
            Feuer
          </button>
        </div>
      </div>
    </div>
  );
}
