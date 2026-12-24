// Wioska: chaty ze strzechą, płoty, beczki, skrzynie i drewno. Miejsca są w VILLAGE, ścieżki maluje world.js.
// Cała wioska to jedna siatka, więc kosztuje jedno rysowanie.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { VILLAGE } from './config.js';
import { lowPolyMaterial, paint, rng, rough } from './lowpoly.js';
import { crateParts } from './smithy.js';
import { slab } from './weapons.js';
import { addSolids, heightAt, inVillage } from './world.js';

const HUT = { width: 3.6, depth: 4.4, wallTop: 2.3, slope: 1.05, overhang: 0.42, thatch: 0.24 };
const HALF_WIDTH = HUT.width / 2, HALF_DEPTH = HUT.depth / 2, RIDGE = HUT.wallTop + HALF_WIDTH * HUT.slope;
const EAVE = HALF_WIDTH + HUT.overhang, PITCH = Math.atan(HUT.slope), ROOF_HALF_LENGTH = HALF_DEPTH + HUT.overhang;
const STRAW = ['#c2a463', '#b39455', '#cbb072', '#a5874a'], TIMBER = ['#6b4629', '#5d3c23', '#77502f'], PLASTER = ['#d6c7a6', '#c9b891', '#ddd0b3', '#cdbb99'];
const STONE = '#858b8f', PLANK = ['#7a5433', '#6d4a2c', '#86603b'], IRON = '#4c545b';
const BARREL = { radius: 0.34, height: 0.92 }, LOGS = { radius: 0.16, length: 1.7, rows: [4, 3] };
const FENCE = { panel: 1.9, post: 1.12, rails: [0.42, 0.84], rail: 0.15, top: 0.95 };

const box = (w, h, d, x = 0, y = 0, z = 0) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);

// Belka od punktu a do b w płaszczyźnie ściany szczytowej, na głębokości z.
const brace = ([ax, ay], [bx, by], z, thick = 0.13) =>
  box(Math.hypot(bx - ax, by - ay), thick, thick).rotateZ(Math.atan2(by - ay, bx - ax)).translate((ax + bx) / 2, (ay + by) / 2, z);

// Chata: środek podłogi w zerze, drzwi w +Z, kalenica wzdłuż Z.
function hutParts(random, plaster) {
  const pick = (list) => list[Math.floor(random() * list.length)], parts = [], add = (geometry, color) => parts.push([geometry, color]);
  add(box(HUT.width, HUT.wallTop, HUT.depth, 0, HUT.wallTop / 2, 0), plaster);
  add(slab([[-HALF_WIDTH, HUT.wallTop], [HALF_WIDTH, HUT.wallTop], [0, RIDGE]], HUT.depth), plaster);

  const stone = (x, z) => add(rough(new THREE.IcosahedronGeometry(0.21, 0).scale(1 + random() * 0.4, 0.9, 1), 0.03, random).rotateY(random() * 6).translate(x, 0.08, z), STONE);
  for (let x = -HALF_WIDTH; x <= HALF_WIDTH + 0.01; x += 0.36) { stone(x, -HALF_DEPTH); if (Math.abs(x) > 0.6) stone(x, HALF_DEPTH); }
  for (let z = -HALF_DEPTH + 0.36; z < HALF_DEPTH; z += 0.36) { stone(-HALF_WIDTH, z); stone(HALF_WIDTH, z); }

  for (const x of [-HALF_WIDTH, HALF_WIDTH]) {
    for (const z of [-HALF_DEPTH, 0, HALF_DEPTH]) add(box(0.18, HUT.wallTop, 0.18, x, HUT.wallTop / 2, z), pick(TIMBER));
    add(box(0.16, 0.16, HUT.depth, x, HUT.wallTop - 0.06, 0), pick(TIMBER));
    // Okno z okiennicami.
    add(box(0.1, 0.62, 0.5, x, 1.35, 1.1), '#2c1d14');
    for (const side of [-1, 1]) add(box(0.14, 0.66, 0.24, x, 1.35, 1.1 + side * 0.38), pick(PLANK));
    add(box(0.18, 0.09, 1.05, x, 0.99, 1.1), pick(TIMBER));
  }
  for (const side of [-1, 1]) {
    const z = side * (HALF_DEPTH + 0.02);
    add(box(HUT.width, 0.17, 0.17, 0, HUT.wallTop - 0.08, z), pick(TIMBER));
    add(box(0.15, RIDGE - HUT.wallTop, 0.13, 0, (RIDGE + HUT.wallTop) / 2, z), pick(TIMBER));
    for (const x of [-1, 1]) {
      add(brace([x * 1.1, HUT.wallTop], [0, HUT.wallTop + 0.95], z), pick(TIMBER));
      add(brace([x * HALF_WIDTH, 1.2], [x * 0.85, HUT.wallTop], z), pick(TIMBER));
    }
  }

  // Drzwi z desek w ramie.
  const front = HALF_DEPTH + 0.05;
  for (const [i, x] of [-0.32, 0, 0.32].entries()) add(box(0.31, 1.78, 0.1, x, 0.92, front), PLANK[i]);
  for (const y of [0.45, 1.4]) add(box(0.9, 0.1, 0.05, 0, y, front + 0.06), IRON);
  add(box(0.07, 0.2, 0.07, 0.34, 0.95, front + 0.08), '#c9952f');
  for (const x of [-0.56, 0.56]) add(box(0.15, 1.95, 0.2, x, 0.97, front), pick(TIMBER));
  add(box(1.35, 0.17, 0.22, 0, 1.95, front), pick(TIMBER));
  add(rough(box(1.3, 0.14, 0.5, 0, 0.05, front + 0.25), 0.02, random), STONE);

  // Strzecha: grube, postrzępione warstwy zachodzące na siebie od okapu do kalenicy.
  const slant = Math.hypot(EAVE, EAVE * HUT.slope), rows = 4;
  for (const side of [0, Math.PI])
    for (let i = 0; i < rows; i++) {
      const row = rough(new THREE.BoxGeometry(slant / rows + 0.2, HUT.thatch, ROOF_HALF_LENGTH * 2 + (i % 2) * 0.1, 1, 1, 13), 0.075, random);
      add(row.rotateZ(0.09).translate(((i + 0.5) / rows) * slant, 0.05, 0).rotateZ(-PITCH).translate(0, RIDGE, 0).rotateY(side), STRAW[(i + (side ? 1 : 0)) % STRAW.length]);
    }
  add(rough(new THREE.CylinderGeometry(0.24, 0.24, ROOF_HALF_LENGTH * 2 + 0.12, 6, 6).rotateX(Math.PI / 2).scale(1.25, 0.8, 1), 0.03, random).translate(0, RIDGE + 0.16, 0), STRAW[3]);
  for (const z of [-1.7, -0.55, 0.55, 1.7]) add(box(0.66, 0.42, 0.07, 0, RIDGE + 0.15, z), TIMBER[1]);
  // Skrzyżowane deski szczytowe.
  const reach = 0.62;
  for (const side of [-1, 1]) for (const x of [-1, 1])
    add(brace([x * (EAVE + 0.02), RIDGE + 0.05 - (EAVE + 0.02) * HUT.slope], [-x * reach, RIDGE + 0.05 + reach * HUT.slope], side * (ROOF_HALF_LENGTH + 0.02 + (x + 1) * 0.05), 0.12), pick(TIMBER));
  return parts;
}

const barrelParts = () => {
  const { radius, height } = BARREL, half = height / 2, body = (low, high, y) => new THREE.CylinderGeometry(high, low, half, 9, 1).translate(0, y, 0);
  return [
    [body(radius * 0.8, radius * 0.96, half / 2), '#8a5d35'], [body(radius * 0.96, radius * 0.8, half * 1.5), '#8a5d35'],
    ...[[0.14, 0.88], [0.5, 1], [0.86, 0.88]].map(([y, wide]) => [new THREE.CylinderGeometry(radius * wide, radius * wide, 0.07, 9, 1).translate(0, y * height, 0), IRON]),
    [new THREE.CylinderGeometry(radius * 0.7, radius * 0.7, 0.03, 9).translate(0, height, 0), '#a5764a'],
  ];
};

function logParts(random) {
  const { radius, length, rows } = LOGS, parts = [];
  rows.forEach((count, row) => {
    for (let i = 0; i < count; i++) {
      const place = (geometry) => geometry.rotateZ(Math.PI / 2).translate((random() - 0.5) * 0.12, radius + row * radius * 1.75, (i - (count - 1) / 2) * radius * 2.02);
      parts.push([place(mergeLog(radius, length)), TIMBER[(i + row) % 3]]);
      parts.push([place(new THREE.CylinderGeometry(radius * 0.86, radius * 0.86, length + 0.02, 7)), '#c69a62']);
    }
  });
  return parts;
}
const mergeLog = (radius, length) => new THREE.CylinderGeometry(radius, radius, length, 7, 1);

export function createVillage(scene) {
  const random = rng(VILLAGE.seed), parts = [], circles = [], boxes = [], covers = [];
  // Stawia części w miejscu (x, z) wioski, obrócone o `turn`. Zwraca prostokąt kolizji o tym samym środku i obrocie.
  const put = (list, x, z, turn = 0) => {
    const at = inVillage(x, z), yaw = VILLAGE.yaw + turn, ground = heightAt(at.x, at.z);
    for (const [geometry, color] of list) parts.push(paint(geometry.rotateY(yaw).translate(at.x, ground, at.z), color, random));
    return { ...at, sin: Math.sin(yaw), cos: Math.cos(yaw), bottom: ground, ground };
  };

  VILLAGE.huts.forEach(({ x, z, turn }, i) => {
    const place = put(hutParts(random, PLASTER[i % PLASTER.length]), x, z, turn), { sin, cos, ground } = place;
    boxes.push({ ...place, halfX: HALF_WIDTH + 0.09, halfZ: HALF_DEPTH + 0.1, top: ground + HUT.wallTop });
    // Strzecha i szczyty zatrzymują kamerę, strzały i głowę przy skoku.
    covers.push((px, py, pz, margin) => {
      const dx = px - place.x, dz = pz - place.z, side = Math.abs(dx * cos - dz * sin), along = Math.abs(dx * sin + dz * cos), y = py - ground;
      if (side > EAVE + 0.1 + margin || along > ROOF_HALF_LENGTH + 0.05 + margin) return false;
      const roof = RIDGE + 0.28 - HUT.slope * side;
      if (y > roof + margin * 1.4) return false;
      return y > roof - 0.45 - margin * 1.4 || (y > HUT.wallTop - margin && side < HALF_WIDTH + margin && along < HALF_DEPTH + margin);
    });
  });

  for (const [x, z] of VILLAGE.barrels) {
    const { ground, ...at } = put(barrelParts(), x, z, random() * 6), top = ground + BARREL.height;
    circles.push({ x: at.x, z: at.z, radius: BARREL.radius, top, full: true, surface: 'wood', stand: { radius: BARREL.radius, top, drop: 0 } });
  }
  for (const { x, z, size, turn } of VILLAGE.crates) {
    const place = put(crateParts(size), x, z, turn);
    boxes.push({ ...place, halfX: size / 2, halfZ: size / 2, top: place.ground + size, stand: true, surface: 'wood' });
  }
  for (const { x, z, turn } of VILLAGE.logs) {
    const place = put(logParts(random), x, z, turn), { radius, rows, length } = LOGS;
    boxes.push({ ...place, halfX: length / 2 + 0.05, halfZ: rows[0] * radius, top: place.ground + radius * (2 + 1.75 * (rows.length - 1)), stand: true, surface: 'wood' });
  }

  // Płot: słupki co ok. 1,9 m i dwie żerdzie. Każde przęsło idzie za terenem.
  const post = (x, z) => put([[rough(box(0.15, FENCE.post + 0.25, 0.15, 0, FENCE.post / 2 - 0.12, 0), 0.02, random), TIMBER[Math.floor(random() * 3)]]], x, z, random());
  for (const line of VILLAGE.fences) {
    post(...line[0]);
    for (let k = 1; k < line.length; k++) {
      const [ax, az] = line[k - 1], [bx, bz] = line[k], length = Math.hypot(bx - ax, bz - az), count = Math.max(1, Math.round(length / FENCE.panel));
      const turn = Math.atan2(az - bz, bx - ax), wide = length / count, at = (i) => [ax + ((bx - ax) * i) / count, az + ((bz - az) * i) / count];
      for (let i = 0; i < count; i++) {
        const [from, to] = [at(i), at(i + 1)], [low, high] = [from, to].map((p) => { const w = inVillage(...p); return heightAt(w.x, w.z); });
        const mid = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2], w = inVillage(...mid), middle = heightAt(w.x, w.z), rise = high - low;
        const rails = FENCE.rails.map((y) => [
          box(wide + 0.12, FENCE.rail, 0.07).rotateZ(Math.atan2(rise, wide) + (random() - 0.5) * 0.05).translate(0, y + (low + high) / 2 - middle, 0.02), PLANK[Math.floor(random() * 3)]]);
        const place = put(rails, ...mid, turn);
        post(...to);
        boxes.push({
          ...place, halfX: wide / 2 + 0.07, halfZ: 0.09, bottom: Math.min(low, high), top: (low + high) / 2 + FENCE.top, stand: true, surface: 'wood',
          // Przez szpary przelatują strzały i widzi kamera.
          solidAt: (x, y) => Math.abs(x) > wide / 2 - 0.08 || FENCE.rails.some((r) => Math.abs(y - r - (low + high) / 2 - (rise * x) / wide) < FENCE.rail / 2 + 0.02),
        });
      }
    }
  }

  const mesh = new THREE.Mesh(mergeGeometries(parts), lowPolyMaterial());
  mesh.castShadow = mesh.receiveShadow = true;
  scene.add(mesh);
  addSolids({ circles, boxes, covers });
  return mesh;
}
