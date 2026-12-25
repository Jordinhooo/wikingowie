// Inni gracze: sprawdzanie danych z sieci, wygładzanie ruchu, ich ciosy, pojawianie się i znikanie.
import * as THREE from 'three';
import { POSE, PROTECTED, attackOf, isWeapon, swingClipTime } from './combat.js';
import { CAMERA, JUMP, NETWORK, PLAYER, ROLL, SWIM } from './config.js';
import { DEFAULT_LOOK, HAIR_COLORS, PLAYER_COLORS, SKIN_COLORS } from './lowpoly.js';
import { MAX_PLAYERS, PEER_TIMEOUT_MS } from './net.js';
import { HULL } from './sailing.js';
import { createViking } from './viking.js';
import { beyondLimit, heightAt, smoothHeightAt, supportAt, waveHeight } from './world.js';

const { clamp, lerp } = THREE.MathUtils;
const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const isCount = (v) => Number.isInteger(v) && v >= 0 && v < 100000;

// Bez znaków sterujących i niewidocznych, bez powtórzonych spacji, najwyżej 16 znaków.
export function cleanName(value) {
  if (typeof value !== 'string') return '';
  const text = value.slice(0, 200).replace(/[\p{C}\p{Zl}\p{Zp}]/gu, '').replace(/\s+/g, ' ').trim();
  return [...text].slice(0, 16).join('').trim();
}

const pick = (list, value, fallback) => (Number.isInteger(value) && list[value] ? value : fallback);

// Kolory z sieci albo z pamięci przeglądarki. Zamiast błędnych i brakujących są domyślne.
export const parseLook = (data) => ({
  color: pick(PLAYER_COLORS, data?.color, 0),
  hair: pick(HAIR_COLORS, data?.hair, DEFAULT_LOOK.hair),
  skin: pick(SKIN_COLORS, data?.skin, DEFAULT_LOOK.skin),
});

export function parseProfile(data) {
  return { name: cleanName(data?.name) || 'Wiking', ...parseLook(data), weapon: isWeapon(data?.weapon) ? data.weapon : 'sword' };
}

export const PLACE = { land: 0, boat: 1, water: 2 };

// [x, z, yaw, vx, vz, anim, hp, stamina, kills, deaths, lift, pitch, place] albo null, gdy cokolwiek się nie zgadza.
// yaw: dokąd zwrócona jest postać, a nie kamera gracza.
// lift: wysokość stóp nad ziemią albo pokładem, pitch: patrzenie w górę (ujemne) i w dół.
// place: na lądzie i w powietrzu, na łodzi (miejsce i kierunek są wtedy względem niej) albo w wodzie.
export function parseState(data) {
  if (!Array.isArray(data) || data.length !== 13 || !data.every((v) => Number.isFinite(v))) return null;
  const [x, z, yaw, vx, vz, anim, hp, stamina, kills, deaths, lift, pitch, place] = data, onBoat = place === PLACE.boat;
  if (![0, 1, 2].includes(place) || (onBoat ? Math.abs(x) > 3 || Math.abs(z) > 6.5 : beyondLimit(x, z) > 0.1) || Math.hypot(vx, vz) > NETWORK.maxSpeed) return null;
  if (!Number.isInteger(anim) || anim < 0 || anim >= PROTECTED * 2 || anim % PROTECTED > POSE.roll) return null;
  if (lift < (onBoat ? -3 : 0) || lift > NETWORK.maxHeight || pitch < CAMERA.minPitch - 0.01 || pitch > CAMERA.maxPitch + 0.01) return null;
  if (hp < 0 || hp > PLAYER.health || stamina < 0 || stamina > PLAYER.stamina || !isCount(kills) || !isCount(deaths)) return null;
  return { x, z, yaw: wrapAngle(yaw), vx, vz, pose: anim % PROTECTED, isProtected: anim >= PROTECTED, hp, stamina, kills, deaths, lift, pitch, place };
}

// events: { onAppear(profile), onDisappear(profile), onChange(), onMove(kind, position, strength), onRespawn(position) }
// boat: łódź z boat.js, seaTime(): wspólny czas morza
export function createRemotes(scene, events, boat, seaTime) {
  const players = new Map();

  // Stan w układzie świata i z wysokością stóp. Pasażer stoi tam, gdzie teraz jest łódź, więc na niej nie drga.
  function toWorld(s) {
    const { x, z, vx, vz, lift } = s;
    if (s.place === PLACE.water) return { ...s, y: Math.max(heightAt(x, z), waveHeight(x, z, seaTime()) - SWIM.depth) };
    if (s.place !== PLACE.boat) return { ...s, y: heightAt(x, z) + lift };
    const { yaw } = boat.state, sin = Math.sin(yaw), cos = Math.cos(yaw);
    return { ...s, ...boat.toWorld(x, z), y: boat.heightOf(x, HULL.deck, z) + lift, yaw: wrapAngle(s.yaw + yaw), vx: vx * cos + vz * sin, vz: vz * cos - vx * sin };
  }

  function entry(id) {
    if (!players.has(id))
      players.set(id, { id, profile: null, states: [], firstSeen: 0, lastSeen: -Infinity, viking: null, swing: null, swingChangedAt: -Infinity, roll: null, dead: false, x: 0, y: 0, z: 0 });
    return players.get(id);
  }

  const visible = () => [...players.values()].filter((p) => p.viking);
  const profileOf = (p) => p?.profile ?? parseProfile(null);

  function appear(p) {
    const profile = profileOf(p), { name, weapon } = profile;
    p.viking = createViking(profile);
    p.viking.setWeapon(weapon);
    p.viking.setName(name);
    p.viking.listeners.onMove = (kind, strength) => events.onMove(kind, p.viking.root.position, strength);
    scene.add(p.viking.root);
    events.onAppear(profile);
    events.onChange();
  }

  function hide(p, silent = false) {
    p.states.length = 0;
    p.lastSeen = -Infinity;
    p.swing = null;
    if (!p.viking) return;
    p.viking.dispose();
    p.viking = null;
    if (silent) return;
    events.onDisappear(profileOf(p));
    events.onChange();
  }

  // Zamach i cios zaczynają zdarzenia. Stany poprawiają je tylko wtedy, gdy zdarzenia nie było,
  // na przykład gdy ktoś trzyma miecz w górze, zanim dołączymy do gry.
  function updateSwing(p, dt, now, pose) {
    if (p.swing) p.swing.time += dt;
    if (p.swing?.phase === 'strike' && p.swing.time >= attackOf(p.swing.heavy, p.swing.weapon).duration) p.swing = null;
    if (pose === POSE.dead || pose === POSE.stunned) p.swing = null;
    if (now - p.swingChangedAt < NETWORK.poseGrace) return;
    const winding = pose === POSE.windupLight || pose === POSE.windupHeavy;
    if (!winding && p.swing?.phase === 'windup') p.swing = null;
    if (winding && !p.swing) p.swing = { weapon: profileOf(p).weapon, heavy: pose === POSE.windupHeavy, phase: 'windup', time: Infinity };
  }

  // Przewrót zaczyna się w tej samej chwili, w której postać zaczyna się na naszym ekranie przesuwać.
  function updateRoll(p, dt, state) {
    if (state.pose !== POSE.roll) return void (p.roll = null);
    p.roll ??= { time: 0 };
    p.roll.time = Math.min(ROLL.duration, p.roll.time + dt);
  }

  function setSwing(id, swing) {
    const p = players.get(id);
    if (!p?.viking) return;
    p.swing = swing && { weapon: profileOf(p).weapon, ...swing };
    p.swingChangedAt = performance.now();
  }

  // Ustawia postać tak, jak stała `NETWORK.delay` temu, między dwoma znanymi stanami.
  function place(p, dt, now, camera) {
    const t = now - NETWORK.delay, { states, viking } = p;
    while (states.length > 1 && states[1].t <= t) states.shift();
    const [a, b] = states.slice(0, 2).map(toWorld);
    let { x, y, z, yaw, vx, vz, lift, pitch } = a;
    if (b) {
      const k = clamp((t - a.t) / (b.t - a.t), 0, 1);
      x = lerp(a.x, b.x, k);
      z = lerp(a.z, b.z, k);
      yaw = a.yaw + wrapAngle(b.yaw - a.yaw) * k;
      vx = lerp(a.vx, b.vx, k);
      vz = lerp(a.vz, b.vz, k);
      lift = lerp(a.lift, b.lift, k);
      y = lerp(a.y, b.y, k);
      pitch = lerp(a.pitch, b.pitch, k);
    } else {
      // Spóźniona paczka: krótko przedłużamy ruch, potem postać staje.
      const late = Math.max(0, t - a.t), ahead = Math.min(late, NETWORK.maxGuess) / 1000;
      x += vx * ahead;
      z += vz * ahead;
      if (late > NETWORK.maxGuess) vx = vz = 0;
      const fall = Math.min(Math.max(0, lift), (JUMP.gravity * (late / 1000) ** 2) / 2); // bez nowych danych nikt nie wisi w powietrzu
      lift -= fall;
      y -= fall;
    }
    const { place } = a, swim = place === PLACE.water;
    if (place === PLACE.land && (b?.place ?? place) === place) y = heightAt(x, z) + lift; // dokładnie po terenie, a nie na skróty między stanami
    const wasDead = p.dead;
    const support = supportAt(x, z, y), airborne = !swim && y - support.height > 0.04;
    Object.assign(p, { x, y, z, dead: a.pose === POSE.dead });
    if (wasDead && !p.dead) events.onRespawn(p);
    updateSwing(p, dt, now, a.pose);
    updateRoll(p, dt, a);
    viking.root.position.set(p.x, airborne || support.object || swim ? p.y : smoothHeightAt(x, z), p.z);
    viking.root.rotation.y = yaw;
    viking.update(dt, {
      speed: Math.hypot(vx, vz),
      moveAngle: wrapAngle(Math.atan2(vx, vz) - yaw),
      facing: Boolean(p.swing) || a.pose === POSE.block,
      swing: p.swing ? swingClipTime(p.swing) : null, heavy: Boolean(p.swing?.heavy), pitch,
      blocking: a.pose === POSE.block, stunned: a.pose === POSE.stunned, dead: p.dead, roll: p.roll && p.roll.time / ROLL.duration, airborne, isProtected: a.isProtected,
      swim, grip: boat.helmsman === p.id && place === PLACE.boat ? boat.tiller() : null,
    });
    viking.setHealth(a.hp);
    viking.fitName(camera.position.distanceTo(viking.root.position));
  }

  return {
    setProfile(id, data) {
      const p = entry(id);
      p.profile = parseProfile(data);
      if (!p.viking) return;
      p.viking.setLook(p.profile);
      p.viking.setName(p.profile.name);
      p.viking.setWeapon(p.profile.weapon);
      p.swing = null;
      events.onChange();
    },

    receive(id, data, now = performance.now()) {
      const state = parseState(data);
      if (!state) return;
      const p = entry(id), last = p.states.at(-1);
      if (!last) p.firstSeen = now;
      else {
        const [from, to] = last.place === state.place ? [last, state] : [toWorld(last), toWorld(state)];
        if (Math.hypot(to.x - from.x, to.z - from.z) > NETWORK.jump) p.states.length = 0;
      }
      p.states.push({ ...state, t: now });
      if (p.states.length > NETWORK.maxStates) p.states.shift(); // w ukrytej karcie nikt ich nie zużywa
      p.lastSeen = now;
    },

    leave(id) {
      if (players.has(id)) hide(players.get(id));
    },

    // Zamach, cios i anulowanie widać od razu, bez czekania na opóźnione stany.
    showWindup: (id, heavy) => setSwing(id, { heavy, phase: 'windup', time: 0 }),
    showStrike: (id, heavy) => setSwing(id, { heavy, phase: 'strike', time: 0 }),
    showCancel: (id) => setSwing(id, null),
    showHit(id, blocked) {
      players.get(id)?.viking?.showHit(blocked);
    },

    update(dt, camera, now = performance.now()) {
      for (const p of players.values()) {
        if (now - p.lastSeen > PEER_TIMEOUT_MS) { // profil zostaje na wypadek powrotu
          hide(p);
          continue;
        }
        // Chwilę czekamy na nazwę i kolor, ale gracz nie może zostać niewidzialny.
        if (!p.viking && (p.profile || now - p.firstSeen > NETWORK.profileWait) && visible().length < MAX_PLAYERS - 1) appear(p);
        if (p.viking) place(p, dt, now, camera);
      }
    },

    // Postacie tak, jak je teraz widać na ekranie.
    positions: () => visible().map(({ id, x, y, z, dead, swing, roll }) => ({ id, x, y, z, dead, swing, roll })),
    profiles: () => visible().map(profileOf),
    vikingOf: (id) => players.get(id)?.viking ?? null,
    weaponOf: (id) => profileOf(players.get(id)).weapon,
    nameOf: (id) => profileOf(players.get(id)).name,
    // Ostatni stan, jaki przyszedł, bez wygładzania.
    latest(id) {
      const last = players.get(id)?.states.at(-1);
      return last ? toWorld(last) : null;
    },
    scores: () => visible().map((p) => {
      const { kills = 0, deaths = 0 } = p.states.at(-1) ?? {};
      return { ...profileOf(p), id: p.id, kills, deaths };
    }),

    clear() {
      for (const p of players.values()) hide(p, true);
      players.clear();
      events.onChange();
    },
  };
}
