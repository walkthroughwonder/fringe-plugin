// Runs in the page. Plays the real Fringe page on a virtual clock: real key, MIDI, mouse and button events go
// through main.js into the real AudioEngine, which renders offline. window.__cfg sets size and rates.
(() => {
  const real = { setTimeout: window.setTimeout.bind(window) };
  let now = 0, id = 1; const timers = new Map(); let frames = [];
  performance.now = () => now;
  window.requestAnimationFrame = f => { frames.push(f); return id++; };
  window.cancelAnimationFrame = () => {};
  window.setTimeout = (f, ms = 0, ...a) => { timers.set(id, { at: now + ms, f: () => f(...a) }); return id++; };
  window.clearTimeout = i => timers.delete(i);
  for (const f of ['fill', 'stroke', 'fillText', 'strokeText', 'fillRect', 'clearRect', 'drawImage']) CanvasRenderingContext2D.prototype[f] = () => {}; // no need to paint
  const inputs = new Map([['test', { onmidimessage: null }]]);
  navigator.requestMIDIAccess = async () => ({ inputs, onstatechange: null });
  let off;
  window.AudioContext = window.webkitAudioContext = function () { const c = window.__cfg; return off = new OfflineAudioContext(2, Math.round(c.sr * c.secs), c.sr); };
  const frame = () => { const f = frames; frames = []; for (const g of f) g(now); };
  const due = () => { for (const [i, t] of [...timers]) if (t.at <= now + 1e-6) { timers.delete(i); t.f(); } };
  const settle = () => new Promise(r => real.setTimeout(r, 0));
  const mouse = (el, type, x, y) => { const r = el.getBoundingClientRect(); el.dispatchEvent(new MouseEvent(type, { clientX: r.left + x, clientY: r.top + y, bubbles: true })); };
  const button = (type, extra) => {
    const c = document.getElementById('preset-canvas'), u = __f.u;
    for (let y = 4; y < c.clientHeight; y += 6) for (let x = 0; x < c.clientWidth; x += 3) {
      const h = u._hitTest(x, y);
      if (h && h.type === type && (extra == null || h.presetId === extra)) { mouse(c, 'click', x, y); return; }
    }
    throw new Error('no button ' + type + ' ' + (extra ?? ''));
  };
  const act = {
    key: e => window.dispatchEvent(new KeyboardEvent(e.down ? 'keydown' : 'keyup', { code: e.key, bubbles: true })),
    midi: e => inputs.get('test').onmidimessage?.({ data: new Uint8Array(e.midi) }),
    button: e => button(e.button), preset: e => button('preset', e.preset),
    // Drag a knob to a value, as a hand would.
    knob: e => {
      const k = __f.k, i = k.knobs.findIndex(n => n.id === e.knob), p = k.knobPositions[i], n = k.knobs[i], c = document.getElementById('knob-canvas');
      const y = Math.round(p.y), d = Math.round((e.to - n.value) * 120 / (n.max - n.min)); // the mouse moves in whole pixels
      mouse(c, 'mousedown', p.x, y); for (const j of [0, 1, -1, 2, -2, 3, -3]) { mouse(c, 'mousemove', p.x, y - d - j); if (Math.abs(n.value - e.to) < 1e-6) break; } mouse(c, 'mouseup', p.x, y);
    },
    // Nudge a knob away and back to the value it shows: afterwards sound and display must agree.
    touch: e => { for (const id of e.touch) { const n = __f.k.knobs.find(n => n.id === id), v = n.value; act.knob({ knob: id, to: v > (n.min + n.max) / 2 ? n.min : n.max }); act.knob({ knob: id, to: v }); } },
    lfo: e => Object.assign(__f.k.lfos[e.lfo], e.set),
    stroke: e => { const c = document.getElementById('ui-canvas'), w = c.clientWidth, h = c.clientHeight; e.stroke.forEach(([x, y], i) => mouse(c, i ? 'mousemove' : 'mousedown', x * w, y * h)); mouse(c, 'mouseup', 0, 0); },
    read: e => { const sp = window.__light.speed; let sum = 0; for (let i = 0; i < sp.length; i++) sum += (1 - sp[i]) * (1 + i % 97); (window.__reads ??= {})[e.read] = JSON.parse(JSON.stringify(Object.fromEntries(__f.k.knobs.map(k => [k.id, { value: k.value, min: k.min, max: k.max, label: k.label, off: !!k.disabled }])))); Object.assign(window.__reads[e.read], { optics: sum, freqNow: window.__light.sourceFreq, light: { speed: window.__light.speedMultiplier, sens: window.__light.detectorSensitivity, amp: window.__light.sourceAmplitude, simTime: window.__light.simTime, x: window.__light.sourceX } }); },
  };
  window.__play = async (events, title = 2) => {
    const { fps, sr, secs } = window.__cfg, dt = 1000 / fps;
    for (let i = 0; i < title * fps; i++) { now += dt; due(); frame(); }        // the title screen, with light already moving
    const ui = document.getElementById('ui-canvas'); mouse(ui, 'mousedown', 300, 150); mouse(ui, 'mouseup', 300, 150); mouse(ui, 'click', 300, 150);
    for (let i = 0; i < 400 && !(off && frames.length && __f.a?.running); i++) await new Promise(r => real.setTimeout(r, 10));
    if (!off) throw new Error('audio never started');
    await settle();
    const t0 = now, log = [], ev = [...events].sort((a, b) => a.t - b.t); let k = 0, n = 1, last = -1; const q = 128 / sr;
    const next = () => {
      let t = n * dt / 1000; if (k < ev.length) t = Math.min(t, ev[k].t);
      for (const x of timers.values()) t = Math.min(t, (x.at - t0) / 1000);
      return Math.max(t, last + q);
    };
    const errors = [];
    const arm = () => { const t = next(); if (t >= secs - 2 * q) return; off.suspend(t).then(async () => {
      last = off.currentTime; now = t0 + last * 1000;
      try {
        while (k < ev.length && ev[k].t <= last + 1e-6) { const e = ev[k++]; const kind = Object.keys(act).find(a => a in e); act[kind](e); log.push({ ...e, at: last }); }
        due();
        if (now - t0 >= n * dt - 1e-6) { while (n * dt <= now - t0 + 1e-6) n++; frame(); }
      } catch (e) { errors.push(e.message); }
      await settle();
      arm(); off.resume();
    }); };
    arm();
    const buf = await off.startRendering(), L = buf.getChannelData(0), R = buf.getChannelData(1), o = new Float32Array(L.length * 2);
    for (let i = 0; i < L.length; i++) { o[2 * i] = L[i]; o[2 * i + 1] = R[i]; }
    let s = ''; const u = new Uint8Array(o.buffer); for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768));
    return { audio: btoa(s), log, errors, reads: window.__reads };
  };
})();
