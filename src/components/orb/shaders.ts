export const vertexShader = /* glsl */ `
  uniform float uTime;
  uniform float uPhase;      // accumulated swirl/spin angle
  uniform float uShear;      // 0 = rigid, >0 = inner points rotate faster
  uniform float uPulse;      // breathing scale, 0..~0.1
  uniform float uRipple;     // 0..1, listening ripple strength
  uniform float uBright;     // layer brightness multiplier
  uniform float uSize;       // base point size in CSS px
  uniform float uPixelRatio;
  uniform float uCamDist;
  uniform float uDrift;      // ember wander
  uniform float uPulseSize;  // size breathing with the pulse

  attribute vec4 aSeed;
  varying vec3 vColor;
  varying float vAlpha;

  uniform vec3 uColA;
  uniform vec3 uColB;

  void main() {
    vec3 p = position;

    float r = length(p.xz);
    float ang = uPhase * (uShear > 0.0 ? pow(max(r, 0.12), -uShear) : 1.0);
    float c = cos(ang), s = sin(ang);
    p.xz = mat2(c, -s, s, c) * p.xz;

    float d = length(p);
    float wave = sin(d * 9.0 - uTime * 3.2 + aSeed.z * 0.6);
    p *= 1.0 + uPulse * (0.6 + 0.4 * sin(uTime * 1.3 + d * 2.0)) + uRipple * 0.012 * wave;
    p += uDrift * vec3(sin(uTime * 0.31 + aSeed.z * 40.0), cos(uTime * 0.27 + aSeed.w * 40.0), sin(uTime * 0.23 + aSeed.x * 40.0));

    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;

    float depth = clamp((-mv.z - uCamDist) / 1.8, -1.0, 1.0);
    float persp = uCamDist / -mv.z;
    gl_PointSize = uSize * uPixelRatio * persp * (0.55 + aSeed.x * 0.95) * (1.0 + uPulse * uPulseSize);

    float twinkle = 0.75 + 0.25 * sin(uTime * (0.6 + aSeed.w * 1.8) + aSeed.z * 31.0);
    float ripple = 1.0 + uRipple * 0.9 * (0.5 + 0.5 * wave);
    vAlpha = uBright * ripple * twinkle * (1.0 - 0.55 * depth) * (0.55 + 0.6 * aSeed.y);
    vColor = mix(uColA, uColB, aSeed.y);
  }
`;

export const fragmentShader = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vec2 q = gl_PointCoord - 0.5;
    float d = length(q);
    if (d > 0.5) discard;
    float a = smoothstep(0.5, 0.0, d);
    a = a * a * (1.6 - 0.6 * a);
    gl_FragColor = vec4(vColor, a * vAlpha);
  }
`;

/** Soft billboard glow (centre light and the dim purple halo). */
export const glowVertex = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;
export const glowFragment = /* glsl */ `
  uniform vec3 uColor;
  uniform float uIntensity;
  uniform float uPower;
  varying vec2 vUv;
  void main() {
    float d = length(vUv - 0.5) * 2.0;
    float a = pow(max(0.0, 1.0 - d), uPower) * uIntensity;
    // Dither so the faint halo has no visible banding.
    float n = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
    a = max(0.0, a + (n - 0.5) / 128.0);
    gl_FragColor = vec4(uColor, a);
  }
`;
