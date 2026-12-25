// Bloom, lens fringing, tone curve and grain.
struct Params { size: vec2f, bloom: f32, fringe: f32, grain: f32, seed: f32 }
@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var src: texture_2d<f32>;
@group(0) @binding(2) var glow: texture_2d<f32>;
@group(0) @binding(3) var samp: sampler;
fn hash(p: vec2f) -> f32 { var q = fract(vec3f(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
fn aces(x: vec3f) -> vec3f { return clamp(x * (2.51 * x + 0.03) / (x * (2.43 * x + 0.59) + 0.14), vec3f(0.0), vec3f(1.0)); }
@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let r = uv - 0.5; let o = r * dot(r, r) * params.fringe;
  var c = vec3f(textureSampleLevel(src, samp, uv - o, 0.0).r, textureSampleLevel(src, samp, uv, 0.0).g, textureSampleLevel(src, samp, uv + o, 0.0).b);
  c += textureSampleLevel(glow, samp, uv, 0.0).rgb * params.bloom;
  c *= 1.0 - 0.75 * dot(r, r);
  c = pow(aces(c * 1.35), vec3f(1.0 / 2.2));
  let g = hash(uv * params.size + params.seed) + hash(uv * params.size + params.seed + 17.0) - 1.0;
  c += g * params.grain * (1.0 - 0.6 * dot(c, vec3f(0.333)));
  return vec4f(c, 1.0);
}
