// Chód i bieg: nogi i biodra liczone co klatkę z toru stóp (ANIMATION.gait), a nie z klipów modelu.
// Dzięki temu stopa na ziemi cofa się dokładnie z prędkością ruchu, także przy chodzeniu bokiem i tyłem, a przejścia są płynne.
import * as THREE from 'three';
import { ANIMATION } from './config.js';

const { lerp } = THREE.MathUtils;
const SIDE = new THREE.Vector3(1, 0, 0), SAMPLES = 128, SIDES = [['L', 0, 1], ['R', 0.5, -1]];

// Gładka zamknięta krzywa przez punkty [faza, wartości...], faza 0-1.
function curve(points, phase) {
  const n = points.length, p = ((phase % 1) + 1) % 1, at = (i) => {
    const turn = Math.floor(i / n), [t, ...values] = points[i - turn * n];
    return { t: t + turn, values };
  };
  let i = 0;
  while (i < n - 1 && points[i + 1][0] <= p) i++;
  const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)], span = c.t - b.t, k = (p - b.t) / span;
  return b.values.map((v, j) => {
    const slopeB = ((c.values[j] - a.values[j]) / (c.t - a.t)) * span, slopeC = ((d.values[j] - v) / (d.t - b.t)) * span, w = c.values[j];
    return v + slopeB * k + (3 * (w - v) - 2 * slopeB - slopeC) * k * k + (2 * (v - w) + slopeB + slopeC) * k ** 3;
  });
}

// source: klipy z modelu, z których zostają skręty bioder. model: kości w pozycji wyjściowej.
export function createGait(source, model) {
  const tables = {}, bone = (name) => model.getObjectByName(name);
  for (const key of ['walk', 'run']) {
    const { duration, tracks } = source[key], track = tracks.find((t) => t.name === 'hips.quaternion').createInterpolant();
    tables[key] = {
      foot: Array.from({ length: SAMPLES + 1 }, (_, i) => curve(ANIMATION.gait[key].foot, i / SAMPLES)),
      turn: Array.from({ length: SAMPLES + 1 }, (_, i) => new THREE.Quaternion().fromArray(track.evaluate((i / SAMPLES) * duration)).normalize()),
    };
  }
  const legs = SIDES.map(([side, shift, sign]) => {
    const [leg, shin, foot] = ['leg', 'shin', 'foot'].map((part) => bone(part + side).position.clone());
    return { shift, sign, leg, thigh: shin.length(), calf: foot.length(), thighRest: shin.clone().normalize(), calfRest: foot.clone().normalize() };
  });
  const root = new THREE.Vector3(), toward = new THREE.Vector3(), knee = new THREE.Vector3();
  const thighTurn = new THREE.Quaternion(), shinTurn = new THREE.Quaternion(), otherTurn = new THREE.Quaternion(), step = [0, 0, 0];

  // Miejsce stopy w danej chwili kroku: mieszanka chodu i biegu.
  function footAt(phase, running) {
    const at = (phase % 1) * SAMPLES, i = Math.floor(at), k = at - i;
    for (let j = 0; j < 3; j++) {
      const [walk, run] = [tables.walk.foot, tables.run.foot].map((table) => lerp(table[i][j], table[i + 1][j], k));
      step[j] = lerp(walk, run, running);
    }
    return step;
  }

  // Wpisuje do `out` ułożenie { hips, turn, legs: [udo, łydka, stopa] x2 }. running: 0 chód, 1 bieg.
  // along: kierunek marszu względem bioder { x, z }, długość 1. lean: pochylenie miednicy do przodu.
  return (out, phase, running, along, lean) => {
    const { walk, run } = ANIMATION.gait, at = phase * SAMPLES, i = Math.min(SAMPLES - 1, Math.floor(at));
    const heightOf = ({ hips: { height, bob, low } }) => height - bob * Math.cos(4 * Math.PI * (phase - low));
    out.hips.set(0, lerp(heightOf(walk), heightOf(run), running), run.hips.back * running);
    out.turn.slerpQuaternions(tables.walk.turn[i], tables.walk.turn[i + 1], at - i).slerp(otherTurn.slerpQuaternions(tables.run.turn[i], tables.run.turn[i + 1], at - i), running);
    out.turn.premultiply(otherTurn.setFromAxisAngle(SIDE, lean));
    const spread = lerp(walk.spread, run.spread, running);
    legs.forEach(({ shift, sign, leg, thigh, calf, thighRest, calfRest }, n) => {
      const [ahead, y, pitch] = footAt(phase + shift, running), [thighOut, shinOut, footOut] = out.legs[n];
      root.copy(leg).applyQuaternion(out.turn).add(out.hips);
      toward.set(leg.x + sign * spread + along.x * ahead, y, along.z * ahead).sub(root);
      const distance = Math.min(toward.length(), (thigh + calf) * 0.995), cosine = (thigh ** 2 + distance ** 2 - calf ** 2) / (2 * thigh * distance);
      toward.normalize();
      // Kolano wypada do przodu
      knee.set(0, 0, 1).addScaledVector(toward, -toward.z).normalize().multiplyScalar(Math.sqrt(Math.max(0, 1 - cosine ** 2))).addScaledVector(toward, cosine);
      thighTurn.setFromUnitVectors(thighRest, knee);
      shinTurn.setFromUnitVectors(calfRest, toward.multiplyScalar(distance).addScaledVector(knee, -thigh).normalize());
      thighOut.copy(out.turn).invert().multiply(thighTurn);
      shinOut.copy(thighTurn).invert().multiply(shinTurn);
      footOut.copy(shinTurn).invert().multiply(otherTurn.setFromAxisAngle(SIDE, pitch * along.z));
    });
  };
}
