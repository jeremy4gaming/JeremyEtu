uniform vec3 zenithColor;
uniform vec3 upperSkyColor;
uniform vec3 horizonColor;
uniform vec3 sunsetColor;
uniform vec3 sunColor;
uniform vec3 mountainFar;
uniform vec3 mountainMid;
uniform vec3 mountainNear;
uniform float travel;
uniform float aspectRatio;
uniform float sunsetFactor;
uniform float nightFactor;
uniform float sunHeight;
uniform float time;
varying vec2 vUv;

float hash21(vec2 value) {
    return fract(sin(dot(value, vec2(127.1, 311.7))) * 43758.5453);
}

float ridge(float position, float frequency) {
    float broad = sin(position * frequency) * 0.055 + sin(position * frequency * 0.43 + 2.1) * 0.035;
    float peaks = pow(max(0.0, cos(position * frequency * 1.7 + 1.2)), 7.0) * 0.085;
    return broad + peaks;
}

void main() {
    float height = vUv.y;
    vec3 color = mix(horizonColor, upperSkyColor, smoothstep(0.18, 0.72, height));
    color = mix(color, zenithColor, smoothstep(0.56, 1.0, height) * 0.72);
    color = mix(color, sunsetColor, sunsetFactor * (1.0 - smoothstep(0.1, 0.7, height)) * 0.48);
    color = mix(color, vec3(0.035, 0.085, 0.19), nightFactor * 0.8);
    float sunDistance = length((vUv - vec2(0.74, sunHeight)) * vec2(1.5, 1.0));
    float glow = exp(-sunDistance * sunDistance * 20.0) * (1.0 - nightFactor);
    color += sunColor * glow * 0.35;
    float star = step(0.9988, hash21(floor(vUv * vec2(490.0, 270.0))));
    color += vec3(star * nightFactor * smoothstep(0.4, 0.9, height) * (0.5 + 0.5 * sin(time + height * 30.0)));
    // Painted distance layers remain visible behind the 3D dunes at any aspect ratio.
    float horizonX = (vUv.x - 0.5) * aspectRatio * 6.0;
    float farEdge = 0.41 + ridge(horizonX + travel * 0.006, 0.67);
    float middleEdge = 0.34 + ridge(horizonX + travel * 0.014 + 4.3, 0.82) * 1.25;
    float nearEdge = 0.255 + ridge(horizonX + travel * 0.028 + 9.0, 0.95) * 1.1;
    vec3 farTint = mix(mountainFar, mountainFar * vec3(0.45, 0.55, 0.78), nightFactor * 0.5);
    vec3 midTint = mix(mountainMid, mountainMid * vec3(0.43, 0.55, 0.8), nightFactor * 0.55);
    vec3 nearTint = mix(mountainNear, mountainNear * vec3(0.43, 0.55, 0.8), nightFactor * 0.6);
    color = mix(color, farTint, 1.0 - smoothstep(farEdge - 0.004, farEdge + 0.003, height));
    color = mix(color, midTint, 1.0 - smoothstep(middleEdge - 0.004, middleEdge + 0.003, height));
    color = mix(color, nearTint, 1.0 - smoothstep(nearEdge - 0.004, nearEdge + 0.003, height));
    gl_FragColor = vec4(color, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
}
