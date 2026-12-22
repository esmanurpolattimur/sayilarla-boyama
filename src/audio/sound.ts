/**
 * Ses: dosya yok, Web Audio ile anında sentezlenir (lisans sorunu olmaz).
 * Kısık kâğıt/kalem sesi: süzülmüş gürültü. Bölge tamamlanınca: yumuşak sinüs tonu.
 * Varsayılan kapalı.
 */
export class Sound {
  enabled = false;
  private ctx: AudioContext | null = null;
  private noise: AudioBuffer | null = null;
  private scratch: { src: AudioBufferSourceNode; gain: GainNode } | null = null;

  private ensure(): AudioContext | null {
    if (!this.enabled) return null;
    if (!this.ctx) {
      const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
      const len = this.ctx.sampleRate * 2;
      this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const ch = this.noise.getChannelData(0);
      let last = 0;
      for (let i = 0; i < len; i++) {
        // kahverengimsi gürültü: kâğıt hışırtısına daha yakın
        last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02;
        ch[i] = last * 3.5;
      }
    }
    if (this.ctx.state === "suspended") void this.ctx.resume();
    return this.ctx;
  }

  strokeStart(): void {
    const ctx = this.ensure();
    if (!ctx || !this.noise) return;
    this.strokeEnd();
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.value = 2400;
    bp.Q.value = 0.7;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    src.connect(bp).connect(gain).connect(ctx.destination);
    src.start();
    this.scratch = { src, gain };
  }

  /** Hıza göre ses düzeyi (0..1). */
  strokeSpeed(v: number): void {
    if (!this.scratch || !this.ctx) return;
    const level = Math.min(0.06, v * 0.004);
    this.scratch.gain.gain.setTargetAtTime(level, this.ctx.currentTime, 0.03);
  }

  strokeEnd(): void {
    if (!this.scratch || !this.ctx) return;
    const { src, gain } = this.scratch;
    gain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.04);
    src.stop(this.ctx.currentTime + 0.3);
    this.scratch = null;
  }

  regionComplete(): void {
    const ctx = this.ensure();
    if (!ctx) return;
    const t = ctx.currentTime;
    for (const [f, delay] of [
      [660, 0],
      [990, 0.07],
    ] as const) {
      const o = ctx.createOscillator();
      o.type = "sine";
      o.frequency.value = f;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t + delay);
      g.gain.linearRampToValueAtTime(0.05, t + delay + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + delay + 0.6);
      o.connect(g).connect(ctx.destination);
      o.start(t + delay);
      o.stop(t + delay + 0.65);
    }
  }
}
