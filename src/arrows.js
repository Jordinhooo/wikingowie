// Strzały: lot, wbijanie się w wyspę i w graczy. Tor zależy tylko od startu, więc każdy gracz widzi go tak samo.
// Trafienia w graczy liczy wyłącznie ten, kto strzelał, a strzały tkwiące w ciele potwierdza trafiony.
import * as THREE from 'three';
import { ARROW } from './config.js';
import { lowPolyMaterial } from './lowpoly.js';
import { MAX_PLAYERS } from './net.js';
import { makeArrow } from './weapons.js';
import { arrowBlocked, solids } from './world.js';

const FORWARD = new THREE.Vector3(0, 0, 1);

export const touchesBody = (p, body) =>
  Math.hypot(p.x - body.x, p.z - body.z) < ARROW.bodyRadius && p.y > body.y - 0.05 && p.y < body.y + ARROW.bodyHeight;

// Przesuwa strzałę o `dt` krótkimi krokami, żeby nie przeleciała przez gracza, dach ani cienką gałąź.
// Zwraca gracza, którego dosięgła, 'world', gdy w coś się wbiła, albo null.
export function advanceArrow(pos, vel, dt, bodies) {
  const steps = Math.max(1, Math.ceil((vel.length() * dt) / ARROW.step)), h = dt / steps;
  for (let i = 0; i < steps; i++) {
    pos.addScaledVector(vel, h);
    pos.y -= (ARROW.gravity * h * h) / 2;
    vel.y -= ARROW.gravity * h;
    const body = bodies.find((b) => touchesBody(pos, b));
    if (body) return body;
    if (arrowBlocked(pos.x, pos.y, pos.z)) return 'world';
  }
  return null;
}

// events: { getBodies(): żywi gracze razem z nami [{ id, x, y, z }], vikingOf(id): postać gracza albo null,
//   onHit(target, arrow): nasza strzała kogoś dosięgła, onStick({ x, y, z }) }
export function createArrows(scene, events) {
  const capacity = ARROW.max + MAX_PLAYERS * ARROW.bodyMax;
  const mesh = new THREE.InstancedMesh(makeArrow(), lowPolyMaterial(), capacity), list = [];
  let inBodies = []; // { owner, key, spot, age, confirmed }
  mesh.castShadow = true;
  mesh.frustumCulled = false;
  mesh.count = 0;
  scene.add(mesh);
  const matrix = new THREE.Matrix4(), turn = new THREE.Quaternion(), size = new THREE.Vector3(), direction = new THREE.Vector3(), place = new THREE.Vector3();

  // Zwraca false, gdy strzała znika z lotu.
  function fly(arrow, dt, bodies) {
    if (arrow.waiting > 0 && (arrow.waiting -= dt) > 0) return true;
    const targets = arrow.waiting === null ? bodies.filter((b) => b.id !== arrow.owner) : [];
    const contact = advanceArrow(arrow.pos, arrow.vel, dt, targets);
    if (contact === 'world') {
      arrow.stuck = true;
      arrow.age = 0;
      const { x, y, z } = arrow.pos;
      arrow.ride = solids.decks.find((deck) => deck.stopsArrow(x, y, z))?.carry(arrow.pos, arrow.vel);
      events.onStick(arrow.pos);
    } else if (contact && arrow.mine) {
      events.onHit(contact, arrow);
      return false;
    } else if (contact) arrow.waiting = ARROW.waitTime; // czy to trafienie, wie tylko strzelający
    return true;
  }

  function draw() {
    let count = 0;
    for (const { pos, vel } of list)
      mesh.setMatrixAt(count++, matrix.compose(pos, turn.setFromUnitVectors(FORWARD, direction.copy(vel).normalize()), size.setScalar(ARROW.size)));
    const ready = new Map();
    for (const { owner, spot } of inBodies) {
      if (!ready.has(owner)) {
        const viking = events.vikingOf(owner);
        if (viking) viking.root.updateMatrixWorld(true);
        ready.set(owner, viking?.root.visible ? viking.bones : null);
      }
      const bone = ready.get(owner)?.[spot[0]];
      if (!bone) continue;
      matrix.compose(place.set(spot[1], spot[2], spot[3]), turn.setFromUnitVectors(FORWARD, direction.set(spot[4], spot[5], spot[6]).normalize()), size.setScalar(ARROW.bodySize));
      mesh.setMatrixAt(count++, matrix.premultiply(bone.matrixWorld));
    }
    mesh.count = count;
    mesh.instanceMatrix.needsUpdate = true;
  }

  return {
    list,
    get inBodies() { return inBodies; },
    // key: identyfikator wspólny dla wszystkich graczy, owner: kto strzelał, mine: czy to nasza strzała
    spawn({ key, owner = null, x, y, z, vx, vy, vz, mine = false, number = 0 }) {
      if (list.length >= ARROW.max) list.shift();
      list.push({ key, owner, number, mine, pos: new THREE.Vector3(x, y, z), vel: new THREE.Vector3(vx, vy, vz), stuck: false, waiting: null, age: 0 });
    },
    // Strzała, która kogoś trafiła, przestaje lecieć u wszystkich.
    remove(key) {
      const index = list.findIndex((a) => a.key === key);
      if (index >= 0) list.splice(index, 1);
    },
    // Wbija strzałę w ciało gracza `owner`. Bez potwierdzenia od trafionego zaraz znika.
    stick(owner, key, spot, confirmed, age = 0) {
      const old = inBodies.find((a) => a.key === key);
      if (old) {
        if (confirmed) Object.assign(old, { spot, confirmed });
        return;
      }
      inBodies.push({ owner, key, spot, age, confirmed });
      const own = inBodies.filter((a) => a.owner === owner);
      if (own.length > ARROW.bodyMax) inBodies.splice(inBodies.indexOf(own[0]), 1);
    },
    unstick(key) {
      inBodies = inBodies.filter((a) => a.key !== key);
    },
    clearBody(owner) {
      inBodies = inBodies.filter((a) => a.owner !== owner);
    },
    bodyList: (owner) => inBodies.filter((a) => a.owner === owner && a.confirmed).map(({ key, spot, age }) => ({ key, spot, age: Math.round(age) })),
    update(dt) {
      const bodies = list.some((a) => !a.stuck) ? events.getBodies() : [];
      for (let i = list.length - 1; i >= 0; i--) {
        const arrow = list[i];
        arrow.age += dt;
        arrow.ride?.();
        if (arrow.age > ARROW.life || (!arrow.stuck && !fly(arrow, dt, bodies))) list.splice(i, 1);
      }
      for (const arrow of inBodies) arrow.age += dt;
      inBodies = inBodies.filter((a) => a.age < (a.confirmed ? ARROW.bodyTime : ARROW.confirmTime));
      draw();
    },
  };
}
