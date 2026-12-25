// Turns the light on the detector into waveforms the voices can scan.
//
// The simulation accumulates intensity in each listening column. The difference between two readings is the light that
// landed in between: the interference pattern itself, without the flicker of single wavefronts. That pattern, read from
// edge to edge once per period, is the sound. How fast it is read is the note; what the light looks like is the timbre.

export const SIZE = 2048;                                                       // samples per table
export const LEVELS = [256, 181, 128, 90, 64, 45, 32, 23, 16, 11, 8, 6, 4, 3, 2, 1]; // harmonics kept in each table
const MAX = LEVELS[0];
const SETTLE = 0.45;     // seconds over which the pattern is averaged
const DARK = 3e-9;       // mean light per step below which a column counts as dark
const RAD = Math.PI / 180;
const WIDTH = n => (n === 1 ? 22 : n === 2 ? 34 : 45) * RAD; // left and right are turned apart by this phase, less in the bass

const cosT = new Float32Array(SIZE), sinT = new Float32Array(SIZE);
for (let i = 0; i < SIZE; i++) { cosT[i] = Math.cos(2 * Math.PI * i / SIZE); sinT[i] = Math.sin(2 * Math.PI * i / SIZE); }
const rev = new Uint16Array(SIZE); for (let i = 0; i < SIZE; i++) { let r = 0; for (let b = 1, j = i; b < SIZE; b <<= 1, j >>= 1) r = (r << 1) | (j & 1); rev[i] = r; }
function inverse(re, im) { // in place, inputs already in bit-reversed order
  for (let len = 2; len <= SIZE; len <<= 1) {
    const h = len >> 1, s = SIZE / len;
    for (let i = 0; i < SIZE; i += len) for (let k = 0, t = 0; k < h; k++, t += s) {
      const a = i + k, b = a + h, c = cosT[t], d = sinT[t], x = re[b] * c - im[b] * d, y = re[b] * d + im[b] * c;
      re[b] = re[a] - x; im[b] = im[a] - y; re[a] += x; im[a] += y;
    }
  }
}

let trigH = 0, trigC, trigS;
// First harmonics of one column, whatever its height. `sens` is exposure: more of it lifts the faint fringes.
export function harmonics(col, sens) {
  const H = col.length, n = Math.min(MAX, (H >> 1) - 1), c = new Float32Array(MAX + 1), s = new Float32Array(MAX + 1);
  if (trigH !== H) { trigH = H; trigC = new Float32Array(H); trigS = new Float32Array(H); for (let i = 0; i < H; i++) { trigC[i] = Math.cos(2 * Math.PI * i / H); trigS[i] = Math.sin(2 * Math.PI * i / H); } }
  let top = 0; for (let i = 0; i < H; i++) if (col[i] > top) top = col[i];
  if (!top) return { c, s };
  const knee = top / Math.max(0.05, sens), x = new Float32Array(H); for (let i = 0; i < H; i++) x[i] = col[i] / (col[i] + knee);
  for (let k = 1; k <= n; k++) { let a = 0, b = 0; for (let i = 0, j = 0; i < H; i++) { a += x[i] * trigC[j]; b += x[i] * trigS[j]; j += k; if (j >= H) j -= H; } c[k] = a; s[k] = b; }
  return { c, s };
}

// Three columns to one stereo table set: the detector in the middle, the planes before it to the sides, all at equal loudness.
export function buildTables(left, centre, right, sens) {
  const spec = [left, centre, right].map(x => harmonics(x, sens));
  for (const h of spec) { let e = 0; for (let k = 1; k <= MAX; k++) e += h.c[k] ** 2 + h.s[k] ** 2; const g = e > 0 ? 1 / Math.sqrt(e / 2) : 0; for (let k = 1; k <= MAX; k++) { h.c[k] *= g; h.s[k] *= g; } }
  const mix = side => { // rotate by +/- WIDTH; the rotation is per harmonic, so mono stays even
    const o = { c: new Float32Array(MAX + 1), s: new Float32Array(MAX + 1) }, a = spec[side < 0 ? 0 : 2], m = spec[1]; let e = 0;
    for (let k = 1; k <= MAX; k++) { const w = side * WIDTH(k), cw = Math.cos(w), sw = Math.sin(w), x = 0.6 * m.c[k] + 0.6 * a.c[k], y = 0.6 * m.s[k] + 0.6 * a.s[k]; o.c[k] = x * cw - y * sw; o.s[k] = x * sw + y * cw; e += o.c[k] ** 2 + o.s[k] ** 2; }
    const g = e > 0 ? 1 / Math.sqrt(e / 2) : 0; for (let k = 1; k <= MAX; k++) { o.c[k] *= g; o.s[k] *= g; }
    return o;
  };
  const L = mix(-1), R = mix(1), data = new Float32Array(LEVELS.length * SIZE * 2);
  const re = new Float32Array(SIZE), im = new Float32Array(SIZE);
  LEVELS.forEach((n, v) => { // left in the real part, right in the imaginary part of a single transform
    re.fill(0); im.fill(0);
    for (let k = 1; k <= n; k++) {
      const taper = n === MAX ? 1 : k > n * 0.75 ? 1 - 0.7 * (k - n * 0.75) / (n * 0.25) : 1, a = L.c[k] * taper / 2, b = L.s[k] * taper / 2, c = R.c[k] * taper / 2, d = R.s[k] * taper / 2, i = rev[k], j = rev[SIZE - k];
      re[i] += a + d; im[i] += c - b; re[j] += a - d; im[j] += c + b;
    }
    inverse(re, im); const o = v * SIZE * 2; for (let i = 0; i < SIZE; i++) { data[o + 2 * i] = re[i]; data[o + 2 * i + 1] = im[i]; }
  });
  return data;
}

// Watches the three listening columns of a wave engine.
export class LightScan {
  constructor() { this.cols = [null, null, null]; this.level = 0; this.lit = 0; this.ref = 0; this.changed = false; this.waiting = 0; this.clock = 0; }
  // The field was cleared or the optics swapped: keep the last pattern until new light has had time to arrive.
  expect(seconds) { this.waiting = seconds; for (const c of this.cols) if (c) c.last = null; }
  read(engine) {
    [engine.tapL, engine.detectorX, engine.tapR].forEach((x, i) => {
      const r = engine.readDetectorColumnAt(x); if (r.at === undefined) return;
      let c = this.cols[i]; if (!c || (c.last && c.last.accum.length !== r.accum.length)) { c = this.cols[i] = { last: null, shape: c?.shape?.length === r.accum.length ? c.shape : null, light: 0 }; }
      const p = c.last; if (p && r.at === p.at) return;
      c.last = r; if (!p || r.at < p.at) return;
      const H = r.accum.length, dt = r.at - p.at, d = new Float32Array(H); let m = 0;
      for (let y = 0; y < H; y++) { const v = r.accum[y] - p.accum[y]; if (v < 0) return; d[y] = v; m += v; }
      if (i === 1) this.clock += dt;
      m /= H; const light = m / (dt * 720) / Math.max(0.05, engine.detectorSensitivity), a = 1 - Math.exp(-dt / SETTLE);
      c.light += (light - c.light) * (1 - Math.exp(-dt / 0.12));
      if (light < DARK) { if (i === 1 && this.waiting > 0) this.waiting -= dt; return; }
      if (i === 1) this.waiting = 0;
      if (!c.shape || c.shape.length !== H) { c.shape = new Float32Array(H); for (let y = 0; y < H; y++) c.shape[y] = d[y] / m; }
      else for (let y = 0; y < H; y++) c.shape[y] += (d[y] / m - c.shape[y]) * a;
      this.changed = true;
    });
    this.lit = this.cols[1]?.light ?? 0;
  }
  get ready() { return this.cols.every(c => c?.shape); }
  tables(sens) { this.changed = false; const [l, c, r] = this.cols; return buildTables(l.shape, c.shape, r.shape, sens); }
}
