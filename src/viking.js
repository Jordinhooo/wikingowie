// Postać wikinga: model, kolor drużyny, animacje ruchu i walki, nazwa i pasek życia nad głową.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneWithSkeleton } from 'three/addons/utils/SkeletonUtils.js';
import { ANIMATION, ARROW, NAME_TAG, PLAYER, ROLL, SWIM } from './config.js';
import { BODY_PARTS } from './combat.js';
import { createGait } from './gait.js';
import { PLAYER_COLORS, SKIN_COLORS, markLook, recolor } from './lowpoly.js';
import { BOW_POSE, BOW_STRING, FIST_GRIP, WEAPON_MODELS, WEAPON_MOVES, makeArrow, makeBowGrip, makeBowLimb, makeFist, makeQuiver } from './weapons.js';

const { clamp, damp, lerp, smoothstep } = THREE.MathUtils;
const UP = new THREE.Vector3(0, 1, 0), SIDE = new THREE.Vector3(1, 0, 0), FRONT = new THREE.Vector3(0, 0, 1);
const LOWER_BODY = /^(hips|legL|legR|shinL|shinR|footL|footR)\./;
const HURT_FLASH = new THREE.Color('#d92f1c'), BLOCK_FLASH = new THREE.Color('#46606e');
// Układ broni w dłoni: ostrze (Y modelu) w przód dłoni, przód topora (X) w stronę ciosu.
const IN_HAND = new THREE.Matrix4().makeBasis(new THREE.Vector3(0, -1, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(-1, 0, 0));
const weaponGeometries = {};
const weaponGeometry = (key) => (weaponGeometries[key] ??= WEAPON_MODELS[key]().applyMatrix4(IN_HAND));
let model = null, layers = null, gait = null;

// Części łucznika są wspólne dla wszystkich graczy.
const shared = {};
const once = (key, make) => (shared[key] ??= make());

// Trójkąty ciała bez dłoni: łucznik ma w ich miejscu pięści z palcami.
const handlessIndex = (geometry, skeleton) => new THREE.BufferAttribute(once('handless', () => {
  const { index, attributes: { skinIndex } } = geometry, ofHand = (i) => /^hand/.test(skeleton.bones[skinIndex.getX(index.getX(i))].name), kept = [];
  for (let i = 0; i < index.count; i += 3) if (![i, i + 1, i + 2].every(ofHand)) kept.push(index.getX(i), index.getX(i + 1), index.getX(i + 2));
  return new Uint16Array(kept);
}), 1); // atrybut jest osobny dla każdej kopii, bo znika razem z nią

// Każdy klip dzielimy na nogi i resztę ciała, żeby dało się bić i blokować w biegu.
export async function loadVikingModel() {
  if (model) return;
  model = await new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}viking.glb`);
  markLook(model.scene.getObjectByName('Body'));
  layers = { lower: {}, upper: {} };
  gait = createGait(Object.fromEntries(model.animations.map((clip) => [clip.name.toLowerCase(), clip])), model.scene);
  for (const { name, duration, tracks } of model.animations) {
    const key = name.toLowerCase();
    if (!ANIMATION.gait[key]) layers.lower[key] = new THREE.AnimationClip(`${name}-lower`, duration, tracks.filter((t) => LOWER_BODY.test(t.name))); // chód i bieg nóg liczy gait.js
    layers.upper[key] = new THREE.AnimationClip(`${name}-upper`, duration, tracks.filter((t) => !LOWER_BODY.test(t.name)));
  }
}

// Kopia modelu dla postaci niezależnych.
export const cloneModel = () => ({ root: cloneWithSkeleton(model.scene), animations: model.animations });

const TAG_FONT = '50px Runy, system-ui, "Segoe UI", sans-serif', NAME_ROW = 66, BAR_ROW = 24, BAR_WIDTH = 190;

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

// Canvas nie czeka na czcionkę, więc trzeba ją wczytać przed pierwszym napisem. Bez niej zostaje zwykła.
export const loadTagFont = () => document.fonts.load(TAG_FONT, 'Aą').catch(() => {});

// look: { color, hair, skin }, numery z list kolorów w lowpoly.js
export function createViking(look) {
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
  let archer = false;
  const fists = [1, -1].map(() => new THREE.Mesh(undefined, materials.values().next().value)); // lewa i prawa
  for (const fist of fists) fist.castShadow = fist.receiveShadow = true;
  function setLook(next) {
    look = next;
    freeGeometries();
    for (const [mesh, original] of originals) {
      mesh.geometry = recolor(original, mesh.name, PLAYER_COLORS[look.color].hex, look);
      if (archer && mesh.isSkinnedMesh) mesh.geometry.setIndex(handlessIndex(original, mesh.skeleton));
    }
    if (archer) fists.forEach((fist, i) => {
      fist.geometry = once(`fist${i}-${look.skin}`, () => (i ? makeFist(-1, 0.008, SKIN_COLORS[look.skin].hex) : makeFist(1, 0.023, SKIN_COLORS[look.skin].hex)));
    });
  }
  setLook(look);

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
  const bones = BODY_PARTS.map((name) => root.getObjectByName(name));
  const [hips, spine, chest, legL, legR, shinL, shinR, footL, footR, head, armR, forearmR, handR, armL, forearmL, handL] = bones;
  const clean = bones.map((bone) => bone.quaternion.clone()), cleanHips = hips.position.clone();
  const turn = new THREE.Quaternion(), lean = new THREE.Euler();
  const approach = (value, target, step) => value + clamp(target - value, -step, step);
  const steps = { hips: new THREE.Vector3(), turn: new THREE.Quaternion(), legs: [0, 1].map(() => [0, 1, 2].map(() => new THREE.Quaternion())) };
  const along = { x: 0, z: 1 }; // kierunek kroków względem bioder
  let phase = 0, legTurn = 0, shownSpeed = 0, time = 0, moving = 0, running = 0, curled = 0, bank = 0, lastYaw = null;
  let strike = 0, guard = 0, dizzy = 0, hitLeft = 0, fall = 0, flash = HURT_FLASH;
  let floating = 0, stroke = 0, holding = 0; // pływanie, faza ruchów pływaka i trzymanie rumpla
  let air = 0, landLeft = 0, wasAirborne = false, wasRolling = false, backwards = false;
  // Broń inna niż miecz: własny model w dłoni i ruchy liczone z toru dłoni.
  const held = new THREE.Mesh(undefined, materials.values().next().value), hidden = new Set();
  held.castShadow = held.receiveShadow = true;
  // Łuk trzyma środek pięści. W środku: majdan, dwa ramiona, cięciwa i strzała na niej.
  const bow = new THREE.Group(), grip = new THREE.Mesh(undefined, held.material), limbs = [1, -1].map(() => new THREE.Mesh(undefined, held.material));
  const string = new THREE.Line(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(12), 3)), new THREE.LineBasicMaterial({ color: '#efe9d6' }));
  const nocked = new THREE.Mesh(undefined, held.material), quiver = new THREE.Mesh(undefined, held.material);
  quiver.position.set(...BOW_POSE.quiver.at);
  quiver.rotation.set(...BOW_POSE.quiver.turn);
  for (const mesh of [grip, ...limbs, nocked, quiver]) mesh.castShadow = mesh.receiveShadow = true;
  string.frustumCulled = false;
  bow.quaternion.setFromRotationMatrix(IN_HAND);
  bow.position.y = FIST_GRIP;
  bow.add(grip, ...limbs, string, nocked);
  // pull: o ile metrów cofnięta jest cięciwa, share: ta sama wartość jako część pełnego napięcia
  function drawString(pull, share) {
    const angle = BOW_POSE.bend * share, points = string.geometry.attributes.position, [restY, restZ] = BOW_POSE.rest;
    limbs.forEach((limb, i) => { limb.rotation.z = i ? -angle : angle; });
    const endX = BOW_STRING.x * Math.cos(angle) - BOW_STRING.y * Math.sin(angle), endY = BOW_STRING.x * Math.sin(angle) + BOW_STRING.y * Math.cos(angle);
    const nock = Math.min(endX, BOW_STRING.x - pull);
    [[endX, endY], [nock, restY], [nock, -0.045], [endX, -endY]].forEach(([x, y], i) => points.setXYZ(i, x, y, 0)); // palce trzymają cięciwę pod strzałą
    points.needsUpdate = true;
    arrowLine.set(-nock, 0, restZ).normalize(); // strzała leży na cięciwie i z boku majdanu
    nocked.quaternion.setFromUnitVectors(point.set(1, 0, 0), arrowLine);
    nocked.position.set(nock, restY, 0).addScaledVector(arrowLine, 0.72);
  }
  const point = new THREE.Vector3(), arrowLine = new THREE.Vector3();
  const arms = { hand: new THREE.Vector3(), shaft: new THREE.Vector3(0, 0, 1), axis: new THREE.Vector3(1, 0, 0), gap: 0.2, twist: 0, lean: 0 };
  let moves = null, drawn = 0, raised = 0, shot = false; // drawn: jak daleko cofnięta jest cięciwa, raised: ile łuk jest podniesiony do strzału, 0-1

  function setArms(target, k) {
    for (const key of ['hand', 'shaft', 'axis']) {
      const [x, y, z] = target[key];
      arms[key].lerp(point.set(x, y, z), k);
    }
    for (const key of ['gap', 'twist', 'lean']) arms[key] = lerp(arms[key], target[key], k);
  }

  function setWeapon(key) {
    for (const part of [held, bow, quiver, ...fists]) part.removeFromParent();
    drawn = raised = 0;
    hidden.clear();
    moves = WEAPON_MOVES[key] ?? null;
    if (archer !== Boolean(moves?.bow)) {
      archer = !archer;
      setLook(look);
    }
    if (!moves) return;
    if (archer) {
      grip.geometry = once('grip', makeBowGrip);
      limbs.forEach((limb, i) => { limb.geometry = once(`limb${i}`, () => makeBowLimb(i ? -1 : 1)); });
      nocked.geometry = once('arrow', () => makeArrow().rotateY(Math.PI / 2));
      nocked.visible = false;
      quiver.geometry = once('quiver', makeQuiver);
      drawString(0, 0);
      handL.add(bow, fists[0]);
      handR.add(fists[1]);
      chest.add(quiver);
    } else {
      held.geometry = weaponGeometry(key);
      handR.add(held);
      setArms(moves.hold, 1);
    }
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
  function poseWeapon(dt, swing, heavySwing, pitch) {
    if (!moves) return;
    if (moves.bow) return poseArcher(dt, swing, pitch);
    const carry = running * (1 - strike) * (1 - guard), { run } = moves; // w biegu broń trzyma się równo, a ręce pracują
    const target = swing !== null ? frameAt((heavySwing && moves.heavy) || moves.light, swing) : guard > 0 && moves.block ? moves.block : running > 0.3 ? run : moves.hold;
    // Cios jedzie dokładnie po torze, a przejścia między postawami są łagodne.
    setArms(target, 1 - Math.exp(-dt / (swing !== null && swing > ANIMATION.attackClip.windup ? 0.012 : 0.05)));
    const weight = moves.twoHanded ? 1 : Math.max(strike, carry), beat = armBeat() * carry;
    if (weight === 0) return;
    spine.quaternion.premultiply(turn.setFromAxisAngle(SIDE, arms.lean * weight));
    chest.quaternion.premultiply(turn.setFromAxisAngle(UP, arms.twist * weight));
    head.quaternion.premultiply(turn.setFromAxisAngle(UP, -arms.twist * weight * 0.8)); // wzrok zostaje na celu
    root.updateMatrixWorld(true);
    root.getWorldQuaternion(rootTurn);
    const sway = moves.twoHanded ? 0.018 * Math.sin(phase * Math.PI * 4) * clamp(shownSpeed / PLAYER.walkSpeed, 0, 1) : 0;
    goal.copy(arms.hand).addScaledVector(point.set(...run.handSway), beat).applyQuaternion(rootTurn).add(point.setFromMatrixPosition(chest.matrixWorld));
    goal.y += sway;
    shaft.copy(arms.shaft).addScaledVector(point.set(...run.shaftSway), beat).normalize().applyQuaternion(rootTurn);
    edge.copy(arms.axis).applyQuaternion(rootTurn).cross(shaft).normalize();
    reach(armR, forearmR, handR, goal, point.set(-0.7, -0.6, -0.4).applyQuaternion(rootTurn), weight);
    across.crossVectors(shaft, edge); // dłoń: +Z wzdłuż trzonka, -Y w stronę ostrza
    basis.makeBasis(across, edge.negate(), shaft);
    forearmR.getWorldQuaternion(parentTurn).invert();
    handR.quaternion.slerp(wanted.setFromRotationMatrix(basis).premultiply(parentTurn), weight);
    if (moves.twoHanded) reach(armL, forearmL, handL, goal.addScaledVector(shaft, -arms.gap), point.set(0.7, -0.6, -0.3).applyQuaternion(rootTurn), 1);
  }

  // Obraca kość wokół osi podanej w układzie całej postaci.
  const axis = new THREE.Vector3(), cheek = new THREE.Vector3(), line = new THREE.Vector3(), carry = new THREE.Vector3(), nockPoint = new THREE.Vector3();
  function turnBone(bone, direction, angle) {
    bone.parent.getWorldQuaternion(parentTurn).invert();
    bone.quaternion.premultiply(turn.setFromAxisAngle(axis.copy(direction).applyQuaternion(rootTurn).applyQuaternion(parentTurn), angle));
  }

  // Obraca dłoń: +Z wzdłuż `up`, -Y w stronę `front`.
  function turnHand(hand, up, front, weight) {
    across.crossVectors(up, front);
    basis.makeBasis(across, point.copy(front).negate(), up);
    hand.parent.getWorldQuaternion(parentTurn).invert();
    hand.quaternion.slerp(wanted.setFromRotationMatrix(basis).premultiply(parentTurn), weight);
    hand.updateMatrixWorld(true);
  }

  // Do strzału łucznik staje bokiem, prostuje lewą rękę w stronę celu i cofa cięciwę do policzka. Bez celowania niesie łuk
  // w lekko ugiętej ręce, z dala od ciała i pochylony w przód. `aiming` płynnie przechodzi między tymi pozami.
  function poseArcher(dt, swing, pitch) {
    const { lean: bend, head: nod, twist } = ANIMATION.bow, { windup, hit } = ANIMATION.attackClip, [restY] = BOW_POSE.rest;
    const drawing = swing !== null && swing <= windup, { order } = BOW_POSE;
    const aiming = smoothstep(raised, ...order.arm), turned = smoothstep(raised, ...order.body), upright = smoothstep(raised, ...order.bow);
    if (swing !== null) shot = !drawing;
    drawn = drawing ? damp(drawn, swing / windup, 25, dt) : shot ? 0 : damp(drawn, 0, 18, dt); // przerwane napinanie luzuje cięciwę powoli
    const letGo = shot && swing !== null ? clamp((swing - windup) / (hit - windup), 0, 1) : 0;

    root.updateMatrixWorld(true);
    root.getWorldQuaternion(rootTurn);
    [spine, chest].forEach((bone, i) => {
      turnBone(bone, UP, twist[i] * turned);
      turnBone(bone, SIDE, pitch * bend[i] * aiming);
    });
    chest.getWorldQuaternion(parentTurn).invert();
    head.quaternion.slerp(wanted.copy(rootTurn).multiply(turn.setFromAxisAngle(SIDE, pitch * nod)).premultiply(parentTurn), aiming); // wzrok na celu
    root.updateMatrixWorld(true);

    // Łuk: w strzale pionowo i grzbietem do celu, niesiony ukośnie. Ręka z łukiem kołysze się w rytm kroków.
    const pace = clamp(shownSpeed / PLAYER.runSpeed, 0, 1), sway = -armBeat() * pace, [ahead, up, tilt] = BOW_POSE.swing;
    line.set(0, -Math.sin(pitch), Math.cos(pitch)).applyQuaternion(rootTurn);
    turn.setFromAxisAngle(SIDE, sway * tilt + 0.012 * Math.sin(time * 1.7));
    const [cant, cantDown] = BOW_POSE.cant; // górny koniec w lewo, dolny odsuwa się od tułowia i nóg
    shaft.set(...BOW_POSE.up).applyQuaternion(turn).normalize().lerp(point.set(cant + cantDown * Math.max(0, pitch), Math.cos(pitch), Math.sin(pitch)), upright).normalize().applyQuaternion(rootTurn);
    edge.set(...BOW_POSE.front).applyQuaternion(turn).normalize().applyQuaternion(rootTurn).lerp(line, upright);
    edge.addScaledVector(shaft, -edge.dot(shaft)).normalize();

    // Strzała leży nad dłońmi, więc obie pięści są o tyle niżej niż linia od policzka do celu. Lewa ręka jest prawie prosta.
    cheek.set(...BOW_POSE.cheek);
    head.localToWorld(cheek).addScaledVector(shaft, -restY);
    const arm = (forearmL.position.length() + handL.position.length() - FIST_GRIP) * 0.985;
    from.setFromMatrixPosition(armL.matrixWorld);
    toward.subVectors(from, cheek);
    const along = toward.dot(line), aside = toward.lengthSq() - along * along;
    goal.copy(cheek).addScaledVector(line, along + Math.sqrt(Math.max(0.01, arm * arm - aside)));
    carry.set(...BOW_POSE.carry);
    carry.z += sway * ahead;
    carry.y += Math.abs(sway) * up;
    carry.applyQuaternion(rootTurn).add(point.setFromMatrixPosition(chest.matrixWorld));
    // Ręka podnosi się po łuku wokół barku, więc łuk omija tułów.
    const carryLength = carry.sub(from).length(), aimLength = goal.sub(from).length();
    goal.normalize().multiplyScalar(aiming).addScaledVector(carry.normalize(), 1 - aiming).normalize().multiplyScalar(lerp(carryLength, aimLength, aiming)).add(from);
    reach(armL, forearmL, handL, goal, point.set(...BOW_POSE.elbow).lerp(toward.set(0.45, -0.35, -0.2), aiming).applyQuaternion(rootTurn), 1);
    turnHand(handL, shaft, edge, 1);

    // Prawa dłoń jedzie z cięciwą do policzka, a po strzale odskakuje do tyłu.
    bow.getWorldPosition(goal);
    const rest = -BOW_STRING.x, full = Math.max(rest, point.subVectors(goal, cheek).dot(line)), share = drawn * aiming;
    const pull = lerp(rest, full, share);
    nocked.visible = !shot && (drawing ? aiming > 0.7 : share > 0.05);
    drawString(pull - rest, share);
    if (aiming === 0) return;
    nockPoint.copy(goal).addScaledVector(line, -pull);
    if (letGo) nockPoint.copy(cheek).addScaledVector(point.set(...BOW_POSE.letGo).applyQuaternion(rootTurn), letGo);
    reach(armR, forearmR, handR, nockPoint, point.set(-0.75, 0.2, -0.65).applyQuaternion(rootTurn), aiming);
    // Palce obejmują cięciwę, a nadgarstek zostaje w linii z przedramieniem.
    edge.setFromMatrixPosition(handR.matrixWorld).sub(point.setFromMatrixPosition(forearmR.matrixWorld));
    edge.addScaledVector(shaft, -edge.dot(shaft)).normalize().lerp(line, 0.4).normalize();
    turnHand(handR, shaft, edge, aiming);
  }

  // Miejsce, w którym strzała lecąca przez punkt `at` w kierunku `direction` wbija się w ciało: [numer kości, punkt, kierunek]
  // względem tej kości. Gdy tor mija ciało o włos, strzałę dosuwamy do tułowia, żeby nie wisiała w powietrzu.
  const ray = new THREE.Raycaster(), skinned = [...originals.keys()].find((mesh) => mesh.isSkinnedMesh), helmet = [...originals.keys()].find((mesh) => mesh.name === 'Helmet');
  function findSpot(at, direction) {
    const flight = direction.clone().normalize(), middle = new THREE.Vector3(), start = new THREE.Vector3(), aside = new THREE.Vector3();
    root.updateMatrixWorld(true);
    middle.setFromMatrixPosition(spine.matrixWorld);
    const top = head.getWorldPosition(new THREE.Vector3());
    middle.addScaledVector(top.sub(middle), clamp((at.y - middle.y) / Math.max(0.1, top.y), 0, 1));
    aside.subVectors(middle, at);
    aside.y = 0;
    aside.addScaledVector(flight, -aside.dot(flight));
    skinned.computeBoundingSphere();
    let bone = chest, place = middle;
    for (const share of [0, 0.3, 0.55, 0.8, 1]) {
      ray.set(start.copy(at).addScaledVector(aside, share).addScaledVector(flight, -1), flight);
      ray.far = 2.2;
      const [contact] = ray.intersectObjects([skinned, helmet], false);
      if (!contact) continue;
      place = contact.point;
      bone = head;
      if (contact.object === skinned) {
        const { skinIndex, skinWeight } = skinned.geometry.attributes, i = contact.face.a;
        const strongest = [0, 1, 2, 3].reduce((best, k) => (skinWeight.getComponent(i, k) > skinWeight.getComponent(i, best) ? k : best), 0);
        bone = skinned.skeleton.bones[skinIndex.getComponent(i, strongest)];
      }
      break;
    }
    while (!bones.includes(bone)) bone = bone.parent ?? chest;
    const local = bone.worldToLocal(place.clone().addScaledVector(flight, ARROW.bodyDepth));
    flight.applyQuaternion(bone.getWorldQuaternion(new THREE.Quaternion()).invert());
    return [bones.indexOf(bone), ...local.toArray(), ...flight.toArray()].map((v) => Math.round(v * 1000) / 1000);
  }

  const listeners = { onMove: null }; // onMove('step' | 'jump' | 'land' | 'roll', siła 0-1)

  // Praca rąk w rytm kroków: 1, gdy prawa jest najdalej z przodu, -1, gdy lewa.
  const armPhase = () => (phase + ANIMATION.runPose.early * running) % 1, armBeat = () => Math.cos(armPhase() * 2 * Math.PI);

  function setWeights() {
    const still = 1 - moving;
    // Klipy ciosu i bloku górą ciała są dla miecza i tarczy, inne bronie układają ramiona kodem.
    const cut = moves ? 0 : strike, cover = moves?.twoHanded ? 0 /* bez tarczy */ : (1 - cut) * guard, rest = 1 - cut - cover;
    upper.attack.setEffectiveWeight(cut);
    upper.block.setEffectiveWeight(cover);
    upper.idle.setEffectiveWeight(rest * still);
    upper.walk.setEffectiveWeight(rest * moving * (1 - running));
    upper.run.setEffectiveWeight(rest * moving * running);
    // Nogi w miejscu biorą postawę z ciosu lub bloku, a w ruchu przykrywają je kroki z poseSteps().
    const lunge = moves?.bow ? 0 : strike; // łucznik stoi spokojnie, bokiem do celu
    lower.attack.setEffectiveWeight(lunge);
    lower.block.setEffectiveWeight((1 - lunge) * guard);
    lower.idle.setEffectiveWeight((1 - lunge) * (1 - guard));
  }

  // Nogi w ruchu oraz pochylenie i praca rąk w biegu.
  function poseSteps() {
    if (moving === 0) return;
    const { lean: leans, swing, elbow: elbows, out } = ANIMATION.runPose, bent = running * (1 - curled), free = bent * (1 - strike) * (1 - guard), beat = armBeat();
    gait(steps, phase, running, along, leans[0] * bent);
    hips.position.lerp(steps.hips, moving);
    hips.quaternion.slerp(steps.turn, moving);
    [[legL, shinL, footL], [legR, shinR, footR]].forEach((leg, i) => leg.forEach((bone, j) => bone.quaternion.slerp(steps.legs[i][j], moving)));
    [spine, chest, head].forEach((bone, i) => bone.quaternion.premultiply(turn.setFromAxisAngle(SIDE, leans[i + 1] * bent)));
    // Prawa ręka idzie w przód razem z lewą nogą.
    armR.quaternion.premultiply(turn.setFromAxisAngle(SIDE, -swing[0] * beat * free));
    armL.quaternion.premultiply(turn.setFromAxisAngle(SIDE, swing[1] * beat * free));
    armR.quaternion.premultiply(turn.setFromAxisAngle(FRONT, -out[0] * free));
    armL.quaternion.premultiply(turn.setFromAxisAngle(FRONT, out[1] * free));
    forearmR.quaternion.premultiply(turn.setFromAxisAngle(SIDE, elbows[0] * free));
    forearmL.quaternion.premultiply(turn.setFromAxisAngle(SIDE, elbows[1] * free));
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

  // Przewrót: najpierw obrót zwiniętego ciała (tumble 0-1), z którego postać wychodzi na jedno kolano, potem spokojnie wstaje.
  // Zwraca { tumble, tuck: jak bardzo ciało jest zwinięte, rise: postęp wstawania 0-1 } albo null.
  function poseRoll(roll) {
    if (roll !== null && !wasRolling) listeners.onMove?.('roll', 1);
    wasRolling = roll !== null;
    if (roll === null) return null;
    const { thigh, shin, curl, kneel } = ANIMATION.roll, time = roll * ROLL.duration;
    const tumble = Math.min(1, time / ROLL.tumble), rise = Math.max(0, (time - ROLL.tumble) / (ROLL.duration - ROLL.tumble));
    const tuck = Math.min(1, 2.4 * Math.sin(Math.PI * tumble)), down = smoothstep(tumble, kneel.from, 1) * (1 - smoothstep(rise, kneel.hold, 1));
    for (const [leg, lowerLeg] of [[legL, shinL], [legR, shinR]]) {
      leg.quaternion.slerp(turn.setFromAxisAngle(SIDE, thigh), tuck);
      lowerLeg.quaternion.slerp(turn.setFromAxisAngle(SIDE, shin), tuck);
    }
    for (const bone of [spine, chest, head]) bone.quaternion.premultiply(turn.setFromAxisAngle(SIDE, curl * tuck));
    for (const [leg, lowerLeg, foot, [thighBend, shinBend]] of [[legL, shinL, footL, kneel.front], [legR, shinR, footR, kneel.back]]) {
      leg.quaternion.slerp(turn.setFromAxisAngle(SIDE, thighBend), down);
      lowerLeg.quaternion.slerp(turn.setFromAxisAngle(SIDE, shinBend), down);
      foot.quaternion.slerp(turn.identity(), down);
    }
    hips.position.y = lerp(hips.position.y, kneel.hips, down);
    for (const bone of [spine, chest]) bone.quaternion.premultiply(turn.setFromAxisAngle(SIDE, kneel.lean * down));
    head.quaternion.premultiply(turn.setFromAxisAngle(SIDE, kneel.head * down));
    return { tumble, tuck, rise };
  }

  // Pływanie: w ruchu ciało kładzie się na wodzie i płynie kraulem, w miejscu postać stoi w wodzie i porusza rękami.
  // Zwraca kąt pochylenia całej postaci.
  function poseSwim(dt, active) {
    floating = approach(floating, active ? 1 : 0, dt / ANIMATION.swim.blendTime);
    if (floating === 0) return 0;
    const { tilt, still, strokes, kick, scull } = ANIMATION.swim, move = clamp(shownSpeed / SWIM.speed, 0, 1), before = stroke;
    stroke = (stroke + lerp(strokes[0], strokes[1], move) * dt) % 1;
    if (active && move > 0.5 && Math.floor(before * 2) !== Math.floor(stroke * 2)) listeners.onMove?.('step', 0.6);
    const angle = stroke * 2 * Math.PI, bent = lerp(still, tilt, move);
    [[armR, forearmR, -1, 0], [armL, forearmL, 1, Math.PI]].forEach(([arm, forearm, side, shift]) => {
      turn.setFromAxisAngle(SIDE, -scull[0]).premultiply(wanted.setFromAxisAngle(FRONT, side * (scull[1] + 0.25 * Math.sin(angle * 2))));
      arm.quaternion.slerp(turn.slerp(wanted.setFromAxisAngle(SIDE, angle + shift), move), floating);
      forearm.quaternion.slerp(turn.setFromAxisAngle(SIDE, -lerp(0.7, 0.25, move)), floating);
    });
    [[legL, shinL, footL, 0], [legR, shinR, footR, Math.PI]].forEach(([leg, shin, foot, shift]) => {
      const beat = Math.sin(angle * lerp(1, 3, move) + shift);
      leg.quaternion.slerp(turn.setFromAxisAngle(SIDE, lerp(-0.35, 0.1, move) + kick * beat), floating);
      shin.quaternion.slerp(turn.setFromAxisAngle(SIDE, lerp(0.6, 0.25, move) + kick * 0.6 * Math.cos(angle * lerp(1, 3, move) + shift)), floating);
      foot.quaternion.slerp(turn.setFromAxisAngle(SIDE, 0.7 * move), floating);
    });
    head.quaternion.premultiply(turn.setFromAxisAngle(SIDE, -0.75 * bent * floating)); // twarz nad wodą
    return bent * floating;
  }

  // Sternik trzyma rumpel prawą ręką.
  function poseHelm(dt, grip) {
    holding = approach(holding, grip ? 1 : 0, dt / ANIMATION.blendTime);
    if (!grip) return;
    root.updateMatrixWorld(true);
    root.getWorldQuaternion(rootTurn);
    reach(armR, forearmR, handR, grip, point.set(-0.6, -0.7, -0.3).applyQuaternion(rootTurn), holding);
  }

  return {
    root,
    bones,
    findSpot,
    // Gdzie teraz jest łuk w dłoni.
    bowPosition: (out) => bow.getWorldPosition(out),
    listeners,
    // Ile w ruchu nóg jest teraz stania, chodu i biegu. Razem 1.
    get motion() { return { idle: 1 - moving, walk: moving * (1 - running), run: moving * running }; },
    setLook,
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
    // speed: m/s, moveAngle: kierunek ruchu względem przodu postaci (0 = do przodu, dodatni = w lewo). Liczy się tylko przy `facing`,
    // czyli gdy postać trzyma się kierunku kamery i chodzi także bokiem i tyłem. Bez tego sama obraca się tam, dokąd idzie.
    // pitch: patrzenie w górę (ujemne) i w dół, swing: chwila klipu Attack albo null, heavy: czy to mocny cios. Pozycję i obrót w bok ustawia wcześniej ten, kto woła.
    update(dt, { speed = 0, moveAngle = 0, facing = false, swing = null, heavy = false, pitch = 0, blocking = false, stunned = false, dead = false, roll = null, airborne = false, isProtected = false, swim = false, grip = null } = {}) {
      const stowed = swim || grip !== null; // broń schowana
      time += dt;
      const blend = dt / ANIMATION.blendTime;
      shownSpeed = damp(shownSpeed, dead ? 0 : speed, 1 / ANIMATION.speedBlend, dt);
      strike = approach(strike, swing === null || dead ? 0 : 1, blend);
      raised = archer ? approach(raised, swing === null || dead || roll !== null ? 0 : 1, dt / (swing === null ? ANIMATION.bow.lowerTime : ANIMATION.bow.raiseTime)) : 0;
      guard = approach(guard, blocking && !dead ? 1 : 0, blend);
      dizzy = approach(dizzy, stunned && !dead ? 1 : 0, blend);
      moving = Math.sqrt(clamp(shownSpeed / PLAYER.walkSpeed, 0, 1)); // wolniej niż chód: i krótsze, i rzadsze kroki
      if (swim) moving = 0;
      running = swim ? 0 : clamp((shownSpeed - PLAYER.walkSpeed) / (PLAYER.runSpeed - PLAYER.walkSpeed), 0, 1);
      curled = approach(curled, roll === null ? 0 : 1, blend); // przewrót ma własne ułożenie ciała
      setWeights();

      // Przy cofaniu nogi idą od tyłu, przy ruchu bokiem biodra skręcają w stronę marszu.
      if (!facing) backwards = false;
      else if (speed > 0.3) backwards = Math.abs(moveAngle) > ANIMATION.backwards[backwards ? 0 : 1];
      const legAngle = !facing ? 0 : backwards ? moveAngle - Math.sign(moveAngle) * Math.PI : moveAngle;
      const wantedTurn = speed > 0.3 && !dead ? clamp(legAngle, -ANIMATION.maxLegTurn, ANIMATION.maxLegTurn) : ANIMATION.bow.hipTurn * smoothstep(raised, ...BOW_POSE.order.body);
      legTurn = damp(legTurn, wantedTurn, 1 / ANIMATION.blendTime, dt);
      const rest = speed > 0.3 ? legAngle - legTurn : 0;
      along.x = damp(along.x, Math.sin(rest), 2 / ANIMATION.blendTime, dt);
      along.z = damp(along.z, Math.cos(rest), 2 / ANIMATION.blendTime, dt);

      const stride = lerp(ANIMATION.walkStride * Math.max(0.2, moving), ANIMATION.runStride, running);
      const lastPhase = phase;
      phase = (phase + (backwards ? -1 : 1) * (shownSpeed / stride) * dt + 1) % 1;
      // Stopy dotykają ziemi na początku i w połowie cyklu.
      if (Math.floor(lastPhase * 2) !== Math.floor(phase * 2) && speed > 0.8 && !airborne && !swim && !dead && roll === null)
        listeners.onMove?.('step', clamp(shownSpeed / PLAYER.runSpeed, 0.4, 1));
      for (const action of [upper.walk, upper.run]) action.time = armPhase() * action.getClip().duration;
      if (swing !== null) for (const { attack } of [lower, upper]) attack.time = Math.min(swing, attack.getClip().duration - 0.001);

      // Mikser pomija kości, których klip nie zmienił, więc przed nim cofamy własne poprawki.
      bones.forEach((bone, i) => bone.quaternion.copy(clean[i]));
      hips.position.copy(cleanHips);
      mixer.update(dt);
      bones.forEach((bone, i) => clean[i].copy(bone.quaternion));
      cleanHips.copy(hips.position);
      poseSteps();
      if (!moves?.twoHanded) forearmL.quaternion.slerp(turn.identity(), ANIMATION.guardPose.elbow * guard);
      poseJump(dt, airborne && !dead && roll === null);
      const rolled = poseRoll(dead ? null : roll);
      hips.quaternion.premultiply(turn.setFromAxisAngle(UP, legTurn));
      spine.quaternion.premultiply(turn.setFromAxisAngle(UP, -legTurn / 2));
      chest.quaternion.premultiply(turn);

      // Ujemny obrót wokół X to odchylenie do tyłu. Ogłuszony pochyla się i chwieje.
      hitLeft = Math.max(0, hitLeft - dt);
      const hit = hitLeft / ANIMATION.hitTime;
      lean.set(-hit * ANIMATION.hitLean + dizzy * (0.35 + 0.08 * Math.sin(time * 9)), 0, dizzy * 0.16 * Math.sin(time * 6));
      spine.quaternion.premultiply(turn.setFromEuler(lean));
      for (const material of materials.values()) material.emissive.copy(flash).multiplyScalar(hit * 0.8);

      if (!stowed) poseWeapon(dt, dead ? null : swing, heavy, pitch);
      const tilt = poseSwim(dt, swim && !dead);

      fall = dead ? Math.min(1, fall + dt / ANIMATION.fallTime) : 0;
      root.rotation.x = -(Math.PI / 2) * fall * fall;
      root.position.y += ANIMATION.lieHeight * fall * fall;
      // W skręcie biegnąca postać przechyla się do środka zakrętu.
      const { rotation } = root, turned = lastYaw === null || dt === 0 ? 0 : Math.atan2(Math.sin(rotation.y - lastYaw), Math.cos(rotation.y - lastYaw)) / dt;
      lastYaw = rotation.y;
      bank = damp(bank, clamp(turned * shownSpeed * ANIMATION.bank.factor, -ANIMATION.bank.max, ANIMATION.bank.max) * running, ANIMATION.bank.speed, dt);
      rotation.z = dead || rolled ? 0 : -bank;
      if (rolled) { // pełny obrót wokół środka ciała, a nie wokół stóp
        const { center, low } = ANIMATION.roll, { tumble, tuck, rise } = rolled, lift = rise > 0 ? ANIMATION.roll.riseLift : ANIMATION.roll.lift, angle = 2 * Math.PI * tumble * tumble * (3 - 2 * tumble), yaw = root.rotation.y;
        const at = (rise || tumble) * (lift.length - 1), i = Math.min(lift.length - 2, Math.floor(at)); // zwinięte ciało nie jest kołem, lift trzyma je tuż nad ziemią
        root.rotation.x = angle;
        root.position.y += lerp(center, low, tuck) - center * Math.cos(angle) + lerp(lift[i], lift[i + 1], at - i);
        root.position.x -= center * Math.sin(angle) * Math.sin(yaw);
        root.position.z -= center * Math.sin(angle) * Math.cos(yaw);
      }
      if (tilt > 0 && !rolled) { // obrót wokół klatki piersiowej, która trzyma się powierzchni wody
        const { center } = ANIMATION.swim, back = center * Math.sin(tilt);
        root.rotation.x = tilt;
        root.position.y += center * (1 - Math.cos(tilt));
        root.position.x -= back * Math.sin(rotation.y);
        root.position.z -= back * Math.cos(rotation.y);
      }
      if (swim && dead) root.position.y += ANIMATION.swim.deadRise * fall * fall; // ciało unosi się na wodzie
      if (tag) {
        const { center } = ANIMATION.swim, above = NAME_TAG.y - center;
        tag.sprite.position.set(0, center + above * Math.cos(tilt), -above * Math.sin(tilt)); // nazwa zostaje nad głową pływaka
      }
      poseHelm(dt, dead ? null : grip);
      if (tag) tag.sprite.visible = !dead && !(rolled?.tumble < 1);
      const shown = !isProtected || Math.floor(time / ANIMATION.blinkTime) % 2 === 0;
      for (const mesh of originals.keys()) mesh.visible = shown && !hidden.has(mesh) && !(stowed && (mesh.name === 'Sword' || mesh.name === 'Shield'));
      for (const part of [held, bow, quiver]) part.visible = shown && !stowed;
      for (const fist of fists) fist.visible = shown;
    },
  };
}
