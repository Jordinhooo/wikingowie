// Zarys wysp: linia brzegu, odległość od niej i niewidzialna ściana dookoła morza. Zależy tylko od ziarna, więc każdy gracz ma to samo.
import { MathUtils } from 'three';
import { ISLANDS, WALL, WORLD } from './config.js';
import { rng } from './lowpoly.js';

const { lerp, smoothstep } = MathUtils;
const NOISE_SIZE = 64;
const random = rng(WORLD.seed), phases = (next) => [0, 0, 0].map(() => next() * Math.PI * 2);

// Wyspa z config.js i jej phase. Pierwsza jest główna, w środku układu. Wyspa z `outline` dostaje też field, czyli odległości od brzegu, i radius do najdalszego brzegu.
export const islands = ISLANDS.map((island, i) => {
  const phase = phases(i ? rng(island.seed) : random);
  return island.outline ? { ...island, ...traceShore(island.outline, phase) } : { ...island, phase };
});
const noiseTable = Float32Array.from({ length: NOISE_SIZE * NOISE_SIZE }, () => random());

export function noise(x, z) {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = smoothstep(x - ix, 0, 1), fz = smoothstep(z - iz, 0, 1);
  const at = (i, j) => noiseTable[(j & (NOISE_SIZE - 1)) * NOISE_SIZE + (i & (NOISE_SIZE - 1))];
  return lerp(lerp(at(ix, iz), at(ix + 1, iz), fx), lerp(at(ix, iz + 1), at(ix + 1, iz + 1), fx), fz);
}

export const shoreRadiusAt = ({ radius, phase }, angle) =>
  radius + Math.sin(angle * 2 + phase[0]) + 0.7 * Math.sin(angle * 3 + phase[1]) + 0.5 * Math.sin(angle * 5 + phase[2]);

// Brzeg z punktów `outline`: gładka krzywa z drobnymi nierównościami i odległości od niej, policzone raz na siatce co FIELD_CELL metrów.
// Dzięki prawdziwej odległości plaże mają stałą szerokość także w zatokach i na półwyspie.
function traceShore(outline, phase) {
  const PIECES = 8, FIELD_CELL = 1, MARGIN = 45, n = outline.length, shore = [];
  for (let i = 0; i < n; i++) {
    const [a, b, c, d] = [n - 1, 0, 1, 2].map((o) => outline[(i + o) % n]);
    for (let k = 0; k < PIECES; k++) {
      const t = k / PIECES, turn = ((i + t) / n) * Math.PI * 2, rough = 1 + 0.009 * (Math.sin(turn * 17 + phase[0]) + Math.sin(turn * 29 + phase[1]));
      shore.push([0, 1].map((q) => rough * 0.5 * (2 * b[q] + (c[q] - a[q]) * t + (2 * a[q] - 5 * b[q] + 4 * c[q] - d[q]) * t * t + (3 * b[q] - a[q] - 3 * c[q] + d[q]) * t ** 3)));
    }
  }
  const measure = (x, z) => { // metry do najbliższego odcinka brzegu, dodatnie na lądzie
    let nearest = Infinity, inside = false;
    for (let i = 0, j = shore.length - 1; i < shore.length; j = i++) {
      const [ax, az] = shore[j], [bx, bz] = shore[i], dx = bx - ax, dz = bz - az;
      const t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
      nearest = Math.min(nearest, (x - ax - dx * t) ** 2 + (z - az - dz * t) ** 2);
      if (az > z !== bz > z && x < ax + ((z - az) / dz) * dx) inside = !inside;
    }
    return (inside ? 1 : -1) * Math.sqrt(nearest);
  };
  const radius = Math.max(...shore.map(([x, z]) => Math.hypot(x, z))), half = Math.ceil((radius + MARGIN) / FIELD_CELL), size = 2 * half + 1;
  const table = Float32Array.from({ length: size * size }, (_, k) => measure(((k % size) - half) * FIELD_CELL, (Math.floor(k / size) - half) * FIELD_CELL));
  const field = (x, z) => {
    const u = x / FIELD_CELL + half, v = z / FIELD_CELL + half, i = Math.floor(u), j = Math.floor(v);
    if (i < 0 || j < 0 || i >= size - 1 || j >= size - 1) return measure(x, z);
    const k = j * size + i;
    return lerp(lerp(table[k], table[k + 1], u - i), lerp(table[k + size], table[k + size + 1], u - i), v - j);
  };
  return { radius, field };
}

// Metry do linii wody tej wyspy, ujemne w morzu.
export const inlandOf = (island, x, z) => (island.field ? island.field(x - island.x, z - island.z)
  : shoreRadiusAt(island, Math.atan2(z - island.z, x - island.x)) - Math.hypot(x - island.x, z - island.z));

// Kierunek od tej wyspy w morze: { x, z } o długości 1.
export function seawardOf(island, x, z) {
  let dx = x - island.x, dz = z - island.z;
  if (island.field) [dx, dz] = [island.field(dx - 0.5, dz) - island.field(dx + 0.5, dz), island.field(dx, dz - 0.5) - island.field(dx, dz + 0.5)];
  const length = Math.hypot(dx, dz) || 1;
  return { x: dx / length, z: dz / length };
}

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

// O ile metrów miejsce leży za ścianą. Ujemne: jest przed nią.
export const beyondLimit = (x, z) => Math.hypot(x - WALL.x, z - WALL.z) - WALL.radius;

// Cofa kogoś, kto wyszedł za daleko, prosto na granicę, więc wzdłuż niej można się ślizgać.
export function holdInside(pos) {
  const r = Math.hypot(pos.x - WALL.x, pos.z - WALL.z);
  if (r <= WALL.radius) return;
  pos.x = WALL.x + ((pos.x - WALL.x) * WALL.radius) / r;
  pos.z = WALL.z + ((pos.z - WALL.z) * WALL.radius) / r;
}
