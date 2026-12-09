import type { AudioSettings } from '../types/game';

export type SfxName =
  | 'click'
  | 'buy'
  | 'install'
  | 'move'
  | 'sell'
  | 'coin'
  | 'power_on'
  | 'power_off'
  | 'overload'
  | 'error'
  | 'notification'
  | 'eat'
  | 'achievement'
  | 'modal_open'
  | 'modal_close'
  | 'chip_bet'
  | 'card_deal'
  | 'roulette_spin'
  | 'roulette_tick'
  | 'win_jackpot'
  | 'win'
  | 'lose_bust'
  | 'lose'
  | 'rig_boot'
  | 'fan_hum'
  | 'block_found';

type AudioContextConstructor = typeof AudioContext;

// C minor pentatonic frequencies (Hz) for atmospheric lo-fi chiptune loop
const ARP_PATTERN_HZ = [
  261.63, 311.13, 392.0, 466.16, // C4, Eb4, G4, Bb4
  523.25, 466.16, 392.0, 311.13, // C5, Bb4, G4, Eb4
  233.08, 311.13, 392.0, 466.16, // Bb3, Eb4, G4, Bb4
  392.0, 349.23, 311.13, 293.66, // G4, F4, Eb4, D4
];

const BASS_PATTERN_HZ = [
  130.81, 0, 130.81, 0, // C3
  155.56, 0, 130.81, 0, // Eb3 -> C3
  116.54, 0, 116.54, 0, // Bb2
  98.0, 0, 116.54, 0,   // G2 -> Bb2
];

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

export class AudioManager {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private musicFilter: BiquadFilterNode | null = null;

  private musicVolume = 0.4;
  private sfxVolume = 0.7;
  private muted = false;

  private musicRunning = false;
  private schedulerTimer: number | null = null;
  private nextStepTime = 0;
  private stepIndex = 0;
  private unlockAttached = false;

  private readonly stepDurationSec = 0.28; // ~107 BPM eighth notes

  constructor() {
    this.attachUnlockListeners();
  }

  private getAudioContextCtor(): AudioContextConstructor | null {
    if (typeof window === 'undefined') return null;
    const win = window as Window & {
      AudioContext?: AudioContextConstructor;
      webkitAudioContext?: AudioContextConstructor;
    };
    return win.AudioContext ?? win.webkitAudioContext ?? null;
  }

  private ensureContext(): AudioContext | null {
    if (this.ctx) return this.ctx;
    const Ctor = this.getAudioContextCtor();
    if (!Ctor) return null;

    this.ctx = new Ctor();

    this.masterGain = this.ctx.createGain();
    this.musicGain = this.ctx.createGain();
    this.sfxGain = this.ctx.createGain();
    this.musicFilter = this.ctx.createBiquadFilter();

    this.musicFilter.type = 'lowpass';
    this.musicFilter.frequency.value = 1100;
    this.musicFilter.Q.value = 0.7;

    this.musicGain.connect(this.musicFilter);
    this.musicFilter.connect(this.masterGain);
    this.sfxGain.connect(this.masterGain);
    this.masterGain.connect(this.ctx.destination);

    this.syncGainNodes();
    return this.ctx;
  }

  private attachUnlockListeners(): void {
    if (this.unlockAttached || typeof window === 'undefined') return;
    this.unlockAttached = true;

    const unlock = (): void => {
      const ctx = this.ensureContext();
      if (ctx && ctx.state === 'suspended') {
        void ctx.resume();
      }
      if (ctx && ctx.state === 'running') {
        window.removeEventListener('pointerdown', unlock);
        window.removeEventListener('keydown', unlock);
        window.removeEventListener('touchstart', unlock);
      }
    };

    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock, { passive: true });
    window.addEventListener('touchstart', unlock, { passive: true });
  }

  private syncGainNodes(): void {
    if (!this.ctx || !this.masterGain || !this.musicGain || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    this.masterGain.gain.setTargetAtTime(this.muted ? 0 : 1, now, 0.02);
    this.musicGain.gain.setTargetAtTime(this.musicVolume * 0.35, now, 0.03);
    this.sfxGain.gain.setTargetAtTime(this.sfxVolume * 0.65, now, 0.02);
  }

  public setMusicVolume(v: number): void {
    this.musicVolume = clamp01(v);
    this.syncGainNodes();
  }

  public setSfxVolume(v: number): void {
    this.sfxVolume = clamp01(v);
    this.syncGainNodes();
  }

  public setMuted(m: boolean): void {
    this.muted = m;
    this.syncGainNodes();
  }

  public applySettings(settings: AudioSettings): void {
    this.musicVolume = clamp01(settings.musicVolume);
    this.sfxVolume = clamp01(settings.sfxVolume);
    this.muted = settings.muted;
    this.syncGainNodes();
  }

  public startMusic(): void {
    if (this.musicRunning) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    if (ctx.state === 'suspended') {
      void ctx.resume();
    }

    this.musicRunning = true;
    this.stepIndex = 0;
    this.nextStepTime = ctx.currentTime + 0.05;

    this.schedulerTimer = window.setInterval(() => {
      this.scheduleMusicSteps();
    }, 80);
  }

  public stopMusic(): void {
    this.musicRunning = false;
    if (this.schedulerTimer !== null) {
      window.clearInterval(this.schedulerTimer);
      this.schedulerTimer = null;
    }
  }

  private scheduleMusicSteps(): void {
    if (!this.musicRunning || !this.ctx || !this.musicGain) return;
    if (this.ctx.state !== 'running') {
      this.nextStepTime = this.ctx.currentTime + 0.05;
      return;
    }

    const lookaheadSec = 0.2;
    while (this.nextStepTime < this.ctx.currentTime + lookaheadSec) {
      const idx = this.stepIndex % ARP_PATTERN_HZ.length;
      const arpFreq = ARP_PATTERN_HZ[idx];
      const bassFreq = BASS_PATTERN_HZ[idx];

      if (arpFreq > 0) {
        this.playMusicNote(arpFreq, this.nextStepTime, 0.22, 'triangle', 0.26);
      }
      if (bassFreq > 0) {
        this.playMusicNote(bassFreq, this.nextStepTime, 0.42, 'sine', 0.42);
      }

      this.nextStepTime += this.stepDurationSec;
      this.stepIndex++;
    }
  }

  private playMusicNote(
    freq: number,
    startTime: number,
    duration: number,
    type: OscillatorType,
    peakGain: number
  ): void {
    if (!this.ctx || !this.musicGain) return;

    const osc = this.ctx.createOscillator();
    const env = this.ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, startTime);

    env.gain.setValueAtTime(0.0001, startTime);
    env.gain.linearRampToValueAtTime(peakGain, startTime + 0.015);
    env.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    osc.connect(env);
    env.connect(this.musicGain);

    osc.start(startTime);
    osc.stop(startTime + duration + 0.02);
  }

  public playSfx(name: SfxName): void {
    if (this.muted || this.sfxVolume <= 0) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain) return;

    if (ctx.state === 'suspended') {
      void ctx.resume();
    }

    const now = ctx.currentTime;

    switch (name) {
      case 'click':
        this.tone(now, 880, 620, 0.045, 'square', 0.16);
        break;

      case 'buy':
        this.tone(now, 987.77, 987.77, 0.06, 'triangle', 0.24);
        this.tone(now + 0.06, 1318.51, 1318.51, 0.14, 'triangle', 0.26);
        break;

      case 'install':
        this.tone(now, 180, 110, 0.05, 'square', 0.22);
        this.tone(now + 0.06, 220, 440, 0.16, 'sawtooth', 0.16);
        break;

      case 'move':
        this.tone(now, 210, 95, 0.075, 'triangle', 0.28);
        break;

      case 'sell':
        this.playArpeggio(now, [523.25, 659.25, 783.99, 1046.5], 0.055, 'triangle', 0.24);
        break;

      case 'coin':
        this.tone(now, 987.77, 987.77, 0.05, 'square', 0.15);
        this.tone(now + 0.05, 1318.51, 1318.51, 0.1, 'square', 0.15);
        break;

      case 'power_on':
        this.tone(now, 140, 560, 0.26, 'sawtooth', 0.18);
        this.tone(now + 0.18, 560, 660, 0.12, 'triangle', 0.2);
        break;

      case 'power_off':
        this.tone(now, 420, 90, 0.28, 'sawtooth', 0.2);
        break;

      case 'overload':
        this.tone(now, 240, 160, 0.12, 'sawtooth', 0.26);
        this.tone(now + 0.14, 240, 140, 0.14, 'sawtooth', 0.26);
        this.tone(now + 0.3, 220, 110, 0.18, 'sawtooth', 0.24);
        break;

      case 'error':
        this.tone(now, 220, 200, 0.08, 'square', 0.18);
        this.tone(now + 0.1, 175, 155, 0.11, 'square', 0.18);
        break;

      case 'notification':
        this.tone(now, 659.25, 659.25, 0.09, 'sine', 0.22);
        this.tone(now + 0.09, 880, 880, 0.16, 'sine', 0.2);
        break;

      case 'eat':
        this.tone(now, 320, 180, 0.04, 'square', 0.15);
        this.tone(now + 0.05, 380, 210, 0.04, 'square', 0.15);
        this.tone(now + 0.11, 523.25, 659.25, 0.12, 'triangle', 0.2);
        break;

      case 'achievement':
        this.playArpeggio(now, [523.25, 659.25, 783.99, 1046.5, 1318.51], 0.075, 'triangle', 0.26);
        break;

      case 'modal_open':
        this.tone(now, 280, 540, 0.09, 'sine', 0.18);
        break;

      case 'modal_close':
        this.tone(now, 480, 240, 0.08, 'sine', 0.16);
        break;

      case 'chip_bet':
        this.tone(now, 1200, 1650, 0.035, 'triangle', 0.18);
        this.tone(now + 0.03, 1800, 1400, 0.045, 'sine', 0.14);
        break;

      case 'card_deal':
        this.tone(now, 420, 190, 0.055, 'triangle', 0.16);
        this.tone(now + 0.02, 760, 320, 0.04, 'sine', 0.1);
        break;

      case 'roulette_spin':
        for (let i = 0; i < 8; i++) {
          const offset = i * 0.055;
          const freq = 640 + (i % 3) * 140;
          this.tone(now + offset, freq, freq * 0.88, 0.032, 'triangle', 0.13);
        }
        break;

      case 'roulette_tick':
        this.tone(now, 920, 580, 0.022, 'square', 0.1);
        break;

      case 'win':
      case 'win_jackpot':
        this.playArpeggio(now, [523.25, 659.25, 783.99, 1046.5, 1318.51, 1567.98], 0.065, 'triangle', 0.25);
        break;

      case 'lose':
      case 'lose_bust':
        this.tone(now, 311.13, 233.08, 0.12, 'sawtooth', 0.16);
        this.tone(now + 0.12, 233.08, 146.83, 0.2, 'sawtooth', 0.18);
        break;

      case 'rig_boot':
        this.tone(now, 110, 440, 0.28, 'sawtooth', 0.14);
        this.tone(now + 0.22, 523.25, 659.25, 0.12, 'triangle', 0.16);
        break;

      case 'fan_hum':
        this.tone(now, 95, 115, 0.24, 'triangle', 0.08);
        break;

      case 'block_found':
        this.playArpeggio(now, [659.25, 880, 1174.66, 1318.51], 0.05, 'square', 0.16);
        break;
    }
  }

  private playArpeggio(
    startTime: number,
    freqs: readonly number[],
    stepSec: number,
    type: OscillatorType,
    gain: number
  ): void {
    for (let i = 0; i < freqs.length; i++) {
      const f = freqs[i];
      const dur = i === freqs.length - 1 ? stepSec * 2.2 : stepSec * 1.1;
      this.tone(startTime + i * stepSec, f, f, dur, type, gain);
    }
  }

  private tone(
    startTime: number,
    startFreq: number,
    endFreq: number,
    duration: number,
    type: OscillatorType,
    peakGain: number
  ): void {
    if (!this.ctx || !this.sfxGain) return;

    const osc = this.ctx.createOscillator();
    const env = this.ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(startFreq, startTime);
    if (endFreq !== startFreq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), startTime + duration);
    }

    env.gain.setValueAtTime(0.0001, startTime);
    env.gain.linearRampToValueAtTime(peakGain, startTime + 0.008);
    env.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    osc.connect(env);
    env.connect(this.sfxGain);

    osc.start(startTime);
    osc.stop(startTime + duration + 0.02);
  }
}

export const audioManager = new AudioManager();
