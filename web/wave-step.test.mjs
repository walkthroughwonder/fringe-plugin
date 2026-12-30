#!/usr/bin/env node
/**
 * The lowest note must reach the detector, and a note must not leave a constant offset in the field.
 * Runs the update formula taken from the shader and from the plugin on one row of the field.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const pick = (src, re, what) => {
  const m = src.match(re);
  assert.ok(m, `${what} not found: update this test together with the wave step`);
  return m[1];
};

const shader = read('web/wave-engine.js');
const types = read('src/core/FringeTypes.h');
const plugin = read('src/core/FdtdSimulator.cpp');

const DAMP = Number(pick(shader, /const float DAMP = ([\d.]+);/, 'DAMP'));
const RESTORE = new Function(`return ${pick(shader, /const float RESTORE = ([^;]+);/, 'RESTORE')}`)();
const kDamp = Number(pick(types, /kDamp = ([\d.]+)f;/, 'kDamp'));
const kCutoffFreq = Number(pick(types, /kCutoffFreq = ([\d.]+)f;/, 'kCutoffFreq'));
assert.equal(DAMP, kDamp, 'web and plugin must ring down alike');
assert.ok(Math.abs(RESTORE - (kCutoffFreq / 720) ** 2) < 1e-12, 'web and plugin must share the cutoff');

const webStep = new Function('curr', 'prev', 'c2', 'laplacian', 'DAMP', 'RESTORE',
  `return ${pick(shader, /float next = ([^;]+);/, 'web update')}`);
const pluginStep = new Function('c', 'p', 'c2', 'up', 'down', 'left', 'right', 'kDamp', 'kRestore',
  `return ${pick(plugin, /float next = ([^;]+);/, 'plugin update').replace(/([\d.]+)f\b/g, '$1')}`);

const steps = {
  web: (c, p, l, r, c2) => webStep(c, p, c2, l + r - 2 * c, DAMP, RESTORE),
  plugin: (c, p, l, r, c2) => pluginStep(c, p, c2, c, c, l, r, kDamp, (kCutoffFreq / 720) ** 2),
};

/** A wave moves 0.46 cells per substep: in 7 seconds nothing gets to an end of the row and back. */
function listen(step, freq, distance, seconds, sourceSeconds) {
  const source = 1250;
  const n = source + distance + 1250;
  let u = new Float64Array(n), p = new Float64Array(n), o = new Float64Array(n);
  const heard = [];
  for (let k = 1; k <= seconds * 720; k++) {
    for (let i = 1; i < n - 1; i++) o[i] = step(u[i], p[i], u[i - 1], u[i + 1], 0.216);
    if (k <= sourceSeconds * 720) o[source] += Math.sin((freq * k) / 720);
    [p, u, o] = [u, o, p];
    heard.push(u[source + distance]);
  }
  return heard;
}
const peak = (a) => a.reduce((m, x) => Math.max(m, Math.abs(x)), 0);

for (const [name, step] of Object.entries(steps)) {
  // 1100 cells: source to detector on a 1280 px wide canvas. 15 is the lowest note (C3 on the keyboard).
  const near = peak(listen(step, 15, 20, 7, 7).slice(-720));
  const far = peak(listen(step, 15, 1100, 7, 7).slice(-720));
  assert.ok(far > 0.2 * near, `${name}: the lowest note must reach the detector (${(100 * far / near).toFixed(1)}%)`);

  // A 12-substep pulse pushes the field one way. What stays behind must swing around zero, not sit on one side.
  const tail = listen(step, 15, 20, 3, 12 / 720).slice(-720);
  const offset = Math.abs(tail.reduce((s, x) => s + x, 0) / tail.length);
  const first = peak(listen(step, 15, 20, 3, 12 / 720));
  assert.ok(offset < 0.05 * first, `${name}: a pulse must not leave an offset (${(100 * offset / first).toFixed(1)}%)`);
  console.log(`${name}: lowest note arrives at ${(100 * far / near).toFixed(0)}%, offset after a pulse ${(100 * offset / first).toFixed(1)}%`);
}
