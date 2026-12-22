// Start gry, główna pętla oraz wejście do pokoju i wyjście z niego.
import * as THREE from 'three';
import { CAMERA, MENU_VIEW, NETWORK, SPAWN } from './config.js';
import { PLAYER_COLORS } from './lowpoly.js';
import { MAX_PLAYERS, connect } from './net.js';
import { createPlayer } from './player.js';
import { createRemotes } from './remote.js';
import { createUI, keepMessage, takeMessage } from './ui.js';
import { createViking, loadVikingModel } from './viking.js';
import * as world from './world.js';

const MAX_FRAME = 0.1; // po powrocie do ukrytej karty nie nadrabiamy całej przerwy naraz
const HELP_MS = 9000;
const LEAVE_MS = 400; // tyle najwyżej czekamy, aż inni dostaną wiadomość o wyjściu
const ROOM_FULL_WINDOW = 30000; // „pokój pełny” dotyczy tylko kogoś, kto właśnie wchodzi
const canvas = document.querySelector('#game');

async function start() {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(CAMERA.fov, 1, 0.1, 400);
  const island = world.createWorld(scene);
  await loadVikingModel();
  const viking = createViking(PLAYER_COLORS[0].hex);
  scene.add(viking.root);

  let session = null; // { room, profile, net, timer, joinedAt, settled }
  let time = 0, helpUntil = 0, unlockedAt = 0;

  const remotes = createRemotes(scene, {
    onAppear: ({ name }) => ui.toast(`${name} jest na wyspie`),
    onDisappear: ({ name }) => ui.toast(`${name} znika z wyspy`),
    onChange: () => showPlayers(),
  });
  const player = createPlayer(viking, camera, canvas, remotes.positions);
  const ui = createUI({
    onProfile({ name, color }) {
      viking.setColor(PLAYER_COLORS[color].hex);
      viking.setName(name);
    },
    onEnter: enter,
    onResume: resume,
    onLeave: () => leave(),
  });

  // ---------- pokój ----------

  function showPlayers() {
    ui.setPlayers(session?.room ?? '', session ? [session.profile, ...remotes.profiles()] : []);
  }

  function enter({ name, color, room }) {
    if (session) return;
    const current = { room, profile: { name, color }, joinedAt: performance.now(), settled: false };
    // Spóźnione wiadomości z pokoju, z którego już wyszliśmy, są pomijane.
    const live = (handler) => (...args) => { if (session === current) handler(...args); };
    session = current;
    try {
      current.net = connect(room, {
        getProfile: () => current.profile,
        onJoin: () => {},
        onProfile: live(remotes.setProfile),
        onState: live((id, data) => remotes.receive(id, data)),
        onEvent: () => {},
        onLeave: live(remotes.leave),
        onError: live(showNetworkError),
      });
    } catch (error) {
      console.error(error);
      session = null;
      return ui.showHome('Nie udało się połączyć. Sprawdź, czy przeglądarka jest aktualna, i spróbuj jeszcze raz.');
    }
    current.timer = setInterval(() => current.net.sendState(player.snapshot()), NETWORK.sendInterval);
    player.spawn([]);
    helpUntil = performance.now() + HELP_MS;
    showPlayers();
    resume();
  }

  // Trystero nadaje identyfikator gracza raz na wczytanie strony, a z tym samym identyfikatorem powrót
  // do pokoju często się nie udaje. Dlatego każde wyjście wczytuje stronę od nowa (nazwa i kod zostają).
  async function leave(message = '') {
    if (!session) return;
    const { net, timer } = session;
    session = null;
    clearInterval(timer);
    remotes.clear();
    player.setActive(false);
    if (document.pointerLockElement) document.exitPointerLock();
    keepMessage(message);
    await Promise.race([Promise.resolve(net.leave()).catch(() => {}), new Promise((done) => setTimeout(done, LEAVE_MS))]);
    location.reload();
  }

  function showNetworkError(error) {
    console.warn('Sieć:', error.code, error.message);
    if (error.code === 'room-full') {
      if (performance.now() - session.joinedAt < ROOM_FULL_WINDOW)
        leave(`Ten pokój jest pełny, mieści ${MAX_PLAYERS} graczy. Poczekaj, aż ktoś wyjdzie, albo stwórz nową grę.`);
    } else if (error.code === 'relay-failed') {
      ui.toast('Nie udało się połączyć z siecią, która szuka graczy. Sprawdź internet i wejdź do gry jeszcze raz.', true);
    } else if (error.code === 'peer-connect-failed') {
      ui.toast('Nie udało się połączyć z jednym z graczy. Odświeżcie oboje stronę (F5) i wejdźcie jeszcze raz.', true);
    }
  }

  // Na początku nie wiadomo, gdzie stoją inni. Gdy ktoś okaże się blisko, a my jeszcze stoimy, zmieniamy miejsce.
  function settleSpawn() {
    if (session.settled) return;
    const others = remotes.positions();
    if (player.moved || performance.now() - session.joinedAt > SPAWN.settleTime * 1000) session.settled = true;
    else if (others.some((o) => Math.hypot(o.x - player.pos.x, o.z - player.pos.z) < SPAWN.crowded)) {
      player.spawn(others);
      session.settled = true;
    }
  }

  // ---------- menu i mysz ----------

  function resume() {
    ui.hideMenu();
    frameMenu();
    player.setActive(true);
    player.lockMouse();
  }

  function pause() {
    player.setActive(false);
    ui.showPause();
  }

  function updateHint() {
    if (!session || ui.menuOpen) ui.setHint('');
    else if (document.pointerLockElement !== canvas) ui.setHint('Kliknij, żeby złapać mysz');
    else if (performance.now() < helpUntil) ui.setHint('WASD: ruch, mysz: kamera, Shift: chód, Esc: menu');
    else ui.setHint('');
  }

  document.addEventListener('pointerlockchange', () => {
    if (document.pointerLockElement === canvas || !session) return;
    unlockedAt = performance.now();
    pause();
  });
  addEventListener('keydown', (e) => {
    // Esc przy złapanej myszy obsługuje przeglądarka, a menu otwiera się w pointerlockchange.
    if (e.code !== 'Escape' || !session || document.pointerLockElement || performance.now() - unlockedAt < 300) return;
    if (ui.menuOpen) resume();
    else pause();
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) player.stop(); });

  // W menu wiking stoi na polanie, w części okna, której nie zasłania panel.
  function frameMenu() {
    camera.aspect = innerWidth / innerHeight;
    if (session) camera.clearViewOffset();
    else {
      const narrow = innerWidth <= MENU_VIEW.narrowWidth, panel = ui.panelSize;
      camera.setViewOffset(innerWidth, innerHeight, narrow ? 0 : -panel.width / 2, narrow ? panel.height / 2 : 0, innerWidth, innerHeight);
    }
    camera.updateProjectionMatrix();
  }

  function updateMenuView(dt) {
    const ground = world.heightAt(0, 0), narrow = innerWidth <= MENU_VIEW.narrowWidth;
    viking.root.visible = true;
    viking.root.position.set(0, ground, 0);
    viking.root.rotation.y += MENU_VIEW.spin * dt;
    viking.update(dt, 0, 0);
    camera.position.set(-0.6, ground + MENU_VIEW.height, narrow ? MENU_VIEW.narrowDistance : MENU_VIEW.distance);
    camera.lookAt(0, ground + MENU_VIEW.lookAt, 0);
  }

  // ---------- pętla ----------

  const step = (dt) => {
    time += dt;
    if (session) {
      settleSpawn();
      player.update(dt);
      remotes.update(dt, camera);
      island.update(time, player.pos, player.view.yaw);
    } else {
      updateMenuView(dt);
      island.update(time, viking.root.position, Math.PI);
    }
    updateHint();
  };

  const resize = () => {
    renderer.setSize(innerWidth, innerHeight, false);
    frameMenu();
  };
  addEventListener('resize', resize);
  ui.onPanelResize(frameMenu);
  ui.showHome(takeMessage());
  resize();

  const game = {
    player, viking, remotes, ui, world, scene, camera, renderer, step, enter, leave, showNetworkError, paused: false,
    get session() { return session; },
  };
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
  const hint = document.querySelector('#hint');
  hint.hidden = false;
  hint.textContent = 'Nie udało się uruchomić gry. Odśwież stronę albo spróbuj w innej przeglądarce.';
});
