varying vec2 vSkinUv;
varying vec3 vWorldPosition;
varying vec3 vWorldNormal;
#include <common>
#include <shadowmap_pars_vertex>

void main() {
  vSkinUv = uv;
  vec3 transformedNormal = normalize(normalMatrix * normal);
  vec4 worldPosition = modelMatrix * vec4(position, 1.0);
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  vWorldPosition = worldPosition.xyz;
  vWorldNormal = normalize(mat3(modelMatrix) * normal);
  #include <shadowmap_vertex>
  gl_Position = projectionMatrix * mvPosition;
}
