import * as THREE from 'three';

/**
 * Holographic shell: a Fresnel rim in the region colour, a faint fill, static
 * scanlines, and two data-driven effects — `uGlow` (recent training, per
 * region) and `uGlitch` (sleep irregularity, whole body). `uPulse` is the
 * stress aura amount. All effects are low-amplitude; nothing flashes.
 */
export const HOLOGRAM_VERTEX = /* glsl */ `
  uniform float uTime;
  uniform float uGlitch;
  varying vec3 vNormal;
  varying vec3 vViewDir;
  varying vec3 vWorldPos;
  float band(float y, float t) {
    // Slow horizontal bands that occasionally shear a slice sideways.
    float b = step(0.97, fract(sin(floor(y * 18.0 + t * 0.7) * 12.9898) * 43758.5453));
    return b;
  }
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    float shear = uGlitch * 0.02 * band(world.y, uTime) * sin(uTime * 3.0 + world.y * 40.0);
    world.x += shear;
    vWorldPos = world.xyz;
    vNormal = normalize(mat3(modelMatrix) * normal);
    vViewDir = normalize(cameraPosition - world.xyz);
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

export const HOLOGRAM_FRAGMENT = /* glsl */ `
  uniform vec3 uBase;
  uniform vec3 uGlowColor;
  uniform vec3 uPulseColor;
  uniform float uGlow;
  uniform float uPulse;
  uniform float uTime;
  uniform float uSelected;
  uniform float uOpacity;
  varying vec3 vNormal;
  varying vec3 vViewDir;
  varying vec3 vWorldPos;
  void main() {
    float fresnel = pow(1.0 - clamp(dot(normalize(vNormal), normalize(vViewDir)), 0.0, 1.0), 2.2);
    float scan = 0.9 + 0.1 * sin(vWorldPos.y * 140.0);
    vec3 color = mix(uBase, uGlowColor, uGlow);
    // Stress aura: a slow, gentle breathing of the rim towards the pulse colour (~0.5 Hz, never a flash).
    float breathe = 0.5 + 0.5 * sin(uTime * 3.14159);
    color = mix(color, uPulseColor, uPulse * 0.6 * breathe * fresnel);
    // Untrained regions are faint outlines on the shell; trained ones light up.
    float rim = fresnel * (0.22 + 0.78 * uGlow) + uSelected * 0.3;
    float fill = 0.03 + 0.27 * uGlow;
    float alpha = clamp((fill + rim) * scan, 0.0, 1.0) * uOpacity;
    // Boost emissive energy for the bloom pass on trained regions.
    vec3 outColor = color * (0.9 + 1.4 * uGlow + 0.6 * uSelected);
    gl_FragColor = vec4(outColor, alpha);
  }
`;

export function makeHologramMaterial(opts: { base: THREE.ColorRepresentation; glow: THREE.ColorRepresentation; pulse: THREE.ColorRepresentation; opacity?: number }): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: HOLOGRAM_VERTEX,
    fragmentShader: HOLOGRAM_FRAGMENT,
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uBase: { value: new THREE.Color(opts.base) },
      uGlowColor: { value: new THREE.Color(opts.glow) },
      uPulseColor: { value: new THREE.Color(opts.pulse) },
      uGlow: { value: 0 },
      uPulse: { value: 0 },
      uGlitch: { value: 0 },
      uTime: { value: 0 },
      uSelected: { value: 0 },
      uOpacity: { value: opts.opacity ?? 1 },
    },
  });
}
