struct Params { px: vec2f }
@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var src: texture_2d<f32>;
@group(0) @binding(2) var samp: sampler;
@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  var w = array<f32, 5>(0.2270, 0.1945, 0.1216, 0.0540, 0.0162);
  var c = textureSampleLevel(src, samp, uv, 0.0).rgb * w[0];
  for (var i = 1; i < 5; i++) {
    let o = params.px * f32(i);
    c += (textureSampleLevel(src, samp, uv + o, 0.0).rgb + textureSampleLevel(src, samp, uv - o, 0.0).rgb) * w[i];
  }
  return vec4f(c, 1.0);
}
