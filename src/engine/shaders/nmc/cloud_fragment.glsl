varying vec3 vRayDir;
varying vec2 vUv;

#include "./lib/atmosphere.glsl"

float linearizeSceneDepth(float depthSample) {
  float zNdc = depthSample * 2.0 - 1.0;
  return (2.0 * uCameraNear * uCameraFar) /
    max(uCameraFar + uCameraNear - zNdc * (uCameraFar - uCameraNear), 1e-5);
}

void main() {
  vec3 rayDir = normalize(vRayDir);
  vec3 sunDir = normalize(uSunDirection);
  vec3 rayOrigin = vec3(0.0, EARTH_RADIUS + max(uCameraPosition.y, 1.0), 0.0);

  float maxSceneDist = 1e9;
  if (uHasSceneDepth > 0.5) {
    float rawDepth = texture2D(uSceneDepthTex, vUv).r;
    if (rawDepth < 0.9999) {
      float viewZ = linearizeSceneDepth(rawDepth);
      float forwardDot = max(dot(rayDir, normalize(uCameraForward)), 1e-4);
      maxSceneDist = viewZ / forwardDot;
    }
  }

  gl_FragColor = raymarchClouds(
    rayOrigin,
    rayDir,
    sunDir,
    uSunIntensity,
    maxSceneDist,
    gl_FragCoord.xy
  );
}
