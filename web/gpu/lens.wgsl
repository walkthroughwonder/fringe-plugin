// Camera optics: motion blur from camera movement, then depth of field.
struct Params {
  eye: vec4f, right: vec4f, up: vec4f, ahead: vec4f,
  eye0: vec4f, right0: vec4f, up0: vec4f, ahead0: vec4f,
  size: vec2f, aspect: f32, focus: f32, shutter: f32, aperture: f32, seed: f32,
}
@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var src: texture_2d<f32>;
@group(0) @binding(2) var samp: sampler;
fn hash(p: vec2f) -> f32 { var q = fract(vec3f(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
fn coc(t: f32) -> f32 { return clamp(abs(1.0 / params.focus - 1.0 / max(t, 0.05)) * params.aperture, 0.0, 0.016); }
@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let c = textureSampleLevel(src, samp, uv, 0.0);
  let q = (uv * 2.0 - 1.0) * vec2f(params.aspect, -1.0);
  let p = params.eye.xyz + normalize(params.ahead.xyz * params.ahead.w + params.right.xyz * q.x + params.up.xyz * q.y) * c.a;
  let d = p - params.eye0.xyz;
  let z = max(dot(d, params.ahead0.xyz), 0.01);
  let was = vec2f(dot(d, params.right0.xyz), dot(d, params.up0.xyz)) * params.ahead0.w / z * vec2f(1.0 / params.aspect, -1.0) * 0.5 + 0.5;
  var vel = (uv - was) * params.shutter;
  vel *= min(1.0, 0.05 / max(length(vel), 1e-6));
  let r0 = coc(c.a);
  if (r0 < 0.0004 && length(vel) < 0.0004) { return c; }
  let j = hash(uv * params.size + params.seed);
  var sum = c.rgb; var w = 1.0;
  for (var i = 0; i < 28; i++) {
    let k = (f32(i) + j) / 28.0; let a = f32(i) * 2.399963 + j * 6.2831;
    let r = sqrt(k) * r0;
    let o = vec2f(cos(a) / params.aspect, sin(a)) * r + vel * (fract(f32(i) * 0.618 + j) - 0.5);
    let s = textureSampleLevel(src, samp, uv + o, 0.0);
    // Sharp things in front of a blurred one must not bleed into it.
    let ok = select(1.0, clamp(coc(s.a) / max(r, 1e-5), 0.0, 1.0), s.a > c.a - 0.02 && r0 > 0.0004);
    let m = max(ok, 0.05);
    sum += min(s.rgb, vec3f(6.0)) * m; w += m;
  }
  return vec4f(sum / w, c.a);
}
