// The wave simulation on the CPU, so tests can run the instrument on a virtual clock.
// Same arithmetic as gpu/wave.wgsl and the stepping in gpu/core.js (audio.mjs checks it against them),
// and the same interface as WaveEngine.
const ss = (a, b, x) => { let t = (x - a) / (b - a); t = t < 0 ? 0 : t > 1 ? 1 : t; return t * t * (3 - 2 * t); };
export class TestLight {
  constructor(width, height) {
    this.width = width; this.height = height;
    this.time = 0; this.simTime = 0; this._owed = 0;
    this.speedMultiplier = 0.9; this.sourceFreq = 35; this.sourceX = -0.38; this.sourceType = 'plane'; this.continuousSource = true;
    this.detectorX = 0.92; this.tapL = 0.84; this.tapR = 0.88; this.detectorSensitivity = 1;
    this.lfoRate = 0; this.lfoDepth = 0; this.envelopeRelease = 0.5; this._envelopeLevel = 1; this._releasing = false;
    this.sourceAmplitude = 0.02; this.saturation = 1.5; this.onResize = null;
    this._clear(); this.updateSpeedMap(null);
  }
  _clear() {
    const n = this.width * this.height;
    this.u = new Float32Array(n); this.p = new Float32Array(n); this.o = new Float32Array(n);
    this.accum = [0, 1, 2].map(() => new Float32Array(this.height)); this.inst = [0, 1, 2].map(() => new Float32Array(this.height));
  }
  reset() { this.time = 0; this.simTime = 0; this._owed = 0; this._clear(); this.updateSpeedMap(null); }
  updateSpeedMap(m) { this.speed = m && m.length === this.width * this.height ? Float32Array.from(m) : new Float32Array(this.width * this.height).fill(1); }
  step(dt) {
    this.time += dt;
    const { width: W, height: H } = this, simDt = 1 / 60;
    this._owed = Math.min(this._owed + Math.max(0, dt) * 720, 36);
    const due = Math.floor(this._owed + 1e-6); this._owed = Math.max(0, this._owed - due);
    const xd = new Float32Array(W), src = new Float32Array(W), yd = new Float32Array(H), dx = this.detectorX;
    for (let x = 0; x < W; x++) { const ux = (x + 0.5) / W; xd[x] = ux > dx ? 0 : 1; src[x] = 1 - ss(0, 0.005, Math.abs(ux - this.sourceX)); }
    for (let y = 0; y < H; y++) { const uy = (y + 0.5) / H, b = Math.min(uy, 1 - uy); let a = 0.9995; if (b < 0.08) { const t = b / 0.08; a *= 0.15 + 0.85 * t * t; } yd[y] = a * ss(0, 0.02, b); }
    // Listening planes: exactly what the shader records in each column that is read back.
    const cols = [this.tapL, this.tapR, dx].map(x => Math.floor(x * W));
    const mask = cols.map(x => { const u = (x + 0.5) / W; return (1 - ss(0, 0.005, Math.abs(u - dx))) + 0.15 * (1 - ss(0, 0.005, Math.min(Math.abs(u - this.tapL), Math.abs(u - this.tapR)))); });
    let x0 = 0; while (x0 < W && xd[x0]) x0++;
    let s0 = 0; while (s0 < W && !src[s0]) s0++; let s1 = W; while (s1 > s0 && !src[s1 - 1]) s1--;
    const gain = this.speedMultiplier * this.detectorSensitivity * 20, sm = this.speedMultiplier;
    for (let s = 0; s < due; s++) {
      this.simTime += simDt / 12;
      if (this.continuousSource && !this._releasing) this._envelopeLevel += (1 - this._envelopeLevel) * 0.1;
      else { this._releasing = !this.continuousSource; this._envelopeLevel = Math.max(0, this._envelopeLevel - simDt / Math.max(0.05, this.envelopeRelease)); }
      const drive = this.continuousSource ? Math.sin(this.sourceFreq * this.simTime) * this.sourceAmplitude * this._envelopeLevel : 0;
      const u = this.u, p = this.p, o = this.o, sp = this.speed;
      for (let y = 0; y < H; y++) {
        const r = y * W, up = (y < H - 1 ? y + 1 : y) * W, dn = (y ? y - 1 : 0) * W, a = yd[y];
        // One pass over the interior with plain indices, then the two edge cells. Walls are v = 0.
        const k24 = sm * 0.24;
        for (let i = r + 1, e = r + W - 1; i < e; i++) {
          const c = u[i], v = sp[i];
          o[i] = v === 0 ? 0 : (2 * c - p[i] + v * k24 * (u[i + up - r] + u[i + dn - r] + u[i - 1] + u[i + 1] - 4 * c)) * a;
        }
        for (const x of [0, W - 1]) { const i = r + x, c = u[i], v = sp[i]; o[i] = v === 0 ? 0 : (2 * c - p[i] + v * k24 * (u[up + x] + u[dn + x] + u[r + (x ? x - 1 : 0)] + u[r + (x < W - 1 ? x + 1 : x)] - 4 * c)) * a; }
        for (let x = s0; x < s1; x++) if (sp[r + x] !== 0) o[r + x] += drive * src[x];
        for (let k = 0; k < 3; k++) {
          const i = r + cols[k];
          if (sp[i] * sm < 0.01) { this.inst[k][y] = 0; continue; }
          const h = mask[k] * o[i] * o[i] * gain;
          this.accum[k][y] += h * 0.05; this.inst[k][y] = this.inst[k][y] * 0.75 + h * 20;
        }
        for (let x = x0; x < W; x++) o[r + x] = 0;
      }
      this.p = u; this.u = o; this.o = p;
    }
  }
  readDetectorColumnAt(x) {
    const k = [this.tapL, this.tapR, this.detectorX].indexOf(x);
    if (k < 0) return { accum: new Float32Array(this.height), instant: new Float32Array(this.height), at: this.time };
    return { accum: this.accum[k].slice(), instant: this.inst[k].slice(), at: this.time };
  }
}
