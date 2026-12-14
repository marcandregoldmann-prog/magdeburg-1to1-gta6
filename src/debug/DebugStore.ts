import type { GameHudSnapshot } from '../engine/types';

export type DebugLogLevel = 'error' | 'warn' | 'webgl' | 'info';

export interface DebugLogEntry {
  id: number;
  time: string;
  level: DebugLogLevel;
  message: string;
}

export interface DebugSnapshot {
  entries: DebugLogEntry[];
  errorCount: number;
  warnCount: number;
  isWebGL2: boolean | null;
  renderer: string;
  contextLost: boolean;
}

const MAX_ENTRIES = 100;

function formatArg(arg: unknown): string {
  if (arg instanceof Error) {
    return `${arg.name}: ${arg.message}`;
  }
  if (typeof arg === 'string') return arg;
  if (typeof arg === 'number' || typeof arg === 'boolean' || arg == null) {
    return String(arg);
  }
  try {
    return JSON.stringify(arg);
  } catch {
    return String(arg);
  }
}

function nowTime(): string {
  const d = new Date();
  return d.toTimeString().slice(0, 8);
}

class MobileDebugStore {
  private installed = false;
  private nextId = 1;
  private entries: DebugLogEntry[] = [];
  private errorCount = 0;
  private warnCount = 0;
  private isWebGL2: boolean | null = null;
  private renderer = 'Initialisiere...';
  private contextLost = false;
  private listeners = new Set<() => void>();
  private notifyQueued = false;

  install(): void {
    if (this.installed || typeof window === 'undefined') return;
    this.installed = true;

    const origError = console.error.bind(console);
    const origWarn = console.warn.bind(console);

    console.error = (...args: unknown[]) => {
      origError(...args);
      this.log('error', args.map(formatArg).join(' '));
    };

    console.warn = (...args: unknown[]) => {
      origWarn(...args);
      this.log('warn', args.map(formatArg).join(' '));
    };

    window.addEventListener('error', (event: ErrorEvent) => {
      const loc = event.filename ? ` (${event.filename.split('/').pop()}:${event.lineno})` : '';
      const msg = event.error instanceof Error
        ? `${event.error.message}${loc}`
        : `${event.message || 'Unbekannter Fehler'}${loc}`;
      this.log('error', `[window.onerror] ${msg}`);
    });

    window.addEventListener('unhandledrejection', (event: PromiseRejectionEvent) => {
      this.log('error', `[UnhandledPromise] ${formatArg(event.reason)}`);
    });

    this.log('info', 'Mobile Debug-Konsole aktiv');
  }

  log(level: DebugLogLevel, message: string): void {
    if (level === 'error' || level === 'webgl') this.errorCount++;
    else if (level === 'warn') this.warnCount++;

    this.entries.push({
      id: this.nextId++,
      time: nowTime(),
      level,
      message,
    });

    if (this.entries.length > MAX_ENTRIES) {
      this.entries.splice(0, this.entries.length - MAX_ENTRIES);
    }
    this.scheduleNotify();
  }

  setWebGLInfo(isWebGL2: boolean, renderer: string): void {
    this.isWebGL2 = isWebGL2;
    this.renderer = renderer || 'Unbekannt';
    this.log('info', `${isWebGL2 ? 'WebGL2' : 'WebGL1'} aktiv: ${this.renderer}`);
  }

  setContextLost(lost: boolean): void {
    this.contextLost = lost;
    this.log('webgl', lost ? 'webglcontextlost ausgelöst!' : 'webglcontextrestored wiederhergestellt');
  }

  clear(): void {
    this.entries = [];
    this.errorCount = 0;
    this.warnCount = 0;
    this.scheduleNotify();
  }

  getSnapshot(): DebugSnapshot {
    return {
      entries: [...this.entries],
      errorCount: this.errorCount,
      warnCount: this.warnCount,
      isWebGL2: this.isWebGL2,
      renderer: this.renderer,
      contextLost: this.contextLost,
    };
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  formatReport(hud: GameHudSnapshot): string {
    const lines = [
      `Magdeburg 1:1 Debug Report (${new Date().toISOString()})`,
      `URL: ${window.location.href}`,
      `UA: ${navigator.userAgent}`,
      `Viewport: ${window.innerWidth}x${window.innerHeight} (DPR ${window.devicePixelRatio})`,
      `WebGL: ${this.isWebGL2 ? 'WebGL2' : 'WebGL1'} | ContextLost=${this.contextLost} | GPU=${this.renderer}`,
      `Render: ${hud.fps} FPS | ${hud.drawCalls} Draws | ${hud.triangles} Tris | ${hud.activeChunks} Chunks | ${hud.renderResolution}`,
      `Welt: ${hud.dataSources.buildingCount} Gebäude | ${hud.dataSources.roadCount} Straßen | Bezirk=${hud.district}`,
      `--- Logs (${this.entries.length}, Errors=${this.errorCount}, Warns=${this.warnCount}) ---`,
      ...this.entries.map((e) => `[${e.time}] [${e.level.toUpperCase()}] ${e.message}`),
    ];
    return lines.join('\n');
  }

  private scheduleNotify(): void {
    if (this.notifyQueued) return;
    this.notifyQueued = true;
    queueMicrotask(() => {
      this.notifyQueued = false;
      for (const fn of this.listeners) fn();
    });
  }
}

export const debugStore = new MobileDebugStore();
