// The voices. Runs on the audio thread, so a busy picture never interrupts a note.
const SIZE = 2048, MASK = SIZE - 1, VOICES = 8, FADE = 0.04;
const LEVELS = [256, 181, 128, 90, 64, 45, 32, 23, 16, 11, 8, 6, 4, 3, 2, 1];
const hz = n => 440 * 2 ** ((n - 69) / 12);
const levelFor = f => { const top = Math.min(sampleRate / 2, 20000) / f; for (let i = 0; i < LEVELS.length; i++) if (LEVELS[i] <= top) return i; return LEVELS.length - 1; };

class Peak { // resonance, stereo
  constructor() { this.x = new Float64Array(8); this.b = [1, 0, 0, 0, 0]; }
  set(f, gain, q) { const A = 10 ** (gain / 40), w = 2 * Math.PI * Math.min(f, sampleRate * 0.45) / sampleRate, al = Math.sin(w) / (2 * q), c = -2 * Math.cos(w), a0 = 1 + al / A; this.b = [(1 + al * A) / a0, c / a0, (1 - al * A) / a0, c / a0, (1 - al / A) / a0]; }
  clear() { this.x.fill(0); }
  run(v, ch) { const s = this.x, o = ch * 4, b = this.b, y = b[0] * v + b[1] * s[o] + b[2] * s[o + 1] - b[3] * s[o + 2] - b[4] * s[o + 3]; s[o + 1] = s[o]; s[o] = v; s[o + 3] = s[o + 2]; s[o + 2] = y; return y; }
}
class Voice {
  constructor() { this.env = 0; this.gate = false; this.id = null; this.phase = 0; this.born = 0; this.next = null; this.p1 = new Peak(); this.p2 = new Peak(); this.tune(69); }
  tune(n) { this.note = n; this.f = hz(n); this.inc = this.f * SIZE / sampleRate; this.level = levelFor(this.f); this.p1.set(this.f, 11, 3); this.p2.set(this.f * 3, 7, 4); }
}

class Fringe extends AudioWorkletProcessor {
  constructor() {
    super();
    this.v = Array.from({ length: VOICES }, () => new Voice()); this.bed = [new Voice(), new Voice()]; this.wave = new Voice();
    this.bed[0].tune(36); this.bed[1].tune(43); this.wave.tune(48);
    this.a = null; this.b = null; this.x = 1; this.wait = null; this.dot = [1, 1];
    this.release = 0.5; this.light = 1; this.lightNow = 0; this.drone = 0; this.waveTo = 0; this.scale = 0; this.scaleNow = 0; this.mute = 0; this.muteNow = 1; this.n = 0;
    this.queue = [];
    this.port.onmessage = e => { const m = e.data; if (m.when > currentTime) { this.queue.push(m); this.queue.sort((p, q) => p.when - q.when); } else this.do(m); };
  }
  do(m) {
    switch (m.type) {
      case 'on': return this.on(m);
      case 'off': for (const v of this.v) { if (v.id === m.id && v.gate) { v.gate = false; v.short = v.env < 1; } // however short the tap, the attack is completed
        if (v.next?.id === m.id) v.next.gone = true; } return;
      case 'allOff': for (const v of this.v) { v.gate = false; if (v.next) v.next.gone = true; } return;
      case 'tables': if (!this.a) { this.a = this.b = m.data; this.x = 1; } else this.wait = m.data; return;
      case 'waveNote': this.wave.want = m.note; return;
      default: this[m.type] = m.value;
    }
  }
  on(m) {
    let v = this.v.find(v => v.id === m.id && !v.next && (v.env > 0 || v.gate || v.short)) ?? this.v.find(v => v.env === 0 && !v.gate && !v.short && !v.next);
    if (!v) { const open = this.v.filter(v => !v.next); v = (open.length ? open : [...this.v]).sort((p, q) => (p.gate - q.gate) || (p.gate ? p.born - q.born : p.env - q.env))[0]; v.next = m; return; } // steal: fade out first
    this.start(v, m);
  }
  start(v, m) {
    v.id = m.id; v.gate = !m.gone; v.short = !!m.gone; v.born = this.n++; v.next = null; v.amp = m.amp;
    if (v.env === 0) { v.phase = 0; v.p1.clear(); v.p2.clear(); v.level0 = m.amp; } v.tune(m.note);
  }
  // Loudness of the blend between two tables is known, so the crossfade never dips.
  begin(next) { this.a = this.b; this.b = next; this.x = 0; const o = 2 * SIZE; let l = 0, r = 0, al = 0, ar = 0, bl = 0, br = 0; for (let i = 0; i < o; i += 8) { const p = this.a[i], q = this.b[i], s = this.a[i + 1], t = this.b[i + 1]; l += p * q; r += s * t; al += p * p; bl += q * q; ar += s * s; br += t * t; } this.dot = [l / Math.sqrt(al * bl || 1), r / Math.sqrt(ar * br || 1)]; }
  process(_, outs) {
    const out = outs[0], L = out[0], R = out[1] ?? out[0], N = L.length, end = currentTime + N / sampleRate;
    while (this.queue.length && this.queue[0].when < end) this.do(this.queue.shift());
    if (!this.a) return true;
    if (this.x >= 1 && this.wait) { this.begin(this.wait); this.wait = null; }
    const x0 = this.x, x1 = Math.min(1, x0 + N / sampleRate / FADE); this.x = x1;
    const gain = (x, d) => 1 / Math.sqrt(Math.max(0.05, (1 - x) ** 2 + x * x + 2 * x * (1 - x) * d));
    const g = { l0: gain(x0, this.dot[0]), l1: gain(x1, this.dot[0]), r0: gain(x0, this.dot[1]), r1: gain(x1, this.dot[1]) };
    const k = (now, to, t) => to + (now - to) * Math.exp(-N / sampleRate / t);
    const li0 = this.lightNow, li1 = this.lightNow = k(li0, this.light, 0.05), sc0 = this.scaleNow, sc1 = this.scaleNow = k(sc0, this.scale, 0.02), mu0 = this.muteNow, mu1 = this.muteNow = k(mu0, 1 - this.mute, 0.015);
    const rel = 10 ** (-3 / (this.release * sampleRate)), att = 1 / (0.004 * sampleRate), cut = 1 / (0.003 * sampleRate);
    for (const v of this.v) if (v.env > 0 || v.gate || v.next || v.short) this.sing(v, L, R, N, g, x0, x1, sc0, sc1, rel, att, cut);
    const slow = (v, to, tau, amp) => { const e0 = v.env; let e1 = k(e0, to, tau); if (e1 < 1e-5 && !to) e1 = 0; if (!e0 && !e1) return; v.env = e1; this.read(v, L, R, N, g, x0, x1, e0 * amp, e1 * amp); };
    slow(this.bed[0], this.drone, 0.25, 0.5); slow(this.bed[1], this.drone, 0.35, 0.28);
    if (this.wave.want != null && this.wave.env < 0.01) { this.wave.tune(this.wave.want); this.wave.want = null; }
    slow(this.wave, this.waveTo, 0.09, 0.75);
    for (let i = 0; i < N; i++) { const t = i / N, m = (li0 + (li1 - li0) * t) * (mu0 + (mu1 - mu0) * t) * 0.34; L[i] *= m; if (R !== L) R[i] *= m; }
    return true;
  }
  sing(v, L, R, N, g, x0, x1, sc0, sc1, rel, att, cut) {
    let env = v.env; const amp0 = v.level0 ?? v.amp, step = (v.amp - amp0) / N, tone = sc0 > 1e-4 || sc1 > 1e-4;
    for (let i = 0; i < N; i++) {
      if (v.next) { env -= cut; if (env <= 0) { env = 0; v.env = 0; this.start(v, v.next); return this.sing2(v, L, R, i, N, g, x0, x1, att); } }
      else if (v.gate || v.short) { env += att; if (env >= 1) { env = 1; v.short = false; } }
      else { env *= rel; if (env < 1e-5) { env = 0; } }
      if (env === 0) break;
      const t = i / N; this.at(v, x0 + (x1 - x0) * t);
      let l = this.l * (g.l0 + (g.l1 - g.l0) * t), r = this.r * (g.r0 + (g.r1 - g.r0) * t);
      if (tone) { const s = sc0 + (sc1 - sc0) * t; l += (v.p2.run(v.p1.run(l, 0), 0) * 0.62 - l) * s; r += (v.p2.run(v.p1.run(r, 1), 1) * 0.62 - r) * s; }
      const e = env * (amp0 + step * i); L[i] += l * e; if (R !== L) R[i] += r * e;
    }
    v.env = env; v.level0 = v.amp;
  }
  sing2(v, L, R, from, N, g, x0, x1, att) { let env = 0; for (let i = from; i < N; i++) { env = Math.min(1, env + att); const t = i / N; this.at(v, x0 + (x1 - x0) * t); L[i] += this.l * g.l1 * env * v.amp; if (R !== L) R[i] += this.r * g.r1 * env * v.amp; } v.env = env || 1e-6; v.level0 = v.amp; }
  read(v, L, R, N, g, x0, x1, e0, e1) { for (let i = 0; i < N; i++) { const t = i / N, e = e0 + (e1 - e0) * t; this.at(v, x0 + (x1 - x0) * t); L[i] += this.l * (g.l0 + (g.l1 - g.l0) * t) * e; if (R !== L) R[i] += this.r * (g.r0 + (g.r1 - g.r0) * t) * e; } }
  // One stereo sample, cubic between table points, and move the reading point on.
  at(v, x) {
    const p = v.phase, i = p | 0, f = p - i, o = v.level * SIZE * 2, i0 = o + 2 * ((i - 1) & MASK), i1 = o + 2 * i, i2 = o + 2 * ((i + 1) & MASK), i3 = o + 2 * ((i + 2) & MASK), A = this.a, B = this.b;
    const h = (T, c) => { const a = T[i0 + c], b = T[i1 + c], d = T[i2 + c], e = T[i3 + c], m = 0.5 * (d - a), n = a - 2.5 * b + 2 * d - 0.5 * e, q = 0.5 * (e - a) + 1.5 * (b - d); return ((q * f + n) * f + m) * f + b; };
    if (x >= 1) { this.l = h(B, 0); this.r = h(B, 1); } else { this.l = h(A, 0) * (1 - x) + h(B, 0) * x; this.r = h(A, 1) * (1 - x) + h(B, 1) * x; }
    v.phase = p + v.inc; if (v.phase >= SIZE) v.phase -= SIZE;
  }
}
registerProcessor('fringe-voices', Fringe);

// Look-ahead limiter: nothing leaves above CEILING.
const CEILING = 10 ** (-1.5 / 20);
class Limiter extends AudioWorkletProcessor {
  constructor() { super(); this.n = Math.round(0.003 * sampleRate); this.d = [new Float32Array(this.n), new Float32Array(this.n)]; this.want = new Float32Array(this.n).fill(1); this.held = new Float32Array(this.n).fill(1); this.sum = this.n; this.i = 0; this.g = 1; this.rel = 1 - Math.exp(-1 / (0.15 * sampleRate)); }
  process(ins, outs) {
    const a = ins[0], o = outs[0], N = o[0].length, n = this.n;
    for (let s = 0; s < N; s++) {
      const l = a[0]?.[s] ?? 0, r = a[1]?.[s] ?? l, p = Math.max(Math.abs(l), Math.abs(r)), i = this.i;
      this.want[i] = p > CEILING ? CEILING / p : 1;
      let m = 1; if (p > CEILING || this.g < 1) for (let k = 0; k < n; k++) if (this.want[k] < m) m = this.want[k];
      this.g = m < this.g ? m : Math.min(m, this.g + (1 - this.g) * this.rel + 1e-9); // the lowest gain needed in the window, rising slowly
      this.sum += this.g - this.held[i]; this.held[i] = this.g;
      const g = Math.min(1, this.sum / n), dl = this.d[0][i], dr = this.d[1][i]; this.d[0][i] = l; this.d[1][i] = r;
      o[0][s] = Math.max(-CEILING, Math.min(CEILING, dl * g)); if (o[1]) o[1][s] = Math.max(-CEILING, Math.min(CEILING, dr * g));
      this.i = i + 1 === n ? 0 : i + 1;
    }
    if (this.g > 0.99999) { this.g = 1; } 
    return true;
  }
}
registerProcessor('fringe-limiter', Limiter);
