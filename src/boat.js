// Łódź wikingów: model, kołysanie na falach, pokład, po którym się chodzi, i przekazywanie jej między graczami.
// Ruch liczy zawsze jeden gracz (owner): sternik, a bez sternika ten, kto miał ją ostatni. Pozostali wygładzają to, co przyśle.
import * as THREE from 'three';
import { BOAT, NETWORK, PLAYER, WORLD } from './config.js';
import { ROPE, WOOD, build, rod } from './harbor.js';
import { lowPolyMaterial, paint, rng } from './lowpoly.js';
import { HULL, MAX_GEAR, OUTLINE, gearOf, halfBeam, keel, parseBoat, sail, sailPower, sheer, windAt, wrapAngle } from './sailing.js';
import { makeShield } from './smithy.js';
import { slab } from './weapons.js';
import { addSolids, waveHeight } from './world.js';

const { clamp, damp, lerp } = THREE.MathUtils;
const { half: HALF, deck: DECK } = HULL;
const box = (w, h, d, x = 0, y = 0, z = 0) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
const round = (v) => Math.round(v * 1000) / 1000;

// ---------- model ----------

const STATIONS = 14, STRAKES = 5, STRAKE = ['#4f3320', '#5d3d25', '#6c482c', '#7d5535', '#8f6540'], SPAR = '#6b4629';

function sheet(corners) { // czworokąt widoczny z obu stron
  const [a, b, c, d] = corners;
  return new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([a, b, c, a, c, d, a, c, b, a, d, c].flat(), 3));
}

const NECK = [[4.1, -0.1], [4.85, 0.3], [5.25, 1], [5.38, 1.75], [5.32, 2.25], [5.5, 2.2], [5.84, 1.96], [5.95, 2.08], [5.68, 2.36], [5.9, 2.36], [6.16, 2.2], [6.26, 2.36], [6.02, 2.64], [5.68, 2.9], [5.36, 3.02], [4.98, 3.3], [5.04, 2.9], [4.9, 2.5], [4.98, 1.9], [4.92, 1.35], [4.62, 1.0], [4.1, 0.8]];
const TAIL = [[-4.1, -0.1], [-4.85, 0.3], [-5.25, 1], [-5.38, 1.75], [-5.28, 2.45], [-4.95, 2.9], [-4.5, 2.92], [-4.3, 2.6], [-4.48, 2.36], [-4.68, 2.55], [-4.9, 2.4], [-4.98, 1.85], [-4.9, 1.35], [-4.62, 1.0], [-4.1, 0.8]];

// Ławki wzdłuż burt, z przejściem pośrodku: { x, z, halfX, halfZ }.
const BENCHES = BOAT.benches.flatMap((z) => [-1, 1].map((side) => {
  const outer = halfBeam(z / HALF) * 0.94;
  return { x: (side * (outer + BOAT.aisle)) / 2, z, halfX: (outer - BOAT.aisle) / 2, halfZ: 0.16 };
}));
const BENCH_TOP = 0.6;

function hullParts() {
  const parts = [], add = (geometry, color) => parts.push([geometry, color]);
  const rib = (s, q, side) => [side * halfBeam(s) * Math.sin((q * Math.PI) / 2), keel(s) + (sheer(s) - keel(s)) * (1 - Math.cos((q * Math.PI) / 2)), s * HALF];
  const deckHalf = (s) => { const c = 1 - (DECK - keel(s)) / (sheer(s) - keel(s)); return halfBeam(s) * Math.sqrt(Math.max(0, 1 - c * c)) * 0.98; };
  for (let i = 0; i < STATIONS; i++) {
    const s = (i / STATIONS) * 2 - 1, t = ((i + 1) / STATIONS) * 2 - 1;
    for (const side of [-1, 1]) {
      for (let j = 0; j < STRAKES; j++) add(sheet([rib(s, j / STRAKES, side), rib(t, j / STRAKES, side), rib(t, (j + 1) / STRAKES, side), rib(s, (j + 1) / STRAKES, side)]), STRAKE[(j + (i >> 2)) % STRAKES]);
      add(rod(rib(s, 1, side), rib(t, 1, side), 0.065), '#a0733f');
    }
    if (Math.abs(s) < 0.95 && Math.abs(t) < 0.95) add(sheet([[-deckHalf(s), DECK, s * HALF], [deckHalf(s), DECK, s * HALF], [deckHalf(t), DECK, t * HALF], [-deckHalf(t), DECK, t * HALF]]), WOOD[i % 4]);
  }
  for (const b of BENCHES) add(box(b.halfX * 2, BENCH_TOP - DECK, b.halfZ * 2, b.x, (BENCH_TOP + DECK) / 2, b.z), WOOD[1]);

  const profile = (points, depth) => slab(points, depth).rotateY(-Math.PI / 2);
  add(profile(NECK, 0.2), '#5d3d25');
  add(profile(TAIL, 0.18), '#5d3d25');
  add(box(0.27, 0.12, 0.13, 0, 2.66, 5.62), '#e0ab2c');
  for (const [z, y] of [[4.84, 2.2], [4.9, 1.75], [4.8, 1.3]]) add(profile([[z + 0.1, y + 0.2], [z - 0.24, y + 0.22], [z + 0.12, y - 0.12]], 0.1), '#b3382e');

  const colors = [['#b3382e', '#e4e0d4'], ['#2f6f8f', '#d9a321'], ['#e4e0d4', '#2b2f36'], ['#3f7d3a', '#e4e0d4']];
  for (const side of [-1, 1]) for (let i = 0; i < 7; i++) {
    const s = -0.6 + i * 0.2;
    for (const [geometry, color] of makeShield(colors[(i + (side > 0 ? 2 : 0)) % 4])) add(geometry.rotateY((side * Math.PI) / 2).translate(side * (halfBeam(s) + 0.05), sheer(s) - 0.04, s * HALF), color);
  }
  add(new THREE.CylinderGeometry(0.07, 0.11, BOAT.mast, 7).translate(0, DECK + BOAT.mast / 2, 0), SPAR);
  const top = [0, DECK + BOAT.mast - 0.15, 0];
  for (const z of [4.7, -4.7]) add(rod(top, [0, 1.6, z], 0.018, 4), ROPE);
  return parts;
}

// Niewidoczna pokrywa na wysokości burt. Zapisuje tylko głębię, po łodzi i postaciach, a przed wodą, więc fala wyższa niż pokład nie rysuje się wewnątrz kadłuba.
function makeWaterLid() {
  const points = [], index = [];
  for (let i = 0; i <= STATIONS; i++) {
    const s = (i / STATIONS) * 2 - 1, y = sheer(s) - 0.03;
    points.push(-halfBeam(s), y, s * HALF, halfBeam(s), y, s * HALF);
    if (i < STATIONS) index.push(2 * i, 2 * i + 2, 2 * i + 1, 2 * i + 1, 2 * i + 2, 2 * i + 3);
  }
  const geometry = new THREE.BufferGeometry().setIndex(index).setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ colorWrite: false }));
  mesh.renderOrder = 1;
  return mesh;
}

// Ster na prawej burcie. Środek układu to jego oś, rumpel sięga do sternika.
const [PIVOT_X, PIVOT_Y, PIVOT_Z] = BOAT.rudder, TILLER = BOAT.tiller;
const rudderParts = () => [
  [rod([0, 0.25, 0], [-0.06, -1.5, -0.25], 0.045, 6), SPAR], [box(0.05, 0.95, 0.34, -0.05, -1.2, -0.26), WOOD[0]],
  [rod([0, 0.18, 0], TILLER, 0.03, 6), SPAR], [box(0.22, 0.1, 0.16, 0.08, -0.05, 0), ROPE],
];
const oarGeometry = (random) => build([[rod([0, 0, -0.5], [0, 0, 2.5], 0.032, 5), WOOD[2]], [box(0.17, 0.03, 0.62, 0, 0, 2.65), WOOD[0]]], random).geometry;

// Żagiel: reja, zwinięte płótno i siatka, którą co klatkę układa wiatr.
const COLUMNS = 8, ROWS = 6;
function makeSail(random) {
  const group = new THREE.Group(), material = lowPolyMaterial(), quads = [];
  for (let i = 0; i < COLUMNS; i++) for (let j = 0; j < ROWS; j++) quads.push([i, j]);
  const geometry = paint(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(quads.length * 36), 3)), '#f0e4c8', random);
  const cloth = new THREE.Mesh(geometry, material), yard = build([[new THREE.CylinderGeometry(0.06, 0.06, BOAT.yard, 6).rotateZ(Math.PI / 2), SPAR]], random);
  const roll = build([[new THREE.CylinderGeometry(0.16, 0.16, BOAT.yard - 0.4, 7).rotateZ(Math.PI / 2), '#e6d6b2'], ...[-1.4, -0.5, 0.5, 1.4].map((x) => [new THREE.CylinderGeometry(0.175, 0.175, 0.07, 7).rotateZ(Math.PI / 2).translate(x, 0, 0), ROPE])], random);
  yard.position.set(0, BOAT.sailTop + 0.06, 0.14);
  cloth.castShadow = cloth.receiveShadow = true;
  cloth.frustumCulled = false;
  group.add(cloth, yard, roll);
  // open: ile płótna jest rozwinięte 0-1, belly: wybrzuszenie w metrach, flutter: drganie pod wiatr
  function shape(open, belly, flutter, time) {
    cloth.visible = open > 0.02;
    roll.position.set(0, BOAT.sailTop - 0.1, 0.16);
    roll.scale.set(1, lerp(1, 0.35, open), lerp(1, 0.35, open));
    if (!cloth.visible) return;
    const bottom = lerp(BOAT.sailTop, BOAT.sailBottom, open), { array } = geometry.attributes.position;
    const at = (i, j) => {
      const u = i / COLUMNS, v = j / ROWS, arch = Math.sin(u * Math.PI);
      return [(u - 0.5) * (BOAT.yard - 0.3) * (1 - 0.08 * v), lerp(BOAT.sailTop, bottom, v) + 0.14 * v * arch * open,
        0.16 + belly * arch * Math.sin(v * Math.PI * 0.62) + flutter * v * Math.sin(time * 9 + u * 7 + v * 4)];
    };
    let n = 0;
    for (const [i, j] of quads) {
      const a = at(i, j), b = at(i + 1, j), c = at(i + 1, j + 1), d = at(i, j + 1);
      for (const p of [a, b, c, a, c, d, a, c, b, a, d, c]) for (const v of p) array[n++] = v;
    }
    geometry.attributes.position.needsUpdate = true;
  }
  return { group, shape };
}

// ---------- łódź ----------

// Punkty pod kadłubem, z których bierze się kołysanie: [x, z] i sumy kwadratów odległości od środka.
const FLOATS = [-4, -2, 0, 2, 4].flatMap((z) => [[-0.9, z], [0.9, z]]);
const FLOATS_WIDE = FLOATS.reduce((sum, [x]) => sum + x * x, 0), FLOATS_LONG = FLOATS.reduce((sum, [, z]) => sum + z * z, 0);

// dock: { x, z, yaw } miejsce przy pomoście, solids: pomost, w który łódź może uderzyć, moorings: cumy
export function createBoat(scene, { x, z, yaw, solids, moorings }) {
  const random = rng(BOAT.seed), root = new THREE.Group(), hull = build(hullParts(), random), rudder = build(rudderParts(), random), canvas = makeSail(random);
  const oars = new THREE.InstancedMesh(oarGeometry(random), lowPolyMaterial(), BOAT.oars.length * 2);
  root.rotation.order = 'YXZ';
  rudder.position.set(PIVOT_X, PIVOT_Y, PIVOT_Z);
  oars.castShadow = true;
  oars.frustumCulled = false;
  root.add(hull, rudder, canvas.group, oars, makeWaterLid());
  scene.add(root);

  // Stan, który widać na ekranie. tiltX, tiltZ i state.y: kołysanie na falach, liczy je każdy u siebie. pace: prędkość 0-1, od której zależy jego siła.
  const state = { x, z, yaw, vx: 0, vz: 0, turn: 0, rudder: 0, gear: 0 };
  let tiltX = 0, tiltZ = 0, pace = 0, sin = Math.sin(yaw), cos = Math.cos(yaw), time = 0;
  let open = 0, belly = 0, brace = 0, rowing = 0, stroke = 0;

  // ---------- pokład ----------

  const toLocal = (x, z) => ({ x: (x - state.x) * cos - (z - state.z) * sin, z: (x - state.x) * sin + (z - state.z) * cos });
  const toWorld = (x, z) => ({ x: state.x + x * cos + z * sin, z: state.z - x * sin + z * cos });
  // Wysokość punktu łodzi (x, y, z) nad średnim poziomem morza.
  const heightOf = (x, y, z) => state.y + (x * Math.sin(tiltZ) + y * Math.cos(tiltZ)) * Math.cos(tiltX) - z * Math.sin(tiltX);
  const FOOT = WORLD.footRadius, STEP = WORLD.stepHeight, { railWidth: RAIL, bodyRadius: BODY, deckEnd: END } = BOAT;
  const onBench = (b, x, z, reach) => Math.abs(x - b.x) < b.halfX + reach && Math.abs(z - b.z) < b.halfZ + reach;

  // Na czym stoją tu stopy: burta, ławka albo pokład. Bez łodzi pod nogami null.
  function supportAt(worldX, worldZ, y) {
    const { x, z } = toLocal(worldX, worldZ);
    if (Math.abs(z) >= HALF - 0.05) return null;
    const s = z / HALF, over = Math.abs(x) - halfBeam(s);
    if (over > FOOT) return null;
    const rail = heightOf(x, sheer(s), z);
    if (y >= rail - STEP && over > -RAIL) return rail;
    if (over > 0) return null;
    const bench = heightOf(x, BENCH_TOP, z);
    return y >= bench - STEP && BENCHES.some((b) => onBench(b, x, z, FOOT)) ? bench : heightOf(x, DECK, z);
  }

  // Trzyma pasażera na pokładzie, a kogoś w wodzie poza kadłubem. Zwraca true, gdy kogoś przesunęła.
  function push(pos, falling) {
    const local = toLocal(pos.x, pos.z);
    if (Math.abs(local.x) > 2.2 || Math.abs(local.z) > 6) return false;
    const s = clamp(local.z / HALF, -1, 1), before = { ...local }, over = Math.abs(local.x) - halfBeam(s);
    const inside = over < 0 && Math.abs(local.z) < HALF - 0.1 && pos.y > heightOf(local.x, DECK, local.z) - 0.6;
    if (Math.abs(local.z) < HALF && pos.y >= heightOf(local.x, sheer(s), local.z) - STEP) pushRound(local, 0, 0, BOAT.mastRadius + BODY); // nad burtą przejście jest wolne
    else if (inside) {
      if (pos.y < heightOf(local.x, BENCH_TOP, local.z) - STEP) for (const b of BENCHES) pushFromBench(local, b);
      pushRound(local, 0, 0, BOAT.mastRadius + BODY);
      local.z = clamp(local.z, -END, END);
      const limit = Math.max(0.02, halfBeam(local.z / HALF) - BODY);
      local.x = clamp(local.x, -limit, limit);
    } else for (let i = 0; i < 3; i++) {
      let nearest = null, deepest = 1e-6;
      for (const o of OUTLINE) {
        const depth = o.radius + PLAYER.radius - Math.hypot(local.x, local.z - o.z);
        if (depth > deepest) [nearest, deepest] = [o, depth];
      }
      if (nearest) pushRound(local, 0, nearest.z, nearest.radius + PLAYER.radius);
    }
    let dx = local.x - before.x, dz = local.z - before.z;
    const distance = Math.hypot(dx, dz);
    if (distance < 1e-6) return false;
    const slow = falling && !inside ? Math.min(1, WORLD.slidePush / distance) : 1; // spadający obok zsuwa się łagodnie
    dx *= slow;
    dz *= slow;
    pos.x += dx * cos + dz * sin;
    pos.z += dz * cos - dx * sin;
    return slow === 1;
  }
  function pushRound(local, x, z, reach) {
    const dx = local.x - x, dz = local.z - z, d = Math.hypot(dx, dz);
    if (d >= reach) return;
    local.x = x + (d > 0 ? dx / d : 1) * reach;
    local.z = z + (d > 0 ? dz / d : 0) * reach;
  }
  function pushFromBench(local, b) {
    const nearX = clamp(local.x, b.x - b.halfX, b.x + b.halfX), nearZ = clamp(local.z, b.z - b.halfZ, b.z + b.halfZ);
    if (nearX !== local.x || nearZ !== local.z) pushRound(local, nearX, nearZ, BODY);
    else local.z = b.z + Math.sign(local.z - b.z || 1) * (b.halfZ + BODY);
  }
  // Metry od burty, ujemne na pokładzie.
  function distanceTo(pos) {
    const { x, z } = toLocal(pos.x, pos.z);
    return Math.min(...OUTLINE.map((o) => Math.hypot(x, z - o.z) - o.radius));
  }

  const inSail = (x, y, z, margin) => {
    if (open < 0.1 || y > BOAT.sailTop + margin || y < lerp(BOAT.sailTop, BOAT.sailBottom, open) - margin) return false;
    const c = Math.cos(brace), n = Math.sin(brace), wide = x * c - z * n, deep = x * n + z * c;
    return Math.abs(wide) < BOAT.yard / 2 - 0.15 + margin && Math.abs(deep - 0.16 - belly * 0.6) < 0.12 + margin;
  };
  function inHull(x, y, z, margin) {
    if (Math.abs(z) > HALF) return false;
    const s = z / HALF, over = Math.abs(x) - halfBeam(s);
    return y > keel(s) && over < 0.07 + margin && (y < DECK + margin || (over > -0.07 - margin && y < sheer(s) + margin));
  }
  // Punkt świata w układzie przechylonej łodzi. Czubek masztu wychyla się o ponad metr, więc samo toLocal() tu nie wystarcza.
  const toHull = new THREE.Matrix4(), probe = new THREE.Vector3();
  const deck = {
    surface: 'wood', supportAt, push,
    // Kamera nie wchodzi w kadłub ani w żagiel, ale maszt i cienkie dzioby omija, bo ciągle by przez nie skakała.
    blocksCamera(x, y, z, margin) {
      const local = probe.set(x, y, z).applyMatrix4(toHull);
      return Math.abs(local.x) < 4 && Math.abs(local.z) < 6 && (inHull(local.x, local.y, local.z, margin) || inSail(local.x, local.y, local.z, margin));
    },
    stopsArrow(x, y, z) {
      const local = probe.set(x, y, z).applyMatrix4(toHull), up = local.y, far = Math.abs(local.z);
      if (Math.abs(local.x) > 4 || far > 6) return false;
      return inHull(local.x, up, local.z, 0) || inSail(local.x, up, local.z, 0) || (Math.hypot(local.x, local.z) < BOAT.mastRadius && up < DECK + BOAT.mast && up > 0)
        || (Math.abs(local.x) < 0.12 && far > 4.5 && far < 5.4 && up > -0.1 && up < 3);
    },
  };
  // Strzała wbita w łódź płynie razem z nią. Zwraca funkcję, która przestawia ją co klatkę.
  deck.carry = (pos, vel) => {
    const spot = root.worldToLocal(pos.clone()), way = vel.clone().applyQuaternion(root.quaternion.clone().invert());
    return () => {
      root.localToWorld(pos.copy(spot));
      vel.copy(way).applyQuaternion(root.quaternion);
    };
  };
  addSolids({ decks: [deck] });

  // ---------- kto liczy łódź ----------

  // term rośnie przy każdym przejęciu, a przy równym wygrywa mniejszy identyfikator, więc wszyscy zgadzają się co do jednego gracza.
  let owner = null, term = 0, termAge = 0, steered = false, silence = 0, sinceSent = Infinity, ownerLeft = false;
  let snapshots = []; // { t, x, z, yaw, vx, vz, turn, rudder, gear }
  const offset = { x: 0, z: 0, yaw: 0 }; // różnica przy zmianie gracza, znika płynnie
  let me = null;

  const mine = () => owner !== null && owner === me;
  function claim(extra) {
    term += termAge + extra;
    termAge = silence = 0;
    ownerLeft = false;
    if (!mine()) steered = false;
    owner = me;
    snapshots = [];
    offset.x = offset.z = offset.yaw = 0;
    sinceSent = Infinity;
  }

  // Gdy łódź została bez gracza, przejmuje ją ten z najmniejszym identyfikatorem. Następni czekają odrobinę dłużej, gdyby on nie mógł.
  function adopt(others) {
    if (mine() || me === null) return;
    const rank = others.filter((id) => id < me).length;
    if (silence > (ownerLeft ? BOAT.goneTime : BOAT.silentTime) + rank * BOAT.rankTime) {
      claim(1);
      state.gear = 0; // bez sternika łódź powoli staje
    }
  }

  // Pokazuje łódź sprzed NETWORK.delay, między dwoma znanymi stanami, a bez nowych chwilę przedłuża ruch.
  function follow(dt, now) {
    if (!snapshots.length) return;
    const t = now - NETWORK.delay;
    while (snapshots.length > 1 && snapshots[1].t <= t) snapshots.shift();
    const [a, b] = snapshots, k = b ? clamp((t - a.t) / (b.t - a.t), 0, 1) : 0, ahead = b ? 0 : clamp(t - a.t, 0, BOAT.maxGuess) / 1000;
    const mix = (key) => (b ? lerp(a[key], b[key], k) : a[key]), fade = Math.exp(-BOAT.blend * dt);
    for (const key in offset) offset[key] *= fade;
    state.x = mix('x') + a.vx * ahead + offset.x;
    state.z = mix('z') + a.vz * ahead + offset.z;
    state.yaw = wrapAngle(a.yaw + (b ? wrapAngle(b.yaw - a.yaw) * k : a.turn * ahead) + offset.yaw);
    for (const key of ['vx', 'vz', 'turn', 'rudder']) state[key] = mix(key);
    state.gear = a.gear;
  }

  // ---------- co widać ----------

  const oarMatrix = new THREE.Matrix4(), oarTurn = new THREE.Quaternion(), oarSize = new THREE.Vector3(), oarAt = new THREE.Vector3(), euler = new THREE.Euler(0, 0, 0, 'YXZ');
  function show(dt, seaTime) {
    [sin, cos] = [Math.sin(state.yaw), Math.cos(state.yaw)];
    // Płaszczyzna najlepiej dopasowana do fali pod całym kadłubem: krótkie fale się uśredniają i łódź rusza się ciężko.
    let rise = 0, along = 0, across = 0;
    for (const [x, z] of FLOATS) {
      const at = toWorld(x, z), y = waveHeight(at.x, at.z, seaTime);
      rise += y / FLOATS.length;
      along += (y * z) / FLOATS_LONG;
      across += (y * x) / FLOATS_WIDE;
    }
    pace = damp(pace, Math.min(1, Math.hypot(state.vx, state.vz) / BOAT.swaySpeed), BOAT.swayBlend, dt);
    const sway = lerp(...BOAT.sway, pace);
    tiltX = damp(tiltX, -Math.atan(along) * sway, BOAT.tiltBlend, dt);
    tiltZ = damp(tiltZ, Math.atan(across) * sway, BOAT.tiltBlend, dt);
    state.y = rise;
    root.position.set(state.x, rise, state.z);
    root.rotation.set(tiltX, state.yaw, tiltZ);

    const { sail: sheet = 0, speed } = gearOf(state.gear), angle = wrapAngle(windAt(seaTime) - state.yaw), power = sailPower(angle);
    open = damp(open, sheet, BOAT.sailSpeed, dt);
    belly = damp(belly, 0.62 * power * Math.sqrt(open), 2, dt);
    brace = damp(brace, clamp(angle / 2, -BOAT.braceMax, BOAT.braceMax), 1.5, dt); // reja ustawia się między kursem a wiatrem
    canvas.group.rotation.y = brace;
    canvas.shape(open, belly, 0.02 + 0.09 * (1 - Math.min(1, power / 0.3)), time);
    rudder.rotation.y = -state.rudder * BOAT.rudderTurn;

    const pulling = speed !== 0 && !sheet;
    rowing = damp(rowing, pulling ? 1 : 0, 4, dt);
    if (pulling) stroke = (stroke + Math.sign(speed) * BOAT.strokes * dt) % 1;
    oars.visible = rowing > 0.03;
    if (oars.visible) BOAT.oars.forEach((z, i) => [-1, 1].forEach((side, k) => {
      const turn = stroke * 2 * Math.PI, reach = 0.42 * Math.cos(turn), dip = 0.3 - 0.13 * Math.sin(turn); // pióro w wodzie, gdy idzie do tyłu
      euler.set(dip, side * (Math.PI / 2 - reach), 0);
      oarMatrix.compose(oarAt.set(side * halfBeam(z / HALF), sheer(z / HALF) + 0.05, z), oarTurn.setFromEuler(euler), oarSize.set(1, 1, rowing));
      oars.setMatrixAt(i * 2 + k, oarMatrix);
    }));
    oars.instanceMatrix.needsUpdate = true;
    moorings.visible = Math.hypot(state.x - x, state.z - z) < 0.25 && Math.abs(wrapAngle(state.yaw - yaw)) < 0.05 && state.gear === 0;
    root.updateMatrixWorld(true);
    toHull.copy(root.matrixWorld).invert();
  }

  const { helm } = BOAT, tillerAt = new THREE.Vector3();
  show(0, 0);
  return {
    root, state, deck, toLocal, toWorld, heightOf, distanceTo, supportAt,
    get owner() { return owner; },
    get term() { return term; },
    get mine() { return mine(); },
    get steering() { return mine() && steered; }, // czy ster trzymamy my
    // Kto trzyma ster: identyfikator gracza albo null.
    get helmsman() { return steered ? owner : null; },
    get open() { return open; },
    get tilt() { return { x: tiltX, z: tiltZ }; },
    // Miejsce sternika i koniec rumpla, za który trzyma.
    helmPlace: () => toWorld(helm.x, helm.z),
    get helmHeight() { return heightOf(helm.x, DECK, helm.z); },
    tiller: () => rudder.localToWorld(tillerAt.set(...TILLER)),
    // Kąt wiatru względem dziobu i siła, jaką daje teraz żagiel.
    windInfo(seaTime) {
      const angle = wrapAngle(windAt(seaTime) - state.yaw);
      return { angle, power: sailPower(angle) };
    },
    setMe(id) { me = id; },

    // Przejęcie i oddanie steru. Zwraca false, gdy ktoś już steruje.
    takeHelm() {
      if (me === null || steered) return false;
      claim(1);
      steered = true;
      return true;
    },
    dropHelm() {
      if (!mine()) return;
      steered = false;
      state.gear = 0;
      sinceSent = Infinity;
    },
    shiftGear(by) {
      if (!mine() || !steered) return;
      state.gear = clamp(state.gear + by, -1, MAX_GEAR);
      sinceSent = Infinity;
    },

    // Ktoś dołączył. Odnowione przejęcie jest ważniejsze niż łódź, którą nowy gracz zdążył uznać za swoją.
    renew() { if (mine()) claim(0); },

    receive(id, data, now = performance.now()) {
      const next = parseBoat(data);
      if (!next || id === me) return;
      const same = id === owner && next.term === term;
      if (!same && (next.term < term || (next.term === term && owner !== null && id > owner))) return;
      if (!same) {
        const near = Math.hypot(next.x - state.x, next.z - state.z) < NETWORK.jump;
        offset.x = near ? state.x - next.x : 0;
        offset.z = near ? state.z - next.z : 0;
        offset.yaw = near ? wrapAngle(state.yaw - next.yaw) : 0;
        [owner, term, termAge] = [id, next.term, 0];
        snapshots = [];
      }
      steered = next.steered;
      silence = 0;
      ownerLeft = false;
      const last = snapshots.at(-1);
      if (last && Math.hypot(next.x - last.x, next.z - last.z) > NETWORK.jump) snapshots = [];
      snapshots.push({ ...next, t: now });
      if (snapshots.length > NETWORK.maxStates) snapshots.shift();
    },

    // Gracz wyszedł z gry.
    leave(id) {
      if (id !== owner || mine()) return;
      ownerLeft = true;
      steered = false;
      silence = 0;
    },

    // Wiadomość dla innych albo null, gdy nic się nie dzieje. dt: czas od poprzedniego pytania.
    message(dt) {
      if (!mine()) return null;
      sinceSent += dt;
      const still = !steered && Math.hypot(state.vx, state.vz) < 0.02 && Math.abs(state.turn) < 0.005;
      if (still && sinceSent < BOAT.restInterval) return null;
      sinceSent = 0;
      const { x, z, yaw, vx, vz, turn, rudder, gear } = state;
      return { t: 'boat', term, steered, gear, ...Object.fromEntries(Object.entries({ x, z, yaw, vx, vz, turn, rudder }).map(([key, v]) => [key, round(v)])) };
    },

    // steering: ster sternika, others: identyfikatory widocznych graczy albo null poza grą
    update(dt, seaTime, { steering = 0, others = null, now = performance.now() } = {}) {
      time += dt;
      if (others) {
        silence += dt;
        termAge += dt;
        adopt(others);
        if (mine()) sail(state, steered ? steering : 0, windAt(seaTime), dt, solids);
        else follow(dt, now);
      }
      show(dt, seaTime);
    },
  };
}
