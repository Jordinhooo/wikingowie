// Sprawdzone w praktyce: kolor drużyny, drzewa i kamienie w stylu viking.glb.
// Wszystkie kolory liczone w sRGB (w przestrzeni liniowej wychodzą za ciemne).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const PLAYER_COLORS = [
  { name: 'Niebieski', hex: '#2f6f8f' }, { name: 'Czerwony', hex: '#b3382e' },
  { name: 'Zielony', hex: '#3f7d3a' }, { name: 'Żółty', hex: '#d9a321' },
  { name: 'Fioletowy', hex: '#7a4bb0' }, { name: 'Pomarańczowy', hex: '#e07b2a' },
  { name: 'Czarny', hex: '#2b2f36' }, { name: 'Biały', hex: '#e4e0d4' },
];

// Włosy i broda oraz skóra. Pozycje DEFAULT_LOOK to kolory z modelu.
export const HAIR_COLORS = [
  { name: 'Rude', hex: '#a84f1c' }, { name: 'Blond', hex: '#d9b45c' }, { name: 'Brązowe', hex: '#4d2d18' },
  { name: 'Kasztanowe', hex: '#6e2517' }, { name: 'Czarne', hex: '#2a2523' }, { name: 'Siwe', hex: '#bdbdb8' },
];
export const SKIN_COLORS = [
  { name: 'Blada', hex: '#f0cdb4' }, { name: 'Jasna', hex: '#d99a6c' }, { name: 'Śniada', hex: '#b97a4c' },
  { name: 'Brązowa', hex: '#85532f' }, { name: 'Ciemna', hex: '#54341f' },
];
export const DEFAULT_LOOK = { hair: 0, skin: 1 };

const SRGB = THREE.SRGBColorSpace;
const c = new THREE.Color(), hsl = {}, team = {};

// Losowość z ziarna: to samo ziarno = ta sama mapa u każdego gracza.
export function rng(seed) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const HAIR = 1, SKIN = 2, lookParts = new WeakMap(); // geometria ciała -> { kind, lightness }

// Pas, buty i futro mają odcień włosów i skóry, więc sam kolor nie wystarcza. Model składa się z osobnych brył,
// a o każdej decydują kości, do których należy: dłonie i twarz z szyją to skóra, a z reszty głowy odpada nos, oczy i pierścień na brodzie.
export function markLook(body) {
  const { geometry, skeleton } = body, { position, color, skinIndex } = geometry.attributes, index = geometry.index, parent = new Map();
  const find = (k) => { while (parent.get(k) !== k) k = parent.get(k); return k; };
  const keys = Array.from({ length: position.count }, (_, i) => [position.getX(i), position.getY(i), position.getZ(i)].map((v) => v.toFixed(4)).join());
  for (const k of keys) parent.set(k, k);
  for (let t = 0; t < index.count; t += 3) for (const k of [1, 2]) parent.set(find(keys[index.getX(t + k)]), find(keys[index.getX(t)]));
  const solids = new Map(), kind = new Uint8Array(position.count), sum = [0, 0, 0], count = [0, 0, 0], light = [];
  keys.forEach((k, i) => {
    const id = find(k), solid = solids.get(id) ?? { vertices: [], bones: new Set(), hue: 0, saturation: 0 };
    c.fromBufferAttribute(color, i).getHSL(hsl, SRGB);
    light.push(hsl.l);
    solid.vertices.push(i);
    solid.bones.add(skeleton.bones[skinIndex.getX(i)].name);
    solid.hue += hsl.h * 360;
    solid.saturation += hsl.s;
    solids.set(id, solid);
  });
  for (const { vertices, bones, hue, saturation } of solids.values()) {
    const h = hue / vertices.length, s = saturation / vertices.length, ofHead = bones.has('head'), warm = h > 12 && h < 34;
    const hand = [...bones].every((name) => name === 'handL' || name === 'handR');
    const part = hand || (ofHead && bones.has('chest')) || (ofHead && warm && s < 0.5) ? SKIN : ofHead && warm ? HAIR : 0;
    for (const i of vertices) {
      kind[i] = part;
      sum[part] += light[i];
      count[part]++;
    }
  }
  lookParts.set(geometry, { kind, lightness: sum.map((v, i) => v / count[i]) });
}

// Podmienia niebieską tunikę (mesh "Body") i czerwone pola tarczy (mesh "Shield").
// look: { hair, skin } to numery z HAIR_COLORS i SKIN_COLORS. Bez nich zostają kolory z modelu.
// Zwraca KOPIĘ geometrii, więc każdy gracz może mieć inny kolor.
export function recolor(geometry, meshName, teamHex, look = DEFAULT_LOOK) {
  if (meshName !== 'Body' && meshName !== 'Shield') return geometry;
  const g = geometry.clone(), src = g.attributes.color, out = new Float32Array(src.count * 3);
  new THREE.Color(teamHex).getHSL(team, SRGB);
  const parts = lookParts.get(geometry), targets = [];
  if (parts && look.hair !== DEFAULT_LOOK.hair) targets[HAIR] = new THREE.Color(HAIR_COLORS[look.hair].hex).getHSL({}, SRGB);
  if (parts && look.skin !== DEFAULT_LOOK.skin) targets[SKIN] = new THREE.Color(SKIN_COLORS[look.skin].hex).getHSL({}, SRGB);
  for (let i = 0; i < src.count; i++) {
    c.fromBufferAttribute(src, i).getHSL(hsl, SRGB);
    const h = hsl.h * 360;
    const tunic = meshName === 'Body' && h > 185 && h < 205 && hsl.s > 0.3;
    const paint = meshName === 'Shield' && (h > 345 || h < 12) && hsl.s > 0.4;
    if (tunic || paint) {
      const base = tunic ? 0.332 : 0.435; // średnia jasność oryginału, zachowuje cieniowanie ścianek
      c.setHSL(team.h, team.s, THREE.MathUtils.clamp(team.l + hsl.l - base, 0.04, 0.96), SRGB);
    }
    const kind = parts?.kind[i], target = targets[kind];
    if (target) c.setHSL(target.h, target.s, THREE.MathUtils.clamp(target.l + hsl.l - parts.lightness[kind], 0.03, 0.97), SRGB);
    c.toArray(out, i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(out, 3));
  return g;
}

// Płaskie ścianki, każda z lekko innym odcieniem (tak jest zrobiony wiking).
export function paint(geo, hex, rnd, jitter = 0.035) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const n = g.attributes.position.count, col = new Float32Array(n * 3);
  new THREE.Color(hex).getHSL(hsl, SRGB);
  for (let i = 0; i < n; i += 3) {
    const l = THREE.MathUtils.clamp(hsl.l + (rnd() - 0.5) * 2 * jitter, 0, 1);
    c.setHSL(hsl.h, hsl.s, l, SRGB);
    for (let k = 0; k < 3; k++) c.toArray(col, (i + k) * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.deleteAttribute('uv');
  g.computeVertexNormals();
  return g;
}

// Nieregularny kształt bez dziur: wierzchołki w tym samym miejscu dostają to samo przesunięcie.
export function rough(geo, amount, rnd) {
  const g = geo.index ? geo.toNonIndexed() : geo, p = g.attributes.position, moved = new Map();
  for (let i = 0; i < p.count; i++) {
    const key = [p.getX(i), p.getY(i), p.getZ(i)].map((v) => Math.round(v * 1000) + 0).join();
    if (!moved.has(key)) moved.set(key, [0, 0, 0].map(() => (rnd() - 0.5) * 2 * amount));
    const d = moved.get(key);
    p.setXYZ(i, p.getX(i) + d[0], p.getY(i) + d[1], p.getZ(i) + d[2]);
  }
  return g;
}

// Wspólny materiał dla drzew, kamieni i terenu.
export const lowPolyMaterial = () =>
  new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.85, metalness: 0 });

// ok. 66 trójkątów, wysokość ok. 3,8 m, pień: promień 0,24 m
export function makePine(seed) {
  const r = rng(seed);
  const parts = [paint(rough(new THREE.CylinderGeometry(0.13, 0.24, 1.3, 6).translate(0, 0.65, 0), 0.02, r), '#5b3a26', r)];
  for (const [w, h, y] of [[1.25, 1.5, 1.5], [1.0, 1.4, 2.35], [0.7, 1.3, 3.15]])
    parts.push(paint(rough(new THREE.ConeGeometry(w, h, 7).translate(0, y, 0), 0.07, r), '#3f6b3a', r));
  return mergeGeometries(parts);
}

// ok. 344 trójkąty, wysokość ok. 3,8 m, pień: promień 0,28 m
export function makeOak(seed) {
  const r = rng(seed);
  const parts = [paint(rough(new THREE.CylinderGeometry(0.16, 0.28, 1.7, 6).translate(0, 0.85, 0), 0.03, r), '#5b3a26', r)];
  for (const [q, x, y, z] of [[1.1, 0, 2.5, 0], [0.8, 0.75, 2.1, 0.2], [0.75, -0.65, 2.2, -0.25], [0.7, 0.1, 3.2, 0.1]])
    parts.push(paint(rough(new THREE.IcosahedronGeometry(q, 1).scale(1, 0.85, 1).translate(x, y, z), 0.08, r), '#6f8f3c', r));
  return mergeGeometries(parts);
}

// Sosna z czapami śniegu na gałęziach, tego samego kształtu co zwykła.
export function makeSnowPine(seed) {
  const r = rng(seed);
  const parts = [paint(rough(new THREE.CylinderGeometry(0.13, 0.24, 1.3, 6).translate(0, 0.65, 0), 0.02, r), '#5b3a26', r)];
  for (const [w, h, y] of [[1.25, 1.5, 1.5], [1.0, 1.4, 2.35], [0.7, 1.3, 3.15]]) {
    parts.push(paint(rough(new THREE.ConeGeometry(w, h, 7).translate(0, y, 0), 0.05, r), '#4d6f5c', r));
    parts.push(paint(rough(new THREE.ConeGeometry(w * 0.74, h * 0.72, 7).translate(0, y + h * 0.2, 0), 0.04, r), '#cfdbe6', r));
  }
  return mergeGeometries(parts);
}

// Uschnięte drzewo: pochylony pień i kilka gołych konarów.
export function makeDeadTree(seed) {
  const r = rng(seed), limb = (length, wide, tilt, turn, y) => new THREE.CylinderGeometry(wide * 0.35, wide, length, 5).translate(0, length / 2, 0).rotateZ(tilt).rotateY(turn).translate(0, y, 0);
  const parts = [limb(2.5, 0.2, 0.08, r() * 6, 0)];
  for (let i = 0; i < 4; i++) parts.push(limb(0.8 + r() * 0.6, 0.08, 0.7 + r() * 0.5, (i + r() * 0.6) * 1.6, 1.1 + i * 0.33));
  return mergeGeometries(parts.map((g) => paint(rough(g, 0.02, r), '#8a7257', r)));
}

// Suchy krzew: kilka spłaszczonych kępek.
export function makeBush(seed) {
  const r = rng(seed);
  return mergeGeometries([[0.42, 0, 0], [0.32, 0.34, 0.12], [0.3, -0.26, -0.22]].map(([q, x, z]) => paint(rough(new THREE.IcosahedronGeometry(q, 0).scale(1, 0.8, 1).translate(x, q * 0.6, z), 0.08, r), '#9a8d4c', r)));
}

export function makeRock(seed) {
  const r = rng(seed);
  return paint(rough(new THREE.IcosahedronGeometry(0.6, 1).scale(1.2, 0.7, 1).translate(0, 0.2, 0), 0.1, r), '#7d8794', r);
}
