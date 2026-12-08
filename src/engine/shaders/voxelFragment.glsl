uniform sampler2D atlas;
uniform vec3 sunDirection;
uniform vec3 fogColor;
uniform float fogNear;
uniform float fogFar;
uniform float lodDebug;
uniform float environmentEnabled;
uniform float environmentTime;
uniform float ambientIntensity;
uniform float directIntensity;
uniform sampler2D sceneColorTex;
uniform sampler2D sceneDepthTex;
uniform vec2 screenSize;
uniform mat4 inverseProjection;
varying vec2 vUv;
varying float vTile;
varying float vLodLevel;
varying vec3 vNormal;
varying float vFogDepth;
varying vec3 vWorldPosition;
varying vec3 vViewPosition;

void main() {
  float tile = floor(vTile + 0.5);
  // CanvasTexture uploads are vertically flipped: map logical top-row tiles to high V.
  vec2 tileOffset = vec2(mod(tile, 4.0), 3.0 - floor(tile / 4.0));
  vec2 atlasUv = (tileOffset + fract(vUv)) / vec2(4.0, 4.0);
  vec4 texel = texture2D(atlas, atlasUv);
  vec3 surfaceNormal = normalize(vNormal);
  float waveA = 0.0;
  float waveB = 0.0;
  if (environmentEnabled > 0.5 && tile > 7.5) {
    vec2 p = vWorldPosition.xz;
    waveA = sin(dot(p, vec2(0.84, 0.54)) * 1.8 + environmentTime * 1.35);
    waveB = sin(dot(p, vec2(-0.62, 0.78)) * 2.8 - environmentTime * 1.1);
    surfaceNormal = normalize(surfaceNormal + vec3(waveA * 0.13, 0.0, waveB * 0.13));
  }
  float diffuse = max(dot(surfaceNormal, normalize(sunDirection)), 0.0);
  float ambient = mix(0.56, ambientIntensity, environmentEnabled);
  float direct = mix(0.44, directIntensity, environmentEnabled);
  vec3 lit = texel.rgb * (ambient + diffuse * direct);
  if (environmentEnabled > 0.5 && tile > 7.5) {
    vec3 viewDirection = normalize(-vViewPosition);
    float fresnel = 0.025 + 0.975 * pow(1.0 - max(dot(surfaceNormal, viewDirection), 0.0), 5.0);
    float sunSpecular = pow(max(dot(reflect(-normalize(sunDirection), surfaceNormal), viewDirection), 0.0), 72.0);
    float caustics = 0.5 + 0.5 * sin(vWorldPosition.x * 0.8 + environmentTime * 1.5)
      * sin(vWorldPosition.z * 0.65 - environmentTime * 1.15);
    vec3 reflection = mix(vec3(0.10, 0.30, 0.46), vec3(0.58, 0.75, 0.83), fresnel);
    vec2 screenUv = gl_FragCoord.xy / max(screenSize, vec2(1.0));
    vec2 refractionOffset = vec2(waveA, waveB) * (0.0015 + fresnel * 0.002);
    vec2 refractedUv = clamp(screenUv + refractionOffset, 0.001, 0.999);
    float refractedDepth = texture2D(sceneDepthTex, refractedUv).r;
    if (refractedDepth < 0.99999) {
      vec4 scenePosition = inverseProjection * vec4(refractedUv * 2.0 - 1.0, refractedDepth * 2.0 - 1.0, 1.0);
      float sceneViewDepth = -scenePosition.z / max(scenePosition.w, 1e-5);
      if (sceneViewDepth < -vViewPosition.z) refractedUv = screenUv;
    }
    vec3 refractedScene = texture2D(sceneColorTex, refractedUv).rgb;
    vec3 waterTint = lit * (0.72 + caustics * 0.2);
    lit = mix(mix(refractedScene, waterTint, 0.46), reflection, fresnel * 0.58);
    lit += vec3(1.0, 0.82, 0.61) * sunSpecular * directIntensity * 0.8;
  }
  float fog = smoothstep(fogNear, fogFar, vFogDepth);
  vec3 outputColor = mix(lit, fogColor, fog);
  if (lodDebug > 0.5) {
    vec3 lodColor = vLodLevel < 0.5 ? vec3(0.12, 0.72, 1.0)
      : vLodLevel < 1.5 ? vec3(0.22, 0.92, 0.42)
      : vLodLevel < 2.5 ? vec3(1.0, 0.72, 0.12)
      : vec3(1.0, 0.24, 0.28);
    outputColor = mix(lodColor, fogColor, fog * 0.3);
  }
  gl_FragColor = vec4(outputColor, texel.a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
