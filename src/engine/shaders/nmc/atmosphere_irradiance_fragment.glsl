#include "./lib/uniforms.glsl"

varying vec2 vUv;

const float IRRADIANCE_PI = 3.14159265359;
const int SKY_SH_SAMPLES = 96;

float shBasis(int index, vec3 d) {
  if (index == 0) return 0.282095;
  if (index == 1) return 0.488603 * d.y;
  if (index == 2) return 0.488603 * d.z;
  if (index == 3) return 0.488603 * d.x;
  if (index == 4) return 1.092548 * d.x * d.y;
  if (index == 5) return 1.092548 * d.y * d.z;
  if (index == 6) return 0.315392 * (3.0 * d.y * d.y - 1.0);
  if (index == 7) return 1.092548 * d.x * d.z;
  return 0.546274 * (d.x * d.x - d.z * d.z);
}

vec2 skyUvFromDirection(vec3 d) {
  return vec2(
    atan(d.z, d.x) / (2.0 * IRRADIANCE_PI) + 0.5,
    asin(clamp(d.y, 0.0, 1.0)) / (0.5 * IRRADIANCE_PI)
  );
}

void main() {
  int coefficient = int(gl_FragCoord.x);
  vec3 sum = vec3(0.0);
  const float goldenAngle = 2.39996322973;

  for (int i = 0; i < SKY_SH_SAMPLES; i++) {
    float y = (float(i) + 0.5) / float(SKY_SH_SAMPLES);
    float radius = sqrt(max(1.0 - y * y, 0.0));
    float phi = float(i) * goldenAngle;
    vec3 direction = vec3(radius * cos(phi), y, radius * sin(phi));
    vec3 radiance = texture2D(uSkyReflectionTex, skyUvFromDirection(direction)).rgb;
    sum += radiance * shBasis(coefficient, direction);
  }

  sum *= (2.0 * IRRADIANCE_PI) / float(SKY_SH_SAMPLES);
  gl_FragColor = vec4(sum, 1.0);
}
