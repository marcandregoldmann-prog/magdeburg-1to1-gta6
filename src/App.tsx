import { useCallback, useEffect, useRef, useState } from 'react';
import { GameEngine } from './engine/GameEngine';
import type { GameHudSnapshot, LoadProgressState } from './engine/types';
import { CrosshairAndOverlays } from './ui/CrosshairAndOverlays';
import { FullMapDialog } from './ui/FullMapDialog';
import { LoadingScreen } from './ui/LoadingScreen';
import { MiniMap } from './ui/MiniMap';
import { MobileDebugConsole } from './ui/MobileDebugConsole';
import { TopHudBar } from './ui/TopHudBar';
import { TouchControlsOnFoot } from './ui/TouchControlsOnFoot';
import { TouchControlsVehicle } from './ui/TouchControlsVehicle';

const INITIAL_HUD: GameHudSnapshot = {
  playerMode: 'foot',
  playerX: -24,
  playerY: 13.5,
  playerZ: -32,
  playerYaw: 0,
  cameraYaw: Math.PI + 0.24,
  district: 'Altstadt · Domplatz',
  nearbyVehicle: null,
  activeVehicle: null,
  weapon: {
    id: 'pistol',
    name: 'P99 Pistole',
    ammo: 15,
    magSize: 15,
    reloading: false,
    aiming: false,
    spreadRadius: 12,
    hitMarkerTimer: 0,
  },
  weather: 'golden_hour',
  autoCycle: false,
  quality: 'sharp_2k',
  steerMode: 'buttons',
  muted: false,
  showPerf: false,
  fps: 60,
  drawCalls: 0,
  triangles: 0,
  activeChunks: 0,
  renderResolution: '1280×720',
  vehiclesOnMap: [],
  dataSources: {
    buildings: 'LVermGeo LoD2',
    streetsAndWater: 'OSM',
    elevation: 'DEM',
    buildingCount: 0,
    roadCount: 0,
  },
};

export function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<GameEngine | null>(null);

  const [loadState, setLoadState] = useState<LoadProgressState>({
    ready: false,
    progress: 2,
    stage: 'Initialisiere Magdeburg 1:1...',
  });
  const [hud, setHud] = useState<GameHudSnapshot>(INITIAL_HUD);
  const [mapOpen, setMapOpen] = useState(false);

  const toggleMap = useCallback(() => {
    setMapOpen((prev) => !prev);
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const engine = new GameEngine(canvas, {
      onHudUpdate: (snap) => setHud(snap),
      onToggleMapModal: toggleMap,
    });
    engineRef.current = engine;

    let cancelled = false;
    void engine
      .init((progress) => {
        if (!cancelled) setLoadState(progress);
      })
      .then(() => {
        if (!cancelled) engine.start();
      })
      .catch((err) => {
        console.error('GameEngine initialization error:', err);
      });

    return () => {
      cancelled = true;
      engine.dispose();
      engineRef.current = null;
    };
  }, [toggleMap]);

  const worldData = loadState.ready && engineRef.current ? engineRef.current.getWorldData() : null;

  return (
    <main className="game-shell">
      <canvas
        ref={canvasRef}
        className="game-canvas"
        role="img"
        aria-label="Interaktive 1:1 3D-Ansicht von Magdeburg"
      />

      <LoadingScreen state={loadState} />

      <MobileDebugConsole hud={hud} loadState={loadState} />

      {loadState.ready && (
        <>
          <TopHudBar
            hud={hud}
            onWeatherChange={(m) => engineRef.current?.setWeather(m)}
            onAutoCycleToggle={(on) => engineRef.current?.setAutoCycle(on)}
            onQualityChange={(q) => engineRef.current?.setQuality(q)}
            onSpawnVehicle={(cls) => void engineRef.current?.spawnVehicle(cls, true)}
            onToggleMute={() => engineRef.current?.setMuted(!hud.muted)}
            onTogglePerf={() => engineRef.current?.setShowPerf(!hud.showPerf)}
          />

          <CrosshairAndOverlays hud={hud} />

          <MiniMap
            worldData={worldData}
            hud={hud}
            onOpenFullMap={() => setMapOpen(true)}
          />

          {hud.playerMode === 'foot' ? (
            <TouchControlsOnFoot
              hud={hud}
              onMove={(x, y) => engineRef.current?.input.setTouchMove(x, y)}
              onLookDelta={(dx, dy) => engineRef.current?.input.addTouchLookDelta(dx, dy)}
              onFire={(a) => engineRef.current?.input.setTouchFire(a)}
              onAimToggle={(a) => engineRef.current?.input.setTouchAim(a)}
              onJump={(a) => engineRef.current?.input.setTouchJump(a)}
              onWeaponCycle={() => engineRef.current?.cycleWeapon()}
              onEnterVehicle={() => engineRef.current?.interactVehicle()}
            />
          ) : (
            <TouchControlsVehicle
              hud={hud}
              onVehicleInput={(t, b, s, h) =>
                engineRef.current?.input.setTouchVehicle(t, b, s, h)
              }
              onLookDelta={(dx, dy) => engineRef.current?.input.addTouchLookDelta(dx, dy)}
              onCameraCycle={() => engineRef.current?.cycleDrivingCamera()}
              onExitVehicle={() => engineRef.current?.interactVehicle()}
              onToggleLights={() => engineRef.current?.toggleLights()}
              onToggleSiren={() => engineRef.current?.toggleSiren()}
              onSteerModeChange={(mode) => engineRef.current?.setSteerMode(mode)}
            />
          )}

          <FullMapDialog
            open={mapOpen}
            worldData={worldData}
            hud={hud}
            onClose={() => setMapOpen(false)}
            onFastTravel={(id) => engineRef.current?.fastTravelToLandmark(id)}
          />
        </>
      )}
    </main>
  );
}
