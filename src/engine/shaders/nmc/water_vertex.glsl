attribute float aLayer;
#include <batching_pars_vertex>
varying vec2 vUv;
varying float vLayer;
varying vec3 vViewPosition;
varying vec3 vWorldPosition;

void main() {
  #include <batching_vertex>
  vUv = uv;
  vLayer = aLayer;
  vec3 transformed = position;
  #ifdef USE_BATCHING
    transformed = (batchingMatrix * vec4(transformed, 1.0)).xyz;
  #endif
  vec4 worldPosition = modelMatrix * vec4(transformed, 1.0);
  vWorldPosition = worldPosition.xyz;
  vViewPosition = (viewMatrix * worldPosition).xyz;
  gl_Position = projectionMatrix * vec4(vViewPosition, 1.0);
}
