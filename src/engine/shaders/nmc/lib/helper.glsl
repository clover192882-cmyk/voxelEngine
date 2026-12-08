float remap(float value, float low1, float high1, float low2, float high2) {
  float t = clamp((value - low1) / max(high1 - low1, 1e-5), 0.0, 1.0);
  return low2 + t * (high2 - low2);
}

vec2 raySphereIntersect(vec3 ro, vec3 rd, float radius) {
  float b = dot(ro, rd);
  float c = dot(ro, ro) - radius * radius;
  float discriminant = b * b - c;

  if (discriminant < 0.0) {
    return vec2(-1.0);
  }

  float sqrtDisc = sqrt(discriminant);
  return vec2(-b - sqrtDisc, -b + sqrtDisc);
}

float interleavedGradientNoise(vec2 pixelPos, int frameIdx) {
  vec2 p = pixelPos + float(frameIdx % 64) * vec2(5.588238, 5.588238);
  return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
}

float interleavedGradientNoise(vec2 pixelPos) {
  return fract(52.9829189 * fract(dot(pixelPos, vec2(0.06711056, 0.00583715))));
}

