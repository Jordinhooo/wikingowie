// Sprawdza zakładki menu, zoom kółkiem, obracanie postaci niezależne od kamery, celowanie przy każdym zoomie i wygląd biegu.
// Uruchomienie: npm test. Zrzuty ekranu trafiają do tests/shots.
import { runTest, shots } from './helpers.mjs';

const near = (a, b, tolerance = 0.02) => Math.abs(a - b) <= tolerance;
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a)), degrees = (a) => `${Math.round((a * 180) / Math.PI)}°`;

await runTest(5310, async ({ browser, url, check, watch }) => {
  const context = await browser.newContext();
  const open = async () => {
    const page = watch(await context.newPage());
    page.setDefaultTimeout(8000);
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto(`${url}?net=local`);
    await page.waitForFunction(() => window.__game, null, { timeout: 30000 });
    return page;
  };

  // ---------- menu ----------
  const a = await open(), visible = () => a.evaluate(() => [...document.querySelectorAll('#menu section')].filter((s) => !s.hidden).map((s) => s.id).join());
  const buttons = await a.evaluate(() => [...document.querySelectorAll('#home button')].map((b) => b.textContent).join()), tour = [];
  let fits = null;
  for (const [tab, way] of [['play', 'Esc'], ['character', 'Wstecz'], ['controls', 'Esc'], ['settings', 'Wstecz']]) {
    await a.click(`#home [data-open="${tab}"]`);
    const inside = await visible();
    if (tab === 'controls') fits = await a.evaluate(() => { const menu = document.querySelector('#menu'); return menu.scrollHeight - menu.clientHeight; });
    await a.screenshot({ path: `${shots}menu-${tab}.png` });
    if (way === 'Esc') await a.keyboard.press('Escape');
    else await a.click(`#${tab} .back`);
    tour.push(inside === tab && (await visible()) === 'home');
  }
  check('menu: cztery przyciski, zakładki i powrót przez „Wstecz” i Esc', buttons === 'Graj,Postać,Sterowanie,Ustawienia' && tour.every(Boolean), buttons);
  const words = await a.evaluate(() => {
    const outside = [...document.querySelectorAll('#menu section:not(#controls)')].map((s) => s.textContent).join(' ');
    return { list: document.querySelector('#controls').textContent, outside: /przewr|blok|Shift|Ctrl/i.test(outside) };
  });
  check('lista sterowania mieści się bez przewijania', fits === 0, `${fits} px`);
  check('sterowanie tylko w swojej zakładce, ze wszystkimi klawiszami', !words.outside && ['Shift', 'Spacja', 'Ctrl', 'C', 'Obrót kółka', 'Wciśnięte kółko', 'E', 'Prawy', 'Lewy', 'F', 'Tab', 'Esc', 'Mysz', 'W'].every((w) => words.list.includes(w)));

  // ---------- dwie strony ----------
  const b = await open();
  for (const [page, name, color] of [[a, 'Anna', 1], [b, 'Bruno', 3]]) await page.evaluate((p) => { __game.enter({ ...p, room: 'WIDOK' }); __game.session.settled = true; }, { name, color });
  for (const page of [a, b]) await page.waitForFunction(() => __game.remotes.positions().length === 1);
  // Druga karta potrafi zabrać mysz także chwilę później, wtedy otwiera się menu.
  const grab = async () => {
    await a.bringToFront();
    for (let calm = 0; calm < 4;) {
      await a.waitForTimeout(150);
      const { menu, locked } = await a.evaluate(() => ({ menu: __game.ui.menuOpen, locked: document.pointerLockElement?.id === 'game' }));
      calm = !menu && locked ? calm + 1 : 0;
      if (menu) await a.click('#resume');
      else if (!locked) await a.mouse.click(640, 300);
    }
  };
  await grab();
  const put = (page, x, z, yaw = 0) => page.evaluate(([x, z, yaw]) => { const { player } = __game; player.fighter.health = player.fighter.stamina = 100; player.placeAt(x, z, yaw); player.view.pitch = 0.28; }, [x, z, yaw]);
  const state = () => a.evaluate(() => { const { player } = __game; return { view: player.view.yaw, body: player.bodyYaw, speed: Math.hypot(player.vel.x, player.vel.z), zoom: player.zoom, distance: player.cameraDistance, x: player.pos.x, z: player.pos.z }; });
  const seen = () => b.evaluate(() => { const { rotation, position } = __game.remotes.vikingOf(__game.remotes.positions()[0].id).root; return { yaw: rotation.y, x: position.x, z: position.z }; });
  await put(b, 4.5, 0, -2.3);
  const watchFromB = async (name) => { // u Bruna mysz jest wolna, więc na czas zdjęcia chowamy jego menu
    await b.evaluate(() => { const { player, remotes, ui } = __game, [p] = remotes.positions(); ui.hideMenu(); player.view.yaw = Math.atan2(p.x - player.pos.x, p.z - player.pos.z) + 0.12; });
    await b.waitForTimeout(60);
    await b.screenshot({ path: `${shots}${name}.png` });
  };

  // ---------- obracanie ----------
  await put(a, 0, -4, 0);
  await a.mouse.move(640, 300);
  for (let i = 1; i <= 8; i++) await a.mouse.move(640 + i * 100, 300);
  await a.waitForTimeout(200);
  const still = await state();
  check('stojąca postać nie obraca się z kamerą', Math.abs(still.view) > 1 && Math.abs(still.body) < 0.001, `kamera ${degrees(still.view)}, postać ${degrees(still.body)}`);
  const ways = [];
  for (const [keys, turn] of [[['KeyW'], 0], [['KeyA'], 90], [['KeyS'], 180], [['KeyD'], -90], [['KeyS', 'KeyD'], -135]]) {
    await put(a, 0, -4, 0.5);
    for (const key of keys) await a.keyboard.down(key);
    await a.waitForTimeout(700);
    const now = await state(), other = await seen(), want = wrap(0.5 + (turn * Math.PI) / 180);
    for (const key of keys) await a.keyboard.up(key);
    ways.push({ own: Math.abs(wrap(now.body - want)), view: now.view, other: Math.abs(wrap(other.yaw - want)), speed: now.speed });
  }
  check('przy WASD postać obraca się tam, dokąd idzie, a kamera zostaje', ways.every((w) => w.own < 0.03 && near(w.view, 0.5, 0.001) && near(w.speed, 5, 0.1)), ways.map((w) => degrees(w.own)).join(', '));
  check('inni widzą ten sam obrót', ways.every((w) => w.other < 0.05), ways.map((w) => degrees(w.other)).join(', '));

  // Atak, blok i łuk w trakcie biegu w stronę kamery.
  const actions = [];
  for (const [name, weapon, down, up] of [
    ['atak', 'sword', () => a.mouse.down(), () => a.mouse.up()], ['blok', 'sword', () => a.mouse.down({ button: 'right' }), () => a.mouse.up({ button: 'right' })],
    ['łuk', 'bow', () => a.mouse.down(), () => a.mouse.up()],
  ]) for (const key of ['KeyS', 'KeyA']) {
    await a.evaluate((w) => { const { player, session } = __game; player.setWeapon(w); session.profile.weapon = w; session.net.sendProfile(session.profile); }, weapon);
    await put(a, 0, -4, 0.5);
    await a.keyboard.down(key);
    await a.waitForTimeout(400);
    await down();
    await a.waitForTimeout(700);
    const now = await state(), other = await seen();
    if (key === 'KeyA') await watchFromB(`bokiem-${name}`);
    await up();
    await a.waitForTimeout(1300);
    const after = await state();
    await a.keyboard.up(key);
    actions.push({ name, own: Math.abs(wrap(now.body - now.view)), other: Math.abs(wrap(other.yaw - now.view)), speed: now.speed, back: Math.abs(wrap(after.body - 0.5 - (key === 'KeyS' ? Math.PI : Math.PI / 2))) });
  }
  await a.evaluate(() => { const { player, session } = __game; player.setWeapon('sword'); session.profile.weapon = 'sword'; session.net.sendProfile(session.profile); });
  check('w ataku, bloku i przy łuku postać stoi przodem tam, gdzie kamera, i chodzi', actions.every((s) => s.own < 0.02 && s.other < 0.05 && s.speed > 1.7 && s.speed <= 2.25), actions.map((s) => `${s.name} ${s.speed.toFixed(1)} m/s`).join(', '));
  check('po akcji wraca do kierunku marszu', actions.every((s) => s.back < 0.05));

  const rules = await a.evaluate(() => {
    const { player } = __game, out = {}, tick = (t) => { for (let i = 0; i < t * 60; i++) player.update(1 / 60); };
    __game.paused = true;
    // Szybkość obrotu na cios, gdy postać stoi tyłem do kamery.
    player.placeAt(0, -4, 0);
    player.view.yaw = Math.PI - 0.01;
    player.attack(false);
    tick(0.2);
    out.turned = Math.abs(player.bodyYaw - player.view.yaw);
    tick(1);
    // Przewrót: w stronę klawiszy względem kamery, bez nich tam, gdzie zwrócona jest postać.
    player.fighter.stamina = 100;
    player.placeAt(0, -4, 0);
    player.view.yaw = Math.PI / 2;
    player.keys.add('KeyD');
    player.roll();
    player.keys.clear();
    tick(1);
    out.right = [player.pos.x, player.pos.z + 4];
    player.fighter.stamina = 100;
    player.placeAt(0, -4, 0);
    player.view.yaw = Math.PI / 2;
    player.roll();
    tick(1);
    out.ahead = [player.pos.x, player.pos.z + 4];
    // Blok chroni od przodu postaci.
    player.placeAt(0, -4, 0);
    player.view.yaw = Math.PI;
    player.blockHeld = true;
    tick(0.4);
    out.front = player.takeHit(false, 0, 1, 'sword').blocked;
    out.behind = player.takeHit(false, 0, -1, 'sword').blocked;
    player.blockHeld = false;
    tick(1);
    __game.paused = false;
    return out;
  });
  check('na cios postać obraca się o 180° w 0,2 s', rules.turned < 0.2, `zostaje ${degrees(rules.turned)}`);
  check('przewrót idzie w stronę WASD, a bez nich do przodu postaci', near(rules.right[1], 3.5, 0.2) && near(rules.right[0], 0, 0.2) && near(rules.ahead[1], 3.5, 0.2) && near(rules.ahead[0], 0, 0.2), `${rules.right.map((v) => v.toFixed(1))} | ${rules.ahead.map((v) => v.toFixed(1))}`);
  check('blok chroni z tej strony, w którą zwrócona jest postać', rules.front && !rules.behind);

  // ---------- zoom ----------
  await put(a, 0, -4, 0);
  const wheel = async (delta, times) => { for (let i = 0; i < times; i++) await a.mouse.wheel(0, delta); };
  const film = a.evaluate(() => new Promise((done) => { const rows = [], begin = performance.now(), tick = () => { rows.push(__game.player.cameraDistance); if (performance.now() - begin < 1500) requestAnimationFrame(tick); else done(rows); }; tick(); }));
  await wheel(100, 12);
  const rows = await film, far = await state(), jump = Math.max(...rows.slice(1).map((d, i) => Math.abs(d - rows[i])));
  await a.screenshot({ path: `${shots}zoom-daleko.png` });
  await wheel(-100, 16);
  await a.waitForTimeout(900);
  const close = await state();
  await a.screenshot({ path: `${shots}zoom-blisko.png` });
  await wheel(100, 3);
  await a.waitForTimeout(700);
  const middle = await state();
  check('kółko: od 2 do 8 m', near(far.distance, 8, 0.1) && near(close.distance, 2, 0.05) && middle.zoom > 2.5 && middle.zoom < 3.5, `${close.distance.toFixed(1)} m, ${far.distance.toFixed(1)} m`);
  check('zoom jest płynny', jump < 1, `najwyżej ${(jump * 100).toFixed(0)} cm na klatkę`);
  await a.mouse.down({ button: 'middle' });
  await wheel(100, 3);
  await a.waitForTimeout(300);
  const heavy = await a.evaluate(() => __game.player.fighter.swing?.heavy === true);
  await a.mouse.up({ button: 'middle' });
  await wheel(100, 1);
  await a.waitForTimeout(500);
  check('wciśnięte kółko to mocny atak, a nie zoom', heavy && (await state()).zoom === middle.zoom);
  const stopped = await a.evaluate(() => {
    const send = (options) => !document.body.dispatchEvent(new WheelEvent('wheel', { deltaY: 100, bubbles: true, cancelable: true, ...options }));
    return { game: send({}), ctrl: send({ ctrlKey: true }) };
  });
  check('strona się nie przewija ani nie powiększa', stopped.game && stopped.ctrl);
  const saved = await a.evaluate(() => Number(localStorage.getItem('wikingowie-kamera')));
  const again = await open(), loaded = await again.evaluate(() => __game.player.zoom);
  await again.close();
  check('zoom zapamiętany', near(saved, (await state()).zoom, 0.01) && near(loaded, saved, 0.001), `${loaded} m`);

  // ---------- celowanie przy każdym zoomie ----------
  await grab();
  const aimed = await a.evaluate(() => {
    const { player, camera, remotes, arrows, viking } = __game, V = player.pos.constructor, out = [], [{ id }] = remotes.positions(), real = __game.session.net.sendEvent;
    const tick = (n) => { for (let i = 0; i < n; i++) { __game.step(1 / 60); } };
    __game.paused = true;
    // Ustawia kamerę tak, żeby kropka wskazała punkt.
    const look = (x, y, z) => { for (let i = 0; i < 60; i++) { player.update(1 / 60); const d = new V(x, y, z).sub(camera.position), flat = Math.hypot(d.x, d.z); player.view.yaw = Math.atan2(d.x, d.z); player.view.pitch = Math.max(-1.4, Math.min(1.4, -Math.atan2(d.y, flat))); } };
    for (const zoom of [2, 4.4, 8]) {
      player.zoom = zoom;
      for (const from of [0, 2, 4]) {
        const stand = remotes.positions()[0], x = stand.x + Math.sin(from) * 1.7, z = stand.z + Math.cos(from) * 1.7;
        const swing = (aside) => {
          player.fighter.stamina = 100;
          player.placeAt(x, z, from);
          player.zoom = zoom;
          look(stand.x, stand.y + 1.1, stand.z);
          player.view.yaw += aside;
          tick(2);
          const red = document.querySelector('#crosshair').classList.contains('reaches'), events = [];
          __game.session.net.sendEvent = (e) => events.push(e);
          player.attack(false);
          tick(40);
          __game.session.net.sendEvent = real;
          return { red, hit: events.some((e) => e.t === 'hit' && e.to === id) };
        };
        out.push({ zoom, on: swing(0), off: swing(1.6) });
      }
      // Łuk: punkt trafienia w ziemię 6 m przed postacią, tuż pod kropką.
      player.setWeapon('bow');
      player.fighter.stamina = 100;
      player.placeAt(0, -8, 0.3);
      player.zoom = zoom;
      look(1.5, __game.world.heightAt(1.5, -2), -2);
      arrows.list.length = 0;
      player.pressAttack('t', false);
      for (let i = 0; i < 80; i++) { player.update(1 / 60); }
      const face = Math.abs(player.bodyYaw - player.view.yaw), start = viking.bowPosition(new V());
      const eye = camera.position.clone(), way = camera.getWorldDirection(new V());
      player.releaseAttack('t');
      player.update(1 / 60);
      const [arrow] = arrows.list;
      for (let i = 0; i < 120 && !arrow.stuck; i++) arrows.update(1 / 120);
      const v = arrow.pos.clone().sub(eye);
      out.push({ zoom, bow: v.sub(way.multiplyScalar(v.dot(way))).length(), face, start: start.distanceTo(player.pos), stuck: arrow.stuck });
      tick(60);
      player.setWeapon('sword');
    }
    __game.paused = false;
    return out;
  });
  const blades = aimed.filter((r) => r.on), bows = aimed.filter((r) => r.bow !== undefined);
  check('cios trafia dokładnie wtedy, gdy kropka jest czerwona, przy każdym zoomie', blades.every((r) => r.on.red && r.on.hit && !r.off.red && !r.off.hit), blades.map((r) => `${r.zoom} m: ${[r.on.red, r.on.hit, r.off.red, r.off.hit].map(Number).join('')}`).join(', '));
  check('strzała leci pod kropkę przy każdym zoomie', bows.every((r) => r.stuck && r.bow < 0.35 && r.face < 0.02), bows.map((r) => `${r.zoom} m: ${(r.bow * 100).toFixed(0)} cm`).join(', '));

  // ---------- bieg ----------
  const gait = await a.evaluate(() => {
    const { player, viking } = __game, V = player.pos.constructor, at = (name) => viking.root.getObjectByName(name).getWorldPosition(new V()), out = {};
    __game.paused = true;
    const run = ({ keys, walking = false, weapon = 'sword', block = false, seconds = 2, turn = 0 }) => {
      player.setWeapon(weapon);
      player.walking = walking;
      player.placeAt(0, -5, 0);
      player.blockHeld = block;
      for (let i = 0; i < 60; i++) player.update(1 / 60);
      keys.forEach((k) => player.keys.add(k));
      const rows = [];
      for (let i = 0; i < seconds * 120; i++) {
        player.view.yaw += turn / 120;
        player.update(1 / 120);
        viking.root.updateMatrixWorld(true);
        const hips = at('hips'), neck = at('head'), way = new V(Math.sin(player.bodyYaw), 0, Math.cos(player.bodyYaw)), up = neck.clone().sub(hips);
        const gaze = new V(0, 0, 1).applyQuaternion(viking.root.getObjectByName('head').getWorldQuaternion(player.view.q ??= viking.root.quaternion.clone()));
        rows.push({ lean: Math.atan2(up.dot(way), up.y), gaze: Math.asin(gaze.y), bank: viking.root.rotation.z, foot: at('footL'), base: viking.root.position.y, hand: at('handR').sub(hips).dot(way), leg: at('footL').sub(hips).dot(way), handL: at('handL').sub(hips).dot(way), legR: at('footR').sub(hips).dot(way) });
      }
      player.keys.clear();
      player.blockHeld = player.walking = false;
      return rows.slice(80);
    };
    const mean = (rows, key) => rows.reduce((sum, r) => sum + r[key], 0) / rows.length;
    const together = (rows, p, q) => { const mp = mean(rows, p), mq = mean(rows, q); let c = 0, vp = 0, vq = 0; for (const r of rows) { c += (r[p] - mp) * (r[q] - mq); vp += (r[p] - mp) ** 2; vq += (r[q] - mq) ** 2; } return c / Math.sqrt(vp * vq); };
    const slide = (rows) => { let sum = 0, n = 0; for (let i = 1; i < rows.length; i++) { const p = rows[i - 1], q = rows[i]; if (q.foot.y - q.base < 0.115 && p.foot.y - p.base < 0.115) { sum += Math.hypot(q.foot.x - p.foot.x, q.foot.z - p.foot.z) * 120; n++; } } return sum / n; };
    for (const weapon of ['sword', 'spear', 'axe', 'bow']) { const rows = run({ keys: ['KeyW'], weapon }); out[weapon] = { lean: mean(rows, 'lean'), gaze: mean(rows, 'gaze'), right: together(rows, 'hand', 'leg'), left: together(rows, 'handL', 'legR') }; }
    out.slides = [['KeyA'], ['KeyD'], ['KeyS'], ['KeyS', 'KeyA'], ['KeyW', 'KeyD']].map((keys) => slide(run({ keys, block: true })));
    out.bank = [1, -1].map((side) => mean(run({ keys: ['KeyW'], turn: side * 2 }), 'bank'));
    player.setWeapon('sword');
    __game.paused = false;
    return out;
  });
  const arsenal = ['sword', 'spear', 'axe', 'bow'].map((w) => gait[w]);
  check('w biegu tułów pochylony o 15-20°, głowa prosto', arsenal.every((g) => g.lean > 0.26 && g.lean < 0.355 && Math.abs(g.gaze) < 0.12), arsenal.map((g) => degrees(g.lean)).join(', '));
  check('ręce pracują naprzemiennie z nogami', arsenal.every((g) => g.right > 0.6) && gait.sword.left > 0.6, arsenal.map((g) => g.right.toFixed(2)).join(', '));
  check('stopy nie ślizgają się przy chodzeniu bokiem i tyłem', gait.slides.every((v) => v < 0.5), gait.slides.map((v) => `${v.toFixed(2)} m/s`).join(', '));
  check('w skręcie postać przechyla się do środka', gait.bank[0] < -0.05 && gait.bank[1] > 0.05 && Math.abs(gait.bank[0]) < 0.17, gait.bank.map(degrees).join(', '));

  // Ta sama animacja u drugiego gracza.
  await put(a, -7, -7, 0.8);
  await a.keyboard.down('KeyW');
  await a.waitForTimeout(900);
  const pose = (page, own) => page.evaluate((own) => {
    const { viking, remotes, player } = __game, model = own ? viking : remotes.vikingOf(remotes.positions()[0].id), V = player.pos.constructor;
    model.root.updateMatrixWorld(true);
    const at = (n) => model.root.getObjectByName(n).getWorldPosition(new V()), up = at('head').sub(at('hips'));
    return { lean: Math.atan2(Math.hypot(up.x, up.z), up.y), run: model.motion.run };
  }, own);
  const [mine, theirs] = await Promise.all([pose(a, true), pose(b, false)]);
  await watchFromB('bieg-u-innych');
  await a.keyboard.up('KeyW');
  check('u innych graczy bieg wygląda tak samo', near(mine.lean, theirs.lean, 0.04) && theirs.run > 0.95, `${degrees(mine.lean)} i ${degrees(theirs.lean)}`);
});
