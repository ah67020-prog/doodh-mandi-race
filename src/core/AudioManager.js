/**
 * 100% Procedural Web Audio API Natural Mechanical & Combat SFX Engine.
 * STRICT RULE: Natural ambient & mechanical sounds ONLY — ZERO background music.
 */
export class AudioManager {
  constructor() {
    this.ctx = null;
    this.engineOsc = null;
    this.engineGain = null;
    this.surfGain = null;
    this.surfFilter = null;
    this.muted = false;
    this._noiseBuf = null;
  }

  setMuted(flag) {
    this.muted = flag;
    if (this.ctx && this.engineGain) {
      this.engineGain.gain.setTargetAtTime(flag ? 0 : 0.055, this.ctx.currentTime, 0.05);
    }
    if (this.ctx && this.surfGain) {
      this.surfGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.05);
    }
  }

  unlock() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();

    // Shared white-noise buffer for gravel crunch, diesel exhaust, gun pops & splashes
    const sr = this.ctx.sampleRate;
    this._noiseBuf = this.ctx.createBuffer(1, sr, sr);
    const data = this._noiseBuf.getChannelData(0);
    for (let i = 0; i < sr; i++) data[i] = Math.random() * 2 - 1;

    // Continuous low-end Mazda T3500 diesel rumble
    this.engineOsc = this.ctx.createOscillator();
    this.engineOsc.type = 'sawtooth';
    this.engineOsc.frequency.value = 46;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 170;

    this.engineGain = this.ctx.createGain();
    this.engineGain.gain.value = 0.05;

    this.engineOsc.connect(filter);
    filter.connect(this.engineGain);
    this.engineGain.connect(this.ctx.destination);
    this.engineOsc.start();

    // Continuous natural tire gravel crunch / canal water splash loop
    const surfSrc = this.ctx.createBufferSource();
    surfSrc.buffer = this._noiseBuf;
    surfSrc.loop = true;
    this.surfFilter = this.ctx.createBiquadFilter();
    this.surfFilter.type = 'bandpass';
    this.surfFilter.frequency.value = 520;
    this.surfGain = this.ctx.createGain();
    this.surfGain.gain.value = 0.0;
    surfSrc.connect(this.surfFilter);
    this.surfFilter.connect(this.surfGain);
    this.surfGain.connect(this.ctx.destination);
    surfSrc.start();
  }

  updateEngine(speedKmh, boosting, inWater, zoneId = 'FARMS_DIRT', rpm = null) {
    if (!this.ctx || !this.engineOsc || this.muted) return;
    const t = this.ctx.currentTime;
    // Use real 6-speed diesel RPM when provided so gear shifts are audible!
    const freq = rpm !== null
      ? 36 + ((rpm - 800) / 2600) * 86 + (boosting ? 16 : 0)
      : 42 + speedKmh * 0.72 + (boosting ? 18 : 0);
    this.engineOsc.frequency.setTargetAtTime(Math.max(32, freq), t, 0.06);
    this.engineGain.gain.setTargetAtTime(boosting ? 0.095 : inWater ? 0.068 : 0.055, t, 0.08);

    if (this.surfGain && this.surfFilter) {
      const spdNorm = Math.min(1, speedKmh / 95);
      const targetFreq = inWater ? 920 : zoneId === 'FARMS_DIRT' ? 460 : 280;
      const targetGain = spdNorm * (inWater ? 0.065 : zoneId === 'FARMS_DIRT' ? 0.036 : 0.016);
      this.surfFilter.frequency.setTargetAtTime(targetFreq, t, 0.1);
      this.surfGain.gain.setTargetAtTime(targetGain, t, 0.1);
    }
  }

  playRepairChime() {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    // Crisp metallic mechanical wrench clink-clink on Repair Kit pickup
    [520, 780].forEach((freq, i) => {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t + i * 0.09);
      g.gain.setValueAtTime(0.10, t + i * 0.09);
      g.gain.exponentialRampToValueAtTime(0.001, t + i * 0.09 + 0.16);
      osc.connect(g);
      g.connect(this.ctx.destination);
      osc.start(t + i * 0.09);
      osc.stop(t + i * 0.09 + 0.18);
    });
  }

  playCanClang(intensity = 1.0) {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    // Metallic aluminum milk-can ring (inharmonic dual sine/triangle)
    for (const freq of [640 + Math.random() * 140, 1480 + Math.random() * 260]) {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.88, t + 0.24);
      g.gain.setValueAtTime(0.09 * intensity, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.26);
      osc.connect(g);
      g.connect(this.ctx.destination);
      osc.start(t);
      osc.stop(t + 0.27);
    }
  }

  playPressureHorn() {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    // Iconic dual-tone Pakistani Karachi truck pressure horn!
    for (const freq of [315, 396]) {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.08, t);
      g.gain.setValueAtTime(0.08, t + 0.28);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.42);
      osc.connect(g);
      g.connect(this.ctx.destination);
      osc.start(t);
      osc.stop(t + 0.44);
    }
  }

  playImpactCrunch(heavy = false) {
    if (!this.ctx || !this._noiseBuf || this.muted) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this._noiseBuf;
    const f = this.ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = heavy ? 320 : 620;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(heavy ? 0.22 : 0.14, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + (heavy ? 0.34 : 0.18));
    src.connect(f);
    f.connect(g);
    g.connect(this.ctx.destination);
    src.start(t);
    src.stop(t + 0.36);
    this.playCanClang(heavy ? 1.1 : 0.7);
  }

  playGunPop(heavy = false) {
    if (!this.ctx || !this._noiseBuf || this.muted) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this._noiseBuf;
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = heavy ? 420 : 1200;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(heavy ? 0.22 : 0.09, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + (heavy ? 0.18 : 0.065));
    src.connect(f);
    f.connect(g);
    g.connect(this.ctx.destination);
    src.start(t);
    src.stop(t + 0.2);
  }

  playElectricZap() {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(120, t);
    osc.frequency.linearRampToValueAtTime(840, t + 0.12);
    osc.frequency.linearRampToValueAtTime(220, t + 0.26);
    g.gain.setValueAtTime(0.11, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
    osc.connect(g);
    g.connect(this.ctx.destination);
    osc.start(t);
    osc.stop(t + 0.3);
  }

  playRocketWhoosh() {
    if (!this.ctx || !this._noiseBuf || this.muted) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this._noiseBuf;
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.setValueAtTime(480, t);
    f.frequency.exponentialRampToValueAtTime(1850, t + 0.35);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.14, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.40);
    src.connect(f);
    f.connect(g);
    g.connect(this.ctx.destination);
    src.start(t);
    src.stop(t + 0.42);
  }

  /** Heavy fiery rollover / blast boom + scraping metal crash (natural mechanical SFX only). */
  playExplosionCrash() {
    if (!this.ctx || !this._noiseBuf || this.muted) return;
    const t = this.ctx.currentTime;

    // Low bass thump
    const osc = this.ctx.createOscillator();
    const og = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(115, t);
    osc.frequency.exponentialRampToValueAtTime(28, t + 0.55);
    og.gain.setValueAtTime(0.32, t);
    og.gain.exponentialRampToValueAtTime(0.001, t + 0.60);
    osc.connect(og);
    og.connect(this.ctx.destination);
    osc.start(t);
    osc.stop(t + 0.62);

    // Roaring fiery blast & metallic crunch
    const src = this.ctx.createBufferSource();
    src.buffer = this._noiseBuf;
    const f = this.ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(920, t);
    f.frequency.exponentialRampToValueAtTime(180, t + 0.68);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.28, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.72);
    src.connect(f);
    f.connect(g);
    g.connect(this.ctx.destination);
    src.start(t);
    src.stop(t + 0.74);

    this.playCanClang(1.3);
  }

  /** High-pitched pneumatic diesel brake hiss / tire scrub on hard braking. */
  playBrakeScreech() {
    if (!this.ctx || !this._noiseBuf || this.muted) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this._noiseBuf;
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 1650;
    f.Q.value = 3.5;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.045, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
    src.connect(f);
    f.connect(g);
    g.connect(this.ctx.destination);
    src.start(t);
    src.stop(t + 0.15);
  }
}
