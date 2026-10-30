uniform vec3 sandDark;
uniform vec3 sandBase;
uniform vec3 sandLight;
uniform vec3 sandHighlight;
uniform vec3 sunDirection;
uniform vec3 sunColor;
uniform float sunIntensity;
uniform float noiseScale;
uniform float noiseStrength;
uniform float detailStrength;
uniform float slopeInfluence;
uniform float sunsetFactor;
uniform float nightFactor;
uniform vec3 fogColor;
uniform float fogNear;
uniform float fogFar;
uniform vec3 cameraPositionWorld;

varying vec3 vWorldPosition;
varying vec3 vWorldNormal;
varying vec2 vUv;

float hash21(vec2 position) {
    position = fract(position * vec2(123.34, 456.21));
    position += dot(position, position + 45.32);
    return fract(position.x * position.y);
}

float noise(vec2 position) {
    vec2 cell = floor(position);
    vec2 fractional = fract(position);
    fractional = fractional * fractional * (3.0 - 2.0 * fractional);
    return mix(mix(hash21(cell), hash21(cell + vec2(1.0, 0.0)), fractional.x),
               mix(hash21(cell + vec2(0.0, 1.0)), hash21(cell + 1.0), fractional.x), fractional.y);
}

float getSandNoise(vec3 position) {
    vec2 coordinates = position.xz * noiseScale + vec2(position.y * 0.09);
    float largeNoise = noise(coordinates * 0.35);
    float mediumNoise = noise(coordinates * 1.8);
    float fineNoise = noise(coordinates * 8.0);
    return largeNoise * 0.5 + mediumNoise * 0.35 + fineNoise * 0.15;
}

void main() {
    float variation = getSandNoise(vWorldPosition);
    vec3 normal = normalize(vWorldNormal);
    float slope = 1.0 - abs(normal.y);
    // Wind-shaped ripples follow the length of the dunes; three scales avoid visible tiling.
    float wind = vWorldPosition.x * 2.1 + vWorldPosition.z * 0.85 + noise(vWorldPosition.xz * 0.22) * 2.4;
    float ripple = sin(wind) * 0.5 + sin(wind * 2.14) * 0.24;
    float palette = clamp(0.28 + variation * noiseStrength * 1.8 + ripple * 0.055, 0.0, 1.0);
    vec3 color = mix(sandDark, sandBase, palette);
    color = mix(color, sandLight, clamp((1.0 - slope) * slopeInfluence * 2.0 + variation * 0.13, 0.0, 0.42));
    float cameraDistance = distance(vWorldPosition, cameraPositionWorld);
    float detailFade = 1.0 - smoothstep(25.0, 72.0, cameraDistance);
    float micro = (noise(vWorldPosition.xz * 15.0 + vWorldPosition.y * 3.0) - 0.5) * detailStrength;
    color += (micro + ripple * detailStrength * 0.65) * detailFade;
    float diffuseLight = max(dot(normal, normalize(sunDirection)), 0.0);
    color *= 0.84 + diffuseLight * sunIntensity * 0.13;
    color += sandHighlight * pow(diffuseLight, 5.0) * 0.045;
    color *= mix(vec3(1.0), sunColor, sunsetFactor * 0.16);
    color = mix(color, color * vec3(0.42, 0.55, 0.82), nightFactor * 0.75);
    float fogAmount = smoothstep(fogNear, fogFar, cameraDistance);
    gl_FragColor = vec4(mix(color, fogColor, fogAmount * 0.65), 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
}
