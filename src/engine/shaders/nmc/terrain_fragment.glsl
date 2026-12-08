#include "./lib/uniforms.glsl"
#include <common>
#include <lights_pars_begin>
#include <shadowmap_pars_fragment>
#include <shadowmask_pars_fragment>
#include "./lib/atmosphere_parameters.glsl"
#include "./lib/atmosphere_lighting.glsl"

varying vec2 vUv;
#include "../sampleBlock.glsl"
varying float vLodLevel;
varying float vLayer;
varying vec3 vWorldPosition;
varying vec3 vWorldNormal;
in vec4 vShadowCoord;

void main() {
  vec4 diffuse = sampleBlock(uBlockTextures, vUv, vLayer, vLodLevel, distance(vWorldPosition.xz, uCameraPosition.xz));
  
  if (uAlphaCutoff > 0.0 && diffuse.a < uAlphaCutoff) {
    discard;
  }

  if (uAlphaCutoff > 0.0) {
    diffuse.a = 1.0;
  }

  vec3 albedo = max(diffuse.rgb, vec3(0.0));
  vec3 normal = normalize(vWorldNormal);
  vec3 sunDirection = normalize(uSunDirection);
  float sunVisibility = atmoDirectionalShadowVisibility(vShadowCoord);
  if (uDebugMode == 17) {
    gl_FragColor = vec4(vec3(sunVisibility), 1.0);
    return;
  }
  if (uDebugMode == 18) {
    gl_FragColor = vec4(getSunTransmittance(vWorldPosition, sunDirection), 1.0);
    return;
  }
  if (uDebugMode == 19) {
    vec3 direct = albedo * getSunIrradiance(vWorldPosition)
      * max(dot(normal, sunDirection), 0.0) * sunVisibility / PI;
    gl_FragColor = vec4(finishAtmosphericSurface(direct), 1.0);
    return;
  }
  if (uDebugMode == 20) {
    vec3 sky = albedo * getSkyIrradiance(vWorldPosition, normal) / PI;
    gl_FragColor = vec4(finishAtmosphericSurface(sky), 1.0);
    return;
  }
  if (uDebugMode == 21) {
    gl_FragColor = vec4(albedo, 1.0);
    return;
  }
  if (uDebugMode == 22) {
    gl_FragColor = vec4(normal * 0.5 + 0.5, 1.0);
    return;
  }
  if (uDebugMode == 23) {
    float sunCosine = max(dot(normal, sunDirection), 0.0);
    gl_FragColor = vec4(vec3(sunCosine), 1.0);
    return;
  }

  vec3 radiance = evaluateAtmosphericSurface(albedo, normal, vWorldPosition, sunVisibility);
  vec3 atmosphereTransmittance;
  vec3 inScattering = evaluateAtmosphereSegment(uCameraPosition, vWorldPosition, atmosphereTransmittance);
  radiance = radiance * atmosphereTransmittance + inScattering;

  gl_FragColor = vec4(finishAtmosphericSurface(radiance), diffuse.a);
}
