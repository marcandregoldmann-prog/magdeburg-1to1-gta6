import { useEffect, useState } from 'react';
import { debugStore, type DebugSnapshot } from '../debug/DebugStore';
import type { GameHudSnapshot, LoadProgressState } from '../engine/types';

interface MobileDebugConsoleProps {
  hud: GameHudSnapshot;
  loadState: LoadProgressState;
}

export function MobileDebugConsole({ hud, loadState }: MobileDebugConsoleProps) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [snap, setSnap] = useState<DebugSnapshot>(() => debugStore.getSnapshot());

  useEffect(() => {
    return debugStore.subscribe(() => {
      setSnap(debugStore.getSnapshot());
    });
  }, []);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(debugStore.formatReport(hud));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard blocked on insecure context fallback
    }
  };

  return (
    <>
      <button
        type="button"
        className={`dbg-toggle-btn ${open ? 'open' : ''} ${snap.errorCount > 0 || snap.contextLost ? 'has-err' : ''}`}
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label="Mobile Debug-Konsole ein- oder ausblenden"
      >
        <span>DBG</span>
        {(snap.errorCount > 0 || snap.contextLost) && (
          <span className="dbg-err-badge">
            {snap.contextLost ? '!' : snap.errorCount}
          </span>
        )}
      </button>

      {open && (
        <aside className="dbg-drawer" role="region" aria-label="Mobile Debug-Konsole">
          <div className="dbg-drawer-head">
            <strong className="dbg-drawer-title">Mobile Debug</strong>
            <div className="dbg-drawer-actions">
              <button type="button" className="dbg-mini-btn" onClick={handleCopy}>
                {copied ? 'Kopiert!' : 'Kopieren'}
              </button>
              <button
                type="button"
                className="dbg-mini-btn"
                onClick={() => debugStore.clear()}
              >
                Leeren
              </button>
              <button
                type="button"
                className="dbg-mini-btn"
                onClick={() => setOpen(false)}
                aria-label="Debug-Konsole schließen"
              >
                ×
              </button>
            </div>
          </div>

          <div className="dbg-metrics-grid">
            <div className="dbg-metric">
              <span className="dbg-k">FPS / Draws</span>
              <span className="dbg-v">{hud.fps} FPS · {hud.drawCalls}</span>
            </div>
            <div className="dbg-metric">
              <span className="dbg-k">Gebäude</span>
              <span className="dbg-v">
                {hud.dataSources.buildingCount.toLocaleString('de-DE')}
              </span>
            </div>
            <div className="dbg-metric">
              <span className="dbg-k">Chunks / Res</span>
              <span className="dbg-v">{hud.activeChunks} · {hud.renderResolution}</span>
            </div>
            <div className="dbg-metric">
              <span className="dbg-k">WebGL / Status</span>
              <span className={`dbg-v ${snap.contextLost ? 'err' : ''}`}>
                {snap.contextLost
                  ? 'CONTEXT LOST'
                  : `${snap.isWebGL2 ? 'WebGL2' : snap.isWebGL2 === false ? 'WebGL1' : '...'} · ${loadState.ready ? 'OK' : `${loadState.progress}%`}`}
              </span>
            </div>
          </div>

          <div className="dbg-gpu-line" title={snap.renderer}>
            GPU: {snap.renderer}
          </div>

          <div className="dbg-logs">
            {snap.entries.length === 0 ? (
              <div className="dbg-empty">Keine Logs vorhanden.</div>
            ) : (
              snap.entries
                .slice()
                .reverse()
                .map((entry) => (
                  <div key={entry.id} className={`dbg-log dbg-${entry.level}`}>
                    <span className="dbg-log-meta">
                      {entry.time} [{entry.level.toUpperCase()}]
                    </span>{' '}
                    <span className="dbg-log-msg">{entry.message}</span>
                  </div>
                ))
            )}
          </div>
        </aside>
      )}
    </>
  );
}
