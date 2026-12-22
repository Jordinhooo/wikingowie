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

// Podmienia niebieską tunikę (mesh "Body") i czerwone pola tarczy (mesh "Shield").
// Zwraca KOPIĘ geometrii, więc każdy gracz może mieć inny kolor.
export function recolor(geometry, meshName, teamHex) {
  if (meshName !== 'Body' && meshName !== 'Shield') return geometry;
  const g = geometry.clone(), src = g.attributes.color, out = new Float32Array(src.count * 3);
  new THREE.Color(teamHex).getHSL(team, SRGB);
  for (let i = 0; i < src.count; i++) {
    c.fromBufferAttribute(src, i).getHSL(hsl, SRGB);
    const h = hsl.h * 360;
    const tunic = meshName === 'Body' && h > 185 && h < 205 && hsl.s > 0.3;
    const paint = meshName === 'Shield' && (h > 345 || h < 12) && hsl.s > 0.4;
    if (tunic || paint) {
      const base = tunic ? 0.332 : 0.435; // średnia jasność oryginału, zachowuje cieniowanie ścianek
      c.setHSL(team.h, team.s, THREE.MathUtils.clamp(team.l + hsl.l - base, 0.04, 0.96), SRGB);
    }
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

export function makeRock(seed) {
  const r = rng(seed);
  return paint(rough(new THREE.IcosahedronGeometry(0.6, 1).scale(1.2, 0.7, 1).translate(0, 0.2, 0), 0.1, r), '#7d8794', r);
}
