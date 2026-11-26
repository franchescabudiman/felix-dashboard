/**
 * Particle generation for the orb. Pure CPU, runs once. Each layer's points are in random
 * order, so drawing only the first N of them (setDrawRange) is a uniform thinning:
 * that is how the particle count drops on slow devices.
 */

export type LayerId = "outer" | "inner" | "ringTight" | "ringWide" | "core" | "embers";

export interface LayerData {
  id: LayerId;
  count: number;
  position: Float32Array;
  /** x: size, y: colour mix, z: phase, w: spare random. */
  seed: Float32Array;
}

/** Share of the total particle budget per layer. Sums to 1. */
export const LAYER_SHARE: Record<LayerId, number> = {
  outer: 0.34,
  inner: 0.15,
  ringTight: 0.13,
  ringWide: 0.14,
  core: 0.15,
  embers: 0.05,
};

function mulberry32(a: number) {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash3(x: number, y: number, z: number, seed: number) {
  let h = (x * 374761393 + y * 668265263 + z * 2147483647 + seed * 1274126177) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const smooth = (t: number) => t * t * (3 - 2 * t);

/** Smooth 3D value noise in 0..1. */
function noise3(x: number, y: number, z: number, seed: number) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const xf = smooth(x - xi), yf = smooth(y - yi), zf = smooth(z - zi);
  let acc = 0;
  for (let dx = 0; dx < 2; dx++)
    for (let dy = 0; dy < 2; dy++)
      for (let dz = 0; dz < 2; dz++) {
        const w = (dx ? xf : 1 - xf) * (dy ? yf : 1 - yf) * (dz ? zf : 1 - zf);
        acc += w * hash3(xi + dx, yi + dy, zi + dz, seed);
      }
  return acc;
}

const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

function randomDir(rand: () => number): [number, number, number] {
  const u = rand() * 2 - 1;
  const t = rand() * Math.PI * 2;
  const s = Math.sqrt(1 - u * u);
  return [s * Math.cos(t), u, s * Math.sin(t)];
}

function gauss(rand: () => number) {
  return (rand() + rand() + rand() + rand() - 2) * 1.2247;
}

/**
 * A fragmented shell: points are kept where a noise field is close to its mid value,
 * which leaves thin curved ribbons and gaps instead of an even ball.
 */
function shell(count: number, radius: number, thickness: number, freq: number, floor: number, seed: number, rand: () => number) {
  const pos = new Float32Array(count * 3);
  let n = 0;
  while (n < count) {
    const [x, y, z] = randomDir(rand);
    const nv = noise3(x * freq + 7.3, y * freq + 3.1, z * freq + 5.7, seed) * 0.7 + noise3(x * freq * 2.1, y * freq * 2.1, z * freq * 2.1, seed + 9) * 0.3;
    const ribbon = 1 - smoothstep(0.0, 0.1, Math.abs(nv - 0.5));
    const equator = Math.exp(-(y * y) / 0.05) * 0.5;
    if (rand() > floor + (1 - floor) * Math.min(1, ribbon + equator)) continue;
    const r = radius + gauss(rand) * thickness;
    pos[n * 3] = x * r;
    pos[n * 3 + 1] = y * r;
    pos[n * 3 + 2] = z * r;
    n++;
  }
  return pos;
}

function ring(count: number, r0: number, r1: number, power: number, thick: number, rand: () => number) {
  const pos = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const a = rand() * Math.PI * 2;
    const r = r0 + Math.pow(rand(), power) * (r1 - r0);
    pos[i * 3] = Math.cos(a) * r;
    pos[i * 3 + 1] = gauss(rand) * thick;
    pos[i * 3 + 2] = Math.sin(a) * r;
  }
  return pos;
}

function core(count: number, rand: () => number) {
  const pos = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const [x, y, z] = randomDir(rand);
    // Dense centre, long soft tail. Slightly flattened so the swirl reads as a disc.
    const r = Math.pow(rand(), 2.3) * 0.4 + 0.01;
    pos[i * 3] = x * r;
    pos[i * 3 + 1] = y * r * 0.7;
    pos[i * 3 + 2] = z * r;
  }
  return pos;
}

function embers(count: number, rand: () => number) {
  const pos = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const [x, y, z] = randomDir(rand);
    const r = 0.6 + Math.pow(rand(), 0.9) * 1.4;
    pos[i * 3] = x * r;
    pos[i * 3 + 1] = y * r * 0.85;
    pos[i * 3 + 2] = z * r;
  }
  return pos;
}

function seeds(count: number, rand: () => number) {
  const s = new Float32Array(count * 4);
  for (let i = 0; i < count * 4; i++) s[i] = rand();
  return s;
}

export function buildLayers(total: number, seed = 1337): LayerData[] {
  const rand = mulberry32(seed);
  const n = (id: LayerId) => Math.max(1, Math.round(total * LAYER_SHARE[id]));
  const make = (id: LayerId, position: (c: number) => Float32Array): LayerData => {
    const count = n(id);
    return { id, count, position: position(count), seed: seeds(count, rand) };
  };
  return [
    make("outer", (c) => shell(c, 1.0, 0.014, 2.3, 0.2, 11, rand)),
    make("inner", (c) => shell(c, 0.68, 0.1, 1.6, 0.5, 29, rand)),
    make("ringTight", (c) => ring(c, 1.2, 1.34, 1, 0.014, rand)),
    make("ringWide", (c) => ring(c, 1.4, 1.82, 1.35, 0.035, rand)),
    make("core", (c) => core(c, rand)),
    make("embers", (c) => embers(c, rand)),
  ];
}
