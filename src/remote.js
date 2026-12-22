// Inni gracze: sprawdzanie danych z sieci, wygładzanie ruchu, pojawianie się i znikanie.
import * as THREE from 'three';
import { NETWORK, WORLD } from './config.js';
import { PLAYER_COLORS } from './lowpoly.js';
import { MAX_PLAYERS, PEER_TIMEOUT_MS } from './net.js';
import { createViking } from './viking.js';
import { heightAt } from './world.js';

const { clamp, lerp } = THREE.MathUtils;
const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// Bez znaków sterujących i niewidocznych, bez powtórzonych spacji, najwyżej 16 znaków.
export function cleanName(value) {
  if (typeof value !== 'string') return '';
  const text = value.slice(0, 200).replace(/[\p{C}\p{Zl}\p{Zp}]/gu, '').replace(/\s+/g, ' ').trim();
  return [...text].slice(0, 16).join('').trim();
}

export function parseProfile(data) {
  const color = Number.isInteger(data?.color) && PLAYER_COLORS[data.color] ? data.color : 0;
  return { name: cleanName(data?.name) || 'Wiking', color };
}

// [x, z, yaw, vx, vz, anim, hp, stamina, kills, deaths] albo null, gdy cokolwiek się nie zgadza.
export function parseState(data) {
  if (!Array.isArray(data) || data.length !== 10 || !data.every((v) => Number.isFinite(v))) return null;
  const [x, z, yaw, vx, vz, anim, hp, stamina, kills, deaths] = data;
  if (Math.hypot(x, z) > WORLD.wallRadius + 0.1 || Math.hypot(vx, vz) > NETWORK.maxSpeed) return null;
  if (hp < 0 || hp > 100 || stamina < 0 || stamina > 100 || kills < 0 || deaths < 0) return null;
  return { x, z, yaw: wrapAngle(yaw), vx, vz, anim, hp, stamina, kills, deaths };
}

// events: { onAppear(profile), onDisappear(profile), onChange() }
export function createRemotes(scene, events) {
  const players = new Map();

  function entry(id) {
    if (!players.has(id))
      players.set(id, { profile: null, states: [], firstSeen: 0, lastSeen: -Infinity, viking: null, x: 0, z: 0 });
    return players.get(id);
  }

  const visible = () => [...players.values()].filter((p) => p.viking);

  function appear(p) {
    const { name, color } = p.profile ?? parseProfile(null);
    p.viking = createViking(PLAYER_COLORS[color].hex);
    p.viking.setName(name);
    scene.add(p.viking.root);
    events.onAppear({ name, color });
    events.onChange();
  }

  function hide(p, silent = false) {
    p.states.length = 0;
    p.lastSeen = -Infinity;
    if (!p.viking) return;
    p.viking.dispose();
    p.viking = null;
    if (silent) return;
    events.onDisappear(p.profile ?? parseProfile(null));
    events.onChange();
  }

  // Ustawia postać tak, jak stała `NETWORK.delay` temu, między dwoma znanymi stanami.
  function place(p, dt, now, camera) {
    const t = now - NETWORK.delay, { states, viking } = p;
    while (states.length > 1 && states[1].t <= t) states.shift();
    const [a, b] = states;
    let { x, z, yaw, vx, vz } = a;
    if (b) {
      const k = clamp((t - a.t) / (b.t - a.t), 0, 1);
      x = lerp(a.x, b.x, k);
      z = lerp(a.z, b.z, k);
      yaw = a.yaw + wrapAngle(b.yaw - a.yaw) * k;
      vx = lerp(a.vx, b.vx, k);
      vz = lerp(a.vz, b.vz, k);
    } else {
      // Spóźniona paczka: krótko przedłużamy ruch, potem postać staje.
      const late = Math.max(0, t - a.t), ahead = Math.min(late, NETWORK.maxGuess) / 1000;
      x += vx * ahead;
      z += vz * ahead;
      if (late > NETWORK.maxGuess) vx = vz = 0;
    }
    p.x = x;
    p.z = z;
    viking.root.position.set(x, heightAt(x, z), z);
    viking.root.rotation.y = yaw;
    viking.update(dt, Math.hypot(vx, vz), wrapAngle(Math.atan2(vx, vz) - yaw));
    viking.fitName(camera.position.distanceTo(viking.root.position));
  }

  return {
    setProfile(id, data) {
      const p = entry(id);
      p.profile = parseProfile(data);
      if (!p.viking) return;
      p.viking.setColor(PLAYER_COLORS[p.profile.color].hex);
      p.viking.setName(p.profile.name);
      events.onChange();
    },

    receive(id, data, now = performance.now()) {
      const state = parseState(data);
      if (!state) return;
      const p = entry(id), last = p.states.at(-1);
      if (!last) p.firstSeen = now;
      else if (Math.hypot(state.x - last.x, state.z - last.z) > NETWORK.jump) p.states.length = 0;
      p.states.push({ ...state, t: now });
      if (p.states.length > NETWORK.maxStates) p.states.shift(); // w ukrytej karcie nikt ich nie zużywa
      p.lastSeen = now;
    },

    leave(id) {
      if (players.has(id)) hide(players.get(id));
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

    positions: () => visible().map(({ x, z }) => ({ x, z })),
    profiles: () => visible().map((p) => p.profile ?? parseProfile(null)),

    clear() {
      for (const p of players.values()) hide(p, true);
      players.clear();
      events.onChange();
    },
  };
}
