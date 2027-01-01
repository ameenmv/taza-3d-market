/**
 * Zero-dependency Web Audio API Procedural Supermarket Sound Engine
 * Synthesizes 10 tactile supermarket foley & ambient sounds with 0 KB external audio assets.
 */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private ambientGain: GainNode | null = null;
  private whiteNoiseBuf: AudioBuffer | null = null;
  private pinkNoiseBuf: AudioBuffer | null = null;

  private hvacNodes: AudioNode[] = [];
  private conveyorOscs: OscillatorNode[] = [];
  private conveyorNoise: AudioBufferSourceNode | null = null;
  private conveyorGain: GainNode | null = null;

  private muted = false;
  private lastHoverAt = 0;
  private footstepSide = 0;

  public unlock(): void {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();

      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.ratio.value = 4;
      comp.attack.value = 0.005;
      comp.release.value = 0.12;

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0.0001 : 0.85;

      this.sfxGain = this.ctx.createGain();
      this.sfxGain.gain.value = 0.78;

      this.ambientGain = this.ctx.createGain();
      this.ambientGain.gain.value = 0.0001;

      this.sfxGain.connect(comp);
      this.ambientGain.connect(comp);
      comp.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);

      this.buildNoiseBuffers();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  private buildNoiseBuffers(): void {
    if (!this.ctx) return;
    const len = this.ctx.sampleRate * 2;

    const wBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const wData = wBuf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      wData[i] = Math.random() * 2 - 1;
    }
    this.whiteNoiseBuf = wBuf;

    const pBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const pData = pBuf.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.96900 * b2 + white * 0.1538520;
      b3 = 0.86650 * b3 + white * 0.3104856;
      b4 = 0.55000 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.0168980;
      pData[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.08;
      b6 = white * 0.115926;
    }
    this.pinkNoiseBuf = pBuf;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.ctx && this.masterGain) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setTargetAtTime(muted ? 0.0001 : 0.85, now, 0.03);
    }
  }

  private jitter(): number {
    return 0.96 + Math.random() * 0.08;
  }

  /** 1. Sliding glass door pneumatic whoosh + two-tone store welcome chime */
  public playSlidingDoors(): void {
    this.unlock();
    if (!this.ctx || !this.sfxGain || !this.pinkNoiseBuf) return;
    const now = this.ctx.currentTime;

    // Pneumatic rail whoosh
    const src = this.ctx.createBufferSource();
    src.buffer = this.pinkNoiseBuf;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 2.4;
    bp.frequency.setValueAtTime(260, now);
    bp.frequency.exponentialRampToValueAtTime(920, now + 0.28);
    bp.frequency.exponentialRampToValueAtTime(310, now + 0.72);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.32, now + 0.15);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.74);

    src.connect(bp).connect(g).connect(this.sfxGain);
    src.start(now);
    src.stop(now + 0.76);

    // Subtle metallic track slide
    const rail = this.ctx.createOscillator();
    rail.type = 'sine';
    rail.frequency.setValueAtTime(118, now);
    rail.frequency.exponentialRampToValueAtTime(84, now + 0.65);
    const rg = this.ctx.createGain();
    rg.gain.setValueAtTime(0.001, now);
    rg.gain.linearRampToValueAtTime(0.045, now + 0.12);
    rg.gain.exponentialRampToValueAtTime(0.001, now + 0.68);
    rail.connect(rg).connect(this.sfxGain);
    rail.start(now);
    rail.stop(now + 0.7);

    // Warm two-tone welcome chime (E5 -> G#5)
    [
      { freq: 659.25, t: 0.14 },
      { freq: 830.61, t: 0.30 },
    ].forEach(({ freq, t }) => {
      if (!this.ctx || !this.sfxGain) return;
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + t);
      const cg = this.ctx.createGain();
      cg.gain.setValueAtTime(0.001, now + t);
      cg.gain.linearRampToValueAtTime(0.11, now + t + 0.015);
      cg.gain.exponentialRampToValueAtTime(0.0008, now + t + 0.55);
      osc.connect(cg).connect(this.sfxGain);
      osc.start(now + t);
      osc.stop(now + t + 0.58);
    });
  }

  /** 2. Store ambient HVAC & chiller hum (smoothly crossfades in/out) */
  public setAmbienceActive(active: boolean, duck = false): void {
    if (!this.ctx || !this.ambientGain || !this.pinkNoiseBuf) return;
    const now = this.ctx.currentTime;

    if (active && this.hvacNodes.length === 0) {
      const noise = this.ctx.createBufferSource();
      noise.buffer = this.pinkNoiseBuf;
      noise.loop = true;
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 165;
      lp.Q.value = 0.7;
      const ng = this.ctx.createGain();
      ng.gain.value = 0.22;
      noise.connect(lp).connect(ng).connect(this.ambientGain);
      noise.start();

      const hum1 = this.ctx.createOscillator();
      hum1.type = 'sine';
      hum1.frequency.value = 60;
      const hg1 = this.ctx.createGain();
      hg1.gain.value = 0.035;
      hum1.connect(hg1).connect(this.ambientGain);
      hum1.start();

      const hum2 = this.ctx.createOscillator();
      hum2.type = 'sine';
      hum2.frequency.value = 120;
      const hg2 = this.ctx.createGain();
      hg2.gain.value = 0.015;
      hum2.connect(hg2).connect(this.ambientGain);
      hum2.start();

      this.hvacNodes = [noise, hum1, hum2];
    }

    const target = !active ? 0.0001 : duck ? 0.10 : 0.22;
    this.ambientGain.gain.cancelScheduledValues(now);
    this.ambientGain.gain.setTargetAtTime(target, now, 0.35);
  }

  /** 3. Subtle product hover micro-tick (90ms debounce) */
  public playHoverTick(): void {
    const perfNow = performance.now();
    if (perfNow - this.lastHoverAt < 90) return;
    this.lastHoverAt = perfNow;
    if (!this.ctx || !this.sfxGain || this.ctx.state !== 'running') return;

    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1420 * this.jitter(), now);
    osc.frequency.exponentialRampToValueAtTime(980, now + 0.022);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.022, now);
    g.gain.exponentialRampToValueAtTime(0.0008, now + 0.024);

    osc.connect(g).connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.026);
  }

  /** 4. Crisp product grab pop off shelf */
  public playGrabPop(): void {
    this.unlock();
    if (!this.ctx || !this.sfxGain || !this.whiteNoiseBuf) return;
    const now = this.ctx.currentTime;
    const j = this.jitter();

    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(280 * j, now);
    osc.frequency.exponentialRampToValueAtTime(660 * j, now + 0.072);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.18, now + 0.008);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.082);
    osc.connect(g).connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.088);

    // Crisp transient snap
    const snap = this.ctx.createBufferSource();
    snap.buffer = this.whiteNoiseBuf;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1850 * j;
    bp.Q.value = 2.8;
    const sg = this.ctx.createGain();
    sg.gain.setValueAtTime(0.10, now);
    sg.gain.exponentialRampToValueAtTime(0.001, now + 0.026);
    snap.connect(bp).connect(sg).connect(this.sfxGain);
    snap.start(now);
    snap.stop(now + 0.03);
  }

  /** 5. Hollow plastic basket drop thud + subtle secondary bounce */
  public playBasketThud(heavy = false): void {
    this.unlock();
    if (!this.ctx || !this.sfxGain || !this.whiteNoiseBuf) return;
    const now = this.ctx.currentTime;
    const j = this.jitter();

    const triggerHit = (offset: number, vol: number) => {
      if (!this.ctx || !this.sfxGain) return;
      const t = now + offset;
      // Low body thud
      const body = this.ctx.createOscillator();
      body.type = 'sine';
      body.frequency.setValueAtTime((heavy ? 122 : 148) * j, t);
      body.frequency.exponentialRampToValueAtTime(68, t + 0.13);
      const bg = this.ctx.createGain();
      bg.gain.setValueAtTime(vol * 0.28, t);
      bg.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
      body.connect(bg).connect(this.sfxGain);
      body.start(t);
      body.stop(t + 0.15);

      // Hollow plastic shell resonance
      const res = this.ctx.createOscillator();
      res.type = 'triangle';
      res.frequency.setValueAtTime(320 * j, t);
      res.frequency.exponentialRampToValueAtTime(225, t + 0.085);
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 390;
      bp.Q.value = 3.8;
      const rg = this.ctx.createGain();
      rg.gain.setValueAtTime(vol * 0.16, t);
      rg.gain.exponentialRampToValueAtTime(0.001, t + 0.095);
      res.connect(bp).connect(rg).connect(this.sfxGain);
      res.start(t);
      res.stop(t + 0.1);
    };

    triggerHit(0, heavy ? 1.25 : 1.0);
    triggerHit(0.055, heavy ? 0.35 : 0.25);
  }

  /** 6. Alternating soft sneaker footsteps in Free-Roam Walk mode */
  public playFootstep(): void {
    if (!this.ctx || !this.sfxGain || !this.whiteNoiseBuf || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const pitch = this.footstepSide++ % 2 === 0 ? 1.0 : 1.08;

    const src = this.ctx.createBufferSource();
    src.buffer = this.whiteNoiseBuf;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 420 * pitch;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.045, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.048);
    src.connect(lp).connect(g).connect(this.sfxGain);
    src.start(now);
    src.stop(now + 0.052);
  }

  /** 7. Checkout conveyor rubber belt motor hum */
  public setConveyorRunning(running: boolean): void {
    this.unlock();
    if (!this.ctx || !this.sfxGain || !this.pinkNoiseBuf) return;
    const now = this.ctx.currentTime;

    if (running) {
      if (this.conveyorGain) return;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.09, now + 0.25);

      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 260;
      lp.Q.value = 1.8;

      const osc1 = this.ctx.createOscillator();
      osc1.type = 'sawtooth';
      osc1.frequency.setValueAtTime(48, now);
      osc1.frequency.linearRampToValueAtTime(74, now + 0.25);

      const osc2 = this.ctx.createOscillator();
      osc2.type = 'triangle';
      osc2.frequency.setValueAtTime(96, now);
      osc2.frequency.linearRampToValueAtTime(148, now + 0.25);

      const noise = this.ctx.createBufferSource();
      noise.buffer = this.pinkNoiseBuf;
      noise.loop = true;
      const nbp = this.ctx.createBiquadFilter();
      nbp.type = 'bandpass';
      nbp.frequency.value = 460;
      const ng = this.ctx.createGain();
      ng.gain.value = 0.28;

      osc1.connect(lp);
      osc2.connect(lp);
      lp.connect(g);
      noise.connect(nbp).connect(ng).connect(g);
      g.connect(this.sfxGain);

      osc1.start(now);
      osc2.start(now);
      noise.start(now);

      this.conveyorOscs = [osc1, osc2];
      this.conveyorNoise = noise;
      this.conveyorGain = g;
    } else if (this.conveyorGain) {
      const g = this.conveyorGain;
      const oscs = this.conveyorOscs;
      const noise = this.conveyorNoise;
      this.conveyorGain = null;
      this.conveyorOscs = [];
      this.conveyorNoise = null;

      g.gain.cancelScheduledValues(now);
      g.gain.setValueAtTime(g.gain.value, now);
      g.gain.exponentialRampToValueAtTime(0.0008, now + 0.42);
      oscs.forEach((o) => {
        try {
          o.frequency.exponentialRampToValueAtTime(30, now + 0.4);
          o.stop(now + 0.45);
        } catch {
          // ignore
        }
      });
      if (noise) {
        try {
          noise.stop(now + 0.45);
        } catch {
          // ignore
        }
      }
    }
  }

  /** 8. Iconic 2720 Hz Honeywell/Datalogic POS barcode scanner BEEP */
  public playScannerBeep(): void {
    this.unlock();
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;

    const sq = this.ctx.createOscillator();
    sq.type = 'square';
    sq.frequency.setValueAtTime(2720, now);

    const si = this.ctx.createOscillator();
    si.type = 'sine';
    si.frequency.setValueAtTime(2720, now);

    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 2720;
    bp.Q.value = 2.0;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.20, now + 0.003);
    g.gain.setValueAtTime(0.20, now + 0.078);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.095);

    sq.connect(bp);
    si.connect(bp);
    bp.connect(g).connect(this.sfxGain);

    sq.start(now);
    si.start(now);
    sq.stop(now + 0.1);
    si.stop(now + 0.1);
  }

  /** 9. Kraft paper grocery bag crinkle */
  public playKraftCrinkle(): void {
    this.unlock();
    if (!this.ctx || !this.sfxGain || !this.whiteNoiseBuf) return;
    const now = this.ctx.currentTime;

    [0, 0.032, 0.068].forEach((offset, i) => {
      if (!this.ctx || !this.sfxGain || !this.whiteNoiseBuf) return;
      const t = now + offset;
      const src = this.ctx.createBufferSource();
      src.buffer = this.whiteNoiseBuf;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = (2450 + i * 380) * this.jitter();
      bp.Q.value = 1.7;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.11, t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.065);
      src.connect(bp).connect(g).connect(this.sfxGain);
      src.start(t);
      src.stop(t + 0.07);
    });
  }

  /** 10. Thermal receipt stepper printer zip + serrated cutter paper tear */
  public playReceiptPrint(): void {
    this.unlock();
    if (!this.ctx || !this.sfxGain || !this.whiteNoiseBuf) return;
    const now = this.ctx.currentTime;

    // Stepper motor zip pulses (~16 crisp micro-steps)
    for (let i = 0; i < 16; i++) {
      const t = now + i * 0.036;
      const osc = this.ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(940 + (i % 3) * 45, t);
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 2200;
      bp.Q.value = 3.0;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.045, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.024);
      osc.connect(bp).connect(g).connect(this.sfxGain);
      osc.start(t);
      osc.stop(t + 0.026);
    }

    // Crisp serrated tear rip at peak
    const tearT = now + 0.60;
    const rip = this.ctx.createBufferSource();
    rip.buffer = this.whiteNoiseBuf;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 2.2;
    bp.frequency.setValueAtTime(1400, tearT);
    bp.frequency.exponentialRampToValueAtTime(5100, tearT + 0.16);
    const rg = this.ctx.createGain();
    rg.gain.setValueAtTime(0.001, tearT);
    rg.gain.linearRampToValueAtTime(0.16, tearT + 0.03);
    rg.gain.exponentialRampToValueAtTime(0.001, tearT + 0.18);
    rip.connect(bp).connect(rg).connect(this.sfxGain);
    rip.start(tearT);
    rip.stop(tearT + 0.2);
  }

  /** Subtle blueprint / mode switch chime */
  public playUiSwitch(high = true): void {
    this.unlock();
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(high ? 520 : 680, now);
    osc.frequency.exponentialRampToValueAtTime(high ? 780 : 460, now + 0.09);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.08, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    osc.connect(g).connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.12);
  }

  /** 11. Dairy chiller magnetic rubber gasket pop + crisp cold air mist hiss! */
  public playFridgeDoor(): void {
    this.unlock();
    if (!this.ctx || !this.sfxGain || !this.whiteNoiseBuf) return;
    const now = this.ctx.currentTime;

    // Magnetic seal pop
    const pop = this.ctx.createOscillator();
    pop.type = 'sine';
    pop.frequency.setValueAtTime(195, now);
    pop.frequency.exponentialRampToValueAtTime(72, now + 0.09);
    const pg = this.ctx.createGain();
    pg.gain.setValueAtTime(0.14, now);
    pg.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    pop.connect(pg).connect(this.sfxGain);
    pop.start(now);
    pop.stop(now + 0.12);

    // Cold vapor air whoosh
    const air = this.ctx.createBufferSource();
    air.buffer = this.whiteNoiseBuf;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1450, now + 0.04);
    bp.frequency.exponentialRampToValueAtTime(2800, now + 0.45);
    bp.Q.value = 1.6;
    const ag = this.ctx.createGain();
    ag.gain.setValueAtTime(0.001, now + 0.04);
    ag.gain.linearRampToValueAtTime(0.11, now + 0.14);
    ag.gain.exponentialRampToValueAtTime(0.001, now + 0.56);
    air.connect(bp).connect(ag).connect(this.sfxGain);
    air.start(now + 0.04);
    air.stop(now + 0.58);
  }

  /** 12. Hanging produce scale spring bounce + crisp dual-tone digital weighing chime! */
  public playScaleWeigh(): void {
    this.unlock();
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;

    // Subtle mechanical spring ping
    const sp = this.ctx.createOscillator();
    sp.type = 'triangle';
    sp.frequency.setValueAtTime(260, now);
    sp.frequency.exponentialRampToValueAtTime(420, now + 0.08);
    sp.frequency.exponentialRampToValueAtTime(340, now + 0.18);
    const sg = this.ctx.createGain();
    sg.gain.setValueAtTime(0.09, now);
    sg.gain.exponentialRampToValueAtTime(0.001, now + 0.20);
    sp.connect(sg).connect(this.sfxGain);
    sp.start(now);
    sp.stop(now + 0.21);

    // Crisp supermarket scale two-note confirmation chime
    [1046.5, 1568.0].forEach((freq, idx) => {
      if (!this.ctx || !this.sfxGain) return;
      const t = now + 0.10 + idx * 0.075;
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.09, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
      osc.connect(g).connect(this.sfxGain);
      osc.start(t);
      osc.stop(t + 0.24);
    });
  }

  /** 13. Speedrun countdown tick & triumphant victory arpeggio */
  public playSpeedrunTick(urgent = false): void {
    if (!this.ctx || !this.sfxGain || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(urgent ? 1240 : 880, now);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(urgent ? 0.065 : 0.032, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
    osc.connect(g).connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.05);
  }

  public playSpeedrunWin(): void {
    this.unlock();
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => {
      if (!this.ctx || !this.sfxGain) return;
      const t = now + i * 0.07;
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.11, t + 0.012);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.36);
      osc.connect(g).connect(this.sfxGain);
      osc.start(t);
      osc.stop(t + 0.38);
    });
  }

  public dispose(): void {
    this.setConveyorRunning(false);
    this.hvacNodes.forEach((n) => {
      try {
        (n as AudioScheduledSourceNode).stop?.();
      } catch {
        // ignore
      }
    });
    this.hvacNodes = [];
    this.ctx?.close().catch(() => {});
    this.ctx = null;
  }
}
