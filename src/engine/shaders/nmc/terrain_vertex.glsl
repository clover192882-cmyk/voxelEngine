attribute float aLayer;
attribute float lodLevel;
varying float vLodLevel;
#include <common>
#include <batching_pars_vertex>
#include <shadowmap_pars_vertex>
varying vec2 vUv;
varying float vLayer;
varying vec3 vWorldPosition;
varying vec3 vWorldNormal;
uniform mat4 uShadowMatrix;
out vec4 vShadowCoord;

void main() {
  #include <batching_vertex>
  vUv = uv;
  vLayer = aLayer;
  vLodLevel = lodLevel;
  vec3 transformed = position;
  vec3 objectNormal = normal;
  #ifdef USE_BATCHING
    transformed = (batchingMatrix * vec4(transformed, 1.0)).xyz;
    objectNormal = mat3(batchingMatrix) * objectNormal;
  #endif
  vec3 transformedNormal = normalize(normalMatrix * objectNormal);
  vec4 worldPosition = modelMatrix * vec4(transformed, 1.0);
  vec4 mvPosition = modelViewMatrix * vec4(transformed, 1.0);
  vWorldPosition = worldPosition.xyz;
  vWorldNormal = normalize(mat3(modelMatrix) * objectNormal);
  vShadowCoord = uShadowMatrix * worldPosition;
  #include <shadowmap_vertex>
  gl_Position = projectionMatrix * mvPosition;
}
