#include "./lib/uniforms.glsl"

varying vec3 vRayDir;
varying vec2 vUv;

void main() {
  vec4 current = texture2D(uCurrentCloudTex, vUv);

  if (uTemporalBlend <= 0.001) {
    gl_FragColor = current;
    return;
  }

  vec3 rayDir = normalize(vRayDir);
  vec3 worldTarget = uCameraPosition + rayDir * uReprojectionDist;
  vec4 prevClip = uPrevViewProjection * vec4(worldTarget, 1.0);

  if (prevClip.w <= 0.0) {
    gl_FragColor = current;
    return;
  }

  vec2 prevUv = (prevClip.xy / prevClip.w) * 0.5 + 0.5;
  if (prevUv.x < 0.0 || prevUv.x > 1.0 || prevUv.y < 0.0 || prevUv.y > 1.0) {
    gl_FragColor = current;
    return;
  }

  vec2 texelSize = 1.0 / max(uCloudResolution, vec2(1.0));
  vec4 nMin = current;
  vec4 nMax = current;
  vec4 nMean = vec4(0.0);
  vec4 nSqMean = vec4(0.0);

  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 offsetUv = clamp(vUv + vec2(float(x), float(y)) * texelSize, 0.0, 1.0);
      vec4 s = texture2D(uCurrentCloudTex, offsetUv);
      nMin = min(nMin, s);
      nMax = max(nMax, s);
      nMean += s;
      nSqMean += s * s;
    }
  }

  nMean /= 9.0;
  nSqMean /= 9.0;
  vec4 stdDev = sqrt(max(nSqMean - nMean * nMean, vec4(0.0)));
  vec4 clipMin = max(nMin, nMean - stdDev * 1.5);
  vec4 clipMax = min(nMax, nMean + stdDev * 1.5);

  vec4 history = texture2D(uHistoryCloudTex, prevUv);
  vec4 clampedHistory = clamp(history, clipMin, clipMax);

  gl_FragColor = mix(current, clampedHistory, uTemporalBlend);
}
