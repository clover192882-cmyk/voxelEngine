#include "./lib/uniforms.glsl"
#include "./lib/atmosphere_parameters.glsl"

varying vec2 vUv;

void main() {
  float signedU = (vUv.x - 0.5) * 2.0;
  float mu = sign(signedU) * signedU * signedU;
  float height = vUv.y * vUv.y * (ATMOSPHERE_RADIUS - PLANET_RADIUS);
  vec3 origin = vec3(0.0, PLANET_RADIUS + height, 0.0);
  vec3 sunDirection = normalize(vec3(sqrt(max(1.0 - mu * mu, 0.0)), mu, 0.0));

  vec2 earthHit = atmoRaySphereIntersect(origin, sunDirection, PLANET_RADIUS);
  if (earthHit.x > 1e-3 || (height < 0.5 && mu < -1e-6)) {
    gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
    return;
  }

  vec2 atmosphereHit = atmoRaySphereIntersect(origin, sunDirection, ATMOSPHERE_RADIUS);
  float pathLength = max(atmosphereHit.y, 0.0);
  const int LUT_STEPS = 32;
  float stepLength = pathLength / float(LUT_STEPS);
  vec3 opticalDepth = vec3(0.0);

  for (int i = 0; i < LUT_STEPS; i++) {
    float t = (float(i) + 0.5) * stepLength;
    vec3 samplePosition = origin + sunDirection * t;
    float sampleHeight = max(length(samplePosition) - PLANET_RADIUS, 0.0);
    opticalDepth += atmoExtinction(sampleHeight) * stepLength;
  }

  gl_FragColor = vec4(exp(-opticalDepth), 1.0);
}
