// Start gry, główna pętla, wejście do pokoju i wyjście z niego oraz wymiana ciosów z innymi graczami.
import * as THREE from 'three';
import { advanceArrow, createArrows, touchesBody } from './arrows.js';
import { aim, attackOf, byPower, drawPower, parseEvent } from './combat.js';
import { ARROW, CAMERA, LIGHT, MENU_VIEW, NETWORK, SMITH, SPAWN, WEAPONS } from './config.js';
import { createKeyGuard } from './keyguard.js';
import { MAX_PLAYERS, connect } from './net.js';
import { createSmith } from './npc.js';
import { createPlayer } from './player.js';
import { createRemotes, parseLook } from './remote.js';
import { createBoat } from './boat.js';
import { createHarbor } from './harbor.js';
import { createMountains } from './mountains.js';
import { createSmithy } from './smithy.js';
import { createVillage } from './village.js';
import { createClock } from './sea.js';
import { createSound } from './sound.js';
import { createUI, keepMessage, loadView, takeMessage } from './ui.js';
import { createViking, loadTagFont, loadVikingModel } from './viking.js';
import * as world from './world.js';

const MAX_FRAME = 0.1; // najdłuższy krok symulacji
const HIDDEN_CATCH_UP = 2; // w ukrytej karcie krok robi licznik sieci, który bywa zwalniany do 1 s
const HELP_MS = 14000;
const LEAVE_MS = 400; // tyle najwyżej czekamy, aż inni dostaną wiadomość o wyjściu
const ROOM_FULL_WINDOW = 30000; // „pokój pełny” dotyczy tylko kogoś, kto właśnie wchodzi
const BOAT_PROMPTS = { helm: 'F: chwyć ster', taken: 'Ster jest zajęty', climb: 'F: wejdź na łódź' };
const SHADER_WAIT = 1000; // ms
const canvas = document.querySelector('#game');

async function start() {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.toneMapping = THREE.NeutralToneMapping; // ścisza najjaśniejsze miejsca, a nie zmienia barw
  renderer.toneMappingExposure = LIGHT.exposure;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(CAMERA.fov, 1, 0.1, CAMERA.far);
  const island = world.createWorld(scene);
  await Promise.all([loadVikingModel(), loadTagFont()]);
  island.setView(loadView());
  island.prepare({ x: 0, y: 0, z: 0 }); // sylwetka lądu na horyzoncie jest od pierwszej klatki
  const viking = createViking(parseLook(null));
  scene.add(viking.root);

  let session = null; // { room, profile, net, selfId, timer, joinedAt, settled, crowdedAt, killer, hitsGiven, hitsTaken }
  let time = 0, last = performance.now(), helpUntil = 0, helmHelpUntil = 0, unlockedAt = 0, scoresHeld = false;

  const seaClock = createClock();
  const keyGuard = createKeyGuard(() => session !== null);
  const sound = createSound();
  const smithy = createSmithy(scene), boat = createBoat(scene, createHarbor(scene));
  const seaTime = () => seaClock.time;
  createVillage(scene);
  createMountains(scene);
  const smith = createSmith(scene, { onStrike: (place) => { if (session) sound.play('anvil', place); } });
  // Bez `position` dźwięk należy do własnej postaci.
  function soundMove(kind, position, strength) {
    const { x, y, z } = position ?? player.pos;
    const surface = world.surfaceAt(x, z, y), at = position && { x, y, z };
    if (kind === 'step' || surface === 'water') sound.play(`step${surface[0].toUpperCase()}${surface.slice(1)}`, at, strength);
    if (kind !== 'step') sound.play(kind, at, strength);
  }
  // Skutek ciosu słychać u trafionego: `at` to jego miejsce albo null, gdy to my.
  function soundHit({ damage, blocked, broken }, at) {
    if (blocked) sound.play('shield', at);
    else if (broken) sound.play('guardBreak', at);
    else sound.play(damage > attackOf(false).damage ? 'hurtHeavy' : 'hurtLight', at);
  }
  const swingSound = (heavy, weapon) => (weapon === 'bow' ? 'bowShot' : heavy || weapon === 'axe' ? 'swingHeavy' : 'swingLight');
  const placeOf = (id) => remotes.positions().find((p) => p.id === id);

  const remotes = createRemotes(scene, {
    onMove: soundMove,
    onRespawn: ({ x, y, z }) => sound.play('respawn', { x, y, z }),
    onAppear: ({ name }) => ui.toast(`${name} jest na wyspie`),
    onDisappear: ({ name }) => ui.toast(`${name} znika z wyspy`),
    onChange: () => showPlayers(),
  }, boat, seaTime);
  const myId = () => session?.selfId ?? 'ja'; // identyfikator przychodzi chwilę po wejściu
  const alive = () => remotes.positions().filter((p) => !p.dead);
  const player = createPlayer(viking, camera, canvas, {
    getOthers: alive,
    onWindup: (heavy) => session?.net.sendEvent({ t: 'windup', heavy }),
    onStrike(heavy, power) {
      session?.net.sendEvent({ t: 'strike', heavy });
      sound.play(swingSound(heavy, player.fighter.weapon));
      if (player.fighter.weapon === 'bow') shoot(power);
    },
    onCancel: () => session?.net.sendEvent({ t: 'cancel' }),
    onHit: hitTargets,
    onTired: () => ui.showTired(),
    onRespawn() {
      player.spawn(alive());
      sound.play('respawn');
    },
    onDrown() {
      sound.play('death');
      if (!session) return;
      arrows.clearBody(myId());
      session.killer = '';
      session.net.sendEvent({ t: 'death', by: myId() });
      ui.toast(`${session.profile.name} tonie`);
    },
  }, boat, seaTime);
  const arrows = createArrows(scene, {
    getBodies: () => (player.fighter.dead ? alive() : [...alive(), { id: myId(), x: player.pos.x, y: player.pos.y, z: player.pos.z }]),
    vikingOf: (id) => (id === myId() ? viking : remotes.vikingOf(id)),
    onHit: arrowHit,
    onStick: ({ x, y, z }) => sound.play('arrowStick', { x, y, z }),
  });
  viking.listeners.onMove = (kind, strength) => soundMove(kind, null, strength);
  const ui = createUI({
    onProfile(profile) {
      viking.setLook(profile);
      viking.setName(profile.name);
    },
    onEnter: enter,
    onResume: resume,
    onLeave: () => leave(),
    onVolume: sound.setVolume,
    onView: island.setView,
    onWeapon: chooseWeapon,
    onCloseWeapons: closeWeapons,
  }, sound.settings);

  // ---------- pokój ----------

  function showPlayers() {
    ui.setPlayers(session?.room ?? '', session ? 1 + remotes.profiles().length : 0);
  }

  // Mierzymy przez całą grę, a nie dopiero po otwarciu tabeli, żeby liczby były w niej od razu.
  function measurePings(current) {
    for (const { id } of remotes.scores()) {
      const silent = new Promise((_, fail) => setTimeout(fail, NETWORK.pingTimeout));
      Promise.race([current.net.ping(id), silent]).then((ms) => current.pings.set(id, ms), () => current.pings.delete(id));
    }
  }

  // Wspólny czas morza: wszyscy dorównują do tego, kto ma największy.
  const sinceFrame = () => Math.max(0, performance.now() - last) / 1000; // przy przycięciu czas morza jest o tyle spóźniony
  const tellTime = (current) => current.net.sendEvent({ t: 'clock', time: Math.floor((seaClock.time + sinceFrame()) * 100) / 100 });

  // Łódź wysyła tylko ten, kto ją liczy. dt: czas od poprzedniej próby.
  function tellBoat(current, dt) {
    const message = boat.message(dt);
    if (message) current.net.sendEvent(message);
  }

  function enter({ name, room, ...look }) {
    if (session) return;
    const current = { room, profile: { name, ...parseLook(look), weapon: player.fighter.weapon }, pings: new Map(), joinedAt: performance.now(), settled: false, crowdedAt: null, killer: '', hitsGiven: new Map(), hitsTaken: new Map(), arrowCount: 0, shots: new Map() };
    // Spóźnione wiadomości z pokoju, z którego już wyszliśmy, są pomijane.
    const live = (handler) => (...args) => { if (session === current) handler(...args); };
    session = current;
    try {
      current.net = connect(room, {
        getProfile: () => current.profile,
        // Kto dołącza, dowiaduje się, jakie strzały w nas tkwią.
        onJoin: live(() => {
          tellTime(current);
          boat.renew();
          tellBoat(current, Infinity);
          const stuck = arrows.bodyList(myId());
          if (stuck.length) current.net.sendEvent({ t: 'arrows', list: stuck });
        }),
        onProfile: live(remotes.setProfile),
        onState: live((id, data) => remotes.receive(id, data)),
        onEvent: live(handleEvent),
        onLeave: live((id) => {
          remotes.leave(id);
          boat.leave(id);
          arrows.clearBody(id);
        }),
        onError: live(showNetworkError),
      });
    } catch (error) {
      console.error(error);
      session = null;
      return ui.showHome('Nie udało się połączyć. Sprawdź, czy przeglądarka jest aktualna, i spróbuj jeszcze raz.');
    }
    Promise.resolve(current.net.getSelfId()).then((id) => {
      current.selfId = id;
      if (session === current) boat.setMe(id);
    }).catch(console.error);
    current.timer = setInterval(() => {
      if (document.hidden) advance(performance.now(), HIDDEN_CATCH_UP); // ukryta karta nie rysuje, ale gra trwa
      current.net.sendState(player.snapshot());
      tellBoat(current, NETWORK.sendInterval / 1000);
    }, NETWORK.sendInterval);
    current.pingTimer = setInterval(() => {
      measurePings(current);
      tellTime(current);
    }, NETWORK.pingInterval);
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
    const { net, timer, pingTimer } = session;
    session = null;
    clearInterval(timer);
    clearInterval(pingTimer);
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
    for (const { target, direction } of inReach(attack)) {
      session.hitsGiven.set(target.id, { at: performance.now(), bounced: false, heavy });
      session.net.sendEvent({ t: 'hit', to: target.id, weapon, heavy, dx: direction.x, dz: direction.z });
    }
  }

  // Punkt pod kropką: promień z kamery trafia w pierwszą przeszkodę albo gracza (solid), a gdy ich nie ma, kończy się `range` metrów przed nami.
  function aimPoint(range) {
    const look = camera.getWorldDirection(new THREE.Vector3()), point = new THREE.Vector3(), targets = alive();
    const start = player.cameraDistance + 0.1; // pomija to, co jest między kamerą a nami
    for (let d = start; d < start + range; d += 0.2) {
      const { x, y, z } = point.copy(camera.position).addScaledVector(look, d);
      if (world.arrowBlocked(x, y, z) || targets.some((t) => touchesBody(point, t))) return { point, solid: true };
    }
    return { point, solid: false };
  }

  // Kogo dosięgnie teraz cios. Celujemy w punkt pod kropką, bo kamera stoi z boku i środek ekranu to nie to samo, co przód postaci.
  function inReach(attack) {
    const { pos, view } = player, targets = alive().filter((t) => Math.hypot(t.x - pos.x, t.z - pos.z) <= attack.reach);
    if (!targets.length) return [];
    const { x, z } = aimPoint(attack.reach).point, dx = x - pos.x, dz = z - pos.z;
    const yaw = Math.hypot(dx, dz) > 0.5 && dx * Math.sin(view.yaw) + dz * Math.cos(view.yaw) > 0 ? Math.atan2(dx, dz) : view.yaw; // przy patrzeniu pod nogi punkt nic nie mówi o kierunku
    return targets.map((target) => ({ target, direction: aim(pos, yaw, target, attack.reach, attack.arc) })).filter((t) => t.direction);
  }

  // Strzała rusza z łuku prosto w punkt pod kropką i po drodze opada. Poprawki na opad celowo nie ma: daleki cel wymaga celowania nad nim.
  function launch(power) {
    const { x, y, z } = player.pos, chest = new THREE.Vector3(x, y + ARROW.chestHeight, z), from = viking.bowPosition(new THREE.Vector3());
    const way = from.clone().sub(chest), length = way.length(), look = camera.getWorldDirection(new THREE.Vector3());
    // Łuk mógł wejść w ścianę albo w pień: strzała rusza wtedy sprzed przeszkody.
    let free = 0;
    while (free < length && !world.arrowBlocked(...chest.clone().addScaledVector(way, Math.min(length, free + 0.05) / length))) free += 0.05;
    from.copy(chest).addScaledVector(way, Math.min(length, free) / length);
    const { point: target, solid } = aimPoint(ARROW.aimRange);
    if (!solid) target.copy(camera.position).addScaledVector(look, player.cameraDistance + ARROW.openRange);
    const to = target.clone().sub(from), distance = to.length();
    // Cel tuż obok łuku albo za nim: strzała leci po prostu tam, gdzie patrzymy.
    const direction = to.angleTo(look) > ARROW.maxTurn ? look : to.normalize();
    return { from, direction, speed: byPower(WEAPONS.bow.shot.speed, power), distance };
  }

  // Miejsce, w którym coś zasłania łuk, choć nie zasłania kropki. Zwykle null.
  // Przeszkoda musi stać na prostej od łuku do celu. Samo opadanie strzały nie pokazuje znaku, żeby nie podpowiadał, gdzie spadnie.
  function blockedAt(power) {
    const { from, direction, speed, distance } = launch(power), targets = alive(), pos = from.clone();
    const besideDot = () => pos.clone().sub(camera.position).angleTo(camera.getWorldDirection(new THREE.Vector3())) >= ARROW.blockedAngle;
    for (let d = ARROW.step; d < distance; d += ARROW.step) {
      pos.copy(from).addScaledVector(direction, d);
      if (!world.arrowBlocked(pos.x, pos.y, pos.z) && !targets.some((t) => touchesBody(pos, t))) continue;
      if (!besideDot()) return null;
      // Miejsce bierzemy z prawdziwego lotu, bo opadająca strzała może przejść pod gałęzią.
      const vel = direction.multiplyScalar(speed), reach = d + ARROW.blockedSlack;
      pos.copy(from);
      let hit = null;
      while (!hit && pos.distanceTo(from) < reach) hit = advanceArrow(pos, vel, 1 / 60, targets);
      if (!hit || !besideDot()) return null;
      const { x, y, z } = pos.project(camera);
      return z < 1 ? { x: ((x + 1) / 2) * innerWidth, y: ((1 - y) / 2) * innerHeight } : null;
    }
    return null;
  }

  function shoot(power) {
    if (!session) return;
    const { from, direction, speed } = launch(power), round = (v) => Math.round(v * 1000) / 1000, n = ++session.arrowCount;
    const shot = { n, x: round(from.x), y: round(from.y), z: round(from.z), vx: round(direction.x * speed), vy: round(direction.y * speed), vz: round(direction.z * speed) };
    arrows.spawn({ ...shot, key: `${myId()}:${n}`, owner: myId(), number: n, mine: true });
    session.net.sendEvent({ t: 'shot', ...shot });
  }

  // Nasza strzała kogoś dosięgła. Obrażenia i blok policzy trafiony.
  function arrowHit(target, { key, number, pos, vel }) {
    const flat = Math.hypot(vel.x, vel.z) || 1, spot = remotes.vikingOf(target.id).findSpot(pos, vel);
    arrows.stick(target.id, key, spot, false);
    session?.hitsGiven.set(target.id, { at: performance.now(), heavy: false, bounced: true }); // blok strzały nie odrzuca łucznika
    session?.net.sendEvent({ t: 'hit', to: target.id, weapon: 'bow', arrow: number, spot, heavy: false, ...(flat > 0.1 ? { dx: vel.x / flat, dz: vel.z / flat } : { dx: 0, dz: 1 }) });
  }

  function receiveShot(id, { n, power, ...shot }) {
    const archer = remotes.latest(id), key = `${id}:${n}`, now = performance.now();
    if (!archer || session.shots.has(key) || Math.hypot(archer.x - shot.x, archer.z - shot.z) > NETWORK.hitSlack) return;
    for (const [old, { at }] of session.shots) if (now - at > 2000 * ARROW.life) session.shots.delete(old);
    session.shots.set(key, { at: now, power, used: false });
    arrows.spawn({ ...shot, key, owner: id });
  }

  // Jedna strzała rani raz, a jej siłę znamy z wystrzału, nie z wiadomości o trafieniu.
  function receiveArrow(id, { arrow, spot, dx, dz }) {
    const shot = session.shots.get(`${id}:${arrow}`);
    if (!shot || shot.used) return;
    shot.used = true;
    const result = player.takeHit(false, dx, dz, 'bow', shot.power);
    if (result?.damage) arrows.stick(myId(), `${id}:${arrow}`, spot, true);
    applyHit(id, result, { arrow, spot });
  }

  function receiveHit(id, { weapon, heavy, dx, dz }) {
    const attack = attackOf(heavy, weapon), attacker = remotes.latest(id), now = performance.now();
    if (!attacker || Math.hypot(attacker.x - player.pos.x, attacker.z - player.pos.z) > attack.reach + NETWORK.hitSlack) return;
    if (now - (session.hitsTaken.get(id) ?? -Infinity) < (attack.windup + attack.duration) * 1000 * NETWORK.hitRate) return;
    session.hitsTaken.set(id, now);
    applyHit(id, player.takeHit(heavy, dx, dz, weapon));
  }

  function applyHit(id, result, shot = {}) {
    if (!result) return;
    session.net.sendEvent({ t: 'hurt', by: id, dmg: result.damage, blocked: result.blocked, broken: result.broken, ...shot });
    soundHit(result, null);
    if (!result.killed) return;
    sound.play('death');
    arrows.clearBody(myId());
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
    if (data?.t === 'boat') return boat.receive(id, data);
    const event = parseEvent(data);
    if (!event) return;
    if (event.t === 'clock') return seaClock.hear(event.time, sinceFrame());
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
      if (event.spot && event.dmg > 0) arrows.stick(id, `${event.by}:${event.arrow}`, event.spot, true);
      else if (event.spot) arrows.unstick(`${event.by}:${event.arrow}`); // zatrzymała ją tarcza
      if (event.blocked && event.by === session.selfId) bounceOff(id);
    }
    if (event.t === 'shot') receiveShot(id, event);
    if (event.t === 'hit') {
      if (event.weapon === 'bow') {
        arrows.remove(`${id}:${event.arrow}`);
        if (event.to !== session.selfId) arrows.stick(event.to, `${id}:${event.arrow}`, event.spot, false);
      }
      if (event.to === session.selfId) (event.weapon === 'bow' ? receiveArrow : receiveHit)(id, event);
    }
    if (event.t === 'arrows') for (const { key, spot, age } of event.list) arrows.stick(id, key, spot, true, age);
    if (event.t === 'death') {
      arrows.clearBody(id);
      const mine = event.by === session.selfId;
      if (mine && performance.now() - (session.hitsGiven.get(id)?.at ?? -Infinity) < NETWORK.killWindow) player.fighter.kills++;
      ui.toast(event.by === id ? `${remotes.nameOf(id)} tonie` : `${mine ? session.profile.name : remotes.nameOf(event.by)} zabija: ${remotes.nameOf(id)}`);
    }
  }

  function showFight() {
    const { fighter } = player;
    ui.setVitals(session ? fighter : null);
    const { swing } = fighter, draw = swing?.phase === 'windup' ? drawPower(swing.time) : 0;
    const playing = Boolean(session) && !ui.menuOpen && !ui.weaponsOpen, bow = fighter.weapon === 'bow', fighting = playing && !fighter.dead;
    ui.setCrosshair(playing, {
      draw: bow && !fighter.dead ? draw : null,
      reaches: fighting && !bow && inReach(attackOf(Boolean(swing?.heavy), fighter.weapon)).length > 0,
      blocked: fighting && bow && swing?.phase === 'windup' ? blockedAt(draw) : null,
    });
    ui.setWalking(playing && player.walking);
    ui.setDeath(session && fighter.dead ? { killer: session.killer, seconds: Math.ceil(fighter.deadLeft) } : null);
    ui.setScores(session && scoresHeld && !ui.menuOpen
      ? [{ ...session.profile, kills: fighter.kills, deaths: fighter.deaths, me: true }, ...remotes.scores().map((p) => ({ ...p, ping: session.pings.get(p.id) }))] : null);
  }

  // ---------- kowal ----------

  const nearSmith = (extra = 0) => Boolean(session) && !player.fighter.dead && smith.distanceTo(player.pos) < SMITH.talkDistance + extra;

  // Nową broń inni widzą od razu, a ci, którzy dołączą później, dostają ją w profilu.
  function chooseWeapon(key) {
    if (session && key !== player.fighter.weapon) {
      player.setWeapon(key);
      session.profile.weapon = key;
      session.net.sendProfile(session.profile);
      helpUntil = performance.now() + HELP_MS;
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
    ui.setPrompt(!session || ui.menuOpen || ui.weaponsOpen ? '' : nearSmith() ? 'F: wybierz broń' : BOAT_PROMPTS[player.boatAction()] ?? '');
  }

  // Na pokładzie widać bieg i wiatr.
  function showBoat() {
    ui.setBoat(session && player.aboard && !ui.weaponsOpen && !ui.menuOpen ? { gear: boat.state.gear, ...boat.windInfo(seaClock.time) } : null);
  }

  // ---------- menu i mysz ----------

  function enterPlay() {
    ui.hideMenu();
    frameMenu();
    player.setActive(true);
  }

  function resume() {
    enterPlay();
    grabInput();
  }

  // Najpierw mysz, potem pełny ekran: pełny ekran zużywa kliknięcie, którego potrzebuje złapanie myszy.
  function grabInput() {
    player.lockMouse();
    keyGuard.engage().then(() => ui.setCtrlWorks(keyGuard.ctrlWorks));
  }
  canvas.addEventListener('click', () => { if (session && !ui.menuOpen && !ui.weaponsOpen) grabInput(); });
  // Esc w pełnym ekranie zabiera przeglądarka, więc okno z bronią zamyka się razem z nim.
  // Każde inne wyjście z pełnego ekranu otwiera menu z przyciskiem powrotu, bo bez blokady Ctrl+W zamyka kartę.
  document.addEventListener('fullscreenchange', () => {
    if (document.fullscreenElement) return;
    if (ui.weaponsOpen) {
      ui.closeWeapons();
      enterPlay();
      // Bez kliknięcia przeglądarka może odmówić pełnego ekranu. Wtedy mysz zostaje wolna, a na środku stoi przycisk powrotu.
      keyGuard.engage().then(() => { if (keyGuard.isSafe()) player.lockMouse(); });
    } else if (document.pointerLockElement) document.exitPointerLock();
  });
  document.querySelector('#fullscreen').addEventListener('click', grabInput);

  function pause() {
    player.setActive(false);
    ui.setCtrlWorks(keyGuard.ctrlWorks);
    ui.showPause();
  }

  function updateHint() {
    const free = document.pointerLockElement !== canvas, offer = Boolean(session) && !ui.menuOpen && !ui.weaponsOpen && free && keyGuard.lost;
    ui.offerFullscreen(offer);
    if (offer) return ui.setHint('');
    if (!session || ui.menuOpen || ui.weaponsOpen) ui.setHint('');
    else if (free) ui.setHint('Kliknij, żeby złapać mysz');
    else if (player.steering) ui.setHint(performance.now() < helmHelpUntil ? 'W i S: bieg, A i D: ster, F: puść ster' : '');
    else if (performance.now() < helpUntil && player.fighter.weapon === 'bow') ui.setHint('Przytrzymaj lewy przycisk, żeby napiąć łuk, i puść, żeby strzelić. Prawy przerywa. Strzała opada, więc w daleki cel mierz wyżej.');
    else if (performance.now() < helpUntil) ui.setHint(`Lewy: atak, wciśnięte kółko lub E: mocny atak, prawy: blok, spacja: skok, ${keyGuard.ctrlWorks ? 'Ctrl lub C' : 'C'}: przewrót, Shift: chód, Esc: menu`);
    else ui.setHint('');
  }

  document.addEventListener('pointerlockchange', () => {
    if (document.pointerLockElement === canvas && (ui.menuOpen || ui.weaponsOpen)) return document.exitPointerLock(); // zgoda przyszła spóźniona, już po otwarciu menu
    if (document.pointerLockElement === canvas || !session || ui.weaponsOpen) return;
    unlockedAt = performance.now();
    pause();
  });
  addEventListener('keydown', (e) => {
    // Esc przy złapanej myszy obsługuje przeglądarka, a menu otwiera się w pointerlockchange.
    if (e.code === 'Escape' && ui.weaponsOpen) return closeWeapons();
    if (e.code === 'Escape' && ui.menuOpen && !e.repeat && ui.back()) return;
    if (e.code === 'KeyF' && !e.repeat && nearSmith() && !ui.menuOpen && !ui.weaponsOpen) return openWeapons();
    if (e.code === 'KeyF' && !e.repeat && session && !ui.menuOpen && !ui.weaponsOpen) return void player.useBoat();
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
    seaClock.advance(dt);
    // Najpierw łódź, bo pasażerowie płyną razem z nią.
    boat.update(dt, seaClock.time, { steering: player.rudder, others: session && remotes.scores().map((p) => p.id) });
    if (!player.steering) helmHelpUntil = performance.now() + HELP_MS;
    if (session) {
      settleSpawn();
      player.update(dt);
      remotes.update(dt, camera);
      arrows.update(dt);
      island.update(seaClock.time, player.pos, player.view.yaw);
      sound.listen({ x: player.pos.x, y: player.pos.y + CAMERA.height, z: player.pos.z }, player.view.yaw, world.shoreDistance(player.pos.x, player.pos.z));
    } else {
      updateMenuView(dt);
      island.update(seaClock.time, viking.root.position, Math.PI);
    }
    smithy.update(time);
    smith.update(dt, camera);
    updateSmith();
    updateHint();
    showFight();
    showBoat();
  };

  // Przesuwa grę do chwili `now`, najwyżej o `limit` sekund, żeby po przerwie nie nadrabiać wszystkiego.
  function advance(now, limit) {
    const passed = (now - last) / 1000;
    let left = Math.min(passed, limit);
    last = now;
    if (game.paused) return;
    seaClock.advance(passed - left); // morze nie zwalnia, bo inni gracze widzą te same fale
    for (; left > 0; left -= MAX_FRAME) step(Math.min(left, MAX_FRAME));
  }

  const resize = () => {
    renderer.setSize(innerWidth, innerHeight, false);
    frameMenu();
  };
  addEventListener('resize', resize);
  ui.onPanelResize(frameMenu);
  ui.setCtrlWorks(keyGuard.ctrlWorks);
  ui.showHome(takeMessage());
  resize();

  const game = {
    setView: island.setView, player, viking, remotes, arrows, keyGuard, ui, sound, world, island, seaClock, smithy, boat, smith, scene, camera, renderer, step, enter, leave, showNetworkError, handleEvent, paused: false,
    get session() { return session; },
  };
  if (import.meta.env.DEV) window.__game = game;

  // Shadery przygotowane z góry, także drzew kontynentu, żeby nic nie przycięło w trakcie gry. Zajęta karta graficzna nie może jednak wstrzymać startu.
  await Promise.race([renderer.compileAsync(scene, camera).catch(console.error), new Promise((done) => setTimeout(done, SHADER_WAIT))]);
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
