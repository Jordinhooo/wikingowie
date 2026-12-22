// Zasady walki: zamach i cios, blok, stamina, ogłuszenie, śmierć i sprawdzanie zdarzeń z sieci.
// Bez grafiki i bez three, dzięki czemu testy liczą te zasady wprost.
import { ANIMATION, COMBAT, JUMP, PLAYER, WEAPONS } from './config.js';

export const POSE = { free: 0, block: 1, stunned: 2, dead: 3, windupLight: 4, windupHeavy: 5 };
export const PROTECTED = 8; // dodawane do pozy, gdy postać jest nietykalna

export const attackOf = (heavy, weapon = 'sword') => WEAPONS[weapon][heavy ? 'heavy' : 'light'];
export const isWeapon = (key) => typeof key === 'string' && Object.hasOwn(WEAPONS, key) && WEAPONS[key].ready;

// Kierunek od `from` do celu, gdy cel jest w zasięgu, w kącie ciosu i na podobnej wysokości. W przeciwnym razie null.
export function aim(from, yaw, to, reach, arc) {
  const dx = to.x - from.x, dz = to.z - from.z, distance = Math.hypot(dx, dz);
  const facing = { x: Math.sin(yaw), z: Math.cos(yaw) };
  if (distance > reach || Math.abs(to.y - from.y) >= COMBAT.reachHeight) return null;
  if (distance < 0.001) return facing;
  const direction = { x: dx / distance, z: dz / distance };
  return direction.x * facing.x + direction.z * facing.z >= Math.cos(arc / 2) ? direction : null;
}

// Moment klipu Attack. Zamach dochodzi do uniesionej broni i tam czeka, cios rusza z tego miejsca.
// Ruchy włóczni i topora liczą się na tej samej skali, więc trafienie zawsze wypada w chwili clip.hit.
export function swingClipTime({ heavy, phase, time, weapon }) {
  const { windup, hitAt, duration } = attackOf(heavy, weapon), clip = ANIMATION.attackClip;
  const between = (a, b, k) => a + (b - a) * Math.min(1, k);
  if (phase === 'windup') return between(0, clip.windup, time / windup);
  if (time <= hitAt) return between(clip.windup, clip.hit, time / hitAt);
  return between(clip.hit, clip.end, (time - hitAt) / (duration - hitAt));
}

// Stan jednego gracza. Każdy liczy tylko własny.
export function createFighter() {
  let weapon = 'sword', swing = null; // { weapon, heavy, phase: 'windup' | 'strike', time }
  let blocking = false, stunLeft = 0, lockLeft = 0, deadLeft = 0, protectedLeft = 0;
  let sinceSpend = Infinity, sinceHurt = Infinity, pushX = 0, pushZ = 0;

  const winding = () => swing?.phase === 'windup';
  const ownAttack = (heavy) => attackOf(heavy, weapon);
  const helpless = () => deadLeft > 0 || stunLeft > 0;

  function spend(amount) {
    fighter.stamina -= amount;
    sinceSpend = 0;
  }

  // Odrzut o `distance` metrów: prędkość startowa jest taka, żeby po wygaśnięciu wyszła dokładnie ta droga.
  function shove(dx, dz, distance) {
    pushX += dx * distance * COMBAT.pushFade;
    pushZ += dz * distance * COMBAT.pushFade;
  }

  function respawn() {
    fighter.health = PLAYER.health;
    fighter.stamina = PLAYER.stamina;
    deadLeft = stunLeft = lockLeft = pushX = pushZ = 0;
    protectedLeft = COMBAT.protection;
    sinceSpend = sinceHurt = Infinity;
  }

  const fighter = {
    health: PLAYER.health,
    stamina: PLAYER.stamina,
    kills: 0,
    deaths: 0,
    get weapon() { return weapon; },
    setWeapon(key) {
      swing = null;
      weapon = key;
    },
    get swing() { return swing; },
    get winding() { return winding(); },
    get blocking() { return blocking; },
    get stunned() { return stunLeft > 0; },
    get dead() { return deadLeft > 0; },
    get deadLeft() { return deadLeft; },
    get protected() { return protectedLeft > 0; },
    get anim() {
      let pose = POSE.free;
      if (deadLeft > 0) pose = POSE.dead;
      else if (stunLeft > 0) pose = POSE.stunned;
      else if (blocking) pose = POSE.block;
      else if (winding()) pose = swing.heavy ? POSE.windupHeavy : POSE.windupLight;
      return pose + (protectedLeft > 0 ? PROTECTED : 0);
    },
    // Ile z prędkości zostaje: 0 bez kontroli, mniej w zamachu.
    get speedFactor() {
      if (helpless()) return 0;
      return winding() ? ownAttack(swing.heavy).windupSpeed : 1;
    },

    // Zaczyna zamach. Staminę pobiera dopiero cios. 'started', 'tired' (za mało staminy) albo 'busy'
    startWindup(heavy) {
      if (helpless() || lockLeft > 0 || swing) return 'busy';
      if (fighter.stamina < ownAttack(heavy).stamina) return 'tired';
      blocking = false;
      swing = { weapon, heavy, phase: 'windup', time: 0 };
      return 'started';
    },

    // Opuszcza miecz bez ciosu. Wyprowadzonego ciosu nie da się już cofnąć.
    cancelWindup() {
      if (!winding()) return false;
      swing = null;
      return true;
    },

    // Skok w trakcie zamachu nie może zabrać staminy, której potrzebuje cios.
    startJump() {
      if (helpless()) return 'busy';
      if (fighter.stamina < JUMP.stamina + (winding() ? ownAttack(swing.heavy).stamina : 0)) return 'tired';
      spend(JUMP.stamina);
      blocking = false;
      return 'started';
    },

    // released i hit: { heavy } w chwili wyprowadzenia ciosu i w chwili trafienia, respawned: true w chwili odrodzenia
    update(dt, { block = false, holding = false, grounded = true } = {}) {
      const result = { released: null, hit: null, respawned: false };
      if (deadLeft > 0) {
        deadLeft -= dt;
        if (deadLeft <= 0) {
          respawn();
          result.respawned = true;
        }
        return result;
      }
      protectedLeft = Math.max(0, protectedLeft - dt);
      stunLeft = Math.max(0, stunLeft - dt);
      lockLeft = Math.max(0, lockLeft - dt);
      sinceSpend += dt;
      sinceHurt += dt;

      if (swing) {
        const { heavy } = swing, attack = ownAttack(heavy);
        let before = swing.time;
        swing.time += dt;
        if (winding() && !holding && swing.time >= attack.windup) {
          // Po krótkim kliknięciu cios rusza dokładnie z końcem zamachu, a po trzymaniu od razu w tej klatce.
          swing = { weapon, heavy, phase: 'strike', time: before >= attack.windup ? dt : swing.time - attack.windup };
          before = 0;
          spend(attack.stamina);
          result.released = { heavy };
        }
        if (swing.phase === 'strike') {
          if (before < attack.hitAt && swing.time >= attack.hitAt) result.hit = { heavy };
          if (swing.time >= attack.duration) swing = null;
        }
      }

      blocking = block && grounded && !swing && stunLeft === 0;
      if (!winding() && sinceSpend > COMBAT.staminaDelay)
        fighter.stamina = Math.min(PLAYER.stamina, fighter.stamina + (blocking ? COMBAT.staminaRegenBlocking : COMBAT.staminaRegen) * dt);
      if (sinceHurt > COMBAT.healthDelay) fighter.health = Math.min(PLAYER.health, fighter.health + COMBAT.healthRegen * dt);
      return result;
    },

    // (dx, dz): kierunek od atakującego do nas, yaw: dokąd patrzymy, by: broń atakującego. Zwraca null, gdy cios nic nie robi.
    takeHit(heavy, dx, dz, yaw, by = 'sword') {
      if (deadLeft > 0 || protectedLeft > 0) return null;
      const attack = attackOf(heavy, by), { shield, blockPass } = WEAPONS[weapon];
      const covered = blocking && -(dx * Math.sin(yaw) + dz * Math.cos(yaw)) >= Math.cos(COMBAT.blockArc / 2);
      const blocked = covered && fighter.stamina >= attack.blockedStamina, broken = covered && !blocked;
      const damage = !blocked ? attack.damage : shield ? attack.blockedDamage : attack.damage * blockPass;
      if (covered) spend(blocked ? attack.blockedStamina : fighter.stamina);
      if (damage > 0) sinceHurt = 0;
      fighter.health = Math.max(0, fighter.health - damage);
      if (!blocked) shove(dx, dz, attack.push); // blokujący stoi, odrzuci się atakujący
      const killed = fighter.health === 0;
      if (broken) stunLeft = COMBAT.stun;
      if (killed) {
        fighter.deaths++;
        deadLeft = COMBAT.respawnTime;
        stunLeft = 0;
      }
      if (broken || killed) {
        swing = null;
        blocking = false;
      }
      return { damage, blocked, broken, killed };
    },

    // Nasz cios trafił w blok: (dx, dz) to kierunek od blokującego do nas.
    bounceOff(heavy, dx, dz) {
      if (deadLeft > 0) return;
      shove(dx, dz, ownAttack(heavy).recoil);
      lockLeft = COMBAT.recoilLock;
      fighter.cancelWindup();
    },

    // Droga odrzutu w tej klatce: prędkość gaśnie wykładniczo.
    pushStep(dt) {
      const fade = Math.exp(-COMBAT.pushFade * dt), share = (1 - fade) / COMBAT.pushFade;
      const step = { x: pushX * share, z: pushZ * share };
      pushX *= fade;
      pushZ *= fade;
      return step;
    },
  };
  return fighter;
}

const isId = (v) => typeof v === 'string' && v.length > 0 && v.length <= 64;
const isFlag = (v) => typeof v === 'boolean';

// Zdarzenie z sieci albo null, gdy cokolwiek się nie zgadza.
export function parseEvent(data) {
  if (data === null || typeof data !== 'object') return null;
  const { t, heavy, weapon, to, dx, dz, by, dmg, blocked, broken } = data;
  if (t === 'windup' || t === 'strike') return isFlag(heavy) ? { t, heavy } : null;
  if (t === 'cancel') return { t };
  if (t === 'death') return isId(by) ? { t, by } : null;
  if (t === 'hurt') {
    const valid = isId(by) && Number.isFinite(dmg) && dmg >= 0 && dmg <= PLAYER.health && isFlag(blocked) && isFlag(broken);
    return valid ? { t, by, dmg, blocked, broken } : null;
  }
  if (t === 'hit') {
    if (!isFlag(heavy) || !isWeapon(weapon) || !isId(to) || !Number.isFinite(dx) || !Number.isFinite(dz)) return null;
    const length = Math.hypot(dx, dz);
    return length > 0.5 && length < 1.5 ? { t, to, weapon, heavy, dx: dx / length, dz: dz / length } : null;
  }
  return null;
}
