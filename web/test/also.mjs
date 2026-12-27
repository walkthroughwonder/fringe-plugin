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
  for (const [name, q, args] of [['WebGL fallback', '&engine=webgl', ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']], ['WebGPU with Cinema', '&look=cinema', ['--enable-unsafe-webgpu', '--use-webgpu-adapter=swiftshader', '--enable-features=Vulkan', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']]]) {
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
