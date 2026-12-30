// Fringe's wave engine on WebGPU (vgpu). Same interface as WaveEngine in wave-engine.js,
// plus the Cinema look. createWaveEngine() falls back to WebGL 2.
import { WaveEngine } from './wave-engine.js';

class GPUWaveEngine {
  static async create(canvas) {
    const [v, { FringeCore }, { default: shaders }] = await Promise.all([
      import('./gpu/dist/vgpu.js'), import('./gpu/core.js'), import('./gpu/dist/shaders.js')]);
    const gpu = await v.init();
    const core = new FringeCore(v, gpu, shaders);
    const screen = v.surface(gpu, canvas, { dpr: [1, 1.5] });
    core.setSize(...screen.size);
    core.canCinema = true;
    core.canvas = canvas;
    core.onResize = null;
    core.lost = gpu.lost; // resolves if the GPU goes away (driver reset, sleep, a crash)
    let columns = new Map(), asked = new Map();

    core.step = dt => {
      if (core.setSize(...screen.size)) { columns.clear(); if (core.onResize) core.onResize(); }
      v.frame(gpu, frame => { core.advance(frame, dt); core.draw(frame, screen); });
    };
    // Run the light ahead without drawing it. Resolves when the GPU has caught up.
    core.skip = dt => { v.frame(gpu, frame => core.advance(frame, dt)); return gpu.gpu.queue.onSubmittedWorkDone(); };
    // Same call as the WebGL engine, but it never waits for the GPU: it returns the
    // newest column that has arrived and asks for the next one.
    core.readDetectorColumnAt = uvX => {
      const h = core.height, x = Math.floor(uvX * core.width), epoch = core._epoch, at = core.time;
      if (!asked.get(uvX)) {
        asked.set(uvX, true);
        core.curr.color.readFloats({ mipLevel: 0, region: { origin: [x, 0, 0], size: [1, h, 1] } }).then(px => {
          if (epoch !== core._epoch) return;
          const accum = new Float32Array(h), instant = new Float32Array(h);
          for (let i = 0; i < h; i++) { accum[i] = px[i * 4 + 1]; instant[i] = px[i * 4 + 2]; }
          columns.set(uvX, { epoch, accum, instant, at });
        }).catch(() => {}).finally(() => asked.set(uvX, false));
      }
      const c = columns.get(uvX);
      return c && c.epoch === epoch ? c : { accum: new Float32Array(h), instant: new Float32Array(h) };
    };
    core.readDetectorColumn = () => core.readDetectorColumnAt(core.detectorX);
    return core;
  }
}

// A canvas keeps its first context type, so WebGL needs a fresh one.
export function createWebGLEngine(canvas) {
  const fresh = canvas.cloneNode(); canvas.replaceWith(fresh);
  return new WaveEngine(fresh);
}

export async function createWaveEngine(canvas) {
  const forced = new URLSearchParams(location.search).get('engine');
  if (navigator.gpu && forced !== 'webgl') {
    try { return await GPUWaveEngine.create(canvas); }
    catch (e) {
      console.warn('[Fringe] WebGPU unavailable, using WebGL 2:', e);
      return createWebGLEngine(canvas);
    }
  }
  return new WaveEngine(canvas);
}
