// The wave field as a filterable height map: r wave, g wall, b glass thickness.
struct Params { res: vec2f }
@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var curr: texture_2d<f32>;
@group(0) @binding(2) var speed: texture_2d<f32>;
@fragment fn fs_main(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let i = vec2i(pos.xy); let hi = vec2i(params.res) - 1;
  var u = 0.0; var wall = 0.0; var glass = 0.0;
  for (var y = -1; y <= 1; y++) { for (var x = -1; x <= 1; x++) {
    let p = clamp(i + vec2i(x, y), vec2i(0), hi);
    let w = f32((2 - abs(x)) * (2 - abs(y))) / 16.0;
    u += w * textureLoad(curr, p, 0).r;
    let s = textureLoad(speed, p, 0).r;
    if (s < 0.01) { wall += w; } else { glass += w * (1.0 - s); }
  } }
  // Logarithmic, so strong waves keep a crest instead of flattening into plateaus.
  return vec4f(sign(u) * log(1.0 + 10.0 * abs(u)) * 0.45, wall, glass, 1.0);
}
