// Sprawdza łuk: siłę strzału, lot, blok, przeszkody i to, co widzą inni (?net=local).
// Uruchomienie: npm test. Zrzuty ekranu trafiają do tests/shots.
import { byPower, createFighter, drawPower, parseEvent } from '../src/combat.js';
import { ARROW, SMITHY, WEAPONS } from '../src/config.js';
import { runTest, shots } from './helpers.mjs';

const near = (a, b, tolerance = 0.01) => Math.abs(a - b) <= tolerance;

await runTest(5270, async ({ browser, url, check, watch }) => {
  // ---------- zasady ----------
  const { shot } = WEAPONS.bow, archer = createFighter();
  archer.setWeapon('bow');
  const draw = (hold) => {
    archer.stamina = 100;
    archer.startWindup(false);
    for (let t = 0.01; t < 4; t += 0.01) {
      const { released, hit } = archer.update(0.01, { holding: t < hold, block: true });
      if (hit) return 'cios ręczny';
      if (released) {
        const busy = archer.startWindup(false), cost = Math.round(100 - archer.stamina);
        let pause = 0;
        while (archer.swing) { archer.update(0.01); pause += 0.01; }
        return { at: t, damage: Math.round(byPower(shot.damage, released.power)), speed: byPower(shot.speed, released.power), cost, busy, pause };
      }
    }
    return null;
  };
  const quick = draw(0.05), half = draw(0.65), full = draw(1.02), long = draw(3);
  check('napięcie 0,3-1 s: obrażenia 10-25, prędkość 30-50 m/s', near(quick.at, 0.3, 0.02) && quick.damage === 10 && near(quick.speed, 30, 0.5) && near(half.damage, 17.5, 1) && full.damage === 25 && near(full.speed, 50, 0.1) && long.damage === 25,
    `kliknięcie ${quick.damage}, 0,65 s ${half.damage}, 1 s ${full.damage}, 3 s ${long.damage}`);
  check('10 staminy i 0,5 s przerwy', full.cost === 10 && full.busy === 'busy' && near(full.pause, 0.5, 0.03), `-${full.cost} staminy, przerwa ${full.pause.toFixed(2)} s`);
  archer.stamina = 100;
  archer.update(0.1, { block: true });
  check('łuk bez bloku i mocnego ataku', !archer.blocking && archer.startWindup(true) === 'busy' && !archer.swing && drawPower(0.3) === 0 && drawPower(1) === 1);
  const hitWith = (weapon, block, yaw = 0, stamina = 100) => {
    const f = createFighter();
    f.setWeapon(weapon);
    f.stamina = stamina;
    f.update(0.01, { block });
    return { ...f.takeHit(false, 0, -1, yaw, 'bow', 1), stamina: f.stamina };
  };
  const front = hitWith('sword', true), weak = hitWith('sword', true, 0, 2);
  check('tarcza zatrzymuje strzałę od przodu', front.damage === 0 && front.blocked && weak.damage === 0 && !weak.broken && hitWith('sword', true, Math.PI).damage === 25 && hitWith('axe', true).damage === 12.5 && hitWith('sword', false).damage === 25,
    'nawet bez staminy, od tyłu 25, przez trzonek topora połowa');
  const good = { t: 'shot', n: 1, x: 0, y: 1, z: 0, vx: 0, vy: 0, vz: 50 }, inBody = [2, 0, 0.1, 0.1, 0, 0, -1], arrowHit = { t: 'hit', weapon: 'bow', arrow: 3, spot: inBody, to: 'x', heavy: false, dx: 0, dz: 1 };
  check('błędne strzały są odrzucane', parseEvent(good) !== null && [{ ...good, vz: 200 }, { ...good, vz: 25 }, { ...good, n: -1 }, { ...good, x: NaN }, { ...good, y: '1' }, { t: 'hit', weapon: 'bow', to: 'x', heavy: false, dx: 0, dz: 1 },
    { t: 'hit', weapon: 'sword', arrow: 3, to: 'x', heavy: false, dx: 0, dz: 1 },
    { ...arrowHit, spot: undefined }, { ...arrowHit, spot: [99, 0, 0, 0, 0, 0, 1] }, { ...arrowHit, spot: [2, 9, 0, 0, 0, 0, 1] }, { ...arrowHit, spot: [2, 0, 0, 0, 0, 0, 0] }, { ...arrowHit, spot: 'abc' },
    { t: 'arrows', list: Array(31).fill({ key: 'a', spot: inBody, age: 1 }) }, { t: 'arrows', list: [{ key: 'a', spot: inBody, age: 900 }] }, { t: 'arrows', list: [null] }].every((e) => parseEvent(e) === null)
    && parseEvent(arrowHit) !== null && parseEvent({ t: 'arrows', list: [{ key: 'a', spot: inBody, age: 1 }] }) !== null);

  // ---------- dwie strony ----------
  const context = await browser.newContext();
  const open = async (name, color) => {
    const page = watch(await context.newPage());
    page.setDefaultTimeout(8000);
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto(`${url}?net=local`);
    await page.waitForFunction(() => window.__game, null, { timeout: 30000 });
    await page.evaluate((p) => __game.enter(p), { name, color, room: 'LUK' });
    await page.evaluate(() => { __game.session.settled = true; });
    return page;
  };
  const b = await open('Bruno', 3), a = await open('Anna', 1);
  await a.waitForFunction(() => __game.remotes.positions().length === 1);
  await b.waitForFunction(() => __game.remotes.positions().length === 1);

  // Anna wybiera łuk u kowala, tak jak gracz.
  await a.evaluate(() => { const { x, z } = __game.smith.root.position; __game.player.placeAt(x - Math.sin(0.994) * 2.2, z + Math.cos(0.994) * 2.2, 2.15); });
  await a.waitForTimeout(150);
  await a.keyboard.press('KeyF');
  await a.click('#weapon-list [data-weapon="bow"]');
  await a.waitForTimeout(300);
  if (!(await a.evaluate(() => document.pointerLockElement))) await a.mouse.click(640, 300);
  await a.waitForFunction(() => document.pointerLockElement?.id === 'game');
  check('wybór łuku: celownik u siebie, łuk u drugiego gracza', await a.isVisible('#crosshair') && (await b.evaluate(() => __game.remotes.weaponOf(__game.remotes.positions()[0].id))) === 'bow' && await b.isHidden('#crosshair'));

  // Ustawia graczy i celownik Anny na klatkę piersiową Bruna, z poprawką na opadanie strzały przy tej sile.
  const setUp = async (from, to, { block = false, turn = 0, power = 1, correct = true } = {}) => {
    const distance = Math.hypot(to[0] - from[0], to[1] - from[1]), drop = correct ? (ARROW.gravity * (distance / byPower(shot.speed, power)) ** 2) / 2 : 0;
    const yaw = Math.atan2(to[0] - from[0], to[1] - from[1]);
    await b.evaluate(([x, z, yaw, block]) => { const { player } = __game; player.blockHeld = block; player.fighter.health = player.fighter.stamina = 100; player.placeAt(x, z, yaw); }, [...to, yaw + Math.PI + turn, block]);
    await a.evaluate(([x, z, yaw]) => { const { player } = __game; player.cancelAttack(); player.fighter.stamina = 100; player.placeAt(x, z, yaw); __game.sound.log.length = 0; }, [...from, yaw]);
    await a.waitForTimeout(550);
    await a.evaluate(([to, drop]) => {
      const { player, world } = __game, { pos, view } = player, { heightAt } = world;
      const y = heightAt(...to) + 1.1 + drop;
      for (let i = 0; i < 12; i++) { // środek ekranu to prosta przez punkt nad prawym ramieniem
        const px = pos.x - Math.cos(view.yaw) * 0.6, pz = pos.z + Math.sin(view.yaw) * 0.6;
        view.yaw = Math.atan2(to[0] - px, to[1] - pz);
        view.pitch = Math.atan2(pos.y + 1.75 - y, Math.hypot(to[0] - px, to[1] - pz));
      }
    }, [to, drop]);
    await a.waitForTimeout(60);
  };
  const fire = async (hold) => {
    await a.mouse.down({ button: 'left' });
    await a.waitForTimeout(hold);
    await a.mouse.up({ button: 'left' });
  };
  const health = () => b.evaluate(() => __game.player.fighter.health);
  const count = (page) => page.evaluate(() => __game.arrows.list.map((s) => ({ x: s.pos.x, y: s.pos.y, z: s.pos.z, stuck: s.stuck })));

  await setUp([0, -6], [0, 6]);
  await a.mouse.down({ button: 'left' });
  await a.waitForTimeout(1250);
  await a.screenshot({ path: `${shots}luk-celowanie.png` });
  await b.screenshot({ path: `${shots}luk-u-innych.png` });
  const aiming = await b.evaluate(() => __game.remotes.positions()[0].swing?.phase);
  await a.mouse.up({ button: 'left' });
  await a.waitForTimeout(110);
  const flying = await count(b);
  await a.waitForTimeout(700);
  const hurt = await health(), gone = [(await count(a)).length, (await count(b)).length];
  const pushed = await a.evaluate(() => Math.hypot(__game.player.pos.x, __game.player.pos.z + 6));
  check('pełny strzał z 12 m trafia za 25', hurt === 75, `${hurt} życia`);
  check('drugi gracz widzi napinanie i strzałę, która go nie przelatuje', aiming === 'windup' && flying.length <= 1 && flying.every((s) => !s.stuck && s.z < 6.5) && gone.every((n) => n === 0));

  // Ta sama strzała tkwi w tym samym miejscu ciała na obu ekranach i jedzie razem z nim.
  const quills = (page, id) => page.evaluate((id) => __game.arrows.inBodies.filter((s) => !id || s.owner === id).map(({ owner, key, spot, age, confirmed }) => ({ owner, key, spot, age, confirmed })), id);
  const drawn = (page) => page.evaluate(() => { // miejsce grotu względem postaci, w którą trafił
    const { arrows, scene, remotes, session, viking } = __game;
    const mesh = scene.children.find((o) => o.isInstancedMesh && o.count === arrows.list.length + arrows.inBodies.length && o.count > 0 && o.instanceMatrix.count > 300), m = mesh.matrix.clone(), v = viking.root.position.clone();
    mesh.getMatrixAt(mesh.count - 1, m);
    v.setFromMatrixPosition(m);
    const { owner } = arrows.inBodies.at(-1), body = owner === session.selfId ? viking : remotes.vikingOf(owner);
    return body.root.worldToLocal(v).toArray();
  });
  const [mine, theirs] = [await quills(a), await quills(b)], bruno = await b.evaluate(() => __game.session.selfId);
  const [seenA, seenB] = [await drawn(a), await drawn(b)];
  check('strzała zostaje w ciele u obu graczy', mine.length === 1 && theirs.length === 1 && mine[0].confirmed && theirs[0].confirmed && mine[0].owner === bruno && theirs[0].owner === bruno && mine[0].spot.join() === theirs[0].spot.join()
    && Math.hypot(...seenA.map((n, i) => n - seenB[i])) < 0.12 && Math.hypot(seenA[0], seenA[2]) < 0.35 && seenA[1] > 0.7 && seenA[1] < 1.6, `grot ${Math.hypot(seenA[0], seenA[2]).toFixed(2)} m od osi ciała, na wysokości ${seenA[1].toFixed(2)} m`);
  await b.evaluate(() => __game.player.placeAt(9, 3, 1));
  await a.waitForTimeout(500);
  const moved = await drawn(a);
  check('strzała rusza się razem z ciałem', Math.hypot(...moved.map((n, i) => n - seenA[i])) < 0.12);

  await setUp([0, -4], [0, 4], { power: 0 });
  await fire(40);
  await a.waitForTimeout(1300);
  const tap = await health();
  check('szybkie kliknięcie: słaby strzał za 10', tap === 90, `${tap} życia`);

  await setUp([0, -6], [0, 6], { block: true });
  await fire(1100);
  await a.waitForTimeout(900);
  const shielded = await health(), still = await a.evaluate(() => Math.hypot(__game.player.pos.x, __game.player.pos.z + 6)), sounds = await b.evaluate(() => __game.sound.log.some((s) => s.name === 'shield'));
  check('tarcza od przodu zatrzymuje, łucznik stoi', shielded === 100 && still < 0.01 && pushed < 0.01 && sounds);
  check('strzała zatrzymana tarczą nie zostaje w ciele', (await quills(a)).length === 2 && (await quills(b)).length === 2);
  await setUp([0, -6], [0, 6], { block: true, turn: Math.PI });
  await fire(1100);
  await a.waitForTimeout(900);
  check('strzał w plecy omija tarczę', (await health()) === 75);
  await b.evaluate(() => { __game.player.blockHeld = false; });

  await setUp([0, -6], [0, 6]);
  await a.mouse.down({ button: 'left' });
  await a.waitForTimeout(600);
  await a.mouse.down({ button: 'right' });
  await a.mouse.up({ button: 'right' });
  await a.waitForTimeout(100);
  const lowered = await a.evaluate(() => ({ swing: __game.player.fighter.swing, stamina: __game.player.fighter.stamina, blocking: __game.player.fighter.blocking }));
  await a.mouse.up({ button: 'left' });
  await a.keyboard.press('KeyE');
  await a.waitForTimeout(700);
  check('prawy przerywa napinanie, E nic nie robi', !lowered.swing && lowered.stamina === 100 && (await health()) === 100 && (await count(a)).length === 0);

  // ---------- kropka i tor ----------
  const flight = await a.evaluate(() => {
    const { player, arrows, camera, world, viking } = __game, V = player.pos.constructor, out = {};
    __game.paused = true;
    const shootAt = (x, z, yaw, pitch, hold) => {
      for (let i = 0; i < 90; i++) player.update(1 / 60);
      player.cancelAttack();
      player.fighter.stamina = 100;
      player.placeAt(x, z, yaw);
      player.view.pitch = pitch;
      arrows.list.length = 0;
      player.pressAttack('t', false);
      for (let t = 0; t < hold; t += 1 / 60) player.update(1 / 60);
      const cheek = viking.bones[9].localToWorld(new V(-0.13, 0.1, 0.12)), hand = viking.bones[12].localToWorld(new V(0, 0, 0.04)), bow = viking.bowPosition(new V());
      player.releaseAttack('t');
      for (let i = 0; i < 40 && !arrows.list.length; i++) player.update(1 / 60);
      return { arrow: arrows.list[0], cheek: cheek.distanceTo(hand), bow };
    };
    const { arrow, cheek, bow } = shootAt(0, -9, 0, -0.35, 1.2), from = arrow.pos.clone(), vel = arrow.vel.clone();
    out.cheek = cheek;
    out.fromBow = from.distanceTo(bow);
    out.speed = vel.length();
    // Opad: o ile strzała jest niżej niż linia patrzenia przez kropkę, zmierzony na 10, 20 i 40 m od łuku, przy celu pod kropką
    // (pierwsza liczba, sam tor) i gdy pod kropką jest niebo (druga, razem z odległością łuku od kamery).
    out.drops = [10, 20, 40].map((d) => {
      const { arrow } = shootAt(0, -20, 0, -0.35, 1.2), from = arrow.pos.clone(), vel = arrow.vel.clone(), eye = camera.position.clone(), look = camera.getWorldDirection(new V());
      const flat = Math.hypot(vel.x, vel.z);
      let last = from.clone();
      const gone = () => Math.hypot(arrow.pos.x - from.x, arrow.pos.z - from.z), want = (d * flat) / vel.length();
      while (gone() < want && !arrow.stuck) { last = arrow.pos.clone(); arrows.update(1 / 480); }
      const k = (want - Math.hypot(last.x - from.x, last.z - from.z)) / (gone() - Math.hypot(last.x - from.x, last.z - from.z)), at = last.lerp(arrow.pos, k);
      const along = ((at.x - eye.x) * look.x + (at.z - eye.z) * look.z) / (look.x ** 2 + look.z ** 2);
      return [from.y + (vel.y * want) / flat - at.y, eye.y + look.y * along - at.y, Math.abs((at.x - eye.x) * look.z - (at.z - eye.z) * look.x) / Math.hypot(look.x, look.z)];
    });
    // Bez celu pod kropką strzała rusza w kierunku patrzenia.
    const { arrow: free } = shootAt(0, -20, 0, -0.35, 1.2);
    out.angle = free.vel.angleTo(camera.getWorldDirection(new V())) * 57.3;
    arrows.list.length = 0;
    __game.paused = false;
    return out;
  });
  check('strzała rusza z łuku, a dłoń jest przy policzku', flight.fromBow < 0.12 && flight.cheek < 0.1, `${(flight.fromBow * 100).toFixed(0)} cm od łuku, dłoń ${(flight.cheek * 100).toFixed(0)} cm od policzka`);
  check('opad przy pełnym napięciu', near(flight.speed, 50, 0.2) && [0.36, 1.44, 5.76].every((want, i) => near(flight.drops[i][0], want, 0.04)) && flight.drops.every(([own, seen, side]) => Math.abs(seen - own) < 0.6 && side < 0.6),
    [10, 20, 40].map((d, i) => `${d} m: ${flight.drops[i][0].toFixed(2)} m (pod kropką na tle nieba ${flight.drops[i][1].toFixed(2)} m, w bok ${flight.drops[i][2].toFixed(2)} m)`).join(', '));
  check('bez celu pod kropką strzała rusza tam, gdzie patrzymy', flight.angle < 1.5, `${flight.angle.toFixed(1)}° różnicy`);

  // Bruno idzie w poprzek i stoi w różnych odległościach: kropka na nim oznacza trafienie.
  const hits = [], lanes = await a.evaluate(() => { // wolne pasy bez drzew i pagórków na linii strzału
    const { world } = __game, clear = (ax, az, bx, bz) => {
      const ya = world.heightAt(ax, az) + 1.4, yb = world.heightAt(bx, bz) + 1.1;
      for (let k = 0; k <= 1; k += 0.01) for (const w of [-0.9, 0, 0.9]) {
        const x = ax + (bx - ax) * k + w, z = az + (bz - az) * k;
        if (world.heightAt(x, z) < 0.2 || world.heightAt(x, z) > ya + (yb - ya) * k - 0.5 || world.insideSolid(x, ya + (yb - ya) * k, z, 0.6)) return false;
      }
      return true;
    };
    return [2, 6, 20, 40].map((d) => {
      for (let i = 0; i < 4000; i++) {
        const t = i * 2.4, r = (i % 40), q = i * 0.7, x = Math.sin(t) * r, z = Math.cos(t) * r, to = [x + Math.sin(q) * d, z + Math.cos(q) * d];
        if (Math.hypot(...to) < 39 && clear(x, z, ...to)) return [d, [x, z], to];
      }
      return [d, null, null];
    });
  });
  for (const [distance, from, to] of lanes) {
    await setUp(from, to);
    await fire(1100);
    await a.waitForTimeout(1000);
    hits.push([distance, await health()]);
  }
  check('celując nad przeciwnikiem o wielkość opadu, trafia się z 2, 6, 20 i 40 m', hits.every(([, h]) => h === 75), hits.map(([d, h]) => `${d} m: ${100 - h}`).join(', '));
  const straight = [];
  for (const [distance, from, to] of lanes) {
    await setUp(from, to, { correct: false });
    await fire(1100);
    await a.waitForTimeout(1000);
    straight.push([distance, await health()]);
  }
  check('kropka na piersi trafia z bliska, a z 20 i 40 m strzała spada przed celem', straight.map(([, h]) => h).join() === '75,75,100,100', straight.map(([d, h]) => `${d} m: ${100 - h}`).join(', '));

  const colors = await a.evaluate(async () => {
    const { player, remotes } = __game, out = {}, wait = () => new Promise((r) => setTimeout(r, 120)), red = () => document.querySelector('#crosshair').classList.contains('reaches');
    const [other] = remotes.positions();
    for (const [weapon, reach] of [['sword', 2], ['spear', 2.8], ['axe', 2.3]]) {
      player.setWeapon(weapon);
      out[weapon] = [];
      for (const distance of [1.2, reach - 0.15, reach + 0.25]) {
        player.placeAt(other.x, other.z - distance, 0);
        // kropka na środku przeciwnika
        for (let i = 0; i < 8; i++) player.view.yaw = Math.atan2(other.x - (player.pos.x - Math.cos(player.view.yaw) * 0.6), other.z - (player.pos.z + Math.sin(player.view.yaw) * 0.6));
        player.view.pitch = 0.2;
        await wait();
        out[weapon].push(red());
      }
      player.placeAt(other.x, other.z - 1.2, Math.PI);
      await wait();
      out[weapon].push(red());
    }
    player.setWeapon('bow');
    await wait();
    out.bow = red();
    return out;
  });
  check('kropka zmienia kolor, gdy cios dosięgnie', ['sword', 'spear', 'axe'].every((w) => colors[w].join() === 'true,true,false,false') && !colors.bow, 'blisko tak, za daleko i tyłem nie');

  // Pień przed łukiem, choć kropka go omija: znak X pokazuje, gdzie naprawdę utknie strzała.
  await setUp([0, -6], [0, 6]);
  const blocked = await a.evaluate(() => {
    const { player, world, step, arrows, camera } = __game, mark = document.querySelector('#blocked'), out = { seen: 0, wrong: 0, open: 0, cost: 0, list: [] };
    __game.paused = true;
    const trees = world.obstacles.filter((o) => o.kind === 'oak' && Math.hypot(o.x, o.z) < 34);
    for (const o of trees) for (const shift of [-0.1, 0.15, 0.4, 1.6]) {
      player.cancelAttack();
      for (let i = 0; i < 40; i++) player.update(1 / 30);
      player.fighter.stamina = 100;
      player.placeAt(o.x + shift, o.z - 2.4, 0);
      player.view.pitch = 0.02;
      arrows.list.length = 0;
      player.pressAttack('t', false);
      for (let i = 0; i < 70; i++) player.update(1 / 60);
      const begin = performance.now();
      step(1 / 60);
      out.cost = Math.max(out.cost, performance.now() - begin);
      const shown = !mark.hidden && mark.style.transform.match(/-?[\d.]+/g).map(Number);
      const look = camera.getWorldDirection(player.pos.clone()), view = camera.clone();
      player.releaseAttack('t');
      for (let i = 0; i < 20 && !arrows.list.length; i++) player.update(1 / 60);
      const [arrow] = arrows.list;
      for (let i = 0; i < 250 && !arrow.stuck && !arrow.waiting; i++) arrows.update(1 / 60);
      const end = arrow.pos.clone().project(view), x = ((end.x + 1) / 2) * innerWidth, y = ((1 - end.y) / 2) * innerHeight;
      const before = out.wrong;
      if (shown) { out.seen++; if (Math.hypot(shown[0] - x, shown[1] - y) > 12) out.wrong++; }
      else { out.open++; if (Math.abs(x - innerWidth / 2) > 40 || y < innerHeight / 2 - 12) out.wrong++; } // opada, więc może być tylko niżej
      if (out.wrong > before) out.list.push(`${shift}: X ${shown || 'brak'}, strzała ${x.toFixed(0)},${y.toFixed(0)}, ${arrow.pos.distanceTo(view.position).toFixed(1)} m`);
    }
    player.cancelAttack();
    arrows.list.length = 0;
    __game.paused = false;
    return out;
  });
  check('X pokazuje przeszkodę przed łukiem, a bez X strzała leci w stronę kropki', blocked.seen > 5 && blocked.open > 5 && blocked.wrong === 0, `${blocked.seen} razy X, ${blocked.open} razy wolna droga, pomyłek ${blocked.wrong}, najdłuższa klatka ${blocked.cost.toFixed(1)} ms ${blocked.list.join('; ')}`);

  // ---------- przeszkody ----------
  const tree = await a.evaluate(() => {
    const { world } = __game, open = (x, z, own) => world.heightAt(x, z) > 0.3 && world.obstacles.every((o) => o === own || Math.hypot(o.x - x, o.z - z) > o.radius + 1);
    const line = (ax, az, bx, bz, own) => { for (let k = 0; k <= 1; k += 0.05) if (!open(ax + (bx - ax) * k, az + (bz - az) * k, own)) return false; return true; };
    const found = {};
    for (const kind of ['pine', 'oak']) for (const o of world.obstacles.filter((v) => v.kind === kind)) for (let i = 0; i < 24 && !found[kind]; i++) {
      const s = Math.sin(i * 0.26), c = Math.cos(i * 0.26), from = [o.x - s * 5, o.z - c * 5], to = [o.x + s * 4, o.z + c * 4];
      if (line(...from, ...to, o)) found[kind] = { from, to, x: o.x, z: o.z, scale: o.scale };
    }
    return found;
  });
  for (const [kind, name] of [['pine', 'sosna'], ['oak', 'drzewo liściaste']]) {
    const { from, to, x, z, scale } = tree[kind];
    await setUp(from, to);
    await fire(1100);
    await a.waitForTimeout(700);
    const mine = await count(a), theirs = await count(b), alive = await health();
    const off = mine[0] && Math.hypot(mine[0].x - x, mine[0].z - z) / scale, apart = mine[0] && theirs[0] && Math.hypot(mine[0].x - theirs[0].x, mine[0].y - theirs[0].y, mine[0].z - theirs[0].z);
    check(`strzał przez drzewo: ${name}`, alive === 100 && mine[0]?.stuck && theirs[0]?.stuck && off < 1.3 && apart < 0.15, `wbita ${off?.toFixed(2)} m od środka pnia, u obu graczy w tym samym miejscu (${((apart ?? 9) * 100).toFixed(0)} cm)`);
    if (kind === 'pine') await a.screenshot({ path: `${shots}luk-drzewo.png` });
    await a.waitForTimeout(5000);
    if (kind === 'pine') check('wbita strzała znika po 5 s', (await count(a)).length === 0 && (await count(b)).length === 0);
  }

  const { x: hx, z: hz, yaw } = SMITHY, spot = (x, z) => [hx + x * Math.cos(yaw) + z * Math.sin(yaw), hz - x * Math.sin(yaw) + z * Math.cos(yaw)];
  await setUp(spot(-6, 0.3), spot(-0.8, 0.3));
  await fire(1100);
  await a.waitForTimeout(600);
  const wall = await count(a);
  check('strzał przez ścianę chatki', (await health()) === 100 && wall.length === 1 && wall[0].stuck, 'strzała tkwi w balach');
  await a.screenshot({ path: `${shots}luk-sciana.png` });
  await setUp(spot(-0.8, 7), spot(-0.8, 0.6));
  await fire(1100);
  await a.waitForTimeout(700);
  check('strzał przez otwarty front trafia', (await health()) === 75);

  // Ostrzał chatki i ziemi z wielu stron: strzała nigdy nie zatrzymuje się w powietrzu ani nie ginie w środku.
  const rain = await a.evaluate(({ hx, hz }) => {
    const { arrows, world } = __game;
    __game.paused = true;
    arrows.list.length = 0;
    let floating = 0, through = 0, n = 0;
    for (let i = 0; i < 150; i++) {
      const angle = i * 2.4, from = 9 + (i % 5) * 3, aim = [hx + Math.sin(i) * 2, 1 + (i % 9) * 0.33, hz + Math.cos(i * 3) * 2], x = hx + Math.sin(angle) * from, z = hz + Math.cos(angle) * from, y = world.heightAt(x, z) + 1.4;
      const d = [aim[0] - x, aim[1] - y, aim[2] - z], l = Math.hypot(...d);
      arrows.spawn({ key: `t${i}`, x, y, z, vx: (d[0] / l) * 45, vy: (d[1] / l) * 45, vz: (d[2] / l) * 45 });
      const arrow = arrows.list.at(-1);
      for (let k = 0; k < 240 && !arrow.stuck; k++) arrows.update(1 / 60);
      n++;
      if (!arrow.stuck) { through++; continue; }
      const p = arrow.pos, near = [0, 1, 2, 3, 4, 5].some((s) => { const o = [[0.12, 0, 0], [-0.12, 0, 0], [0, 0.12, 0], [0, -0.12, 0], [0, 0, 0.12], [0, 0, -0.12]][s]; return world.arrowBlocked(p.x + o[0], p.y + o[1], p.z + o[2]); });
      if (!near) floating++;
      arrows.list.length = 0;
    }
    __game.paused = false;
    return { floating, through, n };
  }, { hx, hz });
  check('ostrzał chatki z każdej strony', rain.floating === 0 && rain.through === 0, `${rain.n} strzałów, wiszących ${rain.floating}, zgubionych ${rain.through}`);

  // ---------- oszustwa i dołączenie później ----------
  await setUp([0, -6], [0, 6]);
  const cheats = await b.evaluate(() => {
    const { handleEvent, session, remotes, player } = __game, [other] = remotes.positions(), hit = { t: 'hit', weapon: 'bow', to: session.selfId, heavy: false, dx: 0, dz: 1, spot: [2, 0, 0.1, 0.1, 0, 0, -1] };
    const health = () => player.fighter.health, results = {};
    handleEvent(other.id, { ...hit, arrow: 777 });
    results.noShot = health();
    handleEvent(other.id, { t: 'shot', n: 778, x: 30, y: 2, z: 30, vx: 0, vy: 0, vz: 50 });
    handleEvent(other.id, { ...hit, arrow: 778 });
    results.farShot = health();
    handleEvent(other.id, { t: 'shot', n: 779, x: other.x, y: 2, z: other.z, vx: 0, vy: 0, vz: 50 });
    for (let i = 0; i < 5; i++) handleEvent(other.id, { ...hit, arrow: 779 });
    results.five = health();
    return results;
  });
  // Najwyżej 30 strzał w jednym ciele, śmierć zabiera wszystkie, a po 60 s znikają same.
  const crowd = await a.evaluate((id) => {
    const { arrows } = __game, spot = [2, 0, 0.1, 0.1, 0, 0, -1], out = {};
    __game.paused = true;
    arrows.clearBody(id);
    for (let i = 0; i < 45; i++) arrows.stick(id, `t:${i}`, spot, true);
    out.most = arrows.inBodies.length;
    out.oldest = arrows.inBodies[0].key;
    for (let i = 0; i < 590; i++) arrows.update(0.1);
    out.at59 = arrows.inBodies.length;
    for (let i = 0; i < 15; i++) arrows.update(0.1);
    out.at60 = arrows.inBodies.length;
    arrows.stick(id, 'bez potwierdzenia', spot, false);
    for (let i = 0; i < 11; i++) arrows.update(0.1);
    out.unconfirmed = arrows.inBodies.length;
    __game.paused = false;
    return out;
  }, bruno);
  check('najwyżej 30 strzał w ciele, znikają po 60 s', crowd.most === 30 && crowd.oldest === 't:15' && crowd.at59 === 30 && crowd.at60 === 0 && crowd.unconfirmed === 0, 'przy 31. znika najstarsza');
  check('niemożliwe trafienia są odrzucane', cheats.noShot === 100 && cheats.farShot === 100 && cheats.five === 75, 'bez strzału, strzał z innego miejsca, jedna strzała rani raz');
  const late = await open('Celina', 4);
  await late.waitForFunction(() => __game.remotes.positions().length === 2);
  await late.waitForTimeout(400);
  const lateSees = await quills(late, bruno), own = await quills(b, bruno);
  check('kto dołączy później, widzi strzały w ciele', own.length > 0 && lateSees.length === own.length && lateSees.every((s) => own.some((o) => o.key === s.key && o.spot.join() === s.spot.join())), `${own.length}`);
  await late.screenshot({ path: `${shots}luk-jez.png` });
  await b.evaluate(() => { const g = __game, [o] = g.remotes.positions(); g.player.fighter.health = 5; g.handleEvent(o.id, { t: 'shot', n: 900, x: o.x, y: 2, z: o.z, vx: 0, vy: 0, vz: 50 }); g.handleEvent(o.id, { t: 'hit', weapon: 'bow', to: g.session.selfId, arrow: 900, heavy: false, dx: 0, dz: 1, spot: [2, 0, 0.1, 0.1, 0, 0, -1] }); });
  await late.waitForTimeout(300);
  check('śmierć zabiera strzały u wszystkich', (await b.evaluate(() => __game.player.fighter.dead)) && (await Promise.all([a, b, late].map((page) => quills(page, bruno)))).every((list) => list.length === 0));
  check('kto dołączy później, widzi łuk', (await late.evaluate(() => __game.remotes.profiles().map((p) => `${p.name}:${p.weapon}`).sort().join())) === 'Anna:bow,Bruno:sword');
});
