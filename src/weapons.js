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

// Cięciwa jest osobno, bo w dłoni się napina. Strzała leci w stronę +X łuku.
export const BOW_STRING = { x: -0.393, y: 0.64 };
export const makeBow = (withString = true) => assemble(4, [
  [new THREE.TorusGeometry(0.72, 0.02, 5, 14, 2.2).rotateZ(-1.1).translate(-0.72, 0, 0), WOOD],
  [rod(0.03, 0.16), LEATHER], ...(withString ? [[rod(0.004, 2 * BOW_STRING.y, 0, 3).translate(BOW_STRING.x, 0, 0), '#d9d2bd']] : []),
]);

// Grot w zerze, strzała leży wzdłuż Z i leci w stronę +Z.
export const makeArrow = () => assemble(6, [
  [new THREE.CylinderGeometry(0.011, 0.011, 0.72, 5).rotateX(Math.PI / 2).translate(0, 0, -0.36), '#b08a55'],
  [new THREE.ConeGeometry(0.026, 0.09, 4).rotateX(Math.PI / 2).translate(0, 0, 0.02), DARK_IRON],
  [box(0.004, 0.075, 0.13, 0, 0, -0.64), '#e4e0d4'], [box(0.075, 0.004, 0.13, 0, 0, -0.64), '#b3382e'],
]);

// Kołczan stoi pionowo, środek dna w zerze, przód (do pleców) w +Z.
export const makeQuiver = () => assemble(7, [
  [new THREE.CylinderGeometry(0.085, 0.065, 0.46, 7).translate(0, 0.23, 0), '#6d4427'],
  [new THREE.CylinderGeometry(0.092, 0.092, 0.05, 7).translate(0, 0.44, 0), GOLD], [new THREE.CylinderGeometry(0.076, 0.072, 0.04, 7).translate(0, 0.1, 0), LEATHER],
  ...[[-0.035, 0.02, 0.6], [0.03, 0.035, 0.63], [0.04, -0.03, 0.58], [-0.02, -0.04, 0.62], [0, 0, 0.66]].flatMap(([x, z, top], i) => [
    [rod(0.009, 0.3, top - 0.17, 4).translate(x, 0, z), '#b08a55'],
    [box(0.004, 0.12, 0.06, x, top - 0.07, z), '#e4e0d4'], [box(0.06, 0.12, 0.004, x, top - 0.07, z), i % 2 ? '#e4e0d4' : '#b3382e'],
  ]),
]);

export const WEAPON_MODELS = { spear: makeSpear, axe: makeAxe, bow: () => makeBow(false) };

// Ruchy broni jako tor prawej dłoni. Czas t jest na skali klipu Attack: 0,35 zamach, 0,47 trafienie, 0,85 koniec.
// hand: dłoń względem klatki piersiowej (+Z przód, -X prawa strona), shaft: dokąd wskazuje grot albo ostrze,
// axis: oś obrotu ciosu (ostrze topora zwraca się w stronę ruchu), gap: odstęp lewej dłoni na trzonku,
// twist i lean: skręt i pochylenie tułowia
const pose = (t, hand, shaft, { axis = [1, 0, 0], gap = 0.22, twist = 0, lean = 0 } = {}) => ({ t, hand, shaft, axis, gap, twist, lean });

const AXE_HOLD = [[-0.08, 0.06, 0.34], [-0.3, 0.9, 0.3], { twist: -0.15 }], CHOP = [0.55, 0.8, 0.2];
const SPEAR_REST = [[-0.3, -0.1, 0.12], [0, 0.35, 0.95], {}];

// Łucznik liczy ręce od policzka i celu, a nie z toru dłoni.
// cheek: policzek względem kości głowy. carry i up: niesiony łuk względem klatki piersiowej i jego górny koniec.
// letGo: dokąd cofa się prawa dłoń po puszczeniu cięciwy. quiver: miejsce i pochylenie kołczanu na klatce piersiowej.
export const BOW_POSE = {
  cheek: [-0.13, 0.1, 0.12], carry: [0.36, -0.16, 0.24], up: [0.05, 1, 0.22], letGo: [-0.1, 0, -0.2],
  quiver: { at: [0.1, -0.2, -0.27], turn: [0.12, 0, 0.42] },
};

export const WEAPON_MOVES = {
  bow: {
    bow: true,
    twoHanded: true,
  },
  spear: {
    twoHanded: false,
    hold: pose(0, ...SPEAR_REST),
    light: [
      pose(0, ...SPEAR_REST), pose(0.35, [-0.36, 0.02, -0.1], [0.06, 0.05, 1], { twist: -0.5, lean: -0.04 }),
      pose(0.47, [-0.17, 0.12, 0.52], [0.02, 0.02, 1], { twist: 0.45, lean: 0.14 }), pose(0.58, [-0.17, 0.12, 0.5], [0.02, 0.02, 1], { twist: 0.4, lean: 0.12 }),
      pose(0.85, ...SPEAR_REST),
    ],
    heavy: [
      pose(0, ...SPEAR_REST), pose(0.35, [-0.38, 0.12, -0.2], [0.1, -0.04, 1], { twist: -0.8, lean: -0.12 }),
      pose(0.47, [-0.12, 0.12, 0.55], [0, 0, 1], { twist: 0.65, lean: 0.32 }), pose(0.62, [-0.12, 0.12, 0.53], [0, 0, 1], { twist: 0.6, lean: 0.28 }),
      pose(0.85, ...SPEAR_REST),
    ],
  },
  axe: {
    twoHanded: true,
    hold: pose(0, ...AXE_HOLD),
    block: pose(0, [-0.25, 0.2, 0.36], [-1, 0.3, 0.05], { gap: 0.46 }),
    light: [
      pose(0, ...AXE_HOLD), pose(0.35, [-0.26, 0.36, 0.14], [-0.5, 0.5, -0.7], { axis: CHOP, twist: -0.65 }),
      pose(0.47, [-0.02, 0.05, 0.42], [-0.1, 0.02, 1], { axis: CHOP, twist: 0.25, lean: 0.12 }), pose(0.6, [0.14, -0.1, 0.34], [0.85, -0.35, 0.4], { axis: CHOP, twist: 0.6, lean: 0.16 }),
      pose(0.85, ...AXE_HOLD),
    ],
    heavy: [
      pose(0, ...AXE_HOLD), pose(0.35, [-0.04, 0.5, 0.26], [0, 0.75, -0.66], { lean: -0.2 }),
      pose(0.47, [-0.04, 0.02, 0.44], [0, -0.1, 1], { lean: 0.3 }), pose(0.62, [-0.04, -0.2, 0.38], [0, -0.55, 0.84], { lean: 0.42 }),
      pose(0.85, ...AXE_HOLD),
    ],
  },
};

export const makeHammer = () => assemble(5, [
  [rod(0.018, 0.42, 0.13), WOOD], [box(0.09, 0.09, 0.2, 0, 0.34), DARK_IRON],
]);
