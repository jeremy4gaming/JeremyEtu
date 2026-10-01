uniform float size;
uniform float pixelRatio;
varying float vOpacity;
void main() {
    vec4 viewPosition = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * viewPosition;
    gl_PointSize = clamp(size * pixelRatio, 1.0, 18.0);
    vOpacity = 1.0;
}
