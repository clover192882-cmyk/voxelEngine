// Both the full-detail radius and transition width are measured in world blocks.
uniform vec2 uTextureLodRange;

vec4 sampleBlock(highp sampler2DArray atlasTexture, vec2 uv, float layer, float meshLod, float horizontalDistance) {
  vec2 dx = dFdx(uv);
  vec2 dy = dFdy(uv);
  float blend = smoothstep(uTextureLodRange.x, uTextureLodRange.x + uTextureLodRange.y, horizontalDistance);
  vec2 size = vec2(textureSize(atlasTexture, 0).xy);
  vec4 sharp = vec4(0.0);
  if (blend < 1.0) {
    ivec2 pixel = min(ivec2(fract(uv) * size), ivec2(size) - 1);
    sharp = texelFetch(atlasTexture, ivec3(pixel, int(layer + 0.5)), 0);
    if (blend <= 0.0) return sharp;
  }
  vec2 texelDx = dx * size;
  vec2 texelDy = dy * size;
  float footprintSquared = max(dot(texelDx, texelDx), dot(texelDy, texelDy));
  float screenMip = 0.5 * log2(max(footprintSquared, 1.0));
  // Start with a 4x4 source footprint and widen it for coarser meshes.
  float mip = max(max(2.0, meshLod + 1.0), screenMip);
  vec4 filtered = textureLod(atlasTexture, vec3(uv, layer), mip);
  if (blend >= 1.0) return filtered;
  return mix(sharp, filtered, blend);
}
