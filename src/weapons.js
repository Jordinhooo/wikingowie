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

// Łuk: strzała leci w stronę +X, majdan jest w zerze. Ramiona są osobno, bo przy naciąganiu się uginają, a cięciwa napina się razem z nimi.
export const BOW_STRING = { x: -0.232, y: 0.665 }; // zaczep cięciwy na końcu ramienia
const LIMB = [[0, 0.06, 0.021], [0.016, 0.17, 0.021], [0.002, 0.31, 0.019], [-0.058, 0.45, 0.016], [-0.148, 0.565, 0.013], [-0.222, 0.64, 0.011], [-0.236, 0.695, 0.01], [-0.212, 0.735, 0.008]]; // [x, y, promień]
const limbParts = (side) => [
  ...LIMB.slice(1).map(([x, y, radius], i) => {
    const [fromX, fromY, fromRadius] = LIMB[i], length = Math.hypot(x - fromX, y - fromY);
    const piece = new THREE.CylinderGeometry(radius, fromRadius, length + 0.008, 5).scale(0.85, 1, 1.35).rotateZ(-Math.atan2(x - fromX, y - fromY)).translate((x + fromX) / 2, (y + fromY) / 2, 0);
    return [side > 0 ? piece : piece.rotateX(Math.PI), i > 4 ? '#d8c9a3' : WOOD];
  }),
  [rod(0.024, 0.035, side * 0.3, 6).scale(1, 1, 1.25), LEATHER],
];
const gripParts = () => [[rod(0.023, 0.15), LEATHER], [rod(0.028, 0.016, 0.076), GOLD], [rod(0.028, 0.016, -0.076), GOLD]];
export const makeBowGrip = () => assemble(4, gripParts());
export const makeBowLimb = (side) => assemble(4, limbParts(side));
export const makeBow = () => assemble(4, [...gripParts(), ...limbParts(1), ...limbParts(-1), [rod(0.004, 2 * BOW_STRING.y, 0, 3).translate(BOW_STRING.x, 0, 0), '#d9d2bd']]);

// Dłoń łucznika zaciśnięta na czymś okrągłym o promieniu `radius`, w układzie kości dłoni: -Y w przód, +Z w górę, chwyt w FIST_GRIP.
// Dłoń z modelu to jeden klocek, przez który łuk by przechodził. side: 1 lewa, -1 prawa (odbicie).
export const FIST_GRIP = -0.04;
export function makeFist(side, radius, color) {
  const palm = FIST_GRIP + radius, R = radius + 0.0105, step = 1.06; // spód dłoni dotyka chwytu
  const parts = [box(0.074, 0.036 - palm, 0.09, 0.003, (0.036 + palm) / 2, 0), box(0.064, 0.04, 0.076, 0, 0.042, 0)];
  for (let finger = 0; finger < 4; finger++) {
    const z = 0.0345 - finger * 0.023, out = finger === 1 || finger === 2 ? 0.0015 : -0.001;
    for (let k = 0; k < 4; k++) {
      const angle = -0.4 + k * step;
      parts.push(box(0.0195, 2 * R * Math.tan(step / 2) * 1.08, 0.0205).translate(R + out, 0, 0).rotateZ(-angle).translate(0, FIST_GRIP, z));
    }
  }
  const x = -(radius + 0.024);
  parts.push(box(0.024, 0.05, 0.026, x + 0.004, -0.008, 0.026), box(0.02, 0.042, 0.022).rotateX(-0.25).translate(x, FIST_GRIP - 0.005, 0.036));
  if (side < 0) for (const part of parts) { // odbicie odwraca ścianki, więc zamieniamy kolejność wierzchołków
    part.scale(-1, 1, 1);
    const { array } = part.index;
    for (let i = 0; i < array.length; i += 3) [array[i], array[i + 1]] = [array[i + 1], array[i]];
  }
  return assemble(8, parts.map((part) => [part, color]));
}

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

export const WEAPON_MODELS = { spear: makeSpear, axe: makeAxe };

// Ruchy broni jako tor prawej dłoni. Czas t jest na skali klipu Attack: 0,35 zamach, 0,47 trafienie, 0,85 koniec.
// hand: dłoń względem klatki piersiowej (+Z przód, -X prawa strona), shaft: dokąd wskazuje grot albo ostrze,
// axis: oś obrotu ciosu (ostrze topora zwraca się w stronę ruchu), gap: odstęp lewej dłoni na trzonku,
// twist i lean: skręt i pochylenie tułowia
const pose = (t, hand, shaft, { axis = [1, 0, 0], gap = 0.22, twist = 0, lean = 0 } = {}) => ({ t, hand, shaft, axis, gap, twist, lean });

const AXE_HOLD = [[-0.08, 0.06, 0.34], [-0.3, 0.9, 0.3], { twist: -0.15 }], CHOP = [0.55, 0.8, 0.2];
// Broń niesiona w biegu. handSway i shaftSway: o tyle dłoń i drzewce wychylają się w rytm kroków (prawa ręka w przód razem z lewą nogą).
const carried = (hand, shaft, handSway, shaftSway, more) => ({ ...pose(0, hand, shaft, more), handSway, shaftSway });
const SPEAR_REST = [[-0.3, -0.1, 0.12], [0, 0.35, 0.95], {}];

// Łucznik liczy ręce od policzka i celu, a nie z toru dłoni.
// cheek: osada strzały przy policzku względem kości głowy. rest: miejsce strzały na łuku (nad dłonią, z lewej strony majdanu).
// carry: dłoń z niesionym łukiem względem klatki piersiowej, up i front: dokąd wskazuje jego górny koniec i grzbiet.
// elbow: w którą stronę wypada łokieć niosącej ręki. cant: przechylenie łuku w strzale, stałe i dodatkowe przy patrzeniu w dół.
// order: w jakiej części podnoszenia łuk się prostuje, ręka idzie do celu, a tułów staje bokiem. Dobrane tak, żeby łuk omijał ciało.
// swing: ruch ręki w rytm kroków [w przód, w górę, pochylenie łuku]. bend: ugięcie ramion łuku przy pełnym napięciu (radiany).
// letGo: dokąd cofa się prawa dłoń po puszczeniu cięciwy. quiver: miejsce i pochylenie kołczanu na klatce piersiowej.
export const BOW_POSE = {
  cheek: [-0.165, 0.1, 0.13], rest: [0.06, -0.03], carry: [0.5, -0.2, 0.22], up: [-0.08, 0.65, 0.76], front: [0.9, -0.6, 0.6], elbow: [0.9, -0.1, -0.5], cant: [0.06, 0.25],
  order: { bow: [0, 0.4], arm: [0.3, 1], body: [0, 0.5] },
  swing: [0.05, 0.012, 0.09], bend: 0.24, letGo: [-0.1, 0, -0.2],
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
    run: carried([-0.4, -0.24, 0.1], [0, 0.14, 1], [0, 0.03, 0.17], [0, 0.05, 0]),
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
    run: carried([-0.14, 0, 0.37], [-0.45, 0.8, 0.4], [0.04, 0.03, 0.06], [0.22, 0, 0.1], { twist: -0.1 }),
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
