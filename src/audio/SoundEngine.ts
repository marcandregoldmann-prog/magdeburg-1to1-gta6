import type { VehicleClassId } from '../config/assets';
import type { WeaponId } from '../engine/types';

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private engineOsc1: OscillatorNode | null = null;
  private engineOsc2: OscillatorNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private engineGain: GainNode | null = null;

  private sirenOsc: OscillatorNode | null = null;
  private sirenGain: GainNode | null = null;
  private sirenActive = false;
  private sirenPhase = 0;

  private tireGain: GainNode | null = null;
  private muted = false;
  private unlocked = false;

  unlock(): void {
    if (this.unlocked) {
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.42;
      this.masterGain.connect(this.ctx.destination);

      this.setupEngineNodes();
      this.setupSirenNodes();
      this.setupTireNoise();
      this.unlocked = true;
    } catch {
      // Web Audio unsupported or blocked
    }
  }

  private setupEngineNodes(): void {
    if (!this.ctx || !this.masterGain) return;
    this.engineFilter = this.ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 280;
    this.engineFilter.Q.value = 2.4;

    this.engineGain = this.ctx.createGain();
    this.engineGain.gain.value = 0;

    this.engineOsc1 = this.ctx.createOscillator();
    this.engineOsc1.type = 'sawtooth';
    this.engineOsc1.frequency.value = 55;

    this.engineOsc2 = this.ctx.createOscillator();
    this.engineOsc2.type = 'triangle';
    this.engineOsc2.frequency.value = 110;

    this.engineOsc1.connect(this.engineFilter);
    this.engineOsc2.connect(this.engineFilter);
    this.engineFilter.connect(this.engineGain);
    this.engineGain.connect(this.masterGain);

    this.engineOsc1.start();
    this.engineOsc2.start();
  }

  private setupSirenNodes(): void {
    if (!this.ctx || !this.masterGain) return;
    this.sirenOsc = this.ctx.createOscillator();
    this.sirenOsc.type = 'triangle';
    this.sirenOsc.frequency.value = 440;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 620;
    filter.Q.value = 1.4;

    this.sirenGain = this.ctx.createGain();
    this.sirenGain.gain.value = 0;

    this.sirenOsc.connect(filter);
    filter.connect(this.sirenGain);
    this.sirenGain.connect(this.masterGain);
    this.sirenOsc.start();
  }

  private setupTireNoise(): void {
    if (!this.ctx || !this.masterGain) return;
    const sampleRate = this.ctx.sampleRate;
    const len = sampleRate * 1.5;
    const buf = this.ctx.createBuffer(1, len, sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = (Math.random() * 2 - 1) * 0.5;
    }

    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;

    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1150;
    bp.Q.value = 4.2;

    this.tireGain = this.ctx.createGain();
    this.tireGain.gain.value = 0;

    src.connect(bp);
    bp.connect(this.tireGain);
    this.tireGain.connect(this.masterGain);
    src.start();
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.42, this.ctx.currentTime, 0.04);
    }
  }

  isMuted(): boolean {
    return this.muted;
  }

  updateVehicleAudio(
    inVehicle: boolean,
    vehicleClass: VehicleClassId | null,
    speedKmh: number,
    throttle: number,
    driftSlip: number,
    sirenOn: boolean,
    dt: number,
  ): void {
    if (!this.ctx || !this.engineGain || !this.engineOsc1 || !this.engineOsc2 || !this.engineFilter) return;
    const now = this.ctx.currentTime;

    if (!inVehicle || !vehicleClass) {
      this.engineGain.gain.setTargetAtTime(0, now, 0.08);
      if (this.tireGain) this.tireGain.gain.setTargetAtTime(0, now, 0.05);
      if (this.sirenGain) this.sirenGain.gain.setTargetAtTime(0, now, 0.05);
      this.sirenActive = false;
      return;
    }

    const basePitch =
      vehicleClass === 'sports' ? 68 :
      vehicleClass === 'compact' ? 58 :
      vehicleClass === 'police' ? 62 :
      vehicleClass === 'suv' ? 50 : 44;

    // Simulate multi-gear RPM saw wave
    const gearWindow = (speedKmh % 36) / 36;
    const rpmNorm = Math.min(1.0, 0.18 + gearWindow * 0.68 + Math.abs(throttle) * 0.25);
    const freq = basePitch + rpmNorm * (vehicleClass === 'sports' ? 145 : 95);

    this.engineOsc1.frequency.setTargetAtTime(freq, now, 0.04);
    this.engineOsc2.frequency.setTargetAtTime(freq * 1.99, now, 0.04);
    this.engineFilter.frequency.setTargetAtTime(220 + rpmNorm * 850 + Math.abs(throttle) * 320, now, 0.05);
    this.engineGain.gain.setTargetAtTime(0.08 + Math.abs(throttle) * 0.09, now, 0.05);

    if (this.tireGain) {
      const screech = Math.min(0.14, Math.max(0, driftSlip - 0.35) * 0.18);
      this.tireGain.gain.setTargetAtTime(screech, now, 0.04);
    }

    // German Polizei Martinshorn (440 Hz -> 587 Hz two-tone)
    this.sirenActive = sirenOn;
    if (this.sirenOsc && this.sirenGain) {
      if (this.sirenActive) {
        this.sirenPhase = (this.sirenPhase + dt) % 1.25;
        const tone = this.sirenPhase < 0.625 ? 440 : 587.33;
        this.sirenOsc.frequency.setTargetAtTime(tone, now, 0.015);
        this.sirenGain.gain.setTargetAtTime(0.16, now, 0.03);
      } else {
        this.sirenGain.gain.setTargetAtTime(0, now, 0.04);
      }
    }
  }

  playGunshot(weaponId: WeaponId): void {
    this.unlock();
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;

    // Punchy low-end body thump
    const osc = this.ctx.createOscillator();
    const oscGain = this.ctx.createGain();
    osc.type = 'triangle';
    const startFreq = weaponId === 'pistol' ? 175 : weaponId === 'smg' ? 145 : 210;
    osc.frequency.setValueAtTime(startFreq, now);
    osc.frequency.exponentialRampToValueAtTime(38, now + 0.11);

    oscGain.gain.setValueAtTime(weaponId === 'rifle' ? 0.55 : 0.4, now);
    oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);

    osc.connect(oscGain);
    oscGain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.15);

    // Filtered noise crack + short Magdeburg street slapback echo
    const dur = weaponId === 'rifle' ? 0.28 : 0.19;
    const len = Math.floor(this.ctx.sampleRate * dur);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      const t = i / len;
      ch[i] = (Math.random() * 2 - 1) * Math.pow(1 - t, 2.2);
    }

    const noise = this.ctx.createBufferSource();
    noise.buffer = buf;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = weaponId === 'smg' ? 1600 : weaponId === 'pistol' ? 1300 : 1050;
    filter.Q.value = 0.85;

    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(weaponId === 'rifle' ? 0.6 : 0.45, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    noise.connect(filter);
    filter.connect(nGain);
    nGain.connect(this.masterGain);
    noise.start(now);
  }

  playDoorToggle(): void {
    this.unlock();
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(115, now);
    osc.frequency.exponentialRampToValueAtTime(52, now + 0.08);
    g.gain.setValueAtTime(0.28, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.1);
  }
}
