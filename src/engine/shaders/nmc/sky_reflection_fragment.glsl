varying vec2 vUv;
#include "./lib/atmosphere.glsl"

void main() {
  float azimuth = (vUv.x - 0.5) * (2.0 * PI);
  float elevation = vUv.y * (0.5 * PI);
  vec3 ray = vec3(cos(elevation) * cos(azimuth), sin(elevation), cos(elevation) * sin(azimuth));
  vec3 origin = vec3(0.0, PLANET_RADIUS + max(uCameraPosition.y * uWorldToMeters, 1.0), 0.0);
  vec3 sun = normalize(uSunDirection);
  vec3 sky = computeAtmosphericScattering(origin, ray, sun, uSunIntensity);
  vec4 clouds = raymarchClouds(origin, ray, sun, uSunIntensity, MAX_CLOUD_DISTANCE, gl_FragCoord.xy);
  vec3 radiance = compositeCloudsWithAtmosphere(sky, clouds);
  // Shared with lighting and reflections as linear HDR radiance.
  gl_FragColor = vec4(radiance, 1.0);
}
