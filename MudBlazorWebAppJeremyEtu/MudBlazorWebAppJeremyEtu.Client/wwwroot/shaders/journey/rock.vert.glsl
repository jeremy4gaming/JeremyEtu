varying vec3 vRockColor;
varying vec3 vRockNormal;
varying vec3 vRockPosition;
void main() {
    vec4 worldPosition = modelMatrix * instanceMatrix * vec4(position, 1.0);
    vRockColor = instanceColor;
    vRockNormal = normalize(mat3(modelMatrix * instanceMatrix) * normal);
    vRockPosition = worldPosition.xyz;
    gl_Position = projectionMatrix * viewMatrix * worldPosition;
}
