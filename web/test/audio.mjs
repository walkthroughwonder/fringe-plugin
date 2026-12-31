// npm run test:audio
// Plays the real page (keys, MIDI, mouse) on a virtual clock and measures what the real AudioEngine renders.
// ONLY=pitch,space limits it to some takes. Takes and results are saved in test/out.
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os'; import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { Take, db, cents, hz, bandDiff } from './measure.js';
const here = path.dirname(fileURLToPath(import.meta.url)), web = path.dirname(here), out = path.join(here, 'out'); fs.mkdirSync(out, { recursive: true });
const only = process.env.ONLY?.split(',');

const HOOK = `
window.__f = { get w() { return waveEngine; }, get k() { return knobPanel; }, get a() { return audioEngine; }, get u() { return uiOverlay; }, get scan() { return typeof scan === 'undefined' ? null : scan; } };`;
const STUB = `import { TestLight } from './test/light.js';
export async function createWaveEngine() { return window.__light = new TestLight(window.__cfg.W, window.__cfg.H); }
export const createWebGLEngine = createWaveEngine;`;
const PRETEXT = 'export const prepare = t => t; export const layout = () => ({ height: 14 });';
const types = { '.js': 'text/javascript', '.html': 'text/html' };
export function serve({ stub = true } = {}) {
  const s = http.createServer((q, r) => {
    const u = q.url.split('?')[0], f = path.join(web, u === '/' ? 'index.html' : u);
    r.setHeader('content-type', types[path.extname(f)] ?? 'text/plain');
    if (stub && u === '/wave-engine-gpu.js') return r.end(STUB);
    if (u === '/__pretext.js') return r.end(PRETEXT);
    if (!f.startsWith(web) || !fs.existsSync(f)) { r.statusCode = 404; return r.end(); }
    let d = fs.readFileSync(f, 'utf8');
    if (u === '/main.js') d += HOOK;
    if (u === '/ui-overlay.js') d = d.replace('https://esm.sh/@chenglou/pretext', '/__pretext.js');
    r.end(d);
  });
  return new Promise(ok => s.listen(0, () => ok(s)));
}
export const launch = (args = []) => chromium.launch({ ...(process.env.CHROME ? { executablePath: process.env.CHROME } : { channel: 'chrome' }), args: ['--no-sandbox', ...args] });

// ── The performances ─────────────────────────────────────────────
const key = (code, on, off) => [{ t: on, key: code, down: true }, { t: off, key: code, down: false }];
const midi = (n, v, on, off) => [{ t: on, midi: [0x90, n, v] }, { t: off, midi: [0x80, n, 0] }];
const dry = t => ({ t, knob: 'reverb', to: 0 });
const P = ['double-slit', 'single-slit', 'lens', 'corner', 'draw', 'mach-zehnder'];
const strokes = t => [{ t, stroke: [[0.4, 0.1], [0.4, 0.45]] }, { t: t + 0.05, stroke: [[0.4, 0.55], [0.4, 0.9]] }];
const TAKES = {};
const PITCHES = [['C3', 'KeyZ', 48], ['C4', 'KeyA', 60], ['A4', 'KeyG', 69], ['C6', 'KeyY', 84]];
for (const H of [350, 525, 1080]) for (const sr of [44100, 48000]) TAKES[`pitch-${H}-${sr}`] = { H, sr, secs: 7.2, ev: [dry(0.05), ...PITCHES.flatMap(([, k, n], i) => [...key(k, 1 + i * 1.5, 1.5 + i * 1.5), ...midi(n, 100, 1.75 + i * 1.5, 2.25 + i * 1.5)])] };
const VEL = [30, 45, 64, 80, 100, 127];
TAKES.play = { secs: 20.5, ev: [dry(0.05), ...key('KeyG', 1, 1.6), ...key('KeyG', 2.4, 3.4), ...key('KeyG', 4.4, 4.5), ...VEL.flatMap((v, i) => midi(69, v, 5.4 + i * 0.6, 5.6 + i * 0.6)),
  { t: 9.0, knob: 'release', to: 0.05 }, ...key('KeyG', 9.2, 9.6), { t: 10.1, knob: 'release', to: 0.5 }, ...key('KeyG', 10.3, 10.8), { t: 12, knob: 'release', to: 3 }, ...key('KeyG', 12.2, 12.8),
  { t: 17, knob: 'release', to: 0.2 }, ...[0, 1, 2, 3, 4, 5, 6, 7].flatMap(i => midi(60 + i, 100, 17.2 + i * 0.02, i === 3 ? 18.6 : 19.9))] };
const TAPS = Array.from({ length: 36 }, (_, i) => ({ t: 1 + i * 0.1337, k: ['KeyA', 'KeyD', 'KeyG', 'KeyH', 'KeyW'][i % 5], len: (i % 6) * 0.0038 }));
for (const fps of [60, 120]) TAKES['taps-' + fps] = { fps, secs: 6.2, ev: [dry(0.05), { t: 0.1, knob: 'release', to: 0.05 }, ...TAPS.flatMap(x => key(x.k, x.t, x.t + x.len))] };
// Eight notes are held, then two more arrive together. Later, two keys are tapped within the same audio block.
TAKES.steal = { secs: 5, ev: [dry(0.05), { t: 0.1, knob: 'release', to: 0.2 }, ...[0, 1, 2, 3, 4, 5, 6, 7].flatMap(i => midi(48 + i, 1, 1 + i * 0.02, 2.4)), ...midi(74, 100, 1.5, 2.4), ...midi(81, 100, 1.5, 2.4), ...key('KeyA', 4, 4), ...key('KeyH', 4, 4)] };
TAKES['space'] = { secs: 12, ev: [dry(0.05), ...key('Space', 1, 7)] };
TAKES['space-keys'] = { secs: 12, ev: [dry(0.05), { t: 0.1, knob: 'release', to: 0.05 }, ...key('Space', 1, 7), ...key('KeyG', 4, 4.1), ...key('KeyH', 4.3, 4.4), ...key('KeyG', 4.6, 4.7)] };
const OFFSCALE = [61, 63, 66, 68, 70];
TAKES.scale = { secs: 11, ev: [dry(0.05), ...key('KeyA', 1, 1.7), { t: 2.2, button: 'scale' }, ...key('KeyA', 2.5, 3.2), ...OFFSCALE.flatMap((n, i) => midi(n, 100, 4 + i * 0.7, 4.5 + i * 0.7)), { t: 7.6, button: 'scale' }, ...key('KeyA', 8, 8.7), { t: 9.2, button: 'drone' }, ...key('KeyA', 9.8, 10.8)] };
for (const p of P) TAKES['controls-' + p] = p === 'draw'
  ? { secs: 9.2, ev: [{ t: 0.1, preset: p }, { t: 0.2, read: 'start' }, ...strokes(0.3), { t: 0.5, read: 'before' }, ...key('KeyA', 3.6, 4.3), { t: 4.4, button: 'clearDraw' }, { t: 4.5, knob: 'slit', to: 0.02 }, ...strokes(4.6), { t: 4.8, read: 'after' }, ...key('KeyA', 8.1, 8.8)] }
  : { secs: 16.6, ev: [{ t: 0.1, preset: p === 'single-slit' ? 'lens' : p }, ...(p === 'single-slit' ? [{ t: 0.15, preset: p }] : []), { t: 0.2, read: 'start' }, ...key('KeyA', 3.6, 4.3), { t: 4.4, x: 1, touch: ['speed', 'freq', 'slit', ...(p === 'double-slit' ? ['slitW'] : []), 'volume', 'sens', 'filter', 'reverb', 'release'] }, ...key('KeyA', 8.1, 8.8), { t: 8.88, read: 'before' }, { t: 8.9, x: 1, knob: 'slit', far: true }, { t: 9, read: 'after' }, ...key('KeyA', 12.1, 12.8), ...(p === 'double-slit' ? [{ t: 12.9, x: 1, knob: 'slitW', to: 0.02 }, ...key('KeyA', 15.8, 16.5)] : [])] };
TAKES.launch = { secs: 5.5, ev: [...key('KeyA', 0.5, 1.2), { t: 1.7, x: 1, touch: ['volume', 'sens', 'filter', 'reverb', 'release', 'speed', 'freq'] }, ...key('KeyA', 4.7, 5.4)] };
const KNOBS = [['speed', 1.8, 0.9], ['freq', 95, 60], ['sens', 5, 1], ['filter', 600, 7000], ['volume', 0.05, 0.3], ['reverb', 1, 0], ['release', 2, 0.1]];
TAKES.knobs = { secs: 24.5, ev: [dry(0.05), { t: 0.1, knob: 'release', to: 0.1 }, ...key('KeyA', 1, 1.7), ...KNOBS.slice(0, 3).flatMap(([k, a, b], i) => [{ t: 2 + i * 5.2, x: 1, knob: k, to: a }, ...key('KeyA', 5 + i * 5.2, 5.7 + i * 5.2), { t: 5.9 + i * 5.2, x: 1, knob: k, to: b }]), ...KNOBS.slice(3).flatMap(([k, a, b], i) => [{ t: 18.6 + i * 1.4, x: 1, knob: k, to: a }, ...key('KeyA', 18.8 + i * 1.4, 19.3 + i * 1.4), { t: 19.85 + i * 1.4, x: 1, knob: k, to: b }])] };
TAKES.lfo = { secs: 6.2, ev: [dry(0.05), ...key('KeyA', 1, 1.7), { t: 2, x: 1, lfo: 0, set: { targetIdx: 6, rate: 2.3, depth: 0.8 } }, { t: 2, x: 1, lfo: 1, set: { targetIdx: 5, rate: 3.1, depth: 0.8 } }, ...key('KeyA', 2.6, 4.3), { t: 4.53, x: 1, lfo: 0, set: { rate: 0 } }, { t: 4.53, x: 1, lfo: 1, set: { depth: 0 } }, ...key('KeyA', 5.4, 6.1)] };
// The light itself drifts, so every "does this knob change the sound?" is judged against a twin: the same performance at the same moment without the change.
for (const n of ['launch', 'knobs', 'lfo', ...P.filter(p => p !== 'draw').map(p => 'controls-' + p)]) TAKES[n + '~'] = { ...TAKES[n], ev: TAKES[n].ev.filter(e => !e.x) };
TAKES['lfo-freq'] = { secs: 4, ev: [{ t: 0.5, lfo: 0, set: { targetIdx: 1, rate: 3, depth: 0.6 } }, { t: 1.4, read: 'during' }, { t: 2.13, lfo: 0, set: { rate: 0 } }, { t: 3, read: 'after' }] };
TAKES.buttons = { secs: 22, ev: [dry(0.05), ...key('KeyA', 0.5, 14.5), { t: 1.5, button: 'stopStart' }, { t: 7, button: 'stopStart' }, { t: 10, button: 'playPause' }, { t: 10.6, button: 'playPause' }, { t: 11.5, button: 'freeze' }, { t: 14.6, button: 'freeze' }, { t: 16, button: 'pulse' }] };
TAKES.loud = { secs: 23, ev: [{ t: 0.05, knob: 'volume', to: 1 }, { t: 0.06, knob: 'filter', to: 12000 }, { t: 0.07, knob: 'reverb', to: 1 }, { t: 0.08, button: 'drone' }, ...P.flatMap((p, i) => [...(i === 1 ? [{ t: 0.1 + i * 3.8, preset: p }] : [{ t: 0.1 + i * 3.8, preset: p }]), { t: 0.2 + i * 3.8, knob: 'sens', to: 5 }, ...key('Space', 0.3 + i * 3.8, 2.8 + i * 3.8), ...[36, 48, 55, 60, 64, 67, 72, 79].flatMap(n => midi(n, 127, 1.6 + i * 3.8, 3.7 + i * 3.8))])] };
TAKES.steady = { secs: 34, ev: [dry(0.05), ...P.flatMap((p, i) => [{ t: 0.1 + i * 5.6, preset: p }, ...(p === 'draw' ? strokes(0.3 + i * 5.6) : []), ...key('KeyA', 3.3 + i * 5.6, 5.4 + i * 5.6)])] };

// LISTEN=1 (npm run listen) renders five short clips to test/out/listen instead.
if (process.env.LISTEN) {
  for (const n of Object.keys(TAKES)) delete TAKES[n];
  const up = { t: 0.05, knob: 'volume', to: 0.65 }, L = (n, secs, ev) => { TAKES['listen-' + n] = { secs, W: 480, ev: [up, ...ev] }; };
  const row = 'KeyZ KeyC KeyV KeyB KeyN KeyC KeyM KeyV KeyK KeyB KeyL KeyN KeyA KeyG KeyH KeyG KeyD KeyA'.split(' ');
  L('1-in-tune', 9, row.flatMap((k, i) => key(k, 0.4 + i * 0.32, 0.4 + i * 0.32 + (i === row.length - 1 ? 1.2 : 0.22))));
  L('2-velocity-and-chords', 12, [{ t: 0.1, preset: 'double-slit' }, { t: 0.2, knob: 'release', to: 1.2 }, ...[[48, 55, 64, 67], [45, 52, 60, 67], [41, 53, 57, 64], [43, 50, 59, 62]].flatMap((c, j) => c.flatMap((n, i) => midi(n, 45 + j * 24, 2.6 + j * 2 + i * 0.05, 4.3 + j * 2)))]);
  L('3-gap-knob-on-a-held-chord', 14, [{ t: 0.1, preset: 'double-slit' }, ...[48, 55, 62, 64].flatMap(n => midi(n, 95, 2.4, 12.5)), ...Array.from({ length: 40 }, (_, i) => ({ t: 3 + i * 0.2, knob: 'slit', to: Math.round((0.105 - 0.085 * Math.sin(i / 39 * Math.PI)) / 0.005) * 0.005 }))]);
  L('4-wavefront-and-drone', 14, [{ t: 0.3, button: 'drone' }, ...key('KeyB', 0.8, 1.6), ...key('Space', 1.8, 5.5), ...'KeyG KeyH KeyG KeyD KeyA KeyD KeyG KeyK'.split(' ').flatMap((k, i) => key(k, 3.6 + i * 0.55, 3.9 + i * 0.55)), ...key('KeyN', 8.6, 8.8), ...key('Space', 9, 9.4)]);
  L('5-lens-with-lfos', 12, [{ t: 0.1, preset: 'lens' }, { t: 0.2, lfo: 0, set: { targetIdx: 6, rate: 0.4, depth: 0.45 } }, { t: 0.2, lfo: 1, set: { targetIdx: 5, rate: 0.9, depth: 0.4 } }, { t: 0.3, knob: 'filter', to: 5000 }, ...'KeyZ KeyB KeyA KeyG KeyH KeyG KeyA KeyB'.split(' ').flatMap((k, i) => key(k, 2.4 + i * 0.5, 3.1 + i * 0.5)), ...['KeyZ', 'KeyB', 'KeyD', 'KeyH'].flatMap(k => key(k, 6.6, 9.6))]);
}

// ── Render ───────────────────────────────────────────────────────
const srv = await serve(), url = `http://127.0.0.1:${srv.address().port}/?play=1`, player = fs.readFileSync(path.join(here, 'player.js'), 'utf8');
const names = Object.keys(TAKES).filter(n => !only || only.some(o => n.startsWith(o))).sort((a, b) => TAKES[b].secs * (TAKES[b].H ?? 525) - TAKES[a].secs * (TAKES[a].H ?? 525));
const T = {}, queue = [...names]; const t00 = Date.now();
await Promise.all(Array.from({ length: Math.min(queue.length, Math.max(1, Math.min(6, os.cpus().length))) }, async () => {
  const b = await launch();
  while (queue.length) {
    const name = queue.shift(), k = TAKES[name], cfg = { W: k.W ?? 320, H: k.H ?? 525, sr: k.sr ?? 48000, fps: k.fps ?? 60, secs: k.secs };
    const p = await b.newPage({ viewport: { width: 1280, height: 800 } }); const errs = []; p.on('pageerror', e => errs.push(e.message));
    await p.addInitScript(`window.__cfg=${JSON.stringify(cfg)};` + player);
    try {
      await p.goto(url); let up = false; for (let i = 0; i < 600 && !up; i++) { up = await p.evaluate(() => !!(window.__f?.k && window.__f?.u && window.__f.w && document.getElementById('knob-canvas').style.display === 'none')); if (!up) await new Promise(r => setTimeout(r, 50)); } if (!up) throw new Error('page never started');
      const ev = k.ev.map(e => e.far ? { t: e.t, knob: e.knob, to: { 'double-slit': 0.05, 'single-slit': 0.07, lens: 0.64, corner: 0.14, 'mach-zehnder': 0.07 }[name.slice(9)] } : e);
      const r = await p.evaluate(e => window.__play(e), ev);
      const buf = Buffer.from(r.audio, 'base64'); fs.writeFileSync(path.join(out, name + '.f32'), buf);
      T[name] = new Take(new Float32Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length)), cfg.sr, r.log); T[name].reads = r.reads; if (r.reads) fs.writeFileSync(path.join(out, name + '.json'), JSON.stringify(r.reads)); T[name].errors = [...errs, ...r.errors];
    } catch (e) { T[name] = null; console.log(`! ${name}: ${e.message.split('\n')[0]} ${errs.join('; ')}`); }
    await p.close();
  }
  await b.close();
}));
srv.close();

if (process.env.LISTEN) {
  const { wav } = await import('./measure.js'); fs.mkdirSync(path.join(out, 'listen'), { recursive: true });
  for (const [n, t] of Object.entries(T)) { fs.writeFileSync(path.join(out, 'listen', n.replace('listen-', '') + '.wav'), wav(t.x, t.sr)); console.log(n, 'peak', db(t.peak(0, 99)).toFixed(1), 'dBFS, level', db(t.rms(2, 9)).toFixed(1), 'dB', t.errors.join(' ')); }
  process.exit(0);
}

// ── Judge ────────────────────────────────────────────────────────
const res = []; let item = '';
const check = (what, ok, got) => { res.push({ item, what, ok: !!ok, got }); console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${what}: ${got}`); };
const section = (n, title, need, f) => { if (only && !need.every(k => k in T)) return; item = n; console.log(`\n${n}. ${title}`); if (need.some(k => !T[k])) return check('take rendered', false, 'missing ' + need.filter(k => !T[k])); try { f(); } catch (e) { check('measured', false, e.message); } };
const at = (tk, i) => tk.log.filter(e => ('key' in e && e.down) || ('midi' in e && e.midi[0] === 0x90))[i].at;
const f1 = x => (Number.isFinite(x) ? x.toFixed(1) : String(x));
console.log(`Rendered ${Object.keys(T).length} takes in ${((Date.now() - t00) / 1000).toFixed(0)} s`);

section(1, 'Pitch (within 5 cents)', Object.keys(TAKES).filter(n => n.startsWith('pitch')), () => {
  for (const n of Object.keys(TAKES).filter(n => n.startsWith('pitch'))) {
    const g = PITCHES.flatMap(([, , m], i) => [0, 1].map(j => { const a = at(T[n], i * 2 + j); return cents(T[n].pitch(a + 0.1, a + 0.48), hz(m)); }));
    const w = Math.max(...g.map(Math.abs)); check(n.replace('pitch-', 'height ').replace(/-(\d+)$/, ', $1 Hz'), w < 5, `worst ${f1(w)} cents (C3 C4 A4 C6, keyboard then MIDI: ${g.map(f1).join(' ')})`);
    check('  keyboard and MIDI agree', PITCHES.every((_, i) => Math.abs(g[2 * i] - g[2 * i + 1]) < 2), `largest gap ${f1(Math.max(...PITCHES.map((_, i) => Math.abs(g[2 * i] - g[2 * i + 1]))))} cents`);
  }
});
const speak = (t, a, b) => { const lim = 0.1 * t.peak(a, b); if (lim < 1e-5) return Infinity; for (let i = Math.round(a * t.sr) * 2; i < t.x.length; i++) if (Math.abs(t.x[i]) > lim) return i / 2 / t.sr - a; return Infinity; };
section(2, 'Response (under 30 ms from key to sound)', ['play'], () => { const t = T.play, a = at(t, 0), s = speak(t, a, a + 0.55); check('A4 reaches a tenth of its peak', s < 0.03, s === Infinity ? 'silent for the whole 0.55 s note' : f1(s * 1000) + ' ms'); });
section(3, 'Dynamics', ['play'], () => {
  const t = T.play, h = at(t, 1), p = at(t, 2), d = db(t.peak(p, p + 0.4)) - db(t.peak(h, h + 1)); check('100 ms tap against a held note (within 6 dB)', Math.abs(d) < 6 && t.peak(p, p + 0.4) > 1e-4, f1(d) + ' dB');
  const v = VEL.map((_, i) => { const a = at(t, 3 + i); return db(t.peak(a, a + 0.25)); }); const span = v.at(-1) - v[0];
  check('velocity 30 to 127 (20 to 35 dB)', span >= 20 && span <= 35, f1(span) + ' dB'); check('rises at every step', v.every((x, i) => !i || x > v[i - 1] + 0.5), v.map(f1).join(' '));
});
section(4, 'Playing', ['play', 'taps-60', 'taps-120', 'space', 'space-keys'], () => {
  const t = T.play, a = at(t, 12), lv = [...Array(8).keys()].map(i => db(t.tone(hz(60 + i), a + 0.5, a + 1.3))), top = Math.max(...lv); // 12 = first note of the cluster
  check('8 notes at once', lv.every(x => x > top - 6 && x > -70), lv.map(f1).join(' ') + ' dB');
  const o = at(t, 12) - 17.2 + 18.6, d = db(t.tone(hz(63), a + 0.5, a + 1.3)) - db(t.tone(hz(63), o + 0.35, o + 1.2)), keep = db(t.tone(hz(60), a + 0.5, a + 1.3)) - db(t.tone(hz(60), o + 0.35, o + 1.2));
  check('MIDI note-off stops one note, others stay', d > 40 && Math.abs(keep) < 3, `released note fell ${f1(d)} dB, a held one ${f1(keep)} dB`);
  const s = T.space, k = T['space-keys'], b0 = s.rms(5.6, 6.9), b1 = k.rms(5.6, 6.9);
  check('held Space sounds', db(b0) > -50, f1(db(b0)) + ' dBFS'); check('  and still does after three keys (within 1.5 dB)', db(b0) > -50 && Math.abs(db(b1 / b0)) < 1.5, f1(db(b1)) + ' dBFS');
  const sp = speak(s, at(s, 0), at(s, 0) + 5.5); check('  as a wavefront that travels first (over 0.5 s)', sp > 0.5 && sp < 5, f1(sp * 1000) + ' ms'); check('  and fades once released', db(s.rms(11, 11.9) / b0) < -30, f1(db(s.rms(11, 11.9) / b0)) + ' dB');
  for (const r of [60, 120]) { const x = T['taps-' + r], pk = x.peak(0.9, 6.2); let n = 0; TAPS.forEach((_, i) => { const a = at(x, i), hit = x.peak(a, a + 0.045), before = x.peak(a - 0.02, a); if (pk > 1e-4 && hit > 0.1 * pk && hit > 3 * before) n++; }); check(`0 to 19 ms taps heard at ${r} Hz`, n === TAPS.length, `${n} of ${TAPS.length}`); }
});
section('4b', 'Notes that arrive together', ['steal'], () => {
  const t = T.steal, a = at(t, 8), lv = [74, 81].map(n => db(t.tone(hz(n), a + 0.1, a + 0.8))); check('two new notes over eight held ones both sound', Math.abs(lv[0] - lv[1]) < 12 && Math.min(...lv) > -60, lv.map(f1).join(' ') + ' dB');
  const b = at(t, 10), tp = [60, 72].map(n => db(t.tone(hz(n), b, b + 0.1))), quiet = db(t.rms(b - 0.1, b - 0.01)); check('two taps in the same instant both sound', Math.min(...tp) > -60 && quiet < -60, tp.map(f1).join(' ') + ' dB');
});
section(5, 'Release (60 dB in the time on the knob, within 20%)', ['play'], () => {
  const t = T.play; [[0.05, 9, 9.6, 9.2], [0.5, 10, 10.8, 10.3], [3, 11, 12.8, 12.2]].forEach(([T60, i, off, on]) => {
    const r = at(t, i) + off - on, win = 4 / 440, ref = t.rms(r - 0.1, r - 0.002); let e = Infinity;
    if (ref > 1e-4) for (let x = r; x < Math.min(r + 4.2, t.n / t.sr); x += 0.001) if (t.rms(x - win / 2, x + win / 2) < ref * 1e-3) { e = x - r; break; }
    check(`knob at ${T60} s`, Math.abs(e / T60 - 1) < 0.2, e === Infinity ? 'never fell 60 dB' : e.toFixed(3) + ' s');
  });
});
section(6, 'Scale and Drone', ['scale'], () => {
  const t = T.scale, penta = [0, 2, 4, 7, 9], got = OFFSCALE.map((_, i) => { const a = at(t, 2 + i); return 69 + cents(t.pitch(a + 0.1, a + 0.48), 440) / 100; });
  check('C#4 D#4 F#4 G#4 A#4 land on C pentatonic', got.every((g, i) => Math.abs(g - Math.round(g)) < 0.05 && penta.includes(((Math.round(g) % 12) + 12) % 12) && Math.abs(g - OFFSCALE[i]) < 1.6), got.map(g => (Number.isFinite(g) ? 'C C# D D# E F F# G G# A A# B'.split(' ')[((Math.round(g) % 12) + 12) % 12] + (Math.floor(Math.round(g) / 12) - 1) : '?')).join(' '));
  const b = i => { const a = at(t, i); return t.bands(a + 0.15, a + 0.65); }, off = b(0), on = b(1), off2 = b(7), dr = b(8);
  const pc = cents(t.pitch(at(t, 1) + 0.1, at(t, 1) + 0.6), hz(60)); check('a keyboard note keeps its pitch', Math.abs(pc) < 5, f1(pc) + ' cents');
  check('Scale changes a band by 6 dB or more', bandDiff(off, on) >= 6, f1(bandDiff(off, on)) + ' dB'); check('Drone changes a band by 6 dB or more', bandDiff(off2, dr) >= 6, f1(bandDiff(off2, dr)) + ' dB');
});
section(7, 'Controls', ['launch', 'launch~', 'knobs', 'knobs~', 'lfo', 'lfo~', 'lfo-freq', ...P.map(p => 'controls-' + p), ...P.filter(p => p !== 'draw').map(p => 'controls-' + p + '~')], () => {
  const nb = (t, i, d = 0.65) => { const a = at(t, i); return t.bands(a + 0.15, a + d); }, lv = t => db(t.peak(0, t.n / t.sr)) > -60, twin = (n, i, d) => bandDiff(nb(T[n], i, d), nb(T[n + '~'], i, d));
  { const d = twin('launch', 1); check('at launch the sound matches the knobs (within 1.5 dB)', lv(T.launch) && d < 1.5, f1(d) + ' dB'); }
  for (const p of P.filter(p => p !== 'draw')) { const n = 'controls-' + p, t = T[n], d = twin(n, 1), e = twin(n, 2), lab = t.reads?.start?.slit?.label, mv = t.reads.before.optics !== t.reads.after.optics;
    check(`${p}: matches its knobs after the change (within 1.5 dB)`, lv(t) && d < 1.5, f1(d) + ' dB'); check(`${p}: "${lab}" moves the optics and is audible (3 dB or more)`, mv && e >= 3, mv ? f1(e) + ' dB' : 'optics do not move');
    if (p === 'double-slit') { const g = bandDiff(nb(t, 2), nb(t, 3)); check(`${p}: "Width" is audible`, g >= 3, f1(g) + ' dB'); } else check(`${p}: "Width" is shown as unavailable`, t.reads?.start?.slitW?.off === true, t.reads?.start?.slitW?.off ? 'dimmed' : 'looks live but does nothing of its own'); }
  { const t = T['controls-draw'], d = bandDiff(nb(t, 0), nb(t, 1)), mv = t.reads.before.optics !== t.reads.after.optics; check('draw: "Brush" changes the stroke and is audible', mv && d >= 3, mv ? f1(d) + ' dB' : 'the stroke is the same'); }
  { const t = T.knobs, w = T['knobs~']; KNOBS.forEach(([k], i) => { const a = at(t, i + 1); let d; const lvl = (x, y) => db(t.rms(a + x, a + y)) - db(w.rms(a + x, a + y)); if (k === 'reverb' || k === 'release') d = lvl(0.72, 0.9); else if (k === 'volume') d = lvl(0.15, 0.45); else d = twin('knobs', i + 1, k === 'filter' ? 0.45 : 0.65); check(`"${k}" is audible`, Math.abs(d) >= 3, f1(d) + ' dB'); }); }
  { let m = 0; const a = at(T.lfo, 1); for (let i = 0; i < 5; i++) m = Math.max(m, bandDiff(T.lfo.bands(a + 0.2 + i * 0.27, a + 0.45 + i * 0.27), T['lfo~'].bands(a + 0.2 + i * 0.27, a + 0.45 + i * 0.27))); check('LFOs on Filter and Sens move the sound', m >= 3, f1(m) + ' dB'); const d = twin('lfo', 2); check('  and return to the knobs when off (within 1.5 dB)', lv(T.lfo) && d < 1.5, f1(d) + ' dB');
    const r = T['lfo-freq'].reads; check('an LFO on Freq lets go of the light when off', r.during.freqNow !== r.during.freq.value && Math.abs(r.after.freqNow - r.after.freq.value) < 1e-6, `knob ${r.after.freq.value}, light ${r.after.freqNow.toFixed(1)}`); }
});
section('7b', 'Buttons', ['buttons'], () => {
  const t = T.buttons, on = t.rms(1, 1.45), r = (a, b) => db(t.rms(a, b) / on);
  check('STOP: the sound fades as the last light passes', r(1.6, 1.8) > -3 && r(6.3, 6.9) < -20, `${f1(r(1.6, 1.8))} dB at once, ${f1(r(6.3, 6.9))} dB after 5 s`); check('START: it comes back', Math.abs(r(9.4, 9.9)) < 1.5, f1(r(9.4, 9.9)) + ' dB');
  check('PAUSE silences, PLAY returns', r(10.2, 10.55) < -40 && Math.abs(r(10.8, 11.4)) < 1.5, `${f1(r(10.2, 10.55))} dB, then ${f1(r(10.8, 11.4))} dB`);
  const d = bandDiff(t.bands(12, 12.6), t.bands(13.8, 14.4)); check('FREEZE holds the timbre still', d < 0.5 && Math.abs(r(13.8, 14.4)) < 1.5, f1(d) + ' dB of change');
  const s = speak(t, 16, 21.5); check('PULSE sends one wavefront: silence, a swell, silence', s > 0.5 && s < 3 && db(t.peak(16, 19)) > -45 && t.rms(21, 21.9) < 0.03 * t.rms(16 + s, 16 + s + 0.3), `heard after ${f1(s)} s at ${f1(db(t.peak(16, 19)))} dBFS`);
});
section(8, 'Output', ['loud', 'steady'], () => {
  const l = T.loud; P.forEach((p, i) => { const x = db(l.peak(0.1 + i * 3.8, Math.min(23, 0.1 + (i + 1) * 3.8))); check(`${p} at full volume, 8 notes, Space, Drone (never above -1 dBFS)`, x <= -1 && x > -40, f1(x) + ' dBFS'); });
  const t = T.steady; P.forEach((p, i) => { const a = at(t, i), w = 8 / hz(60); let lo = Infinity, hi = 0; for (let x = a + 0.4; x < a + 2.05; x += 0.005) { const r = t.rms(x, x + w); lo = Math.min(lo, r); hi = Math.max(hi, r); } const f = db(hi / lo); check(`${p}: held-note flutter (under 1 dB)`, f < 1 && hi > 1e-3, f1(f) + ' dB'); });
  const a = at(t, 0), L = t.ch(0, a + 0.4, a + 2), R = t.ch(1, a + 0.4, a + 2); let lr = 0, ll = 0, rr = 0; for (let i = 0; i < L.length; i++) { lr += L[i] * R[i]; ll += L[i] ** 2; rr += R[i] ** 2; } const c = lr / Math.sqrt(ll * rr); check('left/right correlation on Double Slit (below 0.8)', c < 0.8, c.toFixed(2));
});
if (!only || only.includes('also')) { // ONLY=also runs just this part
  console.log('\nAlso'); item = 'also';
  const errs = Object.entries(T).flatMap(([n, t]) => t?.errors?.length ? [n + ': ' + t.errors[0]] : []); check('no page errors in any take', !errs.length, errs.length ? errs.slice(0, 3).join('; ') : 'none');
  const { checkLight, checkLive, checkLayout, checkRecovery } = await import('./also.mjs'); await checkLight(check); await checkLive(check, { serve, launch }); await checkLayout(check, { serve, launch }); await checkRecovery(check, { serve, launch });
}
const bad = res.filter(r => !r.ok).length; console.log(`\n${res.length - bad} passed, ${bad} failed`); fs.writeFileSync(path.join(out, 'results.json'), JSON.stringify(res, null, 1)); process.exitCode = bad ? 1 : 0;
