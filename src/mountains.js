// Góry za niewidzialną ścianą: tylko dekoracja, bez kolizji. Wszystkie szczyty to jedna siatka.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { MOUNTAINS, WALL } from './config.js';
import { lowPolyMaterial, paint, rng } from './lowpoly.js';

const { lerp } = THREE.MathUtils;
const SIDES = 11, RINGS = 6;

// Dokłada trójkąty jednej góry do list według koloru.
function addPeak(faces, random, x, z, radius, height) {
  const { rock, snow, forest } = MOUNTAINS, snowLine = lerp(...MOUNTAINS.snowLine, random()), turn = random() * Math.PI * 2;
  const ridges = Array.from({ length: SIDES }, () => 0.78 + random() * 0.44);
  const top = [x + (random() - 0.5) * radius * 0.15, height, z + (random() - 0.5) * radius * 0.15];
  const rows = Array.from({ length: RINGS }, (_, k) => ridges.map((ridge, i) => {
    const t = (k + 1) / RINGS, angle = turn + ((i + (random() - 0.5) * 0.5) / SIDES) * Math.PI * 2;
    const wide = radius * t * lerp(1, ridge, Math.min(1, t * 1.4)) * (0.92 + random() * 0.16);
    const y = k === RINGS - 1 ? -3 : height * (1 - t) ** 1.2 * (0.84 + random() * 0.32);
    return [x + Math.cos(angle) * wide, y, z + Math.sin(angle) * wide];
  }));
  const face = (a, b, c) => {
    const y = (a[1] + b[1] + c[1]) / 3 / height, color = y > snowLine + (random() - 0.5) * 0.2 ? snow : y < 0.1 ? forest : rock[Math.floor(random() * rock.length)];
    if (!faces.has(color)) faces.set(color, []);
    faces.get(color).push(...a, ...b, ...c);
  };
  for (let i = 0; i < SIDES; i++) {
    const j = (i + 1) % SIDES;
    face(top, rows[0][j], rows[0][i]);
    for (let k = 0; k < RINGS - 1; k++) {
      face(rows[k][i], rows[k][j], rows[k + 1][i]);
      face(rows[k][j], rows[k + 1][j], rows[k + 1][i]);
    }
  }
}

export function createMountains(scene) {
  const random = rng(MOUNTAINS.seed), faces = new Map();
  for (const { angle, spread, peaks, distance, height } of MOUNTAINS.ranges)
    for (let i = 0; i < peaks; i++) {
      const share = peaks > 1 ? i / (peaks - 1) - 0.5 : 0, at = ((angle + share * spread + (random() - 0.5) * 5) * Math.PI) / 180;
      const far = distance + (random() - 0.5) * 36, tall = height * (1 - Math.abs(share) * 0.7) * (0.8 + random() * 0.35);
      addPeak(faces, random, WALL.x + Math.cos(at) * far, WALL.z + Math.sin(at) * far, tall * (0.7 + random() * 0.25), tall);
    }
  const parts = [...faces].map(([color, positions]) =>
    paint(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(positions, 3)), color, random));
  const mesh = new THREE.Mesh(mergeGeometries(parts), Object.assign(lowPolyMaterial(), { defines: { STANDARD: '', FAR_MOUNTAINS: '' } }));
  scene.add(mesh);
  return mesh;
}
