import { useEffect, useRef, useState } from 'react';
import type { VehicleClassId } from '../config/assets';
import type { GameHudSnapshot, QualityPreset, WeatherMode } from '../engine/types';
import { VEHICLE_CLASS_ORDER, VEHICLE_SPECS } from '../vehicles/VehicleSpecs';

interface TopHudBarProps {
  hud: GameHudSnapshot;
  onWeatherChange: (mode: WeatherMode) => void;
  onAutoCycleToggle: (enabled: boolean) => void;
  onQualityChange: (preset: QualityPreset) => void;
  onSpawnVehicle: (cls: VehicleClassId) => void;
  onToggleMute: () => void;
  onTogglePerf: () => void;
}

const WEATHER_LABELS: { id: WeatherMode; label: string }[] = [
  { id: 'golden_hour', label: 'Börde-Golden-Hour' },
  { id: 'windy_changeable', label: 'Wechselhaft & Wind' },
  { id: 'elbe_fog', label: 'Elbe-Morgennebel' },
  { id: 'rain_wet', label: 'Regen & Nasse Straßen' },
  { id: 'night', label: 'Nacht in Magdeburg' },
];

export function TopHudBar({
  hud,
  onWeatherChange,
  onAutoCycleToggle,
  onQualityChange,
  onSpawnVehicle,
  onToggleMute,
  onTogglePerf,
}: TopHudBarProps) {
  const [spawnerOpen, setSpawnerOpen] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const spawnerRef = useRef<HTMLDialogElement | null>(null);

  useEffect(() => {
    const dialog = spawnerRef.current;
    if (!dialog) return;
    if (spawnerOpen && !dialog.open) dialog.showModal();
    else if (!spawnerOpen && dialog.open) dialog.close();
  }, [spawnerOpen]);

  useEffect(() => {
    const dialog = spawnerRef.current;
    if (!dialog) return;
    const onClose = () => setSpawnerOpen(false);
    dialog.addEventListener('close', onClose);

    let onClick: ((e: MouseEvent) => void) | null = null;
    if (!('closedBy' in HTMLDialogElement.prototype)) {
      onClick = (event: MouseEvent) => {
        if (event.target !== dialog) return;
        const rect = dialog.getBoundingClientRect();
        const inside =
          rect.top <= event.clientY &&
          event.clientY <= rect.top + rect.height &&
          rect.left <= event.clientX &&
          event.clientX <= rect.left + rect.width;
        if (!inside) dialog.close();
      };
      dialog.addEventListener('click', onClick);
    }
    return () => {
      dialog.removeEventListener('close', onClose);
      if (onClick) dialog.removeEventListener('click', onClick);
    };
  }, []);

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
        setIsFullscreen(true);
      } else {
        await document.exitFullscreen();
        setIsFullscreen(false);
      }
    } catch {
      // Fullscreen API unavailable in restricted frames
    }
  };

  return (
    <>
      <header className="top-hud">
        {/* Left: Active District & Performance / Resolution */}
        <div className="hud-cluster">
          <div className="glass-pill district-badge">
            <div>
              <div className="district-title">{hud.district}</div>
              <div className="district-sub">
                Magdeburg 1:1 · {hud.dataSources.buildingCount.toLocaleString('de-DE')} Gebäude
              </div>
            </div>
          </div>

          <button
            type="button"
            className={`hud-btn ${hud.showPerf ? 'active' : ''}`}
            onClick={onTogglePerf}
            aria-label="FPS und Render-Statistiken ein- oder ausblenden"
          >
            {hud.showPerf ? (
              <span className="perf-pill">
                {hud.fps} FPS · {hud.drawCalls} Draws · {hud.activeChunks} Chunks · {hud.renderResolution}
              </span>
            ) : (
              <span>{hud.fps} FPS</span>
            )}
          </button>
        </div>

        {/* Right: Weather, Vehicle Spawner, Quality, Sound, Fullscreen */}
        <div className="hud-cluster">
          <select
            className="hud-select"
            aria-label="Wetter und Tageszeit wählen"
            value={hud.weather}
            onChange={(e) => onWeatherChange(e.target.value as WeatherMode)}
          >
            {WEATHER_LABELS.map((w) => (
              <option key={w.id} value={w.id}>
                {w.label}
              </option>
            ))}
          </select>

          <button
            type="button"
            className={`hud-btn ${hud.autoCycle ? 'active' : ''}`}
            onClick={() => onAutoCycleToggle(!hud.autoCycle)}
            title="Automatischer Tag-Nacht-Zyklus"
          >
            Zyklus
          </button>

          <button
            type="button"
            className="hud-btn"
            onClick={() => setSpawnerOpen(true)}
          >
            + Fahrzeug
          </button>

          <select
            className="hud-select"
            aria-label="Render-Qualität wählen"
            value={hud.quality}
            onChange={(e) => onQualityChange(e.target.value as QualityPreset)}
          >
            <option value="sharp_2k">Sharp 2K (1440p)</option>
            <option value="balanced">Balanced (1080p)</option>
            <option value="performance">Performance (800p)</option>
          </select>

          <button
            type="button"
            className={`hud-btn ${hud.muted ? '' : 'active'}`}
            onClick={onToggleMute}
            aria-label={hud.muted ? 'Ton einschalten' : 'Ton stummschalten'}
          >
            {hud.muted ? 'Ton Aus' : 'Ton An'}
          </button>

          <button
            type="button"
            className={`hud-btn ${isFullscreen ? 'active' : ''}`}
            onClick={toggleFullscreen}
            aria-label="Vollbild umschalten"
          >
            {isFullscreen ? 'Fenster' : 'Vollbild'}
          </button>
        </div>
      </header>

      {/* Native Vehicle Spawner Dialog */}
      <dialog
        ref={spawnerRef}
        className="md-dialog"
        aria-labelledby="spawner-title"
        {...({ closedby: 'any' } as Record<string, string>)}
      >
        <div className="dialog-head">
          <h2 id="spawner-title" className="dialog-title">
            Fahrzeug auf nächste Fahrbahn rufen
          </h2>
          <button type="button" className="hud-btn" onClick={() => setSpawnerOpen(false)}>
            Schließen
          </button>
        </div>
        <div className="dialog-body">
          <div className="vehicle-grid">
            {VEHICLE_CLASS_ORDER.map((id) => {
              const spec = VEHICLE_SPECS[id];
              return (
                <button
                  key={id}
                  type="button"
                  className="poi-card"
                  onClick={() => {
                    onSpawnVehicle(id);
                    setSpawnerOpen(false);
                  }}
                >
                  <span className="poi-name">
                    {spec.label} · {spec.maxSpeedKmh} km/h
                  </span>
                  <span className="poi-sub">{spec.subtitle}</span>
                </button>
              );
            })}
          </div>
        </div>
      </dialog>
    </>
  );
}
