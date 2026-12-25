// Wyspy, drzewa, kamienie, światło i kolizje. Linia brzegu i ściana są w coast.js, a morze w sea.js.
// Kształt mapy zależy tylko od WORLD.seed, więc każdy gracz widzi i omija to samo.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { beyondLimit, depthAt, holdInside, inlandOf, islands, nearestIsland, noise, shoreDistance, shoreRadiusAt } from './coast.js';
import { CAMERA, CONTINENT, FLORA, GROVES, LIGHT, OBSTACLES, OBSTACLE_SCALE, OBSTACLE_VARIANTS, PIER, PLAYER, SEA, SMITHY, VILLAGE, VIEW, WORLD } from './config.js';
import { continentAt, continents, growTile, landHeight, softGround } from './continent.js';
import { createFlora } from './flora.js';
import { lowPolyMaterial, makeBush, makeDeadTree, makeOak, makePine, makeRock, makeSnowPine, paint, rng } from './lowpoly.js';
import { makeWater, waveHeight, waveTop } from './sea.js';
import { createTerrain } from './terrain.js';
import './haze.js';

const { clamp, lerp, smoothstep } = THREE.MathUtils;
const [home] = islands;
export { beyondLimit, islands, shoreDistance, waveHeight, waveTop };

// ---------- kształt terenu ----------

function shapeHeight(x, z) {
  const { island, inland } = nearestIsland(x, z);
  if (inland < 0) return -depthAt(-inland);
  const nearTo = (spot, from, to) => 1 - smoothstep(Math.hypot(x - island.x - spot.x, z - island.z - spot.z), from, to);
  const gentle = Math.max(0, ...(island.beaches ?? []).map((spot) => nearTo(spot, spot.radius * 0.5, spot.radius)));
  const beach = WORLD.beachHeight * (1 - Math.exp(-inland / lerp(WORLD.beachSlope, WORLD.gentleSlope, gentle)));
  const bumps = smoothstep(0.7 * noise(x / 13, z / 13) + 0.3 * noise(x / 6 + 20, z / 6 + 20), 0.25, 0.75);
  const wild = beach + island.hills * bumps * smoothstep(inland, 4, 14) * (1 - gentle);
  if (island !== home) return wild + smoothstep(inland, 5, 20) * island.mounds.reduce((sum, m) => sum + m.height * nearTo(m, 0, m.radius), 0);
  const outsideClearing = smoothstep(Math.hypot(x, z), WORLD.clearingRadius - 3, WORLD.clearingRadius + 4);
  const outsideSmithy = smoothstep(Math.hypot(x - SMITHY.x, z - SMITHY.z), SMITHY.flatRadius, SMITHY.blendRadius);
  const outsideVillage = smoothstep(Math.hypot(x - VILLAGE.x, z - VILLAGE.z), VILLAGE.flatRadius, VILLAGE.blendRadius);
  return lerp(VILLAGE.height, lerp(WORLD.clearingHeight, wild, outsideClearing * outsideSmithy), outsideVillage);
}

// Teren to siatka trójkątów równobocznych. Punkt (i, j) leży w x = (i + j/2) * cell, z = j * ROW.
// Każda mała wyspa ma swój wycinek tej siatki, kontynenty dostają go kawałkami, a poza nimi jest równe dno.
const ROW = WORLD.cell * Math.sqrt(3) / 2;
const gridX = (i, j) => (i + j / 2) * WORLD.cell;
const patches = islands.filter((island) => !island.continent).map((island) => {
  const reach = island.radius + WORLD.terrainMargin, rows = Math.ceil(reach / ROW) + 1, cols = Math.ceil(reach / WORLD.cell + rows / 2) + 1;
  const middleJ = Math.round(island.z / ROW), middleI = Math.round(island.x / WORLD.cell - middleJ / 2);
  const patch = { island, reach, rows, cols, width: cols * 2 + 1, fromI: middleI - cols, fromJ: middleJ - rows, heights: null };
  patch.heights = Float32Array.from({ length: patch.width * (rows * 2 + 1) }, (_, n) => {
    const i = patch.fromI + (n % patch.width), j = patch.fromJ + Math.floor(n / patch.width);
    return shapeHeight(gridX(i, j), j * ROW);
  });
  return patch;
});
function gridHeight(i, j) {
  for (const { fromI, fromJ, width, rows, heights } of patches) {
    const a = i - fromI, b = j - fromJ;
    if (a >= 0 && b >= 0 && a < width && b <= rows * 2) return heights[b * width + a];
  }
  return landGrid(i, j, true);
}

// Wysokości kontynentu: kawałek siatki liczymy raz, gdy zapyta o niego ktokolwiek, także o miejsce daleko od nas.
const SIDE = CONTINENT.cellTiles, landTiles = new Map();
let lastKey = NaN, lastTile = null;
const landPoint = (i, j) => {
  const x = gridX(i, j), z = j * ROW, land = continentAt(x, z);
  return land ? Math.fround(landHeight(land, x, z)) : -WORLD.seaDepth; // zaokrąglone tak samo jak w tablicy, więc z niej i bez niej wychodzi ta sama liczba
};
// keep: czy zapamiętać cały kawałek. Rysowanie dalekich okolic potrzebuje tylko pojedynczych punktów, a wynik jest ten sam.
function landGrid(i, j, keep) {
  const a = Math.floor(i / SIDE), b = Math.floor(j / SIDE), key = a * 65536 + b;
  if (key !== lastKey) {
    let tile = landTiles.get(key);
    if (tile === undefined) {
      if (!keep) return landPoint(i, j);
      const x = gridX((a + 0.5) * SIDE, (b + 0.5) * SIDE), z = (b + 0.5) * SIDE * ROW, land = continentAt(x, z);
      const sea = continents.every((c) => Math.abs(x - c.x) > c.reachX + SIDE * WORLD.cell * 2 || Math.abs(z - c.z) > c.reachZ + SIDE * WORLD.cell * 2) || (land && inlandOf(land, x, z) < -SIDE * WORLD.cell * 2);
      tile = sea ? null : Float32Array.from({ length: SIDE * SIDE }, (_, n) => landPoint(a * SIDE + (n % SIDE), b * SIDE + Math.floor(n / SIDE)));
      landTiles.set(key, tile);
    }
    [lastKey, lastTile] = [key, tile];
  }
  return lastTile ? lastTile[(j - b * SIDE) * SIDE + i - a * SIDE] : -WORLD.seaDepth;
}

const SMOOTH_POINTS = [0.5, 1].flatMap((share, ring) => Array.from({ length: 6 }, (_, i) => {
  const angle = ((i + ring / 2) / 6) * Math.PI * 2;
  return [Math.sin(angle) * share * WORLD.smoothRadius, Math.cos(angle) * share * WORLD.smoothRadius];
}));

// Wysokość dokładnie na narysowanym trójkącie, więc stopy nie wiszą i nie zapadają się.
export const heightAt = (x, z) => onTriangle(gridHeight, x, z);
function onTriangle(point, x, z) {
  const v = z / ROW, u = x / WORLD.cell - v / 2;
  const i = Math.floor(u), j = Math.floor(v), fu = u - i, fv = v - j;
  const right = point(i + 1, j), below = point(i, j + 1);
  if (fu + fv <= 1) {
    const near = point(i, j);
    return near + fu * (right - near) + fv * (below - near);
  }
  const far = point(i + 1, j + 1);
  return far + (1 - fu) * (below - far) + (1 - fv) * (right - far);
}

// Wysokość terenu bez ostrych krawędzi trójkątów, tylko do rysowania postaci i kamery: bieg po nich nie szarpie.
export function smoothHeightAt(x, z) {
  let sum = heightAt(x, z);
  for (const [dx, dz] of SMOOTH_POINTS) sum += heightAt(x + dx, z + dz);
  return sum / (SMOOTH_POINTS.length + 1);
}

// ---------- wioska: miejsca i ścieżki ----------

const villageSin = Math.sin(VILLAGE.yaw), villageCos = Math.cos(VILLAGE.yaw);
export const inVillage = (x, z) => ({ x: VILLAGE.x + x * villageCos + z * villageSin, z: VILLAGE.z - x * villageSin + z * villageCos });

const pathPieces = VILLAGE.paths.flatMap((line) => line.slice(1).map((end, i) => [inVillage(...line[i]), inVillage(...end)]));
const toCenter = Math.hypot(VILLAGE.x, VILLAGE.z);
const pierPiece = [inVillage(0, PIER.start - toCenter), inVillage(0, PIER.end - toCenter)];

function distanceTo([a, b], x, z) {
  const dx = b.x - a.x, dz = b.z - a.z, t = clamp(((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz), 0, 1);
  return Math.hypot(x - a.x - dx * t, z - a.z - dz * t);
}

// Metry do krawędzi ścieżki, ujemne na ścieżce. Krawędź jest lekko nierówna.
function pathEdge(x, z) {
  let nearest = Infinity;
  for (const piece of pathPieces) nearest = Math.min(nearest, distanceTo(piece, x, z));
  return nearest - VILLAGE.pathHalf - 0.5 * (noise(x / 1.7 + 9, z / 1.7 + 9) - 0.5);
}

// Czy miejsce jest zajęte przez polanę, chatkę kowala, wioskę, ścieżkę albo pomost.
function reserved(x, z, radius) {
  return Math.hypot(x, z) < WORLD.clearingRadius + radius
    || Math.hypot(x - SMITHY.x, z - SMITHY.z) < SMITHY.treeRadius + radius
    || Math.hypot(x - VILLAGE.x, z - VILLAGE.z) < VILLAGE.treeRadius + radius
    || pathEdge(x, z) < VILLAGE.pathGap + radius || distanceTo(pierPiece, x, z) < PIER.width / 2 + WORLD.minGap + radius;
}

// Do tej wysokości leży piasek.
const sandLimit = (x, z) => WORLD.sandHeight[0] + WORLD.sandHeight[1] * noise(x / 5 + 40, z / 5 + 40);

// ---------- drzewa i kamienie ----------

// Drzewa i kamienie małych wysp: { kind, variant, x, z, scale, turn, radius, top, island }. Te z kontynentu daje floraTile().
export const obstacles = placeObstacles();

function placeObstacles() {
  const random = rng(WORLD.seed + 1), placed = [];
  const add = (kind, variant, x, z, scale, turn) => {
    const spec = OBSTACLES[kind], ground = heightAt(x, z), { stand } = spec;
    placed.push({
      kind, variant, x, z, scale, turn, island: islands.indexOf(nearestIsland(x, z).island), radius: spec.radius * scale, top: ground + spec.top * scale,
      stand: stand && { radius: stand.radius * scale, top: ground + stand.height * scale, drop: stand.drop * scale },
    });
  };
  const crowded = (x, z, radius, gap) => placed.some((o) => Math.hypot(o.x - x, o.z - z) < o.radius + radius + gap);

  VILLAGE.rocks.forEach(([x, z, scale], i) => { const at = inVillage(x, z); add('rock', i % OBSTACLE_VARIANTS, at.x, at.z, scale, i * 2); });
  for (const [kind, spec] of Object.entries(OBSTACLES)) {
    let left = spec.count;
    for (let tries = 0; left > 0 && tries < 20000; tries++) {
      const angle = random() * Math.PI * 2;
      const distance = Math.sqrt(random()) * (home.radius + 3);
      const scale = lerp(...OBSTACLE_SCALE, random());
      const variant = Math.floor(random() * OBSTACLE_VARIANTS);
      const turn = random() * Math.PI * 2;
      const x = Math.cos(angle) * distance, z = Math.sin(angle) * distance, radius = spec.radius * scale;
      if (distance > shoreRadiusAt(home, angle) - spec.shoreGap || reserved(x, z, radius) || crowded(x, z, radius, WORLD.minGap)) continue;
      add(kind, variant, x, z, scale, turn);
      left--;
    }
  }

  const groves = [];
  for (let tries = 0; groves.length < GROVES.count && tries < 4000; tries++) {
    const angle = random() * Math.PI * 2, distance = Math.sqrt(random()) * home.radius, x = Math.cos(angle) * distance, z = Math.sin(angle) * distance;
    if (distance > shoreRadiusAt(home, angle) - GROVES.shoreGap || reserved(x, z, 3) || groves.some((g) => Math.hypot(g.x - x, g.z - z) < GROVES.apart)) continue;
    groves.push({ x, z });
    let left = GROVES.pines;
    for (let i = 0; left > 0 && i < 300; i++) {
      const turn = random() * Math.PI * 2, away = Math.sqrt(random()) * GROVES.radius, scale = lerp(...OBSTACLE_SCALE, random()), radius = OBSTACLES.pine.radius * scale;
      const px = x + Math.cos(turn) * away, pz = z + Math.sin(turn) * away, variant = Math.floor(random() * OBSTACLE_VARIANTS);
      if (shoreDistance(px, pz) < OBSTACLES.pine.shoreGap || reserved(px, pz, radius) || crowded(px, pz, radius, GROVES.gap)) continue;
      add('pine', variant, px, pz, scale, turn);
      left--;
    }
  }

  // Pozostałe wyspy: same drzewa, najpierw kępy sosen, potem pojedyncze. Mają własne ziarno, więc nie zmieniają głównej.
  for (const island of islands) {
    if (!island.trees) continue;
    const next = rng(island.seed + 1), { groves: { count, pines, radius: wide, apart }, clearings } = island, middles = [];
    // Próbuje postawić drzewo w kole (cx, cz, reach). Zwraca, czy się udało.
    const plant = (kind, cx, cz, reach, gap) => {
      const angle = next() * Math.PI * 2, distance = Math.sqrt(next()) * reach, scale = lerp(...OBSTACLE_SCALE, next());
      const variant = Math.floor(next() * OBSTACLE_VARIANTS), turn = next() * Math.PI * 2, { shoreGap } = OBSTACLES[kind], radius = OBSTACLES[kind].radius * scale;
      const x = cx + Math.cos(angle) * distance, z = cz + Math.sin(angle) * distance;
      if (inlandOf(island, x, z) < shoreGap || heightAt(x, z) < sandLimit(x, z) || crowded(x, z, radius, gap)) return false;
      if (clearings.some((c) => Math.hypot(island.x + c.x - x, island.z + c.z - z) < c.radius + radius)) return false;
      add(kind, variant, x, z, scale, turn);
      return true;
    };
    for (let tries = 0; middles.length < count && tries < 4000; tries++) {
      const angle = next() * Math.PI * 2, distance = Math.sqrt(next()) * island.radius, x = island.x + Math.cos(angle) * distance, z = island.z + Math.sin(angle) * distance;
      if (inlandOf(island, x, z) < GROVES.shoreGap || middles.some((m) => Math.hypot(m.x - x, m.z - z) < apart)
        || clearings.some((c) => Math.hypot(island.x + c.x - x, island.z + c.z - z) < c.radius + wide * 0.7)) continue;
      middles.push({ x, z });
      for (let left = pines, i = 0; left > 0 && i < 300; i++) if (plant('pine', x, z, wide, GROVES.gap)) left--;
    }
    for (const [kind, amount] of Object.entries(island.trees))
      for (let left = amount, i = 0; left > 0 && i < 20000; i++) if (plant(kind, island.x, island.z, island.radius, WORLD.minGap)) left--;
  }
  return placed;
}

// Punkt na plaży głównej wyspy, `inland` metrów od linii wody.
export function shorePoint(angle, inland) {
  const r = shoreRadiusAt(home, angle) - inland;
  return { x: Math.cos(angle) * r, z: Math.sin(angle) * r };
}

// Po czym się chodzi: 'water', 'sand' (także ubita ścieżka) albo 'grass', zgodnie z kolorem terenu.
// Z wysokością stóp `y` także 'wood', gdy ktoś stoi na pomoście albo skrzyni.
export function surfaceAt(x, z, y) {
  const under = y === undefined ? null : supportAt(x, z, y).object;
  if (under?.surface) return under.surface;
  const height = heightAt(x, z);
  if (height < -0.03) return 'water';
  return height < sandLimit(x, z) || pathEdge(x, z) < 0 || softGround(x, z, height) ? 'sand' : 'grass';
}

// ---------- rośliny kontynentu ----------

// Rośliny z kawałka (tx, tz) o boku FLORA.tile, zapamiętane po pierwszym pytaniu. Te same dla kolizji i dla rysowania.
const floraTiles = new Map(), farPoint = (i, j) => landGrid(i, j, false);
export function floraTile(tx, tz) {
  const key = tx * 65536 + tz;
  let list = floraTiles.get(key);
  if (!list) floraTiles.set(key, list = growTile(tx, tz, (x, z) => onTriangle(farPoint, x, z)));
  return list;
}

// ---------- kolizje ----------

// Oprócz drzew i kamieni: budynki i postacie niezależne, które dopisują się same.
// circles: { x, z, radius, top, stand }, boxes: { x, z, halfX, halfZ, sin, cos, bottom, top, stand } obrócone wokół pionu.
// stand: można na tym stanąć i przejść górą. Bez tego przedmiot zatrzymuje na każdej wysokości, jak pień albo ściana.
// surface: 'wood' daje drewniany odgłos kroków. full: strzała wbija się w całe koło, a nie tylko w środek.
// solidAt(x, y): przedmiot ze szparami (płot), kamera go nie zauważa, a strzały trafiają tylko w to, co widać.
// covers: (x, y, z, margin) => boolean, czyli dachy: zatrzymują kamerę, ale nie gracza
// decks: ruchome pokłady (łódź). { surface, supportAt(x, z, y), push(pos, falling), blocksCamera(x, y, z, margin), stopsArrow(x, y, z) }
export const solids = { circles: [...obstacles], boxes: [], covers: [], decks: [] };

export function addSolids({ circles = [], boxes = [], covers = [], decks = [] }) {
  solids.decks.push(...decks);
  solids.circles.push(...circles);
  solids.boxes.push(...boxes);
  solids.covers.push(...covers);
  nearby.clear();
}

// Przedmioty w pobliżu punktu. Każde pole mapy zapamiętuje swoją krótką listę, więc nikt nie przegląda całego świata.
// Kawałek kontynentu może tu później dostać też inne kolizje, na przykład ściany domów.
const NEAR_CELL = 12, NEAR_REACH = 3.5, nearby = new Map();
let nearKey = NaN, nearList = null;
function near(x, z) {
  const a = Math.floor(x / NEAR_CELL), b = Math.floor(z / NEAR_CELL), key = a * 65536 + b;
  if (key === nearKey && nearby.size) return nearList;
  nearKey = key;
  nearList = nearby.get(key);
  if (nearList) return nearList;
  const west = a * NEAR_CELL - NEAR_REACH, north = b * NEAR_CELL - NEAR_REACH, size = NEAR_CELL + 2 * NEAR_REACH;
  const inside = (o, reach) => o.x + reach > west && o.x - reach < west + size && o.z + reach > north && o.z - reach < north + size;
  const circles = solids.circles.filter((o) => inside(o, o.radius));
  for (let tz = Math.floor(north / FLORA.tile); tz <= Math.floor((north + size) / FLORA.tile); tz++)
    for (let tx = Math.floor(west / FLORA.tile); tx <= Math.floor((west + size) / FLORA.tile); tx++) for (const o of floraTile(tx, tz)) if (inside(o, o.radius)) circles.push(o);
  nearList = { circles, boxes: solids.boxes.filter((o) => inside(o, Math.hypot(o.halfX, o.halfZ))) };
  if (nearby.size > 5000) nearby.clear();
  nearby.set(key, nearList);
  return nearList;
}

const intoBox = (b, x, z) => ({ x: (x - b.x) * b.cos - (z - b.z) * b.sin, z: (x - b.x) * b.sin + (z - b.z) * b.cos });

// Wypycha koło gracza z prostokąta najkrótszą drogą. Zwraca true, gdy się stykały.
function leaveBox(b, pos) {
  const local = intoBox(b, pos.x, pos.z), r = PLAYER.radius;
  if (Math.abs(local.x) >= b.halfX + r || Math.abs(local.z) >= b.halfZ + r) return false;
  const nearX = clamp(local.x, -b.halfX, b.halfX), nearZ = clamp(local.z, -b.halfZ, b.halfZ);
  const dx = local.x - nearX, dz = local.z - nearZ, d = Math.hypot(dx, dz);
  if (d >= r) return false;
  if (d > 0) {
    local.x = nearX + (dx / d) * r;
    local.z = nearZ + (dz / d) * r;
  } else if (b.halfX - Math.abs(local.x) < b.halfZ - Math.abs(local.z)) local.x = (Math.sign(local.x) || 1) * (b.halfX + r);
  else local.z = (Math.sign(local.z) || 1) * (b.halfZ + r);
  pos.x = b.x + local.x * b.cos + local.z * b.sin;
  pos.z = b.z - local.x * b.sin + local.z * b.cos;
  return true;
}

// Czy stopy są nad przedmiotem. `pos` bez wysokości stoi na ziemi.
const isOverBox = (b, pos) => Boolean(b.stand) && pos.y >= b.top - WORLD.stepHeight;
const isOverCircle = (o, pos) => Boolean(o.stand) && pos.y >= o.stand.top - o.stand.drop - WORLD.stepHeight;

// Na czym stoją stopy w tym miejscu: ziemia albo najwyższy przedmiot nie wyżej niż `y`.
export function supportAt(x, z, y) {
  const reach = y + WORLD.stepHeight;
  let height = heightAt(x, z), object = null;
  const offer = (top, thing) => { if (top <= reach && top > height) [height, object] = [top, thing]; };
  const { circles, boxes } = near(x, z);
  for (const o of circles) {
    if (!o.stand) continue;
    const d = Math.hypot(x - o.x, z - o.z) / o.stand.radius;
    if (d < 1) offer(o.stand.top - o.stand.drop * d * d, o);
  }
  for (const b of boxes) {
    if (!b.stand) continue;
    const local = intoBox(b, x, z), edge = WORLD.footRadius;
    if (Math.abs(local.x) < b.halfX + edge && Math.abs(local.z) < b.halfZ + edge) offer(b.top, b);
  }
  for (const deck of solids.decks) {
    const top = deck.supportAt(x, z, y);
    if (top !== null) offer(top, deck);
  }
  return { height, object };
}

// Czy ktoś stoi obok przedmiotu za blisko, na przykład tuż po spadnięciu z jego krawędzi.
export function overlapsObject(pos) {
  const free = { x: pos.x, z: pos.z }, { circles, boxes } = near(pos.x, pos.z);
  for (const b of boxes) if (b.stand && !isOverBox(b, pos)) leaveBox(b, free);
  for (const o of circles) if (o.stand && !isOverCircle(o, pos)) leaveCircle(o, free);
  for (const deck of solids.decks) deck.push(Object.assign(free, { y: pos.y }), false);
  return Math.hypot(free.x - pos.x, free.z - pos.z) > 0.01;
}

// Kto spada z krawędzi, zsuwa się z przedmiotu łagodnie zamiast odskoczyć w jednej klatce.
function slideOff(pos) {
  const { circles, boxes } = near(pos.x, pos.z);
  for (const thing of [...boxes, ...circles]) {
    if (!thing.stand) continue;
    const isBox = thing.halfX !== undefined;
    if (isBox ? isOverBox(thing, pos) : isOverCircle(thing, pos)) continue;
    const free = { x: pos.x, z: pos.z };
    if (isBox) leaveBox(thing, free);
    else leaveCircle(thing, free);
    const dx = free.x - pos.x, dz = free.z - pos.z, share = Math.min(1, WORLD.slidePush / (Math.hypot(dx, dz) || 1));
    pos.x += dx * share;
    pos.z += dz * share;
  }
}

function leaveCircle(o, pos) {
  const dx = pos.x - o.x, dz = pos.z - o.z, min = o.radius + PLAYER.radius;
  if (Math.abs(dx) >= min || Math.abs(dz) >= min) return false;
  const d = Math.hypot(dx, dz);
  if (d >= min) return false;
  pos.x = o.x + (d > 0 ? dx / d : 1) * min;
  pos.z = o.z + (d > 0 ? dz / d : 0) * min;
  return true;
}

function resolveCollisions(pos, falling) {
  if (falling) slideOff(pos);
  for (let pass = 0; pass < 12; pass++) { // w klinie między dwoma przedmiotami trzeba kilku przybliżeń
    const { circles, boxes } = near(pos.x, pos.z);
    let touched = false;
    for (const deck of solids.decks) if (deck.push(pos, falling)) touched = true; // łódź pierwsza: ściśnięty między nią a pomostem nie wejdzie w pomost
    for (const b of boxes) if (!(falling && b.stand) && !isOverBox(b, pos) && leaveBox(b, pos)) touched = true;
    for (const o of circles) if (!(falling && o.stand) && !isOverCircle(o, pos) && leaveCircle(o, pos)) touched = true;
    if (!touched) break;
  }
  holdInside(pos);
}

// Przesuwa gracza krótkimi krokami, więc szybki ruch nie przeskoczy przez pień ani ścianę. falling: czy właśnie spada albo dopiero co spadł.
export function moveWithCollisions(pos, dx, dz, falling = false) {
  const steps = Math.max(1, Math.ceil(Math.hypot(dx, dz) / WORLD.maxStep));
  for (let i = 0; i < steps; i++) {
    pos.x += dx / steps;
    pos.z += dz / steps;
    resolveCollisions(pos, falling);
  }
}

// Czy punkt leży w drzewie, kamieniu, ścianie albo dachu, z zapasem `margin`.
export function insideSolid(x, y, z, margin = 0) {
  const { circles, boxes } = near(x, z);
  for (const o of circles) if (y < o.top + margin && Math.hypot(x - o.x, z - o.z) < o.radius + margin) return true;
  for (const b of boxes) {
    if (b.solidAt || y > b.top + margin || y < b.bottom - margin) continue;
    const local = intoBox(b, x, z);
    if (Math.abs(local.x) < b.halfX + margin && Math.abs(local.z) < b.halfZ + margin) return true;
  }
  return solids.covers.some((cover) => cover(x, y, z, margin)) || solids.decks.some((deck) => deck.blocksCamera(x, y, z, margin));
}

// Widoczny kształt drzew i kamieni przy skali 1, według lowpoly.js. Strzały wbijają się w to, co widać,
// a nie w szersze koła kolizji, które trzymają gracza z dala od gałęzi.
const PINE_CONES = [[0.75, 1.5, 1.25], [1.65, 1.4, 1], [2.5, 1.3, 0.7]]; // dół, wysokość, promień
const OAK_CROWN = [[1.1, 0, 2.5, 0], [0.8, 0.75, 2.1, 0.2], [0.75, -0.65, 2.2, -0.25], [0.7, 0.1, 3.2, 0.1]]; // promień, środek
const VISIBLE = {
  pine: (x, y, z) => { const r = Math.hypot(x, z); return (y < 1.3 && r < 0.2) || PINE_CONES.some(([low, height, wide]) => y > low && r < 0.9 * wide * (1 - (y - low) / height)); },
  oak: (x, y, z) => (y < 1.9 && Math.hypot(x, z) < 0.22) || OAK_CROWN.some(([r, cx, cy, cz]) => Math.hypot(x - cx, (y - cy) / 0.85, z - cz) < 0.92 * r),
  rock: (x, y, z) => Math.hypot(x / 1.2, (y - 0.2) / 0.7, z) < 0.58,
  snowPine: (x, y, z) => VISIBLE.pine(x, y, z),
  deadTree: (x, y, z) => y < 2.5 && Math.hypot(x, z) < 0.24,
  bush: (x, y, z) => y < 0.6 && Math.hypot(x, z) < 0.5,
};
const NARROW = 0.7; // postacie niezależne: strzała tkwi w ciele, nie obok

// Czy w tym punkcie strzała już w czymś tkwi.
export function arrowBlocked(x, y, z) {
  if (y <= heightAt(x, z)) return true;
  const { circles, boxes } = near(x, z);
  for (const o of circles) {
    const dx = x - o.x, dz = z - o.z, reach = Math.hypot(dx, dz);
    if (!o.kind) {
      if (y < o.top && reach < o.radius * (o.full ? 1 : NARROW)) return true;
      continue;
    }
    if (reach > 1.7 * o.scale) continue;
    const sin = Math.sin(o.turn), cos = Math.cos(o.turn), base = o.base ?? heightAt(o.x, o.z) - OBSTACLES[o.kind].sink * o.scale;
    if (VISIBLE[o.kind]((dx * cos - dz * sin) / o.scale, (y - base) / o.scale, (dx * sin + dz * cos) / o.scale)) return true;
  }
  for (const b of boxes) {
    if (y > b.top || y < b.bottom) continue;
    const local = intoBox(b, x, z);
    if (Math.abs(local.x) < b.halfX && Math.abs(local.z) < b.halfZ && (!b.solidAt || b.solidAt(local.x, y))) return true;
  }
  return solids.covers.some((cover) => cover(x, y, z, -0.05)) || solids.decks.some((deck) => deck.stopsArrow(x, y, z));
}

// Jak daleko od punktu `from` można odsunąć kamerę w kierunku `dir`, zanim w coś wejdzie, także w ziemię i w falę z chwili `seaTime`.
export function clearDistance(from, dir, max, seaTime) {
  const step = 0.1, margin = 0.15;
  const blocked = (d) => {
    const x = from.x + dir.x * d, y = from.y + dir.y * d, z = from.z + dir.z * d;
    return y < Math.max(waveHeight(x, z, seaTime), heightAt(x, z)) + CAMERA.groundClearance || insideSolid(x, y, z, margin);
  };
  for (let d = step; d < max + step; d += step) {
    const far = Math.min(d, max);
    if (!blocked(far)) continue;
    let low = d - step, high = far; // dokładna granica, żeby kamera nie skakała co 10 cm
    for (let i = 0; i < 5; i++) if (blocked((low + high) / 2)) high = (low + high) / 2; else low = (low + high) / 2;
    return low;
  }
  return max;
}

// ---------- grafika ----------

function terrainColor(height, x, z) {
  const patch = noise(x / 5 + 40, z / 5 + 40);
  if (height < -1.4) return '#2f7f92';
  if (height < -0.35) return '#6f9a8c';
  if (height < 0.05) return '#c4aa7a';
  const path = pathEdge(x, z);
  if (path < 0) return path < -0.55 ? '#a9804f' : '#9a7244';
  if (height < sandLimit(x, z)) return '#dcc48c';
  if (Math.hypot(x, z) < WORLD.clearingRadius - 1 + patch * 2) return '#789c3a';
  return patch > 0.55 ? '#568d33' : '#497e2c';
}

function makeTerrain({ island, reach, fromI, fromJ, width, rows }) {
  const byColor = new Map(), between = (a, b) => a.map((v, k) => (v + b[k]) / 2);
  const addFace = (a, b, c, splits = 2) => {
    const points = [a, b, c], [x, y, z] = [0, 1, 2].map((k) => (points[0][k] + points[1][k] + points[2][k]) / 3);
    if (Math.hypot(x - island.x, z - island.z) > reach || (island.outline && y <= 0.01 - WORLD.seaDepth)) return; // równe dno rysuje makeSeabed()
    if (splits > 0 && y > 0 && Math.abs(pathEdge(x, z)) < (splits === 2 ? 1.4 : 0.8)) { // drobniejsze trójkąty na brzegu ścieżki, kształt terenu bez zmian
      const ab = between(a, b), bc = between(b, c), ca = between(c, a);
      for (const small of [[a, ab, ca], [ab, b, bc], [ca, bc, c], [ab, bc, ca]]) addFace(...small, splits - 1);
      return;
    }
    const color = terrainColor(y, x, z);
    if (!byColor.has(color)) byColor.set(color, []);
    byColor.get(color).push(...points.flat());
  };
  const point = (i, j) => [gridX(i, j), gridHeight(i, j), j * ROW];
  for (let j = fromJ; j < fromJ + rows * 2; j++)
    for (let i = fromI; i < fromI + width - 1; i++) {
      addFace(point(i, j), point(i, j + 1), point(i + 1, j));
      addFace(point(i + 1, j), point(i, j + 1), point(i + 1, j + 1));
    }
  const random = rng(WORLD.seed + 2);
  const parts = [...byColor].map(([color, positions]) =>
    paint(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(positions, 3)), color, random));
  const mesh = new THREE.Mesh(mergeGeometries(parts), lowPolyMaterial());
  mesh.receiveShadow = true;
  mesh.castShadow = true;
  return mesh;
}

const makeShape = { pine: makePine, oak: makeOak, rock: makeRock, snowPine: makeSnowPine, deadTree: makeDeadTree, bush: makeBush };
const treeShapes = Object.keys(OBSTACLES).map((kind, k) => Array.from({ length: OBSTACLE_VARIANTS }, (_, variant) => makeShape[kind](WORLD.seed + 100 * (k + 1) + variant)));

function makeObstacleMeshes() {
  const material = lowPolyMaterial(), meshes = [];
  const matrix = new THREE.Matrix4(), position = new THREE.Vector3(), scale = new THREE.Vector3();
  const rotation = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  Object.keys(OBSTACLES).forEach((kind, k) => {
    for (let variant = 0; variant < OBSTACLE_VARIANTS; variant++) {
      const geometry = treeShapes[k][variant];
      islands.forEach((_, island) => { // osobno dla każdej wyspy, więc tej za plecami nie rysujemy
        const list = obstacles.filter((o) => o.kind === kind && o.variant === variant && o.island === island);
        if (!list.length) return;
        const mesh = new THREE.InstancedMesh(geometry, material, list.length);
        list.forEach((o, i) => {
          position.set(o.x, heightAt(o.x, o.z) - OBSTACLES[kind].sink * o.scale, o.z);
          mesh.setMatrixAt(i, matrix.compose(position, rotation.setFromAxisAngle(up, o.turn), scale.setScalar(o.scale)));
        });
        mesh.castShadow = mesh.receiveShadow = true;
        meshes.push(mesh);
      });
    }
  });
  return meshes;
}

function makeSeabed() {
  const mesh = new THREE.Mesh(
    new THREE.CircleGeometry(SEA.horizon, 48).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: '#2f7f92', roughness: 1 }),
  );
  mesh.frustumCulled = false; // idzie za graczem, kolor jest wszędzie ten sam
  return mesh;
}

const SHADOW_HALF = LIGHT.shadowHalf, SHADOW_MAP = 2048, SHADOW_AHEAD = 9;
const SUN_OFFSET = new THREE.Vector3(-34, 46, 22);

// Czyste niebo: przejście od horyzontu do zenitu, tarcza słońca i poświata wokół niej.
function makeSky() {
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { zenith: { value: new THREE.Color(LIGHT.zenith) }, horizon: { value: new THREE.Color(LIGHT.horizon) }, sun: { value: SUN_OFFSET.clone().normalize() } },
    vertexShader: 'varying vec3 ray; void main() { ray = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `
      uniform vec3 zenith, horizon, sun; varying vec3 ray;
      void main() {
        vec3 look = normalize(ray);
        float close = max(0.0, dot(look, sun));
        vec3 color = mix(horizon, zenith, pow(clamp(look.y, 0.0, 1.0), 0.55));
        color += vec3(1.0, 0.82, 0.5) * (0.28 * pow(close, 60.0) + 0.3 * pow(close, 700.0));
        color = mix(color, vec3(1.0, 0.97, 0.86), smoothstep(0.99915, 0.99935, close));
        gl_FragColor = vec4(min(color, vec3(1.0)), 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(350, 32, 20), material);
  mesh.frustumCulled = false;
  mesh.renderOrder = -1;
  mesh.onBeforeRender = (renderer, scene, camera) => {
    mesh.position.setFromMatrixPosition(camera.matrixWorld);
    mesh.updateMatrixWorld(); // bez tego po odrodzeniu daleko stąd niebo mignęłoby na czarno
  };
  return mesh;
}

function makeSun() {
  const sun = new THREE.DirectionalLight(LIGHT.sunColor, LIGHT.sun), offset = SUN_OFFSET;
  sun.castShadow = true;
  sun.shadow.mapSize.set(SHADOW_MAP, SHADOW_MAP);
  sun.shadow.normalBias = 0.04;
  sun.shadow.bias = -0.0004;
  sun.shadow.radius = LIGHT.shadowBlur;
  Object.assign(sun.shadow.camera, {
    left: -SHADOW_HALF, right: SHADOW_HALF, top: SHADOW_HALF, bottom: -SHADOW_HALF, near: 1, far: 140,
  });
  const toLight = new THREE.Quaternion().setFromRotationMatrix(
    new THREE.Matrix4().lookAt(offset, new THREE.Vector3(), new THREE.Vector3(0, 1, 0)));
  const toWorld = toLight.clone();
  toLight.invert();
  const texel = (2 * SHADOW_HALF) / SHADOW_MAP, center = new THREE.Vector3();
  // Cień idzie za graczem skokami o cały piksel mapy cieni, dzięki temu krawędzie nie migoczą.
  const follow = (pos, yaw) => {
    center.set(pos.x + Math.sin(yaw) * SHADOW_AHEAD, 0, pos.z + Math.cos(yaw) * SHADOW_AHEAD).applyQuaternion(toLight);
    center.x = Math.round(center.x / texel) * texel;
    center.y = Math.round(center.y / texel) * texel;
    center.applyQuaternion(toWorld);
    sun.target.position.copy(center);
    sun.position.copy(center).add(offset);
  };
  return { sun, follow };
}

export function createWorld(scene) {
  scene.fog = new THREE.Fog(LIGHT.horizon, 0, 1);
  const water = makeWater(), { sun, follow } = makeSun(), seabed = makeSeabed();
  const terrain = createTerrain(scene, { gridX, row: ROW, point: farPoint }), flora = createFlora(scene, treeShapes, floraTile);
  scene.add(makeSky(), ...patches.map(makeTerrain), seabed, water.mesh, ...makeObstacleMeshes()); // drzewa małych wysp zostają na horyzoncie jako część sylwetki
  scene.add(new THREE.HemisphereLight('#d6ebff', '#8a7a52', LIGHT.sky), sun, sun.target);
  let distance = 0;
  // Odległość rysowania. Zmienia tylko grafikę u tego gracza.
  const setView = (meters) => {
    distance = clamp(meters, ...VIEW.range);
    [scene.fog.near, scene.fog.far] = [distance * VIEW.fogStart, distance];
  };
  setView(VIEW.distance);
  return {
    terrain, flora, setView,
    get view() { return distance; },
    // Wczytuje od razu wszystko wokół gracza, na przykład przed wejściem do gry.
    prepare(pos) {
      terrain.update(pos, distance, Infinity);
      flora.update(pos, distance, Infinity);
    },
    // seaTime: wspólny czas graczy, od którego zależą fale
    update(seaTime, playerPos, viewYaw) {
      water.update(seaTime, playerPos);
      follow(playerPos, viewYaw);
      seabed.position.set(playerPos.x, -WORLD.seaDepth - 0.05, playerPos.z);
      const started = performance.now(), budget = terrain.ready(playerPos) ? VIEW.budget : VIEW.hurry;
      terrain.update(playerPos, distance, budget);
      flora.update(playerPos, distance, Math.max(0.5, budget - (performance.now() - started)));
    },
  };
}
