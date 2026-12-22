// Start gry, główna pętla, wejście do pokoju i wyjście z niego oraz wymiana ciosów z innymi graczami.
import * as THREE from 'three';
import { aim, attackOf, parseEvent } from './combat.js';
import { CAMERA, MENU_VIEW, NETWORK, SMITH, SPAWN } from './config.js';
import { PLAYER_COLORS } from './lowpoly.js';
import { MAX_PLAYERS, connect } from './net.js';
import { createSmith } from './npc.js';
import { createPlayer } from './player.js';
import { createRemotes } from './remote.js';
import { createSmithy } from './smithy.js';
import { createSound } from './sound.js';
import { createUI, keepMessage, takeMessage } from './ui.js';
import { createViking, loadVikingModel } from './viking.js';
import * as world from './world.js';

const MAX_FRAME = 0.1; // najdłuższy krok symulacji
const HIDDEN_CATCH_UP = 2; // w ukrytej karcie krok robi licznik sieci, który bywa zwalniany do 1 s
const HELP_MS = 14000;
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

  let session = null; // { room, profile, net, selfId, timer, joinedAt, settled, crowdedAt, killer, hitsGiven, hitsTaken }
  let time = 0, last = performance.now(), helpUntil = 0, unlockedAt = 0, scoresHeld = false;

  const sound = createSound();
  const smithy = createSmithy(scene);
  const smith = createSmith(scene, { onStrike: (place) => { if (session) sound.play('anvil', place); } });
  // Bez `position` dźwięk należy do własnej postaci.
  function soundMove(kind, position, strength) {
    const { x, y, z } = position ?? player.pos;
    const surface = world.surfaceAt(x, z), at = position && { x, y, z };
    if (kind === 'step' || surface === 'water') sound.play(`step${surface[0].toUpperCase()}${surface.slice(1)}`, at, strength);
    if (kind !== 'step') sound.play(kind, at, strength);
  }
  // Skutek ciosu słychać u trafionego: `at` to jego miejsce albo null, gdy to my.
  function soundHit({ damage, blocked, broken }, at) {
    if (blocked) sound.play('shield', at);
    else if (broken) sound.play('guardBreak', at);
    else sound.play(damage > attackOf(false).damage ? 'hurtHeavy' : 'hurtLight', at);
  }
  const swingSound = (heavy, weapon) => (heavy || weapon === 'axe' ? 'swingHeavy' : 'swingLight');
  const placeOf = (id) => remotes.positions().find((p) => p.id === id);

  const remotes = createRemotes(scene, {
    onMove: soundMove,
    onRespawn: ({ x, y, z }) => sound.play('respawn', { x, y, z }),
    onAppear: ({ name }) => ui.toast(`${name} jest na wyspie`),
    onDisappear: ({ name }) => ui.toast(`${name} znika z wyspy`),
    onChange: () => showPlayers(),
  });
  const alive = () => remotes.positions().filter((p) => !p.dead);
  const player = createPlayer(viking, camera, canvas, {
    getOthers: alive,
    onWindup: (heavy) => session?.net.sendEvent({ t: 'windup', heavy }),
    onStrike(heavy) {
      session?.net.sendEvent({ t: 'strike', heavy });
      sound.play(swingSound(heavy, player.fighter.weapon));
    },
    onCancel: () => session?.net.sendEvent({ t: 'cancel' }),
    onHit: hitTargets,
    onTired: () => ui.showTired(),
    onRespawn() {
      player.spawn(alive());
      sound.play('respawn');
    },
  });
  viking.listeners.onMove = (kind, strength) => soundMove(kind, null, strength);
  const ui = createUI({
    onProfile({ name, color }) {
      viking.setColor(PLAYER_COLORS[color].hex);
      viking.setName(name);
    },
    onEnter: enter,
    onResume: resume,
    onLeave: () => leave(),
    onVolume: sound.setVolume,
    onWeapon: chooseWeapon,
    onCloseWeapons: closeWeapons,
  }, sound.settings);

  // ---------- pokój ----------

  function showPlayers() {
    ui.setPlayers(session?.room ?? '', session ? [session.profile, ...remotes.profiles()] : []);
  }

  function enter({ name, color, room }) {
    if (session) return;
    const current = { room, profile: { name, color, weapon: player.fighter.weapon }, joinedAt: performance.now(), settled: false, crowdedAt: null, killer: '', hitsGiven: new Map(), hitsTaken: new Map() };
    // Spóźnione wiadomości z pokoju, z którego już wyszliśmy, są pomijane.
    const live = (handler) => (...args) => { if (session === current) handler(...args); };
    session = current;
    try {
      current.net = connect(room, {
        getProfile: () => current.profile,
        onJoin: () => {},
        onProfile: live(remotes.setProfile),
        onState: live((id, data) => remotes.receive(id, data)),
        onEvent: live(handleEvent),
        onLeave: live(remotes.leave),
        onError: live(showNetworkError),
      });
    } catch (error) {
      console.error(error);
      session = null;
      return ui.showHome('Nie udało się połączyć. Sprawdź, czy przeglądarka jest aktualna, i spróbuj jeszcze raz.');
    }
    Promise.resolve(current.net.getSelfId()).then((id) => { current.selfId = id; }).catch(console.error);
    current.timer = setInterval(() => {
      if (document.hidden) advance(performance.now(), HIDDEN_CATCH_UP); // ukryta karta nie rysuje, ale gra trwa
      current.net.sendState(player.snapshot());
    }, NETWORK.sendInterval);
    player.spawn([]);
    viking.setName(''); // własna nazwa zasłaniałaby przeciwnika, widzą ją tylko inni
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
    const now = performance.now(), others = remotes.positions();
    const close = others.filter((o) => Math.hypot(o.x - player.pos.x, o.z - player.pos.z) < SPAWN.crowded);
    if (player.moved || now - session.joinedAt > SPAWN.settleTime * 1000) session.settled = true;
    else if (!close.length) session.crowdedAt = null;
    else if (session.selfId) {
      // Gdyby obaj odskoczyli naraz, trafiliby w to samo miejsce, więc pierwszy ustępuje ten z większym identyfikatorem.
      session.crowdedAt ??= now;
      if (close.every((o) => o.id < session.selfId) || now - session.crowdedAt > SPAWN.yieldTime) {
        player.spawn(others);
        session.settled = true;
      }
    }
  }

  // ---------- walka ----------

  // Trafia każdego, kogo widzimy w zasięgu. Skutek liczy trafiony, bo tylko on zna swój blok i życie.
  function hitTargets(heavy, attack) {
    if (!session) return;
    const { weapon } = player.fighter;
    for (const target of alive()) {
      const direction = aim(player.pos, player.view.yaw, target, attack.reach, attack.arc);
      if (!direction) continue;
      session.hitsGiven.set(target.id, { at: performance.now(), bounced: false, heavy });
      session.net.sendEvent({ t: 'hit', to: target.id, weapon, heavy, dx: direction.x, dz: direction.z });
    }
  }

  function receiveHit(id, { weapon, heavy, dx, dz }) {
    const attack = attackOf(heavy, weapon), attacker = remotes.latest(id), now = performance.now();
    if (!attacker || Math.hypot(attacker.x - player.pos.x, attacker.z - player.pos.z) > attack.reach + NETWORK.hitSlack) return;
    if (now - (session.hitsTaken.get(id) ?? -Infinity) < (attack.windup + attack.duration) * 1000 * NETWORK.hitRate) return;
    session.hitsTaken.set(id, now);
    const result = player.takeHit(heavy, dx, dz, weapon);
    if (!result) return;
    session.net.sendEvent({ t: 'hurt', by: id, dmg: result.damage, blocked: result.blocked, broken: result.broken });
    soundHit(result, null);
    if (!result.killed) return;
    sound.play('death');
    session.killer = remotes.nameOf(id);
    session.net.sendEvent({ t: 'death', by: id });
    ui.toast(`${session.killer} zabija: ${session.profile.name}`);
  }

  // Gracz `id` zablokował nasz cios. Siłę bierzemy z własnego zapisu trafienia, nie z wiadomości.
  function bounceOff(id) {
    const hit = session.hitsGiven.get(id), blocker = placeOf(id);
    if (!hit || hit.bounced || !blocker || performance.now() - hit.at > NETWORK.recoilWindow) return;
    hit.bounced = true;
    const dx = player.pos.x - blocker.x, dz = player.pos.z - blocker.z, distance = Math.hypot(dx, dz) || 1;
    player.bounceOff(hit.heavy, dx / distance, dz / distance);
  }

  function handleEvent(id, data) {
    const event = parseEvent(data);
    if (!event) return;
    const place = placeOf(id), at = place && { x: place.x, y: place.y, z: place.z };
    if (at) {
      if (event.t === 'strike') sound.play(swingSound(event.heavy, remotes.weaponOf(id)), at);
      if (event.t === 'hurt') soundHit({ ...event, damage: event.dmg }, at);
      if (event.t === 'death') sound.play('death', at);
    }
    if (event.t === 'windup') remotes.showWindup(id, event.heavy);
    if (event.t === 'strike') remotes.showStrike(id, event.heavy);
    if (event.t === 'cancel') remotes.showCancel(id);
    if (event.t === 'hurt') {
      remotes.showHit(id, event.blocked);
      if (event.blocked && event.by === session.selfId) bounceOff(id);
    }
    if (event.t === 'hit' && event.to === session.selfId) receiveHit(id, event);
    if (event.t === 'death') {
      const mine = event.by === session.selfId;
      if (mine && performance.now() - (session.hitsGiven.get(id)?.at ?? -Infinity) < NETWORK.killWindow) player.fighter.kills++;
      ui.toast(`${mine ? session.profile.name : remotes.nameOf(event.by)} zabija: ${remotes.nameOf(id)}`);
    }
  }

  function showFight() {
    const { fighter } = player;
    ui.setVitals(session ? fighter : null);
    ui.setDeath(session && fighter.dead ? { killer: session.killer, seconds: Math.ceil(fighter.deadLeft) } : null);
    ui.setScores(session && scoresHeld && !ui.menuOpen
      ? [{ ...session.profile, kills: fighter.kills, deaths: fighter.deaths, me: true }, ...remotes.scores()] : null);
  }

  // ---------- kowal ----------

  const nearSmith = (extra = 0) => Boolean(session) && !player.fighter.dead && smith.distanceTo(player.pos) < SMITH.talkDistance + extra;

  // Nową broń inni widzą od razu, a ci, którzy dołączą później, dostają ją w profilu.
  function chooseWeapon(key) {
    if (session && key !== player.fighter.weapon) {
      player.setWeapon(key);
      session.profile.weapon = key;
      session.net.sendProfile(session.profile);
    }
    closeWeapons();
  }

  function openWeapons() {
    player.setActive(false);
    ui.openWeapons(player.fighter.weapon);
    if (document.pointerLockElement) document.exitPointerLock();
  }

  function closeWeapons() {
    if (!ui.weaponsOpen) return;
    ui.closeWeapons();
    resume();
  }

  function updateSmith() {
    if (ui.weaponsOpen && !nearSmith(1)) closeWeapons(); // śmierć albo odrzut od kowadła
    ui.setPrompt(nearSmith() && !ui.menuOpen && !ui.weaponsOpen ? 'F: wybierz broń' : '');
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
    if (!session || ui.menuOpen || ui.weaponsOpen) ui.setHint('');
    else if (document.pointerLockElement !== canvas) ui.setHint('Kliknij, żeby złapać mysz');
    else if (performance.now() < helpUntil) ui.setHint('Lewy przycisk: atak, scroll lub E: mocny atak, przytrzymaj, żeby czekać z ciosem. Prawy przycisk: blok, spacja: skok, Esc: menu');
    else ui.setHint('');
  }

  document.addEventListener('pointerlockchange', () => {
    if (document.pointerLockElement === canvas || !session || ui.weaponsOpen) return;
    unlockedAt = performance.now();
    pause();
  });
  addEventListener('keydown', (e) => {
    // Esc przy złapanej myszy obsługuje przeglądarka, a menu otwiera się w pointerlockchange.
    if (e.code === 'Escape' && ui.weaponsOpen) return closeWeapons();
    if (e.code === 'KeyF' && !e.repeat && nearSmith() && !ui.menuOpen && !ui.weaponsOpen) return openWeapons();
    if (e.code !== 'Escape' || !session || document.pointerLockElement || performance.now() - unlockedAt < 300) return;
    if (ui.menuOpen) resume();
    else pause();
  });
  addEventListener('keydown', (e) => {
    if (e.code !== 'Tab' || !session || ui.menuOpen || ui.weaponsOpen) return; // w menu Tab normalnie przechodzi między polami
    e.preventDefault();
    scoresHeld = true;
  });
  addEventListener('keyup', (e) => { if (e.code === 'Tab') scoresHeld = false; });
  addEventListener('blur', () => { scoresHeld = false; });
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
    viking.update(dt);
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
      sound.listen({ x: player.pos.x, y: player.pos.y + CAMERA.height, z: player.pos.z }, player.view.yaw, world.shoreDistance(player.pos.x, player.pos.z));
    } else {
      updateMenuView(dt);
      island.update(time, viking.root.position, Math.PI);
    }
    smithy.update(time);
    smith.update(dt, camera);
    updateSmith();
    updateHint();
    showFight();
  };

  // Przesuwa grę do chwili `now`, najwyżej o `limit` sekund, żeby po przerwie nie nadrabiać wszystkiego.
  function advance(now, limit) {
    let left = Math.min((now - last) / 1000, limit);
    last = now;
    if (game.paused) return;
    for (; left > 0; left -= MAX_FRAME) step(Math.min(left, MAX_FRAME));
  }

  const resize = () => {
    renderer.setSize(innerWidth, innerHeight, false);
    frameMenu();
  };
  addEventListener('resize', resize);
  ui.onPanelResize(frameMenu);
  ui.showHome(takeMessage());
  resize();

  const game = {
    player, viking, remotes, ui, sound, world, smithy, smith, scene, camera, renderer, step, enter, leave, showNetworkError, handleEvent, paused: false,
    get session() { return session; },
  };
  if (import.meta.env.DEV) window.__game = game;

  renderer.setAnimationLoop((now) => {
    advance(now, MAX_FRAME);
    renderer.render(scene, camera);
  });
}

start().catch((error) => {
  console.error(error);
  const hint = document.querySelector('#hint');
  hint.hidden = false;
  hint.textContent = 'Nie udało się uruchomić gry. Odśwież stronę albo spróbuj w innej przeglądarce.';
});
