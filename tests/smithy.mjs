// Sprawdza chatkę kowala: kolizje, kamerę, drzewa, Smiðra i okno wyboru broni.
// Uruchomienie: npm test. Zrzuty ekranu trafiają do tests/shots.
import { SMITH, SMITHY } from '../src/config.js';
import { runTest, shots } from './helpers.mjs';

await runTest(5250, async ({ browser, url, check, watch }) => {
  const context = await browser.newContext();
  const open = async (name, color) => {
    const page = watch(await context.newPage());
    page.setDefaultTimeout(8000);
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto(`${url}?net=local`);
    await page.waitForFunction(() => window.__game, null, { timeout: 30000 });
    await page.evaluate((p) => __game.enter(p), { name, color, room: 'KUZNIA' });
    await page.evaluate(() => { __game.session.settled = true; });
    return page;
  };
  const b = await open('Bruno', 3), a = await open('Anna', 1);
  // Punkt podany w układzie chatki: środek podłogi w zerze, front w +Z.
  const { x: hx, z: hz, yaw } = SMITHY;
  const spot = (x, z) => [hx + x * Math.cos(yaw) + z * Math.sin(yaw), hz - x * Math.sin(yaw) + z * Math.cos(yaw)];
  const put = (page, x, z, turn = Math.PI) => page.evaluate(([x, z, yaw]) => __game.player.placeAt(x, z, yaw), [...spot(x, z), yaw + turn]);

  // ---------- kolizje i kamera ----------
  const walk = await a.evaluate(({ hx, hz, yaw }) => {
    const { player, world, camera } = __game, sin = Math.sin(yaw), cos = Math.cos(yaw);
    __game.paused = true;
    const local = (x, z) => [(x - hx) * cos - (z - hz) * sin, (x - hx) * sin + (z - hz) * cos];
    const place = (x, z, turn) => player.placeAt(hx + x * cos + z * sin, hz - x * sin + z * cos, yaw + turn);
    let deepest = 0, inWall = 0, cameraIn = 0, cameraNear = 0, crossed = 0, entered = 0, runs = 0, frames = 0, seed = 7;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const inside = ([x, z]) => Math.abs(x) < 1.5 && Math.abs(z) < 1.75;
    const step = (dt) => {
      const before = local(player.pos.x, player.pos.z);
      player.update(dt);
      const after = local(player.pos.x, player.pos.z), p = player.pos, c = camera.position;
      frames++;
      // Gdyby gracz w coś wchodził, ponowne sprawdzenie kolizji by go przesunęło.
      const again = { x: p.x, y: player.grounded && !player.sliding ? p.y : Infinity, z: p.z };
      world.moveWithCollisions(again, 0, 0);
      const depth = Math.hypot(again.x - p.x, again.z - p.z);
      if (depth > 0.01) inWall++;
      deepest = Math.max(deepest, depth);
      if (world.insideSolid(c.x, c.y, c.z, 0)) cameraIn++;
      if (world.insideSolid(c.x, c.y, c.z, 0.08)) cameraNear++;
      if (inside(before) !== inside(after)) { if (after[1] > 1.2) entered++; else crossed++; }
    };
    for (const dt of [1 / 60, 0.1])
      for (let i = 0; i < 48; i++) { // szturm z każdej strony, też ze skokiem
        const angle = (i / 48) * Math.PI * 2;
        place(Math.sin(angle) * 5.2, Math.cos(angle) * 5.2, angle + Math.PI);
        player.fighter.stamina = 100;
        player.keys.add('KeyW');
        for (let t = 0; t < 1.6; t += dt) { if (i % 2 && Math.abs(t - 0.5) < dt / 2) player.jump(); step(dt); }
        player.keys.clear();
        runs++;
      }
    for (let round = 0; round < 6; round++) { // kręcenie się i rozglądanie w środku
      place(-0.85, 1, Math.PI);
      for (let i = 0; i < 1500; i++) {
        if (i % 25 === 0) {
          player.keys.clear();
          for (const k of ['KeyW', 'KeyA', 'KeyS', 'KeyD']) if (random() < 0.4) player.keys.add(k);
          player.view.yaw += (random() - 0.5) * 3;
          player.view.pitch = random() * 1.2 - 0.15;
        }
        const [x, z] = local(player.pos.x, player.pos.z);
        if (Math.abs(x) > 6 || Math.abs(z) > 6) place(-0.85, 1, Math.PI);
        step(1 / 60);
      }
      player.keys.clear();
    }
    for (let i = 0; i < 40; i++) { // mocny odrzut na ściany od środka
      place(-0.85, 0.9, 0);
      player.fighter.health = 100;
      player.takeHit(true, Math.sin(i), Math.cos(i));
      for (let k = 0; k < 40; k++) step(1 / 60);
      player.fighter.health = 100;
    }
    __game.paused = false;
    return { deepest, inWall, cameraIn, cameraNear, crossed, entered, runs, frames };
  }, { hx, hz, yaw });
  check('ściany, kowadło, palenisko i Smiðr zatrzymują', walk.inWall === 0 && walk.crossed === 0, `${walk.runs} szturmów z każdej strony, ${walk.frames} klatek, przejść przez ścianę: ${walk.crossed}, najgłębiej ${(walk.deepest * 100).toFixed(1)} cm`);
  check('przez otwarty front da się wejść', walk.entered > 10, `${walk.entered} razy`);
  check('kamera nie wchodzi w ściany ani w dach', walk.cameraIn === 0 && walk.cameraNear < walk.frames * 0.01, `klatek w ścianie: ${walk.cameraIn}, tuż przy niej: ${walk.cameraNear}`);

  const site = await a.evaluate(({ hx, hz, yaw }) => {
    const { world } = __game, sin = Math.sin(yaw), cos = Math.cos(yaw);
    let gap = 99, low = 9, high = -9;
    for (const o of world.obstacles) { // odległość korony od obrysu dachu 3,7 x 4,2 m
      const x = Math.abs((o.x - hx) * cos - (o.z - hz) * sin), z = Math.abs((o.x - hx) * sin + (o.z - hz) * cos);
      gap = Math.min(gap, Math.hypot(Math.max(0, x - 1.85), Math.max(0, z - 2.1)) - o.radius * 1.35);
    }
    for (let x = -1.6; x <= 1.6; x += 0.2) for (let z = -1.85; z <= 1.85; z += 0.2) {
      const h = world.heightAt(hx + x * cos + z * sin, hz - x * sin + z * cos);
      low = Math.min(low, h); high = Math.max(high, h);
    }
    return { gap, slope: high - low, trees: world.obstacles.length, center: Math.hypot(hx, hz) };
  }, { hx, hz, yaw });
  check('drzewa nie wchodzą w chatkę, podłoga leży równo', site.gap > 0 && site.slope < 0.001 && site.trees === 139, `najbliższe gałęzie ${site.gap.toFixed(2)} m od dachu, chatka ${site.center.toFixed(1)} m od środka wyspy`);

  // ---------- Smiðr ----------
  await put(a, 0.3, 2.3);
  await put(b, -0.9, 1);
  await a.waitForTimeout(600);
  await a.evaluate(() => { __game.sound.log.length = 0; });
  const period = SMITH.hits * SMITH.hitEvery + SMITH.rest;
  await a.waitForTimeout(period * 1000);
  const rings = await a.evaluate(() => __game.sound.log.filter((s) => s.name === 'anvil' && s.at).length);
  check('Smiðr uderza w kowadło', rings === SMITH.hits, `${rings} razy w ciągu ${period.toFixed(1)} s`);
  const targets = await a.evaluate(() => {
    const { remotes, player, smith } = __game, before = remotes.positions().length;
    player.view.yaw = Math.atan2(smith.root.position.x - player.pos.x, smith.root.position.z - player.pos.z);
    player.attack(true);
    return before;
  });
  await a.waitForTimeout(900);
  const swing = await a.evaluate(() => ({ hits: __game.session.hitsGiven.size, rows: __game.remotes.scores().length }));
  check('Smiðra nie da się zranić', targets === 1 && swing.hits <= 1 && swing.rows === 1, 'nie jest celem ciosów ani graczem w tabeli');

  // ---------- okno z bronią ----------
  const prompt = (page) => page.evaluate(() => (document.querySelector('#prompt').hidden ? '' : document.querySelector('#prompt').textContent));
  const at = async (distance) => {
    await a.evaluate(([distance, yaw]) => { const { x, z } = __game.smith.root.position; __game.player.placeAt(x + Math.sin(yaw) * distance, z + Math.cos(yaw) * distance, yaw + Math.PI); }, [distance, yaw]);
    await a.waitForTimeout(80);
    return prompt(a);
  };
  const texts = [await at(2.6), await at(2.4)];
  check('napis pojawia się w odległości 2,5 m', texts[0] === '' && texts[1] === 'F: wybierz broń', `2,6 m: „${texts[0]}”, 2,4 m: „${texts[1]}”`);

  await a.bringToFront();
  if (await a.evaluate(() => __game.ui.menuOpen)) await a.click('#resume');
  else await a.mouse.click(640, 300);
  await a.waitForFunction(() => document.pointerLockElement?.id === 'game');
  await at(2.2);
  await a.waitForTimeout(700);
  await a.screenshot({ path: `${shots}kowal-gra.png` });
  await a.keyboard.press('KeyF');
  await a.waitForTimeout(250);
  const opened = await a.evaluate(() => ({
    open: __game.ui.weaponsOpen, pause: __game.ui.menuOpen, locked: Boolean(document.pointerLockElement),
    cards: [...document.querySelectorAll('#weapon-list button')].map((c) => ({ name: c.querySelector('strong').textContent, text: c.querySelector('span').textContent.length, ready: !c.disabled })),
  }));
  await a.screenshot({ path: `${shots}kowal-okno.png` });
  check('F otwiera okno z 4 broniami i opisami', opened.open && !opened.pause && !opened.locked && opened.cards.length === 4 && opened.cards.every((c) => c.text > 20), opened.cards.map((c) => `${c.name}${c.ready ? '' : ' (jeszcze nie)'}`).join(', '));
  const still = await a.evaluate(() => ({ x: __game.player.pos.x, z: __game.player.pos.z }));
  await a.keyboard.down('KeyW');
  await a.waitForTimeout(300);
  await a.keyboard.up('KeyW');
  const moved = await a.evaluate((s) => Math.hypot(__game.player.pos.x - s.x, __game.player.pos.z - s.z), still);
  await a.keyboard.press('Escape');
  await a.waitForTimeout(250);
  const closed = await a.evaluate(() => ({ open: __game.ui.weaponsOpen, pause: __game.ui.menuOpen, locked: Boolean(document.pointerLockElement) }));
  check('Esc zamyka okno i wraca do gry', !closed.open && !closed.pause && moved < 0.01, `mysz ${closed.locked ? 'złapana od razu' : 'do złapania kliknięciem'}, w oknie klawisze nie ruszają postacią`);
  await a.keyboard.press('KeyF');
  await a.waitForTimeout(150);
  await a.click('#weapon-list button:enabled');
  await a.waitForTimeout(150);
  const chosen = await a.evaluate(() => __game.ui.weaponsOpen);
  await at(8);
  await a.keyboard.press('KeyF');
  await a.waitForTimeout(150);
  check('wybór zamyka okno, z daleka F nic nie robi', !chosen && !(await a.evaluate(() => __game.ui.weaponsOpen)));
  await at(2.2);
  await a.keyboard.press('KeyF');
  await a.waitForTimeout(100);
  await a.evaluate(() => { __game.player.fighter.health = 5; __game.player.takeHit(true, 0, 1); });
  await a.waitForTimeout(200);
  check('śmierć zamyka okno', !(await a.evaluate(() => __game.ui.weaponsOpen)));

  await a.waitForFunction(() => !__game.player.fighter.dead, null, { timeout: 6000 });
  await put(a, 1, 6);
  await a.waitForTimeout(500);
  const fps = await a.evaluate(() => new Promise((done) => {
    let n = 0; const start = performance.now();
    const tick = () => (++n < 150 ? requestAnimationFrame(tick) : done(n / ((performance.now() - start) / 1000)));
    requestAnimationFrame(tick);
  }));
  check('płynność przy chatce', fps > 55, `${fps.toFixed(0)} FPS, ${await a.evaluate(() => __game.renderer.info.render.calls)} wywołań`);
});
