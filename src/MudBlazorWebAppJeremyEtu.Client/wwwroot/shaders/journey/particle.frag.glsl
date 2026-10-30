uniform float opacity;
uniform vec3 particleColor;
varying float vOpacity;
void main() {
    float distanceToCenter = distance(gl_PointCoord, vec2(0.5));
    float alpha = 1.0 - smoothstep(0.12, 0.5, distanceToCenter);
    gl_FragColor = vec4(particleColor, alpha * opacity * vOpacity);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
}
