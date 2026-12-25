// Przystań: pomost, po którym się chodzi, i miejsce, w którym na początku stoi łódź.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BOAT, PIER, VILLAGE } from './config.js';
import { lowPolyMaterial, paint, rng, rough } from './lowpoly.js';
import { addSolids, inVillage } from './world.js';

export const WOOD = ['#8a6440', '#7b5736', '#96704a', '#83603d'], ROPE = '#c2a570';
const POST = '#5d4129';
const box = (w, h, d, x = 0, y = 0, z = 0) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);

// Pręt od a do b.
export function rod(a, b, radius, sides = 5) {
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

export const build = (parts, random) => {
  const mesh = new THREE.Mesh(mergeGeometries(parts.map(([geometry, color]) => paint(geometry, color, random))), lowPolyMaterial());
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
};

// Zwraca miejsce łodzi, cumy, które widać, dopóki tam stoi, i kolizje pomostu.
export function createHarbor(scene) {
  const random = rng(PIER.seed), fromVillage = Math.hypot(VILLAGE.x, VILLAGE.z), middle = (PIER.start + PIER.end) / 2;
  const pierAt = inVillage(0, middle - fromVillage), sin = Math.sin(VILLAGE.yaw), cos = Math.cos(VILLAGE.yaw);
  const pier = build(pierParts(random), random);
  const moorings = build([1, -1].flatMap((side, i) => rope([(side * PIER.width) / 2, PIER.top + 0.5, PIER_HALF - 0.15], BOAT.moorings[i], 0.25)), random);
  pier.position.set(pierAt.x, 0, pierAt.z);
  pier.rotation.y = VILLAGE.yaw;
  pier.add(moorings);
  scene.add(pier);

  const post = (side) => ({ x: pierAt.x + side * (PIER.width / 2) * cos + (PIER_HALF - 0.15) * sin, z: pierAt.z - side * (PIER.width / 2) * sin + (PIER_HALF - 0.15) * cos, radius: 0.14, top: PIER.top + 0.75, full: true });
  const solids = {
    circles: [post(-1), post(1)],
    boxes: [{ ...pierAt, halfX: PIER.width / 2 + 0.05, halfZ: PIER_HALF, sin, cos, bottom: PIER.top - 0.27, top: PIER.top, stand: true, surface: 'wood' }],
  };
  addSolids(solids);
  return { ...inVillage(BOAT.x, BOAT.distance - fromVillage), yaw: VILLAGE.yaw + BOAT.turn, moorings, solids };
}
