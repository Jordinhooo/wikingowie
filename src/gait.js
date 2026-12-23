// Chód i bieg: nogi i biodra klipów Walk i Run liczone od nowa z toru stóp (ANIMATION.gait).
// W modelu biodra opadały dwa razy na każdy krok, więc postać podskakiwała, a stopy ślizgały się po ziemi.
import * as THREE from 'three';
import { ANIMATION } from './config.js';

const SIDE = new THREE.Vector3(1, 0, 0), KEYS = 32;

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

// Zwraca ścieżki dolnej połowy ciała dla jednego klipu. `source` to klip z modelu, z którego zostają skręty bioder.
export function makeGait(key, source, model) {
  const { hips: { height, bob, low }, spread, foot: path } = ANIMATION.gait[key], { duration } = source;
  const bone = (name) => model.getObjectByName(name), hipsTurn = source.tracks.find((t) => t.name === 'hips.quaternion').createInterpolant();
  const times = Array.from({ length: KEYS + 1 }, (_, i) => (i / KEYS) * duration), tracks = { 'hips.position': [], 'hips.quaternion': [] };
  for (const side of ['L', 'R']) for (const part of ['leg', 'shin', 'foot']) tracks[`${part}${side}.quaternion`] = [];
  const hips = new THREE.Vector3(), turn = new THREE.Quaternion(), root = new THREE.Vector3(), toward = new THREE.Vector3(), knee = new THREE.Vector3(), rest = new THREE.Vector3();

  for (let i = 0; i <= KEYS; i++) {
    const phase = i / KEYS;
    hips.set(0, height - bob * Math.cos(4 * Math.PI * (phase - low)), 0);
    turn.fromArray(hipsTurn.evaluate(phase * duration)).normalize();
    tracks['hips.position'].push(...hips.toArray());
    tracks['hips.quaternion'].push(...turn.toArray());
    for (const [side, shift, sign] of [['L', 0, 1], ['R', 0.5, -1]]) {
      const leg = bone(`leg${side}`), shin = bone(`shin${side}`), foot = bone(`foot${side}`), [z, y, pitch] = curve(path, phase + shift);
      const thighLength = shin.position.length(), shinLength = foot.position.length();
      root.copy(leg.position).applyQuaternion(turn).add(hips);
      toward.set(leg.position.x + sign * spread, y, z).sub(root);
      const distance = Math.min(toward.length(), (thighLength + shinLength) * 0.995), cosine = (thighLength ** 2 + distance ** 2 - shinLength ** 2) / (2 * thighLength * distance);
      toward.normalize();
      // Kolano wypada do przodu
      knee.set(0, 0, 1).addScaledVector(toward, -toward.z).normalize().multiplyScalar(Math.sqrt(Math.max(0, 1 - cosine ** 2))).addScaledVector(toward, cosine);
      const thighTurn = new THREE.Quaternion().setFromUnitVectors(rest.copy(shin.position).normalize(), knee);
      const ankle = toward.multiplyScalar(distance).addScaledVector(knee, -thighLength).normalize();
      const shinTurn = new THREE.Quaternion().setFromUnitVectors(rest.copy(foot.position).normalize(), ankle), footTurn = new THREE.Quaternion().setFromAxisAngle(SIDE, pitch);
      tracks[`leg${side}.quaternion`].push(...turn.clone().invert().multiply(thighTurn).toArray());
      tracks[`shin${side}.quaternion`].push(...thighTurn.clone().invert().multiply(shinTurn).toArray());
      tracks[`foot${side}.quaternion`].push(...shinTurn.invert().multiply(footTurn).toArray());
    }
  }
  return Object.entries(tracks).map(([name, values]) => new (name.endsWith('position') ? THREE.VectorKeyframeTrack : THREE.QuaternionKeyframeTrack)(name, times, values));
}
