// Fringe as a lit scene: the wave field is a thin liquid on slate, slits are blocks of
// alabaster, lenses are glass. Every effect has a bit in params.fx.
struct Params {
  eye: vec4f, right: vec4f, up: vec4f, ahead: vec4f, // ahead.w = focal length
  size: vec2f, aspect: f32, time: f32, fx: u32,
}
@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var surf: texture_2d<f32>;
@group(0) @binding(2) var scene: texture_2d<f32>;
@group(0) @binding(3) var glow: texture_2d<f32>;
@group(0) @binding(4) var samp: sampler;
const NORMAL = 0u; const AO = 1u; const SHADOW = 2u; const PLANAR = 3u; const FRESNEL = 4u; const FOG = 5u;
const GI = 7u; const SSS = 8u; const RT = 9u; const CAUSTIC = 12u; const SPEC = 13u; const SHAFTS = 14u;
const TOP = 0.10; const BED = -0.05; const WAVE = 0.007;
const WARM = vec3f(1.0, 0.80, 0.56);
const SKY = vec3f(0.008, 0.012, 0.021);
fn on(i: u32) -> bool { return ((params.fx >> i) & 1u) == 1u; }
fn hash(p: vec2f) -> f32 { var q = fract(vec3f(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
fn noise(p: vec2f) -> f32 {
  let i = floor(p); let f = fract(p); let u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2f(1, 0)), u.x), mix(hash(i + vec2f(0, 1)), hash(i + vec2f(1, 1)), u.x), u.y);
}
fn uvOf(p: vec3f) -> vec2f { return vec2f(p.x / params.aspect, 1.0 - p.z); }
fn inside(uv: vec2f) -> f32 {
  let d = min(min(uv.x, 1.0 - uv.x), min(uv.y, 1.0 - uv.y));
  return smoothstep(0.0, 0.01, d);
}
fn field(p: vec3f) -> vec3f { let uv = uvOf(p); return textureSampleLevel(surf, samp, uv, 0.0).rgb * inside(uv); }
fn height(p: vec3f) -> f32 {
  let s = field(p);
  let wet = s.r * WAVE + sqrt(s.b) * 0.055;
  return mix(wet, 0.085, smoothstep(0.30, 0.70, s.g));
}
fn emission(p: vec3f) -> vec3f { let uv = uvOf(p); let c = textureSampleLevel(scene, samp, uv, 0.0).rgb;
  // Local exposure, so a scene with no slit in the way does not blow out.
  let around = dot(textureSampleLevel(glow, samp, uv, 0.0).rgb, vec3f(0.333));
  return c * c * inside(uv) * 1.25 / (0.8 + 9.0 * around * around); }
fn radiance(p: vec3f) -> vec3f { let uv = uvOf(p); let c = textureSampleLevel(glow, samp, uv, 0.0).rgb; return c * inside(uv); }
fn lamp() -> vec3f { return vec3f(params.aspect * 0.02, 0.62, -0.10); }
fn cone(p: vec3f) -> f32 {
  let l = lamp(); let axis = normalize(vec3f(params.aspect * 0.36, 0.0, 0.56) - l);
  return smoothstep(0.80, 0.97, dot(normalize(p - l), axis)) * 0.95 / dot(p - l, p - l);
}
fn shadow(p: vec3f, steps: i32) -> f32 {
  let l = normalize(lamp() - p);
  let far = (TOP - p.y) / l.y;
  if (far <= 0.0) { return 1.0; }
  var s = 1.0;
  for (var i = 1; i <= steps; i++) {
    let t = far * f32(i) / f32(steps);
    let q = p + l * t;
    s = min(s, 0.5 + 9.0 * (q.y - height(q)) / (t + 0.02));
    if (s <= 0.0) { return 0.0; }
  }
  return clamp(s, 0.0, 1.0);
}
// Distance along the ray to the height field, or -1.
fn trace(ro: vec3f, rd: vec3f, steps: i32) -> f32 {
  var a = 0.0; var b = 0.0;
  if (rd.y < -1e-4) { a = max(0.0, (TOP - ro.y) / rd.y); b = (-0.02 - ro.y) / rd.y; }
  else if (rd.y > 1e-4) { b = (TOP - ro.y) / rd.y; } else { return -1.0; }
  if (b <= a) { return -1.0; }
  b = min(b, a + 1.2);
  var t0 = a;
  for (var i = 1; i <= steps; i++) {
    let t = mix(a, b, f32(i) / f32(steps));
    let p = ro + rd * t;
    if (p.y < height(p)) {
      var lo = t0; var hi = t;
      for (var k = 0; k < 5; k++) { let m = 0.5 * (lo + hi); let q = ro + rd * m; if (q.y < height(q)) { hi = m; } else { lo = m; } }
      return hi;
    }
    t0 = t;
  }
  return -1.0;
}
fn normalAt(p: vec3f, detail: bool) -> vec3f {
  let e = 1.6 / params.size.y;
  var n = normalize(vec3f(height(p - vec3f(e, 0, 0)) - height(p + vec3f(e, 0, 0)), 2.0 * e, height(p - vec3f(0, 0, e)) - height(p + vec3f(0, 0, e))));
  if (detail && on(NORMAL)) { n = normalize(n + bump(p.xz * 90.0) * 0.16 + bump(p.xz * 330.0) * 0.10); }
  return n;
}
fn bump(q: vec2f) -> vec3f { let c = noise(q); return vec3f(c - noise(q + vec2f(0.6, 0.0)), 0.0, c - noise(q + vec2f(0.0, 0.6))); }
fn occlusion(p: vec3f, n: vec3f) -> f32 {
  if (!on(AO)) { return 1.0; }
  var o = 0.0;
  for (var i = 0; i < 10; i++) {
    let a = f32(i) * 2.399963; let r = 0.006 + 0.0065 * f32(i);
    let q = p + vec3f(cos(a), 0.0, sin(a)) * r + n * 0.003;
    o += clamp((height(q) - q.y) / (r + 0.01), 0.0, 1.0);
  }
  return 1.0 - clamp(o / 10.0 * 2.6, 0.0, 0.95);
}
fn spec(n: vec3f, v: vec3f, l: vec3f, rough: f32) -> f32 {
  if (!on(SPEC)) { return 0.0; }
  let h = normalize(v + l); let a = rough * rough; let nh = max(dot(n, h), 0.0);
  let d = nh * nh * (a * a - 1.0) + 1.0;
  return min(a * a / (3.14159 * d * d) * 0.25 * max(dot(n, l), 0.0), 24.0);
}
fn bed(p: vec3f) -> vec3f {
  // Slate seen through the liquid, with light gathered by the surface above it.
  let grain = 0.5 * noise(p.xz * vec2f(18.0, 60.0)) + 0.3 * noise(p.xz * 140.0) + 0.2 * noise(p.xz * 420.0);
  var n = vec3f(0, 1, 0);
  if (on(NORMAL)) { n = normalize(n + bump(p.xz * vec2f(40.0, 110.0)) * 0.9 + bump(p.xz * 300.0) * 0.35); }
  let l = normalize(lamp() - p);
  var c = 1.0;
  if (on(CAUSTIC)) {
    let e = 0.005; let q = p + l * (-p.y / l.y);
    let lap = field(q + vec3f(e, 0, 0)).r + field(q - vec3f(e, 0, 0)).r + field(q + vec3f(0, 0, e)).r + field(q - vec3f(0, 0, e)).r - 4.0 * field(q).r;
    c = pow(clamp(1.0 / max(0.12, 1.0 + 2.6 * lap), 0.0, 4.0), 1.25);
  }
  var light = WARM * cone(p) * max(dot(n, l), 0.0) * c;
  if (on(SHADOW)) { light *= shadow(vec3f(p.x, 0.004, p.z), 16); }
  light += SKY * 1.6;
  if (on(GI)) { light += radiance(p) * 0.9; }
  return mix(vec3f(0.030, 0.034, 0.042), vec3f(0.12, 0.12, 0.13), grain) * light;
}
// Direct shading of a hit without following further rays.
fn shade(p: vec3f, v: vec3f, near: bool) -> vec3f {
  let s = field(p);
  let l = normalize(lamp() - p);
  let n = normalAt(p, near);
  var sun = cone(p);
  if (on(SHADOW)) { sun *= shadow(p + n * 0.004, select(8, 18, near)); }
  var ao = 1.0; if (near) { ao = occlusion(p, n); }
  if (s.g > 0.30) {
    // Alabaster
    let vein = noise(p.xz * 26.0 + noise(p.xz * 60.0 + p.y * 40.0) * 3.0);
    let base = mix(vec3f(0.34, 0.27, 0.20), vec3f(0.62, 0.56, 0.48), vein);
    var light = WARM * sun * max(dot(n, l), 0.0) * 1.1 + SKY * 2.2 * ao;
    if (on(GI)) { light += (radiance(p + vec3f(n.x, 0, n.z) * 0.035) * 1.1 + radiance(p) * 0.25) * ao; }
    if (on(SSS)) {
      let through = radiance(p - vec3f(0.028, 0, 0)) + radiance(p + vec3f(0.028, 0, 0));
      light += vec3f(1.0, 0.52, 0.26) * (through * (0.55 + 0.45 * (1.0 - p.y / 0.085)) * 0.9 + WARM * cone(p) * 0.13);
    }
    return base * light + WARM * sun * spec(n, v, l, 0.34) * 0.5;
  }
  return emission(p) * 1.05 * mix(0.25, 1.0, ao) + WARM * sun * spec(n, v, l, 0.13);
}
fn backdrop(rd: vec3f) -> vec3f {
  let g = max(0.0, 1.0 - abs(rd.y) * 2.2);
  return SKY * (0.5 + 1.6 * g * g) + WARM * 0.5 * smoothstep(0.93, 1.0, dot(rd, normalize(vec3f(-0.25, 0.55, -0.80))));
}
@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let q = (uv * 2.0 - 1.0) * vec2f(params.aspect, -1.0);
  let ro = params.eye.xyz;
  let rd = normalize(params.ahead.xyz * params.ahead.w + params.right.xyz * q.x + params.up.xyz * q.y);
  let v = -rd;
  var t = trace(ro, rd, 72);
  var col = vec3f(0.0);
  if (t < 0.0) {
    if (rd.y < -0.001) { t = -ro.y / rd.y; } else { t = 6.0; }
  }
  t = min(t, 6.0);
  let p = ro + rd * t;
  if (rd.y >= -0.001 || t >= 6.0) { col = backdrop(rd); }
  else {
    let s = field(p);
    let n = normalAt(p, true);
    let flat3 = normalAt(p, false);
    let wall = s.g > 0.30;
    col = shade(p, v, true);
    let f = 0.02 + 0.98 * pow(1.0 - max(dot(n, v), 0.0), 5.0);
    if (!wall) {
      // What lies under the surface. Ray traced: bend the view ray, else look straight on.
      var under = rd;
      if (on(RT)) { under = refract(rd, flat3, 1.0 / 1.33); }
      let bp = p + under * ((BED - p.y) / min(under.y, -0.15));
      let tint = exp(-vec3f(9.0, 5.0, 4.0) * 0.06 * (1.0 + 3.0 * s.b));
      col += bed(bp) * tint * (1.0 - f) * occlusion(p, n);
      if (s.b > 0.03) {
        // Glass: the light field seen displaced through it, with a faint body.
        if (on(RT)) { col += emission(bp) * 0.5; }
        col += vec3f(0.02, 0.026, 0.03);
      }
      if (on(PLANAR)) {
        let rn = normalize(mix(vec3f(0, 1, 0), n, 0.35));
        let rr = reflect(rd, rn);
        let r = vec3f(rr.x, max(rr.y, 0.02), rr.z);
        let start = p + vec3f(0, 0.004, 0);
        let h = trace(start, r, 28);
        var m = backdrop(r);
        if (h > 0.0) { m = shade(start + r * h, -r, false); }
        col += m * mix(0.10, 1.0, f);
      }
    } else if (on(RT)) {
      // Polished stone picks up its surroundings with a real second bounce.
      let r = reflect(rd, n); let start = p + n * 0.005;
      let h = trace(start, r, 28);
      var m = backdrop(r);
      if (h > 0.0) { m = shade(start + r * h, -r, false); }
      col += m * (0.04 + 0.5 * f);
    }
    if (on(FRESNEL)) {
      let rim = pow(1.0 - max(dot(flat3, v), 0.0), 3.0);
      col += (vec3f(0.30, 0.46, 0.62) * 0.22 + radiance(p) * 0.6) * rim * select(0.35, 1.0, wall || s.b > 0.03);
    }
  }
  if (on(FOG)) {
    let ceiling = 0.42;
    var a = 0.0;
    if (rd.y < 0.0) { a = max(0.0, (ceiling - ro.y) / rd.y); }
    let b = t;
    let steps = 16; let dt = max(b - a, 0.0) / f32(steps);
    var trans = 1.0; var sum = vec3f(0.0);
    let j = hash(uv * params.size + fract(params.time) * 61.0);
    for (var i = 0; i < steps; i++) {
      let x = ro + rd * (a + dt * (f32(i) + j));
      let drift = 0.55 + 0.9 * noise(x.xz * 5.0 + vec2f(params.time * 0.05, x.y * 9.0));
      let d = 0.55 * exp(-max(x.y, 0.0) * 6.5) * drift;
      var g = SKY * 0.8 + radiance(x) * exp(-max(x.y, 0.0) * 16.0) * 0.45;
      if (on(SHAFTS)) { g += WARM * cone(x) * shadow(x, 6) * 0.10; }
      sum += trans * g * d * dt;
      trans *= exp(-d * dt * 0.9);
    }
    col = col * trans + sum;
  }
  return vec4f(max(col, vec3f(0.0)), t);
}
