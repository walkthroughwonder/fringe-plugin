struct Params { threshold: f32 }
@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var src: texture_2d<f32>;
@group(0) @binding(2) var samp: sampler;
@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let c = textureSampleLevel(src, samp, uv, 0.0).rgb;
  let l = dot(c, vec3f(0.299, 0.587, 0.114));
  return vec4f(c * smoothstep(params.threshold, params.threshold + 0.2, l), 1.0);
}
