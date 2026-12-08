float atmoRayleighPhase(float mu) {
  return 3.0 / (16.0 * PI) * (1.0 + mu * mu);
}

float atmoMiePhase(float mu) {
  float g = clamp(uMieAnisotropy, 0.0, 0.98);
  float g2 = g * g;
  float denom = max(1.0 + g2 - 2.0 * g * mu, 1e-4);
  return (1.0 - g2) / (4.0 * PI * pow(denom, 1.5));
}

vec3 atmoPlanetPosition(vec3 worldPosition) {
  vec3 cameraRelative = worldPosition - uCameraPosition;
  return vec3(
    cameraRelative.x * uWorldToMeters,
    PLANET_RADIUS + worldPosition.y * uWorldToMeters,
    cameraRelative.z * uWorldToMeters
  );
}

vec2 atmoTransmittanceUv(float height, float sunZenithCosine) {
  float signedCosine = clamp(sunZenithCosine, -1.0, 1.0);
  float warpedCosine = sign(signedCosine) * sqrt(abs(signedCosine));
  float u = 0.5 + 0.5 * warpedCosine;
  float h = clamp(height / (ATMOSPHERE_RADIUS - PLANET_RADIUS), 0.0, 1.0);
  return vec2(u, sqrt(h));
}

vec3 sampleAtmoTransmittancePlanet(vec3 planetPosition, vec3 sunDirection) {
  vec3 sun = normalize(sunDirection);
  vec2 earthHit = atmoRaySphereIntersect(planetPosition, sun, PLANET_RADIUS);
  float height = max(length(planetPosition) - PLANET_RADIUS, 0.0);
  float mu = dot(normalize(planetPosition), sun);
  if (earthHit.x > 1e-3 || (height < 0.5 && mu < -1e-6)) return vec3(0.0);
  if (height >= ATMOSPHERE_RADIUS - PLANET_RADIUS) return vec3(1.0);

  vec2 uv = atmoTransmittanceUv(height, mu);
  return clamp(texture2D(uTransmittanceLut, uv).rgb, vec3(0.0), vec3(1.0));
}

vec3 sampleAtmoMultipleScattering(float height, float sunZenithCosine) {
  return texture2D(uMultiScatteringLut, atmoTransmittanceUv(height, sunZenithCosine)).rgb;
}

vec3 getSkyRadiance(vec3 worldPosition, vec3 direction) {
  vec3 ray = normalize(direction);
  vec2 uv = vec2(
    atan(ray.z, ray.x) / (2.0 * PI) + 0.5,
    asin(clamp(ray.y, 0.0, 1.0)) / (0.5 * PI)
  );
  vec3 current = texture2D(uSkyReflectionTex, uv).rgb;
  vec3 previous = texture2D(uPreviousSkyReflectionTex, uv).rgb;
  return mix(previous, current, clamp(uSkyReflectionBlend, 0.0, 1.0));
}

vec3 getSunTransmittance(vec3 worldPosition, vec3 sunDirection) {
  return sampleAtmoTransmittancePlanet(atmoPlanetPosition(worldPosition), sunDirection);
}

vec3 getSunIrradiance(vec3 worldPosition) {
  return uSolarIrradiance * uSunIntensity
    * getSunTransmittance(worldPosition, normalize(uSunDirection));
}

float atmoCloudShadow(vec3 worldPosition, vec3 sunDirection) {
  if (uCloudsEnabled < 0.5 || uCloudCoverage < 0.02 || sunDirection.y <= 0.01) return 1.0;

  float cloudAltitude = uCloudMinAltitude + 0.5 * max(uCloudThickness, 100.0);
  float travel = max(cloudAltitude - worldPosition.y, 0.0) / max(sunDirection.y, 0.08);
  vec2 cloudPosition = worldPosition.xz + sunDirection.xz * travel;
  vec2 windOffset = uWindDirection * (uTime * uWindSpeed * 0.35);
  float scale = max(uCloudScale, 0.25);
  vec2 weatherUv = (cloudPosition + windOffset) / (42000.0 * scale);
  float weatherCoverage = texture2D(uWeatherTex, weatherUv).r;
  vec3 shapeUv = vec3(
    (cloudPosition.x + windOffset.x) / (7500.0 * scale),
    0.47,
    (cloudPosition.y + windOffset.y) / (7500.0 * scale)
  );
  float cloudShape = texture(uShapeNoiseTex, shapeUv).r;
  float coverage = smoothstep(0.58 - 0.34 * uCloudCoverage, 0.94, weatherCoverage);
  float density = coverage * smoothstep(0.28, 0.78, cloudShape)
    * uCloudDensity * uCloudCoverage;
  float opticalDepth = density * (uCloudShadowStrength / max(sunDirection.y, 0.12));
  return exp(-max(opticalDepth, 0.0));
}

vec3 getMoonIrradiance(vec3 worldPosition) {
  vec3 sunDirection = normalize(uSunDirection);
  vec3 moonDirection = -sunDirection;
  vec3 up = normalize(atmoPlanetPosition(worldPosition));
  float sunElevation = dot(up, sunDirection);
  float moonElevation = dot(up, moonDirection);
  float visibility = (1.0 - smoothstep(-0.08, 0.02, sunElevation))
    * smoothstep(-0.02, 0.04, moonElevation);
  if (visibility <= 0.0) return vec3(0.0);
  vec3 moonTransmittance = getSunTransmittance(worldPosition, moonDirection);
  return vec3(0.72, 0.80, 1.0) * uSolarIrradiance
    * (uSunIntensity * uMoonIntensity * visibility) * moonTransmittance;
}

float atmoDirectionalShadowVisibility(vec4 shadowCoord) {
  if (uShadowEnabled < 0.5) return 1.0;
  vec3 projected = shadowCoord.xyz / max(shadowCoord.w, 1e-5);
  if (any(lessThan(projected, vec3(0.0))) || any(greaterThan(projected, vec3(1.0)))) return 1.0;
  vec2 texel = 1.0 / vec2(textureSize(uShadowMap, 0));
  float visibility = 0.0;
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      float depth = texture(uShadowMap, projected.xy + vec2(float(x), float(y)) * texel).r;
      visibility += projected.z - 0.0012 <= depth ? 1.0 : 0.0;
    }
  }
  return mix(0.62, 1.0, visibility / 9.0);
}

float atmoShBasis(int index, vec3 n) {
  if (index == 0) return 0.282095;
  if (index == 1) return 0.488603 * n.y;
  if (index == 2) return 0.488603 * n.z;
  if (index == 3) return 0.488603 * n.x;
  if (index == 4) return 1.092548 * n.x * n.y;
  if (index == 5) return 1.092548 * n.y * n.z;
  if (index == 6) return 0.315392 * (3.0 * n.y * n.y - 1.0);
  if (index == 7) return 1.092548 * n.x * n.z;
  return 0.546274 * (n.x * n.x - n.z * n.z);
}

vec3 getSkyIrradiance(vec3 worldPosition, vec3 normal) {
  vec3 n = normalize(normal);
  vec3 c0 = texture2D(uSkyIrradianceTex, vec2(0.5 / 9.0, 0.5)).rgb;
  vec3 c1 = texture2D(uSkyIrradianceTex, vec2(1.5 / 9.0, 0.5)).rgb;
  vec3 c2 = texture2D(uSkyIrradianceTex, vec2(2.5 / 9.0, 0.5)).rgb;
  vec3 c3 = texture2D(uSkyIrradianceTex, vec2(3.5 / 9.0, 0.5)).rgb;
  vec3 c4 = texture2D(uSkyIrradianceTex, vec2(4.5 / 9.0, 0.5)).rgb;
  vec3 c5 = texture2D(uSkyIrradianceTex, vec2(5.5 / 9.0, 0.5)).rgb;
  vec3 c6 = texture2D(uSkyIrradianceTex, vec2(6.5 / 9.0, 0.5)).rgb;
  vec3 c7 = texture2D(uSkyIrradianceTex, vec2(7.5 / 9.0, 0.5)).rgb;
  vec3 c8 = texture2D(uSkyIrradianceTex, vec2(8.5 / 9.0, 0.5)).rgb;

  vec3 irradiance = PI * c0 * 0.282095;
  irradiance += (2.0 * PI / 3.0) * (
      c1 * (0.488603 * n.y)
    + c2 * (0.488603 * n.z)
    + c3 * (0.488603 * n.x)
  );
  irradiance += (PI / 4.0) * (
      c4 * (1.092548 * n.x * n.y)
    + c5 * (1.092548 * n.y * n.z)
    + c6 * (0.315392 * (3.0 * n.y * n.y - 1.0))
    + c7 * (1.092548 * n.x * n.z)
    + c8 * (0.546274 * (n.x * n.x - n.z * n.z))
  );
  return max(irradiance, vec3(0.0));
}

vec3 getEnvironmentRadiance(vec3 worldPosition, vec3 direction) {
  return getSkyRadiance(worldPosition, direction);
}

vec3 evaluateAtmosphereSegment(vec3 startWorld, vec3 endWorld, out vec3 transmittance) {
  vec3 segment = endWorld - startWorld;
  float distanceWorld = length(segment);
  float distanceMeters = distanceWorld * uWorldToMeters;
  if (distanceMeters <= 1e-4) {
    transmittance = vec3(1.0);
    return vec3(0.0);
  }

  vec3 viewDirection = normalize(segment);
  vec3 sunDirection = normalize(uSunDirection);
  vec3 moonDirection = -sunDirection;
  float phaseR = atmoRayleighPhase(dot(viewDirection, sunDirection));
  float phaseM = atmoMiePhase(dot(viewDirection, sunDirection));
  float moonPhaseR = atmoRayleighPhase(dot(viewDirection, moonDirection));
  float moonPhaseM = atmoMiePhase(dot(viewDirection, moonDirection));

  const int MAX_AERIAL_STEPS = 8;
  int aerialSteps = distanceMeters < 500.0 ? 1 : clamp(uAerialSteps, 1, MAX_AERIAL_STEPS);
  float stepWorld = distanceWorld / float(aerialSteps);
  float stepMeters = distanceMeters / float(aerialSteps);
  vec3 viewTransmittance = vec3(1.0);
  vec3 inScattering = vec3(0.0);

  for (int i = 0; i < MAX_AERIAL_STEPS; i++) {
    if (i >= aerialSteps) break;
    vec3 sampleWorld = startWorld + viewDirection * ((float(i) + 0.5) * stepWorld);
    vec3 planetPosition = atmoPlanetPosition(sampleWorld);
    float height = max(length(planetPosition) - PLANET_RADIUS, 0.0);
    float densityR = atmoRayleighDensity(height);
    float densityM = atmoMieDensity(height);
    float localHeight = max(sampleWorld.y * uWorldToMeters - uFogBaseHeight, 0.0);
    float localDensity = max(uFogDensity, 0.0)
      * exp(-localHeight * max(uFogHeightFalloff, 0.0));

    vec3 extinction = atmoExtinction(height) + vec3(localDensity);
    vec3 stepTransmittance = exp(-extinction * stepMeters);
    vec3 stepIntegral = (vec3(1.0) - stepTransmittance)
      / max(extinction, vec3(1e-8));

    vec3 rayleighScatter = BETA_RAYLEIGH * densityR;
    vec3 mieScatter = BETA_MIE_SCATTERING * densityM;
    vec3 sunTransmittance = getSunTransmittance(sampleWorld, sunDirection);
    vec3 sunIrradiance = uSolarIrradiance * uSunIntensity * sunTransmittance
      * atmoCloudShadow(sampleWorld, sunDirection);
    vec3 source = sunIrradiance * (rayleighScatter * phaseR + mieScatter * phaseM);

    float sunZenithCosine = dot(normalize(planetPosition), sunDirection);
    vec3 multipleScattering = sampleAtmoMultipleScattering(height, sunZenithCosine);
    source += (rayleighScatter + mieScatter) * multipleScattering;

    vec3 moonIrradiance = getMoonIrradiance(sampleWorld);
    source += moonIrradiance * (
      rayleighScatter * moonPhaseR + mieScatter * moonPhaseM
    );

    if (localDensity > 0.0) {
      float fogPhase = atmoMiePhase(dot(viewDirection, sunDirection));
      vec3 fogSun = sunIrradiance * (localDensity * fogPhase);
      vec3 fogSky = getSkyRadiance(sampleWorld, vec3(0.0, 1.0, 0.0))
        * (localDensity / (4.0 * PI));
      source += fogSun + fogSky;
    }

    inScattering += viewTransmittance * source * stepIntegral;
    viewTransmittance *= stepTransmittance;
  }

  transmittance = viewTransmittance;
  return inScattering;
}

vec3 atmoACES(vec3 color) {
  const float a = 2.51;
  const float b = 0.03;
  const float c = 2.43;
  const float d = 0.59;
  const float e = 0.14;
  return clamp((color * (a * color + b)) / (color * (c * color + d) + e), 0.0, 1.0);
}

vec3 atmoLinearToSRGB(vec3 color) {
  vec3 low = color * 12.92;
  vec3 high = 1.055 * pow(max(color, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055;
  return mix(high, low, 1.0 - step(vec3(0.0031308), color));
}

vec3 evaluateAtmosphericSurface(vec3 albedo, vec3 normal, vec3 worldPosition) {
  vec3 n = normalize(normal);
  vec3 sunDirection = normalize(uSunDirection);
  float NoL = max(dot(n, sunDirection), 0.0);
  float cloudVisibility = atmoCloudShadow(worldPosition, sunDirection);
  float shadowVisibility = atmoDirectionalShadowVisibility();
  vec3 direct = getSunIrradiance(worldPosition) * NoL * cloudVisibility * shadowVisibility;
  vec3 moonDirect = getMoonIrradiance(worldPosition) * max(dot(n, -sunDirection), 0.0);
  vec3 sky = getSkyIrradiance(worldPosition, n);
  vec3 groundBounce = uGroundAlbedo
    * uGroundBounceStrength * (1.0 + max(n.y, 0.0));
  return albedo * (direct + moonDirect + sky + groundBounce) / PI;
}

vec3 finishAtmosphericSurface(vec3 linearRadiance) {
  return atmoLinearToSRGB(atmoACES(max(linearRadiance, vec3(0.0)) * uExposure));
}
