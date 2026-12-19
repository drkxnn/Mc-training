import type { AudioCueType, AudioSettings } from '../types';

export interface PlayCueOptions {
  volumeScale?: number;
  delaySec?: number;
}

const DEFAULT_SETTINGS: AudioSettings = {
  enabled: true,
  masterVolume: 0.6,
  metronomeEnabled: true,
  feedbackEnabled: true,
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private settings: AudioSettings = { ...DEFAULT_SETTINGS };

  public setSettings(settings: AudioSettings): void {
    this.settings = {
      enabled: settings.enabled,
      masterVolume: clamp(settings.masterVolume, 0, 1),
      metronomeEnabled: settings.metronomeEnabled,
      feedbackEnabled: settings.feedbackEnabled,
    };
  }

  public getSettings(): AudioSettings {
    return { ...this.settings };
  }

  public getState(): AudioContextState | 'uninitialized' | 'unsupported' {
    if (typeof window === 'undefined') {
      return 'unsupported';
    }
    if (!this.getAudioContextConstructor()) {
      return 'unsupported';
    }
    return this.ctx ? this.ctx.state : 'uninitialized';
  }

  public getCurrentTime(): number {
    return this.ctx ? this.ctx.currentTime : 0;
  }

  public async unlock(): Promise<boolean> {
    const ctx = this.ensureContext();
    if (!ctx) return false;
    if (ctx.state === 'suspended') {
      try {
        await ctx.resume();
      } catch {
        return false;
      }
    }
    return ctx.state === 'running';
  }

  public playTick(delaySec = 0) {
    return this.play('tick', { delaySec });
  }

  public play(cue: AudioCueType, options: PlayCueOptions = {}): boolean {
    if (!this.isCueAllowed(cue)) {
      return false;
    }

    const ctx = this.ensureContext();
    if (!ctx) {
      return false;
    }

    if (ctx.state === 'suspended') {
      void ctx.resume();
    }

    const delaySec = Math.max(0, options.delaySec ?? 0);
    const startTime = ctx.currentTime + delaySec;
    const gainLevel = clamp(this.settings.masterVolume * (options.volumeScale ?? 1), 0, 1);

    if (gainLevel <= 0.001) {
      return false;
    }

    this.synthesizeCue(ctx, cue, startTime, gainLevel);
    return true;
  }

  public scheduleMetronomeBeat(atContextTime: number, isAccent = false): boolean {
    const cue: AudioCueType = isAccent ? 'accent' : 'tick';
    if (!this.isCueAllowed(cue)) {
      return false;
    }
    const ctx = this.ensureContext();
    if (!ctx) return false;

    const startTime = Math.max(ctx.currentTime, atContextTime);
    const gainLevel = clamp(this.settings.masterVolume, 0, 1);
    if (gainLevel <= 0.001) return false;

    this.synthesizeCue(ctx, cue, startTime, gainLevel);
    return true;
  }

  private isCueAllowed(cue: AudioCueType): boolean {
    if (!this.settings.enabled || this.settings.masterVolume <= 0.001) {
      return false;
    }
    if (cue === 'tick' || cue === 'accent') {
      return this.settings.metronomeEnabled;
    }
    return this.settings.feedbackEnabled;
  }

  private getAudioContextConstructor(): typeof AudioContext | null {
    if (typeof window === 'undefined') return null;
    const w = window as unknown as {
      AudioContext?: typeof AudioContext;
      webkitAudioContext?: typeof AudioContext;
    };
    return w.AudioContext ?? w.webkitAudioContext ?? null;
  }

  private ensureContext(): AudioContext | null {
    if (this.ctx) return this.ctx;
    const Ctor = this.getAudioContextConstructor();
    if (!Ctor) return null;
    this.ctx = new Ctor();
    return this.ctx;
  }

  private scheduleTone(
    ctx: AudioContext,
    params: {
      type: OscillatorType;
      freqStart: number;
      freqEnd?: number;
      startTime: number;
      durationSec: number;
      peakGain: number;
    },
  ): void {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = params.type;
    osc.frequency.setValueAtTime(params.freqStart, params.startTime);
    if (params.freqEnd !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(
        Math.max(20, params.freqEnd),
        params.startTime + params.durationSec,
      );
    }

    const attack = Math.min(0.004, params.durationSec * 0.25);
    gain.gain.setValueAtTime(0.0001, params.startTime);
    gain.gain.linearRampToValueAtTime(params.peakGain, params.startTime + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, params.startTime + params.durationSec);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(params.startTime);
    osc.stop(params.startTime + params.durationSec + 0.01);
  }

  private synthesizeCue(
    ctx: AudioContext,
    cue: AudioCueType,
    startTime: number,
    gainLevel: number,
  ): void {
    switch (cue) {
      case 'tick':
        this.scheduleTone(ctx, {
          type: 'triangle',
          freqStart: 880,
          freqEnd: 660,
          startTime,
          durationSec: 0.035,
          peakGain: gainLevel * 0.55,
        });
        break;

      case 'accent':
        this.scheduleTone(ctx, {
          type: 'triangle',
          freqStart: 1320,
          freqEnd: 990,
          startTime,
          durationSec: 0.045,
          peakGain: gainLevel * 0.75,
        });
        break;

      case 'hit':
        this.scheduleTone(ctx, {
          type: 'sine',
          freqStart: 740,
          freqEnd: 1110,
          startTime,
          durationSec: 0.08,
          peakGain: gainLevel * 0.6,
        });
        break;

      case 'miss':
        this.scheduleTone(ctx, {
          type: 'sawtooth',
          freqStart: 180,
          freqEnd: 120,
          startTime,
          durationSec: 0.13,
          peakGain: gainLevel * 0.35,
        });
        break;

      case 'countdown':
        this.scheduleTone(ctx, {
          type: 'sine',
          freqStart: 520,
          startTime,
          durationSec: 0.07,
          peakGain: gainLevel * 0.5,
        });
        break;

      case 'start':
        this.scheduleTone(ctx, {
          type: 'sine',
          freqStart: 523.25,
          startTime,
          durationSec: 0.07,
          peakGain: gainLevel * 0.55,
        });
        this.scheduleTone(ctx, {
          type: 'sine',
          freqStart: 783.99,
          startTime: startTime + 0.075,
          durationSec: 0.11,
          peakGain: gainLevel * 0.65,
        });
        break;

      case 'end':
        this.scheduleTone(ctx, {
          type: 'sine',
          freqStart: 659.25,
          startTime,
          durationSec: 0.08,
          peakGain: gainLevel * 0.55,
        });
        this.scheduleTone(ctx, {
          type: 'sine',
          freqStart: 440,
          startTime: startTime + 0.085,
          durationSec: 0.14,
          peakGain: gainLevel * 0.55,
        });
        break;
    }
  }
}

export const soundEngine = new SoundEngine();
