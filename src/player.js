// Własna postać: klawisze, mysz, ruch z kolizjami, skok, ciosy i blok, miejsce startu i kamera zza pleców.
import * as THREE from 'three';
import { attackOf, createFighter, swingClipTime } from './combat.js';
import { CAMERA, JUMP, PLAYER, ROLL, SPAWN } from './config.js';
import { clearDistance, heightAt, insideSolid, moveWithCollisions, overlapsObject, shorePoint, smoothHeightAt, supportAt } from './world.js';

const { clamp, damp } = THREE.MathUtils;
const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const round2 = (v) => Math.round(v * 100) / 100;
const MOVE_KEYS = ['KeyW', 'KeyA', 'KeyS', 'KeyD'];
const ROLL_KEYS = ['ControlLeft', 'ControlRight', 'KeyC'], WALK_KEYS = ['ShiftLeft', 'ShiftRight'];
const MAX_MOUSE_JUMP = 400; // większe skoki to błąd przeglądarki przy łapaniu myszy
const RELOCK_MS = 1300;
const LEFT = 0, MIDDLE = 1, RIGHT = 2;
const ZOOM_KEY = 'wikingowie-kamera';
const NOTCH = [100, 3, 1]; // jeden ząbek kółka w pikselach, liniach i stronach, zależnie od przeglądarki
const JUMP_SPEED = Math.sqrt(2 * JUMP.gravity * JUMP.height); // tyle, żeby szczyt skoku wypadł na JUMP.height

function loadZoom() {
  try {
    const zoom = Number(localStorage.getItem(ZOOM_KEY));
    return zoom >= CAMERA.zoom[0] && zoom <= CAMERA.zoom[1] ? zoom : CAMERA.distance;
  } catch {
    return CAMERA.distance;
  }
}

// Miejsce na brzegu najdalej od innych graczy, a gdy nikogo nie ma, losowe.
export function pickSpawn(others) {
  const first = Math.floor(Math.random() * SPAWN.points);
  let best = null, bestGap = -1;
  for (let i = 0; i < SPAWN.points; i++) {
    const point = shorePoint(((first + i) / SPAWN.points) * Math.PI * 2, SPAWN.inland);
    const gap = Math.min(...others.map((o) => Math.hypot(o.x - point.x, o.z - point.z)));
    if (gap > bestGap) [best, bestGap] = [point, gap];
  }
  return best;
}

// events: { getOthers(): [{ x, z }] żywych graczy, onWindup(heavy), onStrike(heavy, power): cios wyprowadzony albo strzał,
//   onHit(heavy, attack): chwila trafienia, onCancel(), onTired(), onRespawn() }
export function createPlayer(viking, camera, canvas, events) {
  const pos = new THREE.Vector3(), vel = { x: 0, z: 0 }, view = { yaw: 0, pitch: CAMERA.startPitch };
  const keys = new Set(), head = new THREE.Vector3(), pivot = new THREE.Vector3(), target = new THREE.Vector3(), fighter = createFighter();
  const back = new THREE.Vector3(), right = new THREE.Vector3();
  let zoom = loadZoom(), wheelHeld = false, wheelAt = -Infinity; // wybrana odległość kamery i wciśnięcie kółka
  let bodyYaw = 0, cameraDistance = zoom, cameraSide = CAMERA.side, cameraReach = zoom, active = false, moved = false, blockHeld = false;
  let heldBy = null; // przycisk, który trzyma zamach
  let grounded = true, onObject = false, sliding = false, riseSpeed = 0, walking = false;
  let rolling = null; // { yaw, done: przebyta część drogi 0-1 }
  let relock = 0; // zegar ponownej próby złapania myszy
  let queued = null; // atak wciśnięty w trakcie przewrotu: { button, heavy, held }
  let settled = 1; // 0-1, jak bardzo postać rysujemy na wygładzonym terenie

  function placeAt(x, z, yaw = view.yaw) {
    pos.set(x, -Infinity, z); // stawia na ziemi, a nie na kamieniu
    moveWithCollisions(pos, 0, 0);
    pos.y = heightAt(pos.x, pos.z);
    vel.x = vel.z = riseSpeed = 0;
    grounded = true;
    onObject = false;
    rolling = null;
    view.yaw = bodyYaw = yaw;
    head.set(pos.x, pos.y + CAMERA.height, pos.z);
    cameraDistance = cameraReach = zoom;
    cameraSide = CAMERA.side;
  }

  // ---------- klawisze i mysz ----------

  const hasMouse = () => active && document.pointerLockElement === canvas;

  function lockMouse() {
    // Zaraz po Esc przeglądarka przez chwilę odmawia ponownego złapania myszy, więc próbujemy jeszcze raz.
    if (document.pointerLockElement === canvas) return;
    canvas.requestPointerLock()?.catch?.(() => {
      clearTimeout(relock);
      relock = setTimeout(() => {
        if (active && document.hasFocus() && document.pointerLockElement !== canvas) canvas.requestPointerLock()?.catch?.(() => {});
      }, RELOCK_MS);
    });
  }

  // Zamach trwa, dopóki trzymany jest ten sam przycisk, który go zaczął.
  function pressAttack(button, heavy) {
    if (fighter.roll !== null) return void (queued = { button, heavy, held: true });
    const result = fighter.startWindup(heavy);
    if (result === 'started') {
      heldBy = button;
      events.onWindup(heavy);
    } else if (result === 'tired') events.onTired();
  }
  function releaseAttack(button) {
    if (heldBy === button) heldBy = null;
    if (queued?.button === button) queued.held = false;
  }
  // Przewrót się skończył: zamach rusza od razu, a gdy przycisk już puszczono, cios wyjdzie sam po najkrótszym zamachu.
  function startQueued() {
    if (!queued || fighter.roll !== null) return;
    const { button, heavy, held } = queued;
    queued = null;
    pressAttack(button, heavy);
    if (!held) releaseAttack(button);
  }
  function cancelAttack() {
    heldBy = queued = null;
    if (fighter.cancelWindup()) events.onCancel();
  }

  function jump() {
    if (!grounded) return;
    const result = fighter.startJump();
    if (result === 'tired') events.onTired();
    if (result !== 'started') return;
    grounded = false;
    riseSpeed = JUMP_SPEED;
    moved = true;
  }

  // Kierunek z klawiszy w układzie świata albo null, gdy nic nie jest wciśnięte.
  function wantedDirection() {
    const forward = keys.has('KeyW') - keys.has('KeyS'), right = keys.has('KeyD') - keys.has('KeyA'), length = Math.hypot(forward, right);
    if (!length) return null;
    const sin = Math.sin(view.yaw), cos = Math.cos(view.yaw);
    return { x: (sin * forward - cos * right) / length, z: (cos * forward + sin * right) / length };
  }

  function roll() {
    if (!grounded) return;
    const { winding } = fighter, result = fighter.startRoll();
    if (result === 'tired') events.onTired();
    if (result !== 'started') return;
    heldBy = null;
    if (winding) events.onCancel();
    const direction = wantedDirection();
    rolling = { yaw: direction ? Math.atan2(direction.x, direction.z) : bodyYaw, done: 0 };
    moved = true;
  }

  // Menu, Esc i utrata fokusu: nic nie jest wciśnięte, a zamach przepada bez ciosu.
  function releaseAll() {
    keys.clear();
    blockHeld = wheelHeld = false;
    cancelAttack();
  }

  addEventListener('keydown', (e) => {
    if (!active) return;
    if (e.ctrlKey || ROLL_KEYS.includes(e.code)) e.preventDefault(); // Ctrl+S, Ctrl+D i inne skróty nie wyskakują w grze
    if (MOVE_KEYS.includes(e.code)) keys.add(e.code);
    if (e.code === 'Space') e.preventDefault(); // inaczej spacja naciska ostatnio kliknięty przycisk
    if (e.repeat) return; // przytrzymany klawisz nie powtarza skoku ani zamachu
    if (e.code === 'Space') jump();
    if (ROLL_KEYS.includes(e.code)) roll();
    if (WALK_KEYS.includes(e.code)) walking = !walking;
    if (e.code === 'KeyE') pressAttack('KeyE', true);
  });
  addEventListener('keyup', (e) => {
    keys.delete(e.code);
    releaseAttack(e.code);
  });
  addEventListener('blur', releaseAll);
  canvas.addEventListener('click', () => { if (active) lockMouse(); });
  document.addEventListener('mousedown', (e) => {
    if (active && e.button === MIDDLE) {
      e.preventDefault(); // inaczej kółko włącza autoprzewijanie
      wheelHeld = true;
      wheelAt = performance.now();
    }
    if (!hasMouse()) return; // pierwsze kliknięcie tylko łapie mysz
    if (e.button === LEFT) pressAttack(LEFT, false);
    if (e.button === MIDDLE) pressAttack(MIDDLE, true);
    if (e.button === RIGHT) {
      blockHeld = true;
      cancelAttack();
    }
  });
  document.addEventListener('mouseup', (e) => {
    if (e.button === RIGHT) blockHeld = false;
    if (e.button === MIDDLE) {
      wheelHeld = false;
      wheelAt = performance.now();
    }
    releaseAttack(e.button);
  });
  // Kółko: zoom kamery. Strona się nie przewija ani nie powiększa, także z Ctrl.
  document.addEventListener('wheel', (e) => {
    if (active || e.ctrlKey) e.preventDefault();
    if (!hasMouse() || wheelHeld || performance.now() - wheelAt < CAMERA.zoomPause * 1000) return;
    zoom = clamp(zoom * CAMERA.zoomStep ** clamp(e.deltaY / NOTCH[e.deltaMode], -3, 3), ...CAMERA.zoom);
    try { localStorage.setItem(ZOOM_KEY, zoom.toFixed(2)); } catch { /* bez zapisu też działa */ }
  }, { passive: false });
  document.addEventListener('auxclick', (e) => { if (active && e.button === MIDDLE) e.preventDefault(); });
  document.addEventListener('contextmenu', (e) => { if (active) e.preventDefault(); });
  document.addEventListener('mousemove', (e) => {
    if (!hasMouse()) return;
    if (Math.abs(e.movementX) > MAX_MOUSE_JUMP || Math.abs(e.movementY) > MAX_MOUSE_JUMP) return;
    view.yaw = wrapAngle(view.yaw - e.movementX * CAMERA.sensitivity);
    view.pitch = clamp(view.pitch + e.movementY * CAMERA.sensitivity, CAMERA.minPitch, CAMERA.maxPitch);
  });

  // ---------- ruch ----------

  // Każdy odsuwa tylko siebie, więc obaj gracze rozchodzą się na swoich ekranach.
  function separateFromOthers(dt) {
    const reach = 2 * PLAYER.radius;
    for (const other of events.getOthers()) {
      let dx = pos.x - other.x, dz = pos.z - other.z, distance = Math.hypot(dx, dz);
      if (distance >= reach) continue;
      if (distance < 0.001) { // dokładnie to samo miejsce: losowy kierunek
        const angle = Math.random() * Math.PI * 2;
        [dx, dz, distance] = [Math.sin(angle), Math.cos(angle), 1];
        pos.x += dx * 0.001;
      }
      dx /= distance;
      dz /= distance;
      const overlap = reach - Math.hypot(pos.x - other.x, pos.z - other.z), push = Math.min(overlap, PLAYER.pushSpeed * dt);
      moveWithCollisions(pos, dx * push, dz * push);
      const approach = vel.x * dx + vel.z * dz;
      if (approach < 0) {
        vel.x -= dx * approach;
        vel.z -= dz * approach;
      }
    }
  }

  // Stopy trzymają się terenu albo przedmiotu, w powietrzu działa grawitacja, a za krawędzią przedmiotu się spada.
  function updateHeight(dt) {
    const { height: ground, object } = supportAt(pos.x, pos.z, pos.y);
    if (grounded && onObject && !object && ground < pos.y - 0.05) {
      grounded = false;
      riseSpeed = 0;
    }
    if (!grounded) {
      const rise = riseSpeed * dt - (JUMP.gravity * dt * dt) / 2;
      if (rise > 0 && insideSolid(pos.x, pos.y + rise + JUMP.headRoom, pos.z, 0.1)) riseSpeed = 0; // głowa pod dachem
      else pos.y += rise;
      riseSpeed -= JUMP.gravity * dt;
      if (pos.y > ground) return;
      grounded = true;
      riseSpeed = 0;
    }
    onObject = Boolean(object);
    pos.y = ground;
  }

  // Jaka część wstawania po przewrocie już minęła, 0 w trakcie obrotu.
  const rising = () => Math.max(0, ((fighter.roll ?? 1) * ROLL.duration - ROLL.tumble) / (ROLL.duration - ROLL.tumble));

  // Droga przewrotu w tej klatce. Cały przewrót ma zawsze ROLL.distance, niezależnie od liczby klatek.
  // Kto przy wstawaniu trzyma klawisze, płynnie przechodzi z niego w bieg.
  function rollStep(dt) {
    const { tumbleShare, startSpeed, duration, tumble, distance } = ROLL, u = rising(), k = Math.min(1, ((fighter.roll ?? 1) * duration) / tumble);
    const done = tumbleShare * (startSpeed * k + (1 - startSpeed) * k * k) + (1 - tumbleShare) * u * (2 - u), step = (done - rolling.done) * distance;
    rolling.done = done;
    const direction = u > 0 ? wantedDirection() : null, own = (walking ? PLAYER.walkSpeed : PLAYER.runSpeed) * u * u * dt;
    return { x: Math.sin(rolling.yaw) * step + (direction?.x ?? 0) * own, z: Math.cos(rolling.yaw) * step + (direction?.z ?? 0) * own };
  }

  // Prędkość zmienia się o stałą wartość na sekundę: rozpęd bez szarpnięcia i zatrzymanie bez ślizgania.
  function steer(wantX, wantZ, dt) {
    const dx = wantX - vel.x, dz = wantZ - vel.z, gap = Math.hypot(dx, dz);
    if (gap === 0) return;
    const speed = Math.hypot(vel.x, vel.z), want = Math.hypot(wantX, wantZ), along = speed * want > 0.01 ? (vel.x * wantX + vel.z * wantZ) / (speed * want) : 1;
    const rate = along < 0.7 ? PLAYER.turning : want < speed ? PLAYER.braking : PLAYER.acceleration, share = Math.min(1, (rate * dt) / gap);
    vel.x += dx * share;
    vel.z += dz * share;
  }

  // Czy postać trzyma się kierunku kamery: od początku zamachu do końca ciosu, w bloku i przy łuku.
  const acting = () => !fighter.dead && !fighter.stunned && (fighter.swing !== null || fighter.blocking);

  // W akcji postać szybko staje przodem tam, gdzie kamera. Poza nią obraca się w stronę marszu, a stojąc zostaje, jak stała.
  function turnBody(dt) {
    if (rolling && rising() === 0) return void (bodyYaw = rolling.yaw);
    if (fighter.dead || fighter.stunned) return;
    if (acting()) return void (bodyYaw = wrapAngle(bodyYaw + wrapAngle(view.yaw - bodyYaw) * (1 - Math.exp(-PLAYER.actionTurnSpeed * dt))));
    const direction = wantedDirection();
    if (!direction) return;
    const step = wrapAngle(Math.atan2(direction.x, direction.z) - bodyYaw) * (1 - Math.exp(-(rolling ? ROLL.riseTurn : PLAYER.turnSpeed) * dt));
    bodyYaw = wrapAngle(bodyYaw + clamp(step, -PLAYER.turnLimit * dt, PLAYER.turnLimit * dt));
  }

  function updateMovement(dt) {
    if (rolling && fighter.dead) rolling = null;
    sliding = (!grounded && riseSpeed < 0) || overlapsObject(pos); // zsuwanie trwa też chwilę po lądowaniu i przy zejściu po zboczu obok kamienia
    const falling = sliding, fromX = pos.x, fromZ = pos.z, inRoll = rolling;
    if (rolling) {
      const step = rollStep(dt);
      moveWithCollisions(pos, step.x, step.z, falling);
      if (fighter.roll === null) rolling = null;
    } else {
      const direction = wantedDirection(), pace = (walking ? PLAYER.walkSpeed : PLAYER.runSpeed) * fighter.speedFactor;
      const speed = acting() ? Math.min(pace, PLAYER.walkSpeed) : pace; // zwrócona do przeciwnika postać tylko chodzi
      if (direction) moved = true;
      steer((direction?.x ?? 0) * speed, (direction?.z ?? 0) * speed, dt);
      moveWithCollisions(pos, vel.x * dt, vel.z * dt, falling);
    }
    // Prędkość po kolizji: przy ścianie zostaje tylko ruch wzdłuż niej.
    vel.x = (pos.x - fromX) / dt;
    vel.z = (pos.z - fromZ) / dt;
    const push = fighter.pushStep(dt);
    moveWithCollisions(pos, push.x, push.z, falling);
    if (!fighter.dead) separateFromOthers(dt);
    updateHeight(dt);

    turnBody(dt);
    if (inRoll && !rolling) { // z przewrotu wychodzi się najwyżej biegiem, a bez klawiszy od razu się staje
      const share = wantedDirection() ? Math.min(1, PLAYER.runSpeed / (Math.hypot(vel.x, vel.z) || 1)) : 0;
      vel.x *= share;
      vel.z *= share;
    }
    const { swing } = fighter;
    settled = clamp(settled + (grounded && !onObject ? dt : -dt) / 0.1, 0, 1);
    viking.root.position.copy(pos);
    viking.root.position.y += (smoothHeightAt(pos.x, pos.z) - pos.y) * (grounded && !onObject ? settled : 0);
    viking.root.rotation.y = bodyYaw;
    viking.update(dt, {
      speed: Math.hypot(vel.x, vel.z),
      moveAngle: wrapAngle(Math.atan2(vel.x, vel.z) - bodyYaw), facing: acting(),
      swing: swing ? swingClipTime(swing) : null, heavy: Boolean(swing?.heavy), pitch: view.pitch,
      blocking: fighter.blocking, stunned: fighter.stunned, dead: fighter.dead, roll: rolling ? fighter.roll : null, airborne: !grounded, isProtected: fighter.protected,
    });
  }

  function updateCamera(dt) {
    const comeBack = (value, free) => Math.min(free, damp(value, free, CAMERA.returnSpeed, dt)); // przy drzewie od razu bliżej, potem płynnie z powrotem
    const lastReach = cameraReach;
    cameraReach = damp(cameraReach, fighter.weapon === 'bow' && fighter.winding ? Math.min(zoom, CAMERA.aimDistance) : zoom, CAMERA.zoomSpeed, dt);
    head.set(pos.x, damp(head.y, (grounded && !onObject ? smoothHeightAt(pos.x, pos.z) : pos.y) + CAMERA.height, 14, dt), pos.z);
    right.set(-Math.cos(view.yaw), 0, Math.sin(view.yaw));
    pivot.copy(head);
    while (pivot.y > pos.y + 0.8 && insideSolid(pivot.x, pivot.y, pivot.z, 0.15)) pivot.y -= 0.05; // głowa pod belką albo dachem
    cameraSide = comeBack(cameraSide, clearDistance(pivot, right, CAMERA.side));
    target.copy(pivot).addScaledVector(right, cameraSide);
    back.set(-Math.sin(view.yaw) * Math.cos(view.pitch), Math.sin(view.pitch), -Math.cos(view.yaw) * Math.cos(view.pitch));
    const free = Math.max(CAMERA.minDistance, clearDistance(target, back, cameraReach));
    cameraDistance = comeBack(cameraDistance + Math.max(0, cameraReach - lastReach), free); // oddalanie kółkiem nie czeka na powrót zza drzewa
    camera.position.copy(target).addScaledVector(back, cameraDistance);
    camera.lookAt(target.copy(camera.position).sub(back)); // zawsze dokładnie tam, gdzie wskazuje mysz
    viking.root.visible = cameraDistance > CAMERA.hideBodyDistance;
  }

  return {
    pos, vel, view, keys, fighter, placeAt, lockMouse, pressAttack, releaseAttack, cancelAttack, jump, roll,
    get sliding() { return sliding; },
    get cameraDistance() { return cameraDistance; },
    get zoom() { return zoom; },
    set zoom(value) { zoom = value; },
    // Dokąd zwrócona jest postać. Kierunek kamery to view.yaw.
    get bodyYaw() { return bodyYaw; },
    get walking() { return walking; },
    set walking(value) { walking = value; },
    // Szybkie kliknięcie: cios wychodzi sam po najkrótszym zamachu.
    attack(heavy) {
      pressAttack('click', heavy);
      releaseAttack('click');
    },
    get grounded() { return grounded; },
    get moved() { return moved; },
    get blockHeld() { return blockHeld; },
    set blockHeld(value) { blockHeld = value; },
    setWeapon(key) {
      cancelAttack();
      fighter.setWeapon(key);
      viking.setWeapon(key);
    },
    // Nieaktywny gracz (otwarte menu) stoi, ale nadal jest na wyspie i można go trafić.
    setActive(value) {
      active = value;
      if (value) return;
      clearTimeout(relock);
      releaseAll();
    },
    stop() {
      releaseAll();
      vel.x = vel.z = 0;
    },
    spawn(others) {
      const { x, z } = pickSpawn(others);
      placeAt(x, z, Math.atan2(-x, -z)); // przodem do środka wyspy
      view.pitch = CAMERA.startPitch;
      moved = false;
    },
    // Cios od gracza z kierunku (dx, dz). Zwraca skutek albo null.
    takeHit(heavy, dx, dz, by, power) {
      const { winding } = fighter, result = fighter.takeHit(heavy, dx, dz, bodyYaw, by, power); // blok chroni od przodu postaci, tak jak ją widać
      if (result) viking.showHit(result.blocked);
      if (winding && !fighter.winding) cancelAttack(); // ogłuszenie i śmierć opuszczają miecz
      return result;
    },
    // Nasz cios trafił w tarczę gracza, od którego do nas jest kierunek (dx, dz).
    bounceOff(heavy, dx, dz) {
      cancelAttack();
      fighter.bounceOff(heavy, dx, dz);
    },
    // [x, z, yaw, vx, vz, anim, hp, stamina, kills, deaths, lift, pitch]
    snapshot: () => [
      ...[pos.x, pos.z, bodyYaw, vel.x, vel.z].map(round2),
      fighter.anim, Math.ceil(fighter.health), Math.floor(fighter.stamina), fighter.kills, fighter.deaths,
      round2(Math.max(0, pos.y - heightAt(pos.x, pos.z))), round2(view.pitch),
    ],
    update(dt) {
      const { released, hit, respawned } = fighter.update(dt, { block: blockHeld, holding: heldBy !== null, grounded });
      startQueued();
      if (respawned) events.onRespawn();
      if (released) events.onStrike(released.heavy, released.power);
      updateMovement(dt);
      if (hit) events.onHit(hit.heavy, attackOf(hit.heavy, fighter.weapon));
      updateCamera(dt);
    },
  };
}
