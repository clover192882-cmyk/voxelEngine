#include "./lib/uniforms.glsl"

varying vec3 vRayDir;
varying vec2 vUv;

void main() {
  vUv = position.xy * 0.5 + 0.5;

  vec4 viewPos = uInvProjection * vec4(position.xy, 1.0, 1.0);
  vec3 viewDir = normalize(viewPos.xyz / viewPos.w);
  vRayDir = normalize(mat3(uCameraWorldMatrix) * viewDir);

  gl_Position = vec4(position.xy, 0.999999, 1.0);
}
