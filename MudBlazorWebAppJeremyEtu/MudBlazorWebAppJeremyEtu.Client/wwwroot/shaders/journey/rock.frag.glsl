uniform vec3 sunDirection;
uniform float sunsetFactor;
uniform float nightFactor;
uniform vec3 fogColor;
uniform vec3 cameraPositionWorld;
uniform float fogNear;
uniform float fogFar;
varying vec3 vRockColor;
varying vec3 vRockNormal;
varying vec3 vRockPosition;

float hash21(vec2 value) { return fract(sin(dot(value, vec2(127.1, 311.7))) * 43758.5453); }
void main() {
    float facets = max(dot(normalize(vRockNormal), normalize(sunDirection)), 0.0);
    float veins = sin(vRockPosition.y * 5.8 + sin(vRockPosition.x * 1.8) * 0.65);
    float speckle = hash21(floor(vRockPosition.xy * 9.0));
    vec3 color = vRockColor * (0.65 + facets * 0.42 + veins * 0.055 + (speckle - 0.5) * 0.035);
    color = mix(color, color * vec3(1.13, 0.81, 0.79), sunsetFactor * 0.23);
    color = mix(color, color * vec3(0.47, 0.59, 0.84), nightFactor * 0.7);
    float fog = smoothstep(fogNear, fogFar, distance(cameraPositionWorld, vRockPosition));
    gl_FragColor = vec4(mix(color, fogColor, fog * 0.58), 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
}
