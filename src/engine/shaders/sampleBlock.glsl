vec4 sampleBlock(highp sampler2DArray atlasTexture, vec2 uv, float layer, float meshLod) {
  vec2 dx = dFdx(uv);
  vec2 dy = dFdy(uv);
  if (meshLod < 0.5) {
    ivec2 size = textureSize(atlasTexture, 0).xy;
    ivec2 pixel = ivec2(floor(fract(uv) * vec2(size)));
    return texelFetch(atlasTexture, ivec3(min(pixel, size - 1), int(layer + 0.5)), 0);
  }
  // Each coarse voxel spans 2^meshLod blocks. Filter at least that
  // many base texels and widen the footprint further as it recedes.
  vec2 size = vec2(textureSize(atlasTexture, 0).xy);
  vec2 texelDx = dx * size;
  vec2 texelDy = dy * size;
  float footprintSquared = max(dot(texelDx, texelDx), dot(texelDy, texelDy));
  float screenMip = 0.5 * log2(max(footprintSquared, 1.0));
  return textureLod(atlasTexture, vec3(uv, layer), max(meshLod, screenMip));
}
