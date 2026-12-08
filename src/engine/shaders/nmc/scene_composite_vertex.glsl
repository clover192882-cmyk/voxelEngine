varying vec2 vUv;

void main() {
  vUv = uv;
  // Place the composite at the far plane so its sampled opaque depth can be
  // written without the quad's own depth rejecting distant terrain pixels.
  gl_Position = vec4(position.xy, 1.0, 1.0);
}
