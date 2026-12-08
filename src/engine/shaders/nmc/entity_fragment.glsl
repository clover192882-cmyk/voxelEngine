#include "./lib/uniforms.glsl"
#include <common>
#include <lights_pars_begin>
#include <shadowmap_pars_fragment>
#include <shadowmask_pars_fragment>
#include "./lib/atmosphere_parameters.glsl"
#include "./lib/atmosphere_lighting.glsl"
varying vec2 vSkinUv;
uniform mat4 uShadowMatrix;
varying vec3 vWorldPosition;
varying vec3 vWorldNormal;

void main() {
  vec4 diffuse = texture2D(uSkin, vSkinUv);
  if (diffuse.a < 0.5) discard;

  vec3 normal = normalize(vWorldNormal);
  vec3 sunDirection = normalize(uSunDirection);
  float sunVisibility = atmoDirectionalShadowVisibility(uShadowMatrix * vec4(vWorldPosition, 1.0));
  if (uDebugMode == 17) {
    gl_FragColor = vec4(vec3(sunVisibility), 1.0);
    return;
  }
  if (uDebugMode == 18) {
    gl_FragColor = vec4(getSunTransmittance(vWorldPosition, sunDirection), 1.0);
    return;
  }
  if (uDebugMode == 19) {
    vec3 direct = diffuse.rgb * getSunIrradiance(vWorldPosition)
      * max(dot(normal, sunDirection), 0.0) * sunVisibility / PI;
    gl_FragColor = vec4(finishAtmosphericSurface(direct), 1.0);
    return;
  }
  if (uDebugMode == 20) {
    vec3 sky = diffuse.rgb * getSkyIrradiance(vWorldPosition, normal) / PI;
    gl_FragColor = vec4(finishAtmosphericSurface(sky), 1.0);
    return;
  }
  if (uDebugMode == 21) {
    gl_FragColor = vec4(diffuse.rgb, 1.0);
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

  vec3 radiance = evaluateAtmosphericSurface(
    max(diffuse.rgb, vec3(0.0)),
    normal,
    vWorldPosition, sunVisibility
  );
  vec3 atmosphereTransmittance;
  vec3 inScattering = evaluateAtmosphereSegment(uCameraPosition, vWorldPosition, atmosphereTransmittance);
  radiance = radiance * atmosphereTransmittance + inScattering;

  gl_FragColor = vec4(finishAtmosphericSurface(radiance), diffuse.a);
}
