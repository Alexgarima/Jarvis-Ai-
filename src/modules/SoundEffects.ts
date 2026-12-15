// Futuristic Web Audio Synthesizer for JARVIS HUD sound effects
class SoundEffects {
  private ctx: AudioContext | null = null;
  private enabled: boolean = true;
  private micSilent: boolean = false;
  private micTransitionMuteUntil: number = 0;

  constructor() {
    // AudioContext will be initialized on first user gesture
  }

  private initContext() {
    if (!this.ctx && typeof window !== 'undefined') {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  public setEnabled(val: boolean) {
    this.enabled = val;
  }

  public suppressTemporarily(durationMs: number = 950) {
    const safeMs = Math.max(150, Math.min(2500, durationMs));
    this.micTransitionMuteUntil = Math.max(this.micTransitionMuteUntil, Date.now() + safeMs);
  }

  public setMicActive(active: boolean) {
    this.micSilent = active;
    this.suppressTemporarily(active ? 1100 : 950);
    if (typeof window !== 'undefined') {
      (window as any).__JARVIS_MIC_ACTIVE__ = active;
    }
  }

  public isMicActive(): boolean {
    if (this.micSilent) return true;
    return typeof window !== 'undefined' && Boolean((window as any).__JARVIS_MIC_ACTIVE__);
  }

  public play(
    type:
      | 'activate'
      | 'listening'
      | 'speaking'
      | 'confirm'
      | 'click'
      | 'complete'
      | 'warning'
      | 'ringback'
      | 'hangup'
  ) {
    if (!this.enabled) return;
    if (type === 'listening') return;
    if (
      (this.isMicActive() || Date.now() < this.micTransitionMuteUntil) &&
      type !== 'ringback' &&
      type !== 'hangup'
    ) {
      return;
    }
    try {
      this.initContext();
      if (!this.ctx) return;
      const now = this.ctx.currentTime;

      switch (type) {
        case 'ringback': {
          // Standard telephony dual-frequency ringback tone (440Hz + 480Hz)
          [440, 480].forEach((freq) => {
            const osc = this.ctx!.createOscillator();
            const gain = this.ctx!.createGain();
            osc.type = 'sine';
            osc.frequency.setValueAtTime(freq, now);
            gain.gain.setValueAtTime(0.05, now);
            gain.gain.setValueAtTime(0.05, now + 0.65);
            gain.gain.exponentialRampToValueAtTime(0.001, now + 0.75);
            osc.connect(gain);
            gain.connect(this.ctx!.destination);
            osc.start(now);
            osc.stop(now + 0.78);
          });
          break;
        }

        case 'hangup': {
          // Telephony call-cut / disconnect descending triple tone
          [480, 380, 290].forEach((freq, idx) => {
            const osc = this.ctx!.createOscillator();
            const gain = this.ctx!.createGain();
            osc.type = 'triangle';
            const startAt = now + idx * 0.13;
            osc.frequency.setValueAtTime(freq, startAt);
            gain.gain.setValueAtTime(0.08, startAt);
            gain.gain.exponentialRampToValueAtTime(0.001, startAt + 0.11);
            osc.connect(gain);
            gain.connect(this.ctx!.destination);
            osc.start(startAt);
            osc.stop(startAt + 0.12);
          });
          break;
        }

        case 'activate': {
          // Double rising holographic chime
          const osc1 = this.ctx.createOscillator();
          const gain1 = this.ctx.createGain();
          osc1.type = 'sine';
          osc1.frequency.setValueAtTime(440, now);
          osc1.frequency.exponentialRampToValueAtTime(880, now + 0.12);
          gain1.gain.setValueAtTime(0.12, now);
          gain1.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
          osc1.connect(gain1);
          gain1.connect(this.ctx.destination);
          osc1.start(now);
          osc1.stop(now + 0.2);

          const osc2 = this.ctx.createOscillator();
          const gain2 = this.ctx.createGain();
          osc2.type = 'triangle';
          osc2.frequency.setValueAtTime(880, now + 0.1);
          osc2.frequency.exponentialRampToValueAtTime(1760, now + 0.26);
          gain2.gain.setValueAtTime(0.08, now + 0.1);
          gain2.gain.exponentialRampToValueAtTime(0.001, now + 0.32);
          osc2.connect(gain2);
          gain2.connect(this.ctx.destination);
          osc2.start(now + 0.1);
          osc2.stop(now + 0.35);
          break;
        }

        case 'speaking': {
          // Soft ambient pulse
          const osc = this.ctx.createOscillator();
          const gain = this.ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(320, now);
          osc.frequency.exponentialRampToValueAtTime(480, now + 0.09);
          gain.gain.setValueAtTime(0.04, now);
          gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
          osc.connect(gain);
          gain.connect(this.ctx.destination);
          osc.start(now);
          osc.stop(now + 0.11);
          break;
        }

        case 'confirm': {
          // Dual harmonic acceptance chord
          [523.25, 659.25, 783.99].forEach((freq, idx) => {
            const osc = this.ctx!.createOscillator();
            const gain = this.ctx!.createGain();
            osc.type = 'sine';
            osc.frequency.setValueAtTime(freq, now + idx * 0.04);
            gain.gain.setValueAtTime(0.06, now + idx * 0.04);
            gain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
            osc.connect(gain);
            gain.connect(this.ctx!.destination);
            osc.start(now + idx * 0.04);
            osc.stop(now + 0.35);
          });
          break;
        }

        case 'click': {
          // Cyber micro-click
          const osc = this.ctx.createOscillator();
          const gain = this.ctx.createGain();
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(1400, now);
          gain.gain.setValueAtTime(0.04, now);
          gain.gain.exponentialRampToValueAtTime(0.001, now + 0.03);
          osc.connect(gain);
          gain.connect(this.ctx.destination);
          osc.start(now);
          osc.stop(now + 0.04);
          break;
        }

        case 'complete': {
          // High-tech task completion flourish
          [880, 1174.66, 1318.51].forEach((freq, idx) => {
            const osc = this.ctx!.createOscillator();
            const gain = this.ctx!.createGain();
            osc.type = 'sine';
            osc.frequency.setValueAtTime(freq, now + idx * 0.07);
            gain.gain.setValueAtTime(0.08, now + idx * 0.07);
            gain.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
            osc.connect(gain);
            gain.connect(this.ctx!.destination);
            osc.start(now + idx * 0.07);
            osc.stop(now + 0.5);
          });
          break;
        }

        case 'warning': {
          // Futuristic alert tone
          const osc = this.ctx.createOscillator();
          const gain = this.ctx.createGain();
          osc.type = 'sawtooth';
          osc.frequency.setValueAtTime(300, now);
          osc.frequency.setValueAtTime(250, now + 0.08);
          gain.gain.setValueAtTime(0.06, now);
          gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
          osc.connect(gain);
          gain.connect(this.ctx.destination);
          osc.start(now);
          osc.stop(now + 0.22);
          break;
        }
      }
    } catch {
      // AudioContext policy safe catch
    }
  }
}

export const soundEffects = new SoundEffects();
