// Zarys wysp: linia brzegu, odległość od niej i niewidzialna ściana dookoła morza. Zależy tylko od ziarna, więc każdy gracz ma to samo.
import { MathUtils } from 'three';
import { CONTINENT, ISLANDS, WALL, WORLD } from './config.js';
import { rng } from './lowpoly.js';

const { lerp, smoothstep } = MathUtils;
const NOISE_SIZE = 64;
const random = rng(WORLD.seed), phases = (next) => [0, 0, 0].map(() => next() * Math.PI * 2);

// Wyspa z config.js i jej phase. Pierwsza jest główna, w środku układu. Wyspa z `outline` dostaje też field, czyli odległości od brzegu, i radius do najdalszego brzegu.
// Kontynent dostaje jeszcze reachX i reachZ: dalej od środka jest już tylko równe dno.
export const islands = ISLANDS.map((island, i) => {
  if (island.continent) return { ...island };
  const phase = phases(i ? rng(island.seed) : random);
  return island.outline ? { ...island, ...traceShore(island.outline, phase) } : { ...island, phase };
});
const noiseTable = Float32Array.from({ length: NOISE_SIZE * NOISE_SIZE }, () => random());

export function noise(x, z) {
  const ix = Math.floor(x), iz = Math.floor(z), M = NOISE_SIZE - 1;
  const fx = smoothstep(x - ix, 0, 1), fz = smoothstep(z - iz, 0, 1), i = ix & M, k = (ix + 1) & M, row = (iz & M) * NOISE_SIZE, next = ((iz + 1) & M) * NOISE_SIZE;
  return lerp(lerp(noiseTable[row + i], noiseTable[row + k], fx), lerp(noiseTable[next + i], noiseTable[next + k], fx), fz);
}

for (const island of islands) if (island.continent) Object.assign(island, traceCoast(island)); // brzeg kontynentu korzysta z noise()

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
  const field = (x, z) => { // pole ma 1 m
    const u = x / FIELD_CELL + half, v = z / FIELD_CELL + half, i = Math.floor(u), j = Math.floor(v);
    if (i < 0 || j < 0 || i >= size - 1 || j >= size - 1) { // daleko na morzu wystarczy przybliżenie
      const nearX = Math.min(half - 0.01, Math.max(-half, x)), nearZ = Math.min(half - 0.01, Math.max(-half, z));
      return field(nearX, nearZ) - Math.hypot(x - nearX, z - nearZ);
    }
    const k = j * size + i;
    return lerp(lerp(table[k], table[k + 1], u - i), lerp(table[k + size], table[k + size + 1], u - i), v - j);
  };
  return { radius, field };
}

// Długi brzeg kontynentu. Odległość od każdego odcinka byłaby za wolna, więc każde pole siatki przejmuje najbliższy odcinek od sąsiadów.
// Jeziora to kolejne zamknięte linie brzegu, więc odległość, plaże, dno i kolizje działają przy nich tak samo jak nad morzem.
function traceCoast({ outline, lakes = [], seed }) {
  const { fieldCell: cell, fieldMargin, coastRough, lakeRough } = CONTINENT, shore = [], after = [], fresh = [], shift = seed % 50; // after: numer następnego punktu tej samej linii, fresh: czy to brzeg jeziora
  for (const line of [outline, ...lakes]) {
    const n = line.length, first = shore.length, rough = line === outline ? 1 : lakeRough;
    for (let i = 0; i < n; i++) {
      const [a, b, c, d] = [n - 1, 0, 1, 2].map((o) => line[(i + o) % n]), pieces = Math.ceil(Math.hypot(c[0] - b[0], c[1] - b[1]) / 8);
      for (let k = 0; k < pieces; k++) {
        const t = k / pieces, at = [0, 1].map((q) => 0.5 * (2 * b[q] + (c[q] - a[q]) * t + (2 * a[q] - 5 * b[q] + 4 * c[q] - d[q]) * t * t + (3 * b[q] - a[q] - 3 * c[q] + d[q]) * t ** 3));
        shore.push(at.map((v, q) => v + coastRough.reduce((sum, [size, power], r) => sum + 2 * rough * power * (noise(at[0] / size + shift + 20 * q, at[1] / size + shift + 9 * r) - 0.5), 0)));
      }
    }
    for (let i = first; i < shore.length; i++) {
      after.push(i + 1 < shore.length ? i + 1 : first);
      fresh.push(lakes.includes(line));
    }
  }
  const count = shore.length, radius = Math.max(...shore.map(([x, z]) => Math.hypot(x, z))), [halfX, halfZ] = [0, 1].map((q) => Math.ceil((Math.max(...shore.map((p) => Math.abs(p[q]))) + fieldMargin) / cell));
  const size = 2 * halfX + 1, tall = 2 * halfZ + 1; // pola na szerokość i na wysokość
  const away = (k, i) => { // kwadrat odległości pola k od odcinka i
    const x = ((k % size) - halfX) * cell, z = (Math.floor(k / size) - halfZ) * cell, [ax, az] = shore[i], [bx, bz] = shore[after[i]], dx = bx - ax, dz = bz - az;
    const t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
    return (x - ax - dx * t) ** 2 + (z - az - dz * t) ** 2;
  };
  const nearest = new Int16Array(size * tall).fill(-1), squares = new Float64Array(size * tall).fill(Infinity);
  const offer = (k, i) => {
    if (i < 0 || nearest[k] === i) return;
    const d = away(k, i);
    if (d < squares[k]) [squares[k], nearest[k]] = [d, i];
  };
  shore.forEach(([x, z], i) => {
    const u = Math.round(x / cell) + halfX, v = Math.round(z / cell) + halfZ;
    for (let b = -3; b <= 3; b++) for (let a = -3; a <= 3; a++) offer((v + b) * size + u + a, i);
  });
  for (let round = 0; round < 2; round++) {
    for (let v = 1; v < tall - 1; v++) for (let u = 1; u < size - 1; u++) { const k = v * size + u; for (const o of [-1, -size, -size - 1, -size + 1]) offer(k, nearest[k + o]); }
    for (let v = tall - 2; v > 0; v--) for (let u = size - 2; u > 0; u--) { const k = v * size + u; for (const o of [1, size, size + 1, size - 1]) offer(k, nearest[k + o]); }
  }
  const table = new Float32Array(size * tall), lake = new Uint8Array(size * tall);
  for (let v = 0; v < tall; v++) { // dodatnie na lądzie: wzdłuż rzędu każde przecięcie brzegu zmienia stronę
    const z = (v - halfZ) * cell, cuts = [], inLake = [];
    for (let i = 0; i < count; i++) { const [ax, az] = shore[i], [bx, bz] = shore[after[i]]; if (az > z !== bz > z) (fresh[i] ? inLake : cuts).push(ax + ((z - az) / (bz - az)) * (bx - ax)); }
    for (const list of [cuts, inLake]) list.sort((a, b) => a - b);
    for (let u = 0, passed = 0, wet = 0; u < size; u++) {
      while (passed < cuts.length && cuts[passed] <= (u - halfX) * cell) passed++;
      while (wet < inLake.length && inLake[wet] <= (u - halfX) * cell) wet++;
      const k = v * size + u;
      lake[k] = wet % 2;
      table[k] = (passed % 2 && !lake[k] ? 1 : -1) * Math.min(Math.sqrt(squares[k]), radius);
    }
  }
  const reachX = (halfX - 1) * cell - 0.01, reachZ = (halfZ - 1) * cell - 0.01;
  const field = (x, z) => {
    const nearX = Math.min(reachX, Math.max(-reachX, x)), nearZ = Math.min(reachZ, Math.max(-reachZ, z)), u = nearX / cell + halfX, v = nearZ / cell + halfZ, i = Math.floor(u), j = Math.floor(v), k = j * size + i;
    const value = lerp(lerp(table[k], table[k + 1], u - i), lerp(table[k + size], table[k + size + 1], u - i), v - j);
    return nearX === x && nearZ === z ? value : value - Math.hypot(x - nearX, z - nearZ); // dalej na morzu wystarczy przybliżenie
  };
  const inLake = (x, z) => Math.abs(x) < reachX && Math.abs(z) < reachZ && lake[Math.round(z / cell + halfZ) * size + Math.round(x / cell + halfX)] === 1;
  return { radius, reachX, reachZ, field, inLake };
}

// Czy to miejsce jest w jeziorze. Fale są tam zawsze małe, jak przy brzegu.
export const inLake = (x, z) => islands.some((island) => island.inLake?.(x - island.x, z - island.z));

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
