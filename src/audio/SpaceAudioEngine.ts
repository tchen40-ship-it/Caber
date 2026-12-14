/**
 * Procedural Web Audio space ambient synthesizer & celestial interaction SFX.
 * Produces continuous, beatless atmospheric pads and delicate harmonic chimes
 * with zero external audio dependencies.
 */
export class SpaceAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private ambientGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private reverbNode: ConvolverNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private droneNodes: AudioNode[] = [];
  private padTimerId: number | null = null;
  private disposed = false;

  private unlocked = false;
  private muted = false;
  private volume = 0.55;

  // Anti-repeat timestamps (ms) per sound type
  private lastPlayTimes: Record<string, number> = {};

  // Soft D-Lydian celestial frequencies (beatless, warm, consonant)
  private readonly padPool = [293.66, 329.63, 369.99, 440.0, 554.37, 659.25];
  private padStep = 0;

  constructor(initialVolume = 0.55, initialMuted = false) {
    this.volume = Math.max(0, Math.min(1, initialVolume));
    this.muted = initialMuted;
  }

  private ensureContext(): AudioContext | null {
    if (this.disposed) return null;
    if (this.ctx) return this.ctx;

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;

    const ctx = new AudioCtx();
    this.ctx = ctx;

    const master = ctx.createGain();
    master.gain.setValueAtTime(0.0001, ctx.currentTime);
    master.connect(ctx.destination);
    this.masterGain = master;

    const ambient = ctx.createGain();
    ambient.gain.setValueAtTime(0.0001, ctx.currentTime);
    ambient.connect(master);
    this.ambientGain = ambient;

    const sfx = ctx.createGain();
    sfx.gain.setValueAtTime(0.9, ctx.currentTime);
    sfx.connect(master);
    this.sfxGain = sfx;

    // Shared diffuse cosmic reverb impulse
    const reverb = ctx.createConvolver();
    reverb.buffer = this.createSpaceImpulse(ctx, 3.2, 2.4);
    const reverbWet = ctx.createGain();
    reverbWet.gain.setValueAtTime(0.45, ctx.currentTime);
    reverb.connect(reverbWet);
    reverbWet.connect(master);
    this.reverbNode = reverb;

    // Pre-generate soft noise buffer for airy texture and wind sweeps
    this.noiseBuffer = this.createNoiseBuffer(ctx, 3.0);

    return ctx;
  }

  private createSpaceImpulse(
    ctx: AudioContext,
    durationSec: number,
    decay: number,
  ): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * durationSec);
    const impulse = ctx.createBuffer(2, length, ctx.sampleRate);

    for (let ch = 0; ch < 2; ch++) {
      const data = impulse.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < length; i++) {
        const t = i / length;
        const env = Math.pow(1 - t, decay) * Math.min(1, i / (ctx.sampleRate * 0.04));
        const white = Math.random() * 2 - 1;
        // Gentle low-pass smoothing for warm dark-space tail
        lp = lp * 0.72 + white * 0.28;
        data[i] = lp * env;
      }
    }
    return impulse;
  }

  private createNoiseBuffer(ctx: AudioContext, durationSec: number): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * durationSec);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;

    // Pink-weighted noise for soft atmospheric texture
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99765 * b0 + white * 0.099046;
      b1 = 0.963 * b1 + white * 0.2965164;
      b2 = 0.57 * b2 + white * 1.0526913;
      data[i] = (b0 + b1 + b2 + white * 0.1848) * 0.12;
    }
    return buffer;
  }

  private startContinuousAmbient(ctx: AudioContext) {
    if (this.droneNodes.length > 0 || !this.ambientGain || !this.reverbNode) return;

    const now = ctx.currentTime;

    // Warm low-pass filter slowly modulated by solar-wind LFO
    const padFilter = ctx.createBiquadFilter();
    padFilter.type = 'lowpass';
    padFilter.frequency.setValueAtTime(320, now);
    padFilter.Q.setValueAtTime(0.6, now);

    const filterLfo = ctx.createOscillator();
    filterLfo.type = 'sine';
    filterLfo.frequency.setValueAtTime(0.037, now);
    const filterLfoGain = ctx.createGain();
    filterLfoGain.gain.setValueAtTime(85, now);
    filterLfo.connect(filterLfoGain);
    filterLfoGain.connect(padFilter.frequency);
    filterLfo.start(now);

    padFilter.connect(this.ambientGain);
    padFilter.connect(this.reverbNode);

    this.droneNodes.push(padFilter, filterLfo, filterLfoGain);

    // Subtle open-fifth warm space drone voices
    const voices: Array<{ freq: number; detune: number; gain: number; type: OscillatorType }> = [
      { freq: 73.42, detune: -3, gain: 0.12, type: 'sine' },     // D2 sub warmth
      { freq: 110.0, detune: 2, gain: 0.085, type: 'sine' },     // A2 open fifth
      { freq: 146.83, detune: -4, gain: 0.06, type: 'triangle' },// D3 soft body
      { freq: 220.0, detune: 5, gain: 0.045, type: 'sine' },     // A3 upper fifth
      { freq: 293.66, detune: -6, gain: 0.028, type: 'sine' },   // D4 airy shimmer
    ];

    voices.forEach((v, idx) => {
      const osc = ctx.createOscillator();
      osc.type = v.type;
      osc.frequency.setValueAtTime(v.freq, now);
      osc.detune.setValueAtTime(v.detune, now);

      // Slow organic breathing LFO per voice
      const ampLfo = ctx.createOscillator();
      ampLfo.type = 'sine';
      ampLfo.frequency.setValueAtTime(0.025 + idx * 0.011, now);
      const ampLfoGain = ctx.createGain();
      ampLfoGain.gain.setValueAtTime(v.gain * 0.3, now);

      const voiceGain = ctx.createGain();
      voiceGain.gain.setValueAtTime(v.gain, now);

      ampLfo.connect(ampLfoGain);
      ampLfoGain.connect(voiceGain.gain);
      osc.connect(voiceGain);
      voiceGain.connect(padFilter);

      osc.start(now);
      ampLfo.start(now);
      this.droneNodes.push(osc, ampLfo, ampLfoGain, voiceGain);
    });

    // Very soft continuous cosmic air floor
    if (this.noiseBuffer) {
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      noise.loop = true;

      const airFilter = ctx.createBiquadFilter();
      airFilter.type = 'bandpass';
      airFilter.frequency.setValueAtTime(420, now);
      airFilter.Q.setValueAtTime(0.85, now);

      const airGain = ctx.createGain();
      airGain.gain.setValueAtTime(0.032, now);

      noise.connect(airFilter);
      airFilter.connect(airGain);
      airGain.connect(this.ambientGain);
      noise.start(now);

      this.droneNodes.push(noise, airFilter, airGain);
    }

    // Gentle, beatless drifting harmonic swells every few seconds
    this.schedulePadNote();
    this.padTimerId = window.setInterval(() => {
      this.schedulePadNote();
    }, 4600);
  }

  private schedulePadNote() {
    if (!this.ctx || !this.ambientGain || !this.reverbNode || this.muted || this.disposed) {
      return;
    }
    if (this.ctx.state !== 'running') return;

    const now = this.ctx.currentTime;
    const freq = this.padPool[(this.padStep * 2 + (this.padStep % 3)) % this.padPool.length];
    this.padStep += 1;

    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, now);

    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(0.032, now + 2.4);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 7.6);

    osc.connect(env);
    env.connect(this.ambientGain);
    env.connect(this.reverbNode);

    osc.start(now);
    osc.stop(now + 7.8);
  }

  /**
   * Unlocks the Web Audio context after a user interaction and fades in the ambient bed.
   */
  public async unlockAndStart(): Promise<void> {
    if (this.disposed) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    if (ctx.state === 'suspended') {
      try {
        await ctx.resume();
      } catch {
        return;
      }
    }

    this.unlocked = true;
    this.startContinuousAmbient(ctx);
    this.applyOutputLevels(1.4);
  }

  private applyOutputLevels(fadeSec = 0.5) {
    if (!this.ctx || !this.masterGain || !this.ambientGain) return;
    const now = this.ctx.currentTime;
    const targetMaster = this.muted ? 0.0001 : Math.max(0.0001, this.volume);
    const targetAmbient = this.muted ? 0.0001 : 0.28; // Subtle low background bed

    this.masterGain.gain.cancelScheduledValues(now);
    this.masterGain.gain.setTargetAtTime(targetMaster, now, Math.max(0.06, fadeSec * 0.3));

    this.ambientGain.gain.cancelScheduledValues(now);
    this.ambientGain.gain.setTargetAtTime(targetAmbient, now, Math.max(0.08, fadeSec * 0.4));
  }

  public setVolume(nextVolume: number) {
    this.volume = Math.max(0, Math.min(1, nextVolume));
    if (this.unlocked) {
      this.applyOutputLevels(0.18);
    }
  }

  public setMuted(nextMuted: boolean) {
    this.muted = nextMuted;
    if (this.unlocked) {
      this.applyOutputLevels(nextMuted ? 0.45 : 0.7);
    }
  }

  public isUnlocked(): boolean {
    return this.unlocked;
  }

  private canTrigger(key: string, cooldownMs: number): boolean {
    if (!this.unlocked || this.muted || this.disposed) return false;
    if (!this.ctx || this.ctx.state !== 'running') return false;

    const nowMs = performance.now();
    const prev = this.lastPlayTimes[key] ?? 0;
    if (nowMs - prev < cooldownMs) return false;
    this.lastPlayTimes[key] = nowMs;
    return true;
  }

  /**
   * Open palm: soft airy spreading sound as particles disperse into starfield.
   */
  public playScatter() {
    if (!this.canTrigger('scatter', 750)) return;
    const ctx = this.ctx!;
    if (!this.sfxGain || !this.reverbNode) return;

    const now = ctx.currentTime;

    if (this.noiseBuffer) {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.Q.setValueAtTime(1.1, now);
      filter.frequency.setValueAtTime(260, now);
      filter.frequency.exponentialRampToValueAtTime(1350, now + 0.42);
      filter.frequency.exponentialRampToValueAtTime(520, now + 1.05);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(0.14, now + 0.16);
      env.gain.exponentialRampToValueAtTime(0.0001, now + 1.1);

      src.connect(filter);
      filter.connect(env);
      env.connect(this.sfxGain);
      env.connect(this.reverbNode);

      src.start(now);
      src.stop(now + 1.15);
    }

    // Soft rising star droplets
    const notes = [329.63, 440.0, 587.33];
    notes.forEach((freq, i) => {
      const t = now + i * 0.06;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);
      osc.frequency.exponentialRampToValueAtTime(freq * 1.04, t + 0.6);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(0.045, t + 0.04);
      env.gain.exponentialRampToValueAtTime(0.0001, t + 0.75);

      osc.connect(env);
      env.connect(this.sfxGain!);
      env.connect(this.reverbNode!);

      osc.start(t);
      osc.stop(t + 0.8);
    });
  }

  /**
   * Closed fist: gentle converging inward sound as stars gather into a constellation.
   */
  public playGather() {
    if (!this.canTrigger('gather', 750)) return;
    const ctx = this.ctx!;
    if (!this.sfxGain || !this.reverbNode) return;

    const now = ctx.currentTime;

    if (this.noiseBuffer) {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.Q.setValueAtTime(1.3, now);
      filter.frequency.setValueAtTime(1150, now);
      filter.frequency.exponentialRampToValueAtTime(210, now + 0.85);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(0.12, now + 0.14);
      env.gain.exponentialRampToValueAtTime(0.0001, now + 0.95);

      src.connect(filter);
      filter.connect(env);
      env.connect(this.sfxGain);
      env.connect(this.reverbNode);

      src.start(now);
      src.stop(now + 1.0);
    }

    // Gentle inward warm harmonic glide
    const notes = [440.0, 293.66];
    notes.forEach((freq, i) => {
      const t = now + i * 0.08;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq * 1.08, t);
      osc.frequency.exponentialRampToValueAtTime(freq, t + 0.75);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(0.055, t + 0.12);
      env.gain.exponentialRampToValueAtTime(0.0001, t + 0.9);

      osc.connect(env);
      env.connect(this.sfxGain!);
      env.connect(this.reverbNode!);

      osc.start(t);
      osc.stop(t + 0.95);
    });
  }

  /**
   * Constellation revealed: soft, warm lower/mid-range ambient synth swell
   * that gradually blooms and dissolves into the space background music.
   */
  public playConstellationReveal() {
    if (!this.canTrigger('reveal', 1100)) return;
    const ctx = this.ctx!;
    if (!this.sfxGain || !this.reverbNode) return;

    const now = ctx.currentTime;

    // Warm low-pass filter so voices stay velvety and free of metallic highs
    const padFilter = ctx.createBiquadFilter();
    padFilter.type = 'lowpass';
    padFilter.Q.setValueAtTime(0.65, now);
    padFilter.frequency.setValueAtTime(260, now);
    padFilter.frequency.linearRampToValueAtTime(520, now + 0.95);
    padFilter.frequency.exponentialRampToValueAtTime(220, now + 4.1);

    // Favor spacious reverb over dry path so the swell dissolves smoothly
    const dryGain = ctx.createGain();
    dryGain.gain.setValueAtTime(0.45, now);
    const wetGain = ctx.createGain();
    wetGain.gain.setValueAtTime(1.05, now);

    padFilter.connect(dryGain);
    padFilter.connect(wetGain);
    dryGain.connect(this.sfxGain);
    wetGain.connect(this.reverbNode);

    // Calm, mysterious lower & mid-range voices aligned with the D-Lydian drone
    const voices: Array<{
      freq: number;
      detune: number;
      delay: number;
      peak: number;
      type: OscillatorType;
    }> = [
      { freq: 146.83, detune: -3, delay: 0.0, peak: 0.032, type: 'sine' },      // D3 warm root
      { freq: 220.0, detune: 3, delay: 0.14, peak: 0.026, type: 'triangle' },   // A3 soft fifth
      { freq: 329.63, detune: -4, delay: 0.28, peak: 0.02, type: 'sine' },      // E4 calm ninth
      { freq: 369.99, detune: 4, delay: 0.42, peak: 0.015, type: 'sine' },      // F#4 subtle color
    ];

    voices.forEach((v) => {
      const start = now + v.delay;
      const osc = ctx.createOscillator();
      osc.type = v.type;
      osc.frequency.setValueAtTime(v.freq, start);
      osc.detune.setValueAtTime(v.detune, start);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, start);
      // Gentle gradual fade-in, then slow dissolve into the ambient drone
      env.gain.linearRampToValueAtTime(v.peak, start + 0.72);
      env.gain.exponentialRampToValueAtTime(0.0001, start + 3.85);

      osc.connect(env);
      env.connect(padFilter);

      osc.start(start);
      osc.stop(start + 3.95);
    });
  }

  /**
   * Thumbs up: subtle celestial state/constellation transition tone.
   */
  public playTransition() {
    if (!this.canTrigger('transition', 750)) return;
    const ctx = this.ctx!;
    if (!this.sfxGain || !this.reverbNode) return;

    const now = ctx.currentTime;
    const pair = [493.88, 739.99]; // B4 -> F#5

    pair.forEach((freq, idx) => {
      const t = now + idx * 0.07;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(0.05, t + 0.02);
      env.gain.exponentialRampToValueAtTime(0.0001, t + 0.55);

      osc.connect(env);
      env.connect(this.sfxGain!);
      env.connect(this.reverbNode!);

      osc.start(t);
      osc.stop(t + 0.6);
    });
  }

  public dispose() {
    this.disposed = true;
    if (this.padTimerId !== null) {
      window.clearInterval(this.padTimerId);
      this.padTimerId = null;
    }

    for (const node of this.droneNodes) {
      try {
        if ('stop' in node && typeof (node as OscillatorNode).stop === 'function') {
          (node as OscillatorNode).stop();
        }
        node.disconnect();
      } catch {
        // Ignore already-stopped nodes
      }
    }
    this.droneNodes = [];

    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
