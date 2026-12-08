varying vec3 vRayDir;
varying vec2 vUv;

#include "./lib/atmosphere.glsl"

vec4 sampleCloudUpsampled(vec2 uv) {
  if (uDebugMode == 16) {
    vec2 snappedUv = (floor(uv * uCloudTexSize) + 0.5) / max(uCloudTexSize, vec2(1.0));
    return texture2D(uCloudTex, snappedUv);
  }

  // Reconstruct the low-resolution volume with a cubic B-spline. Each
  // bilinear fetch combines four taps, smoothing both radiance and opacity.
  vec2 size = max(uCloudTexSize, vec2(1.0));
  vec2 pixel = uv * size - 0.5;
  vec2 f = fract(pixel);
  vec2 inv = 1.0 - f;
  vec2 w0 = inv * inv * inv / 6.0;
  vec2 w1 = (4.0 - 6.0 * f * f + 3.0 * f * f * f) / 6.0;
  vec2 w2 = (4.0 - 6.0 * inv * inv + 3.0 * inv * inv * inv) / 6.0;
  vec2 w3 = f * f * f / 6.0;
  vec2 left = w0 + w1;
  vec2 right = w2 + w3;
  vec2 origin = floor(pixel) + 0.5;
  vec2 lo = (origin - 1.0 + w1 / left) / size;
  vec2 hi = (origin + 1.0 + w3 / right) / size;
  vec4 lower = mix(texture2D(uCloudTex, lo), texture2D(uCloudTex, vec2(hi.x, lo.y)), right.x);
  vec4 upper = mix(texture2D(uCloudTex, vec2(lo.x, hi.y)), texture2D(uCloudTex, hi), right.x);
  return mix(lower, upper, right.y);
}

vec3 computeTemporalRejectionDebug(vec3 rayDir) {
  vec3 worldTarget = uCameraPosition + rayDir * uReprojectionDist;
  vec4 prevClip = uPrevViewProjection * vec4(worldTarget, 1.0);
  if (prevClip.w <= 0.0) {
    return vec3(1.0, 0.0, 1.0);
  }
  vec2 prevUv = (prevClip.xy / prevClip.w) * 0.5 + 0.5;
  if (prevUv.x < 0.0 || prevUv.x > 1.0 || prevUv.y < 0.0 || prevUv.y > 1.0) {
    return vec3(1.0, 0.0, 1.0);
  }

  vec2 texelSize = 1.0 / max(uCloudTexSize, vec2(1.0));
  vec4 nMin = vec4(1e9);
  vec4 nMax = vec4(-1e9);
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec4 s = texture2D(uRawCloudTex, clamp(vUv + vec2(float(x), float(y)) * texelSize, 0.0, 1.0));
      nMin = min(nMin, s);
      nMax = max(nMax, s);
    }
  }
  vec4 history = texture2D(uHistoryCloudTex, prevUv);
  vec4 clamped = clamp(history, nMin, nMax);
  float rejection = clamp(length(history - clamped) * 3.5, 0.0, 1.0);
  return vec3(rejection, 1.0 - rejection, 0.0);
}

void main() {
  vec3 rayDir = normalize(vRayDir);

  if (uDebugMode == 15) {
    gl_FragColor = vec4(computeTemporalRejectionDebug(rayDir), 1.0);
    return;
  }

  vec3 sunDir = normalize(uSunDirection);
  vec3 rayOrigin = vec3(
    uCameraPosition.x * uWorldToMeters,
    PLANET_RADIUS + max(uCameraPosition.y * uWorldToMeters, 1.0),
    uCameraPosition.z * uWorldToMeters
  );

  vec3 skyRadiance = computeAtmosphericScattering(
    rayOrigin,
    rayDir,
    sunDir,
    uSunIntensity
  );
  vec4 cloudSample = vec4(0.0, 0.0, 0.0, 1.0);
  if (uCloudsEnabled > 0.5) {
    cloudSample = sampleCloudUpsampled(vUv);
  }

  vec3 radiance = compositeCloudsWithAtmosphere(skyRadiance, cloudSample);

  if (uDebugMode == 16) {
    vec2 grid = fract(vUv * uCloudTexSize);
    float border = step(0.92, max(grid.x, grid.y));
    vec3 color = atmoLinearToSRGB(atmoACES(radiance * uExposure));
    color = mix(color, vec3(0.1, 0.95, 0.85), border * 0.45);
    gl_FragColor = vec4(color, 1.0);
    return;
  }

  if (uDebugMode > 0) {
    gl_FragColor = vec4(clamp(radiance, 0.0, 1.0), 1.0);
    return;
  }

  vec3 color = atmoLinearToSRGB(atmoACES(radiance * uExposure));

  gl_FragColor = vec4(color, 1.0);
}
