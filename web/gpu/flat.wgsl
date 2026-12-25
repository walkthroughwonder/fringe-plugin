// Port of the Cathedral colour grade in wave-engine.js. Output keeps v = 0 in row 0.
struct Params { res: vec2f, detectorX: f32, sourceX: f32, saturation: f32 }
@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var curr: texture_2d<f32>;
@group(0) @binding(2) var speed: texture_2d<f32>;
fn spd(p: vec2i) -> f32 { return textureLoad(speed, clamp(p, vec2i(0), vec2i(params.res) - 1), 0).r; }
fn saturate_(c: vec3f, s: f32) -> vec3f {
  let lum = dot(c, vec3f(0.2126, 0.7152, 0.0722));
  return mix(vec3f(lum), c, s);
}

// Age-shifted Cathedral palette
// Young (near source): cyan/teal
// Mid-field: amber/gold  
// Old (near detector): rose/magenta

fn posYoung(t: f32) -> vec3f {
  // Cyan-white for fresh waves
  let lo  = vec3f(0.03, 0.06, 0.08);
  let mid = vec3f(0.12, 0.35, 0.42);
  let hi  = vec3f(0.30, 0.78, 0.85);
  let pk  = vec3f(0.70, 0.95, 1.00);
  if (t < 0.25) { return mix(lo, mid, t / 0.25); }
  if (t < 0.6) { return mix(mid, hi, (t - 0.25) / 0.35); }
  return mix(hi, pk, (t - 0.6) / 0.4);
}

fn posMid(t: f32) -> vec3f {
  // Warm amber/gold
  let lo  = vec3f(0.08, 0.06, 0.03);
  let mid = vec3f(0.45, 0.35, 0.15);
  let hi  = vec3f(0.95, 0.78, 0.30);
  let pk  = vec3f(1.0,  0.92, 0.70);
  if (t < 0.25) { return mix(lo, mid, t / 0.25); }
  if (t < 0.6) { return mix(mid, hi, (t - 0.25) / 0.35); }
  return mix(hi, pk, (t - 0.6) / 0.4);
}

fn posOld(t: f32) -> vec3f {
  // Rose/magenta for aged waves
  let lo  = vec3f(0.08, 0.03, 0.05);
  let mid = vec3f(0.42, 0.15, 0.25);
  let hi  = vec3f(0.85, 0.30, 0.50);
  let pk  = vec3f(1.00, 0.70, 0.80);
  if (t < 0.25) { return mix(lo, mid, t / 0.25); }
  if (t < 0.6) { return mix(mid, hi, (t - 0.25) / 0.35); }
  return mix(hi, pk, (t - 0.6) / 0.4);
}

fn negYoung(t: f32) -> vec3f {
  // Deep teal for fresh negative phase
  let lo  = vec3f(0.01, 0.03, 0.04);
  let mid = vec3f(0.04, 0.12, 0.18);
  let hi  = vec3f(0.10, 0.30, 0.40);
  let pk  = vec3f(0.20, 0.55, 0.60);
  if (t < 0.25) { return mix(lo, mid, t / 0.25); }
  if (t < 0.6) { return mix(mid, hi, (t - 0.25) / 0.35); }
  return mix(hi, pk, (t - 0.6) / 0.4);
}

fn negMid(t: f32) -> vec3f {
  // Cool slate
  let lo  = vec3f(0.02, 0.03, 0.04);
  let mid = vec3f(0.06, 0.09, 0.14);
  let hi  = vec3f(0.15, 0.28, 0.40);
  let pk  = vec3f(0.30, 0.55, 0.65);
  if (t < 0.25) { return mix(lo, mid, t / 0.25); }
  if (t < 0.6) { return mix(mid, hi, (t - 0.25) / 0.35); }
  return mix(hi, pk, (t - 0.6) / 0.4);
}

fn negOld(t: f32) -> vec3f {
  // Deep purple for aged negative phase
  let lo  = vec3f(0.03, 0.01, 0.04);
  let mid = vec3f(0.12, 0.05, 0.18);
  let hi  = vec3f(0.28, 0.12, 0.40);
  let pk  = vec3f(0.50, 0.25, 0.60);
  if (t < 0.25) { return mix(lo, mid, t / 0.25); }
  if (t < 0.6) { return mix(mid, hi, (t - 0.25) / 0.35); }
  return mix(hi, pk, (t - 0.6) / 0.4);
}

fn cathedralPos(t: f32, age: f32) -> vec3f {
  let young = posYoung(t);
  let mid   = posMid(t);
  let old   = posOld(t);
  if (age < 0.5) { return mix(young, mid, age * 2.0); }
  return mix(mid, old, (age - 0.5) * 2.0);
}

fn cathedralNeg(t: f32, age: f32) -> vec3f {
  let young = negYoung(t);
  let mid   = negMid(t);
  let old   = negOld(t);
  if (age < 0.5) { return mix(young, mid, age * 2.0); }
  return mix(mid, old, (age - 0.5) * 2.0);
}
@fragment fn fs_main(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let i = vec2i(pos.xy);
  let uv = pos.xy / params.res;
  var vis = tanh(textureLoad(curr, i, 0).r * 5.0);
  let s = spd(i);
  if (s > 0.01 && s < 0.95) { vis = -vis; }
  let p = max(vis, 0.0); let n = max(-vis, 0.0);
  let age = clamp((uv.x - params.sourceX) / (params.detectorX - params.sourceX), 0.0, 1.0);
  var col = cathedralPos(p * p, age) + cathedralNeg(n * n, age);
  let edge = length(vec2f(spd(i + vec2i(1, 0)) - spd(i - vec2i(1, 0)), spd(i + vec2i(0, 1)) - spd(i - vec2i(0, 1))));
  col += vec3f(0.65, 0.60, 0.50) * smoothstep(0.02, 0.15, edge) * 0.8;
  col = mix(col, vec3f(0.36, 0.33, 0.26), 1.0 - step(0.01, s));
  let dist = abs(uv.x - params.detectorX);
  // Linear sample of the detector column, as the WebGL version does.
  let cx = params.detectorX * params.res.x - 0.5;
  let det = mix(textureLoad(curr, vec2i(i32(floor(cx)), i.y), 0), textureLoad(curr, vec2i(i32(floor(cx)) + 1, i.y), 0), fract(cx));
  let acc = det.g * 1.5;
  let bar = vec3f(0.60, 0.50, 0.30) * (acc / (acc + 1.0)) + vec3f(1.0, 0.92, 0.70) * tanh(min(det.b * 3.0, 20.0)) * 0.7;
  col = mix(col, bar, 1.0 - smoothstep(0.001, 0.008, dist));
  col += vec3f(0.25, 0.22, 0.16) * (1.0 - smoothstep(0.0005, 0.002, dist)) * 0.03;
  col = saturate_(col, params.saturation);
  let vigR = select(1.0, smoothstep(0.0, 0.04, 1.0 - uv.x), uv.x > params.detectorX);
  col *= smoothstep(0.0, 0.10, uv.x) * vigR * smoothstep(0.0, 0.08, uv.y) * smoothstep(0.0, 0.08, 1.0 - uv.y);
  return vec4f(col, 1.0);
}
