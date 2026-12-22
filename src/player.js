// Własna postać: klawisze, mysz, ruch z kolizjami i kamera zza pleców.
import * as THREE from 'three';
import { CAMERA, PLAYER } from './config.js';
import { clearDistance, heightAt, moveWithCollisions } from './world.js';

const { clamp, damp } = THREE.MathUtils;
const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const MOVE_KEYS = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ShiftLeft', 'ShiftRight'];
const MAX_MOUSE_JUMP = 400; // większe skoki to błąd przeglądarki przy łapaniu myszy

export function createPlayer(viking, camera, canvas) {
  const pos = new THREE.Vector3(), vel = { x: 0, z: 0 }, view = { yaw: 0, pitch: CAMERA.startPitch };
  const keys = new Set(), target = new THREE.Vector3(), back = new THREE.Vector3();
  let bodyYaw = 0, cameraDistance = CAMERA.distance;

  function placeAt(x, z, yaw = view.yaw) {
    pos.set(x, 0, z);
    moveWithCollisions(pos, 0, 0);
    pos.y = heightAt(pos.x, pos.z);
    vel.x = vel.z = 0;
    view.yaw = bodyYaw = yaw;
    target.set(pos.x, pos.y + CAMERA.height, pos.z);
    cameraDistance = CAMERA.distance;
  }

  addEventListener('keydown', (e) => { if (MOVE_KEYS.includes(e.code)) keys.add(e.code); });
  addEventListener('keyup', (e) => keys.delete(e.code));
  addEventListener('blur', () => keys.clear());
  canvas.addEventListener('click', () => {
    // Zaraz po Esc przeglądarka przez chwilę odmawia ponownego złapania myszy, wystarczy kliknąć jeszcze raz.
    if (document.pointerLockElement !== canvas) canvas.requestPointerLock()?.catch?.(() => {});
  });
  document.addEventListener('mousemove', (e) => {
    if (document.pointerLockElement !== canvas) return;
    if (Math.abs(e.movementX) > MAX_MOUSE_JUMP || Math.abs(e.movementY) > MAX_MOUSE_JUMP) return;
    view.yaw = wrapAngle(view.yaw - e.movementX * CAMERA.sensitivity);
    view.pitch = clamp(view.pitch + e.movementY * CAMERA.sensitivity, CAMERA.minPitch, CAMERA.maxPitch);
  });

  function updateMovement(dt) {
    const forward = keys.has('KeyW') - keys.has('KeyS'), right = keys.has('KeyD') - keys.has('KeyA');
    const walking = keys.has('ShiftLeft') || keys.has('ShiftRight');
    const speed = (walking ? PLAYER.walkSpeed : PLAYER.runSpeed) / (Math.hypot(forward, right) || 1);
    const sin = Math.sin(view.yaw), cos = Math.cos(view.yaw);
    vel.x = damp(vel.x, (sin * forward - cos * right) * speed, PLAYER.acceleration, dt);
    vel.z = damp(vel.z, (cos * forward + sin * right) * speed, PLAYER.acceleration, dt);

    const fromX = pos.x, fromZ = pos.z;
    moveWithCollisions(pos, vel.x * dt, vel.z * dt);
    pos.y = heightAt(pos.x, pos.z);
    // Prędkość po kolizji: przy ścianie zostaje tylko ruch wzdłuż niej.
    vel.x = (pos.x - fromX) / dt;
    vel.z = (pos.z - fromZ) / dt;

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

  placeAt(PLAYER.spawn.x, PLAYER.spawn.z, PLAYER.spawn.yaw);

  return {
    pos, vel, view, keys, placeAt,
    update(dt) {
      updateMovement(dt);
      updateCamera(dt);
    },
  };
}
