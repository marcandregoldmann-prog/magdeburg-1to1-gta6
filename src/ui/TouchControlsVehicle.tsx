import { useRef, useState } from 'react';
import type { GameHudSnapshot, VehicleSteerControlMode } from '../engine/types';

interface TouchControlsVehicleProps {
  hud: GameHudSnapshot;
  onVehicleInput: (throttle: number, brake: number, steer: number, handbrake: boolean) => void;
  onLookDelta: (dx: number, dy: number) => void;
  onCameraCycle: () => void;
  onExitVehicle: () => void;
  onToggleLights: () => void;
  onToggleSiren: () => void;
  onSteerModeChange: (mode: VehicleSteerControlMode) => void;
}

export function TouchControlsVehicle({
  hud,
  onVehicleInput,
  onLookDelta,
  onCameraCycle,
  onExitVehicle,
  onToggleLights,
  onToggleSiren,
  onSteerModeChange,
}: TouchControlsVehicleProps) {
  const stateRef = useRef({
    throttle: 0,
    brake: 0,
    steerLeft: 0,
    steerRight: 0,
    joySteer: 0,
    handbrake: false,
  });

  const [joyOffset, setJoyOffset] = useState(0);
  const steerJoyPtr = useRef<number | null>(null);
  const steerJoyStartX = useRef(0);

  const lookPtr = useRef<number | null>(null);
  const lookLast = useRef<{ x: number; y: number }>({ x: 0, y: 0 });

  const emitInput = () => {
    const s = stateRef.current;
    const steerVal =
      hud.steerMode === 'joystick' ? s.joySteer : s.steerLeft - s.steerRight;
    onVehicleInput(s.throttle, s.brake, steerVal, s.handbrake);
  };

  const veh = hud.activeVehicle;

  return (
    <div className="touch-layer">
      {/* Upper Right Camera Look Drag Zone */}
      <div
        className="touch-right-look-zone"
        style={{ bottom: 200 }}
        onPointerDown={(e) => {
          if (lookPtr.current !== null) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          lookPtr.current = e.pointerId;
          lookLast.current = { x: e.clientX, y: e.clientY };
        }}
        onPointerMove={(e) => {
          if (lookPtr.current !== e.pointerId) return;
          const dx = e.clientX - lookLast.current.x;
          const dy = e.clientY - lookLast.current.y;
          lookLast.current = { x: e.clientX, y: e.clientY };
          onLookDelta(dx, dy);
        }}
        onPointerUp={(e) => {
          if (lookPtr.current === e.pointerId) lookPtr.current = null;
        }}
        onPointerCancel={() => {
          lookPtr.current = null;
        }}
      />

      {/* Left Steering Pad (Switchable Buttons / Joystick) */}
      <div className="vehicle-steer-pad">
        <button
          type="button"
          className="hud-btn"
          style={{ fontSize: 10, padding: '3px 8px', minBlockSize: 28, alignSelf: 'flex-start' }}
          onClick={() =>
            onSteerModeChange(hud.steerMode === 'buttons' ? 'joystick' : 'buttons')
          }
        >
          Lenkung: {hud.steerMode === 'buttons' ? 'Tasten' : 'Stick'}
        </button>

        {hud.steerMode === 'buttons' ? (
          <div className="steer-btn-row">
            <button
              type="button"
              className="touch-btn"
              style={{ width: 68, height: 68, borderRadius: 16 }}
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                stateRef.current.steerLeft = 1;
                emitInput();
              }}
              onPointerUp={() => {
                stateRef.current.steerLeft = 0;
                emitInput();
              }}
              onPointerCancel={() => {
                stateRef.current.steerLeft = 0;
                emitInput();
              }}
            >
              ◀ Links
            </button>
            <button
              type="button"
              className="touch-btn"
              style={{ width: 68, height: 68, borderRadius: 16 }}
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                stateRef.current.steerRight = 1;
                emitInput();
              }}
              onPointerUp={() => {
                stateRef.current.steerRight = 0;
                emitInput();
              }}
              onPointerCancel={() => {
                stateRef.current.steerRight = 0;
                emitInput();
              }}
            >
              Rechts ▶
            </button>
          </div>
        ) : (
          <div
            style={{
              position: 'relative',
              width: 146,
              height: 68,
              borderRadius: 999,
              border: '1.5px solid rgba(255,255,255,0.28)',
              background: 'rgba(11,15,24,0.72)',
              touchAction: 'none',
            }}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              steerJoyPtr.current = e.pointerId;
              steerJoyStartX.current = e.clientX;
            }}
            onPointerMove={(e) => {
              if (steerJoyPtr.current !== e.pointerId) return;
              const dx = Math.max(-52, Math.min(52, e.clientX - steerJoyStartX.current));
              setJoyOffset(dx);
              stateRef.current.joySteer = -dx / 52;
              emitInput();
            }}
            onPointerUp={(e) => {
              if (steerJoyPtr.current === e.pointerId) {
                steerJoyPtr.current = null;
                setJoyOffset(0);
                stateRef.current.joySteer = 0;
                emitInput();
              }
            }}
            onPointerCancel={() => {
              steerJoyPtr.current = null;
              setJoyOffset(0);
              stateRef.current.joySteer = 0;
              emitInput();
            }}
          >
            <div
              className="joystick-knob"
              style={{
                width: 48,
                height: 48,
                transform: `translate(calc(-50% + ${joyOffset}px), -50%)`,
              }}
            />
          </div>
        )}
      </div>

      {/* Right Driving Controls */}
      <div className="action-pad">
        <div className="action-row">
          {veh?.isPolice && (
            <button
              type="button"
              className={`touch-btn ${veh.sirenActive ? 'police-active' : ''}`}
              onClick={onToggleSiren}
            >
              Sirene
            </button>
          )}

          <button
            type="button"
            className={`touch-btn ${veh?.lightsOn ? (veh.isPolice ? 'police-active' : 'active') : ''}`}
            onClick={onToggleLights}
          >
            {veh?.isPolice ? 'Blaul.' : 'Licht'}
          </button>

          <button type="button" className="touch-btn" onClick={onCameraCycle}>
            Kam.
          </button>

          <button
            type="button"
            className="touch-pill-btn highlight"
            onClick={onExitVehicle}
          >
            Aussteigen
          </button>
        </div>

        <div className="action-row">
          <button
            type="button"
            className="touch-btn"
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              stateRef.current.handbrake = true;
              emitInput();
            }}
            onPointerUp={() => {
              stateRef.current.handbrake = false;
              emitInput();
            }}
            onPointerCancel={() => {
              stateRef.current.handbrake = false;
              emitInput();
            }}
          >
            Drift
          </button>

          <button
            type="button"
            className="pedal-btn brake"
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              stateRef.current.brake = 1;
              emitInput();
            }}
            onPointerUp={() => {
              stateRef.current.brake = 0;
              emitInput();
            }}
            onPointerCancel={() => {
              stateRef.current.brake = 0;
              emitInput();
            }}
          >
            Bremse
            <br />/ R
          </button>

          <button
            type="button"
            className="pedal-btn gas"
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              stateRef.current.throttle = 1;
              emitInput();
            }}
            onPointerUp={() => {
              stateRef.current.throttle = 0;
              emitInput();
            }}
            onPointerCancel={() => {
              stateRef.current.throttle = 0;
              emitInput();
            }}
          >
            GAS
          </button>
        </div>
      </div>
    </div>
  );
}
