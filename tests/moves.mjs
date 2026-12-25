// Sprawdza przewrót, stawanie na przedmiotach, chód na kliknięcie, celownik, patrzenie góra/dół, kowala i ochronę przed Ctrl+W.
// Uruchomienie: npm test. Zrzuty ekranu trafiają do tests/shots.
import { createFighter } from '../src/combat.js';
import { SMITHY } from '../src/config.js';
import { runTest, shots, steady } from './helpers.mjs';

const near = (a, b, tolerance = 0.02) => Math.abs(a - b) <= tolerance;

await runTest(5290, async ({ browser, url, check, watch }) => {
  // ---------- zasady przewrotu ----------
  const f = createFighter(), started = f.startRoll(), paid = f.stamina, hit = () => f.takeHit(false, 0, 1, 0);
  f.update(0.28);
  const safe = hit() === null, busy = f.startWindup(false) === 'busy' && f.startJump() === 'busy' && f.startRoll() === 'busy';
  f.update(0.04, { block: true });
  const noBlock = !f.blocking, open = hit()?.damage === 15;
  f.update(0.5);
  const still = f.roll !== null && f.startWindup(false) === 'busy';
  f.update(0.04);
  const g = createFighter();
  g.stamina = 24;
  check('przewrót: 25 staminy, nietykalny 0,3 s, trwa 0,85 s', started === 'started' && paid === 75 && safe && busy && still && noBlock && open && f.roll === null && g.startRoll() === 'tired' && g.stamina === 24);

  // ---------- dwie strony ----------
  const context = await browser.newContext();
  const openGame = async (name, color, fullscreen = false) => {
    const page = watch(await context.newPage(), { fullscreen });
    page.setDefaultTimeout(8000);
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto(`${url}?net=local`);
    await page.waitForFunction(() => window.__game, null, { timeout: 30000 });
    await page.evaluate((p) => __game.enter(p), { name, color, room: 'RUCH' });
    await page.evaluate(() => { __game.session.settled = true; });
    return page;
  };
  const b = await openGame('Bruno', 3), a = await openGame('Anna', 1, true);
  for (const page of [a, b]) await page.waitForFunction(() => __game.remotes.positions().length === 1);
  await a.mouse.click(640, 300);
  await a.waitForFunction(() => document.pointerLockElement?.id === 'game');
  await a.waitForTimeout(400);
  const put = (page, x, z, yaw = 0) => page.evaluate(([x, z, yaw]) => { const { player } = __game; player.fighter.health = player.fighter.stamina = 100; player.placeAt(x, z, yaw); }, [x, z, yaw]);
  const where = (page) => page.evaluate(() => ({ x: __game.player.pos.x, y: __game.player.pos.y, z: __game.player.pos.z, stamina: __game.player.fighter.stamina }));

  await put(b, 6, 4);
  await steady(a);
  await steady(b);
  for (const [name, key, move, wantX, wantZ] of [['Ctrl bez kierunku: do przodu', 'ControlLeft', null, 0, 3.5], ['C z D: w prawo', 'KeyC', 'KeyD', -3.5, 0], ['Ctrl z S: do tyłu', 'ControlLeft', 'KeyS', 0, -3.5]]) {
    await put(a, 0, 0);
    await a.waitForTimeout(250);
    const film = b.evaluate(() => new Promise((done) => {
      const seen = [], begin = performance.now();
      const tick = () => { const [p] = __game.remotes.positions(); seen.push({ roll: p.roll?.time ?? null, x: p.x, z: p.z }); if (performance.now() - begin < 1500) requestAnimationFrame(tick); else done(seen); };
      tick();
    }));
    const from = await where(a);
    if (move) await a.keyboard.down(move);
    await a.keyboard.press(key);
    if (move) await a.keyboard.up(move);
    await a.waitForTimeout(350);
    if (!move) await b.screenshot({ path: `${shots}przewrot-u-innych.png` });
    await a.waitForTimeout(800);
    const to = await where(a), seen = await film, rolling = seen.filter((s) => s.roll !== null), end = seen.at(-1);
    check(name, near(to.x - from.x, wantX, 0.35) && near(to.z - from.z, wantZ, 0.35) && rolling.length > 15 && Math.max(...rolling.map((s) => s.roll)) > 0.75 && near(end.x, to.x, 0.05) && near(end.z, to.z, 0.05),
      `(${(to.x - from.x).toFixed(2)}, ${(to.z - from.z).toFixed(2)}) m, drugi gracz widzi obrót przez ${rolling.length} klatek`);
  }
  // Cios w pierwszych 0,3 s przewrotu nic nie robi, także przez sieć.
  const dodge = async (roll) => {
    await put(a, 0, 0, 0);
    await put(b, 0, 1.4, Math.PI / 2);
    await a.waitForTimeout(400);
    await a.evaluate(() => __game.player.attack(false));
    await a.waitForTimeout(255);
    if (roll) await b.evaluate(() => __game.player.roll());
    await a.waitForTimeout(500);
    return b.evaluate(() => __game.player.fighter.health);
  };
  check('przewrót pozwala uniknąć ciosu', (await dodge(true)) === 100 && (await dodge(false)) === 85);

  // ---------- atak wciśnięty w trakcie przewrotu ----------
  await put(b, 20, 0);
  const queue = async (weapon, act) => {
    await a.evaluate((w) => __game.player.setWeapon(w), weapon);
    await put(a, 0, 0);
    await a.waitForTimeout(150);
    const film = a.evaluate(() => new Promise((done) => {
      const { player } = __game, seen = [], begin = performance.now();
      const tick = () => { const f = player.fighter, t = performance.now() - begin; seen.push({ t: t / 1000, roll: f.roll !== null, phase: f.swing?.phase ?? '', heavy: f.swing?.heavy, stamina: f.stamina, arrows: __game.arrows.list.length }); if (t < 2100) requestAnimationFrame(tick); else done(seen); };
      tick();
    }));
    await a.keyboard.press('KeyC');
    await a.waitForTimeout(300);
    await act();
    const seen = await film, end = seen.find((s, i) => !s.roll && seen[i - 1]?.roll)?.t, first = seen.find((s) => s.phase)?.t, blow = seen.find((s) => s.phase === 'strike');
    return { wait: first - end, windup: blow && blow.t - first, heavy: blow?.heavy, shot: seen.some((s) => s.arrows > 0), any: first !== undefined };
  };
  const click = async () => { await a.mouse.down(); await a.waitForTimeout(60); await a.mouse.up(); };
  const quick = await queue('sword', click), long = await queue('sword', async () => { await a.mouse.down(); await a.waitForTimeout(1300); await a.mouse.up(); });
  const heavy = await queue('sword', async () => { await a.keyboard.press('KeyE'); }), bow = await queue('bow', click);
  const cancelled = await queue('sword', async () => { await a.mouse.down(); await a.waitForTimeout(60); await a.mouse.down({ button: 'right' }); await a.mouse.up({ button: 'right' }); await a.mouse.up(); });
  await a.evaluate(() => __game.player.setWeapon('sword'));
  check('kliknięcie w przewrocie: cios zaraz po nim, po najkrótszym zamachu', Math.abs(quick.wait) < 0.04 && near(quick.windup, 0.25, 0.05) && near(heavy.windup, 0.5, 0.05) && heavy.heavy === true, `zamach ${quick.windup?.toFixed(2)} s, mocny ${heavy.windup?.toFixed(2)} s`);
  check('przytrzymanie w przewrocie ładuje do puszczenia, łuk też strzela', Math.abs(long.wait) < 0.04 && long.windup > 0.6 && bow.shot && near(bow.windup, 0.3, 0.05), `trzymany ${long.windup?.toFixed(2)} s, łuk ${bow.windup?.toFixed(2)} s`);
  check('prawy przycisk kasuje czekający atak', !cancelled.any);

  // ---------- płynny bieg ----------
  await a.evaluate(() => { __game.paused = true; });
  const gait = await a.evaluate(() => {
    const { player, viking } = __game, V = player.pos.constructor, at = (name) => viking.root.getObjectByName(name).getWorldPosition(new V()), out = {};
    const run = (keys, walking, seconds, x = 0, z = -7, yaw = 0) => {
      player.keys.clear();
      player.walking = walking;
      player.placeAt(x, z, yaw);
      for (let i = 0; i < 60; i++) player.update(1 / 60);
      keys.forEach((k) => player.keys.add(k));
      const rows = [];
      for (let i = 0; i < seconds * 120; i++) {
        player.update(1 / 120);
        viking.root.updateMatrixWorld(true);
        rows.push({ v: Math.hypot(player.vel.x, player.vel.z), hips: at('hips').y - viking.root.position.y, root: viking.root.position.y, foot: at('footL'), base: viking.root.position.y });
      }
      player.keys.clear();
      return rows;
    };
    for (const [name, walking, seconds] of [['run', false, 2.4], ['walk', true, 3]]) {
      const rows = run(['KeyW'], walking, seconds).slice(80), hips = rows.map((r) => r.hips);
      let peaks = 0, slide = 0, planted = 0;
      for (let i = 1; i < rows.length - 1; i++) {
        if (hips[i] > hips[i - 1] && hips[i] >= hips[i + 1]) peaks++;
        const [p, q] = [rows[i - 1], rows[i]];
        if (q.foot.y - q.base < 0.115 && p.foot.y - p.base < 0.115) { slide += Math.hypot(q.foot.x - p.foot.x, q.foot.z - p.foot.z) * 120; planted++; }
      }
      out[name] = { bounce: Math.max(...hips) - Math.min(...hips), peaks: peaks / (rows.length / 120), slide: slide / planted, lowest: Math.min(...rows.map((r) => r.foot.y - r.base)) };
    }
    const hill = run(['KeyW'], false, 6, -20, -10, 1.2), up = hill.slice(1).map((r, i) => (r.root - hill[i].root) * 120);
    out.jolt = Math.max(...up.slice(1).map((v, i) => Math.abs(v - up[i])));
    const start = run(['KeyW'], false, 1);
    out.start = start.findIndex((r) => r.v > 4.9) / 120;
    out.step = Math.max(...start.slice(1).map((r, i) => r.v - start[i].v)) * 120;
    return out;
  });
  await a.evaluate(() => { __game.paused = false; __game.player.walking = false; });
  check('bieg bez podskakiwania', gait.run.bounce < 0.045 && gait.run.peaks < 4.5 && gait.walk.bounce < 0.03 && gait.run.lowest > 0.08, `biodra ${(gait.run.bounce * 100).toFixed(1)} cm, ${gait.run.peaks.toFixed(1)} razy na sekundę, w chodzie ${(gait.walk.bounce * 100).toFixed(1)} cm`);
  check('stopy nie ślizgają się po ziemi', gait.run.slide < 0.6 && gait.walk.slide < 0.5, `w biegu ${gait.run.slide.toFixed(2)} m/s, w chodzie ${gait.walk.slide.toFixed(2)} m/s`);
  check('teren nie szarpie, rozpęd jest równy', gait.jolt < 0.2 && near(gait.start, 0.22, 0.05) && gait.step < 25, `pełny bieg po ${gait.start.toFixed(2)} s`);

  // ---------- przeszkody, wszystko liczone na jednej stronie ----------
  await a.evaluate(() => { __game.paused = true; });
  const rolls = await a.evaluate(({ hx, hz }) => {
    const { player, world } = __game;
    let wall = -9, tree = 0, hut = 0, exact = [], runs = 0, at = '', quickest = 0;
    const go = (x, z, yaw, dt) => {
      player.fighter.stamina = 100;
      for (let i = 0; i < 40; i++) player.update(1 / 30);
      player.fighter.stamina = 100;
      player.placeAt(x, z, yaw);
      player.roll();
      let { x: lastX, z: lastZ } = player.pos;
      runs++;
      for (let t = 0; t < 1; t += dt) {
        player.update(dt);
        const p = player.pos, again = { x: p.x, y: p.y, z: p.z };
        wall = Math.max(wall, world.beyondLimit(p.x, p.z));
        for (const o of world.obstacles) if (o.kind !== 'rock') tree = Math.max(tree, o.radius + 0.4 - Math.hypot(p.x - o.x, p.z - o.z));
        world.moveWithCollisions(again, 0, 0);
        if (dt < 0.1) quickest = Math.max(quickest, Math.hypot(p.x - lastX, p.z - lastZ));
        [lastX, lastZ] = [p.x, p.z];
        const deep = player.grounded && !player.sliding && !world.overlapsObject(p) ? Math.hypot(again.x - p.x, again.z - p.z) : 0;
        if (deep > hut) [hut, at] = [deep, `${p.x.toFixed(2)},${p.y.toFixed(2)},${p.z.toFixed(2)} dt ${dt}`];
      }
    };
    for (const dt of [1 / 144, 1 / 60, 0.1]) { go(0, -4, 0, dt); exact.push(player.pos.z + 4); }
    for (const dt of [1 / 60, 0.1]) {
      for (let i = 0; i < 36; i++) { const a = i / 36 * Math.PI * 2; go(Math.sin(a) * 48, Math.cos(a) * 48, a, dt); go(hx + Math.sin(a) * 4, hz + Math.cos(a) * 4, a + Math.PI, dt); }
      for (const o of world.obstacles) for (const a of [0, 2.1, 4.2]) go(o.x - Math.sin(a) * (o.radius + 1.6), o.z - Math.cos(a) * (o.radius + 1.6), a, dt);
    }
    return { wall, tree, hut, exact, runs, at, quickest };
  }, { hx: SMITHY.x, hz: SMITHY.z });
  check('przewrót nie przechodzi przez drzewo, chatę ani ścianę', rolls.wall <= 0.001 && rolls.tree < 0.001 && rolls.hut < 0.01 && rolls.quickest < 0.32, `${rolls.runs} przewrotów, najdłuższy ruch w klatce ${(rolls.quickest * 100).toFixed(0)} cm`);
  check('droga taka sama przy każdej liczbie klatek', rolls.exact.every((d) => near(d, 3.5, 0.05)), rolls.exact.map((d) => `${d.toFixed(2)} m`).join(', '));

  const climb = await a.evaluate(({ x: sx, z: sz, yaw, crates }) => { // kamienie, skrzynie, kowadło
    const { player, world } = __game, sin = Math.sin(yaw), cos = Math.cos(yaw), place = (x, z) => [sx + x * cos + z * sin, sz - x * sin + z * cos];
    const out = { rocks: 0, rockCount: 0, sideways: 0, jerk: 0, drop: 0, crates: [], trees: 0 };
    // Rozbieg, skok na przedmiot, postój, zejście za krawędź.
    const leap = (x, z, angle, start, height) => {
      for (let i = 0; i < 90; i++) player.update(1 / 60);
      player.fighter.stamina = 100;
      player.placeAt(x - Math.sin(angle) * start, z - Math.cos(angle) * start, angle);
      const base = player.pos.y;
      player.keys.add('KeyW');
      let top = null, stood = 0;
      for (let i = 0; i < 110; i++) {
        if (Math.hypot(player.pos.x - x, player.pos.z - z) < 0.25) player.keys.clear();
        if (i === 6) player.jump();
        player.update(1 / 60);
        if (i > 70 && player.grounded) { stood = player.pos.y - world.heightAt(player.pos.x, player.pos.z); top = Math.hypot(player.pos.x - x, player.pos.z - z); }
      }
      player.keys.clear();
      const on = stood > height * 0.6 && top < 0.8;
      if (on) { // zejście
        player.keys.add('KeyW');
        let fell = false;
        for (let i = 0; i < 90; i++) {
          const { x: px, z: pz } = player.pos;
          player.update(1 / 60);
          out.jerk = Math.max(out.jerk, Math.hypot(player.pos.x - px, player.pos.z - pz));
          fell ||= !player.grounded;
        }
        player.keys.clear();
        if (fell && player.grounded && player.pos.y - world.heightAt(player.pos.x, player.pos.z) < 0.01) out.drop++;
      }
      return { on, stood };
    };
    for (const o of world.obstacles.filter((v) => v.kind === 'rock')) {
      let ok = false;
      for (let k = 0; k < 8 && !ok; k++) ok = leap(o.x, o.z, k * 0.8, o.radius + 1.7, 0.45 * o.scale).on;
      out.rockCount++;
      if (ok) out.rocks++;
      // Bez skoku kamień dalej zatrzymuje.
      player.placeAt(o.x - o.radius - 1.2, o.z, Math.PI / 2);
      player.keys.add('KeyW');
      for (let i = 0; i < 20; i++) player.update(1 / 60);
      player.keys.clear();
      if (Math.hypot(player.pos.x - o.x, player.pos.z - o.z) < o.radius + 0.39) out.sideways++;
    }
    for (const c of crates) out.crates.push(leap(...place(c.x, c.z), yaw + (c.x > 0 ? 0.2 : 0), 2.2, c.size));
    out.anvil = leap(...place(0.16, 0.98), yaw + Math.PI, 2.1, 0.87);
    const oak = world.obstacles.find((o) => o.kind === 'oak');
    out.tree = leap(oak.x, oak.z, 1, oak.radius + 1.7, 0.5).stood;
    return out;
  }, SMITHY);
  check('na kamienie da się wskoczyć i na nich stać', climb.rocks === climb.rockCount && climb.sideways === 0, `${climb.rocks}/${climb.rockCount} kamieni, bez skoku nadal zatrzymują`);
  check('skrzynie i kowadło też', climb.crates.every((c, i) => c.on && near(c.stood, SMITHY.crates[i].size, 0.02)) && climb.anvil.on && near(climb.anvil.stood, 0.87, 0.02), `skrzynie ${climb.crates.map((c) => c.stood.toFixed(2)).join(', ')} m, kowadło ${climb.anvil.stood.toFixed(2)} m`);
  check('z krawędzi się spada, bez szarpnięcia', climb.drop >= climb.rockCount && climb.jerk < 0.2, `najdłuższy ruch w klatce ${(climb.jerk * 100).toFixed(0)} cm`);
  check('na drzewo nie da się wejść', climb.tree < 0.01);

  // ---------- kamera i strzały góra/dół ----------
  const camera = await a.evaluate(({ hx, hz }) => {
    const { player, world, camera } = __game;
    let under = 9, inside = 0, frames = 0, worst = 0;
    for (const zoom of [2, 4.4, 8]) for (const [x, z] of [[0, 0], [0, 30], [0, 45.5], [20, 10], [hx - 0.8, hz + 0.6], [hx + 3, hz + 3], [-25, 5]]) for (let i = 0; i < 24; i++) {
      player.zoom = zoom;
      player.placeAt(x, z, i * 0.26);
      for (const pitch of [-1.483, -1.2, -0.7, 0, 0.7, 1.2, 1.483]) {
        player.view.pitch = pitch;
        for (let k = 0; k < 4; k++) player.update(1 / 60);
        const c = camera.position, d = camera.getWorldDirection(new c.constructor());
        under = Math.min(under, c.y - Math.max(world.waveHeight(c.x, c.z, __game.seaClock.time), world.heightAt(c.x, c.z)));
        if (world.insideSolid(c.x, c.y, c.z, 0.05)) inside++;
        worst = Math.max(worst, Math.abs(Math.asin(-d.y) - pitch));
        frames++;
      }
    }
    player.zoom = 4.4;
    return { under, inside, frames, worst };
  }, { hx: SMITHY.x, hz: SMITHY.z });
  check('kamera przy ±85° i każdym zoomie: nie pod ziemią i nie w ścianie', camera.under > 0.2 && camera.inside === 0 && camera.worst < 0.01, `${camera.frames} ujęć, najniżej ${camera.under.toFixed(2)} m, patrzy dokładnie tam, gdzie mysz`);

  const shotsAt = await a.evaluate(() => {
    const { player, arrows, camera, world } = __game, V = player.pos.constructor, out = [];
    player.setWeapon('bow');
    for (const [name, yaw, pitch, hold] of [['w dół', 0.4, 1.35, 1.1], ['pod nogi', 0.4, 1.48, 1.1], ['daleko', 0.6, 0.1, 1.1], ['słaby daleko', 0.6, 0.13, 0.05], ['w górę', 0.9, -1.35, 1.1]]) {
      for (let i = 0; i < 90; i++) player.update(1 / 60);
      player.fighter.stamina = 100;
      player.placeAt(0, -3, yaw);
      player.view.pitch = pitch;
      arrows.list.length = 0;
      player.pressAttack('test', false);
      for (let t = 0; t < hold; t += 1 / 60) player.update(1 / 60);
      player.releaseAttack('test');
      let look, eye;
      for (let i = 0; i < 40 && !arrows.list.length; i++) { eye = camera.position.clone(); look = camera.getWorldDirection(new V()); player.update(1 / 60); }
      const arrow = arrows.list[0], up = arrow.vel.clone().normalize().y;
      let miss = 99;
      for (let i = 0; i < 280 && !arrow.stuck; i++) { arrows.update(1 / 120); const v = arrow.pos.clone().sub(eye); miss = Math.min(miss, v.sub(look.clone().multiplyScalar(v.dot(look))).length()); }
      const v = arrow.pos.clone().sub(eye), off = v.sub(look.clone().multiplyScalar(v.dot(look))).length();
      out.push({ name, stuck: arrow.stuck, off, up, below: v.y < 0 });
    }
    player.setWeapon('sword');
    return out;
  });
  check('strzała trafia z bliska w kropkę, a dalej spada pod nią', shotsAt.slice(0, 2).every((s) => s.stuck && s.off < 0.15) && shotsAt.slice(2, 4).every((s) => s.stuck && s.below && s.off > 0.25 && s.off < 1.5) && shotsAt[4].up > 0.9, shotsAt.map((s) => (s.name === 'w górę' ? 'w górę leci pionowo' : `${s.name}: ${(s.off * 100).toFixed(0)} cm od kropki`)).join(', '));
  await a.evaluate(() => { __game.paused = false; });

  // ---------- chód, celownik, klawisze ----------
  await put(a, 0, -4);
  await a.keyboard.down('ShiftLeft');
  for (let i = 0; i < 8; i++) { await a.waitForTimeout(40); await a.keyboard.down('ShiftLeft'); } // przytrzymany klawisz się powtarza
  const on = await a.evaluate(() => __game.player.walking);
  await a.keyboard.up('ShiftLeft');
  await a.keyboard.down('KeyW');
  await a.waitForTimeout(700);
  const slow = await a.evaluate(() => Math.hypot(__game.player.vel.x, __game.player.vel.z)), icon = await a.isVisible('#walking');
  await a.keyboard.press('ShiftLeft');
  await a.waitForTimeout(600);
  const fast = await a.evaluate(() => Math.hypot(__game.player.vel.x, __game.player.vel.z));
  await a.keyboard.up('KeyW');
  check('Shift przełącza chód jednym kliknięciem', on && near(slow, 2.2, 0.1) && icon && near(fast, 5, 0.1) && await a.isHidden('#walking'), `${slow.toFixed(1)} m/s i ikona, potem ${fast.toFixed(1)} m/s`);

  const dot = await a.evaluate(() => { const r = document.querySelector('#crosshair').getBoundingClientRect(); return { x: r.x + r.width / 2 - innerWidth / 2, y: r.y + r.height / 2 - innerHeight / 2, size: r.width }; });
  const visible = await a.isVisible('#crosshair');
  const prevented = await a.evaluate(() => ['KeyS', 'KeyD', 'KeyA', 'KeyF', 'KeyP'].every((code) => !window.dispatchEvent(new KeyboardEvent('keydown', { code, ctrlKey: true, bubbles: true, cancelable: true }))));
  const guard = await a.evaluate(() => {
    const ask = () => !window.dispatchEvent(new Event('beforeunload', { cancelable: true }));
    return { full: Boolean(document.fullscreenElement), safe: __game.keyGuard.isSafe(), asks: ask() };
  });
  check('Ctrl+S, Ctrl+D, Ctrl+A nic nie otwierają', prevented);
  check('gra chroni przed Ctrl+W', guard.safe ? !guard.asks : guard.asks, guard.safe ? 'pełny ekran i blokada klawiatury działają' : 'bez blokady przeglądarka pyta przed zamknięciem');
  await a.evaluate(() => { document.exitPointerLock(); if (document.fullscreenElement) return document.exitFullscreen(); });
  await a.waitForTimeout(400);
  const unsafe = await a.evaluate(() => ({ safe: __game.keyGuard.isSafe(), asks: !window.dispatchEvent(new Event('beforeunload', { cancelable: true })) }));
  const order = await a.evaluate(() => document.querySelector('#leave').getBoundingClientRect().bottom < innerHeight && !document.querySelector('#pause').hidden);
  check('poza pełnym ekranem pyta przed zamknięciem', !unsafe.safe && unsafe.asks);
  check('kropka w grze na środku, w menu ukryta', visible && near(dot.x, 0, 0.6) && near(dot.y, 0, 0.6) && dot.size <= 6 && await a.isHidden('#crosshair'));
  check('wszystkie przyciski menu Esc widać od razu', order);
  await a.screenshot({ path: `${shots}menu-esc.png` });
  const label = await a.textContent('#resume');
  await a.click('#resume');
  await a.waitForFunction(() => __game.keyGuard.isSafe() && document.pointerLockElement && !__game.ui.menuOpen);
  check('przycisk powrotu włącza pełny ekran i blokadę od nowa', label === 'Wróć do gry' && await a.isHidden('#fullscreen'));
  // Esc przy otwartym oknie broni zamyka też pełny ekran, a bez kliknięcia przeglądarka nie włączy go sama. Tu udajemy tę odmowę,
  // bo polecenia testu przeglądarka liczy jak kliknięcia.
  await a.evaluate(() => { const { x, z } = __game.smith.root.position; __game.player.placeAt(x - Math.sin(0.994) * 2.2, z + Math.cos(0.994) * 2.2, 2.15); });
  await a.waitForTimeout(150);
  await a.keyboard.press('KeyF');
  await a.waitForTimeout(400);
  await a.evaluate(() => {
    document.documentElement.requestFullscreen = () => Promise.reject(new Error('odmowa'));
    Object.defineProperty(navigator.userActivation, 'isActive', { configurable: true, get: () => false });
    document.exitFullscreen();
  });
  await a.waitForSelector('#fullscreen:not([hidden])');
  await a.screenshot({ path: `${shots}pelny-ekran.png` });
  await a.evaluate(() => { delete document.documentElement.requestFullscreen; delete navigator.userActivation.isActive; });
  await a.click('#fullscreen');
  await a.waitForFunction(() => __game.keyGuard.isSafe() && document.pointerLockElement);
  check('przycisk na środku ekranu też przywraca blokadę', await a.isHidden('#fullscreen'));
  const other = await browser.newContext(), plain = watch(await other.newPage()); // przeglądarka bez blokady klawiatury, jak Firefox
  await plain.addInitScript(() => Object.defineProperty(Navigator.prototype, 'keyboard', { get: () => undefined }));
  await plain.goto(`${url}?net=local`);
  await plain.waitForFunction(() => window.__game);
  await plain.click('#home [data-open="controls"]');
  check('bez blokady klawiatury menu każe używać C', await plain.isVisible('.ctrl-note') && await plain.isHidden('#roll-ctrl'));
  await other.close();

  // ---------- kowal i morze ----------
  await a.bringToFront();
  const loud = await a.evaluate(async () => {
    const { sound, smith, player } = __game;
    if (__game.ui.menuOpen) document.querySelector('#resume').click();
    await sound.context.resume();
    __game.paused = true;
    const meter = sound.context.createAnalyser(), data = new Float32Array(8192), out = {}, at = { x: 0, y: 0, z: 0 };
    meter.fftSize = 8192;
    sound.output.connect(meter);
    sound.setVolume(1, false);
    sound.listen(at, 0, null);
    await new Promise((r) => setTimeout(r, 1500));
    for (const distance of [2, 5, 8, 9.9, 10.1]) {
      let top = 0;
      sound.play('anvil', { x: 0, y: 0, z: distance });
      for (let t = 0; t < 8; t++) { await new Promise((r) => setTimeout(r, 40)); meter.getFloatTimeDomainData(data); top = Math.max(top, ...data.map(Math.abs)); }
      out[distance] = top;
      await new Promise((r) => setTimeout(r, 900));
    }
    // Chwila dźwięku i najniższe położenie młota w tej samej animacji.
    const hammer = smith.root.getObjectByName('handR').children.find((o) => o.isMesh), V = player.pos.constructor, tip = () => hammer.localToWorld(new V(0, 0, 0.34)).y;
    let lowest = 9, hitAt = null;
    player.pos.copy(smith.root.position);
    sound.listen(player.pos, 0, null);
    sound.log.length = 0;
    for (let i = 0; i < 800 && hitAt === null; i++) { smith.update(1 / 120, __game.camera); smith.root.updateMatrixWorld(true); if (sound.log.some((s) => s.name === 'anvil')) hitAt = i; }
    lowest = tip();
    smith.update(1 / 120, __game.camera); smith.root.updateMatrixWorld(true);
    const later = []; for (let i = 0; i < 12; i++) { smith.update(1 / 120, __game.camera); smith.root.updateMatrixWorld(true); later.push(tip()); }
    __game.paused = false;
    return { out, hitAt, lowest, rises: later.at(-1) > lowest + 0.02, anvil: __game.world.heightAt(8, -5.2) + 0.87, tip: lowest };
  });
  const v = loud.out;
  check('kowadło słychać do 10 m, z bliska głośniej', v[2] > v[5] * 1.3 && v[5] > v[8] * 1.3 && v[9.9] < v[2] * 0.06 && v[10.1] < 0.001, Object.entries(v).map(([d, x]) => `${d} m: ${x.toFixed(3)}`).join(', '));
  check('dźwięk w chwili uderzenia młota', loud.hitAt !== null && loud.rises && Math.abs(loud.tip - loud.anvil) < 0.14, `młot ${((loud.tip - loud.anvil) * 100).toFixed(0)} cm od kowadła, potem się odbija`);
});
