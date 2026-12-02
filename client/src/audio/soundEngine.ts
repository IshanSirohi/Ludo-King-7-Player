export type SoundEffectName =
  | 'diceRoll'
  | 'tokenHop'
  | 'rolledSix'
  | 'safeStar'
  | 'capture'
  | 'homeReached'
  | 'threeSixes'
  | 'turnAlert'
  | 'emojiPop'
  | 'winner'
  | 'uiClick';

const ROYAL_LOOP_NOTES = [261.63, 329.63, 392.0, 493.88, 392.0, 329.63, 293.66, 392.0];

class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private soundEnabled = true;
  private musicEnabled = false;
  private musicTimer: ReturnType<typeof setInterval> | null = null;
  private musicStep = 0;
  private unlockListenersBound = false;
  private hasUserGesture = false;
  private lastPlayedAt = new Map<SoundEffectName, number>();

  private canFire(name: SoundEffectName, cooldownMs = 90): boolean {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const prev = this.lastPlayedAt.get(name) ?? -Infinity;
    if (now - prev < cooldownMs) return false;
    this.lastPlayedAt.set(name, now);
    return true;
  }

  constructor() {
    this.bindAutoUnlock();
  }

  private isGestureUnlocked(): boolean {
    if (this.hasUserGesture) return true;
    return typeof navigator !== 'undefined' && Boolean(navigator.userActivation?.hasBeenActive);
  }

  private bindAutoUnlock(): void {
    if (this.unlockListenersBound || typeof window === 'undefined') return;
    this.unlockListenersBound = true;

    const handleFirstGesture = () => {
      this.hasUserGesture = true;
      void this.unlock().then(() => {
        if (this.ctx?.state === 'running') {
          window.removeEventListener('pointerdown', handleFirstGesture, true);
          window.removeEventListener('keydown', handleFirstGesture, true);
          window.removeEventListener('touchstart', handleFirstGesture, true);
        }
      });
    };

    window.addEventListener('pointerdown', handleFirstGesture, { capture: true, passive: true });
    window.addEventListener('keydown', handleFirstGesture, { capture: true, passive: true });
    window.addEventListener('touchstart', handleFirstGesture, { capture: true, passive: true });
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined' || !this.isGestureUnlocked()) return null;
    if (!this.ctx) {
      const Ctor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return null;
      try {
        this.ctx = new Ctor();
        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = 0.72;
        this.masterGain.connect(this.ctx.destination);

        this.musicGain = this.ctx.createGain();
        this.musicGain.gain.value = this.musicEnabled ? 0.14 : 0;
        this.musicGain.connect(this.ctx.destination);
      } catch {
        return null;
      }
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => undefined);
    }
    return this.ctx;
  }

  async unlock(): Promise<void> {
    if (!this.isGestureUnlocked()) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      try {
        await ctx.resume();
      } catch {
        // Ignore autoplay rejection before gesture
      }
    }
    if (this.musicEnabled && !this.musicTimer) {
      this.startMusicLoop();
    }
  }

  isSoundEnabled(): boolean {
    return this.soundEnabled;
  }

  setSoundEnabled(enabled: boolean): void {
    this.soundEnabled = enabled;
    if (enabled && this.isGestureUnlocked()) {
      void this.unlock();
    }
  }

  isMusicEnabled(): boolean {
    return this.musicEnabled;
  }

  setMusicEnabled(enabled: boolean): void {
    this.musicEnabled = enabled;
    const ctx = enabled ? this.ensureContext() : this.ctx;
    if (ctx && this.musicGain) {
      this.musicGain.gain.setTargetAtTime(enabled ? 0.14 : 0, ctx.currentTime, 0.08);
    }
    if (enabled) {
      if (ctx) this.startMusicLoop();
    } else {
      this.stopMusicLoop();
    }
  }

  private startMusicLoop(): void {
    if (typeof window === 'undefined' || this.musicTimer) return;
    const tick = () => {
      if (!this.musicEnabled) return;
      const ctx = this.ensureContext();
      if (!ctx || !this.musicGain || ctx.state !== 'running') return;

      const freq = ROYAL_LOOP_NOTES[this.musicStep % ROYAL_LOOP_NOTES.length];
      this.musicStep++;
      const now = ctx.currentTime;

      const osc = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const env = ctx.createGain();

      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now);

      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(900, now);

      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(0.08, now + 0.08);
      env.gain.exponentialRampToValueAtTime(0.0001, now + 1.05);

      osc.connect(filter);
      filter.connect(env);
      env.connect(this.musicGain);

      osc.start(now);
      osc.stop(now + 1.1);
    };

    tick();
    this.musicTimer = setInterval(tick, 950);
  }

  private stopMusicLoop(): void {
    if (this.musicTimer) {
      clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
  }

  private playTone(
    freq: number,
    duration: number,
    options: {
      type?: OscillatorType;
      endFreq?: number;
      gain?: number;
      delay?: number;
      attack?: number;
      filterFreq?: number;
    } = {},
  ): void {
    if (!this.soundEnabled) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;

    const {
      type = 'sine',
      endFreq,
      gain = 0.22,
      delay = 0,
      attack = 0.006,
      filterFreq,
    } = options;

    const start = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const env = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);
    if (endFreq !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), start + duration);
    }

    env.gain.setValueAtTime(0.0001, start);
    env.gain.linearRampToValueAtTime(gain, start + attack);
    env.gain.exponentialRampToValueAtTime(0.0001, start + duration);

    if (filterFreq) {
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(filterFreq, start);
      osc.connect(filter);
      filter.connect(env);
    } else {
      osc.connect(env);
    }

    env.connect(this.masterGain);
    osc.start(start);
    osc.stop(start + duration + 0.02);
  }

  private playNoiseBurst(
    duration: number,
    options: {
      delay?: number;
      gain?: number;
      bandpassHz?: number;
      q?: number;
    } = {},
  ): void {
    if (!this.soundEnabled) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;

    const { delay = 0, gain = 0.16, bandpassHz = 1800, q = 2.2 } = options;
    const start = ctx.currentTime + delay;
    const sampleCount = Math.max(1, Math.floor(ctx.sampleRate * duration));
    const buffer = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < sampleCount; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / sampleCount);
    }

    const src = ctx.createBufferSource();
    src.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(bandpassHz, start);
    filter.Q.setValueAtTime(q, start);

    const env = ctx.createGain();
    env.gain.setValueAtTime(gain, start);
    env.gain.exponentialRampToValueAtTime(0.0001, start + duration);

    src.connect(filter);
    filter.connect(env);
    env.connect(this.masterGain);
    src.start(start);
  }

  /** Percussive multi-click wooden/plastic dice rattle */
  diceRoll = (): void => {
    if (!this.soundEnabled || !this.canFire('diceRoll', 120)) return;
    const offsets = [0, 0.045, 0.095, 0.15, 0.21, 0.275];
    offsets.forEach((delay, idx) => {
      const pitch = 380 + ((idx * 73) % 190);
      this.playNoiseBurst(0.032, {
        delay,
        gain: idx === offsets.length - 1 ? 0.24 : 0.14,
        bandpassHz: 1500 + idx * 180,
        q: 2.5,
      });
      this.playTone(pitch, 0.035, {
        type: 'triangle',
        endFreq: pitch * 0.55,
        gain: 0.13,
        delay,
        attack: 0.002,
      });
    });
  };

  /** Warm wooden "tok" per tile hop */
  tokenHop = (stepIndex = 0): void => {
    if (!this.soundEnabled) return;
    const stepBoost = Math.min(stepIndex, 6) * 18;
    this.playTone(430 + stepBoost, 0.072, {
      type: 'triangle',
      endFreq: 190 + stepBoost * 0.4,
      gain: 0.24,
      attack: 0.003,
      filterFreq: 1600,
    });
    this.playNoiseBurst(0.018, {
      gain: 0.08,
      bandpassHz: 2100,
      q: 3,
    });
  };

  /** Bright ascending golden chime on rolling a 6 */
  rolledSix = (): void => {
    if (!this.soundEnabled) return;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, idx) => {
      this.playTone(freq, 0.18, {
        type: 'triangle',
        gain: 0.2,
        delay: idx * 0.055,
        attack: 0.005,
      });
      this.playTone(freq * 2, 0.14, {
        type: 'sine',
        gain: 0.07,
        delay: idx * 0.055,
        attack: 0.005,
      });
    });
  };

  /** Crystal shimmer on landing on a safe star */
  safeStar = (): void => {
    if (!this.soundEnabled) return;
    const freqs = [880, 1174.66, 1567.98];
    freqs.forEach((freq, idx) => {
      this.playTone(freq, 0.26, {
        type: 'sine',
        gain: 0.12,
        delay: idx * 0.04,
        attack: 0.006,
      });
    });
  };

  /** Dramatic slam + downward sweep on token capture */
  capture = (): void => {
    if (!this.soundEnabled || !this.canFire('capture', 120)) return;
    this.playTone(170, 0.22, {
      type: 'sawtooth',
      endFreq: 48,
      gain: 0.34,
      attack: 0.003,
      filterFreq: 950,
    });
    this.playTone(540, 0.28, {
      type: 'triangle',
      endFreq: 130,
      gain: 0.24,
      delay: 0.03,
      attack: 0.004,
    });
    this.playNoiseBurst(0.11, {
      gain: 0.28,
      bandpassHz: 900,
      q: 1.2,
    });
  };

  /** Celebratory arpeggio fanfare when a token reaches Home */
  homeReached = (): void => {
    if (!this.soundEnabled) return;
    const notes = [392.0, 493.88, 587.33, 783.99, 987.77];
    notes.forEach((freq, idx) => {
      this.playTone(freq, 0.24, {
        type: 'triangle',
        gain: 0.21,
        delay: idx * 0.065,
        attack: 0.006,
      });
    });
  };

  /** Low buzz alert on 3 consecutive sixes forfeit */
  threeSixes = (): void => {
    if (!this.soundEnabled) return;
    [0, 0.14].forEach((delay, idx) => {
      this.playTone(idx === 0 ? 185 : 145, 0.12, {
        type: 'sawtooth',
        endFreq: 110,
        gain: 0.2,
        delay,
        attack: 0.006,
        filterFreq: 680,
      });
    });
  };

  /** Gentle crisp bell ping for human turn start */
  turnAlert = (): void => {
    if (!this.soundEnabled) return;
    this.playTone(880, 0.18, {
      type: 'sine',
      gain: 0.14,
      attack: 0.004,
    });
    this.playTone(1318.51, 0.22, {
      type: 'sine',
      gain: 0.11,
      delay: 0.05,
      attack: 0.004,
    });
  };

  /** Playful bubble pop for emoji/quick chat */
  emojiPop = (): void => {
    if (!this.soundEnabled) return;
    this.playTone(340, 0.08, {
      type: 'sine',
      endFreq: 760,
      gain: 0.18,
      attack: 0.003,
    });
  };

  /** Royal victory fanfare */
  winner = (): void => {
    if (!this.soundEnabled) return;
    const sequence = [
      { freq: 523.25, delay: 0, dur: 0.16 },
      { freq: 659.25, delay: 0.11, dur: 0.16 },
      { freq: 783.99, delay: 0.22, dur: 0.16 },
      { freq: 1046.5, delay: 0.34, dur: 0.45 },
      { freq: 783.99, delay: 0.48, dur: 0.16 },
      { freq: 1046.5, delay: 0.62, dur: 0.55 },
    ];
    sequence.forEach(({ freq, delay, dur }) => {
      this.playTone(freq, dur, {
        type: 'triangle',
        gain: 0.24,
        delay,
        attack: 0.008,
      });
      this.playTone(freq * 0.5, dur, {
        type: 'sine',
        gain: 0.12,
        delay,
        attack: 0.008,
      });
    });
  };

  /** Tactile wooden/gold button click */
  uiClick = (): void => {
    if (!this.soundEnabled) return;
    this.playTone(640, 0.032, {
      type: 'triangle',
      endFreq: 280,
      gain: 0.14,
      attack: 0.002,
    });
  };

  play(name: SoundEffectName): void {
    this[name]();
  }

  close(): void {
    this.stopMusicLoop();
    if (this.ctx) {
      const ctx = this.ctx;
      this.ctx = null;
      this.masterGain = null;
      this.musicGain = null;
      void ctx.close().catch(() => undefined);
    }
  }
}

export const soundEngine = new SoundEngine();
export type { SoundEngine };
