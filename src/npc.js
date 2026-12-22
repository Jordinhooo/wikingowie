// Postacie niezależne. Smiðr, stary kowal, stoi przy kowadle i co jakiś czas w nie uderza. Nie bierze udziału w walce.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { NAME_TAG, SMITH } from './config.js';
import { lowPolyMaterial, paint, recolor, rng } from './lowpoly.js';
import { anvilPlace, toWorld } from './smithy.js';
import { cloneModel, makeTag } from './viking.js';
import { makeHammer } from './weapons.js';
import { addSolids, heightAt } from './world.js';

const { clamp, lerp, smoothstep } = THREE.MathUtils;
const SIDE = new THREE.Vector3(1, 0, 0);
const GREY = '#b9bab6', APRON = '#6a4427', STRAP = '#4b2f1c', BAND = '#8c2f25';

// Rude włosy i brodę modelu zamienia na siwe. Skóra jest jaśniejsza, a futro mniej nasycone, więc zostają.
function greyHair(geometry) {
  const { position, color } = geometry.attributes, c = new THREE.Color(), hsl = {};
  for (let i = 0; i < color.count; i++) {
    c.fromBufferAttribute(color, i).getHSL(hsl, THREE.SRGBColorSpace);
    if (position.getY(i) < 1.17 || hsl.h > 0.095 || hsl.s < 0.58 || hsl.l > 0.56) continue;
    c.setHSL(0.12, 0.04, Math.min(0.85, hsl.l + 0.27), THREE.SRGBColorSpace).toArray(color.array, i * 3);
  }
}

function attach(bone, seed, parts) {
  const random = rng(seed);
  const mesh = new THREE.Mesh(mergeGeometries(parts.map(([geometry, color]) => paint(geometry, color, random))), lowPolyMaterial());
  mesh.castShadow = mesh.receiveShadow = true;
  bone.add(mesh);
}

const box = (w, h, d, x, y, z) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);

// Kąty [bark, łokieć, dłoń] prawej ręki: młot w górze i na kowadle.
const RAISED = [-2.0, -1.0, -0.2], LOWERED = [-0.35, -0.75, 1.0];

// events: { onStrike(position) } w chwili uderzenia w kowadło
export function createSmith(scene, events) {
  const { root, animations } = cloneModel(), bone = (name) => root.getObjectByName(name);
  for (const name of ['Helmet', 'Shield', 'Sword']) bone(name).removeFromParent();
  root.traverse((o) => {
    if (!o.isMesh) return;
    o.geometry = recolor(o.geometry, o.name, SMITH.tunic);
    greyHair(o.geometry);
    o.castShadow = o.receiveShadow = true;
    o.frustumCulled = false;
  });

  const head = bone('head'), chest = bone('chest'), spine = bone('spine');
  attach(head, 1, [
    [new THREE.CylinderGeometry(0.168, 0.172, 0.055, 10).scale(1, 1, 1.24).translate(0, 0.25, 0.005), BAND],
    [box(0.05, 0.12, 0.03, 0.03, 0.18, -0.215), BAND],
    [new THREE.ConeGeometry(0.115, 0.36, 6).rotateX(Math.PI).scale(1, 1, 0.65).translate(0, -0.23, 0.16), GREY],
  ]);
  attach(chest, 2, [
    [box(0.36, 0.4, 0.03, 0, -0.03, 0.225), APRON],
    [box(0.05, 0.2, 0.03, 0.13, 0.1, 0).rotateX(-0.5).translate(0, 0.14, 0.235), STRAP], [box(0.05, 0.2, 0.03, -0.13, 0.1, 0).rotateX(-0.5).translate(0, 0.14, 0.235), STRAP],
  ]);
  attach(bone('hips'), 3, [[box(0.46, 0.44, 0.03, 0, -0.06, 0.235), APRON], [box(0.5, 0.05, 0.04, 0, 0.14, 0.235), STRAP]]);
  const hammer = new THREE.Mesh(makeHammer().rotateX(Math.PI / 2), lowPolyMaterial()); // trzonek w przód dłoni
  hammer.castShadow = true;
  bone('handR').add(hammer);
  chest.scale.x = SMITH.shoulders;
  head.scale.x = 1 / SMITH.shoulders; // szersze są tylko barki

  const { x, z } = toWorld(SMITH.x, SMITH.z), ground = heightAt(x, z);
  root.position.set(x, ground, z);
  root.rotation.y = Math.atan2(anvilPlace.x - x, anvilPlace.z - z) + SMITH.turn;
  scene.add(root);
  addSolids({ circles: [{ x, z, radius: SMITH.radius, top: ground + 1.9 }] });

  const tag = makeTag('Smiðr');
  tag.sprite.position.y = SMITH.tagHeight;
  tag.draw(null);
  root.add(tag.sprite);

  const mixer = new THREE.AnimationMixer(root), arms = ['armR', 'forearmR', 'handR', 'armL', 'forearmL'].map(bone);
  mixer.clipAction(THREE.AnimationClip.findByName(animations, 'Idle')).play();
  const cleanSpine = spine.quaternion.clone(), turn = new THREE.Quaternion();
  let clock = 0;

  // Ile młot jest uniesiony (0-1) w danej chwili jednego uderzenia: spokojny zamach, szybki cios, małe odbicie.
  function lift(t) {
    if (t < SMITH.hitAt - 0.12) return smoothstep(t, 0, SMITH.hitAt - 0.25);
    if (t < SMITH.hitAt) return ((SMITH.hitAt - t) / 0.12) ** 2;
    return 0.16 * Math.sin(Math.PI * clamp((t - SMITH.hitAt) / 0.25, 0, 1));
  }

  return {
    root,
    distanceTo: (pos) => Math.hypot(pos.x - x, pos.z - z),
    update(dt, camera) {
      const period = SMITH.hits * SMITH.hitEvery + SMITH.rest, before = clock % period;
      clock += dt;
      const now = clock % period, index = Math.floor(now / SMITH.hitEvery), working = index < SMITH.hits;
      const t = working ? now - index * SMITH.hitEvery : 0, up = working ? lift(t) : 0;
      for (let i = 0; i < SMITH.hits; i++) {
        const hit = i * SMITH.hitEvery + SMITH.hitAt;
        if (before < hit && now >= hit) events.onStrike(anvilPlace);
      }
      spine.quaternion.copy(cleanSpine); // mikser pomija kości bez zmian, więc najpierw cofamy własną poprawkę
      mixer.update(dt);
      cleanSpine.copy(spine.quaternion);
      spine.quaternion.premultiply(turn.setFromAxisAngle(SIDE, lerp(SMITH.stoop, -0.05, up)));
      const pose = [...LOWERED.map((low, i) => lerp(low, RAISED[i], up)), -0.45, -0.95];
      arms.forEach((arm, i) => arm.quaternion.setFromAxisAngle(SIDE, pose[i]));
      tag.setSize(NAME_TAG.size * clamp(camera.position.distanceTo(root.position) / NAME_TAG.growFrom, 1, NAME_TAG.maxGrow));
    },
  };
}
