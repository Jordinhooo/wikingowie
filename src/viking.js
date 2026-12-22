// Postać wikinga: model, kolor drużyny i animacje chodzenia.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneWithSkeleton } from 'three/addons/utils/SkeletonUtils.js';
import { ANIMATION, PLAYER } from './config.js';
import { recolor } from './lowpoly.js';

const { clamp, damp, lerp } = THREE.MathUtils;
const UP = new THREE.Vector3(0, 1, 0);
let model = null;

export async function loadVikingModel() {
  model ??= await new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}viking.glb`);
}

export function createViking(teamHex) {
  const root = cloneWithSkeleton(model.scene);
  root.traverse((o) => {
    if (!o.isMesh) return;
    o.geometry = recolor(o.geometry, o.name, teamHex);
    o.castShadow = o.receiveShadow = true;
    if (o.isSkinnedMesh) o.frustumCulled = false;
  });

  const mixer = new THREE.AnimationMixer(root);
  const action = (name) => {
    const a = mixer.clipAction(THREE.AnimationClip.findByName(model.animations, name));
    a.play();
    a.setEffectiveWeight(name === 'Idle' ? 1 : 0);
    return a;
  };
  const idle = action('Idle'), walk = action('Walk'), run = action('Run');
  // Czas kroków ustawiamy sami, żeby Walk i Run były w tej samej fazie, a stopy pasowały do prędkości.
  walk.timeScale = run.timeScale = 0;

  const hips = root.getObjectByName('hips'), spine = root.getObjectByName('spine'), chest = root.getObjectByName('chest');
  const twisted = [hips, spine, chest], clean = twisted.map((bone) => bone.quaternion.clone());
  const turn = new THREE.Quaternion();
  let phase = 0, legTurn = 0, shownSpeed = 0;

  return {
    root,
    actions: { idle, walk, run },
    // speed: prędkość w m/s, moveAngle: kierunek ruchu względem przodu postaci (0 = do przodu, dodatni = w lewo)
    update(dt, speed, moveAngle) {
      shownSpeed = damp(shownSpeed, speed, 1 / ANIMATION.blendTime, dt);
      const moving = clamp(shownSpeed / PLAYER.walkSpeed, 0, 1);
      const running = clamp((shownSpeed - PLAYER.walkSpeed) / (PLAYER.runSpeed - PLAYER.walkSpeed), 0, 1);
      idle.setEffectiveWeight(1 - moving);
      walk.setEffectiveWeight(moving * (1 - running));
      run.setEffectiveWeight(moving * running);

      // Przy cofaniu nogi idą od tyłu, przy ruchu bokiem biodra skręcają w stronę marszu.
      const backwards = Math.abs(moveAngle) > 1.8;
      const legAngle = backwards ? moveAngle - Math.sign(moveAngle) * Math.PI : moveAngle;
      const wantedTurn = speed > 0.3 ? clamp(legAngle, -ANIMATION.maxLegTurn, ANIMATION.maxLegTurn) : 0;
      legTurn = damp(legTurn, wantedTurn, 1 / ANIMATION.blendTime, dt);

      const stride = lerp(ANIMATION.walkStride, ANIMATION.runStride, running);
      phase = (phase + (backwards ? -1 : 1) * (shownSpeed / stride) * dt + 1) % 1;
      walk.time = phase * walk.getClip().duration;
      run.time = phase * run.getClip().duration;

      // Mikser pomija kości, których klip nie zmienił, więc przed nim cofamy własny skręt.
      twisted.forEach((bone, i) => bone.quaternion.copy(clean[i]));
      mixer.update(dt);
      twisted.forEach((bone, i) => clean[i].copy(bone.quaternion));
      hips.quaternion.premultiply(turn.setFromAxisAngle(UP, legTurn));
      spine.quaternion.premultiply(turn.setFromAxisAngle(UP, -legTurn / 2));
      chest.quaternion.premultiply(turn);
    },
  };
}
