#include "./lib/uniforms.glsl"

varying vec2 vUv;
varying float vLayer;

void main() {
  vec4 diffuse = texture(uBlockTextures, vec3(vUv, vLayer));
  if (uAlphaCutoff > 0.0 && diffuse.a < uAlphaCutoff) discard;
  gl_FragColor = vec4(1.0);
}
