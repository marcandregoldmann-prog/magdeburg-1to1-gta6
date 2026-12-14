import type { GameHudSnapshot } from '../engine/types';

export function CrosshairAndOverlays({ hud }: { hud: GameHudSnapshot }) {
  const r = hud.weapon.spreadRadius;
  const hitActive = hud.weapon.hitMarkerTimer > 0;

  return (
    <>
      {/* Subtle raindrop glass vignette during Rain & Wet Roads */}
      {hud.weather === 'rain_wet' && <div className="rain-vignette" aria-hidden="true" />}

      {/* Mobile Portrait Orientation Suggestion */}
      <div className="portrait-hint" role="note">
        Für beste Steuerung bitte Smartphone ins Querformat drehen
      </div>

      {/* On-Foot Dynamic Crosshair + Weapon Status */}
      {hud.playerMode === 'foot' && (
        <>
          <div className="crosshair" aria-hidden="true">
            <div className="crosshair-dot" />
            <div
              className="crosshair-tick"
              style={{ width: 2, height: 8, left: -1, top: -r - 8 }}
            />
            <div
              className="crosshair-tick"
              style={{ width: 2, height: 8, left: -1, top: r }}
            />
            <div
              className="crosshair-tick"
              style={{ width: 8, height: 2, left: -r - 8, top: -1 }}
            />
            <div
              className="crosshair-tick"
              style={{ width: 8, height: 2, left: r, top: -1 }}
            />
            {hitActive && (
              <div
                style={{
                  position: 'absolute',
                  left: -10,
                  top: -10,
                  width: 20,
                  height: 20,
                  border: '2px solid #f5b041',
                  transform: 'rotate(45deg)',
                }}
              />
            )}
          </div>

          <div className="weapon-badge glass-pill">
            <div>
              <div style={{ fontWeight: 700, fontSize: 13 }}>{hud.weapon.name}</div>
              <div style={{ fontSize: 11, color: '#f5b041', fontVariantNumeric: 'tabular-nums' }}>
                {hud.weapon.reloading
                  ? 'LÄDT NACH...'
                  : `${hud.weapon.ammo} / ${hud.weapon.magSize}`}
              </div>
            </div>
          </div>
        </>
      )}

      {/* Vehicle Speedometer */}
      {hud.playerMode === 'vehicle' && hud.activeVehicle && (
        <div className="speedometer">
          <div className="speed-num">{hud.activeVehicle.speedKmh}</div>
          <div className="speed-unit">
            KM/H · GANG {hud.activeVehicle.gear} · {hud.activeVehicle.label.toUpperCase()}
          </div>
        </div>
      )}

      {/* Desktop Keyboard Fallback Hint */}
      <div className="desktop-hint">
        {hud.playerMode === 'foot'
          ? 'WASD Laufen · Shift Sprint · Maus Zielen/Feuern · Q Waffe · F Auto · M Karte'
          : 'WASD Fahren · Space Drift · C Kamera · L Licht/Blaulicht · H Sirene · F Aussteigen'}
      </div>
    </>
  );
}
