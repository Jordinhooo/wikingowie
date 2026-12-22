// Zasady walki: ciosy, blok, stamina, ogłuszenie, śmierć i sprawdzanie zdarzeń z sieci.
// Bez grafiki i bez three, dzięki czemu testy liczą te zasady wprost.
import { ANIMATION, ATTACKS, COMBAT, PLAYER } from './config.js';

export const POSE = { free: 0, block: 1, stunned: 2, dead: 3 };
export const PROTECTED = 4; // dodawane do pozy, gdy postać jest nietykalna

export const attackOf = (heavy) => (heavy ? ATTACKS.heavy : ATTACKS.light);

// Kierunek od `from` do celu, gdy cel jest w zasięgu i w kącie ciosu. W przeciwnym razie null.
export function aim(from, yaw, to, reach, arc) {
  const dx = to.x - from.x, dz = to.z - from.z, distance = Math.hypot(dx, dz);
  const facing = { x: Math.sin(yaw), z: Math.cos(yaw) };
  if (distance > reach) return null;
  if (distance < 0.001) return facing;
  const direction = { x: dx / distance, z: dz / distance };
  return direction.x * facing.x + direction.z * facing.z >= Math.cos(arc / 2) ? direction : null;
}

// Moment klipu Attack dla czasu od początku ciosu: zamach, trafienie i powrót wypadają tam, gdzie w ATTACKS.
export function swingClipTime(heavy, time) {
  const attack = attackOf(heavy), clip = ANIMATION.attackClip;
  const points = [[0, 0], ...(attack.windup ? [[attack.windup, clip.windup]] : []), [attack.hitAt, clip.hit], [attack.duration, clip.end]];
  for (let i = 1; i < points.length; i++) {
    const [t0, c0] = points[i - 1], [t1, c1] = points[i];
    if (time <= t1) return c0 + ((time - t0) / (t1 - t0)) * (c1 - c0);
  }
  return clip.end;
}

// Stan jednego gracza. Każdy liczy tylko własny.
export function createFighter() {
  let swing = null, blocking = false, stunLeft = 0, deadLeft = 0, protectedLeft = 0;
  let sinceSpend = Infinity, sinceHurt = Infinity, pushX = 0, pushZ = 0;

  function respawn() {
    fighter.health = PLAYER.health;
    fighter.stamina = PLAYER.stamina;
    deadLeft = stunLeft = pushX = pushZ = 0;
    protectedLeft = COMBAT.protection;
    sinceSpend = sinceHurt = Infinity;
  }

  const fighter = {
    health: PLAYER.health,
    stamina: PLAYER.stamina,
    kills: 0,
    deaths: 0,
    get swing() { return swing; },
    get blocking() { return blocking; },
    get stunned() { return stunLeft > 0; },
    get dead() { return deadLeft > 0; },
    get deadLeft() { return deadLeft; },
    get protected() { return protectedLeft > 0; },
    get anim() {
      const pose = deadLeft > 0 ? POSE.dead : stunLeft > 0 ? POSE.stunned : blocking ? POSE.block : POSE.free;
      return pose + (protectedLeft > 0 ? PROTECTED : 0);
    },
    // Ile z prędkości zostaje: 0 bez kontroli, mniej w zamachu mocnego ataku.
    get speedFactor() {
      if (deadLeft > 0 || stunLeft > 0) return 0;
      return swing && swing.time < attackOf(swing.heavy).windup ? COMBAT.windupSpeed : 1;
    },

    // 'started', 'tired' (za mało staminy) albo 'busy'
    startAttack(heavy) {
      if (deadLeft > 0 || stunLeft > 0 || swing) return 'busy';
      const cost = attackOf(heavy).stamina;
      if (fighter.stamina < cost) return 'tired';
      fighter.stamina -= cost;
      sinceSpend = 0;
      blocking = false;
      swing = { heavy, time: 0 };
      return 'started';
    },

    // strike: { heavy } w chwili trafienia, respawned: true w chwili odrodzenia
    update(dt, wantsBlock) {
      if (deadLeft > 0) {
        deadLeft -= dt;
        if (deadLeft > 0) return { strike: null, respawned: false };
        respawn();
        return { strike: null, respawned: true };
      }
      protectedLeft = Math.max(0, protectedLeft - dt);
      stunLeft = Math.max(0, stunLeft - dt);
      sinceSpend += dt;
      sinceHurt += dt;
      let strike = null;
      if (swing) {
        const { hitAt, duration } = attackOf(swing.heavy), before = swing.time;
        swing.time += dt;
        if (before < hitAt && swing.time >= hitAt) strike = { heavy: swing.heavy };
        if (swing.time >= duration) swing = null;
      }
      blocking = wantsBlock && !swing && stunLeft === 0;
      if (sinceSpend > COMBAT.staminaDelay)
        fighter.stamina = Math.min(PLAYER.stamina, fighter.stamina + (blocking ? COMBAT.staminaRegenBlocking : COMBAT.staminaRegen) * dt);
      if (sinceHurt > COMBAT.healthDelay) fighter.health = Math.min(PLAYER.health, fighter.health + COMBAT.healthRegen * dt);
      return { strike, respawned: false };
    },

    // (dx, dz): kierunek od atakującego do nas, yaw: dokąd patrzymy. Zwraca null, gdy cios nic nie robi.
    takeHit(heavy, dx, dz, yaw) {
      if (deadLeft > 0 || protectedLeft > 0) return null;
      const attack = attackOf(heavy);
      const covered = blocking && -(dx * Math.sin(yaw) + dz * Math.cos(yaw)) >= Math.cos(COMBAT.blockArc / 2);
      const blocked = covered && fighter.stamina >= attack.blockedStamina, broken = covered && !blocked;
      const damage = blocked ? attack.blockedDamage : attack.damage;
      if (covered) {
        fighter.stamina = blocked ? fighter.stamina - attack.blockedStamina : 0;
        sinceSpend = 0;
      }
      if (damage > 0) sinceHurt = 0;
      fighter.health = Math.max(0, fighter.health - damage);
      const speed = attack.push * COMBAT.pushFade * (blocked ? COMBAT.blockedPush : 1); // tyle, żeby cała droga wyniosła `push`
      pushX += dx * speed;
      pushZ += dz * speed;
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
  const { t, heavy, to, dx, dz, by, dmg, blocked, broken } = data;
  if (t === 'attack') return isFlag(heavy) ? { t, heavy } : null;
  if (t === 'death') return isId(by) ? { t, by } : null;
  if (t === 'hurt') {
    const valid = isId(by) && Number.isFinite(dmg) && dmg >= 0 && dmg <= PLAYER.health && isFlag(blocked) && isFlag(broken);
    return valid ? { t, by, dmg, blocked, broken } : null;
  }
  if (t === 'hit') {
    if (!isFlag(heavy) || !isId(to) || !Number.isFinite(dx) || !Number.isFinite(dz)) return null;
    const length = Math.hypot(dx, dz);
    return length > 0.5 && length < 1.5 ? { t, to, heavy, dx: dx / length, dz: dz / length } : null;
  }
  return null;
}
