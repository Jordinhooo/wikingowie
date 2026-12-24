// Zarys wysp: linia brzegu, odległość od niej i niewidzialna ściana dookoła morza. Zależy tylko od ziarna, więc każdy gracz ma to samo.
import { MathUtils } from 'three';
import { ISLANDS, WALL, WORLD } from './config.js';
import { rng } from './lowpoly.js';

const { lerp, smoothstep } = MathUtils;
const NOISE_SIZE = 64;
const random = rng(WORLD.seed), phases = (next) => [0, 0, 0].map(() => next() * Math.PI * 2);

// { x, z, radius, hills, trees, phase }: pierwsza jest wyspa główna w środku układu
export const islands = ISLANDS.map((island, i) => ({ ...island, phase: phases(i ? rng(island.seed) : random) }));
const noiseTable = Float32Array.from({ length: NOISE_SIZE * NOISE_SIZE }, () => random());

export function noise(x, z) {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = smoothstep(x - ix, 0, 1), fz = smoothstep(z - iz, 0, 1);
  const at = (i, j) => noiseTable[(j & (NOISE_SIZE - 1)) * NOISE_SIZE + (i & (NOISE_SIZE - 1))];
  return lerp(lerp(at(ix, iz), at(ix + 1, iz), fx), lerp(at(ix, iz + 1), at(ix + 1, iz + 1), fx), fz);
}

export const shoreRadiusAt = ({ radius, phase }, angle) =>
  radius + Math.sin(angle * 2 + phase[0]) + 0.7 * Math.sin(angle * 3 + phase[1]) + 0.5 * Math.sin(angle * 5 + phase[2]);

// Metry do linii wody tej wyspy, ujemne w morzu.
export const inlandOf = (island, x, z) => shoreRadiusAt(island, Math.atan2(z - island.z, x - island.x)) - Math.hypot(x - island.x, z - island.z);

export function nearestIsland(x, z) {
  let best = null, inland = -Infinity;
  for (const island of islands) {
    const value = inlandOf(island, x, z);
    if (value > inland) [best, inland] = [island, value];
  }
  return { island: best, inland };
}

// Metry do najbliższej linii wody, ujemne w morzu.
export const shoreDistance = (x, z) => nearestIsland(x, z).inland;

// Głębokość wody `out` metrów od brzegu: najpierw płytko, potem dno opada do WORLD.seaDepth.
export function depthAt(out) {
  const { shallow, seaDepth } = WORLD;
  if (out < shallow.width) return (shallow.depth * out) / shallow.width;
  return lerp(shallow.depth, seaDepth, smoothstep(out, shallow.width, shallow.width + shallow.slope));
}

// Tak daleko od brzegu da się dojść na nogach.
const WADE_OUT = (() => { let out = 0; while (depthAt(out) < WORLD.wadeDepth) out += 0.01; return out; })();

// O ile metrów miejsce leży za ścianą albo na głębokiej wodzie. Ujemne: jest w porządku.
export const beyondLimit = (x, z) => Math.max(Math.hypot(x - WALL.x, z - WALL.z) - WALL.radius, -shoreDistance(x, z) - WADE_OUT);

// Cofa kogoś, kto wyszedł za daleko, prosto na granicę, więc wzdłuż niej można się ślizgać.
export function holdInside(pos) {
  const r = Math.hypot(pos.x - WALL.x, pos.z - WALL.z);
  if (r > WALL.radius) {
    pos.x = WALL.x + ((pos.x - WALL.x) * WALL.radius) / r;
    pos.z = WALL.z + ((pos.z - WALL.z) * WALL.radius) / r;
  }
  const { island, inland } = nearestIsland(pos.x, pos.z), out = -inland - WADE_OUT;
  if (out <= 0) return;
  const away = Math.hypot(pos.x - island.x, pos.z - island.z), share = (away - out) / away;
  pos.x = island.x + (pos.x - island.x) * share;
  pos.z = island.z + (pos.z - island.z) * share;
}
