// Final step of the flat look. The field is stored bottom row first, so flip here.
struct Params { bloom: f32 }
@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var scene: texture_2d<f32>;
@group(0) @binding(2) var glow: texture_2d<f32>;
@group(0) @binding(3) var samp: sampler;
@fragment fn fs_main(@location(0) suv: vec2f) -> @location(0) vec4f {
  let uv = vec2f(suv.x, 1.0 - suv.y);
  var c = textureSampleLevel(scene, samp, uv, 0.0).rgb + textureSampleLevel(glow, samp, uv, 0.0).rgb * params.bloom;
  c = c / (c + 0.6);
  return vec4f(c * smoothstep(0.0, 0.008, dot(c, vec3f(0.299, 0.587, 0.114))), 1.0);
}
