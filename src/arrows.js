// Strzały: lot, wbijanie się w ziemię, drzewa i ściany, trafianie graczy. Tor zależy tylko od startu,
// więc każdy gracz widzi go tak samo. Trafienia w graczy liczy wyłącznie ten, kto strzelał.
import * as THREE from 'three';
import { ARROW } from './config.js';
import { lowPolyMaterial } from './lowpoly.js';
import { makeArrow } from './weapons.js';
import { arrowBlocked } from './world.js';

const FORWARD = new THREE.Vector3(0, 0, 1);

// events: { getTargets(): żywi gracze [{ id, x, y, z }], onHit(target, arrow), onStick({ x, y, z }) }
export function createArrows(scene, events) {
  const mesh = new THREE.InstancedMesh(makeArrow(), lowPolyMaterial(), ARROW.max), list = [];
  mesh.castShadow = true;
  mesh.frustumCulled = false;
  mesh.count = 0;
  scene.add(mesh);
  const matrix = new THREE.Matrix4(), turn = new THREE.Quaternion(), size = new THREE.Vector3().setScalar(ARROW.size), direction = new THREE.Vector3();

  const touches = (p, target) =>
    Math.hypot(p.x - target.x, p.z - target.z) < ARROW.bodyRadius && p.y > target.y - 0.05 && p.y < target.y + ARROW.bodyHeight;

  // Krótkie kroki, żeby szybka strzała nie przeleciała przez dach ani cienką gałąź.
  function fly(arrow, dt, targets) {
    const { pos, vel } = arrow, steps = Math.max(1, Math.ceil((vel.length() * dt) / ARROW.step)), h = dt / steps;
    for (let i = 0; i < steps; i++) {
      pos.addScaledVector(vel, h);
      pos.y -= (ARROW.gravity * h * h) / 2;
      vel.y -= ARROW.gravity * h;
      if (arrow.mine) {
        const target = targets.find((t) => touches(pos, t));
        if (target) {
          events.onHit(target, arrow);
          return false;
        }
      }
      if (arrowBlocked(pos.x, pos.y, pos.z)) {
        arrow.stuck = true;
        arrow.age = 0;
        events.onStick(pos);
        break;
      }
    }
    return true;
  }

  return {
    list,
    // key: identyfikator wspólny dla wszystkich graczy, mine: czy to nasza strzała
    spawn({ key, x, y, z, vx, vy, vz, mine = false, number = 0 }) {
      if (list.length >= ARROW.max) list.shift();
      list.push({ key, number, mine, pos: new THREE.Vector3(x, y, z), vel: new THREE.Vector3(vx, vy, vz), stuck: false, age: 0 });
    },
    // Strzała, która kogoś trafiła, znika u wszystkich.
    remove(key) {
      const index = list.findIndex((a) => a.key === key);
      if (index >= 0) list.splice(index, 1);
    },
    update(dt) {
      const targets = list.some((a) => a.mine && !a.stuck) ? events.getTargets() : [];
      for (let i = list.length - 1; i >= 0; i--) {
        const arrow = list[i];
        arrow.age += dt;
        if (arrow.age > ARROW.life || (!arrow.stuck && !fly(arrow, dt, targets))) list.splice(i, 1);
      }
      mesh.count = list.length;
      list.forEach(({ pos, vel }, i) => mesh.setMatrixAt(i, matrix.compose(pos, turn.setFromUnitVectors(FORWARD, direction.copy(vel).normalize()), size)));
      mesh.instanceMatrix.needsUpdate = true;
    },
  };
}
