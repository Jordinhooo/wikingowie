// Start gry i główna pętla.
import * as THREE from 'three';
import { CAMERA } from './config.js';
import { PLAYER_COLORS } from './lowpoly.js';
import { createPlayer } from './player.js';
import { createViking, loadVikingModel } from './viking.js';
import * as world from './world.js';

const MAX_FRAME = 0.1; // po powrocie do ukrytej karty nie nadrabiamy całej przerwy naraz
const canvas = document.querySelector('#game'), hint = document.querySelector('#hint');

async function start() {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(CAMERA.fov, 1, 0.1, 400);
  const resize = () => {
    renderer.setSize(innerWidth, innerHeight, false);
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
  };
  addEventListener('resize', resize);
  resize();

  const island = world.createWorld(scene);
  await loadVikingModel();
  const viking = createViking(PLAYER_COLORS[0].hex);
  scene.add(viking.root);
  const player = createPlayer(viking, camera, canvas);

  let time = 0;
  const step = (dt) => {
    time += dt;
    player.update(dt);
    island.update(time, player.pos, player.view.yaw);
  };

  hint.textContent = 'Kliknij, żeby zagrać. WASD: ruch, mysz: kamera, Shift: chód, Esc: uwolnij mysz';
  document.addEventListener('pointerlockchange', () => { hint.hidden = document.pointerLockElement === canvas; });

  const game = { player, viking, world, scene, camera, renderer, step, paused: false };
  if (import.meta.env.DEV) window.__game = game;

  let last = performance.now();
  renderer.setAnimationLoop((now) => {
    const dt = Math.min((now - last) / 1000, MAX_FRAME);
    last = now;
    if (!game.paused && dt > 0) step(dt);
    renderer.render(scene, camera);
  });
}

start().catch((error) => {
  console.error(error);
  hint.textContent = 'Nie udało się uruchomić gry. Odśwież stronę albo spróbuj w innej przeglądarce.';
});
