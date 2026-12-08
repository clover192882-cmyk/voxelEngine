const float MAX_CLOUD_DISTANCE = 180000.0;
const float CLOUD_CHUNK_LENGTH = 12000.0;
const int MAX_CLOUD_RAY_STEPS = 128;
const int MAX_CLOUD_LIGHT_STEPS = 12;

#include "./uniforms.glsl"
#include "./helper.glsl"
#include "./atmosphere_parameters.glsl"
#include "./atmosphere_lighting.glsl"

// ============================================================================
// Core Math, Scattering & Extinction Helpers
// ============================================================================

float rayleighPhase(float cosTheta) {
  return (3.0 / (16.0 * PI)) * (1.0 + cosTheta * cosTheta);
}

float henyeyGreenstein(float cosTheta, float g) {
  float g2 = g * g;
  float denom = max(1.0 + g2 - 2.0 * g * cosTheta, 1e-4);
  return (1.0 - g2) / (4.0 * PI * pow(denom, 1.5));
}

float miePhase(float cosTheta, float g) {
  return henyeyGreenstein(cosTheta, clamp(uMieAnisotropy, 0.0, 0.98));
}

float beerLambert(float opticalDepth) {
  return exp(-max(opticalDepth, 0.0));
}

vec3 atmosphericStars(vec3 rayDirection) {
  vec2 skyUv = vec2(
    atan(rayDirection.z, rayDirection.x) / (2.0 * PI) + 0.5,
    asin(clamp(rayDirection.y, 0.0, 1.0)) / (0.5 * PI)
  );
  vec2 grid = skyUv * vec2(768.0, 384.0);
  vec2 cell = floor(grid);
  vec2 hashCell = vec2(mod(cell.x, 768.0), cell.y);
  float h1 = fract(sin(dot(hashCell, vec2(127.1, 311.7))) * 43758.5453);
  if (h1 < 0.9965) return vec3(0.0);

  float h2 = fract(sin(dot(hashCell + 19.19, vec2(269.5, 183.3))) * 24634.6345);
  vec2 offset = vec2(h1, h2);
  float radius = mix(0.035, 0.16, fract(h2 * 71.73));
  float pixelFootprint = max(fwidth(grid.x), fwidth(grid.y));
  float distanceToStar = length(fract(grid) - offset);
  float coverage = 1.0 - smoothstep(radius, radius + max(pixelFootprint, 0.015), distanceToStar);
  float brightness = 0.025 + 0.85 * pow(fract(h1 * 97.31), 12.0);
  vec3 tint = mix(vec3(0.72, 0.82, 1.0), vec3(1.0, 0.92, 0.78), h2);
  return tint * brightness * coverage;
}

float cloudHorizonFade(vec3 rayOrigin, vec3 rayDir,
                       float cloudMinRadius, float cloudMaxRadius) {
  float cameraRadius = length(rayOrigin);
  float viewElevation = dot(rayOrigin / max(cameraRadius, 1.0), normalize(rayDir));

  if (cameraRadius < cloudMinRadius) {
    float earthToCamera = min(EARTH_RADIUS / max(cameraRadius, 1.0), 1.0);
    float groundHorizon = -sqrt(max(1.0 - earthToCamera * earthToCamera, 0.0));
    return smoothstep(groundHorizon, groundHorizon + 0.2, viewElevation);
  }

  if (cameraRadius <= cloudMaxRadius) return 1.0;

  float cloudToCamera = min(cloudMaxRadius / max(cameraRadius, 1.0), 1.0);
  float cloudHorizon = -sqrt(max(1.0 - cloudToCamera * cloudToCamera, 0.0));
  return 1.0 - smoothstep(cloudHorizon - 0.2, cloudHorizon, viewElevation);
}

// ============================================================================
// Atmospheric Scattering & Transmittance Pipeline
// ============================================================================

bool computeLightOpticalDepth(
  vec3 samplePos,
  vec3 sunDir,
  out vec3 opticalDepth
) {
  vec2 earthHit = atmoRaySphereIntersect(samplePos, sunDir, PLANET_RADIUS);
  if (earthHit.x > 0.0) {
    opticalDepth = vec3(0.0);
    return false;
  }

  vec2 atmoHit = atmoRaySphereIntersect(samplePos, sunDir, ATMOSPHERE_RADIUS);
  float segmentLen = max(atmoHit.y, 0.0);
  int lightStepCount = clamp(uLightSteps, 1, 16);
  float stepSize = segmentLen / float(lightStepCount);

  opticalDepth = vec3(0.0);

  for (int j = 0; j < 16; j++) {
    if (j >= lightStepCount) break;
    float t = (float(j) + 0.5) * stepSize;
    vec3 pos = samplePos + sunDir * t;
    float height = max(length(pos) - PLANET_RADIUS, 0.0);
    opticalDepth += atmoExtinction(height) * stepSize;
  }

  return true;
}

vec3 sampleAtmosphericSunTransmittance(vec3 samplePos, vec3 sunDir) {
  return sampleAtmoTransmittancePlanet(samplePos, sunDir);
}

vec3 computeAtmosphericScatteringSegment(
  vec3 rayOrigin,
  vec3 rayDir,
  float tStart,
  float tEnd,
  vec3 sunDir,
  float sunIntensity,
  out vec3 outTransmittance
) {
  float segmentLen = max(tEnd - tStart, 0.0);
  if (segmentLen <= 0.0) {
    outTransmittance = vec3(1.0);
    return vec3(0.0);
  }

  int primaryStepCount = max(uPrimarySteps, 4);
  float stepSize = segmentLen / float(primaryStepCount);
  vec3 viewTransmittance = vec3(1.0);
  vec3 totalScattering = vec3(0.0);
  float phaseR = rayleighPhase(dot(rayDir, sunDir));
  float phaseM = miePhase(dot(rayDir, sunDir), uMieAnisotropy);

  for (int i = 0; i < 128; i++) {
    if (i >= primaryStepCount) break;
    float t = tStart + (float(i) + 0.5) * stepSize;
    vec3 samplePos = rayOrigin + rayDir * t;
    float height = max(length(samplePos) - PLANET_RADIUS, 0.0);
    float densityR = atmoRayleighDensity(height);
    float densityM = atmoMieDensity(height);
    float densityO = atmoOzoneDensity(height);
    vec3 extinction = BETA_RAYLEIGH * densityR
      + BETA_MIE_EXTINCTION * densityM
      + BETA_OZONE_ABSORPTION * densityO;
    vec3 scattering = BETA_RAYLEIGH * densityR * phaseR
      + BETA_MIE_SCATTERING * densityM * phaseM;
    vec3 stepTransmittance = exp(-extinction * stepSize);
    vec3 stepIntegral = (vec3(1.0) - stepTransmittance)
      / max(extinction, vec3(1e-8));
    vec3 sunTransmittance = sampleAtmosphericSunTransmittance(samplePos, sunDir);
    float sunZenithCosine = dot(normalize(samplePos), sunDir);
    vec3 multipleScattering = sampleAtmoMultipleScattering(height, sunZenithCosine);
    vec3 multipleScatteringSource =
      (BETA_RAYLEIGH * densityR + BETA_MIE_SCATTERING * densityM)
      * multipleScattering;
    vec3 groundUp = normalize(samplePos);
    vec3 groundBounceRadiance = uGroundAlbedo * uSolarIrradiance
      * (sunIntensity * max(dot(groundUp, sunDir), 0.0))
      * sunTransmittance / PI;
    // One ground-reflected atmospheric bounce provides a low-cost, albedo-aware
    // second-order contribution without adding a white ambient term.
    vec3 groundScattering = (BETA_RAYLEIGH * densityR
      + BETA_MIE_SCATTERING * densityM) * groundBounceRadiance / (4.0 * PI);
    totalScattering += viewTransmittance
      * (sunTransmittance * sunIntensity * scattering
        + groundScattering + multipleScatteringSource)
      * stepIntegral;
    viewTransmittance *= stepTransmittance;
  }

  outTransmittance = viewTransmittance;
  return totalScattering;
}

// Thin upper decks use spherical sheets. The lower cumulus volume is
// composited in front of these by the existing cloud raymarch.
vec3 upperCloudLayer(vec3 background, vec3 origin, vec3 ray, vec3 sun,
                     float intensity, float altitude, bool cirrus) {
  vec2 hit = raySphereIntersect(origin, ray, EARTH_RADIUS + altitude);
  float distanceToLayer = hit.x > 0.0 ? hit.x : hit.y;
  if (distanceToLayer <= 0.0 || distanceToLayer >= MAX_CLOUD_DISTANCE) return background;

  vec3 point = origin + ray * distanceToLayer;
  vec2 wind = uWindDirection;
  vec2 position = (point.xz + uCameraPosition.xz +
    wind * uTime * uWindSpeed * (cirrus ? 1.6 : 0.8)) / max(uCloudScale, 0.25);
  vec2 flow = vec2(dot(position, wind), dot(position, vec2(-wind.y, wind.x)));
  float regionalCover = texture(uWeatherTex, position / 64000.0 + (cirrus ? 0.37 : 0.71)).g;
  float threshold = mix(0.68, 0.35, uCloudCoverage);
  float cover = smoothstep(threshold, threshold + 0.22, regionalCover);
  float shape;
  if (cirrus) {
    float curl = texture(uShapeNoiseTex, vec3(position / 58000.0, 0.41)).r;
    vec2 strands = flow / vec2(62000.0, 6500.0);
    strands.y += 0.9 * curl;
    shape = smoothstep(0.42, 0.76, texture(uShapeNoiseTex, vec3(strands, 0.73)).r);
  } else {
    float veil = texture(uShapeNoiseTex, vec3(flow / vec2(36000.0, 22000.0), 0.19)).r;
    // Broad, uneven sheets with clear lanes between banks.
    float bank = texture(uShapeNoiseTex, vec3(flow / (altitude * vec2(5.0, 3.0)), regionalCover)).r;
    cover = smoothstep(0.56 - 0.30 * uCloudCoverage, 0.84,
                       0.70 * bank + 0.30 * regionalCover) * uCloudCoverage;
    shape = veil;
  }
  // A slanted sightline passes through more of the sheet than a vertical one.
  vec3 localUp = normalize(point);
  float column = shape * uCloudDensity * (cirrus ? 0.28 : 0.94);
  float opacity = cover * (1.0 - beerLambert(column / max(abs(dot(localUp, ray)), 0.01)));
  float cloudRadius = EARTH_RADIUS + altitude;
  opacity *= cloudHorizonFade(origin, ray, cloudRadius, cloudRadius);
  opacity *= 1.0 - smoothstep(70000.0, MAX_CLOUD_DISTANCE, distanceToLayer);
  if (opacity < 0.001) return background;

  vec3 sunlight = sampleAtmosphericSunTransmittance(point, sun);
  float daylight = smoothstep(-0.12, 0.15, dot(normalize(point), sun));
  vec3 radiance = sunlight * intensity * (0.045 + 0.035 * pow(max(dot(ray, sun), 0.0), 4.0));
  if (!cirrus) {
    // Sunlight crosses the deck before reaching its underside.
    radiance *= beerLambert(column / max(abs(dot(localUp, sun)), 0.01));
  }
  radiance += mix(vec3(0.012, 0.018, 0.030), vec3(0.15, 0.19, 0.23), daylight);
  return mix(background, radiance, clamp(opacity, 0.0, 1.0));
}

vec3 computeAtmosphericScattering(
  vec3 rayOrigin,
  vec3 rayDir,
  vec3 sunDir,
  float sunIntensity
) {
  vec2 atmoHit = raySphereIntersect(rayOrigin, rayDir, ATMOSPHERE_RADIUS);
  if (atmoHit.y < 0.0) {
    return vec3(0.0);
  }

  float tStart = max(atmoHit.x, 0.0);
  vec2 earthHit = raySphereIntersect(rayOrigin, rayDir, EARTH_RADIUS);
  bool hitsEarth = earthHit.x > 0.0 && earthHit.x < atmoHit.y;
  float tEnd = hitsEarth ? earthHit.x : atmoHit.y;

  vec3 viewTransmittance;
  vec3 scattered = computeAtmosphericScatteringSegment(
    rayOrigin,
    rayDir,
    tStart,
    tEnd,
    sunDir,
    sunIntensity,
    viewTransmittance
  );

  float eyeRadius = length(rayOrigin);
  float horizonSine = -sqrt(max(0.0, 1.0 - pow(EARTH_RADIUS / eyeRadius, 2.0)));
  float depression = horizonSine - dot(rayDir, rayOrigin / eyeRadius);
  // Carry the tangent haze smoothly through the full lower sky toward the ground.
  float lowerSkySpan = max((1.0 + horizonSine) * 0.9, 0.18);
  float groundWeight = smoothstep(0.0, lowerSkySpan, max(depression, 0.0));
  float cosTheta = dot(rayDir, sunDir);

  if (hitsEarth) {
    if (groundWeight < 1.0) {
      vec3 up = rayOrigin / eyeRadius;
      vec3 horizontal = normalize(rayDir - up * dot(rayDir, up));
      vec3 tangentRay = horizontal * sqrt(1.0 - horizonSine * horizonSine) + up * horizonSine;
      float airExit = raySphereIntersect(rayOrigin, tangentRay, ATMOSPHERE_RADIUS).y;
      vec3 tangentTransmission;
      vec3 haze = computeAtmosphericScatteringSegment(rayOrigin, tangentRay, 0.0, airExit,
        sunDir, sunIntensity, tangentTransmission);
      scattered = mix(haze, scattered, groundWeight);
    }

    float planetChordLength = max(earthHit.y - max(earthHit.x, 0.0), 0.0);
    float skyWeight = exp(-planetChordLength * 1e-6);
    scattered *= mix(vec3(0.2, 0.3, 0.4), vec3(1.0), skyWeight);
  } else {
    float sunAngle = acos(clamp(cosTheta, -1.0, 1.0));
    float sunMask = 1.0 - smoothstep(0.9 * uSunAngularRadius, 1.1 * uSunAngularRadius, sunAngle);
    vec3 sunDisk = sunMask * sunIntensity
      * mix(0.4, 1.0, sqrt(max(0.0, 1.0 - pow(sunAngle / uSunAngularRadius, 2.0))))
      * viewTransmittance;
    if (uEnvironmentPass < 0.5) scattered += sunDisk;
    vec3 moonDir = -sunDir;
    float sunElevation = dot(normalize(rayOrigin), sunDir);
    float moonElevation = -sunElevation;
    float moonVisibility = (1.0 - smoothstep(-0.08, 0.02, sunElevation)) * smoothstep(-0.02, 0.04, moonElevation);
    float moonAngle = acos(clamp(dot(rayDir, moonDir), -1.0, 1.0));
    float moonDisk = 1.0 - smoothstep(0.9 * uMoonAngularRadius, 1.1 * uMoonAngularRadius, moonAngle);
    float moonGlow = 0.05 * exp(-moonAngle / (3.0 * uMoonAngularRadius));
    scattered += vec3(0.72, 0.80, 1.0) * (moonDisk * 0.8 + moonGlow) * moonVisibility * viewTransmittance;
    float nightFactor = 1.0 - smoothstep(-0.12, -0.02, sunElevation);
    float moonGlare = 1.0 - 0.65 * exp(-moonAngle / 0.12) * moonVisibility;
    scattered += atmosphericStars(rayDir) * nightFactor * moonGlare * viewTransmittance;
  }

  if (!hitsEarth && uCloudsEnabled > 0.5 && uDebugMode == 0) {
    scattered = upperCloudLayer(scattered, rayOrigin, rayDir, sunDir, sunIntensity, 10000.0, true);
    scattered = upperCloudLayer(scattered, rayOrigin, rayDir, sunDir, sunIntensity, 5200.0, false);
  }
  return scattered;
}

void estimateAmbientSkyIrradiance(
  vec3 samplePos,
  vec3 sunDir,
  float sunIntensity,
  out vec3 skyTop,
  out vec3 skyHorizon,
  out vec3 groundBounce
) {
  vec3 upDir = normalize(samplePos);
  vec3 horizonDir = normalize(vec3(sunDir.x, 0.08, sunDir.z));
  if (length(vec3(sunDir.x, 0.0, sunDir.z)) < 1e-4) {
    horizonDir = normalize(vec3(1.0, 0.08, 0.0));
  }

  vec3 dummyT;
  vec2 zenithHit = raySphereIntersect(samplePos, upDir, ATMOSPHERE_RADIUS);
  skyTop = computeAtmosphericScatteringSegment(
    samplePos,
    upDir,
    0.0,
    max(zenithHit.y, 1.0),
    sunDir,
    sunIntensity,
    dummyT
  );

  vec2 horizonHit = raySphereIntersect(samplePos, horizonDir, ATMOSPHERE_RADIUS);
  skyHorizon = computeAtmosphericScatteringSegment(
    samplePos,
    horizonDir,
    0.0,
    min(max(horizonHit.y, 1.0), 120000.0),
    sunDir,
    sunIntensity,
    dummyT
  );

  vec3 directAtSample = sampleAtmosphericSunTransmittance(samplePos, sunDir) * sunIntensity;
  float sunElev = max(dot(upDir, sunDir), 0.0);
  groundBounce = (directAtSample * sunElev * 0.18 + skyHorizon * 0.25) * vec3(0.22, 0.23, 0.25);
}

// ============================================================================
// Procedural Noise Functions (3D Hash, Perlin, Worley, FBM, Perlin-Worley)
// ============================================================================

vec3 hash3D(vec3 p) {
  p = vec3(
    dot(p, vec3(127.1, 311.7, 74.7)),
    dot(p, vec3(269.5, 183.3, 246.1)),
    dot(p, vec3(113.5, 271.9, 124.6))
  );
  return fract(sin(p) * 43758.5453123);
}

float perlinNoise3D(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  vec3 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);

  float n000 = dot(hash3D(i + vec3(0.0, 0.0, 0.0)) * 2.0 - 1.0, f - vec3(0.0, 0.0, 0.0));
  float n100 = dot(hash3D(i + vec3(1.0, 0.0, 0.0)) * 2.0 - 1.0, f - vec3(1.0, 0.0, 0.0));
  float n010 = dot(hash3D(i + vec3(0.0, 1.0, 0.0)) * 2.0 - 1.0, f - vec3(0.0, 1.0, 0.0));
  float n110 = dot(hash3D(i + vec3(1.0, 1.0, 0.0)) * 2.0 - 1.0, f - vec3(1.0, 1.0, 0.0));
  float n001 = dot(hash3D(i + vec3(0.0, 0.0, 1.0)) * 2.0 - 1.0, f - vec3(0.0, 0.0, 1.0));
  float n101 = dot(hash3D(i + vec3(1.0, 0.0, 1.0)) * 2.0 - 1.0, f - vec3(1.0, 0.0, 1.0));
  float n011 = dot(hash3D(i + vec3(0.0, 1.0, 1.0)) * 2.0 - 1.0, f - vec3(0.0, 1.0, 1.0));
  float n111 = dot(hash3D(i + vec3(1.0, 1.0, 1.0)) * 2.0 - 1.0, f - vec3(1.0, 1.0, 1.0));

  float nx00 = mix(n000, n100, u.x);
  float nx10 = mix(n010, n110, u.x);
  float nx01 = mix(n001, n101, u.x);
  float nx11 = mix(n011, n111, u.x);

  float nxy0 = mix(nx00, nx10, u.y);
  float nxy1 = mix(nx01, nx11, u.y);

  return mix(nxy0, nxy1, u.z) * 0.5 + 0.5;
}

float worleyNoise3D(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  float minDistSq = 8.0;

  for (int z = -1; z <= 1; z++) {
    for (int y = -1; y <= 1; y++) {
      for (int x = -1; x <= 1; x++) {
        vec3 neighbor = vec3(float(x), float(y), float(z));
        vec3 featurePoint = hash3D(i + neighbor);
        vec3 diff = neighbor + featurePoint - f;
        minDistSq = min(minDistSq, dot(diff, diff));
      }
    }
  }

  return clamp(1.0 - sqrt(minDistSq), 0.0, 1.0);
}

float fbm3D(vec3 p) {
  float value = 0.0;
  float amplitude = 0.5;
  float norm = 0.0;
  for (int i = 0; i < 4; i++) {
    value += amplitude * perlinNoise3D(p);
    norm += amplitude;
    p = p * 2.03 + vec3(13.1, 7.7, 5.3);
    amplitude *= 0.5;
  }
  return value / norm;
}

float perlinWorleyNoise(vec3 p) {
  float perlin = fbm3D(p);
  float worley =
    worleyNoise3D(p) * 0.625 +
    worleyNoise3D(p * 2.0) * 0.25 +
    worleyNoise3D(p * 4.0) * 0.125;
  return remap(perlin, worley * 0.45 - 0.15, 1.0, 0.0, 1.0);
}

// ============================================================================
// Volumetric Cloud Volume, Weather & Density Sampling
// ============================================================================

vec4 sampleWeatherMap(vec3 planetPos) {
  vec2 windOffset = uWindDirection * (uTime * uWindSpeed * 0.35);
  float macroScale = 1.0 / (42000.0 * max(uCloudScale, 0.25));
  vec2 worldXZ = planetPos.xz + uCameraPosition.xz;
  vec2 uv = (worldXZ + windOffset) * macroScale;
  float regionalMod = fbm3D(vec3(worldXZ * macroScale * 0.75, 0.25));
  float regionalWarp = perlinNoise3D(vec3(worldXZ.yx * macroScale * 0.52 + vec2(19.1, 7.7), 0.63));
  vec2 warpedUv = uv + (vec2(regionalMod, regionalWarp) - 0.5) * 0.24;
  vec4 weather = texture(uWeatherTex, warpedUv);
  float coverage = clamp(weather.r * 0.7 + regionalMod * 0.55 - 0.12, 0.0, 1.0);
  float cloudType = clamp(weather.g * 0.75 + regionalMod * 0.25, 0.0, 1.0);
  float densityVar = weather.b;
  float turbulence = weather.a;

  return vec4(coverage, cloudType, densityVar, turbulence);
}

float cloudHeightGradient(float heightFraction, float cloudType) {
  float bottomFade = smoothstep(0.0, 0.14, heightFraction);
  float topStart = mix(0.32, 0.62, cloudType);
  float topEnd = mix(0.65, 1.0, cloudType);
  float topFade = 1.0 - smoothstep(topStart, topEnd, heightFraction);
  return clamp(bottomFade * topFade, 0.0, 1.0);
}

float sampleBaseCloudDensity(
  vec3 planetPos,
  float heightFraction,
  vec4 weather,
  out float outPrimaryShape
) {
  vec2 windAdvect = uWindDirection * (uTime * uWindSpeed);
  vec3 windOffset = vec3(windAdvect.x, uTime * uWindSpeed * 0.04, windAdvect.y);

  // Subtle shear with altitude gives sweeping Himalayas-style slanted billows
  vec3 shear = vec3(uWindDirection.x, 0.0, uWindDirection.y) * (heightFraction * 380.0);
  vec3 worldSamplePos = planetPos + vec3(uCameraPosition.x, 0.0, uCameraPosition.z);
  vec3 sampleCoord = (worldSamplePos + windOffset + shear) / (6500.0 * max(uCloudScale, 0.25));
  // Give the cloud field more vertical structure so broad banks break into billows.
  sampleCoord.y *= 2.0;

  // Low-frequency domain warp for natural organic cloud banks
  vec3 localWarp = vec3(weather.a, weather.b, weather.g) - 0.5;
  vec3 regionalWarp = vec3(weather.g, weather.r, weather.a) - 0.5;
  vec3 warp = (localWarp * 0.65 + regionalWarp * 0.35) * (0.5 * uTurbulence);
  vec4 shapeNoise = texture(uShapeNoiseTex, sampleCoord + warp);

  float worleyFbm =
    shapeNoise.g * 0.625 +
    shapeNoise.b * 0.25 +
    shapeNoise.a * 0.125;

  float baseShape = remap(shapeNoise.r, worleyFbm - 1.0, 1.0, 0.0, 1.0);
  outPrimaryShape = baseShape;

  float heightGrad = cloudHeightGradient(heightFraction, weather.g);
  // A broad base and narrowing crown form separate cumulus towers.
  float crown = smoothstep(0.25, 0.98, heightFraction);
  float shaped = baseShape * heightGrad - crown * (1.0 - worleyFbm) * 0.15;

  float localCoverage = clamp(weather.r * uCloudCoverage * 1.08, 0.0, 1.0);
  float upperPuff = smoothstep(0.22, 0.86, heightFraction);
  float topTaper = mix(0.08, 0.18, smoothstep(0.25, 0.75, weather.g));
  float heightCoverage = localCoverage * (1.0 - topTaper * upperPuff);
  float baseDensity = remap(shaped, 1.0 - heightCoverage, 1.0, 0.0, 1.0);

  return clamp(baseDensity * (0.65 + 0.7 * weather.b), 0.0, 1.0);
}

float sampleCloudDensity(
  vec3 planetPos,
  float distFromCam,
  bool sampleDetail,
  out float outHeightFraction,
  out vec4 outWeather,
  out float outPrimaryShape,
  out float outDetailErosion
) {
  float r = length(planetPos);
  float rMin = EARTH_RADIUS + uCloudMinAltitude;
  float rMax = rMin + max(uCloudThickness, 100.0);

  outHeightFraction = clamp((r - rMin) / (rMax - rMin), 0.0, 1.0);
  outWeather = vec4(0.0);
  outPrimaryShape = 0.0;
  outDetailErosion = 0.0;

  if (r <= rMin || r >= rMax) {
    return 0.0;
  }

  outWeather = sampleWeatherMap(planetPos);
  float baseDensity = sampleBaseCloudDensity(
    planetPos,
    outHeightFraction,
    outWeather,
    outPrimaryShape
  );

  if (baseDensity <= 0.001) {
    return 0.0;
  }

  float finalDensity = baseDensity;

  if (sampleDetail && distFromCam < 85000.0) {
    float detailFade = 1.0 - smoothstep(45000.0, 85000.0, distFromCam);
    vec2 detailWind = uWindDirection * (uTime * uWindSpeed * 1.45);
    vec3 worldSamplePos = planetPos + vec3(uCameraPosition.x, 0.0, uCameraPosition.z);
    vec3 detailCoord = (worldSamplePos + vec3(detailWind.x, uTime * uWindSpeed * 0.18, detailWind.y)) /
      (1450.0 * max(uCloudScale, 0.25));

    vec3 detailSample = texture(uDetailNoiseTex, detailCoord).rgb;
    float detailFbm =
      detailSample.r * 0.625 +
      detailSample.g * 0.25 +
      detailSample.b * 0.125;

    float detailModifier = mix(detailFbm, 1.0 - detailFbm, clamp(outHeightFraction * 5.0, 0.0, 1.0));
    outDetailErosion = detailModifier;

    float erosionStrength = uCloudErosion * 0.35 * detailFade * (1.0 - baseDensity * 0.45);
    finalDensity = remap(baseDensity, detailModifier * erosionStrength, 1.0, 0.0, 1.0);
  }

  // Smooth volume boundary fade near bottom & top shell surfaces
  float edgeFade = smoothstep(0.0, 0.06, outHeightFraction) *
                   (1.0 - smoothstep(0.92, 1.0, outHeightFraction));

  return clamp(finalDensity * edgeFade * uCloudDensity, 0.0, 1.0);
}

// ============================================================================
// Spherical Shell Intersection (Handles Below, Inside, Above, Horizon)
// ============================================================================

int intersectCloudVolume(
  vec3 rayOrigin,
  vec3 rayDir,
  float maxSceneDist,
  out float tStart0,
  out float tEnd0,
  out float tStart1,
  out float tEnd1
) {
  tStart0 = 0.0;
  tEnd0 = 0.0;
  tStart1 = 0.0;
  tEnd1 = 0.0;

  float rMin = EARTH_RADIUS + uCloudMinAltitude;
  float rMax = rMin + max(uCloudThickness, 100.0);

  vec2 hitInner = raySphereIntersect(rayOrigin, rayDir, rMin);
  vec2 hitOuter = raySphereIntersect(rayOrigin, rayDir, rMax);
  vec2 hitEarth = raySphereIntersect(rayOrigin, rayDir, EARTH_RADIUS);

  if (hitOuter.y <= 0.0) {
    return 0;
  }

  float maxDist = MAX_CLOUD_DISTANCE;
  if (hitEarth.x > 0.0) {
    maxDist = min(maxDist, hitEarth.x);
  }
  maxDist = min(maxDist, maxSceneDist);

  float r = length(rayOrigin);
  int count = 0;

  if (r < rMin) {
    // Below cloud layer
    if (hitInner.y > 0.0 && hitOuter.y > hitInner.y) {
      tStart0 = max(hitInner.y, 0.0);
      tEnd0 = min(hitOuter.y, maxDist);
      if (tEnd0 > tStart0) {
        count = 1;
      }
    }
  } else if (r > rMax) {
    // Above cloud layer
    if (hitOuter.x > 0.0) {
      if (hitInner.x > 0.0) {
        tStart0 = hitOuter.x;
        tEnd0 = min(hitInner.x, maxDist);
        if (tEnd0 > tStart0) count = 1;

        if (hitEarth.x < 0.0 && hitInner.y > 0.0 && hitOuter.y > hitInner.y) {
          float s1 = hitInner.y;
          float e1 = min(hitOuter.y, maxDist);
          if (e1 > s1) {
            if (count == 0) {
              tStart0 = s1;
              tEnd0 = e1;
              count = 1;
            } else {
              tStart1 = s1;
              tEnd1 = e1;
              count = 2;
            }
          }
        }
      } else {
        tStart0 = hitOuter.x;
        tEnd0 = min(hitOuter.y, maxDist);
        if (tEnd0 > tStart0) count = 1;
      }
    }
  } else {
    // Inside cloud layer
    if (hitInner.x > 0.0) {
      tStart0 = 0.0;
      tEnd0 = min(hitInner.x, maxDist);
      if (tEnd0 > tStart0) count = 1;

      if (hitEarth.x < 0.0 && hitInner.y > 0.0 && hitOuter.y > hitInner.y) {
        float s1 = hitInner.y;
        float e1 = min(hitOuter.y, maxDist);
        if (e1 > s1) {
          if (count == 0) {
            tStart0 = s1;
            tEnd0 = e1;
            count = 1;
          } else {
            tStart1 = s1;
            tEnd1 = e1;
            count = 2;
          }
        }
      }
    } else {
      tStart0 = 0.0;
      tEnd0 = min(hitOuter.y, maxDist);
      if (tEnd0 > tStart0) count = 1;
    }
  }

  return count;
}

// ============================================================================
// Volumetric Cloud Lighting & Multi-Scattering
// ============================================================================

float sampleCloudLightTransmittance(
  vec3 planetPos,
  vec3 sunDir,
  out float outOpticalDepth
) {
  float rMin = EARTH_RADIUS + uCloudMinAltitude;
  float rMax = rMin + max(uCloudThickness, 100.0);

  vec2 outerHit = raySphereIntersect(planetPos, sunDir, rMax);
  float rayLength = min(max(outerHit.y, 0.0), max(uCloudThickness * 1.4, 2400.0));
  if (rayLength <= 1.0) {
    outOpticalDepth = 0.0;
    return 1.0;
  }

  float opticalDepth = 0.0;

  int steps = clamp(uLightSteps, 1, MAX_CLOUD_LIGHT_STEPS);

  for (int j = 0; j < MAX_CLOUD_LIGHT_STEPS; j++) {
    if (j >= steps) break;

    // Quadratic spacing puts finer shadow resolution near the shaded cloud surface
    float start = float(j) / float(steps);
    float end = float(j + 1) / float(steps);
    float nearT = rayLength * start * start;
    float farT = rayLength * end * end;
    float t = 0.5 * (nearT + farT);
    float stepLen = farT - nearT;

    vec3 samplePos = planetPos + sunDir * t;
    float hf;
    vec4 w;
    float ps;
    float de;
    float d = sampleCloudDensity(samplePos, 20000.0, j < 3, hf, w, ps, de);
    opticalDepth += d * stepLen;
  }

  outOpticalDepth = opticalDepth;
  return beerLambert(opticalDepth * 0.055);
}

vec3 calculateCloudLighting(
  vec3 planetPos,
  vec3 rayDir,
  vec3 sunDir,
  float sunIntensity,
  float density,
  float heightFraction,
  vec3 skyTop,
  vec3 skyHorizon,
  vec3 groundBounce,
  out float outSunTransmittance,
  out vec3 outDirectTerm,
  out vec3 outAmbientTerm,
  out vec3 outMultiScatterTerm
) {
  // Elevated cloud tops can still receive sunlight after sunset at ground level.
  vec3 sunlight = sunIntensity * sampleAtmosphericSunTransmittance(planetPos, sunDir);
  float sunElevation = dot(normalize(planetPos), sunDir);
  float night = 1.0 - smoothstep(-0.12, 0.0, sunElevation);
  bool moonlit = night > 0.0 && max(max(sunlight.r, sunlight.g), sunlight.b) < 0.0005;
  vec3 lightDir = moonlit ? -sunDir : sunDir;
  vec3 incidentLight = sunlight;
  if (moonlit) {
    incidentLight = night * vec3(0.28, 0.34, 0.45)
      * sampleAtmosphericSunTransmittance(planetPos, lightDir);
  }

  float lightOpticalDepth;
  float lightTransmission = sampleCloudLightTransmittance(planetPos, lightDir, lightOpticalDepth);
  outSunTransmittance = moonlit ? 0.0 : lightTransmission;

  float cosTheta = dot(rayDir, lightDir);
  float forwardPhase = henyeyGreenstein(cosTheta, 0.78);
  float backwardPhase = henyeyGreenstein(cosTheta, -0.25);
  float singlePhase = mix(forwardPhase, backwardPhase, 0.28);

  // Powder sugar effect accentuates sunlit cumulus billows without black rims
  float powder = 1.0 - 0.38 * exp(-density * 3.5);
  float powderWeight = mix(1.0, powder, clamp(cosTheta * 0.5 + 0.5, 0.0, 1.0));

  outDirectTerm = incidentLight * lightTransmission * singlePhase * powderWeight;

  // 3-octave multiple scattering approximation keeps dense cloud interiors luminous
  vec3 multiScatter = vec3(0.0);
  float atten = 0.45;
  float contrib = 0.52;
  float ecc = 0.65;
  for (int m = 1; m <= 3; m++) {
    float msTrans = beerLambert(lightOpticalDepth * 0.055 * pow(atten, float(m)));
    float msPhase = mix(
      henyeyGreenstein(cosTheta, 0.78 * pow(ecc, float(m))),
      0.25 / PI,
      0.55
    );
    multiScatter += incidentLight * msTrans * msPhase * pow(contrib, float(m));
  }
  outMultiScatterTerm = multiScatter;

  // Altitude-aware ambient illumination from existing atmospheric scattering
  vec3 ambientSky = mix(skyHorizon, skyTop, clamp(heightFraction * 0.85 + 0.1, 0.0, 1.0));
  vec3 ambient = mix(groundBounce, ambientSky, smoothstep(0.0, 0.75, heightFraction));
  float ambientOcclusion = mix(0.65, 1.0, heightFraction) * exp(-density * 0.28);
  vec3 moonAmbient = vec3(0.018, 0.024, 0.036) * night;
  outAmbientTerm = (ambient * 0.55 + moonAmbient) * ambientOcclusion;

  return outDirectTerm + outMultiScatterTerm + outAmbientTerm;
}

// ============================================================================
// Volumetric Raymarcher & Atmospheric Integration
// ============================================================================

vec4 raymarchClouds(
  vec3 rayOrigin,
  vec3 rayDir,
  vec3 sunDir,
  float sunIntensity,
  float maxSceneDist,
  vec2 pixelCoord
) {
  if (uCloudsEnabled < 0.5) {
    return vec4(0.0, 0.0, 0.0, 1.0);
  }

  float tStart0, tEnd0, tStart1, tEnd1;
  int segCount = intersectCloudVolume(
    rayOrigin,
    rayDir,
    maxSceneDist,
    tStart0,
    tEnd0,
    tStart1,
    tEnd1
  );

  if (segCount == 0) {
    if (uDebugMode == 14) {
      return vec4(0.0, 0.0, 0.05, 0.0);
    }
    return vec4(0.0, 0.0, 0.0, 1.0);
  }

  // Estimate ambient sky illumination once per ray for practical real-time speed
  vec3 skyTop, skyHorizon, groundBounce;
  vec3 midSample = rayOrigin + rayDir * (0.5 * (tStart0 + tEnd0));
  estimateAmbientSkyIrradiance(
    midSample,
    sunDir,
    sunIntensity,
    skyTop,
    skyHorizon,
    groundBounce
  );

  float totalDist = (tEnd0 - tStart0) + (segCount > 1 ? (tEnd1 - tStart1) : 0.0);
  int maxSteps = clamp(uCloudSteps, 4, MAX_CLOUD_RAY_STEPS);
  float baseStepSize = max(totalDist / float(maxSteps), 25.0);

  float jitter = interleavedGradientNoise(pixelCoord, uFrameIndex);

  vec3 scatteredLight = vec3(0.0);
  float transmittance = 1.0;
  float weightedDistSum = 0.0;
  float weightSum = 0.0;
  int stepsTaken = 0;

  // Debug accumulators
  float dbgFirstHit = 0.0;
  vec3 dbgColor = vec3(0.0);

  float extinctionCoeff = 0.052;

  for (int seg = 0; seg < 2; seg++) {
    if (seg >= segCount || transmittance < 0.01) break;

    float segStart = seg == 0 ? tStart0 : tStart1;
    float segEnd = seg == 0 ? tEnd0 : tEnd1;
    float t = segStart + baseStepSize * jitter;
    bool inEmptySpace = true;
    float activeChunkEnd = segStart;
    bool activeChunkOccupied = false;

    for (int i = 0; i < MAX_CLOUD_RAY_STEPS; i++) {
      if (t >= segEnd || transmittance < 0.01 || stepsTaken >= maxSteps) break;
      if (t >= activeChunkEnd - 1e-3) {
        float chunkIndex = floor(max(t - segStart, 0.0) / CLOUD_CHUNK_LENGTH);
        activeChunkEnd = min(segStart + (chunkIndex + 1.0) * CLOUD_CHUNK_LENGTH, segEnd);
        activeChunkOccupied = false;
        for (int probe = 0; probe < 4; probe++) {
          float probeT = mix(t, activeChunkEnd, (float(probe) + 0.5) * 0.25);
          vec3 probePos = rayOrigin + rayDir * probeT;
          float probeHeight;
          vec4 probeWeather;
          float probeShape;
          float probeDetail;
          float probeDensity = sampleCloudDensity(
            probePos,
            probeT,
            false,
            probeHeight,
            probeWeather,
            probeShape,
            probeDetail
          );
          if (probeDensity > 0.001) {
            activeChunkOccupied = true;
            break;
          }
        }
        if (!activeChunkOccupied) {
          t = activeChunkEnd;
          inEmptySpace = true;
          continue;
        }
      }
      stepsTaken++;

      float distStepScale = 1.0 + (t / MAX_CLOUD_DISTANCE) * 1.1;
      float stepSize = baseStepSize * distStepScale * (inEmptySpace ? 1.65 : 1.0);
      stepSize = min(stepSize, activeChunkEnd - t);
      if (t + stepSize > segEnd) {
        stepSize = max(segEnd - t, 1.0);
      }

      vec3 samplePos = rayOrigin + rayDir * t;
      float hf;
      vec4 weather;
      float primaryShape;
      float detailErosion;

      float density = sampleCloudDensity(
        samplePos,
        t,
        !inEmptySpace,
        hf,
        weather,
        primaryShape,
        detailErosion
      );

      // Conservative step-back on first cloud contact so thin wisps aren't skipped
      if (inEmptySpace && density > 0.001) {
        inEmptySpace = false;
        t = max(segStart, t - stepSize * 0.5);
        samplePos = rayOrigin + rayDir * t;
        density = sampleCloudDensity(
          samplePos,
          t,
          true,
          hf,
          weather,
          primaryShape,
          detailErosion
        );
        stepSize = baseStepSize * distStepScale;
      } else if (density <= 0.001) {
        inEmptySpace = true;
      }

      if (density > 0.001) {
        float sunTrans;
        vec3 directTerm, ambientTerm, multiScatterTerm;
        vec3 sampleRadiance = calculateCloudLighting(
          samplePos,
          rayDir,
          sunDir,
          sunIntensity,
          density,
          hf,
          skyTop,
          skyHorizon,
          groundBounce,
          sunTrans,
          directTerm,
          ambientTerm,
          multiScatterTerm
        );

        float sigmaE = density * extinctionCoeff;
        float stepTrans = beerLambert(sigmaE * stepSize);

        // Exact analytical integration across constant-density step
        vec3 integScatter = sampleRadiance * (1.0 - stepTrans);
        scatteredLight += transmittance * integScatter;

        float stepOpacity = transmittance * (1.0 - stepTrans);
        weightedDistSum += t * stepOpacity;
        weightSum += stepOpacity;

        transmittance *= stepTrans;

        if (dbgFirstHit < 0.5 && uDebugMode > 0) {
          dbgFirstHit = 1.0;
          if (uDebugMode == 1) dbgColor = vec3(weather.r);
          else if (uDebugMode == 2) dbgColor = vec3(primaryShape);
          else if (uDebugMode == 3) dbgColor = vec3(detailErosion);
          else if (uDebugMode == 4) dbgColor = vec3(weather.r, weather.g, weather.b);
          else if (uDebugMode == 5) dbgColor = vec3(hf, cloudHeightGradient(hf, weather.g), 0.0);
          else if (uDebugMode == 6) dbgColor = vec3(density);
          else if (uDebugMode == 9) dbgColor = vec3(sunTrans);
          else if (uDebugMode == 10) dbgColor = directTerm * 0.15;
          else if (uDebugMode == 11) dbgColor = ambientTerm * 0.35;
          else if (uDebugMode == 12) dbgColor = multiScatterTerm * 0.25;
        }
      }

      t += stepSize;
    }
  }

  // Handle debug modes cleanly
  if (uDebugMode == 7) {
    return vec4(vec3(1.0 - transmittance), 0.0);
  }
  if (uDebugMode == 8) {
    return vec4(vec3(transmittance), 0.0);
  }
  if (uDebugMode == 14) {
    float normSteps = float(stepsTaken) / float(maxSteps);
    vec3 heat = mix(vec3(0.05, 0.2, 0.8), vec3(1.0, 0.25, 0.05), normSteps);
    return vec4(heat, 0.0);
  }
  if (uDebugMode >= 1 && uDebugMode <= 12 && uDebugMode != 7 && uDebugMode != 8) {
    if (dbgFirstHit < 0.5) {
      vec3 midPos = rayOrigin + rayDir * (0.5 * (tStart0 + tEnd0));
      float r = length(midPos);
      float rMin = EARTH_RADIUS + uCloudMinAltitude;
      float rMax = rMin + max(uCloudThickness, 100.0);
      float midHf = clamp((r - rMin) / (rMax - rMin), 0.0, 1.0);
      vec4 w = sampleWeatherMap(midPos);
      float ps = 0.0;
      sampleBaseCloudDensity(midPos, 0.5, w, ps);
      if (uDebugMode == 1) dbgColor = vec3(w.r);
      else if (uDebugMode == 2) dbgColor = vec3(ps);
      else if (uDebugMode == 3) {
        vec3 dCoord = midPos / (1450.0 * max(uCloudScale, 0.25));
        dbgColor = texture(uDetailNoiseTex, dCoord).rgb;
      }
      else if (uDebugMode == 4) dbgColor = vec3(w.r, w.g, w.b);
      else if (uDebugMode == 5) dbgColor = vec3(midHf, cloudHeightGradient(midHf, w.g), 0.0);
    }
    return vec4(dbgColor, 0.0);
  }

  if (weightSum <= 1e-5) {
    if (uDebugMode == 13) {
      return vec4(vec3(1.0), 0.0);
    }
    return vec4(0.0, 0.0, 0.0, 1.0);
  }

  float avgCloudDist = weightedDistSum / weightSum;
  vec3 fgTransmittance;
  vec3 fgInScatter = computeAtmosphericScatteringSegment(
    rayOrigin,
    rayDir,
    0.0,
    avgCloudDist,
    sunDir,
    sunIntensity,
    fgTransmittance
  );

  if (uDebugMode == 13) {
    return vec4(fgTransmittance, 0.0);
  }

  // Exact algebraic packaging so sky_fragment composites:
  // L_final = L_sky_full * T_cloud + (T_fg * L_cloud + L_fg * (1.0 - T_cloud))
  //         = L_fg + T_fg * (L_cloud + T_cloud * L_behind)
  vec3 effectiveCloudRGB = fgTransmittance * scatteredLight + fgInScatter * (1.0 - transmittance);
  float cloudMinRadius = EARTH_RADIUS + uCloudMinAltitude;
  float cloudMaxRadius = cloudMinRadius + max(uCloudThickness, 100.0);
  float horizonFade = cloudHorizonFade(rayOrigin, rayDir, cloudMinRadius, cloudMaxRadius);
  effectiveCloudRGB *= horizonFade;
  transmittance = mix(1.0, transmittance, horizonFade);
  return vec4(effectiveCloudRGB, transmittance);
}

vec3 acesToneMap(vec3 x) {
  const float a = 2.51;
  const float b = 0.03;
  const float c = 2.43;
  const float d = 0.59;
  const float e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}

vec3 compositeCloudsWithAtmosphere(
  vec3 fullSkyRadiance,
  vec4 cloudSample
) {
  if (uDebugMode > 0) {
    return mix(cloudSample.rgb, fullSkyRadiance, cloudSample.a);
  }
  return fullSkyRadiance * cloudSample.a + cloudSample.rgb;
}
