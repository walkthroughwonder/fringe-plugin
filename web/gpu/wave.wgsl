// Port of the wave update in wave-engine.js. Row 0 is v = 0 (bottom), as in WebGL.
struct Params { res: vec2f, speedMult: f32, time: f32, freq: f32, sourceX: f32, mode: f32, on: f32, amp: f32, sens: f32, det: vec3f }
@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var curr: texture_2d<f32>;
@group(0) @binding(2) var prev: texture_2d<f32>;
@group(0) @binding(3) var speed: texture_2d<f32>;
fn at(p: vec2i) -> f32 { return textureLoad(curr, clamp(p, vec2i(0), vec2i(params.res) - 1), 0).r; }
@fragment fn fs_main(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let i = vec2i(pos.xy);
  let uv = pos.xy / params.res;
  let here = textureLoad(curr, i, 0);
  let spd = textureLoad(speed, i, 0).r * params.speedMult;
  if (spd < 0.01) { return vec4f(0.0, here.g, 0.0, 1.0); }
  let lap = at(i + vec2i(0, 1)) + at(i - vec2i(0, 1)) + at(i + vec2i(1, 0)) + at(i - vec2i(1, 0)) - 4.0 * here.r;
  var next = (2.0 * here.r - textureLoad(prev, i, 0).r + spd * 0.24 * lap) * 0.9995;
  let b = min(uv.y, 1.0 - uv.y);
  if (b < 0.08) { let t = b / 0.08; next *= mix(0.15, 1.0, t * t); }
  next *= smoothstep(0.0, 0.02, b);
  if (uv.x > params.det.z + 0.01) { next *= 1.0 - smoothstep(params.det.z, 1.0, uv.x); }
  if (params.on > 0.5) {
    var env = 0.0;
    if (params.mode < 0.5) { env = 1.0 - smoothstep(0.0, 0.005, abs(uv.x - params.sourceX)); }
    else {
      var d = uv - vec2f(params.sourceX, 0.5);
      d.x *= params.res.x / params.res.y;
      env = 1.0 - smoothstep(0.0, 0.015, length(d));
    }
    next += sin(params.freq * params.time) * env * params.amp;
  }
  let d = abs(vec3f(uv.x) - params.det);
  // The side planes are not absorbing, so the wave is stronger there. Level them with the centre.
  let mask = (1.0 - smoothstep(0.0, 0.005, d.z)) + 0.15 * (1.0 - smoothstep(0.0, 0.005, min(d.x, d.y)));
  let gain = params.speedMult * params.sens * 20.0;
  let hit = mask * next * next * gain;
  if (uv.x > params.det.z) { next = 0.0; }
  return vec4f(next, here.g + hit * 0.05, here.b * 0.75 + hit * 20.0, 1.0);
}
