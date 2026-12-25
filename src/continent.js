// Kształt i rośliny dużych lądów z ISLANDS (continent: true). Bez grafiki: to samo liczą zasady gry i rysowanie.
// Wszystko zależy tylko od ziarna i miejsca, nigdy od kolejności wczytywania, odległości rysowania ani poziomu szczegółów.
import { MathUtils } from 'three';
import { depthAt, inlandOf, islands, noise } from './coast.js';
import { CONTINENT, FLORA, OBSTACLES, OBSTACLE_VARIANTS, WORLD } from './config.js';

const { clamp, lerp, smoothstep } = MathUtils;
export const continents = islands.filter((island) => island.continent);

// Szum w obróconym układzie, żeby pola siatki szumu nie układały się w kratkę.
const soft = (x, z, size, shift) => noise((0.8 * x + 0.6 * z) / size + shift, (0.8 * z - 0.6 * x) / size + 1.7 * shift);
// 1 do odległości `from` od miejsca, 0 od `to`. Pierwiastek liczymy dopiero, gdy trzeba, bo teren pyta o to miliony razy.
const within = (spot, x, z, from, to) => {
  const dx = x - spot.x, dz = z - spot.z, square = dx * dx + dz * dz;
  return square >= to * to ? 0 : square <= from * from ? 1 : 1 - smoothstep(Math.sqrt(square), from, to);
};
const coneAt = (h, x, z) => Math.max(0, 1 - Math.hypot(x - h.x, z - h.z) / h.radius) ** 1.25;
const valleys = new Map(continents.map((land) => [land, land.valleys.flatMap(({ width, keep, line }) => line.slice(1).map(([bx, bz], i) => {
  const [ax, az] = line[i], dx = bx - ax, dz = bz - az;
  return { ax, az, dx, dz, square: dx * dx + dz * dz, near: width * 0.35, far: width * 1.7, keep };
}))]));

// Kontynent, do którego należy to miejsce razem z dnem przy brzegu, albo null.
export function continentAt(x, z) {
  for (const land of continents) if (Math.abs(x - land.x) < land.reachX && Math.abs(z - land.z) < land.reachZ) return land;
  return null;
}

// Jak bardzo miejsce leży w dolinie: [0-1, jaka część wzgórza zostaje].
function valleyAt(land, x, z) {
  let deep = 0, keep = 1;
  for (const v of valleys.get(land)) {
    const px = x - v.ax, pz = z - v.az, t = clamp((px * v.dx + pz * v.dz) / v.square, 0, 1), ox = px - v.dx * t, oz = pz - v.dz * t, square = ox * ox + oz * oz;
    if (square >= v.far * v.far) continue;
    const value = 1 - smoothstep(Math.sqrt(square), v.near, v.far);
    if (value > deep) [deep, keep] = [value, v.keep];
  }
  return [deep, keep];
}

const meadowAt = (land, x, z, edge) => {
  let best = null, share = 0;
  for (const m of land.meadows) {
    const value = within(m, x, z, m.radius, m.radius * edge);
    if (value > share) [best, share] = [m, value];
  }
  return [share, best];
};

// Jak bardzo skalisty jest tu brzeg i okolica, 0-1.
const cliffAt = (land, x, z) => land.cliffs.reduce((most, spot) => Math.max(most, within(spot, x, z, spot.radius * 0.55, spot.radius)), 0);
// Gdzie na wzgórzach wystają skaliste garby, 0-1. Szerokie przejście daje zbocza, a nie cienki próg wzdłuż jednej linii.
const cragAt = (x, z) => smoothstep(0.65 * soft(x, z, CONTINENT.crags.size, 37) + 0.35 * soft(x, z, CONTINENT.crags.size * 0.37, 41), 0.46, 0.84);

// Jak bardzo to miejsce należy do pustyni, 0-1. Granica jest postrzępiona szumem.
export function desertAt(land, x, z) {
  let value = 0;
  for (const spot of land.deserts ?? []) value = Math.max(value, within(spot, x, z, spot.radius * 0.4, spot.radius * 1.35));
  return value > 0 ? smoothstep(value + CONTINENT.desert.uneven * value * (0.6 * soft(x, z, 85, 71) + 0.4 * soft(x, z, 27, 73) - 0.5), 0.15, 0.85) : 0;
}
// O ile metrów ponad granicą śniegu leży ten punkt.
export const aboveSnow = (x, z, height) => height - CONTINENT.snow.from - CONTINENT.snow.uneven * (0.6 * soft(x, z, 70, 79) + 0.4 * soft(x, z, 22, 83) - 0.5);
// Pustynia i śnieg brzmią pod stopami jak piasek.
export function softGround(worldX, worldZ, height) {
  const land = continentAt(worldX, worldZ), x = worldX - land?.x, z = worldZ - land?.z;
  return Boolean(land) && (desertAt(land, x, z) > 0.55 || aboveSnow(x, z, height) > 0);
}

// Wysokość gruntu w dowolnym miejscu. Gra używa jej tylko w punktach siatki trójkątów (heightAt w world.js).
export function landHeight(land, worldX, worldZ) {
  const inland = inlandOf(land, worldX, worldZ);
  if (inland < 0) return -depthAt(-inland);
  const x = worldX - land.x, z = worldZ - land.z, { beachSlope, plain, rolling, rise } = CONTINENT;
  let gentle = 0;
  for (const spot of land.beaches) gentle = Math.max(gentle, within(spot, x, z, spot.radius * 0.6, spot.radius));
  const beach = WORLD.beachHeight * (1 - Math.exp(-inland / lerp(beachSlope[0], beachSlope[1], gentle)));
  const start = lerp(6, 30, gentle), low = smoothstep(inland, start, start + 45), high = smoothstep(inland, start + rise[0], start + rise[1]);
  const waves = 0.65 * soft(x, z, 47, 3) + 0.35 * soft(x, z, 19, 11);
  let hills = 0;
  for (const h of land.hills) hills += h.height * (h.sharp ? coneAt(h, x, z) : within(h, x, z, 0, h.radius));
  if (hills > 0) {
    const [deep, keep] = valleyAt(land, x, z), wild = smoothstep(hills, 5, 22);
    hills *= 0.55 + 0.9 * (0.6 * soft(x, z, 128, 23) + 0.4 * soft(x, z, 58, 29));
    hills += wild * (CONTINENT.crags.height + CONTINENT.crags.grow * hills) * cragAt(x, z) * (0.7 + 0.6 * soft(x, z, 17, 43));
    hills *= lerp(1, keep, deep);
  }
  const steep = cliffAt(land, x, z), { cliff } = CONTINENT;
  const rocks = steep > 0 ? steep * cliff.height * (1 - cliff.uneven + 2 * cliff.uneven * soft(x, z, 27, 67)) * smoothstep(inland, 0, cliff.width) : 0;
  const dry = desertAt(land, x, z), { dunes, duneSize } = CONTINENT.desert; // wydmy: długie grzbiety ustawione w jedną stronę
  const dune = dry > 0 ? dry * dunes * (1 - Math.abs(2 * noise((x + 0.5 * z) / duneSize + 7, (z - 0.5 * x) / (duneSize * 2.6) + 7) - 1)) ** 1.5 : 0;
  const wild = beach + rocks + low * (plain + rolling * waves + dune) + high * hills, [flat, meadow] = meadowAt(land, x, z, 1.7);
  return flat > 0 ? lerp(wild, lerp(wild, meadow.height + 0.7 * soft(x, z, 60, 5), high), flat) : wild;
}

// ---------- las ----------

// Gęstość lasu 0-1 i część drzew, które są sosnami.
export function forestAt(land, worldX, worldZ, height) {
  const x = worldX - land.x, z = worldZ - land.z;
  let dense = 0, share = 0.5;
  for (const f of land.forests) {
    const value = within(f, x, z, f.radius * 0.5, f.radius * 1.15);
    if (value > dense) [dense, share] = [value, f.share];
  }
  const patch = 0.6 * soft(x, z, 74, 47) + 0.4 * soft(x, z, 31, 53);
  const wood = smoothstep(patch + 0.34 * dense, 0.62, 0.72); // w lesie prawie wszędzie, a poza nim tylko kępy
  const thin = smoothstep(height, ...CONTINENT.thinForest);
  return [wood * (1 - 0.8 * thin) * (1 - desertAt(land, x, z)) * (1 - meadowAt(land, x, z, 1.25)[0]), lerp(share, 1, Math.min(1, thin * 3))];
}

// Liczba 0-1 z ziarna i numeru pola: zawsze ta sama, bez względu na to, kto i kiedy pyta.
export function chance(seed, a, b, n) {
  let t = (Math.imul(a, 0x1f123bb5) ^ Math.imul(b, 0x5f356495) ^ Math.imul(n + 1, 0x6c8e9cf5) ^ seed) | 0;
  t = Math.imul(t ^ (t >>> 15), 0x2c1b3c6d);
  t = Math.imul(t ^ (t >>> 12), 0x297a2d39);
  return ((t ^ (t >>> 15)) >>> 0) / 4294967296;
}

// Co mogłoby rosnąć na polu (a, b), zanim sprawdzimy sąsiadów.
function candidate(land, a, b) {
  const { cell, forest, open, rocks, rockScale, treeScale } = FLORA, pick = (n) => chance(land.seed, a, b, n), x = (a + pick(0)) * cell, z = (b + pick(1)) * cell;
  const inland = inlandOf(land, x, z);
  if (inland < OBSTACLES.rock.shoreGap) return null;
  const roll = pick(2);
  if (roll > forest + rocks[1]) return null;
  const ground = landHeight(land, x, z), [wood, share] = forestAt(land, x, z, ground), dry = desertAt(land, x - land.x, z - land.z), trees = Math.max(lerp(open, CONTINENT.desert.plants, dry), wood * forest);
  if (roll > trees + rocks[1]) return null;
  const slope = Math.hypot(landHeight(land, x + 1, z) - ground, landHeight(land, x, z + 1) - ground);
  const tree = dry > 0.4 ? (pick(3) < 0.4 ? 'deadTree' : 'bush') : pick(3) >= share ? 'oak' : aboveSnow(x - land.x, z - land.z, ground) > -CONTINENT.snow.pines ? 'snowPine' : 'pine';
  const kind = roll < lerp(rocks[0], rocks[1], smoothstep(slope, 0.25, 0.6)) ? 'rock' : tree, isRock = kind === 'rock';
  if (!isRock && (roll > trees || inland < OBSTACLES[kind].shoreGap || ground < WORLD.sandHeight[0] + WORLD.sandHeight[1] || slope > 0.9)) return null;
  if (meadowAt(land, x - land.x, z - land.z, 1.08)[0] > 0) return null;
  const scale = lerp(...(isRock ? rockScale : treeScale), pick(4));
  return { kind, x, z, scale, slope, radius: OBSTACLES[kind].radius * scale, variant: Math.floor(pick(5) * OBSTACLE_VARIANTS), turn: pick(6) * Math.PI * 2, order: pick(7) };
}

// Rośliny i kamienie z kawałka (tx, tz) o boku FLORA.tile. ground(x, z): wysokość narysowanego terenu.
// Z dwóch rosnących za blisko zostaje ta z większym `order`, więc wynik nie zależy od sąsiednich kawałków.
export function growTile(tx, tz, ground) {
  const { cell, tile, gap, slopeSink } = FLORA, land = continentAt((tx + 0.5) * tile, (tz + 0.5) * tile), list = [];
  if (!land || inlandOf(land, (tx + 0.5) * tile, (tz + 0.5) * tile) < -tile) return list;
  const n = tile / cell, wide = n + 2, all = [];
  for (let b = -1; b <= n; b++) for (let a = -1; a <= n; a++) all.push(candidate(land, tx * n + a, tz * n + b));
  for (let b = 1; b <= n; b++) for (let a = 1; a <= n; a++) {
    const one = all[b * wide + a];
    if (!one) continue;
    let free = true;
    for (let k = 0; k < 9 && free; k++) {
      const other = all[(b + Math.floor(k / 3) - 1) * wide + a + (k % 3) - 1];
      free = !other || other === one || other.order < one.order || Math.hypot(other.x - one.x, other.z - one.z) >= other.radius + one.radius + gap;
    }
    if (!free) continue;
    const { kind, x, z, scale, slope, radius, variant, turn } = one, spec = OBSTACLES[kind], { stand } = spec, y = ground(x, z);
    list.push({
      kind, variant, x, z, scale, turn, radius, top: y + spec.top * scale, base: y - (spec.sink + slopeSink * Math.min(slope, 1)) * scale,
      stand: stand && { radius: stand.radius * scale, top: y + stand.height * scale, drop: stand.drop * scale },
    });
  }
  return list;
}

// ---------- kolory ----------

// Kolor ścianki terenu o środku (x, z), wysokości height i nachyleniu slope.
export function landColor(land, x, z, height, slope) {
  if (height < -1.4) return '#2f7f92';
  if (height < -0.35) return '#6f9a8c';
  if (height < 0.05) return '#c4aa7a';
  const patch = noise(x / 5 + 40, z / 5 + 40);
  const lx = x - land.x, lz = z - land.z, shoreRock = height < 14 ? cliffAt(land, lx, lz) : 0, [soil, bare] = CONTINENT.rockSlope;
  const dry = desertAt(land, lx, lz), snow = height > 40 ? aboveSnow(lx, lz, height) : -99;
  const belt = smoothstep(snow, -32, -4); // pas skał pod śniegiem
  const rocky = Math.max(shoreRock, belt, height > 12 ? cragAt(lx, lz) * 1.6 : 0) + 0.5 * (patch - 0.5);
  if (snow > 0 && slope < CONTINENT.snow.steep + 0.3 * (patch - 0.5)) return patch > 0.5 ? '#c4ced9' : '#b5c1ce';
  if (height > 0.6 && slope > lerp(bare, soil, clamp(rocky, 0, 1))) return dry > 0.5 ? (patch > 0.5 ? '#b07f52' : '#9c6d47') : patch > 0.5 ? '#7d8794' : '#6c7683';
  if (belt > 0.45 + 0.75 * soft(lx, lz, 13, 89)) return patch > 0.5 ? '#858c90' : '#777d80';
  if (shoreRock > 0.55 + 0.3 * patch && height < 2.2) return patch > 0.5 ? '#8b9097' : '#77808b';
  if (height < WORLD.sandHeight[0] + WORLD.sandHeight[1] * patch) return '#dcc48c';
  const parched = dry + 0.3 * (patch - 0.5), { dryGrass } = CONTINENT.desert;
  if (parched > 0.62) return patch > 0.6 ? '#d3aa70' : patch > 0.35 ? '#caa066' : '#bf945a';
  if (parched > 0.38) return patch > 0.5 ? '#b9a35c' : '#a99a54';
  const [wood] = forestAt(land, x, z, height);
  if (wood > 0.35 + 0.3 * patch) return patch > 0.5 ? '#43752b' : '#3b6a2a';
  if (dry > 0 && parched > dryGrass) return patch > 0.5 ? '#9c9a48' : '#8b9442';
  const pale = height / CONTINENT.highGrass + soft(x, z, 140, 61) - 0.5;
  if (pale > 0.85 + 0.3 * patch) return patch > 0.5 ? '#93984a' : '#848f43';
  if (pale > 0.35 + 0.3 * patch) return '#789c3a';
  return patch > 0.55 ? '#568d33' : '#497e2c';
}
