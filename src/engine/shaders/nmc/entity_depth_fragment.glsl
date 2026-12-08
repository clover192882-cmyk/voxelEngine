#include "./lib/uniforms.glsl"

varying vec2 vSkinUv;

void main() {
  if (texture2D(uSkin, vSkinUv).a < 0.5) discard;
  gl_FragColor = vec4(1.0);
}
