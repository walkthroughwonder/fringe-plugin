// Compares this port with wave-engine.js (run in headless Chrome), checks stereo, timing and every effect.
// Needs Chrome plus `npm install --no-save playwright`. STILLS=1 also writes pictures to out/.
import http from 'node:http'; import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs'; import assert from 'node:assert/strict';
import * as v from 'vgpu/node'; import { PNG } from 'pngjs'; import { FringeCore, EFFECTS, ALL } from './core.js'; import shaders from './dist/shaders.js';
const W = 480, H = 300, FRAMES = 150;
function slits(w, h) {
  const m = new Float32Array(w * h).fill(1), box = (x, y, bw, bh) => { for (let j = Math.max(0, Math.floor(y * h)); j < Math.min(h, Math.floor((y + bh) * h)); j++) for (let i = Math.floor(x * w); i < Math.floor((x + bw) * w); i++) m[j * w + i] = 0; };
  const sep = 0.105, s = 0.06; box(0.15, 0, 0.006, 0.5 - sep / 2 - s / 2); box(0.15, 0.5 - sep / 2 + s / 2, 0.006, sep - s); box(0.15, 0.5 + sep / 2 + s / 2, 0.006, 1); return m;
}
const setup = (e, w, h) => { e.sourceX = 0.06; e.sourceFreq = 93; e.detectorSensitivity = 4.5; e.updateSpeedMap(slits(w, h)); };
const gpu = await v.init();
const core = (w = W, h = H) => { const c = new FringeCore(v, gpu, shaders); c.setSize(w, h); setup(c, w, h); return c; };
const run = (c, n, dt = 1 / 60) => { for (let i = 0; i < n; i++) v.frame(gpu, f => c.advance(f, dt)); };
const floats = t => t.color.readFloats({ mipLevel: 0, region: 'all' });
const shoot = async (c, fx, w, h) => { c.fx = fx; c._gaze = [0.3, 0]; c.look = [0.3, 0]; c._was = null; const cam = c._camera(); c._gaze = [0.26, 0.02]; c._was = c._camera(); c._gaze = [0.3, 0]; void cam;
  const t = v.target(gpu, { size: [w, h] }); v.frame(gpu, f => c.draw(f, t)); return t.color.read({ mipLevel: 0, region: 'all' }); };
if (process.env.STILLS !== 'only') {
const ref = core(); run(ref, FRAMES);
const mine = await floats(ref.curr);
const screen = v.target(gpu, { size: [W, H] }); v.frame(gpu, f => ref.draw(f, screen));
const flat = await screen.color.read({ mipLevel: 0, region: 'all' });

// 1. Against WebGL
let chromium; try { ({ chromium } = await import('playwright')); } catch { console.log('playwright missing: WebGL comparison skipped'); }
if (chromium) {
  const js = readFileSync(new URL('../wave-engine.js', import.meta.url));
  const srv = http.createServer((q, r) => { if (q.url === '/w.js') { r.setHeader('content-type', 'text/javascript'); r.end(js); } else { r.setHeader('content-type', 'text/html'); r.end(`<body style="margin:0"><canvas id=c style="width:${W}px;height:${H}px;display:block"></canvas>`); } }).listen(0);
  const b = await chromium.launch({ executablePath: process.env.CHROME ?? (existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : undefined), args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox'] });
  const p = await b.newPage(); await p.goto(`http://127.0.0.1:${srv.address().port}/`);
  const got = await p.evaluate(async ([map, n, W, H]) => {
    const { WaveEngine } = await import('/w.js'); const e = new WaveEngine(document.getElementById('c'));
    e.sourceX = 0.06; e.sourceFreq = 93; e.detectorSensitivity = 4.5; e.updateSpeedMap(new Float32Array(map));
    for (let i = 0; i < n; i++) e.step(1 / 60);
    const gl = e.gl, px = new Uint8Array(W * H * 4); gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px);
    const f = new Float32Array(W * H * 4); gl.bindFramebuffer(gl.FRAMEBUFFER, e.currFB); gl.readPixels(0, 0, W, H, gl.RGBA, gl.FLOAT, f);
    return { f: [...f], px: [...px] };
  }, [[...slits(W, H)], FRAMES, W, H]);
  await b.close(); srv.close();
  let worst = 0, peak = 0; for (let i = 0; i < W * H; i++) { worst = Math.max(worst, Math.abs(mine[i * 4] - got.f[i * 4])); peak = Math.max(peak, Math.abs(got.f[i * 4])); }
  let diff = 0, big = 0; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) for (let k = 0; k < 3; k++) { const d = Math.abs(flat[(y * W + x) * 4 + k] - got.px[((H - 1 - y) * W + x) * 4 + k]); diff += d; big = Math.max(big, d); }
  console.log(`WebGL match: field error ${(worst / peak * 100).toFixed(4)}% of peak; picture mean ${(diff / (W * H * 3)).toFixed(3)}/255, worst ${big}/255`);
  assert(peak > 0.01 && worst / peak < 0.01); assert(diff / (W * H * 3) < 1);
}
// 2. Stereo: each voice hears its own signal
const col = x => { let s = 0; const i = Math.floor(x * W); for (let y = 0; y < H; y++) s += mine[(y * W + i) * 4 + 2]; return s / H; };
const [L, R, C] = [col(0.84), col(0.88), col(0.92)]; console.log(`voices: left ${L.toFixed(3)}, centre ${C.toFixed(3)}, right ${R.toFixed(3)}`); assert(L > 0 && R > 0 && C > 0);
// 3. One second lasts the same at 60 and 120 Hz
const a = core(), b2 = core(); run(a, 60); run(b2, 120, 1 / 120); console.log('steps in one second at 60 and 120 Hz:', Math.round(a.simTime * 720), Math.round(b2.simTime * 720)); assert(Math.abs(a.simTime - b2.simTime) < 0.002);
// 4. Every Cinema effect changes the picture
ref.cinema = true; const full = await shoot(ref, ALL, W, H);
for (let i = 0; i < EFFECTS.length; i++) { const o = await shoot(ref, ALL & ~(1 << i), W, H); let d = 0; for (let k = 0; k < o.length; k++) d += Math.abs(o[k] - full[k]); d /= W * H * 3; console.log(`  ${EFFECTS[i]}: ${d.toFixed(2)}/255 mean change`); assert(d > 0.02, EFFECTS[i]); }
}
if (process.env.STILLS) { mkdirSync('out', { recursive: true }); const w = 1200, h = 720, c = core(w, h); run(c, 260); c.cinema = true;
  const px = await shoot(c, ALL, w, h); const png = new PNG({ width: w, height: h }); png.data.set(px); writeFileSync('out/cinema.png', PNG.sync.write(png));
  c.cinema = false; const p2 = await shoot(c, ALL, w, h); png.data.set(p2); writeFileSync('out/flat.png', PNG.sync.write(png)); }
gpu.dispose(); console.log('ok');
