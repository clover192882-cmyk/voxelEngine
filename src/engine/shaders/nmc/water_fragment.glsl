#include "./lib/uniforms.glsl"
#include "./lib/helper.glsl"
#include "./lib/atmosphere_parameters.glsl"
#include "./lib/atmosphere_lighting.glsl"

varying vec2 vUv;
varying float vLayer;
varying vec3 vViewPosition;
varying vec3 vWorldPosition;

const float WATER_PI = 3.14159265;
const float WATER_IOR = 1.333;

float nyquistFade(float wavelength, float footprint) {
  return 1.0 - smoothstep(wavelength * 0.25, wavelength * 0.85, footprint);
}

// Evaluates the continuous domain-warped wave height field and its exact
// analytical world-space XZ gradient in a single pass.
float evalWaveField(
  vec2 worldXZ,
  float t,
  float dist,
  float footprint,
  float grazingFade,
  out vec2 gradWorld
) {
  vec2 q = worldXZ * uWaveScale;
  float effFootprint = footprint * uWaveScale;

  // Multi-directional domain warp curves wave crests into liquid, non-repetitive cells
  vec2 wDir1 = vec2(0.41, 0.91);
  vec2 wDir2 = vec2(-0.83, 0.56);
  float wPhase1 = dot(q, wDir1) * 0.68 + t * 0.42;
  float wPhase2 = dot(q, wDir2) * 0.54 - t * 0.35;
  vec2 warp = vec2(sin(wPhase1), sin(wPhase2)) * 0.55;
  vec2 p = q + warp;

  float c1 = 0.55 * 0.68 * cos(wPhase1);
  float c2 = 0.55 * 0.54 * cos(wPhase2);
  vec2 dpdx = vec2(1.0 + c1 * wDir1.x, c2 * wDir2.x) * uWaveScale;
  vec2 dpdz = vec2(c1 * wDir1.y, 1.0 + c2 * wDir2.y) * uWaveScale;

  float height = 0.0;
  vec2 gradP = vec2(0.0);

  // Broad undulations (wavelengths ~3.5m and ~2.2m)
  {
    float fade = nyquistFade(3.5, effFootprint) / (1.0 + dist * 0.004);
    float amp = 0.020 * uWaveStrength * fade;
    vec2 k = vec2(0.848, 0.530) * 1.79;
    float ph = dot(p, k) + t * 1.55;
    height += sin(ph) * amp;
    gradP += k * (cos(ph) * amp);
  }
  {
    float fade = nyquistFade(2.2, effFootprint) / (1.0 + dist * 0.008);
    float amp = 0.013 * uWaveStrength * fade;
    vec2 k = vec2(-0.616, 0.788) * 2.85;
    float ph = dot(p, k) - t * 1.25 + 1.7;
    height += sin(ph) * amp;
    gradP += k * (cos(ph) * amp);
  }

  // Medium liquid ripples (wavelengths ~1.05m and ~0.58m)
  {
    float fade = nyquistFade(1.05, effFootprint) * (0.35 + 0.65 * grazingFade) / (1.0 + dist * 0.028);
    float amp = 0.0042 * uWaveStrength * fade;
    vec2 k = vec2(0.309, -0.951) * 5.98;
    float ph = dot(p, k) + t * 2.20 + 3.1;
    height += sin(ph) * amp;
    gradP += k * (cos(ph) * amp);
  }
  {
    float fade = nyquistFade(0.58, effFootprint) * (0.25 + 0.75 * grazingFade) / (1.0 + dist * 0.048);
    float amp = 0.0022 * uWaveStrength * fade;
    vec2 k = vec2(-0.927, -0.375) * 10.83;
    float ph = dot(p, k) + t * 2.75 + 4.9;
    height += sin(ph) * amp;
    gradP += k * (cos(ph) * amp);
  }

  // Subtle fine capillary ripples (wavelengths ~0.26m and ~0.14m)
  if (uWaterQuality >= 1) {
    float fade = nyquistFade(0.26, effFootprint) * grazingFade / (1.0 + dist * 0.10);
    float amp = 0.00075 * uWaveStrength * uRippleStrength * fade;
    vec2 k = vec2(0.545, 0.839) * 24.16;
    float ph = dot(p, k) - t * 3.60 + 2.4;
    height += sin(ph) * amp;
    gradP += k * (cos(ph) * amp);
  }
  if (uWaterQuality >= 2) {
    float fade = nyquistFade(0.14, effFootprint) * grazingFade / (1.0 + dist * 0.18);
    float amp = 0.00035 * uWaveStrength * uRippleStrength * fade;
    vec2 k = vec2(-0.391, 0.920) * 44.88;
    float ph = dot(p, k) + t * 4.40 + 5.3;
    height += sin(ph) * amp;
    gradP += k * (cos(ph) * amp);
  }

  gradWorld = vec2(dot(gradP, dpdx), dot(gradP, dpdz));
  return height;
}

float reflectedDepthGap(vec3 point, out vec2 uv) {
  vec4 clip = uViewToClip * vec4(point, 1.0);
  uv = clip.xy / clip.w * 0.5 + 0.5;
  float depth = texture2D(uSceneDepthTex, uv).r;
  if (depth >= 1.0) return -1e6;
  float ndcZ = depth * 2.0 - 1.0;
  float surfaceZ = uViewToClip[3][2] / (ndcZ * uViewToClip[2][3] - uViewToClip[2][2]);
  return surfaceZ - point.z;
}

vec3 reconstructViewPos(vec2 uv, float rawDepth) {
  vec4 clip = vec4(uv * 2.0 - 1.0, rawDepth * 2.0 - 1.0, 1.0);
  vec4 view = uInvProjection * clip;
  return view.xyz / view.w;
}

vec3 sampleSkyEnvironment(vec3 worldRay) {
  return getEnvironmentRadiance(vWorldPosition, worldRay);
}

float computeWaterCaustics(vec2 worldXZ, float t) {
  vec2 p = worldXZ * uCausticScale * 1.15;
  vec2 warp = vec2(
    sin(dot(p, vec2(0.62, 0.78)) * 0.85 + t * 0.65),
    cos(dot(p, vec2(-0.75, 0.66)) * 0.92 - t * 0.58)
  ) * 0.55;
  vec2 q = p + warp;

  float a1 = sin(dot(q, vec2(1.73, 1.12)) + t * 1.35 + sin(dot(q, vec2(-0.91, 1.45)) - t * 1.05));
  float a2 = sin(dot(q, vec2(-1.38, 1.61)) - t * 1.18 + cos(dot(q, vec2(1.24, 0.82)) + t * 1.42));
  float filamentA = pow(clamp(1.0 - abs(a1 + a2) * 0.5, 0.0, 1.0), 7.0);

  if (uWaterQuality == 0) {
    return filamentA;
  }

  vec2 q2 = q * 1.48 + vec2(3.7, -2.1)
    + vec2(cos(q.y * 1.1 - t * 0.8), sin(q.x * 1.2 + t * 0.9)) * 0.35;
  float b1 = sin(dot(q2, vec2(1.21, -1.67)) + t * 1.75 + sin(dot(q2, vec2(1.54, 0.77)) + t * 1.12));
  float b2 = sin(dot(q2, vec2(1.85, 0.64)) - t * 1.52 + cos(dot(q2, vec2(-0.68, 1.71)) - t * 1.29));
  float filamentB = pow(clamp(1.0 - abs(b1 + b2) * 0.5, 0.0, 1.0), 8.0);

  return filamentA * 0.68 + filamentB * 0.45;
}

float ggxDistribution(float NoH, float alpha) {
  float a2 = alpha * alpha;
  float denom = NoH * NoH * (a2 - 1.0) + 1.0;
  return a2 / (WATER_PI * max(denom * denom, 1e-6));
}

float smithGeometryGGX(float NoV, float NoL, float alpha) {
  float r = alpha * 0.5;
  float gv = NoV / max(NoV * (1.0 - r) + r, 1e-5);
  float gl = NoL / max(NoL * (1.0 - r) + r, 1e-5);
  return gv * gl;
}

// Preserves [0, 0.75] linear terrain colors so shorelines match dry blocks,
// while smoothly compressing HDR sunlight specular peaks toward 1.0.
vec3 softToneMapHDR(vec3 hdr) {
  vec3 knee = vec3(0.75);
  vec3 excess = max(hdr - knee, vec3(0.0));
  vec3 compressed = knee + excess / (vec3(1.0) + excess / (vec3(1.0) - knee));
  return min(hdr, compressed);
}

void main() {
  float dist = length(vViewPosition);
  vec3 viewDir = vViewPosition / max(dist, 1e-5);

  vec3 rawCross = cross(dFdx(vViewPosition), dFdy(vViewPosition));
  float crossLen = length(rawCross);
  vec3 geomNormalView = crossLen > 1e-7
    ? rawCross / crossLen
    : normalize(transpose(mat3(uCameraWorldMatrix)) * vec3(0.0, 1.0, 0.0));
  geomNormalView = faceforward(geomNormalView, viewDir, geomNormalView);

  mat3 viewToWorld = mat3(uCameraWorldMatrix);
  mat3 worldToView = transpose(viewToWorld);
  vec3 geomNormalWorld = normalize(viewToWorld * geomNormalView);

  float waveTime = uTime * uWaveSpeed;
  float footprint = max(length(fwidth(vWorldPosition.xz)), dist * 0.004);
  float waveHeight = 0.0;
  vec3 normalWorld = geomNormalWorld;

  if (abs(geomNormalWorld.y) > 0.5) {
    float grazingDamp = smoothstep(0.03, 0.35, abs(dot(-viewDir, geomNormalView)));
    vec2 gradWorld;
    waveHeight = evalWaveField(vWorldPosition.xz, waveTime, dist, footprint, grazingDamp, gradWorld);
    gradWorld *= (0.42 + 0.58 * grazingDamp);
    normalWorld = normalize(vec3(-gradWorld.x, sign(geomNormalWorld.y), -gradWorld.y));
  } else {
    float ripple = cos(vWorldPosition.y * 7.5 + waveTime * 6.0) * 0.022 / (1.0 + dist * 0.05);
    normalWorld = normalize(geomNormalWorld + vec3(0.0, ripple, 0.0));
  }

  vec3 normal = normalize(worldToView * normalWorld);
  if (dot(normal, -viewDir) < 0.01) {
    normal = normalize(mix(geomNormalView, normal, 0.35));
    normalWorld = normalize(viewToWorld * normal);
  }

  // Environmental sun & sky modulation
  vec3 sunDir = normalize(uSunDirection);
  vec3 sunTransmittance = getSunTransmittance(vWorldPosition, sunDir);
  vec3 sunColor = sunTransmittance;
  float sunDaylight = smoothstep(0.005, 0.08, dot(sunTransmittance, vec3(0.333333)));
  float cloudDim = atmoCloudShadow(vWorldPosition, sunDir);
  vec3 envLight = getSkyIrradiance(vWorldPosition, vec3(0.0, 1.0, 0.0)) / WATER_PI;
  envLight = max(envLight, vec3(0.006));
  bool underwaterUp = geomNormalWorld.y < -0.5;

  // --------------------------------------------------------------------------
  // Screen-Space Reflection (integrated with existing SSR + sky environment)
  // --------------------------------------------------------------------------
  vec3 direction = reflect(viewDir, normal);
  vec3 worldRay = normalize(viewToWorld * direction);
  if (geomNormalWorld.y > 0.5 && worldRay.y < 0.0) {
    worldRay.y = -worldRay.y * 0.35;
    worldRay = normalize(worldRay);
    direction = normalize(worldToView * worldRay);
  }

  float skyWeight = geomNormalWorld.y > 0.5
    ? 1.0
    : smoothstep(-0.04, 0.04, worldRay.y);
  vec3 envReflection = underwaterUp
    ? (uScatterColor * envLight)
    : sampleSkyEnvironment(worldRay) * skyWeight;
  vec3 ssrColor = envReflection;
  float ssrConfidence = 0.0;

  int maxSsrSteps = uWaterQuality == 0 ? 28 : (uWaterQuality == 1 ? 44 : 64);
  int maxBinarySteps = uWaterQuality == 0 ? 4 : (uWaterQuality == 1 ? 5 : 6);
  float baseStride = max(0.06, dist * 0.012);
  float maxStride = max(4.2, dist * 0.075);
  float jitter = interleavedGradientNoise(gl_FragCoord.xy);
  vec3 point = vViewPosition + geomNormalView * max(0.02, dist * 0.0015) + direction * (baseStride * jitter);
  float stride = baseStride;
  float prevGap = -1.0;

  if (direction.z < 0.75 && dist < 145.0) {
  for (int i = 0; i < 64; i++) {
    if (i >= maxSsrSteps) break;
    vec3 previous = point;
    point += direction * stride;
    vec4 clip = uViewToClip * vec4(point, 1.0);
    if (clip.w <= 0.0) break;
    vec3 ndc = clip.xyz / clip.w;
    if (any(greaterThanEqual(abs(ndc), vec3(1.0)))) break;

    vec2 uv;
    float gap = reflectedDepthGap(point, uv);
    float maxThickness = max(0.35, stride * 1.35 + dist * 0.015);

    if (gap >= 0.0 && (prevGap < 0.0 || gap <= maxThickness)) {
      vec3 lo = previous;
      vec3 hi = point;
      for (int j = 0; j < 6; j++) {
        if (j >= maxBinarySteps) break;
        vec3 midpoint = 0.5 * (lo + hi);
        if (reflectedDepthGap(midpoint, uv) >= 0.0) hi = midpoint;
        else lo = midpoint;
      }
      float finalGap = reflectedDepthGap(hi, uv);
      if (finalGap >= 0.0 && finalGap <= maxThickness) {
        vec4 sceneSample = texture2D(uSceneColorTex, uv);
        if (sceneSample.a > 0.01) {
          vec3 hitSrgb = min(sceneSample.rgb / sceneSample.a, vec3(1.0));
          ssrColor = pow(max(hitSrgb, vec3(0.0)), vec3(2.2));
          vec2 edge = min(uv, 1.0 - uv);
          float edgeFade = smoothstep(0.0, 0.07, edge.x) * smoothstep(0.0, 0.10, edge.y);
          float thicknessFade = 1.0 - smoothstep(maxThickness * 0.45, maxThickness, finalGap);
          float dirFade = 1.0 - smoothstep(0.25, 0.75, direction.z);
          float distFade = 1.0 - smoothstep(105.0, 145.0, length(hi - vViewPosition));
          float alphaFade = smoothstep(0.0, 0.25, sceneSample.a);
          ssrConfidence = edgeFade * thicknessFade * dirFade * distFade * alphaFade;
          break;
        }
      }
    }
    prevGap = gap;
    stride = min(stride * 1.09, maxStride);
  }
  }

  vec3 reflection = mix(envReflection, ssrColor, ssrConfidence);

  // --------------------------------------------------------------------------
  // Depth Reconstruction, Screen-Space Refraction & Underwater Caustics
  // --------------------------------------------------------------------------
  vec4 selfClip = uViewToClip * vec4(vViewPosition, 1.0);
  vec2 selfUv = clamp((selfClip.xy / selfClip.w) * 0.5 + 0.5, 0.0, 1.0);
  float unrefractedDepth = texture2D(uSceneDepthTex, selfUv).r;
  bool hasBed = unrefractedDepth < 1.0;

  vec3 unrefractedBedView = hasBed
    ? reconstructViewPos(selfUv, unrefractedDepth)
    : vViewPosition + viewDir * 50.0;
  float unrefractedPath = hasBed ? max(length(unrefractedBedView) - dist, 0.0) : 50.0;

  float NoV = clamp(dot(-viewDir, normal), 0.0, 1.0);
  float fresnel = uFresnelF0 + (1.0 - uFresnelF0) * pow(1.0 - NoV, 5.0);

  vec3 refractedLinear = vec3(0.0);
  float waterThickness = unrefractedPath;
  float verticalDepth = 50.0;
  vec3 submergedWorldPos = (uCameraWorldMatrix * vec4(unrefractedBedView, 1.0)).xyz;

  if (underwaterUp) {
    // Viewing water surface from below: Snell's window + total internal reflection
    vec3 airRefractView = refract(viewDir, normal, WATER_IOR);
    if (dot(airRefractView, airRefractView) > 0.0) {
      vec3 airRefractWorld = normalize(viewToWorld * airRefractView);
      refractedLinear = sampleSkyEnvironment(airRefractWorld);
      fresnel = uFresnelF0 + (1.0 - uFresnelF0) * pow(1.0 - NoV, 5.0);
    } else {
      refractedLinear = ssrColor;
      fresnel = 1.0;
    }
    waterThickness = 0.25;
    verticalDepth = 0.25;
  } else {
    vec3 refractedWave = refract(viewDir, normal, 1.0 / WATER_IOR);
    vec3 refractedFlat = refract(viewDir, geomNormalView, 1.0 / WATER_IOR);
    float shoreFade = smoothstep(0.0, 0.35, unrefractedPath);
    float grazingRefractFade = smoothstep(0.04, 0.35, abs(dot(-viewDir, geomNormalView)));
    vec2 screenEdgeFade = smoothstep(vec2(0.0), vec2(0.08), selfUv)
      * smoothstep(vec2(0.0), vec2(0.10), 1.0 - selfUv);
    float edgeMask = screenEdgeFade.x * screenEdgeFade.y;

    float traceDist = min(unrefractedPath, 2.5);
    vec3 waveDelta = (refractedWave - refractedFlat)
      * (uRefractionStrength * shoreFade * grazingRefractFade * edgeMask * traceDist);
    vec3 refractProbeView = vViewPosition + viewDir * traceDist + waveDelta;
    vec4 refractClip = uViewToClip * vec4(refractProbeView, 1.0);
    vec2 refractedUv = (refractClip.xy / max(refractClip.w, 1e-4)) * 0.5 + 0.5;
    vec2 uvDelta = clamp(refractedUv - selfUv, vec2(-0.035), vec2(0.035));
    refractedUv = clamp(selfUv + uvDelta, vec2(0.002), vec2(0.998));

    vec2 chosenUv = selfUv;
    vec3 chosenBedView = unrefractedBedView;
    bool chosenHasBed = hasBed;

    if (hasBed) {
      float refractRawDepth = texture2D(uSceneDepthTex, refractedUv).r;
      if (refractRawDepth < 1.0) {
        vec3 candidateBedView = reconstructViewPos(refractedUv, refractRawDepth);
        vec3 candidateWorldPos = (uCameraWorldMatrix * vec4(candidateBedView, 1.0)).xyz;
        bool validSubmerged = geomNormalWorld.y <= 0.5 || candidateWorldPos.y <= vWorldPosition.y + 0.05;
        if (-candidateBedView.z >= -vViewPosition.z - 0.02 && validSubmerged) {
          float candidatePath = max(length(candidateBedView) - dist, 0.0);
          float depthContinuity = 1.0 - smoothstep(0.35, 1.1, abs(candidatePath - unrefractedPath));
          vec2 blendedUv = mix(selfUv, refractedUv, depthContinuity);
          float finalRawDepth = texture2D(uSceneDepthTex, blendedUv).r;
          if (finalRawDepth < 1.0) {
            vec3 finalBedView = reconstructViewPos(blendedUv, finalRawDepth);
            vec3 finalWorldPos = (uCameraWorldMatrix * vec4(finalBedView, 1.0)).xyz;
            if (-finalBedView.z >= -vViewPosition.z - 0.02
              && (geomNormalWorld.y <= 0.5 || finalWorldPos.y <= vWorldPosition.y + 0.05)) {
              chosenUv = blendedUv;
              chosenBedView = finalBedView;
            }
          }
        }
      }
    }

    if (chosenHasBed) {
      vec4 sceneColorSample = texture2D(uSceneColorTex, chosenUv);
      vec3 bedSrgb = sceneColorSample.a > 0.01
        ? min(sceneColorSample.rgb / sceneColorSample.a, vec3(1.0))
        : vec3(0.0);
      refractedLinear = pow(max(bedSrgb, vec3(0.0)), vec3(2.2));
      // Use true camera-ray optical path for absorption so refracted samples never
      // duplicate shallow ledges into deep water.
      waterThickness = unrefractedPath;
      submergedWorldPos = (uCameraWorldMatrix * vec4(chosenBedView, 1.0)).xyz;
      verticalDepth = max(vWorldPosition.y - submergedWorldPos.y, 0.0);
    } else {
      refractedLinear = vec3(0.0);
      waterThickness = 50.0;
      verticalDepth = 50.0;
    }
  }

  // --------------------------------------------------------------------------
  // Caustics & Beer-Lambert Absorption / In-Scattering
  // --------------------------------------------------------------------------
  float causticIntensity = 0.0;
  if (!underwaterUp && hasBed && sunDaylight > 0.001 && uCausticStrength > 0.001) {
    vec2 sunProjXZ = submergedWorldPos.xz
      + sunDir.xz * (verticalDepth / max(sunDir.y, 0.22));
    float pattern = computeWaterCaustics(sunProjXZ, waveTime);
    float depthFocus = smoothstep(0.0, 0.16, verticalDepth);
    float sunWaterPath = verticalDepth / max(sunDir.y, 0.30);
    float causticAtten = exp(-dot(uAbsorption, vec3(0.25)) * sunWaterPath);
    float causticCloud = cloudDim;
    float distFade = 1.0 / (1.0 + dist * 0.025);
    causticIntensity = pattern * uCausticStrength * depthFocus * causticAtten
      * sunDaylight * causticCloud * distFade;
  }

  // Smoothly attenuate underwater ambient light so submerged terrain reads naturally
  // beneath the water surface without altering the dry shoreline transition.
  float submergedShade = underwaterUp ? 1.0 : mix(1.0, 0.64, smoothstep(0.0, 0.35, waterThickness));
  vec3 litSubmerged = refractedLinear * submergedShade * (1.0 + sunColor * causticIntensity);
  vec3 transmittance = underwaterUp ? vec3(1.0) : exp(-uAbsorption * waterThickness);
  vec3 transmission = litSubmerged * transmittance
    + (uScatterColor * envLight) * (1.0 - transmittance);

  // --------------------------------------------------------------------------
  // Physically Based GGX Sunlight Specular
  // --------------------------------------------------------------------------
  vec3 directSunSpecular = vec3(0.0);
  if (geomNormalWorld.y > 0.5 && sunDir.y > -0.01) {
    vec3 viewDirWorld = normalize(viewToWorld * viewDir);
    vec3 halfVec = normalize(sunDir - viewDirWorld);
    float NoH = max(dot(normalWorld, halfVec), 0.0);
    float NoL = max(dot(normalWorld, sunDir), 0.0);
    if (NoL > 0.0 && NoV > 0.0) {
      float alphaRough = clamp(uWaterRoughness * uWaterRoughness, 0.0005, 0.5);
      float D = ggxDistribution(NoH, alphaRough);
      float G = smithGeometryGGX(NoV, NoL, alphaRough);
      float F = uFresnelF0 + (1.0 - uFresnelF0) * pow(1.0 - max(dot(halfVec, -viewDirWorld), 0.0), 5.0);
      float spec = (D * G * F) / max(4.0 * NoV * NoL, 1e-4);
      // Scale HDR sun radiance cleanly without double-counting SSR-occluded areas
      directSunSpecular = uSolarIrradiance * sunColor
        * (spec * NoL * 0.18 * uSunIntensity * cloudDim)
        * (1.0 - ssrConfidence);
    }
  }

  // --------------------------------------------------------------------------
  // Debug Views & Final Linear-to-sRGB Composite
  // --------------------------------------------------------------------------
  if (uWaterDebugMode > 0) {
    vec3 dbg = vec3(0.0);
    if (uWaterDebugMode == 1) {
      dbg = vec3(clamp(waveHeight * 12.0 + 0.5, 0.0, 1.0));
    } else if (uWaterDebugMode == 2) {
      dbg = normalWorld * 0.5 + 0.5;
    } else if (uWaterDebugMode == 3) {
      dbg = vec3(fresnel);
    } else if (uWaterDebugMode == 4) {
      dbg = vec3(clamp(waterThickness / 6.0, 0.0, 1.0));
    } else if (uWaterDebugMode == 5) {
      dbg = vec3(ssrConfidence);
    } else if (uWaterDebugMode == 6) {
      dbg = pow(softToneMapHDR(reflection * uExposure), vec3(1.0 / 2.2));
    } else if (uWaterDebugMode == 7) {
      dbg = pow(softToneMapHDR(refractedLinear), vec3(1.0 / 2.2));
    } else if (uWaterDebugMode == 8) {
      dbg = transmittance;
    } else if (uWaterDebugMode == 9) {
      dbg = vec3(clamp(causticIntensity, 0.0, 1.0));
    }
    gl_FragColor = vec4(clamp(dbg, 0.0, 1.0), 1.0);
    return;
  }

  vec3 finalWaterHDR = mix(transmission, reflection, fresnel) + directSunSpecular;
  vec3 finalSrgb = pow(clamp(softToneMapHDR(finalWaterHDR * uExposure), 0.0, 1.0), vec3(1.0 / 2.2));
  gl_FragColor = vec4(finalSrgb, 1.0);
}
