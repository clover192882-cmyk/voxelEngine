uniform sampler2D uSceneColorTex;
uniform sampler2D uSceneDepthTex;
varying vec2 vUv;

void main() {
  vec4 sceneColor = texture2D(uSceneColorTex, vUv);
  if (sceneColor.a <= 0.001) {
    gl_FragColor = vec4(0.0);
    gl_FragDepth = 1.0;
    return;
  }

  gl_FragColor = sceneColor;
  gl_FragDepth = texture2D(uSceneDepthTex, vUv).r;
}
