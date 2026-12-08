#include "./lib/uniforms.glsl"
#include "./lib/atmosphere_parameters.glsl"
#include "./lib/atmosphere_lighting.glsl"

varying vec2 vUv;

const int MULTI_VIEW_SAMPLES = 8;
const int MULTI_RAY_STEPS = 8;

vec3 integrateSingleScatter(vec3 origin, vec3 viewDirection, vec3 sunDirection) {
  vec2 atmosphereHit = atmoRaySphereIntersect(origin, viewDirection, ATMOSPHERE_RADIUS);
  if (atmosphereHit.y <= 0.0) return vec3(0.0);

  vec2 groundHit = atmoRaySphereIntersect(origin, viewDirection, PLANET_RADIUS);
  float rayEnd = atmosphereHit.y;
  float height = max(length(origin) - PLANET_RADIUS, 0.0);
  if (groundHit.x > 1e-3) {
    rayEnd = min(rayEnd, groundHit.x);
  } else if (height < 0.5 && dot(normalize(origin), viewDirection) < -1e-6) {
    return vec3(0.0);
  }
  if (rayEnd <= 0.0) return vec3(0.0);

  float stepLength = rayEnd / float(MULTI_RAY_STEPS);
  vec3 viewTransmittance = vec3(1.0);
  vec3 radiance = vec3(0.0);
  float mu = dot(viewDirection, sunDirection);
  float phaseR = 3.0 / (16.0 * PI) * (1.0 + mu * mu);
  float g = clamp(uMieAnisotropy, 0.0, 0.98);
  float g2 = g * g;
  float phaseDenom = max(1.0 + g2 - 2.0 * g * mu, 1e-4);
  float phaseM = (1.0 - g2) / (4.0 * PI * pow(phaseDenom, 1.5));

  for (int i = 0; i < MULTI_RAY_STEPS; i++) {
    vec3 samplePosition = origin + viewDirection * ((float(i) + 0.5) * stepLength);
    float sampleHeight = max(length(samplePosition) - PLANET_RADIUS, 0.0);
    float densityR = atmoRayleighDensity(sampleHeight);
    float densityM = atmoMieDensity(sampleHeight);
    float densityO = atmoOzoneDensity(sampleHeight);
    vec3 extinction = BETA_RAYLEIGH * densityR
      + BETA_MIE_EXTINCTION * densityM
      + BETA_OZONE_ABSORPTION * densityO;
    vec3 scattering = BETA_RAYLEIGH * densityR * phaseR
      + BETA_MIE_SCATTERING * densityM * phaseM;
    vec3 stepTransmittance = exp(-extinction * stepLength);
    vec3 stepIntegral = (vec3(1.0) - stepTransmittance)
      / max(extinction, vec3(1e-8));
    vec3 sunTransmittance = sampleAtmoTransmittancePlanet(samplePosition, sunDirection);
    radiance += viewTransmittance * sunTransmittance
      * uSolarIrradiance * uSunIntensity * scattering * stepIntegral;
    viewTransmittance *= stepTransmittance;
  }
  return radiance;
}

void main() {
  float signedU = (vUv.x - 0.5) * 2.0;
  float sunMu = sign(signedU) * signedU * signedU;
  float height = vUv.y * vUv.y * (ATMOSPHERE_RADIUS - PLANET_RADIUS);
  vec3 origin = vec3(0.0, PLANET_RADIUS + height, 0.0);
  vec3 sunDirection = normalize(vec3(sqrt(max(1.0 - sunMu * sunMu, 0.0)), sunMu, 0.0));
  vec3 averageSingleScatter = vec3(0.0);
  const float goldenAngle = 2.39996322973;

  for (int i = 0; i < MULTI_VIEW_SAMPLES; i++) {
    float viewMu = 1.0 - 2.0 * (float(i) + 0.5) / float(MULTI_VIEW_SAMPLES);
    float radius = sqrt(max(1.0 - viewMu * viewMu, 0.0));
    float phi = float(i) * goldenAngle;
    vec3 viewDirection = vec3(radius * cos(phi), viewMu, radius * sin(phi));
    averageSingleScatter += integrateSingleScatter(origin, viewDirection, sunDirection);
  }
  averageSingleScatter /= float(MULTI_VIEW_SAMPLES);

  float densityR = atmoRayleighDensity(height);
  float densityM = atmoMieDensity(height);
  float densityO = atmoOzoneDensity(height);
  vec3 scatteringCoefficient = BETA_RAYLEIGH * densityR + BETA_MIE_SCATTERING * densityM;
  vec3 extinction = atmoExtinction(height);
  vec3 singleScatterAlbedo = clamp(
    scatteringCoefficient / max(extinction, vec3(1e-8)),
    vec3(0.0),
    vec3(0.98)
  );
  float groundAlbedo = dot(uGroundAlbedo, vec3(0.2126, 0.7152, 0.0722));
  vec3 feedback = 1.0 / max(vec3(1.0) - singleScatterAlbedo * 0.45 - groundAlbedo * 0.08, vec3(0.25));
  vec3 multipleScattering = averageSingleScatter * singleScatterAlbedo * feedback;

  gl_FragColor = vec4(multipleScattering, 1.0);
}
