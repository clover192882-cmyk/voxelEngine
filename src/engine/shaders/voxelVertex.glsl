attribute float tile;
attribute float lodLevel;
#include <batching_pars_vertex>
varying vec2 vUv;
varying float vTile;
varying float vLodLevel;
varying vec3 vNormal;
varying float vFogDepth;
varying vec3 vWorldPosition;
varying vec3 vViewPosition;

void main() {
  #include <batching_vertex>
  vec3 transformed = position;
  #ifdef USE_BATCHING
    transformed = (batchingMatrix * vec4(transformed, 1.0)).xyz;
  #endif
  vUv = uv;
  vTile = tile;
  vLodLevel = lodLevel;
  vec3 objectNormal = normal;
  #ifdef USE_BATCHING
    objectNormal = mat3(batchingMatrix) * objectNormal;
  #endif
  vNormal = normalize(normalMatrix * objectNormal);
  vec4 viewPosition = modelViewMatrix * vec4(transformed, 1.0);
  vWorldPosition = transformed;
  vViewPosition = viewPosition.xyz;
  vFogDepth = -viewPosition.z;
  gl_Position = projectionMatrix * viewPosition;
}
