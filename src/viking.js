// Postać wikinga: model, kolor drużyny, animacje ruchu i walki, nazwa i pasek życia nad głową.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneWithSkeleton } from 'three/addons/utils/SkeletonUtils.js';
import { ANIMATION, NAME_TAG, PLAYER } from './config.js';
import { recolor } from './lowpoly.js';
import { BOW_STRING, WEAPON_MODELS, WEAPON_MOVES, makeArrow } from './weapons.js';

const { clamp, damp, lerp } = THREE.MathUtils;
const UP = new THREE.Vector3(0, 1, 0), SIDE = new THREE.Vector3(1, 0, 0);
const LOWER_BODY = /^(hips|legL|legR|shinL|shinR|footL|footR)\./;
const HURT_FLASH = new THREE.Color('#d92f1c'), BLOCK_FLASH = new THREE.Color('#46606e');
// Układ broni w dłoni: ostrze (Y modelu) w przód dłoni, przód topora (X) w stronę ciosu.
const IN_HAND = new THREE.Matrix4().makeBasis(new THREE.Vector3(0, -1, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(-1, 0, 0));
const weaponGeometries = {};
const weaponGeometry = (key) => (weaponGeometries[key] ??= WEAPON_MODELS[key]().applyMatrix4(IN_HAND));
let nockedArrow = null;
let model = null, layers = null;

// Każdy klip dzielimy na nogi i resztę ciała, żeby dało się bić i blokować w biegu.
export async function loadVikingModel() {
  if (model) return;
  model = await new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}viking.glb`);
  layers = { lower: {}, upper: {} };
  for (const { name, duration, tracks } of model.animations) {
    const key = name.toLowerCase();
    layers.lower[key] = new THREE.AnimationClip(`${name}-lower`, duration, tracks.filter((t) => LOWER_BODY.test(t.name)));
    layers.upper[key] = new THREE.AnimationClip(`${name}-upper`, duration, tracks.filter((t) => !LOWER_BODY.test(t.name)));
  }
}

// Kopia modelu dla postaci niezależnych.
export const cloneModel = () => ({ root: cloneWithSkeleton(model.scene), animations: model.animations });

const TAG_FONT = '700 46px system-ui, "Segoe UI", sans-serif', NAME_ROW = 66, BAR_ROW = 24, BAR_WIDTH = 190;

// Sprite zawsze jest zwrócony do kamery. health: 0-1 albo null, gdy paska ma nie być.
export function makeTag(name) {
  const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d');
  ctx.font = TAG_FONT;
  canvas.width = Math.max(Math.ceil(ctx.measureText(name).width) + 28, BAR_WIDTH + 12);
  canvas.height = NAME_ROW + BAR_ROW;
  const map = new THREE.CanvasTexture(canvas), middle = canvas.width / 2;
  map.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map, depthWrite: false, fog: false }));
  sprite.center.set(0.5, 0);
  sprite.position.y = NAME_TAG.y;

  function draw(health) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    Object.assign(ctx, { font: TAG_FONT, textAlign: 'center', textBaseline: 'middle', lineJoin: 'round', lineWidth: 10 });
    const y = health === null ? canvas.height - NAME_ROW / 2 : NAME_ROW / 2; // bez paska napis schodzi niżej
    ctx.strokeStyle = ctx.fillStyle = 'rgba(24, 30, 35, 0.85)';
    ctx.strokeText(name, middle, y);
    if (health !== null) ctx.fillRect(middle - BAR_WIDTH / 2 - 4, NAME_ROW, BAR_WIDTH + 8, BAR_ROW - 2);
    ctx.fillStyle = '#d8432f';
    if (health !== null) ctx.fillRect(middle - BAR_WIDTH / 2, NAME_ROW + 4, BAR_WIDTH * health, BAR_ROW - 10);
    ctx.fillStyle = '#f7f1e3';
    ctx.fillText(name, middle, y);
    map.needsUpdate = true;
  }

  return {
    sprite, draw,
    setSize(size) {
      const height = size * (canvas.height / NAME_ROW);
      sprite.scale.set(height * (canvas.width / canvas.height), height, 1);
    },
    dispose() {
      sprite.removeFromParent();
      map.dispose();
      sprite.material.dispose();
    },
  };
}

export function createViking(teamHex) {
  const root = cloneWithSkeleton(model.scene), originals = new Map(), materials = new Map();
  root.rotation.order = 'YXZ'; // najpierw obrót w bok, potem upadek na plecy
  root.traverse((o) => {
    if (!o.isMesh) return;
    originals.set(o, o.geometry);
    if (!materials.has(o.material)) materials.set(o.material, o.material.clone()); // własny materiał, bo błyska tylko trafiony
    o.material = materials.get(o.material);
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

  // ---------- nazwa i pasek życia ----------

  let tag = null, health = null;
  function setName(name) {
    tag?.dispose();
    tag = name ? makeTag(name) : null;
    if (!tag) return;
    root.add(tag.sprite);
    tag.draw(health);
    fitName(0);
  }
  function setHealth(value) {
    const shown = value === null ? null : Math.round(clamp(value / PLAYER.health, 0, 1) * 50) / 50;
    if (shown === health) return;
    health = shown;
    tag?.draw(health);
  }
  function fitName(cameraDistance) {
    tag?.setSize(NAME_TAG.size * clamp(cameraDistance / NAME_TAG.growFrom, 1, NAME_TAG.maxGrow));
  }

  // ---------- animacje ----------

  const mixer = new THREE.AnimationMixer(root);
  const startLayer = (clips) => Object.fromEntries(Object.entries(clips).map(([name, clip]) => {
    const action = mixer.clipAction(clip).play();
    action.setEffectiveWeight(name === 'idle' ? 1 : 0);
    // Czas kroków i ciosu ustawiamy sami: Walk i Run mają wspólną fazę, a cios trafia dokładnie o czasie.
    if (name === 'walk' || name === 'run' || name === 'attack') action.timeScale = 0;
    return [name, action];
  }));
  const lower = startLayer(layers.lower), upper = startLayer(layers.upper);

  // Kości, które po mikserze poprawiamy kodem.
  const bones = ['hips', 'spine', 'chest', 'legL', 'legR', 'shinL', 'shinR', 'footL', 'footR', 'head', 'armR', 'forearmR', 'handR', 'armL', 'forearmL', 'handL']
    .map((name) => root.getObjectByName(name));
  const [hips, spine, chest, legL, legR, shinL, shinR, footL, footR, head, armR, forearmR, handR, armL, forearmL, handL] = bones;
  const clean = bones.map((bone) => bone.quaternion.clone()), cleanHips = hips.position.clone();
  const turn = new THREE.Quaternion(), lean = new THREE.Euler();
  const approach = (value, target, step) => value + clamp(target - value, -step, step);
  let phase = 0, legTurn = 0, shownSpeed = 0, time = 0;
  let strike = 0, guard = 0, dizzy = 0, hitLeft = 0, fall = 0, flash = HURT_FLASH;
  let air = 0, landLeft = 0, wasAirborne = false, wasRolling = false;
  // Broń inna niż miecz: własny model w dłoni i ruchy liczone z toru dłoni.
  const held = new THREE.Mesh(undefined, materials.values().next().value), hidden = new Set();
  held.castShadow = held.receiveShadow = true;
  // Cięciwa i strzała w układzie dłoni z łukiem.
  const string = new THREE.Line(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3)), new THREE.LineBasicMaterial({ color: '#efe9d6' }));
  const nocked = new THREE.Mesh(undefined, held.material);
  string.frustumCulled = false;
  function drawString(pull) {
    const nock = BOW_STRING.x - pull, points = string.geometry.attributes.position;
    [[BOW_STRING.x, BOW_STRING.y], [nock, 0], [BOW_STRING.x, -BOW_STRING.y]].forEach(([x, y], i) => points.setXYZ(i, ...point.set(x, y, 0).applyMatrix4(IN_HAND)));
    points.needsUpdate = true;
    nocked.position.set(nock + 0.72, 0.03, 0.02).applyMatrix4(IN_HAND);
  }
  const point = new THREE.Vector3();
  const arms = { hand: new THREE.Vector3(), shaft: new THREE.Vector3(0, 0, 1), axis: new THREE.Vector3(1, 0, 0), gap: 0.2, twist: 0, lean: 0 };
  let moves = null;

  function setArms(target, k) {
    for (const key of ['hand', 'shaft', 'axis']) {
      const [x, y, z] = target[key];
      arms[key].lerp(point.set(x, y, z), k);
    }
    for (const key of ['gap', 'twist', 'lean']) arms[key] = lerp(arms[key], target[key], k);
  }

  function setWeapon(key) {
    held.removeFromParent();
    held.clear();
    hidden.clear();
    moves = WEAPON_MOVES[key] ?? null;
    if (!moves) return;
    held.geometry = weaponGeometry(key);
    (moves.bow ? handL : handR).add(held);
    if (moves.bow) {
      nocked.geometry = nockedArrow ??= makeArrow().applyMatrix4(new THREE.Matrix4().makeRotationX(Math.PI / 2)); // wzdłuż przedramienia
      held.add(string, nocked);
      drawString(0);
    }
    setArms(moves.hold, 1);
    for (const mesh of originals.keys()) if (mesh.name === 'Sword' || (moves.twoHanded && mesh.name === 'Shield')) hidden.add(mesh);
  }

  function frameAt(frames, t) {
    const next = Math.max(1, frames.findIndex((f) => f.t >= t)), a = frames[next - 1], b = frames[next], k = clamp((t - a.t) / (b.t - a.t), 0, 1);
    const mix = (u, v) => (Array.isArray(u) ? u.map((n, i) => lerp(n, v[i], k)) : lerp(u, v, k));
    return Object.fromEntries(['hand', 'shaft', 'axis', 'gap', 'twist', 'lean'].map((key) => [key, mix(a[key], b[key])]));
  }

  // Ustawia bark i łokieć tak, żeby dłoń trafiła w punkt `goal`. bend: w którą stronę wypada łokieć.
  const from = new THREE.Vector3(), toward = new THREE.Vector3(), elbow = new THREE.Vector3(), restDirection = new THREE.Vector3();
  const parentTurn = new THREE.Quaternion(), wanted = new THREE.Quaternion(), basis = new THREE.Matrix4();
  function aimBone(bone, tip, direction, weight) {
    bone.parent.getWorldQuaternion(parentTurn).invert();
    wanted.setFromUnitVectors(restDirection.copy(tip).normalize(), direction.applyQuaternion(parentTurn));
    bone.quaternion.slerp(wanted, weight);
    bone.updateMatrixWorld(true);
  }
  function reach(arm, forearm, hand, goal, bend, weight) {
    const upperLength = forearm.position.length(), lowerLength = hand.position.length() + 0.04;
    from.setFromMatrixPosition(arm.matrixWorld);
    toward.subVectors(goal, from);
    const distance = clamp(toward.length(), 0.05, upperLength + lowerLength - 0.005);
    toward.normalize();
    const cosine = clamp((upperLength ** 2 + distance ** 2 - lowerLength ** 2) / (2 * upperLength * distance), -1, 1);
    elbow.copy(bend).addScaledVector(toward, -bend.dot(toward)).normalize().multiplyScalar(Math.sqrt(1 - cosine ** 2)).addScaledVector(toward, cosine);
    aimBone(arm, forearm.position, elbow, weight);
    from.setFromMatrixPosition(forearm.matrixWorld);
    aimBone(forearm, hand.position, elbow.subVectors(goal, from).normalize(), weight);
  }

  const rootTurn = new THREE.Quaternion(), goal = new THREE.Vector3(), shaft = new THREE.Vector3(), edge = new THREE.Vector3(), across = new THREE.Vector3();
  function poseWeapon(dt, swing, heavySwing) {
    if (!moves) return;
    const target = swing !== null ? frameAt((heavySwing && moves.heavy) || moves.light, swing) : guard > 0 && moves.block ? moves.block : moves.hold;
    // Cios jedzie dokładnie po torze, a przejścia między postawami są łagodne.
    setArms(target, 1 - Math.exp(-dt / (swing !== null && swing > ANIMATION.attackClip.windup ? 0.012 : 0.05)));
    const weight = moves.twoHanded && !moves.bow ? 1 : strike;
    if (moves.bow) {
      const drawing = swing !== null && swing <= ANIMATION.attackClip.windup;
      nocked.visible = drawing;
      drawString(drawing ? Math.max(0, arms.gap - 0.39) * weight : 0);
    }
    if (weight === 0) return;
    spine.quaternion.premultiply(turn.setFromAxisAngle(SIDE, arms.lean * weight));
    chest.quaternion.premultiply(turn.setFromAxisAngle(UP, arms.twist * weight));
    head.quaternion.premultiply(turn.setFromAxisAngle(UP, -arms.twist * weight * 0.8)); // wzrok zostaje na celu
    root.updateMatrixWorld(true);
    root.getWorldQuaternion(rootTurn);
    const sway = moves.twoHanded && !moves.bow ? 0.018 * Math.sin(phase * Math.PI * 4) * clamp(shownSpeed / PLAYER.walkSpeed, 0, 1) : 0;
    goal.copy(arms.hand).applyQuaternion(rootTurn).add(point.setFromMatrixPosition(chest.matrixWorld));
    goal.y += sway;
    shaft.copy(arms.shaft).normalize().applyQuaternion(rootTurn);
    edge.copy(arms.axis).applyQuaternion(rootTurn).cross(shaft).normalize();
    if (moves.bow) return poseArcher(weight);
    reach(armR, forearmR, handR, goal, point.set(-0.7, -0.6, -0.4).applyQuaternion(rootTurn), weight);
    across.crossVectors(shaft, edge); // dłoń: +Z wzdłuż trzonka, -Y w stronę ostrza
    basis.makeBasis(across, edge.negate(), shaft);
    forearmR.getWorldQuaternion(parentTurn).invert();
    handR.quaternion.slerp(wanted.setFromRotationMatrix(basis).premultiply(parentTurn), weight);
    if (moves.twoHanded) reach(armL, forearmL, handL, goal.addScaledVector(shaft, -arms.gap), point.set(0.7, -0.6, -0.3).applyQuaternion(rootTurn), 1);
  }

  // Lewa ręka trzyma łuk przed sobą, prawa cofa cięciwę do policzka.
  function poseArcher(weight) {
    edge.set(0, 0, 1).applyQuaternion(rootTurn);
    reach(armL, forearmL, handL, goal, point.set(0.8, -0.4, 0).applyQuaternion(rootTurn), weight);
    across.crossVectors(shaft, edge);
    basis.makeBasis(across, point.copy(edge).negate(), shaft);
    forearmL.getWorldQuaternion(parentTurn).invert();
    handL.quaternion.slerp(wanted.setFromRotationMatrix(basis).premultiply(parentTurn), weight);
    reach(armR, forearmR, handR, goal.addScaledVector(edge, -arms.gap), point.set(-0.8, 0.1, -0.5).applyQuaternion(rootTurn), weight);
  }

  const listeners = { onMove: null }; // onMove('step' | 'jump' | 'land' | 'roll', siła 0-1)

  function setWeights(moving, running) {
    const still = 1 - moving, calm = 1 - strike, free = calm * (1 - guard);
    // Klipy ciosu i bloku górą ciała są dla miecza i tarczy, inne bronie układają ramiona kodem.
    const cut = moves ? 0 : strike, cover = moves?.twoHanded ? 0 /* bez tarczy */ : (1 - cut) * guard, rest = 1 - cut - cover;
    upper.attack.setEffectiveWeight(cut);
    upper.block.setEffectiveWeight(cover);
    upper.idle.setEffectiveWeight(rest * still);
    upper.walk.setEffectiveWeight(rest * moving * (1 - running));
    upper.run.setEffectiveWeight(rest * moving * running);
    // Nogi w miejscu biorą postawę z ciosu lub bloku, a w ruchu zawsze idą albo biegną.
    lower.attack.setEffectiveWeight(still * strike);
    lower.block.setEffectiveWeight(still * calm * guard);
    lower.idle.setEffectiveWeight(still * free);
    lower.walk.setEffectiveWeight(moving * (1 - running));
    lower.run.setEffectiveWeight(moving * running);
  }

  // W powietrzu nogi są podkurczone, po lądowaniu kolana uginają się na chwilę, a stopy zostają na ziemi.
  function poseJump(dt, airborne) {
    const { blendTime, left, right, landTime, landBend, boneLength } = ANIMATION.jump;
    if (wasAirborne && !airborne) landLeft = landTime;
    if (wasAirborne !== airborne) listeners.onMove?.(airborne ? 'jump' : 'land', 1);
    wasAirborne = airborne;
    landLeft = airborne ? 0 : Math.max(0, landLeft - dt);
    air = approach(air, airborne ? 1 : 0, dt / blendTime);
    const bend = landBend * Math.sin(Math.PI * (landLeft / landTime));
    for (const [leg, shin, foot, [thighTuck, shinTuck]] of [[legL, shinL, footL, left], [legR, shinR, footR, right]]) {
      leg.quaternion.slerp(turn.setFromAxisAngle(SIDE, thighTuck), air).multiply(turn.setFromAxisAngle(SIDE, -bend));
      shin.quaternion.slerp(turn.setFromAxisAngle(SIDE, shinTuck), air).multiply(turn.setFromAxisAngle(SIDE, 2 * bend));
      foot.quaternion.multiply(turn.setFromAxisAngle(SIDE, -bend));
    }
    hips.position.y -= 2 * boneLength * (1 - Math.cos(bend));
  }

  // Zwija ciało w kłębek. Zwraca, jak bardzo jest zwinięte (0-1).
  function poseRoll(roll) {
    if (roll !== null && !wasRolling) listeners.onMove?.('roll', 1);
    wasRolling = roll !== null;
    if (roll === null) return 0;
    const { thigh, shin, curl } = ANIMATION.roll, tuck = Math.min(1, 2.4 * Math.sin(Math.PI * roll));
    for (const [leg, lowerLeg] of [[legL, shinL], [legR, shinR]]) {
      leg.quaternion.slerp(turn.setFromAxisAngle(SIDE, thigh), tuck);
      lowerLeg.quaternion.slerp(turn.setFromAxisAngle(SIDE, shin), tuck);
    }
    for (const bone of [spine, chest, head]) bone.quaternion.premultiply(turn.setFromAxisAngle(SIDE, curl * tuck));
    return tuck;
  }

  return {
    root,
    listeners,
    actions: lower,
    upperActions: upper,
    setColor,
    setName,
    setWeapon,
    setHealth,
    fitName,
    // Odchylenie i błysk po trafieniu, przy bloku słabsze i w innym kolorze.
    showHit(blocked) {
      hitLeft = ANIMATION.hitTime;
      flash = blocked ? BLOCK_FLASH : HURT_FLASH;
    },
    dispose() {
      root.removeFromParent();
      setName('');
      freeGeometries();
      for (const material of materials.values()) material.dispose();
      string.geometry.dispose();
      string.material.dispose();
      mixer.stopAllAction();
      root.traverse((o) => o.skeleton?.dispose());
    },
    // speed: m/s, moveAngle: kierunek ruchu względem przodu postaci (0 = do przodu, dodatni = w lewo),
    // swing: chwila klipu Attack albo null, heavy: czy to mocny cios. Pozycję i obrót w bok ustawia wcześniej ten, kto woła.
    update(dt, { speed = 0, moveAngle = 0, swing = null, heavy = false, blocking = false, stunned = false, dead = false, roll = null, airborne = false, isProtected = false } = {}) {
      time += dt;
      const blend = dt / ANIMATION.blendTime;
      shownSpeed = damp(shownSpeed, dead ? 0 : speed, 1 / ANIMATION.blendTime, dt);
      strike = approach(strike, swing === null || dead ? 0 : 1, blend);
      guard = approach(guard, blocking && !dead ? 1 : 0, blend);
      dizzy = approach(dizzy, stunned && !dead ? 1 : 0, blend);
      const moving = clamp(shownSpeed / PLAYER.walkSpeed, 0, 1);
      const running = clamp((shownSpeed - PLAYER.walkSpeed) / (PLAYER.runSpeed - PLAYER.walkSpeed), 0, 1);
      setWeights(moving, running);

      // Przy cofaniu nogi idą od tyłu, przy ruchu bokiem biodra skręcają w stronę marszu.
      const backwards = Math.abs(moveAngle) > 1.8;
      const legAngle = backwards ? moveAngle - Math.sign(moveAngle) * Math.PI : moveAngle;
      const wantedTurn = speed > 0.3 && !dead ? clamp(legAngle, -ANIMATION.maxLegTurn, ANIMATION.maxLegTurn) : 0;
      legTurn = damp(legTurn, wantedTurn, 1 / ANIMATION.blendTime, dt);

      const stride = lerp(ANIMATION.walkStride, ANIMATION.runStride, running);
      const lastPhase = phase;
      phase = (phase + (backwards ? -1 : 1) * (shownSpeed / stride) * dt + 1) % 1;
      // Stopy dotykają ziemi na początku i w połowie cyklu.
      if (Math.floor(lastPhase * 2) !== Math.floor(phase * 2) && speed > 0.8 && !airborne && !dead && roll === null)
        listeners.onMove?.('step', clamp(shownSpeed / PLAYER.runSpeed, 0.4, 1));
      for (const layer of [lower, upper]) {
        layer.walk.time = phase * layer.walk.getClip().duration;
        layer.run.time = phase * layer.run.getClip().duration;
        if (swing !== null) layer.attack.time = Math.min(swing, layer.attack.getClip().duration - 0.001);
      }

      // Mikser pomija kości, których klip nie zmienił, więc przed nim cofamy własne poprawki.
      bones.forEach((bone, i) => bone.quaternion.copy(clean[i]));
      hips.position.copy(cleanHips);
      mixer.update(dt);
      bones.forEach((bone, i) => clean[i].copy(bone.quaternion));
      cleanHips.copy(hips.position);
      poseJump(dt, airborne && !dead && roll === null);
      const tuck = poseRoll(dead ? null : roll);
      hips.quaternion.premultiply(turn.setFromAxisAngle(UP, legTurn));
      spine.quaternion.premultiply(turn.setFromAxisAngle(UP, -legTurn / 2));
      chest.quaternion.premultiply(turn);

      // Ujemny obrót wokół X to odchylenie do tyłu. Ogłuszony pochyla się i chwieje.
      hitLeft = Math.max(0, hitLeft - dt);
      const hit = hitLeft / ANIMATION.hitTime;
      lean.set(-hit * ANIMATION.hitLean + dizzy * (0.35 + 0.08 * Math.sin(time * 9)), 0, dizzy * 0.16 * Math.sin(time * 6));
      spine.quaternion.premultiply(turn.setFromEuler(lean));
      for (const material of materials.values()) material.emissive.copy(flash).multiplyScalar(hit * 0.8);

      poseWeapon(dt, dead ? null : swing, heavy);

      fall = dead ? Math.min(1, fall + dt / ANIMATION.fallTime) : 0;
      root.rotation.x = -(Math.PI / 2) * fall * fall;
      root.position.y += ANIMATION.lieHeight * fall * fall;
      if (roll !== null && !dead) { // pełny obrót wokół środka ciała, a nie wokół stóp
        const { center, low, lift } = ANIMATION.roll, angle = 2 * Math.PI * roll * roll * (3 - 2 * roll), yaw = root.rotation.y;
        const at = roll * (lift.length - 1), i = Math.min(lift.length - 2, Math.floor(at)); // zwinięte ciało nie jest kołem, lift trzyma je tuż nad ziemią
        root.rotation.x = angle;
        root.position.y += lerp(center, low, tuck) - center * Math.cos(angle) + lerp(lift[i], lift[i + 1], at - i);
        root.position.x -= center * Math.sin(angle) * Math.sin(yaw);
        root.position.z -= center * Math.sin(angle) * Math.cos(yaw);
      }
      if (tag) tag.sprite.visible = !dead && roll === null;
      const shown = !isProtected || Math.floor(time / ANIMATION.blinkTime) % 2 === 0;
      for (const mesh of originals.keys()) mesh.visible = shown && !hidden.has(mesh);
      held.visible = shown;
    },
  };
}
