// The parts that need the real wave engines: is the test light faithful, and does the live page work on both?
import { TestLight } from './light.js';
export async function checkLight(check) {
  const v = await import('../gpu/node_modules/vgpu/dist/node.js').catch(async () => { const { createRequire } = await import('node:module'); return import(createRequire(new URL('../gpu/x.js', import.meta.url)).resolve('vgpu/node')); });
  const { FringeCore } = await import('../gpu/core.js'), { default: shaders } = await import('../gpu/dist/shaders.js');
  const gpu = await v.init(), W = 320, H = 300, a = new FringeCore(v, gpu, shaders), b = new TestLight(W, H); a.setSize(W, H);
  const m = new Float32Array(W * H).fill(1); for (let y = 0; y < H; y++) if (Math.abs(y - H / 2) > 6) for (let x = 48; x < 50; x++) m[y * W + x] = 0;
  for (const e of [a, b]) { e.sourceX = 0.06; e.sourceFreq = 60; e.continuousSource = true; e.updateSpeedMap(m); }
  for (let i = 0; i < 150; i++) { v.frame(gpu, f => a.advance(f, 1 / 60)); b.step(1 / 60); }
  const px = await a.curr.color.readFloats({ mipLevel: 0, region: 'all' }); let worst = 0;
  for (const x of [a.tapL, a.tapR, a.detectorX]) { const c = b.readDetectorColumnAt(x), i = Math.floor(x * W); let e = 0, p = 0; for (let y = 0; y < H; y++) { const g = px[(y * W + i) * 4 + 1]; e = Math.max(e, Math.abs(g - c.accum[y])); p = Math.max(p, g); } worst = Math.max(worst, p > 0 ? e / p : 1); }
  gpu.dispose(); check('test light matches the shipped wave shader (within 1%)', worst < 0.01, (worst * 100).toFixed(3) + '%');
}
export async function checkLive(check, { serve, launch }) {
  const s = await serve({ stub: false }), at = `http://localhost:${s.address().port}/?play=1`;
  for (const [name, q, args] of [['WebGL fallback', '&engine=webgl', ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']], ['WebGPU with Cinema', '&look=cinema', ['--enable-unsafe-webgpu', '--use-webgpu-adapter=swiftshader', '--enable-features=Vulkan', '--use-vulkan=swiftshader', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']]]) {
    const b = await launch([...args, '--autoplay-policy=no-user-gesture-required']), p = await b.newPage({ viewport: { width: 300, height: 260 } }), errs = []; p.on('pageerror', e => errs.push(e.message));
    try {
      await p.goto(at + q); await p.waitForFunction(() => window.__f?.k, null, { timeout: 90000 }); await p.waitForTimeout(3000); await p.mouse.click(150, 60);
      await p.waitForFunction(() => window.__f.a?.running, null, { timeout: 60000 });
      const r = await p.evaluate(async () => {
        const e = __f.a, an = e.ctx.createAnalyser(); an.fftSize = 2048; (e.output ?? e.gainNode).connect(an); const x = new Float32Array(2048), lv = () => { an.getFloatTimeDomainData(x); return Math.max(...x.map(Math.abs)); };
        const wait = ms => new Promise(r => setTimeout(r, ms)); let light = 0; for (let i = 0; i < 1200 && !light; i++) { await wait(100); light = Math.max(...__f.w.readDetectorColumnAt(__f.w.detectorX).accum); }
        for (let i = 0; i < 600 && !__f.scan.ready; i++) await wait(100); await wait(1500); const before = lv(); window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyG' })); let on = 0; const t = performance.now(); while (performance.now() - t < 1500) { await wait(20); on = Math.max(on, lv()); } window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyG' }));
        return { light, before, on, cinema: __f.w.cinema === true, gpu: !!__f.w.canCinema, button: !!document.getElementById('cinema') };
      });
      const ok = name[3] === 'G' && name[4] === 'L' ? !r.gpu && !r.button : r.gpu && r.cinema;
      check(`${name}: page runs, light reaches the detector, a key sounds`, ok && r.light > 0 && r.on > 0.01 && r.on > 4 * r.before && !errs.length, `engine ${ok ? 'right' : 'wrong'}, light ${r.light > 0 ? 'yes' : 'no'}, level ${r.before.toFixed(3)} then ${r.on.toFixed(3)}${errs.length ? ', ' + errs[0] : ''}`);
    } catch (e) { check(`${name}: page runs`, false, e.message.split('\n')[0] + ' ' + errs.join('; ')); }
    await b.close();
  }
  s.close();
}

// Every knob and button must be on screen, also after the window changes size behind the title screen.
export async function checkLayout(check, { serve, launch }) {
  const s = await serve(), b = await launch();
  for (const [w, h] of [[1280, 720], [700, 540], [420, 700]]) {
    const p = await b.newPage({ viewport: { width: w + 90, height: h } });
    await p.addInitScript('window.__cfg={W:160,H:100}');
    await p.goto(`http://localhost:${s.address().port}/?play=1`); await p.waitForFunction(() => window.__f?.k && document.getElementById('knob-canvas').style.display === 'none');
    await p.setViewportSize({ width: w, height: h }); await p.waitForTimeout(300); await p.mouse.click(w / 2, 60); await p.waitForTimeout(700);
    const r = await p.evaluate(() => { const c = document.getElementById('knob-canvas'), W = innerWidth, hits = __f.u.hitRegions.filter(h => !h.id.startsWith('__')); return { ink: c.width > 0 && c.getContext('2d').getImageData(0, 0, c.width, c.height).data.some(v => v), knobs: __f.k.knobPositions.filter(k => k.x < 15 || k.x > W - 15).length, off: hits.filter(h => h.x < 0 || h.x + h.w > W || h.y < 0 || h.y + h.h > document.getElementById('preset-canvas').clientHeight).map(h => h.id), n: hits.length }; });
    check(`${w} x ${h}: all knobs and buttons are visible`, r.ink && !r.knobs && !r.off.length && r.n === 18, // 6 presets, 8 controls, 4 scenes
      r.ink ? (r.off.length ? 'cut off: ' + r.off.join(', ') : `${r.n} buttons, ${r.knobs} knobs off screen`) : 'no knobs drawn'); await p.close();
  }
  await b.close(); s.close();
}

// Things that go wrong around the instrument must not stop it.
export async function checkRecovery(check, { serve, launch }) {
  const s = await serve({ stub: false }), b = await launch(['--use-angle=swiftshader', '--enable-unsafe-swiftshader']), url = `http://localhost:${s.address().port}/?play=1&engine=webgl`;
  const open = async init => { const p = await b.newPage({ viewport: { width: 300, height: 260 } }); if (init) await p.addInitScript(init); await p.goto(url); await p.waitForFunction(() => window.__f?.k, null, { timeout: 60000 }); await p.mouse.click(150, 60); return p; };
  try { // no AudioWorklet, as on a page served without HTTPS
    const p = await open("Object.defineProperty(BaseAudioContext.prototype, 'audioWorklet', { get: () => undefined })"); await p.waitForTimeout(500);
    const [t0, t1] = await p.evaluate(async () => { const a = __f.w.time; await new Promise(r => setTimeout(r, 1500)); return [a, __f.w.time]; });
    check('without audio the picture still runs', t1 > t0, `${(t1 - t0).toFixed(2)} s of light in 1.5 s`); await p.close();
  } catch (e) { check('without audio the picture still runs', false, e.message.split('\n')[0]); }
  try {
    const p = await open(); await p.waitForFunction(() => window.__f.a?.running, null, { timeout: 60000 });
    const walls = await p.evaluate(async () => {
      const e = __f.w, up = e.updateSpeedMap.bind(e); let last; e.updateSpeedMap = m => { last = m; up(m); };
      __f.u.callbacks.onPreset('draw'); const c = document.getElementById('ui-canvas'), m = (t, x, y) => { const r = c.getBoundingClientRect(); c.dispatchEvent(new MouseEvent(t, { clientX: r.left + x * r.width, clientY: r.top + y * r.height, bubbles: true })); };
      m('mousedown', 0.4, 0.3); m('mousemove', 0.4, 0.7); m('mouseup', 0, 0); window.__last = () => ({ share: last ? last.reduce((n, v) => n + (v === 0), 0) / last.length : 0, fits: last?.length === e.width * e.height }); return window.__last();
    });
    await p.setViewportSize({ width: 420, height: 330 }); await p.waitForTimeout(1500); const after = await p.evaluate(() => window.__last());
    check('a drawing survives a change of window size', walls.share > 0 && after.fits && after.share > walls.share * 0.4, `walls cover ${(walls.share * 100).toFixed(2)}% then ${(after.share * 100).toFixed(2)}%`);
  } catch (e) { check('a drawing survives a change of window size', false, e.message.split('\n')[0]); }
  await b.close();
  const g = await launch(['--enable-unsafe-webgpu', '--use-webgpu-adapter=swiftshader', '--enable-features=Vulkan', '--use-vulkan=swiftshader', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required']);
  try { // the GPU goes away while playing
    const p = await g.newPage({ viewport: { width: 300, height: 260 } }); await p.goto(url.replace('&engine=webgl', '&look=cinema')); await p.waitForFunction(() => window.__f?.k, null, { timeout: 60000 }); await p.mouse.click(150, 60); await p.waitForFunction(() => window.__f.a?.running, null, { timeout: 60000 });
    const was = await p.evaluate(() => { const w = !!__f.w.canCinema; __f.w.gpu.gpu.destroy(); return w; });
    await p.waitForFunction(() => !__f.w.canCinema && Math.max(...__f.w.readDetectorColumnAt(__f.w.detectorX).accum) > 0 && __f.scan.ready, null, { timeout: 60000 }); await p.waitForTimeout(1500);
    const lv = await p.evaluate(async () => { const e = __f.a, an = e.ctx.createAnalyser(); e.output.connect(an); const x = new Float32Array(2048); an.fftSize = 2048; window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyG' })); let on = 0; for (let i = 0; i < 40; i++) { await new Promise(r => setTimeout(r, 25)); an.getFloatTimeDomainData(x); on = Math.max(on, ...x.map(Math.abs)); } return on; });
    check('if the GPU is lost, WebGL takes over and keys still sound', was && lv > 0.01, `level ${lv.toFixed(3)}`);
  } catch (e) { check('if the GPU is lost, WebGL takes over and keys still sound', false, e.message.split('\n')[0]); }
  await g.close(); s.close();
}
