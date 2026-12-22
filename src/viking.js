// Postać wikinga: model, kolor drużyny, animacje chodzenia i nazwa nad głową.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneWithSkeleton } from 'three/addons/utils/SkeletonUtils.js';
import { ANIMATION, NAME_TAG, PLAYER } from './config.js';
import { recolor } from './lowpoly.js';

const { clamp, damp, lerp } = THREE.MathUtils;
const UP = new THREE.Vector3(0, 1, 0);
let model = null;

export async function loadVikingModel() {
  model ??= await new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}viking.glb`);
}

// Sprite zawsze jest zwrócony do kamery.
function makeNameTag(name) {
  const height = 72, font = '700 46px system-ui, "Segoe UI", sans-serif';
  const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d');
  ctx.font = font;
  canvas.width = Math.ceil(ctx.measureText(name).width) + 28;
  canvas.height = height;
  Object.assign(ctx, { font, textAlign: 'center', textBaseline: 'middle', lineJoin: 'round', lineWidth: 10 });
  ctx.strokeStyle = 'rgba(24, 30, 35, 0.85)';
  ctx.strokeText(name, canvas.width / 2, height / 2);
  ctx.fillStyle = '#f7f1e3';
  ctx.fillText(name, canvas.width / 2, height / 2);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const tag = new THREE.Sprite(new THREE.SpriteMaterial({ map, depthWrite: false, fog: false }));
  tag.position.y = NAME_TAG.y;
  tag.userData.aspect = canvas.width / height;
  return tag;
}

export function createViking(teamHex) {
  const root = cloneWithSkeleton(model.scene), originals = new Map();
  root.traverse((o) => {
    if (!o.isMesh) return;
    originals.set(o, o.geometry);
    o.castShadow = o.receiveShadow = true;
    if (o.isSkinnedMesh) o.frustumCulled = false;
  });

  function freeGeometries() {
    for (const [mesh, original] of originals) if (mesh.geometry !== original) mesh.geometry.dispose();
  }
  function setColor(hex) {
    freeGeometries();
    for (const [mesh, original] of originals) mesh.geometry = recolor(original, mesh.name, hex);
  }
  setColor(teamHex);

  let tag = null;
  function setName(name) {
    if (tag) {
      tag.removeFromParent();
      tag.material.map.dispose();
      tag.material.dispose();
      tag = null;
    }
    if (!name) return;
    tag = makeNameTag(name);
    root.add(tag);
    fitName(0);
  }
  function fitName(cameraDistance) {
    if (!tag) return;
    const size = NAME_TAG.size * clamp(cameraDistance / NAME_TAG.growFrom, 1, NAME_TAG.maxGrow);
    tag.scale.set(size * tag.userData.aspect, size, 1);
  }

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
    setColor,
    setName,
    fitName,
    dispose() {
      root.removeFromParent();
      setName('');
      freeGeometries();
      mixer.stopAllAction();
      root.traverse((o) => o.skeleton?.dispose());
    },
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
