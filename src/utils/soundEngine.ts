import { SoundConfig, SoundPreset } from '@shared/types';

class SoundEngine {
  private audioCtx: AudioContext | null = null;

  private getContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return null;
    if (!this.audioCtx) {
      this.audioCtx = new Ctx();
    }
    if (this.audioCtx.state === 'suspended') {
      void this.audioCtx.resume();
    }
    return this.audioCtx;
  }

  async play(config: SoundConfig, overridePreset?: SoundPreset): Promise<void> {
    if (!config.enabled && !overridePreset) return;
    const preset = overridePreset ?? config.preset;
    const volume = Math.min(1, Math.max(0.05, config.volume ?? 0.75));
    const repeats = Math.min(3, Math.max(1, config.repeatCount ?? 1));

    if (preset === 'custom' && config.customAudioDataUrl) {
      for (let i = 0; i < repeats; i++) {
        await this.playCustomDataUrl(config.customAudioDataUrl, volume);
      }
      return;
    }

    const ctx = this.getContext();
    if (!ctx) return;

    for (let i = 0; i < repeats; i++) {
      this.playSynthesized(ctx, preset === 'custom' ? 'sonar' : preset, volume, i * 0.65);
    }
  }

  private playCustomDataUrl(dataUrl: string, volume: number): Promise<void> {
    return new Promise((resolve) => {
      try {
        const audio = new Audio(dataUrl);
        audio.volume = volume;
        audio.onended = () => resolve();
        audio.onerror = () => resolve();
        void audio.play().catch(() => resolve());
      } catch {
        resolve();
      }
    });
  }

  private playSynthesized(
    ctx: AudioContext,
    preset: Exclude<SoundPreset, 'custom'>,
    volume: number,
    delayOffset: number,
  ): void {
    const start = ctx.currentTime + 0.02 + delayOffset;

    const tone = (
      freqStart: number,
      freqEnd: number,
      offsetSec: number,
      durationSec: number,
      type: OscillatorType = 'sine',
      gainMult = 1,
    ) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freqStart, start + offsetSec);
      if (freqEnd !== freqStart) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), start + offsetSec + durationSec);
      }

      gain.gain.setValueAtTime(0.0001, start + offsetSec);
      gain.gain.linearRampToValueAtTime(volume * 0.35 * gainMult, start + offsetSec + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + offsetSec + durationSec);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start + offsetSec);
      osc.stop(start + offsetSec + durationSec + 0.02);
    };

    switch (preset) {
      case 'sonar':
        tone(880, 660, 0, 0.28, 'sine', 1);
        tone(1320, 880, 0.16, 0.36, 'sine', 0.7);
        break;
      case 'chime':
        tone(523.25, 523.25, 0, 0.22, 'triangle', 0.9);
        tone(659.25, 659.25, 0.12, 0.24, 'triangle', 0.9);
        tone(783.99, 783.99, 0.24, 0.35, 'triangle', 1);
        break;
      case 'pulse':
        tone(740, 740, 0, 0.11, 'square', 0.55);
        tone(740, 740, 0.16, 0.11, 'square', 0.55);
        tone(987, 987, 0.32, 0.18, 'square', 0.65);
        break;
      case 'siren':
        tone(520, 960, 0, 0.25, 'sawtooth', 0.55);
        tone(960, 520, 0.25, 0.28, 'sawtooth', 0.55);
        break;
      case 'subtle':
        tone(620, 580, 0, 0.2, 'sine', 0.5);
        break;
    }
  }
}

export const soundEngine = new SoundEngine();
