// Modele broni robione kodem. Chwyt jest w środku układu, broń stoi pionowo: ostrze w górę, przód w +Z.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { paint, rng } from './lowpoly.js';

const IRON = '#9aa3ab', DARK_IRON = '#5f6a73', WOOD = '#6b4529', LEATHER = '#4a2f20', GOLD = '#c9952f';

const box = (w, h, d, x = 0, y = 0, z = 0) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
const rod = (radius, length, y = 0, sides = 6) => new THREE.CylinderGeometry(radius, radius, length, sides).translate(0, y, 0);

// Płaski kształt z punktów [x, y], wyciągnięty na grubość wokół z = 0.
export function slab(points, depth) {
  const shape = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
  return new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false }).translate(0, 0, -depth / 2);
}

function assemble(seed, parts) {
  const random = rng(seed);
  return mergeGeometries(parts.map(([geometry, color]) => paint(geometry, color, random)));
}

export const makeSword = () => assemble(1, [
  [slab([[-0.035, 0.1], [0.035, 0.1], [0.03, 0.78], [0, 0.9], [-0.03, 0.78]], 0.018), IRON],
  [box(0.2, 0.04, 0.05, 0, 0.09), GOLD], [rod(0.018, 0.16), LEATHER], [box(0.06, 0.05, 0.05, 0, -0.1), GOLD],
]);

export const makeSpear = () => assemble(2, [
  [rod(0.02, 2.1, 0.25), WOOD], [rod(0.03, 0.14, 1.32), DARK_IRON],
  [slab([[-0.02, 1.36], [0.02, 1.36], [0.06, 1.48], [0, 1.74], [-0.06, 1.48]], 0.022), IRON],
]);

export const makeAxe = () => assemble(3, [
  [rod(0.024, 1.35, 0.3), WOOD], [box(0.09, 0.16, 0.07, 0, 0.84), DARK_IRON],
  [slab([[0.03, 0.78], [0.2, 0.68], [0.32, 0.56], [0.37, 0.84], [0.32, 1.1], [0.2, 0.98], [0.03, 0.9]], 0.03), IRON],
  [slab([[-0.03, 0.78], [-0.14, 0.76], [-0.14, 0.92], [-0.03, 0.9]], 0.05), DARK_IRON],
]);

export const makeBow = () => assemble(4, [
  [new THREE.TorusGeometry(0.72, 0.02, 5, 14, 2.2).rotateZ(-1.1).translate(-0.72, 0, 0), WOOD],
  [rod(0.03, 0.16), LEATHER], [rod(0.004, 1.283, 0, 3).translate(-0.393, 0, 0), '#d9d2bd'],
]);

export const makeHammer = () => assemble(5, [
  [rod(0.018, 0.42, 0.13), WOOD], [box(0.09, 0.09, 0.2, 0, 0.34), DARK_IRON],
]);
