// Fringe on WebGPU, without any page around it, so it also runs in Node for tests.
// `v` is the vgpu module.
export const EFFECTS = [
  'Normal mapping', 'Ambient occlusion', 'Soft shadows', 'Planar reflection', 'Fresnel rim light', 'Volumetric fog',
  'Emissive bloom', 'Global illumination', 'Subsurface scattering', 'Ray tracing', 'Depth of field', 'Motion blur',
  'Caustics', 'Specular highlights', 'Volumetric lighting', 'Chromatic aberration', 'Film grain',
];
export const ALL = 2 ** EFFECTS.length - 1;
const SUBSTEPS = 12;
const sub = (a, b) => a.map((x, i) => x - b[i]);
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = a => { const l = Math.hypot(...a); return a.map(x => x / l); };

export class FringeCore {
  constructor(v, gpu, shaders) {
    this.v = v; this.gpu = gpu;
    this.width = 0; this.height = 0;
    this.time = 0; this.simTime = 0; this._owed = 0;
    this.speedMultiplier = 0.9;
    this.sourceFreq = 35; this.sourceX = -0.38; this.sourceType = 'plane'; this.continuousSource = true;
    this.detectorX = 0.92; this.tapL = 0.84; this.tapR = 0.88; this.detectorSensitivity = 1;
    this.lfoRate = 0; this.lfoDepth = 0;
    this.envelopeRelease = 0.5; this._envelopeLevel = 1; this._releasing = false;
    this.sourceAmplitude = 0.02; this.saturation = 1.5;
    this.cinema = false; this.fx = ALL; this.look = [0, 0]; this._gaze = [0, 0]; this._was = null;
    this.e = Object.fromEntries(Object.entries(shaders).map(([k, s]) => [k, v.effect(gpu, s)]));
    // One effect object per blur pass: each keeps its own bindings.
    this._shaders = shaders; this._blurs = [];
    this.samp = v.sampler(gpu, { minFilter: 'linear', magFilter: 'linear' });
  }
  setSize(w, h) {
    if (w === this.width && h === this.height) return false;
    const { v, gpu } = this;
    for (const t of this._targets ?? []) for (const c of t.colors) c.destroy();
    this.speedTex?.destroy();
    this._targets = [];
    const T = (s, format, k = 1) => { const t = v.target(gpu, { size: [Math.max(1, Math.floor(w * k)), Math.max(1, Math.floor(h * k))], format, label: s }); this._targets.push(t); return t; };
    this.width = w; this.height = h;
    [this.curr, this.prev, this.out] = ['a', 'b', 'c'].map(s => T(s, 'rgba32float'));
    this.sceneT = T('scene', 'rgba8unorm');
    this.bloomA = T('bloomA', 'rgba8unorm', 0.5); this.bloomB = T('bloomB', 'rgba8unorm', 0.5);
    this.surfT = T('surface', 'rgba16float');
    this.giA = T('giA', 'rgba16float', 0.125); this.giB = T('giB', 'rgba16float', 0.125);
    this.shot = T('shot', 'rgba16float', 0.8); this.lensT = T('lens', 'rgba16float', 0.8);
    this.hotA = T('hotA', 'rgba16float', 0.25); this.hotB = T('hotB', 'rgba16float', 0.25);
    this.speedTex = v.texture(gpu, { kind: '2d', size: [w, h], format: 'r32float', usage: ['texture_binding', 'copy_dst'] });
    this.updateSpeedMap(null);
    this._was = null; this._epoch = (this._epoch ?? 0) + 1;
    return true;
  }
  updateSpeedMap(map) {
    const n = this.width * this.height;
    if (map && map.length !== n) return; // built for another size; the resize callback rebuilds it
    const data = map ?? new Float32Array(n).fill(1);
    this.gpu.gpu.queue.writeTexture({ texture: this.speedTex.gpu }, data, { bytesPerRow: this.width * 4 }, [this.width, this.height]);
  }
  reset() {
    this.time = 0; this.simTime = 0; this._owed = 0;
    this._epoch++;
    this._clear = true;
    this.updateSpeedMap(null);
  }
  _uniforms() {
    return { res: [this.width, this.height], speedMult: this.speedMultiplier, freq: this.sourceFreq, sourceX: this.sourceX,
      mode: this.sourceType === 'point' ? 1 : 0, sens: this.detectorSensitivity, det: [this.tapL, this.tapR, this.detectorX] };
  }
  advance(frame, dt) {
    this.time += dt;
    this._owed = Math.min(this._owed + Math.max(0, dt) * 60 * SUBSTEPS, 3 * SUBSTEPS);
    const due = Math.floor(this._owed + 1e-6);
    this._owed = Math.max(0, this._owed - due);
    if (this._clear) { this._clear = false; for (const t of [this.curr, this.prev, this.out]) frame.pass({ target: t, clear: [0, 0, 0, 0] }, () => {}); }
    const fixed = this._uniforms(), simDt = 1 / 60;
    for (let i = 0; i < due; i++) {
      this.simTime += simDt / SUBSTEPS;
      if (this.continuousSource && !this._releasing) this._envelopeLevel += (1 - this._envelopeLevel) * 0.1;
      else {
        this._releasing = !this.continuousSource;
        this._envelopeLevel = Math.max(0, this._envelopeLevel - simDt / Math.max(0.05, this.envelopeRelease));
      }
      this.e.wave.set({ curr: this.curr, prev: this.prev, speed: this.speedTex,
        params: { ...fixed, time: this.simTime, on: this.continuousSource ? 1 : 0, amp: this.sourceAmplitude * this._envelopeLevel } });
      frame.pass(this.out, this.e.wave);
      [this.prev, this.curr, this.out] = [this.curr, this.out, this.prev];
    }
  }
  _blur(frame, src, dst, px) {
    const k = this._n++;
    const b = this._blurs[k] ??= this.v.effect(this.gpu, this._shaders.blur);
    b.set({ src, samp: this.samp, params: { px } });
    frame.pass(dst, b);
  }
  _extract(frame, src, dst, threshold) {
    const k = '_x' + this._n++;
    const x = this[k] ??= this.v.effect(this.gpu, this._shaders.extract);
    x.set({ src, samp: this.samp, params: { threshold } });
    frame.pass(dst, x);
  }
  draw(frame, screen) {
    this._n = 0;
    const { e, samp, width: w, height: h } = this, res = [w, h];
    e.flat.set({ curr: this.curr, speed: this.speedTex, params: { res, detectorX: this.detectorX, sourceX: this.sourceX, saturation: this.saturation } });
    frame.pass(this.sceneT, e.flat);
    if (!this.cinema) {
      const [bw, bh] = this.bloomA.size;
      this._extract(frame, this.sceneT, this.bloomA, 0.45);
      this._blur(frame, this.bloomA, this.bloomB, [2 / bw, 0]); this._blur(frame, this.bloomB, this.bloomA, [0, 2 / bh]);
      this._blur(frame, this.bloomA, this.bloomB, [4 / bw, 0]); this._blur(frame, this.bloomB, this.bloomA, [0, 4 / bh]);
      e.composite.set({ scene: this.sceneT, glow: this.bloomA, samp, params: { bloom: 0.25 } });
      frame.pass(screen, e.composite);
      this._was = null;
      return;
    }
    const on = i => (this.fx >> i) & 1;
    e.surface.set({ curr: this.curr, speed: this.speedTex, params: { res } });
    frame.pass(this.surfT, e.surface);
    // Indirect light: the glowing field, blurred until it reads as illumination.
    const [gw, gh] = this.giA.size;
    this._extract(frame, this.sceneT, this.giA, -1);
    for (const r of [1.2, 2.4]) { this._blur(frame, this.giA, this.giB, [r / gw, 0]); this._blur(frame, this.giB, this.giA, [0, r / gh]); }
    const cam = this._camera(), was = this._was ?? cam, aspect = w / h, seed = (this.time * 97) % 1000;
    e.cinema.set({ surf: this.surfT, scene: this.sceneT, glow: this.giA, samp, params: { ...cam.basis, size: this.shot.size, aspect, time: this.time, fx: this.fx } });
    frame.pass(this.shot, e.cinema);
    let img = this.shot;
    if (on(10) || on(11)) {
      e.lens.set({ src: img, samp, params: { ...cam.basis, eye0: was.basis.eye, right0: was.basis.right, up0: was.basis.up, ahead0: was.basis.ahead,
        size: this.shot.size, aspect, focus: cam.focus, shutter: on(11) ? 1.6 : 0, aperture: on(10) ? 0.016 : 0, seed } });
      frame.pass(this.lensT, e.lens); img = this.lensT;
    }
    this._was = cam;
    const [hw, hh] = this.hotA.size;
    this._extract(frame, img, this.hotA, 0.75);
    for (const r of [1, 2.2, 4]) { this._blur(frame, this.hotA, this.hotB, [r / hw, 0]); this._blur(frame, this.hotB, this.hotA, [0, r / hh]); }
    e.finish.set({ src: img, glow: this.hotA, samp, params: { size: screen.size, bloom: on(6) ? 0.55 : 0, fringe: on(15) ? 0.022 : 0, grain: on(16) ? 0.035 : 0, seed } });
    frame.pass(screen, e.finish);
  }
  _camera() {
    for (const i of [0, 1]) this._gaze[i] += (this.look[i] - this._gaze[i]) * 0.07;
    const A = this.width / this.height;
    const yaw = 0.16 * Math.sin(this.time * 0.13) - 0.10 + this._gaze[0] * 0.45, pitch = 0.62 - this._gaze[1] * 0.28;
    const at = [A * 0.42, 0.0, 0.53], far = 0.90;
    const eye = [at[0] + Math.sin(yaw) * Math.cos(pitch) * far, at[1] + Math.sin(pitch) * far, at[2] + Math.cos(yaw) * Math.cos(pitch) * far];
    const ahead = unit(sub(at, eye)), right = unit(cross(ahead, [0, 1, 0])), up = cross(right, ahead);
    return { focus: far * 1.0, basis: { eye: [...eye, 0], right: [...right, 0], up: [...up, 0], ahead: [...ahead, 1.75] } };
  }
}
