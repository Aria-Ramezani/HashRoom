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

interface ScheduledNote {
  step: number;
  freq: number;
  steps: number;
}

interface ScheduledChord {
  step: number;
  freqs: readonly number[];
  steps: number;
}

interface BarArrangement {
  chords: readonly ScheduledChord[];
  bass: readonly ScheduledNote[];
  melody: readonly ScheduledNote[];
  arp: readonly ScheduledNote[];
  section: 'A' | 'B';
}

interface AdsrEnvelope {
  attack: number;
  decay: number;
  sustain: number; // 0..1 fraction of peakGain
  release: number;
}

// Equal-tempered note frequencies (Hz) in C minor / Eb major
const NOTE = {
  F2: 87.31,
  G2: 98.0,
  Ab2: 103.83,
  Bb2: 116.54,
  C3: 130.81,
  D3: 146.83,
  Eb3: 155.56,
  F3: 174.61,
  G3: 196.0,
  Ab3: 207.65,
  Bb3: 233.08,
  C4: 261.63,
  D4: 293.66,
  Eb4: 311.13,
  F4: 349.23,
  G4: 392.0,
  Ab4: 415.3,
  Bb4: 466.16,
  C5: 523.25,
  D5: 587.33,
  Eb5: 622.25,
  F5: 698.46,
  G5: 783.99,
} as const;

const STEPS_PER_BAR = 16; // 16th-note resolution at 100 BPM (0.15s per step)
const STEP_DURATION_SEC = 0.15;

// 16-bar chiptune / lo-fi synthwave arrangement: Section A (bars 1-8) + Section B (bars 9-16)
const TRACK_BARS: readonly BarArrangement[] = [
  // --- SECTION A: Warm studio cruise ---
  // Bar 1: Cm9
  {
    section: 'A',
    chords: [{ step: 0, freqs: [NOTE.Eb4, NOTE.G4, NOTE.Bb4, NOTE.D5], steps: 16 }],
    bass: [
      { step: 0, freq: NOTE.C3, steps: 3 },
      { step: 6, freq: NOTE.G2, steps: 2 },
      { step: 8, freq: NOTE.C3, steps: 3 },
      { step: 14, freq: NOTE.Bb2, steps: 2 },
    ],
    melody: [
      { step: 0, freq: NOTE.G4, steps: 3 },
      { step: 4, freq: NOTE.Bb4, steps: 2 },
      { step: 6, freq: NOTE.C5, steps: 4 },
      { step: 12, freq: NOTE.Bb4, steps: 2 },
      { step: 14, freq: NOTE.G4, steps: 2 },
    ],
    arp: [
      { step: 2, freq: NOTE.Eb4, steps: 2 },
      { step: 5, freq: NOTE.G4, steps: 2 },
      { step: 10, freq: NOTE.D5, steps: 2 },
      { step: 13, freq: NOTE.Bb4, steps: 2 },
    ],
  },
  // Bar 2: Abmaj7
  {
    section: 'A',
    chords: [{ step: 0, freqs: [NOTE.Eb4, NOTE.G4, NOTE.Ab4, NOTE.C5], steps: 16 }],
    bass: [
      { step: 0, freq: NOTE.Ab2, steps: 3 },
      { step: 6, freq: NOTE.Eb3, steps: 2 },
      { step: 8, freq: NOTE.Ab2, steps: 3 },
      { step: 14, freq: NOTE.G2, steps: 2 },
    ],
    melody: [
      { step: 0, freq: NOTE.Eb4, steps: 4 },
      { step: 6, freq: NOTE.G4, steps: 3 },
      { step: 10, freq: NOTE.Ab4, steps: 3 },
      { step: 14, freq: NOTE.G4, steps: 2 },
    ],
    arp: [
      { step: 2, freq: NOTE.C4, steps: 2 },
      { step: 5, freq: NOTE.Eb4, steps: 2 },
      { step: 12, freq: NOTE.C5, steps: 2 },
      { step: 15, freq: NOTE.G4, steps: 1 },
    ],
  },
  // Bar 3: Ebmaj7
  {
    section: 'A',
    chords: [{ step: 0, freqs: [NOTE.Eb4, NOTE.G4, NOTE.Bb4, NOTE.D5], steps: 16 }],
    bass: [
      { step: 0, freq: NOTE.Eb3, steps: 3 },
      { step: 6, freq: NOTE.Bb2, steps: 2 },
      { step: 8, freq: NOTE.Eb3, steps: 3 },
      { step: 14, freq: NOTE.D3, steps: 2 },
    ],
    melody: [
      { step: 0, freq: NOTE.Bb4, steps: 4 },
      { step: 6, freq: NOTE.G4, steps: 2 },
      { step: 8, freq: NOTE.F4, steps: 3 },
      { step: 12, freq: NOTE.G4, steps: 3 },
    ],
    arp: [
      { step: 2, freq: NOTE.Eb4, steps: 2 },
      { step: 5, freq: NOTE.D5, steps: 2 },
      { step: 10, freq: NOTE.Bb4, steps: 2 },
      { step: 14, freq: NOTE.G4, steps: 2 },
    ],
  },
  // Bar 4: Bb6
  {
    section: 'A',
    chords: [{ step: 0, freqs: [NOTE.D4, NOTE.F4, NOTE.G4, NOTE.Bb4], steps: 16 }],
    bass: [
      { step: 0, freq: NOTE.Bb2, steps: 3 },
      { step: 6, freq: NOTE.F2, steps: 2 },
      { step: 8, freq: NOTE.Bb2, steps: 3 },
      { step: 14, freq: NOTE.G2, steps: 2 },
    ],
    melody: [
      { step: 0, freq: NOTE.F4, steps: 5 },
      { step: 8, freq: NOTE.D4, steps: 3 },
      { step: 12, freq: NOTE.F4, steps: 2 },
      { step: 14, freq: NOTE.G4, steps: 2 },
    ],
    arp: [
      { step: 2, freq: NOTE.Bb4, steps: 2 },
      { step: 6, freq: NOTE.D4, steps: 2 },
      { step: 10, freq: NOTE.G4, steps: 2 },
      { step: 13, freq: NOTE.F4, steps: 2 },
    ],
  },
  // Bar 5: Cm9 (soaring variation)
  {
    section: 'A',
    chords: [{ step: 0, freqs: [NOTE.Eb4, NOTE.G4, NOTE.Bb4, NOTE.D5], steps: 16 }],
    bass: [
      { step: 0, freq: NOTE.C3, steps: 3 },
      { step: 6, freq: NOTE.G2, steps: 2 },
      { step: 8, freq: NOTE.C3, steps: 3 },
      { step: 14, freq: NOTE.Bb2, steps: 2 },
    ],
    melody: [
      { step: 0, freq: NOTE.C5, steps: 3 },
      { step: 4, freq: NOTE.D5, steps: 2 },
      { step: 6, freq: NOTE.Eb5, steps: 4 },
      { step: 12, freq: NOTE.D5, steps: 2 },
      { step: 14, freq: NOTE.C5, steps: 2 },
    ],
    arp: [
      { step: 2, freq: NOTE.G4, steps: 2 },
      { step: 5, freq: NOTE.Bb4, steps: 2 },
      { step: 10, freq: NOTE.Eb4, steps: 2 },
      { step: 13, freq: NOTE.G4, steps: 2 },
    ],
  },
  // Bar 6: Abmaj9
  {
    section: 'A',
    chords: [{ step: 0, freqs: [NOTE.C4, NOTE.Eb4, NOTE.G4, NOTE.Bb4], steps: 16 }],
    bass: [
      { step: 0, freq: NOTE.Ab2, steps: 3 },
      { step: 6, freq: NOTE.Eb3, steps: 2 },
      { step: 8, freq: NOTE.Ab2, steps: 3 },
      { step: 14, freq: NOTE.G2, steps: 2 },
    ],
    melody: [
      { step: 0, freq: NOTE.Bb4, steps: 4 },
      { step: 6, freq: NOTE.G4, steps: 2 },
      { step: 8, freq: NOTE.Ab4, steps: 4 },
      { step: 14, freq: NOTE.G4, steps: 2 },
    ],
    arp: [
      { step: 2, freq: NOTE.Eb4, steps: 2 },
      { step: 5, freq: NOTE.C5, steps: 2 },
      { step: 11, freq: NOTE.G4, steps: 2 },
      { step: 13, freq: NOTE.Eb4, steps: 2 },
    ],
  },
  // Bar 7: Fm9
  {
    section: 'A',
    chords: [{ step: 0, freqs: [NOTE.Eb4, NOTE.G4, NOTE.Ab4, NOTE.C5], steps: 16 }],
    bass: [
      { step: 0, freq: NOTE.F2, steps: 3 },
      { step: 6, freq: NOTE.C3, steps: 2 },
      { step: 8, freq: NOTE.F2, steps: 3 },
      { step: 14, freq: NOTE.Ab2, steps: 2 },
    ],
    melody: [
      { step: 0, freq: NOTE.F4, steps: 3 },
      { step: 4, freq: NOTE.G4, steps: 2 },
      { step: 6, freq: NOTE.Ab4, steps: 3 },
      { step: 10, freq: NOTE.C5, steps: 3 },
      { step: 14, freq: NOTE.Bb4, steps: 2 },
    ],
    arp: [
      { step: 2, freq: NOTE.C4, steps: 2 },
      { step: 5, freq: NOTE.Eb4, steps: 2 },
      { step: 12, freq: NOTE.G4, steps: 2 },
      { step: 15, freq: NOTE.Ab4, steps: 1 },
    ],
  },
  // Bar 8: Gm7 (gentle breath into Section B)
  {
    section: 'A',
    chords: [{ step: 0, freqs: [NOTE.D4, NOTE.F4, NOTE.G4, NOTE.Bb4], steps: 16 }],
    bass: [
      { step: 0, freq: NOTE.G2, steps: 3 },
      { step: 6, freq: NOTE.D3, steps: 2 },
      { step: 8, freq: NOTE.G2, steps: 3 },
      { step: 14, freq: NOTE.G2, steps: 2 },
    ],
    melody: [
      { step: 0, freq: NOTE.G4, steps: 6 },
      { step: 8, freq: NOTE.F4, steps: 3 },
      { step: 12, freq: NOTE.D4, steps: 3 },
    ],
    arp: [
      { step: 2, freq: NOTE.Bb4, steps: 2 },
      { step: 5, freq: NOTE.D4, steps: 2 },
      { step: 10, freq: NOTE.F4, steps: 2 },
      { step: 14, freq: NOTE.G4, steps: 2 },
    ],
  },

  // --- SECTION B: Uplifting synthwave chorus & resolve ---
  // Bar 9: Abmaj7
  {
    section: 'B',
    chords: [{ step: 0, freqs: [NOTE.Eb4, NOTE.G4, NOTE.Ab4, NOTE.C5], steps: 16 }],
    bass: [
      { step: 0, freq: NOTE.Ab2, steps: 3 },
      { step: 6, freq: NOTE.Eb3, steps: 2 },
      { step: 8, freq: NOTE.Ab2, steps: 2 },
      { step: 10, freq: NOTE.Ab2, steps: 2 },
      { step: 14, freq: NOTE.Bb2, steps: 2 },
    ],
    melody: [
      { step: 0, freq: NOTE.Eb5, steps: 3 },
      { step: 4, freq: NOTE.D5, steps: 2 },
      { step: 6, freq: NOTE.C5, steps: 4 },
      { step: 12, freq: NOTE.Bb4, steps: 2 },
      { step: 14, freq: NOTE.C5, steps: 2 },
    ],
    arp: [
      { step: 2, freq: NOTE.G4, steps: 2 },
      { step: 5, freq: NOTE.Eb4, steps: 2 },
      { step: 9, freq: NOTE.C5, steps: 2 },
      { step: 13, freq: NOTE.G4, steps: 2 },
    ],
  },
  // Bar 10: Bb6
  {
    section: 'B',
    chords: [{ step: 0, freqs: [NOTE.D4, NOTE.F4, NOTE.G4, NOTE.Bb4], steps: 16 }],
    bass: [
      { step: 0, freq: NOTE.Bb2, steps: 3 },
      { step: 6, freq: NOTE.F2, steps: 2 },
      { step: 8, freq: NOTE.Bb2, steps: 2 },
      { step: 10, freq: NOTE.Bb2, steps: 2 },
      { step: 14, freq: NOTE.C3, steps: 2 },
    ],
    melody: [
      { step: 0, freq: NOTE.D5, steps: 4 },
      { step: 6, freq: NOTE.Bb4, steps: 2 },
      { step: 8, freq: NOTE.F4, steps: 3 },
      { step: 12, freq: NOTE.G4, steps: 2 },
      { step: 14, freq: NOTE.Bb4, steps: 2 },
    ],
    arp: [
      { step: 2, freq: NOTE.F4, steps: 2 },
      { step: 5, freq: NOTE.D4, steps: 2 },
      { step: 10, freq: NOTE.G4, steps: 2 },
      { step: 13, freq: NOTE.D5, steps: 2 },
    ],
  },
  // Bar 11: Cm9 (chorus peak)
  {
    section: 'B',
    chords: [{ step: 0, freqs: [NOTE.Eb4, NOTE.G4, NOTE.Bb4, NOTE.D5], steps: 16 }],
    bass: [
      { step: 0, freq: NOTE.C3, steps: 3 },
      { step: 6, freq: NOTE.G2, steps: 2 },
      { step: 8, freq: NOTE.C3, steps: 2 },
      { step: 10, freq: NOTE.Eb3, steps: 2 },
      { step: 14, freq: NOTE.Bb2, steps: 2 },
    ],
    melody: [
      { step: 0, freq: NOTE.Eb5, steps: 3 },
      { step: 4, freq: NOTE.F5, steps: 2 },
      { step: 6, freq: NOTE.G5, steps: 4 },
      { step: 12, freq: NOTE.Eb5, steps: 2 },
      { step: 14, freq: NOTE.D5, steps: 2 },
    ],
    arp: [
      { step: 2, freq: NOTE.G4, steps: 2 },
      { step: 5, freq: NOTE.Bb4, steps: 2 },
      { step: 9, freq: NOTE.D5, steps: 2 },
      { step: 13, freq: NOTE.G4, steps: 2 },
    ],
  },
  // Bar 12: Gm7 (Eb/G lift)
  {
    section: 'B',
    chords: [{ step: 0, freqs: [NOTE.D4, NOTE.G4, NOTE.Bb4, NOTE.D5], steps: 16 }],
    bass: [
      { step: 0, freq: NOTE.G2, steps: 3 },
      { step: 6, freq: NOTE.D3, steps: 2 },
      { step: 8, freq: NOTE.G2, steps: 3 },
      { step: 14, freq: NOTE.F2, steps: 2 },
    ],
    melody: [
      { step: 0, freq: NOTE.D5, steps: 4 },
      { step: 6, freq: NOTE.Bb4, steps: 3 },
      { step: 10, freq: NOTE.G4, steps: 3 },
      { step: 14, freq: NOTE.Bb4, steps: 2 },
    ],
    arp: [
      { step: 2, freq: NOTE.Bb4, steps: 2 },
      { step: 5, freq: NOTE.D4, steps: 2 },
      { step: 12, freq: NOTE.F4, steps: 2 },
      { step: 15, freq: NOTE.G4, steps: 1 },
    ],
  },
  // Bar 13: Fm9
  {
    section: 'B',
    chords: [{ step: 0, freqs: [NOTE.Eb4, NOTE.G4, NOTE.Ab4, NOTE.C5], steps: 16 }],
    bass: [
      { step: 0, freq: NOTE.F2, steps: 3 },
      { step: 6, freq: NOTE.C3, steps: 2 },
      { step: 8, freq: NOTE.F2, steps: 2 },
      { step: 10, freq: NOTE.Ab2, steps: 2 },
      { step: 14, freq: NOTE.G2, steps: 2 },
    ],
    melody: [
      { step: 0, freq: NOTE.C5, steps: 3 },
      { step: 4, freq: NOTE.Bb4, steps: 2 },
      { step: 6, freq: NOTE.Ab4, steps: 4 },
      { step: 12, freq: NOTE.G4, steps: 2 },
      { step: 14, freq: NOTE.Ab4, steps: 2 },
    ],
    arp: [
      { step: 2, freq: NOTE.Eb4, steps: 2 },
      { step: 5, freq: NOTE.C5, steps: 2 },
      { step: 10, freq: NOTE.G4, steps: 2 },
      { step: 13, freq: NOTE.Eb4, steps: 2 },
    ],
  },
  // Bar 14: Abmaj9
  {
    section: 'B',
    chords: [{ step: 0, freqs: [NOTE.C4, NOTE.Eb4, NOTE.G4, NOTE.Bb4], steps: 16 }],
    bass: [
      { step: 0, freq: NOTE.Ab2, steps: 3 },
      { step: 6, freq: NOTE.Eb3, steps: 2 },
      { step: 8, freq: NOTE.Ab2, steps: 3 },
      { step: 14, freq: NOTE.G2, steps: 2 },
    ],
    melody: [
      { step: 0, freq: NOTE.G4, steps: 4 },
      { step: 6, freq: NOTE.Eb4, steps: 3 },
      { step: 10, freq: NOTE.G4, steps: 3 },
      { step: 14, freq: NOTE.Ab4, steps: 2 },
    ],
    arp: [
      { step: 2, freq: NOTE.Eb4, steps: 2 },
      { step: 5, freq: NOTE.Bb4, steps: 2 },
      { step: 12, freq: NOTE.C5, steps: 2 },
      { step: 15, freq: NOTE.G4, steps: 1 },
    ],
  },
  // Bar 15: Fm7 -> Gm7 (split-bar pre-cadence)
  {
    section: 'B',
    chords: [
      { step: 0, freqs: [NOTE.Eb4, NOTE.Ab4, NOTE.C5], steps: 8 },
      { step: 8, freqs: [NOTE.D4, NOTE.G4, NOTE.Bb4], steps: 8 },
    ],
    bass: [
      { step: 0, freq: NOTE.F2, steps: 3 },
      { step: 4, freq: NOTE.C3, steps: 2 },
      { step: 8, freq: NOTE.G2, steps: 3 },
      { step: 12, freq: NOTE.D3, steps: 2 },
    ],
    melody: [
      { step: 0, freq: NOTE.Bb4, steps: 3 },
      { step: 4, freq: NOTE.Ab4, steps: 2 },
      { step: 6, freq: NOTE.G4, steps: 2 },
      { step: 8, freq: NOTE.Bb4, steps: 3 },
      { step: 12, freq: NOTE.G4, steps: 3 },
    ],
    arp: [
      { step: 2, freq: NOTE.C5, steps: 2 },
      { step: 6, freq: NOTE.Eb4, steps: 2 },
      { step: 10, freq: NOTE.D5, steps: 2 },
      { step: 14, freq: NOTE.F4, steps: 2 },
    ],
  },
  // Bar 16: Bb6 (warm cadence back into Bar 1 Cm9)
  {
    section: 'B',
    chords: [{ step: 0, freqs: [NOTE.D4, NOTE.F4, NOTE.G4, NOTE.Bb4], steps: 16 }],
    bass: [
      { step: 0, freq: NOTE.Bb2, steps: 4 },
      { step: 6, freq: NOTE.F2, steps: 2 },
      { step: 8, freq: NOTE.Bb2, steps: 4 },
      { step: 14, freq: NOTE.Bb2, steps: 2 },
    ],
    melody: [
      { step: 0, freq: NOTE.F4, steps: 6 },
      { step: 8, freq: NOTE.G4, steps: 4 },
      { step: 13, freq: NOTE.F4, steps: 2 },
    ],
    arp: [
      { step: 2, freq: NOTE.D4, steps: 2 },
      { step: 5, freq: NOTE.G4, steps: 2 },
      { step: 10, freq: NOTE.Bb4, steps: 2 },
      { step: 14, freq: NOTE.D5, steps: 2 },
    ],
  },
];

const PAD_ADSR: AdsrEnvelope = {
  attack: 0.22,
  decay: 0.45,
  sustain: 0.65,
  release: 0.38,
};

const BASS_ADSR: AdsrEnvelope = {
  attack: 0.018,
  decay: 0.12,
  sustain: 0.62,
  release: 0.1,
};

const LEAD_ADSR: AdsrEnvelope = {
  attack: 0.02,
  decay: 0.1,
  sustain: 0.68,
  release: 0.1,
};

const ARP_ADSR: AdsrEnvelope = {
  attack: 0.01,
  decay: 0.14,
  sustain: 0.18,
  release: 0.09,
};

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
  private noiseBuffer: AudioBuffer | null = null;

  private musicVolume = 0.4;
  private sfxVolume = 0.7;
  private muted = false;
  private musicEnabled = true;
  private sfxEnabled = true;

  private musicRunning = false;
  private schedulerTimer: number | null = null;
  private nextStepTime = 0;
  private stepIndex = 0;
  private unlockAttached = false;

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

    // Warm lo-fi lowpass across the BGM bus so high harmonics stay mellow beneath SFX
    this.musicFilter.type = 'lowpass';
    this.musicFilter.frequency.value = 1550;
    this.musicFilter.Q.value = 0.55;

    this.musicGain.connect(this.musicFilter);
    this.musicFilter.connect(this.masterGain);
    this.sfxGain.connect(this.masterGain);
    this.masterGain.connect(this.ctx.destination);

    this.noiseBuffer = this.createNoiseBuffer(this.ctx);
    this.syncGainNodes();
    return this.ctx;
  }

  private createNoiseBuffer(ctx: AudioContext): AudioBuffer | null {
    if (typeof ctx.createBuffer !== 'function') return null;
    const length = Math.max(1, Math.floor(ctx.sampleRate * 0.12));
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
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

  private isMusicAudible(): boolean {
    return !this.muted && this.musicEnabled && this.musicVolume > 0;
  }

  private syncGainNodes(): void {
    if (!this.ctx || !this.masterGain || !this.musicGain || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const musicTarget =
      this.musicRunning && this.isMusicAudible() ? this.musicVolume * 0.28 : 0;
    const sfxTarget = !this.muted && this.sfxEnabled ? this.sfxVolume * 0.7 : 0;

    this.masterGain.gain.setTargetAtTime(this.muted ? 0 : 1, now, 0.02);
    this.musicGain.gain.setTargetAtTime(musicTarget, now, 0.04);
    this.sfxGain.gain.setTargetAtTime(sfxTarget, now, 0.02);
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

  public isMuted(): boolean {
    return this.muted;
  }

  public toggleMusic(): boolean {
    this.musicEnabled = !this.musicEnabled;
    if (this.musicEnabled && this.musicRunning && this.ctx) {
      this.nextStepTime = this.ctx.currentTime + 0.05;
    }
    this.syncGainNodes();
    return this.musicEnabled;
  }

  public toggleSfx(): boolean {
    this.sfxEnabled = !this.sfxEnabled;
    this.syncGainNodes();
    return this.sfxEnabled;
  }

  public isMusicEnabled(): boolean {
    return this.musicEnabled;
  }

  public isSfxEnabled(): boolean {
    return this.sfxEnabled;
  }

  public isMusicPlaying(): boolean {
    return this.musicRunning && this.isMusicAudible();
  }

  public applySettings(settings: AudioSettings): void {
    this.musicVolume = clamp01(settings.musicVolume);
    this.sfxVolume = clamp01(settings.sfxVolume);
    this.muted = Boolean(settings.muted);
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
    this.syncGainNodes();

    if (typeof window !== 'undefined') {
      this.schedulerTimer = window.setInterval(() => {
        this.scheduleMusicSteps();
      }, 75);
    }
  }

  public stopMusic(): void {
    this.musicRunning = false;
    if (this.schedulerTimer !== null && typeof window !== 'undefined') {
      window.clearInterval(this.schedulerTimer);
      this.schedulerTimer = null;
    }
    this.syncGainNodes();
  }

  private scheduleMusicSteps(): void {
    if (!this.musicRunning || !this.ctx || !this.musicGain) return;
    if (this.ctx.state !== 'running' || !this.isMusicAudible()) {
      this.nextStepTime = this.ctx.currentTime + 0.05;
      return;
    }

    // Guard against tab-background catch-up bursts
    if (this.nextStepTime < this.ctx.currentTime - 0.12) {
      this.nextStepTime = this.ctx.currentTime + 0.04;
    }

    const lookaheadSec = 0.22;
    const totalTrackSteps = TRACK_BARS.length * STEPS_PER_BAR;

    while (this.nextStepTime < this.ctx.currentTime + lookaheadSec) {
      const trackStep = this.stepIndex % totalTrackSteps;
      const barIndex = Math.floor(trackStep / STEPS_PER_BAR);
      const stepInBar = trackStep % STEPS_PER_BAR;
      const bar = TRACK_BARS[barIndex];
      const t = this.nextStepTime;

      // 1. Warm chord pad
      for (const chord of bar.chords) {
        if (chord.step === stepInBar) {
          this.playPadChord(chord.freqs, t, chord.steps * STEP_DURATION_SEC);
        }
      }

      // 2. Warm synthwave bassline
      for (const bassNote of bar.bass) {
        if (bassNote.step === stepInBar) {
          this.playAdsrVoice(
            bassNote.freq,
            t,
            bassNote.steps * STEP_DURATION_SEC,
            'triangle',
            0.22,
            BASS_ADSR
          );
          this.playAdsrVoice(
            bassNote.freq,
            t,
            bassNote.steps * STEP_DURATION_SEC,
            'sine',
            0.16,
            BASS_ADSR
          );
        }
      }

      // 3. Melodic lead with A/B phrasing (creamy dual-detuned triangle)
      for (const leadNote of bar.melody) {
        if (leadNote.step === stepInBar) {
          const dur = leadNote.steps * STEP_DURATION_SEC;
          this.playAdsrVoice(leadNote.freq, t, dur, 'triangle', 0.14, LEAD_ADSR, -3.5);
          this.playAdsrVoice(leadNote.freq, t, dur, 'triangle', 0.07, LEAD_ADSR, 3.5);
        }
      }

      // 4. Gentle arpeggio pluck texture
      for (const arpNote of bar.arp) {
        if (arpNote.step === stepInBar) {
          const dur = Math.max(0.18, arpNote.steps * STEP_DURATION_SEC);
          this.playAdsrVoice(arpNote.freq, t, dur, 'sine', 0.07, ARP_ADSR);
        }
      }

      // 5. Subtle lo-fi percussion groove
      this.schedulePercussionStep(stepInBar, bar.section, t);

      this.nextStepTime += STEP_DURATION_SEC;
      this.stepIndex++;
    }
  }

  private playPadChord(freqs: readonly number[], startTime: number, durationSec: number): void {
    const perVoiceGain = 0.058;
    for (const freq of freqs) {
      this.playAdsrVoice(freq, startTime, durationSec, 'triangle', perVoiceGain, PAD_ADSR);
    }
  }

  private schedulePercussionStep(stepInBar: number, section: 'A' | 'B', time: number): void {
    // Muffled lo-fi kick on beat 1 and syncopated "and" of 3 (plus gentle ghost in B)
    if (stepInBar === 0 || stepInBar === 10 || (section === 'B' && stepInBar === 7)) {
      const kickGain = stepInBar === 7 ? 0.11 : 0.19;
      this.playSoftKick(time, kickGain);
    }

    // Soft brushed rim/snare on beats 2 and 4
    if (stepInBar === 4 || stepInBar === 12) {
      this.playSoftBrushSnare(time, 0.055);
    }

    // Whisper-quiet closed hat on off-beats (and light 16ths in B section)
    if (stepInBar % 4 === 2) {
      this.playSoftHat(time, 0.024);
    } else if (section === 'B' && stepInBar % 2 === 1) {
      this.playSoftHat(time, 0.012);
    }
  }

  private playAdsrVoice(
    freq: number,
    startTime: number,
    durationSec: number,
    type: OscillatorType,
    peakGain: number,
    adsr: AdsrEnvelope,
    detuneCents = 0
  ): void {
    if (!this.ctx || !this.musicGain || freq <= 0) return;

    const totalDur = Math.max(0.05, durationSec);
    const atk = Math.min(adsr.attack, totalDur * 0.35);
    const rel = Math.min(adsr.release, totalDur * 0.45);
    const dec = Math.min(adsr.decay, Math.max(0.01, totalDur - atk - rel));
    const sustainGain = Math.max(0.0001, peakGain * adsr.sustain);
    const sustainEnd = Math.max(startTime + atk + dec, startTime + totalDur - rel);
    const endTime = startTime + totalDur;

    const osc = this.ctx.createOscillator();
    const env = this.ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, startTime);
    if (detuneCents !== 0 && osc.detune) {
      osc.detune.setValueAtTime(detuneCents, startTime);
    }

    env.gain.setValueAtTime(0.0001, startTime);
    env.gain.linearRampToValueAtTime(peakGain, startTime + atk);
    env.gain.linearRampToValueAtTime(sustainGain, startTime + atk + dec);
    env.gain.setValueAtTime(sustainGain, sustainEnd);
    env.gain.exponentialRampToValueAtTime(0.0001, endTime);

    osc.connect(env);
    env.connect(this.musicGain);

    osc.start(startTime);
    osc.stop(endTime + 0.025);
  }

  private playSoftKick(startTime: number, peakGain: number): void {
    if (!this.ctx || !this.musicGain) return;

    const osc = this.ctx.createOscillator();
    const env = this.ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(112, startTime);
    osc.frequency.exponentialRampToValueAtTime(44, startTime + 0.11);

    env.gain.setValueAtTime(0.0001, startTime);
    env.gain.linearRampToValueAtTime(peakGain, startTime + 0.006);
    env.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.15);

    osc.connect(env);
    env.connect(this.musicGain);

    osc.start(startTime);
    osc.stop(startTime + 0.17);
  }

  private playSoftBrushSnare(startTime: number, peakGain: number): void {
    if (!this.ctx || !this.musicGain) return;

    // Subtle warm wood/rim body
    const bodyOsc = this.ctx.createOscillator();
    const bodyEnv = this.ctx.createGain();
    bodyOsc.type = 'triangle';
    bodyOsc.frequency.setValueAtTime(240, startTime);
    bodyOsc.frequency.exponentialRampToValueAtTime(145, startTime + 0.045);

    bodyEnv.gain.setValueAtTime(0.0001, startTime);
    bodyEnv.gain.linearRampToValueAtTime(peakGain * 0.7, startTime + 0.004);
    bodyEnv.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.055);

    bodyOsc.connect(bodyEnv);
    bodyEnv.connect(this.musicGain);
    bodyOsc.start(startTime);
    bodyOsc.stop(startTime + 0.07);

    // Gentle filtered brush tail
    if (this.noiseBuffer) {
      const noise = this.ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 1400;
      filter.Q.value = 0.8;

      const noiseEnv = this.ctx.createGain();
      noiseEnv.gain.setValueAtTime(0.0001, startTime);
      noiseEnv.gain.linearRampToValueAtTime(peakGain * 0.55, startTime + 0.005);
      noiseEnv.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.06);

      noise.connect(filter);
      filter.connect(noiseEnv);
      noiseEnv.connect(this.musicGain);

      noise.start(startTime);
      noise.stop(startTime + 0.075);
    }
  }

  private playSoftHat(startTime: number, peakGain: number): void {
    if (!this.ctx || !this.musicGain || !this.noiseBuffer) return;

    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 2600;
    filter.Q.value = 1.1;

    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.0001, startTime);
    env.gain.linearRampToValueAtTime(peakGain, startTime + 0.003);
    env.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.028);

    noise.connect(filter);
    filter.connect(env);
    env.connect(this.musicGain);

    noise.start(startTime);
    noise.stop(startTime + 0.04);
  }

  public playSfx(name: SfxName): void {
    if (this.muted || !this.sfxEnabled || this.sfxVolume <= 0) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain) return;

    if (ctx.state === 'suspended') {
      void ctx.resume();
    }

    const now = ctx.currentTime;

    switch (name) {
      case 'click':
        this.tone(now, 880, 620, 0.045, 'square', 0.14);
        break;

      case 'buy':
        this.tone(now, 987.77, 987.77, 0.06, 'triangle', 0.24);
        this.tone(now + 0.06, 1318.51, 1318.51, 0.14, 'triangle', 0.26);
        break;

      case 'install':
        this.tone(now, 180, 110, 0.05, 'square', 0.2);
        this.tone(now + 0.06, 220, 440, 0.16, 'sawtooth', 0.15);
        break;

      case 'move':
        this.tone(now, 210, 95, 0.075, 'triangle', 0.26);
        break;

      case 'sell':
        this.playArpeggio(now, [523.25, 659.25, 783.99, 1046.5], 0.055, 'triangle', 0.24);
        break;

      case 'coin':
        this.tone(now, 987.77, 987.77, 0.05, 'square', 0.14);
        this.tone(now + 0.05, 1318.51, 1318.51, 0.1, 'square', 0.14);
        break;

      case 'power_on':
        this.tone(now, 140, 560, 0.26, 'sawtooth', 0.17);
        this.tone(now + 0.18, 560, 660, 0.12, 'triangle', 0.2);
        break;

      case 'power_off':
        this.tone(now, 420, 90, 0.28, 'sawtooth', 0.18);
        break;

      case 'overload':
        this.tone(now, 240, 160, 0.12, 'sawtooth', 0.24);
        this.tone(now + 0.14, 240, 140, 0.14, 'sawtooth', 0.24);
        this.tone(now + 0.3, 220, 110, 0.18, 'sawtooth', 0.22);
        break;

      case 'error':
        this.tone(now, 220, 200, 0.08, 'square', 0.17);
        this.tone(now + 0.1, 175, 155, 0.11, 'square', 0.17);
        break;

      case 'notification':
        this.tone(now, 659.25, 659.25, 0.09, 'sine', 0.22);
        this.tone(now + 0.09, 880, 880, 0.16, 'sine', 0.2);
        break;

      case 'eat':
        this.tone(now, 320, 180, 0.04, 'square', 0.14);
        this.tone(now + 0.05, 380, 210, 0.04, 'square', 0.14);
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
        this.playArpeggio(now, [523.25, 659.25, 783.99, 1046.5], 0.065, 'triangle', 0.24);
        break;

      case 'win_jackpot':
        this.playArpeggio(
          now,
          [523.25, 659.25, 783.99, 1046.5, 1318.51, 1567.98, 2093.0],
          0.06,
          'triangle',
          0.26
        );
        break;

      case 'lose':
        this.tone(now, 311.13, 233.08, 0.12, 'sawtooth', 0.15);
        this.tone(now + 0.12, 233.08, 155.56, 0.18, 'sawtooth', 0.16);
        break;

      case 'lose_bust':
        this.tone(now, 293.66, 207.65, 0.13, 'sawtooth', 0.16);
        this.tone(now + 0.13, 207.65, 130.81, 0.24, 'sawtooth', 0.18);
        break;

      case 'rig_boot':
        this.tone(now, 110, 440, 0.28, 'sawtooth', 0.14);
        this.tone(now + 0.22, 523.25, 659.25, 0.12, 'triangle', 0.16);
        break;

      case 'fan_hum':
        this.tone(now, 95, 115, 0.24, 'triangle', 0.08);
        break;

      case 'block_found':
        this.playArpeggio(now, [659.25, 880, 1174.66, 1318.51], 0.05, 'square', 0.15);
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
