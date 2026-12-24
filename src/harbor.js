// Przystań: pomost, po którym się chodzi, i łódź wikingów, która buja się na falach.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BOAT, PIER, VILLAGE } from './config.js';
import { lowPolyMaterial, paint, rng, rough } from './lowpoly.js';
import { makeShield } from './smithy.js';
import { slab } from './weapons.js';
import { addSolids, inVillage, waveHeight } from './world.js';

const WOOD = ['#8a6440', '#7b5736', '#96704a', '#83603d'], POST = '#5d4129', ROPE = '#c2a570';
const box = (w, h, d, x = 0, y = 0, z = 0) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);

// Pręt od a do b.
function rod(a, b, radius, sides = 5) {
  const from = new THREE.Vector3(...a), to = new THREE.Vector3(...b), way = to.clone().sub(from), length = way.length();
  return new THREE.CylinderGeometry(radius, radius, length, sides, 1)
    .applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), way.divideScalar(length))).translate(...from.add(to).multiplyScalar(0.5).toArray());
}
// Lina zwisająca między dwoma punktami.
function rope(a, b, sag) {
  const at = (t) => a.map((v, k) => v + (b[k] - v) * t - (k === 1 ? sag * 4 * t * (1 - t) : 0));
  return Array.from({ length: 6 }, (_, i) => [rod(at(i / 6), at((i + 1) / 6), 0.022, 4), ROPE]);
}

// ---------- pomost: z = 0 to jego środek, +Z w stronę morza ----------

const PIER_LENGTH = PIER.end - PIER.start, PIER_HALF = PIER_LENGTH / 2;

function pierParts(random) {
  const parts = [], add = (geometry, color) => parts.push([geometry, color]);
  const count = Math.round(PIER_LENGTH / 0.31), step = PIER_LENGTH / count;
  for (let i = 0; i < count; i++)
    add(rough(box(PIER.width + random() * 0.16, 0.09, step - 0.035), 0.008, random).rotateY((random() - 0.5) * 0.04).translate((random() - 0.5) * 0.06, PIER.top - 0.045, -PIER_HALF + (i + 0.5) * step), WOOD[Math.floor(random() * 4)]);
  for (const side of [-1, 1]) {
    add(box(0.16, 0.18, PIER_LENGTH, side * (PIER.width / 2 - 0.2), PIER.top - 0.18, 0), POST);
    for (let z = -PIER_HALF + 1.4; z < PIER_HALF - 0.6; z += 1.9) add(rough(new THREE.CylinderGeometry(0.1, 0.12, 2.3, 7), 0.012, random).translate(side * (PIER.width / 2 - 0.02), PIER.top - 1.17, z), POST);
    const [x, z] = [side * PIER.width / 2, PIER_HALF - 0.15];
    add(rough(new THREE.CylinderGeometry(0.12, 0.14, 3.1, 7), 0.015, random).translate(x, PIER.top - 0.8, z), POST);
    for (const y of [0.42, 0.5, 0.58]) add(new THREE.TorusGeometry(0.135, 0.03, 4, 8).rotateX(Math.PI / 2).translate(x, PIER.top + y, z), ROPE);
  }
  return parts;
}

// ---------- łódź: dziób w +Z, linia wody na y = 0 ----------

const HALF = 4.6, STATIONS = 14, STRAKES = 5, DECK = 0.24;
const STRAKE = ['#4f3320', '#5d3d25', '#6c482c', '#7d5535', '#8f6540'];
const halfBeam = (s) => 1.2 * (1 - Math.abs(s) ** 2.6) ** 0.75 + 0.05;
const sheer = (s) => 0.78 + 0.95 * Math.abs(s) ** 3;
const keel = (s) => -0.42 + 0.75 * Math.abs(s) ** 5;

function sheet(corners) { // czworokąt widoczny z obu stron
  const [a, b, c, d] = corners;
  return new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([a, b, c, a, c, d, a, c, b, a, d, c].flat(), 3));
}

const NECK = [[4.1, -0.1], [4.85, 0.3], [5.25, 1], [5.38, 1.75], [5.32, 2.25], [5.5, 2.2], [5.84, 1.96], [5.95, 2.08], [5.68, 2.36], [5.9, 2.36], [6.16, 2.2], [6.26, 2.36], [6.02, 2.64], [5.68, 2.9], [5.36, 3.02], [4.98, 3.3], [5.04, 2.9], [4.9, 2.5], [4.98, 1.9], [4.92, 1.35], [4.62, 1.0], [4.1, 0.8]];
const TAIL = [[-4.1, -0.1], [-4.85, 0.3], [-5.25, 1], [-5.38, 1.75], [-5.28, 2.45], [-4.95, 2.9], [-4.5, 2.92], [-4.3, 2.6], [-4.48, 2.36], [-4.68, 2.55], [-4.9, 2.4], [-4.98, 1.85], [-4.9, 1.35], [-4.62, 1.0], [-4.1, 0.8]];

function boatParts() {
  const parts = [], add = (geometry, color) => parts.push([geometry, color]);
  const rib = (s, q, side, inset = 1) => [side * halfBeam(s) * Math.sin((q * Math.PI) / 2) * inset, keel(s) + (sheer(s) - keel(s)) * (1 - Math.cos((q * Math.PI) / 2)), s * HALF];
  const deckHalf = (s) => { const c = 1 - (DECK - keel(s)) / (sheer(s) - keel(s)); return halfBeam(s) * Math.sqrt(Math.max(0, 1 - c * c)) * 0.98; };
  for (let i = 0; i < STATIONS; i++) {
    const s = (i / STATIONS) * 2 - 1, t = ((i + 1) / STATIONS) * 2 - 1;
    for (const side of [-1, 1]) {
      for (let j = 0; j < STRAKES; j++) add(sheet([rib(s, j / STRAKES, side), rib(t, j / STRAKES, side), rib(t, (j + 1) / STRAKES, side), rib(s, (j + 1) / STRAKES, side)]), STRAKE[(j + (i >> 2)) % STRAKES]);
      add(rod(rib(s, 1, side), rib(t, 1, side), 0.065), '#a0733f');
    }
    if (Math.abs(s) < 0.95 && Math.abs(t) < 0.95) add(sheet([[-deckHalf(s), DECK, s * HALF], [deckHalf(s), DECK, s * HALF], [deckHalf(t), DECK, t * HALF], [-deckHalf(t), DECK, t * HALF]]), WOOD[i % 4]);
  }
  for (const s of [-0.62, -0.38, 0.38, 0.62]) add(box(halfBeam(s) * 1.85, 0.07, 0.3, 0, 0.56, s * HALF), WOOD[1]);

  const profile = (points, depth) => slab(points, depth).rotateY(-Math.PI / 2);
  add(profile(NECK, 0.2), '#5d3d25');
  add(profile(TAIL, 0.18), '#5d3d25');
  add(box(0.27, 0.12, 0.13, 0, 2.66, 5.62), '#e0ab2c');
  for (const [z, y] of [[4.84, 2.2], [4.9, 1.75], [4.8, 1.3]]) add(profile([[z + 0.1, y + 0.2], [z - 0.24, y + 0.22], [z + 0.12, y - 0.12]], 0.1), '#b3382e');

  const colors = [['#b3382e', '#e4e0d4'], ['#2f6f8f', '#d9a321'], ['#e4e0d4', '#2b2f36'], ['#3f7d3a', '#e4e0d4']];
  for (const side of [-1, 1]) for (let i = 0; i < 7; i++) {
    const s = -0.6 + i * 0.2;
    for (const [geometry, color] of makeShield(colors[(i + (side > 0 ? 2 : 0)) % 4])) add(geometry.rotateY((side * Math.PI) / 2).translate(side * (halfBeam(s) + 0.05), sheer(s) - 0.04, s * HALF), color);
  }

  // Maszt, reja i żagiel wybrzuszony wiatrem.
  const { mast, yard, sailTop, sailBottom, brace } = BOAT;
  add(new THREE.CylinderGeometry(0.07, 0.11, mast, 7).translate(0, DECK + mast / 2, 0), '#6b4629');
  const turned = (geometry) => geometry.rotateY(brace);
  add(turned(new THREE.CylinderGeometry(0.06, 0.06, yard, 6).rotateZ(Math.PI / 2).translate(0, sailTop + 0.06, 0.14)), '#6b4629');
  const columns = 8, rows = 6, at = (i, j) => {
    const u = i / columns, v = j / rows, wide = (yard - 0.3) * (1 - 0.08 * v);
    return [(u - 0.5) * wide, sailTop + (sailBottom - sailTop) * v + 0.14 * v * Math.sin(u * Math.PI), 0.16 + 0.5 * Math.sin(u * Math.PI) * Math.sin(v * Math.PI * 0.62)];
  };
  for (let i = 0; i < columns; i++) for (let j = 0; j < rows; j++) add(turned(sheet([at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)])), i % 2 ? '#e6d6b2' : '#f0e4c8');
  const spin = ([x, y, z]) => [x * Math.cos(brace) + z * Math.sin(brace), y, -x * Math.sin(brace) + z * Math.cos(brace)];
  const top = [0, DECK + mast - 0.15, 0];
  for (const [a, b] of [[top, [0, 1.6, 4.7]], [top, [0, 1.6, -4.7]], [spin(at(0, rows)), [-0.9, 0.9, -2.4]], [spin(at(columns, rows)), [0.9, 0.9, -2.4]]]) add(rod(a, b, 0.018, 4), ROPE);
  return parts;
}

const build = (parts, random) => {
  const mesh = new THREE.Mesh(mergeGeometries(parts.map(([geometry, color]) => paint(geometry, color, random))), lowPolyMaterial());
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
};

export function createHarbor(scene) {
  const random = rng(PIER.seed), fromVillage = Math.hypot(VILLAGE.x, VILLAGE.z), middle = (PIER.start + PIER.end) / 2;
  const pierAt = inVillage(0, middle - fromVillage), pierSin = Math.sin(VILLAGE.yaw), pierCos = Math.cos(VILLAGE.yaw);
  const pier = build([...pierParts(random), ...rope([PIER.width / 2, PIER.top + 0.5, PIER_HALF - 0.15], BOAT.moorings[0], 0.25), ...rope([-PIER.width / 2, PIER.top + 0.5, PIER_HALF - 0.15], BOAT.moorings[1], 0.25)], random);
  pier.position.set(pierAt.x, 0, pierAt.z);
  pier.rotation.y = VILLAGE.yaw;

  const boatAt = inVillage(BOAT.x, BOAT.distance - fromVillage), yaw = VILLAGE.yaw + BOAT.turn, sin = Math.sin(yaw), cos = Math.cos(yaw), boat = build(boatParts(), random);
  boat.position.set(boatAt.x, 0, boatAt.z);
  boat.rotation.order = 'YXZ';
  boat.rotation.y = yaw;
  scene.add(pier, boat);

  const block = (z, halfX, halfZ, bottom, top) => ({ x: boatAt.x + z * sin, z: boatAt.z + z * cos, halfX, halfZ, sin, cos, bottom, top });
  const post = (side) => ({ x: pierAt.x + side * (PIER.width / 2) * pierCos + (PIER_HALF - 0.15) * pierSin, z: pierAt.z - side * (PIER.width / 2) * pierSin + (PIER_HALF - 0.15) * pierCos, radius: 0.14, top: PIER.top + 0.75, full: true });
  const sailYaw = yaw + BOAT.brace, belly = 0.45;
  addSolids({
    circles: [post(-1), post(1), { ...boatAt, radius: 0.11, top: DECK + BOAT.mast, full: true }],
    boxes: [
      { ...pierAt, halfX: PIER.width / 2 + 0.05, halfZ: PIER_HALF, sin: pierSin, cos: pierCos, bottom: PIER.top - 0.27, top: PIER.top, stand: true, surface: 'wood' },
      // Do łodzi się nie dochodzi, ale zatrzymuje kamerę i strzały.
      block(0, 1.2, 2.8, -0.5, 1), block(3.5, 0.75, 0.8, -0.4, 1.3), block(-3.5, 0.75, 0.8, -0.4, 1.3), block(5, 0.14, 0.5, 0, 3), block(-5, 0.14, 0.5, 0, 2.9),
      { x: boatAt.x + belly * Math.sin(sailYaw), z: boatAt.z + belly * Math.cos(sailYaw), halfX: BOAT.yard / 2 - 0.2, halfZ: 0.4, sin: Math.sin(sailYaw), cos: Math.cos(sailYaw), bottom: BOAT.sailBottom, top: BOAT.sailTop },
    ],
  });
  return {
    boat,
    update(seaTime) { // wysokość i przechyły z fal pod dziobem, rufą i burtami
      const at = (along, aside) => waveHeight(boatAt.x + along * sin + aside * cos, boatAt.z + along * cos - aside * sin, seaTime);
      const bow = at(3.5, 0), stern = at(-3.5, 0), left = at(0, 1.1), right = at(0, -1.1);
      boat.position.y = (bow + stern + left + right) / 4;
      boat.rotation.x = Math.atan2(stern - bow, 7);
      boat.rotation.z = Math.atan2(left - right, 2.2);
    },
  };
}
