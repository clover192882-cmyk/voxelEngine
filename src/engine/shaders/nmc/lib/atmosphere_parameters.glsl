#ifndef PI
const float PI = 3.14159265359;
#endif
#define PLANET_RADIUS uPlanetRadius
#define ATMOSPHERE_RADIUS (uPlanetRadius + uAtmosphereHeight)
#define RAYLEIGH_HEIGHT uRayleighScaleHeight
#define MIE_HEIGHT uMieScaleHeight
#define BETA_RAYLEIGH uBetaRayleigh
#define BETA_MIE_SCATTERING uBetaMieScattering
#define BETA_MIE_EXTINCTION uBetaMieExtinction
#define BETA_OZONE_ABSORPTION uBetaOzoneAbsorption
#define EARTH_RADIUS PLANET_RADIUS
#define RAYLEIGH_SCALE_HEIGHT RAYLEIGH_HEIGHT
#define MIE_SCALE_HEIGHT MIE_HEIGHT
#define RAYLEIGH_SCATTER BETA_RAYLEIGH
#define MIE_SCATTER BETA_MIE_SCATTERING
#define MIE_EXTINCTION BETA_MIE_EXTINCTION

float atmoRayleighDensity(float height) {
  return exp(-max(height, 0.0) / RAYLEIGH_HEIGHT) * max(uRayleighDensity, 0.0);
}

float atmoMieDensity(float height) {
  return exp(-max(height, 0.0) / MIE_HEIGHT) * max(uMieDensity, 0.0);
}

float atmoOzoneDensity(float height) {
  float profile = max(0.0, 1.0 - abs(height - uOzoneCenterHeight)
    / max(uOzoneHalfWidth, 1e-3));
  return profile * max(uOzoneDensity, 0.0);
}

vec3 atmoExtinction(float height) {
  return BETA_RAYLEIGH * atmoRayleighDensity(height)
    + BETA_MIE_EXTINCTION * atmoMieDensity(height)
    + BETA_OZONE_ABSORPTION * atmoOzoneDensity(height);
}

vec2 atmoRaySphereIntersect(vec3 origin, vec3 direction, float radius) {
  vec3 ray = normalize(direction);
  float originRadius = length(origin);
  float height = originRadius - radius;
  float b = dot(origin, ray);
  // Avoid subtracting two values near radius^2, which loses precision for
  // camera rays grazing the ground or atmosphere boundary.
  float c = height * (2.0 * radius + height);
  float discriminant = b * b - c;
  if (discriminant < 0.0) return vec2(-1.0);

  float root = sqrt(max(discriminant, 0.0));
  float q = -b - (b >= 0.0 ? root : -root);
  if (abs(q) < 1e-5) return vec2(-b - root, -b + root);
  float otherRoot = c / q;
  return vec2(min(q, otherRoot), max(q, otherRoot));
}
