// Zasady żeglowania: kształt kadłuba, wiatr, biegi, bezwładność, zderzenia i sprawdzanie stanu łodzi z sieci.
// Bez grafiki, dzięki czemu testy liczą te zasady wprost. Układ łodzi: +Z dziób, +X lewa burta, linia wody na y = 0.
import { inlandOf, islands } from './coast.js';
import { BOAT, WALL, WIND, WORLD } from './config.js';

const clamp = (v, low, high) => Math.min(high, Math.max(low, v));
export const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// ---------- kadłub ----------

export const HULL = { half: 4.6, deck: 0.24 };
// s: miejsce na długości od -1 (rufa) do 1 (dziób). Połowa szerokości, wysokość burty i dno.
export const halfBeam = (s) => 1.2 * Math.max(0, 1 - Math.abs(s) ** 2.6) ** 0.75 + 0.05;
export const sheer = (s) => 0.78 + 0.95 * Math.abs(s) ** 3;
export const keel = (s) => -0.42 + 0.75 * Math.abs(s) ** 5;

// Obrys z góry jako koła: { z, radius }. Tym łódź zderza się z lądem i pomostem, a gracz w wodzie z łodzią.
export const OUTLINE = [
  ...Array.from({ length: 12 }, (_, i) => { const z = -4.4 + i * 0.8; return { z, radius: halfBeam(z / HULL.half) }; }),
  { z: 5, radius: 0.25 }, { z: -5, radius: 0.25 },
];

// ---------- wiatr ----------

// Dokąd wieje wiatr, w chwili wspólnego czasu morza. Suma dwóch powolnych wahań, więc u wszystkich jest taki sam.
export const windAt = (time) => wrapAngle(WIND.start + WIND.swings.reduce((sum, [size, period]) => sum + size * Math.sin((2 * Math.PI * time) / period), 0));

// Jaką część siły daje żagiel przy wietrze pod kątem `angle` do kursu: 1 z wiatrem, WIND.side z boku, 0 pod wiatr.
export function sailPower(angle) {
  const along = Math.cos(angle), dead = Math.cos(WIND.deadAngle);
  return along >= 0 ? WIND.side + (1 - WIND.side) * along : WIND.side * clamp(1 - along / dead, 0, 1);
}

// ---------- ruch ----------

export const gearOf = (gear) => BOAT.gears[gear + 1]; // biegi: -1 wstecz, 0 stop, 1 wiosła, 2 pół żagla, 3 pełny żagiel
export const MAX_GEAR = BOAT.gears.length - 2;

// Przesuwa łódź o `dt`. boat: { x, z, yaw, vx, vz, turn, rudder, gear }, steering: -1 w prawo, 1 w lewo.
// dock: przeszkody oprócz lądu i ściany: { boxes, circles }.
export function sail(boat, steering, wind, dt, dock) {
  for (let left = dt; left > 1e-9; left -= BOAT.step) move(boat, steering, wind, Math.min(left, BOAT.step), dock);
}

function move(boat, steering, wind, dt, dock) {
  const { speed, sail: sheet = 0 } = gearOf(boat.gear), sin = Math.sin(boat.yaw), cos = Math.cos(boat.yaw);
  const target = speed * (sheet ? sailPower(wrapAngle(wind - boat.yaw)) : 1);
  let along = boat.vx * sin + boat.vz * cos, aside = boat.vx * cos - boat.vz * sin;
  along += (target - along) * (1 - Math.exp(-(target === 0 ? BOAT.drag : BOAT.push) * dt));
  aside *= Math.exp(-BOAT.sideDrag * dt); // kadłub prawie nie jedzie bokiem, ale w skręcie chwilę się ślizga

  boat.rudder += clamp(steering - boat.rudder, -BOAT.rudderSpeed * dt, BOAT.rudderSpeed * dt);
  // Ster działa tym mocniej, im szybciej łódź płynie. Na wiosłach da się też obrócić prawie w miejscu.
  const grip = Math.max(Math.min(1, Math.abs(along) / BOAT.turnSpeed), speed && !sheet ? BOAT.oarTurn : 0);
  boat.turn += (boat.rudder * grip * BOAT.turnRate - boat.turn) * (1 - Math.exp(-BOAT.turnPush * dt));
  boat.yaw = wrapAngle(boat.yaw + boat.turn * dt);
  boat.vx = along * sin + aside * cos;
  boat.vz = along * cos - aside * sin;
  boat.x += boat.vx * dt;
  boat.z += boat.vz * dt;
  collide(boat, dock);
}

// Tak daleko od linii wody jest dość głęboko, żeby kadłub nie szorował po dnie.
const SHOAL = (BOAT.draught / WORLD.shallow.depth) * WORLD.shallow.width;

// Jak głęboko koło (x, z, r) siedzi w przeszkodzie i w którą stronę je wypchnąć.
function* contacts(x, z, r, { boxes, circles }) {
  for (const island of islands) {
    const depth = inlandOf(island, x, z) + SHOAL + r, away = Math.hypot(x - island.x, z - island.z);
    if (depth > 0) yield [depth, (x - island.x) / away, (z - island.z) / away];
  }
  const out = Math.hypot(x - WALL.x, z - WALL.z);
  if (out + r > WALL.radius) yield [out + r - WALL.radius, (WALL.x - x) / out, (WALL.z - z) / out];
  for (const o of circles) {
    const dx = x - o.x, dz = z - o.z, away = Math.hypot(dx, dz) || 1;
    if (away < o.radius + r) yield [o.radius + r - away, dx / away, dz / away];
  }
  for (const b of boxes) {
    const lx = (x - b.x) * b.cos - (z - b.z) * b.sin, lz = (x - b.x) * b.sin + (z - b.z) * b.cos;
    let dx = lx - clamp(lx, -b.halfX, b.halfX), dz = lz - clamp(lz, -b.halfZ, b.halfZ), depth = r - Math.hypot(dx, dz);
    if (depth <= 0) continue;
    if (dx === 0 && dz === 0) { // środek koła w pomoście: najkrótszą drogą na zewnątrz
      const sideX = b.halfX - Math.abs(lx), sideZ = b.halfZ - Math.abs(lz);
      if (sideX < sideZ) dx = Math.sign(lx) || 1;
      else dz = Math.sign(lz) || 1;
      depth = r + Math.min(sideX, sideZ);
    }
    const length = Math.hypot(dx, dz);
    yield [depth, (dx * b.cos + dz * b.sin) / length, (dz * b.cos - dx * b.sin) / length];
  }
}

// Wypycha łódź z przeszkód. Uderzenie dziobem albo rufą też ją obraca, a prędkość w stronę przeszkody znika.
function collide(boat, dock) {
  for (let pass = 0; pass < 8; pass++) {
    let deepest = null;
    for (const { z, radius } of OUTLINE) {
      const rx = z * Math.sin(boat.yaw), rz = z * Math.cos(boat.yaw);
      for (const [depth, nx, nz] of contacts(boat.x + rx, boat.z + rz, radius, dock))
        if (!deepest || depth > deepest.depth) deepest = { depth, nx, nz, rx, rz };
    }
    if (!deepest || deepest.depth < 1e-4) return;
    const { depth, nx, nz, rx, rz } = deepest, arm = rz * nx - rx * nz, share = 1 / (1 + (arm * arm) / BOAT.inertia);
    boat.x += nx * depth * share;
    boat.z += nz * depth * share;
    boat.yaw = wrapAngle(boat.yaw + ((depth * arm) / BOAT.inertia) * share);
    const into = boat.vx * nx + boat.vz * nz;
    if (into < 0) {
      boat.vx -= nx * into;
      boat.vz -= nz * into;
    }
    if (boat.turn * arm < 0) boat.turn *= 0.5;
  }
}

// ---------- sieć ----------

// Stan łodzi od gracza, który ją liczy, albo null, gdy cokolwiek się nie zgadza.
// term: ważniejszość tego przejęcia łodzi (wygrywa większa), steered: czy nadawca trzyma ster.
export function parseBoat(data) {
  const { term, x, z, yaw, vx, vz, turn, rudder, gear, steered } = data ?? {};
  if (![term, x, z, yaw, vx, vz, turn, rudder].every((v) => Number.isFinite(v)) || typeof steered !== 'boolean') return null;
  if (!Number.isInteger(gear) || gear < -1 || gear > MAX_GEAR || term < 0 || term > 1e9) return null;
  if (Math.hypot(x - WALL.x, z - WALL.z) > WALL.radius || Math.hypot(vx, vz) > BOAT.maxSpeed || Math.abs(turn) > 2 || Math.abs(rudder) > 1) return null;
  return { term, steered, x, z, yaw: wrapAngle(yaw), vx, vz, turn, rudder, gear };
}
