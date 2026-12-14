import type { LoadProgressState } from '../engine/types';

export function LoadingScreen({ state }: { state: LoadProgressState }) {
  if (state.ready) return null;

  return (
    <div className="loading-overlay" role="status" aria-live="polite">
      <h1 className="loading-title">Magdeburg 1:1</h1>
      <p className="loading-sub">Domplatz · Elbe · Stadtfeld · Hasselbachplatz</p>

      <div className="loading-bar-track" aria-label="Ladefortschritt">
        <div
          className="loading-bar-fill"
          style={{ width: `${Math.max(4, Math.min(100, state.progress))}%` }}
        />
      </div>

      <p className="loading-stage">
        {state.error ? `Fehler: ${state.error}` : state.stage}
      </p>
    </div>
  );
}
