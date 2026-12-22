// Własna postać: klawisze, mysz, ruch z kolizjami, miejsce startu i kamera zza pleców.
import * as THREE from 'three';
import { CAMERA, PLAYER, SPAWN } from './config.js';
import { clearDistance, heightAt, moveWithCollisions, shorePoint } from './world.js';

const { clamp, damp } = THREE.MathUtils;
const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const round2 = (v) => Math.round(v * 100) / 100;
const MOVE_KEYS = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ShiftLeft', 'ShiftRight'];
const MAX_MOUSE_JUMP = 400; // większe skoki to błąd przeglądarki przy łapaniu myszy

// Miejsce na brzegu najdalej od innych graczy, a gdy nikogo nie ma, losowe.
export function pickSpawn(others) {
  const first = Math.floor(Math.random() * SPAWN.points);
  let best = null, bestGap = -1;
  for (let i = 0; i < SPAWN.points; i++) {
    const point = shorePoint(((first + i) / SPAWN.points) * Math.PI * 2, SPAWN.inland);
    const gap = Math.min(...others.map((o) => Math.hypot(o.x - point.x, o.z - point.z)));
    if (gap > bestGap) [best, bestGap] = [point, gap];
  }
  return best;
}

// getOthers(): pozycje innych graczy [{ x, z }]
export function createPlayer(viking, camera, canvas, getOthers) {
  const pos = new THREE.Vector3(), vel = { x: 0, z: 0 }, view = { yaw: 0, pitch: CAMERA.startPitch };
  const keys = new Set(), target = new THREE.Vector3(), back = new THREE.Vector3();
  let bodyYaw = 0, cameraDistance = CAMERA.distance, active = false, moved = false;

  function placeAt(x, z, yaw = view.yaw) {
    pos.set(x, 0, z);
    moveWithCollisions(pos, 0, 0);
    pos.y = heightAt(pos.x, pos.z);
    vel.x = vel.z = 0;
    view.yaw = bodyYaw = yaw;
    target.set(pos.x, pos.y + CAMERA.height, pos.z);
    cameraDistance = CAMERA.distance;
  }

  function lockMouse() {
    // Zaraz po Esc przeglądarka przez chwilę odmawia ponownego złapania myszy, wystarczy kliknąć jeszcze raz.
    if (document.pointerLockElement !== canvas) canvas.requestPointerLock()?.catch?.(() => {});
  }

  addEventListener('keydown', (e) => { if (active && MOVE_KEYS.includes(e.code)) keys.add(e.code); });
  addEventListener('keyup', (e) => keys.delete(e.code));
  addEventListener('blur', () => keys.clear());
  canvas.addEventListener('click', () => { if (active) lockMouse(); });
  document.addEventListener('mousemove', (e) => {
    if (!active || document.pointerLockElement !== canvas) return;
    if (Math.abs(e.movementX) > MAX_MOUSE_JUMP || Math.abs(e.movementY) > MAX_MOUSE_JUMP) return;
    view.yaw = wrapAngle(view.yaw - e.movementX * CAMERA.sensitivity);
    view.pitch = clamp(view.pitch + e.movementY * CAMERA.sensitivity, CAMERA.minPitch, CAMERA.maxPitch);
  });

  // Każdy odsuwa tylko siebie, więc obaj gracze rozchodzą się na swoich ekranach.
  function separateFromOthers(dt) {
    const reach = 2 * PLAYER.radius;
    for (const other of getOthers()) {
      let dx = pos.x - other.x, dz = pos.z - other.z, distance = Math.hypot(dx, dz);
      if (distance >= reach) continue;
      if (distance < 0.001) { // dokładnie to samo miejsce: losowy kierunek
        const angle = Math.random() * Math.PI * 2;
        [dx, dz, distance] = [Math.sin(angle), Math.cos(angle), 1];
        pos.x += dx * 0.001;
      }
      dx /= distance;
      dz /= distance;
      const overlap = reach - Math.hypot(pos.x - other.x, pos.z - other.z), push = Math.min(overlap, PLAYER.pushSpeed * dt);
      moveWithCollisions(pos, dx * push, dz * push);
      const approach = vel.x * dx + vel.z * dz;
      if (approach < 0) {
        vel.x -= dx * approach;
        vel.z -= dz * approach;
      }
    }
  }

  function updateMovement(dt) {
    const forward = keys.has('KeyW') - keys.has('KeyS'), right = keys.has('KeyD') - keys.has('KeyA');
    const walking = keys.has('ShiftLeft') || keys.has('ShiftRight');
    const speed = (walking ? PLAYER.walkSpeed : PLAYER.runSpeed) / (Math.hypot(forward, right) || 1);
    const sin = Math.sin(view.yaw), cos = Math.cos(view.yaw);
    if (forward || right) moved = true;
    vel.x = damp(vel.x, (sin * forward - cos * right) * speed, PLAYER.acceleration, dt);
    vel.z = damp(vel.z, (cos * forward + sin * right) * speed, PLAYER.acceleration, dt);

    const fromX = pos.x, fromZ = pos.z;
    moveWithCollisions(pos, vel.x * dt, vel.z * dt);
    // Prędkość po kolizji: przy ścianie zostaje tylko ruch wzdłuż niej.
    vel.x = (pos.x - fromX) / dt;
    vel.z = (pos.z - fromZ) / dt;
    separateFromOthers(dt);
    pos.y = heightAt(pos.x, pos.z);

    bodyYaw += wrapAngle(view.yaw - bodyYaw) * (1 - Math.exp(-PLAYER.turnSpeed * dt));
    viking.root.position.copy(pos);
    viking.root.rotation.y = bodyYaw;
    viking.update(dt, Math.hypot(vel.x, vel.z), wrapAngle(Math.atan2(vel.x, vel.z) - bodyYaw));
  }

  function updateCamera(dt) {
    target.set(pos.x, damp(target.y, pos.y + CAMERA.height, 14, dt), pos.z);
    back.set(-Math.sin(view.yaw) * Math.cos(view.pitch), Math.sin(view.pitch), -Math.cos(view.yaw) * Math.cos(view.pitch));
    const free = Math.max(CAMERA.minDistance, clearDistance(target, back, CAMERA.distance));
    cameraDistance = Math.min(free, damp(cameraDistance, free, CAMERA.returnSpeed, dt));
    camera.position.copy(target).addScaledVector(back, cameraDistance);
    const ground = Math.max(0, heightAt(camera.position.x, camera.position.z));
    camera.position.y = Math.max(camera.position.y, ground + CAMERA.groundClearance);
    camera.lookAt(target);
    viking.root.visible = cameraDistance > CAMERA.hideBodyDistance;
  }

  return {
    pos, vel, view, keys, placeAt, lockMouse,
    get moved() { return moved; },
    // Nieaktywny gracz (otwarte menu) stoi, ale nadal jest na wyspie.
    setActive(value) {
      active = value;
      if (!value) keys.clear();
    },
    // Ukryta karta nie rysuje klatek, więc bez tego inni widzieliby bieg w miejscu.
    stop() {
      keys.clear();
      vel.x = vel.z = 0;
    },
    spawn(others) {
      const { x, z } = pickSpawn(others);
      placeAt(x, z, Math.atan2(-x, -z)); // przodem do środka wyspy
      view.pitch = CAMERA.startPitch;
      moved = false;
    },
    // [x, z, yaw, vx, vz, anim, hp, stamina, kills, deaths]
    snapshot: () => [
      ...[pos.x, pos.z, view.yaw, vel.x, vel.z].map(round2), 0, PLAYER.health, PLAYER.stamina, 0, 0,
    ],
    update(dt) {
      updateMovement(dt);
      updateCamera(dt);
    },
  };
}
