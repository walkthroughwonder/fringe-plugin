// Measurements on rendered audio. No knowledge of how the sound was made.
export const db = x => 20 * Math.log10(Math.max(x, 1e-10));
export function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) { let b = n >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
  for (let len = 2; len <= n; len <<= 1) {
    const a = -2 * Math.PI / len, h = len >> 1;
    for (let k = 0; k < h; k++) { const c = Math.cos(a * k), s = Math.sin(a * k); for (let i = k; i < n; i += len) { const j = i + h, x = re[j] * c - im[j] * s, y = re[j] * s + im[j] * c; re[j] = re[i] - x; im[j] = im[i] - y; re[i] += x; im[i] += y; } }
  }
}
export class Take {
  constructor(buf, sr, log) { this.sr = sr; this.x = buf; this.n = buf.length / 2; this.log = log; }
  ch(c, a, b) { const i = Math.max(0, Math.round(a * this.sr)), j = Math.min(this.n, Math.round(b * this.sr)), o = new Float64Array(Math.max(0, j - i)); for (let k = i; k < j; k++) o[k - i] = c < 0 ? (this.x[2 * k] + this.x[2 * k + 1]) / 2 : this.x[2 * k + c]; return o; }
  peak(a, b) { let m = 0; const i = Math.round(a * this.sr) * 2, j = Math.min(this.x.length, Math.round(b * this.sr) * 2); for (let k = i; k < j; k++) m = Math.max(m, Math.abs(this.x[k])); return m; }
  power(a, b) { let s = 0; const i = Math.round(a * this.sr) * 2, j = Math.min(this.x.length, Math.round(b * this.sr) * 2); for (let k = i; k < j; k++) s += this.x[k] ** 2; return s / Math.max(1, (j - i)); }
  rms(a, b) { return Math.sqrt(this.power(a, b)); }
  spectrum(a, b, c = -1) { const x = this.ch(c, a, b); let N = 1; while (N < x.length * 2) N <<= 1; const re = new Float64Array(N), im = new Float64Array(N); let w = 0; for (let i = 0; i < x.length; i++) { const h = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / x.length); re[i] = x[i] * h; w += h; } fft(re, im); const m = new Float64Array(N / 2); for (let i = 0; i < N / 2; i++) m[i] = 2 * Math.hypot(re[i], im[i]) / w; return { m, hz: this.sr / N }; }
  // Fundamental by autocorrelation: the shortest lag at which the sound repeats itself, then refined over many periods.
  pitch(a, b, lo = 40, hi = 2500) {
    const x = this.ch(-1, a, b); const mean = x.reduce((s, v) => s + v, 0) / x.length; let N = 1; while (N < x.length * 2) N <<= 1;
    const re = new Float64Array(N), im = new Float64Array(N); for (let i = 0; i < x.length; i++) re[i] = x[i] - mean; fft(re, im);
    for (let i = 0; i < N; i++) { re[i] = re[i] ** 2 + im[i] ** 2; im[i] = 0; } fft(re, im);
    const r = l => re[l] / (x.length - l), r0 = r(0); if (!(r0 > 1e-14)) return 0;
    const l0 = Math.floor(this.sr / hi), l1 = Math.min(Math.floor(this.sr / lo), x.length >> 2); let best = 0;
    let l = l0; while (l < l1 && r(l) > 0.5 * r0) l++; // leave the main lobe
    for (let i = l; i <= l1; i++) best = Math.max(best, r(i));
    let L = 0; for (let i = l; i <= l1; i++) if (r(i) > 0.93 * best && r(i) >= r(i - 1) && r(i) >= r(i + 1)) { L = i; break; }
    if (!L) return 0;
    const top = i => { const p = r(i - 1), q = r(i), s = r(i + 1); return i + 0.5 * (p - s) / (p - 2 * q + s || 1); };
    let P = top(L);
    for (let k = 2; k * P < x.length / 3; k = Math.ceil(k * 1.6)) { let i = Math.round(k * P); for (let g = 0; g < 4; g++) i = r(i + 1) > r(i) ? i + 1 : r(i - 1) > r(i) ? i - 1 : i; P = top(i) / k; }
    return this.sr / P;
  }
  // Level of one partial.
  tone(f, a, b) { const { m, hz } = this.spectrum(a, b); let p = 0; for (let i = Math.floor(f * 0.985 / hz); i <= Math.ceil(f * 1.015 / hz); i++) p = Math.max(p, m[i] ?? 0); return p; }
  // Third-octave band levels, dB.
  bands(a, b) { const { m, hz } = this.spectrum(a, b), o = []; for (let f = 50; f < 12000; f *= 2 ** (1 / 3)) { let s = 0; for (let i = Math.floor(f / hz); i < f * 2 ** (1 / 3) / hz; i++) s += m[i] ** 2; o.push(10 * Math.log10(s + 1e-16)); } return o; }
}
// Largest band difference, looking only at bands that can be heard (within 45 dB of the loudest).
export function bandDiff(p, q) { const top = Math.max(...p, ...q); let d = 0; for (let i = 0; i < p.length; i++) if (Math.max(p[i], q[i]) > top - 45) d = Math.max(d, Math.abs(Math.max(p[i], top - 60) - Math.max(q[i], top - 60))); return d; }
export const cents = (f, g) => f > 0 ? 1200 * Math.log2(f / g) : Infinity;
export const hz = n => 440 * 2 ** ((n - 69) / 12);
export function wav(x, sr) { const b = Buffer.alloc(44 + x.length * 2); b.write('RIFF', 0); b.writeUInt32LE(36 + x.length * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(2, 22); b.writeUInt32LE(sr, 24); b.writeUInt32LE(sr * 4, 28); b.writeUInt16LE(4, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(x.length * 2, 40); for (let i = 0; i < x.length; i++) b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, x[i])) * 32767), 44 + 2 * i); return b; }
