// Wszystkie bronie razem na stronach z ?net=local: każda przeciw każdej, bez bloku i z blokiem, zmiany w trakcie walki
// i gracz, który dołącza po zmianach. Oczekiwane liczby są wpisane tutaj, a nie brane z config.js.
// Uruchomienie: npm test. Strzały przez drzewo i ścianę chatki sprawdza bow.mjs.
import { runTest } from './helpers.mjs';

const near = (a, b, tolerance = 0.07) => Math.abs(a - b) <= tolerance;
const NAMES = { sword: 'miecz', spear: 'włócznia', axe: 'topór', bow: 'łuk' };
// obrażenia, przez tarczę, odrzut trafionego, odrzut atakującego od bloku, czas do trafienia (ms), odległość
const ATTACKS = {
  light: { sword: [15, 0, 0.6, 0.8, 340, 1.6], spear: [13, 0, 0.6, 0.8, 340, 2.4], axe: [25, 0, 1.1, 1.0, 570, 1.9], bow: [25, 0, 0.3, 0, 1350, 6] },
  heavy: { sword: [35, 10, 1.4, 1.5, 590, 1.6], spear: [30, 9, 1.2, 1.4, 600, 2.4], axe: [55, 16, 2.2, 1.8, 930, 1.9] },
};

await runTest(5280, async ({ browser, url, check, watch }) => {
  async function openPair(room) {
    const context = await browser.newContext();
    const open = async (name, color) => {
      const page = watch(await context.newPage());
      page.setDefaultTimeout(8000);
      await page.setViewportSize({ width: 640, height: 400 });
      await page.goto(`${url}?net=local`);
      await page.waitForFunction(() => window.__game, null, { timeout: 30000 });
      await page.evaluate((p) => __game.enter(p), { name, color, room });
      await page.evaluate(() => { __game.session.settled = true; });
      return page;
    };
    const a = await open('Anna', 1), b = await open('Bruno', 3);
    for (const page of [a, b]) await page.waitForFunction(() => __game.remotes.positions().length === 1);
    return { context, open, a, b };
  }
  // Ta sama droga co kliknięcie karty w oknie: broń, wygląd i profil dla innych.
  const choose = (page, weapon) => page.evaluate((weapon) => { __game.ui.openWeapons(__game.player.fighter.weapon); document.querySelector(`#weapon-list [data-weapon="${weapon}"]`).click(); }, weapon);
  const put = (page, x, z, yaw, block = false) => page.evaluate(([x, z, yaw, block]) => {
    const { player, session } = __game;
    session.hitsTaken.clear();
    player.cancelAttack();
    player.blockHeld = block;
    player.fighter.health = player.fighter.stamina = 100;
    player.placeAt(x, z, yaw);
  }, [x, z, yaw, block]);
  const look = (page) => page.evaluate(() => ({ x: __game.player.pos.x, z: __game.player.pos.z, health: __game.player.fighter.health }));

  async function strike(a, b, weapon, heavy, block) {
    const [, , , , time, distance] = ATTACKS[heavy ? 'heavy' : 'light'][weapon];
    await put(a, 0, 0, 0);
    await put(b, 0, distance, Math.PI, block);
    await a.waitForTimeout(450);
    if (weapon === 'bow') {
      await a.evaluate((distance) => { // celownik na klatkę piersiową, z poprawką na opadanie
        const { player } = __game, { pos, view } = player;
        for (let i = 0; i < 10; i++) {
          const px = pos.x - Math.cos(view.yaw) * 0.6, pz = pos.z + Math.sin(view.yaw) * 0.6;
          view.yaw = Math.atan2(-px, distance - pz);
          view.pitch = Math.atan2(0.6, Math.hypot(px, distance - pz));
        }
        player.pressAttack('test', false);
      }, distance);
      await a.waitForTimeout(1100);
      await a.evaluate(() => __game.player.releaseAttack('test'));
      await a.waitForTimeout(1000);
    } else {
      await a.evaluate((heavy) => __game.player.attack(heavy), heavy);
      await a.waitForTimeout(time + 950);
    }
    // Na obciążonym komputerze gra bywa wolniejsza niż zegar, więc odrzut mierzymy, gdy obaj już stoją.
    for (const page of [a, b]) await page.waitForFunction(() => {
      const { pos, fighter } = __game.player, last = window.lastPlace;
      window.lastPlace = { x: pos.x, z: pos.z };
      return last && !fighter.swing && Math.hypot(pos.x - last.x, pos.z - last.z) < 0.001;
    }, null, { polling: 120, timeout: 5000 });
    const anna = await look(a), bruno = await look(b);
    return { damage: 100 - bruno.health, pushed: bruno.z - distance, recoil: -anna.z };
  }

  async function matrix(kind) {
    const heavy = kind === 'heavy', { a, b, context } = await openPair(`MACIERZ-${kind}`), rows = [];
    for (const weapon of Object.keys(ATTACKS[kind])) {
      const [damage, throughShield, push, recoil] = ATTACKS[kind][weapon];
      await choose(a, weapon);
      const open = await strike(a, b, weapon, heavy, false), wrong = [];
      if (!(open.damage === damage && near(open.pushed, push) && near(open.recoil, 0))) wrong.push(`bez bloku ${JSON.stringify(open)}`);
      for (const defence of ['sword', 'spear', 'axe', 'bow']) {
        await choose(b, defence);
        const got = await strike(a, b, weapon, heavy, true);
        const want = defence === 'bow' ? [damage, push, 0] : [defence === 'axe' ? damage / 2 : throughShield, 0, recoil];
        if (!(got.damage === want[0] && near(got.pushed, want[1]) && near(got.recoil, want[2]))) wrong.push(`blok ${NAMES[defence]}: ${JSON.stringify(got)}, miało być ${want}`);
      }
      rows.push([weapon, wrong, damage, throughShield, push, recoil]);
    }
    for (const [weapon, wrong, damage, throughShield, push, recoil] of rows)
      check(`${NAMES[weapon]}, ${heavy ? 'mocny' : 'lekki'}: trafienie, blok każdą bronią i odrzut`, wrong.length === 0,
        wrong.join(' | ') || `${damage} obrażeń, przez tarczę ${throughShield}, przez trzonek ${damage / 2}, odrzut ${push} m, od bloku ${recoil} m`);
    await context.close();
  }

  // Zmiany w trakcie walki i gracz, który dołącza po nich.
  async function changes() {
    const { a, b, open, context } = await openPair('ZMIANY');
    const known = (page) => page.evaluate(() => __game.remotes.profiles().map((p) => `${p.name}:${p.weapon}`).sort().join());
    const order = ['axe', 'bow', 'spear', 'sword', 'bow', 'axe'];
    let wrong = 0;
    for (const [i, weapon] of order.entries()) {
      await choose(a, weapon);
      await choose(b, order[(i + 2) % order.length]);
      await a.waitForTimeout(120);
      if ((await known(b)) !== `Anna:${weapon}` || (await known(a)) !== `Bruno:${order[(i + 2) % order.length]}`) wrong++;
    }
    check('sześć szybkich zmian u obu graczy', wrong === 0, 'każdy od razu widzi broń drugiego');

    await a.evaluate(() => { __game.player.fighter.stamina = 100; __game.player.pressAttack('test', false); });
    await a.waitForTimeout(500);
    const winding = await b.evaluate(() => __game.remotes.positions()[0].swing?.phase);
    await choose(a, 'spear');
    await a.waitForTimeout(500);
    const after = await b.evaluate(() => ({ swing: __game.remotes.positions()[0].swing, health: __game.player.fighter.health }));
    check('zmiana w trakcie zamachu przerywa go u obu', winding === 'windup' && after.swing === null);

    await choose(a, 'axe');
    await choose(b, 'bow');
    const c = await open('Celina', 4);
    await c.waitForFunction(() => __game.remotes.positions().length === 2);
    await c.waitForTimeout(400);
    const seen = await known(c);
    const looks = await c.evaluate(() => {
      const { scene, viking, smith } = __game, people = scene.children.filter((o) => o.getObjectByName?.('handR') && o !== viking.root && o !== smith.root);
      const meshes = (o, bone) => o.getObjectByName(bone).children.filter((m) => m.isMesh && m.visible && m.name !== 'Helmet').length;
      if (people.filter((o) => o.getObjectByName('handL').children.some((m) => m.isGroup && m.visible)).length !== 1) return 'łuk';
      return people.map((o) => `${meshes(o, 'handL')}/${meshes(o, 'handR')}`).sort().join();
    });
    check('kto dołączy po zmianach, widzi właściwe bronie w dłoniach', seen === 'Anna:axe,Bruno:bow' && looks === '0/1,1/1', `${seen}, w dłoniach ${looks}`);

    await put(b, 0, -9, 0);
    const late = await strike(a, c, 'axe', true, false);
    check('nowy gracz dostaje obrażenia z wybranej broni', late.damage === 55, `topór mocny: ${late.damage}`);
    await choose(c, 'spear');
    await a.waitForTimeout(200);
    check('zmianę nowego gracza widzą pozostali', (await known(a)).includes('Celina:spear') && (await known(b)).includes('Celina:spear'));
    await b.evaluate(() => { __game.player.fighter.health = 1; __game.player.takeHit(true, 0, 1); });
    await b.waitForFunction(() => !__game.player.fighter.dead, null, { timeout: 6000 });
    check('po śmierci broń zostaje', (await b.evaluate(() => __game.player.fighter.weapon)) === 'bow' && (await known(a)).includes('Bruno:bow'));
    await context.close();
  }
  await Promise.all([matrix('light'), matrix('heavy'), changes()]);

  // Ośmiu graczy ze wszystkimi broniami i setką strzał naraz.
  const busy = watch(await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage());
  await busy.goto(`${url}?net=local`);
  await busy.waitForFunction(() => window.__game);
  const load = await busy.evaluate(() => new Promise((done) => {
    __game.enter({ name: 'Test', color: 0, room: 'WSZYSTKO' });
    const { remotes, player, handleEvent, session, arrows } = __game, weapons = ['sword', 'spear', 'axe', 'bow'];
    session.settled = true;
    player.placeAt(0, -7, 0);
    for (let i = 0; i < 7; i++) remotes.setProfile(`p${i}`, { name: `Gracz ${i + 2}`, color: i + 1, weapon: weapons[i % 4] });
    let n = 0, most = 0;
    for (const id of ['p0', 'p1', 'p2', 'p3', 'p4', 'p5', 'p6']) for (let i = 0; i < 30; i++) arrows.stick(id, `${id}:${i}`, [i % 3 === 0 ? 9 : 2, 0, 0.1, 0, Math.sin(i), 0, Math.cos(i)], true); // wszyscy jak jeże
    setInterval(() => {
      const t = performance.now() / 1000;
      n++;
      for (let i = 0; i < 7; i++) {
        const angle = t * 0.6 + (i / 7) * Math.PI * 2, x = Math.sin(angle) * 3.6, z = Math.cos(angle) * 3.6;
        remotes.receive(`p${i}`, [x, z, angle, 0, 0, 0, 90, 100, 0, 0, 0, 0.3, 0]);
        if ((n + i) % 7 === 0) handleEvent(`p${i}`, { t: 'shot', n, x, y: 2.3, z, vx: Math.sin(angle) * 48, vy: 6, vz: Math.cos(angle) * 48 });
        if ((n + i) % 7 === 3) handleEvent(`p${i}`, { t: 'windup', heavy: false });
      }
      most = Math.max(most, arrows.list.length);
    }, 50);
    setTimeout(() => {
      let frames = 0; const begin = performance.now();
      const tick = () => (++frames < 200 ? requestAnimationFrame(tick) : done({ fps: frames / ((performance.now() - begin) / 1000), most, players: remotes.positions().length }));
      requestAnimationFrame(tick);
    }, 5000);
  }));
  check('płynność: 8 graczy, wszystkie bronie i strzały', load.players === 7 && load.fps > 55 && load.most > 80, `${load.fps.toFixed(0)} FPS przy ${load.most} strzałach i 210 w ciałach`);
});
