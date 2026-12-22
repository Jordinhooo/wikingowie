// Chatka kowala: bryła, żar, dym i kolizje. Liczby lokalne: środek podłogi w zerze, otwarty front w +Z.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { SMITHY } from './config.js';
import { lowPolyMaterial, paint, rng, rough } from './lowpoly.js';
import { makeAxe, makeBow, makeSpear, makeSword, slab } from './weapons.js';
import { addSolids, heightAt } from './world.js';

const HALF_WIDTH = SMITHY.width / 2, HALF_DEPTH = SMITHY.depth / 2, WALL = 0.16;
const WALL_TOP = 2.5, RIDGE = 5, EAVE = { x: 3, y: 2 };
const SLOPE = (RIDGE - EAVE.y) / EAVE.x, PITCH = Math.atan(SLOPE), ROOF_HALF_LENGTH = HALF_DEPTH + 0.5;
const ANVIL = { x: 0.2, z: 0.85 }, HEARTH = { x: 1.6, z: -1.35 };
const LOG = ['#7a5636', '#6e4c30', '#83603d'], STONE = '#858b8f', ROOF = ['#5c4634', '#665039', '#54402f'], TRIM = '#8a5a2f';

const sin = Math.sin(SMITHY.yaw), cos = Math.cos(SMITHY.yaw);
export const toWorld = (x, z) => ({ x: SMITHY.x + x * cos + z * sin, z: SMITHY.z - x * sin + z * cos });
export const anvilPlace = { ...toWorld(ANVIL.x, ANVIL.z), y: heightAt(SMITHY.x, SMITHY.z) + 0.95 };

const box = (w, h, d, x, y, z) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);

function makeShield(colors) {
  const sectors = Array.from({ length: 8 }, (_, i) => [new THREE.CylinderGeometry(0.42, 0.42, 0.05, 2, 1, false, (i * Math.PI) / 4, Math.PI / 4), colors[i % 2]]);
  return [...sectors, [new THREE.TorusGeometry(0.42, 0.03, 4, 16).rotateX(Math.PI / 2), '#59636b'], [new THREE.IcosahedronGeometry(0.11, 0).scale(1, 0.6, 1).translate(0, 0.03, 0), '#9aa3ab']]
    .map(([geometry, color]) => [geometry.rotateX(Math.PI / 2), color]); // przodem w +Z
}

// Deska szczytowa od okapu przez kalenicę, zakończona smoczą głową z otwartym pyskiem.
function makeGableBoard() {
  const length = Math.hypot(EAVE.x, RIDGE - EAVE.y) + 0.3, size = 1.35;
  const at = ([x, y]) => [length + x * size, y * size], place = (geometry) => geometry.rotateZ(PITCH).translate(-EAVE.x, EAVE.y + 0.12, 0);
  // Od podgardla przez dolną szczękę, kąt pyska, nos i czoło do rogu z tyłu głowy. Głowa jest zgięta na zewnątrz dachu.
  const dragon = [[0.34, -0.13], [0.48, -0.3], [0.64, -0.5], [0.75, -0.46], [0.63, -0.22], [0.8, -0.3], [0.97, -0.47], [1.06, -0.36], [0.93, -0.12], [0.76, 0.07], [0.6, 0.3], [0.54, 0.12], [0.34, 0.13]];
  const [eyeX, eyeY] = at([0.76, -0.1]);
  return [
    [place(slab([[-0.15, -0.09], [length, -0.1], ...dragon.map(at), [length, 0.1], [-0.15, 0.09]], 0.1)), TRIM],
    [place(box(0.08, 0.08, 0.14, eyeX, eyeY, 0)), '#e0ab2c'],
  ];
}

function buildParts() {
  const random = rng(SMITHY.seed), pick = (list) => list[Math.floor(random() * list.length)], parts = [];
  const add = (geometry, color) => parts.push(paint(geometry, color, random));
  const log = (length, radius = WALL) => rough(new THREE.CylinderGeometry(radius, radius, length, 7, 1), 0.012, random);

  add(box(SMITHY.width, 0.1, SMITHY.depth + 0.2, 0, -0.03, 0.1), '#7d6044');

  // Podmurówka z kamieni i ściany z bali zachodzących na siebie w rogach.
  const stone = (x, z) => add(rough(new THREE.IcosahedronGeometry(0.27, 0).scale(1 + random() * 0.4, 0.8, 1), 0.04, random).rotateY(random() * 6).translate(x, 0.1, z), STONE);
  for (let x = -HALF_WIDTH; x <= HALF_WIDTH + 0.01; x += 0.45) stone(x, -HALF_DEPTH);
  for (let z = -HALF_DEPTH + 0.4; z <= HALF_DEPTH + 0.01; z += 0.45) { stone(-HALF_WIDTH, z); stone(HALF_WIDTH, z); }
  for (let y = 0.28; y < WALL_TOP; y += 0.3) {
    add(log(SMITHY.width + 0.6).rotateZ(Math.PI / 2).translate(0, y, -HALF_DEPTH), pick(LOG));
    if (y < WALL_TOP - 0.3) for (const side of [-1, 1]) add(log(SMITHY.depth + 0.3).rotateX(Math.PI / 2).translate(side * HALF_WIDTH, y + 0.14, -0.15), pick(LOG));
  }
  for (const side of [-1, 1]) add(log(WALL_TOP + 0.1, 0.19).translate(side * HALF_WIDTH, WALL_TOP / 2, HALF_DEPTH), LOG[1]);
  for (let y = WALL_TOP + 0.15; y < RIDGE - 0.35; y += 0.3) {
    const length = 2 * ((RIDGE - y) / SLOPE - 0.12);
    for (const z of [-HALF_DEPTH, HALF_DEPTH]) add(log(length).rotateZ(Math.PI / 2).translate(0, y, z), pick(LOG));
  }

  // Dach z zachodzących desek.
  const slant = Math.hypot(EAVE.x, RIDGE - EAVE.y), rows = 7;
  for (const side of [-1, 1])
    for (let i = 0; i < rows; i++) {
      const along = ((i + 0.5) / rows) * slant, row = new THREE.BoxGeometry(slant / rows + 0.12, 0.07, ROOF_HALF_LENGTH * 2 + (i % 2) * 0.06);
      add(row.rotateZ(0.06).translate(along, 0.09, 0).rotateZ(-PITCH).translate(0, RIDGE, 0).rotateY(side < 0 ? Math.PI : 0), ROOF[i % 3]);
    }
  add(box(0.3, 0.12, ROOF_HALF_LENGTH * 2 + 0.1, 0, RIDGE + 0.12, 0), ROOF[2]);
  for (const z of [-ROOF_HALF_LENGTH - 0.02, ROOF_HALF_LENGTH + 0.02]) {
    for (const [geometry, color] of makeGableBoard()) add(geometry.translate(0, 0, z + 0.055), color);
    for (const [geometry, color] of makeGableBoard()) add(geometry.rotateY(Math.PI).translate(0, 0, z - 0.055), color);
  }

  // Tarcze na ścianach i nad wejściem.
  const hang = (colors, turn, x, y, z) => makeShield(colors).forEach(([geometry, color]) => add(geometry.rotateY(turn).translate(x, y, z), color));
  const outside = HALF_WIDTH + WALL + 0.05;
  hang(['#b3382e', '#e4e0d4'], Math.PI / 2, outside, 1.5, -0.9);
  hang(['#2f6f8f', '#d9a321'], Math.PI / 2, outside, 1.5, 0.6);
  hang(['#3f7d3a', '#e4e0d4'], -Math.PI / 2, -outside, 1.5, -0.9);
  hang(['#d9a321', '#2b2f36'], -Math.PI / 2, -outside, 1.5, 0.6);
  hang(['#b3382e', '#2b2f36'], 0, 0, 3.35, HALF_DEPTH + WALL + 0.05);
  hang(['#2f6f8f', '#e4e0d4'], 0, -0.6, 1.6, -HALF_DEPTH + WALL + 0.05);

  // Stojak z bronią przy lewej ścianie.
  const rackX = -HALF_WIDTH + 0.42;
  for (const z of [-1.35, 0.55]) add(box(0.1, 1.45, 0.1, rackX - 0.1, 0.72, z), LOG[1]);
  for (const y of [0.35, 1.25]) add(box(0.08, 0.09, 2.1, rackX - 0.06, y, -0.4), TRIM);
  [[makeSword, -1.05, 0.42], [makeSpear, -0.6, 0.85], [makeAxe, -0.15, 0.42], [makeBow, 0.3, 0.85]].forEach(([make, z, y]) =>
    parts.push(make().rotateY(-Math.PI / 2).rotateZ(0.1).translate(rackX + 0.08, y, z)));

  // Kowadło na pniu.
  add(rough(new THREE.CylinderGeometry(0.27, 0.3, 0.5, 8), 0.02, random).translate(ANVIL.x, 0.25, ANVIL.z), LOG[0]);
  add(box(0.34, 0.1, 0.24, ANVIL.x, 0.55, ANVIL.z), '#48525a');
  add(box(0.2, 0.13, 0.15, ANVIL.x, 0.66, ANVIL.z), '#48525a');
  add(box(0.5, 0.15, 0.22, ANVIL.x, 0.79, ANVIL.z), '#5b666f');
  add(new THREE.ConeGeometry(0.09, 0.26, 6).rotateZ(-Math.PI / 2).translate(ANVIL.x + 0.38, 0.8, ANVIL.z), '#5b666f');

  // Palenisko z kominem.
  add(rough(new THREE.BoxGeometry(1, 0.75, 0.85, 2, 2, 2), 0.03, random).translate(HEARTH.x, 0.36, HEARTH.z), STONE);
  add(rough(new THREE.BoxGeometry(1, 1.1, 0.22, 2, 2, 1), 0.03, random).translate(HEARTH.x, 1.25, HEARTH.z - 0.32), STONE);
  add(new THREE.CylinderGeometry(0.34, 0.68, 0.7, 4, 1).rotateY(Math.PI / 4).translate(HEARTH.x, 2.1, HEARTH.z), STONE);
  add(rough(new THREE.BoxGeometry(0.5, 3, 0.5, 1, 6, 1), 0.03, random).translate(HEARTH.x, 3.85, HEARTH.z), '#777d82');
  return parts;
}

function makeCoals() {
  const random = rng(SMITHY.seed + 1), parts = [];
  for (let i = 0; i < 22; i++) {
    const coal = new THREE.IcosahedronGeometry(0.07 + random() * 0.05, 0).translate(HEARTH.x + (random() - 0.5) * 0.7, 0.76 + random() * 0.07, HEARTH.z + 0.08 + (random() - 0.5) * 0.45);
    parts.push(paint(coal, i % 3 ? '#ff7a24' : '#ffc04a', random, 0.08));
  }
  return new THREE.Mesh(mergeGeometries(parts), new THREE.MeshBasicMaterial({ vertexColors: true }));
}

function makeSmoke() {
  const { puffs, life, rise, drift } = SMITHY.smoke;
  const mesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.24, 0),
    new THREE.MeshStandardMaterial({ color: '#c9ccca', flatShading: true, transparent: true, opacity: 0.45, depthWrite: false }), puffs);
  mesh.frustumCulled = false;
  const matrix = new THREE.Matrix4(), position = new THREE.Vector3(), turn = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), scale = new THREE.Vector3();
  const update = (time) => {
    for (let i = 0; i < puffs; i++) {
      const age = (time / life + i / puffs) % 1, wobble = Math.sin(i * 5 + time * 0.8) * 0.15 * age;
      position.set(HEARTH.x + drift * age * age + wobble, 5.4 + rise * age, HEARTH.z + wobble);
      mesh.setMatrixAt(i, matrix.compose(position, turn.setFromAxisAngle(up, i + time * 0.3), scale.setScalar(Math.min(1, age * 8) * (0.7 + 2 * age) * (1 - age) ** 0.6)));
    }
    mesh.instanceMatrix.needsUpdate = true;
  };
  return { mesh, update };
}

function solids(ground) {
  const block = (x, z, halfX, halfZ, top, bottom = 0) => ({ ...toWorld(x, z), halfX, halfZ, sin, cos, bottom: ground + bottom, top: ground + top });
  // Dach i szczyty nie zatrzymują gracza, ale zatrzymują kamerę.
  const cover = (px, py, pz, margin) => {
    const dx = px - SMITHY.x, dz = pz - SMITHY.z, x = Math.abs(dx * cos - dz * sin), z = Math.abs(dx * sin + dz * cos), y = py - ground;
    if (x > EAVE.x + margin || z > ROOF_HALF_LENGTH + margin) return false;
    const roof = RIDGE - SLOPE * x;
    if (y > roof - 0.1 - margin * 1.4 && y < roof + 0.25 + margin * 1.4) return true;
    return Math.abs(z - HALF_DEPTH) < WALL + margin && y > WALL_TOP - margin && y < roof;
  };
  return {
    boxes: [
      block(0, -HALF_DEPTH, HALF_WIDTH + WALL, WALL, WALL_TOP),
      block(-HALF_WIDTH, 0, WALL, HALF_DEPTH + WALL, WALL_TOP),
      block(HALF_WIDTH, 0, WALL, HALF_DEPTH + WALL, WALL_TOP),
      block(-HALF_WIDTH + 0.4, -0.4, 0.26, 1.05, 1.5),
      block(ANVIL.x + 0.08, ANVIL.z, 0.36, 0.26, 0.9),
      block(HEARTH.x, HEARTH.z, 0.5, 0.43, 5.35),
    ],
    covers: [cover],
  };
}

export function createSmithy(scene) {
  const ground = heightAt(SMITHY.x, SMITHY.z), root = new THREE.Group();
  root.position.set(SMITHY.x, ground, SMITHY.z);
  root.rotation.y = SMITHY.yaw;
  const building = new THREE.Mesh(mergeGeometries(buildParts()), lowPolyMaterial());
  building.castShadow = building.receiveShadow = true;
  const coals = makeCoals(), smoke = makeSmoke();
  const glow = new THREE.PointLight('#ff8a3c', SMITHY.glow, 5, 1.4);
  glow.position.set(HEARTH.x - 0.15, 1.2, HEARTH.z + 0.45);
  root.add(building, coals, smoke.mesh, glow);
  scene.add(root);
  addSolids(solids(ground));
  return {
    root,
    update(time) {
      const flicker = 0.85 + 0.1 * Math.sin(time * 7) + 0.05 * Math.sin(time * 17.3);
      glow.intensity = SMITHY.glow * flicker;
      coals.material.color.setScalar(flicker);
      smoke.update(time);
    },
  };
}
