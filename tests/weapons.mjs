// Sprawdza bronie: liczby z CLAUDE.md, potem trafienia, blok, odrzut i zmianę broni między kartami (?net=local).
// Uruchomienie: npm test. Zrzuty ekranu trafiają do tests/shots.
import { aim, attackOf, createFighter } from '../src/combat.js';
import { runTest, shots } from './helpers.mjs';

const near = (a, b, tolerance = 0.01) => Math.abs(a - b) <= tolerance;
const FRONT = [0, -1];
// broń, mocny, obrażenia, stamina, zasięg, przepuszczone przez tarczę, odrzut trafionego, odrzut atakującego
const TABLE = [
  ['sword', false, 15, 15, 2.0, 0, 0.6, 0.8], ['sword', true, 35, 40, 2.4, 10, 1.4, 1.5],
  ['spear', false, 13, 13, 2.8, 0, 0.6, 0.8], ['spear', true, 30, 35, 2.8, 9, 1.2, 1.4],
  ['axe', false, 25, 25, 2.3, 0, 1.1, 1.0], ['axe', true, 55, 50, 2.3, 16, 2.2, 1.8],
];
const label = (weapon, heavy) => `${{ sword: 'miecz', spear: 'włócznia', axe: 'topór' }[weapon]} ${heavy ? 'mocny' : 'lekki'}`;

await runTest(5260, async ({ browser, url, check, watch }) => {
  // ---------- liczby ----------
  for (const [weapon, heavy, damage, stamina, reach] of TABLE) {
    const spec = attackOf(heavy, weapon), a = createFighter(), b = createFighter();
    a.setWeapon(weapon);
    a.startWindup(heavy);
    let hitAt = null;
    for (let t = 0.01; t < 3 && a.swing; t += 0.01) if (a.update(0.01).hit) hitAt = t;
    b.takeHit(heavy, ...FRONT, 0, weapon);
    const at = (degrees, d) => aim({ x: 0, y: 0, z: 0 }, 0, { x: Math.sin(degrees * 0.0174533) * d, y: 0, z: Math.cos(degrees * 0.0174533) * d }, spec.reach, spec.arc) !== null;
    const half = (spec.arc / 0.0174533) / 2;
    check(`${label(weapon, heavy)}: liczby`, 100 - b.health === damage && near(100 - a.stamina, stamina) && near(hitAt, spec.windup + spec.hitAt, 0.015) && at(0, reach - 0.01) && !at(0, reach + 0.01) && at(half - 1, 1) && !at(half + 1, 1),
      `-${100 - b.health} życia, -${(100 - a.stamina).toFixed(0)} staminy, ${reach} m, kąt ${(half * 2).toFixed(0)}°, trafienie po ${hitAt.toFixed(2)} s`);
  }
  const [sword, spear, axe] = ['sword', 'spear', 'axe'].map((w) => [attackOf(false, w), attackOf(true, w)]);
  check('włócznia ma wąski kąt, topór szeroki, wolny i mocno odrzuca', [0, 1].every((i) => spear[i].arc < sword[i].arc / 2 && axe[i].arc > sword[i].arc && axe[i].windup > sword[i].windup && axe[i].push > sword[i].push));
  const passed = (own, by, heavy) => { const f = createFighter(); f.setWeapon(own); f.update(0.01, { block: true }); const hit = f.takeHit(heavy, ...FRONT, 0, by); return hit.blocked ? hit.damage : null; };
  check('trzonek topora przepuszcza połowę, tarcza jak dotąd', passed('axe', 'sword', false) === 7.5 && passed('axe', 'axe', true) === 27.5 && passed('spear', 'sword', true) === 10 && passed('sword', 'sword', false) === 0);

  // ---------- dwie strony ----------
  const context = await browser.newContext();
  const open = async (name, color) => {
    const page = watch(await context.newPage());
    page.setDefaultTimeout(8000);
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto(`${url}?net=local`);
    await page.waitForFunction(() => window.__game, null, { timeout: 30000 });
    await page.evaluate((p) => __game.enter(p), { name, color, room: 'BRONIE' });
    await page.evaluate(() => { __game.session.settled = true; });
    return page;
  };
  const b = await open('Bruno', 3), a = await open('Anna', 1);
  await a.waitForFunction(() => __game.remotes.positions().length === 1);
  await b.waitForFunction(() => __game.remotes.positions().length === 1);

  // Zmiana broni tak jak gracz: podejście do kowala, F i kliknięcie karty.
  const choose = async (page, weapon) => {
    await page.bringToFront();
    if (await page.evaluate(() => __game.ui.menuOpen)) await page.click('#resume');
    await page.evaluate(() => { const { x, z } = __game.smith.root.position; __game.player.placeAt(x - Math.sin(0.994) * 2.2, z + Math.cos(0.994) * 2.2, 2.15); });
    await page.waitForTimeout(120);
    await page.keyboard.press('KeyF');
    await page.click(`#weapon-list [data-weapon="${weapon}"]`);
    await page.waitForTimeout(150);
  };
  // Co widać w dłoniach postaci innego gracza.
  const seen = (page) => page.evaluate(async () => {
    for (let i = 0; i < 2; i++) await new Promise((done) => requestAnimationFrame(done)); // karta w tle potrafi na chwilę przestać rysować
    const { remotes, scene, viking, smith } = __game, other = scene.children.find((o) => o.getObjectByName?.('handR') && o !== viking.root && o !== smith.root);
    const visible = (name) => other.getObjectByName(name).visible;
    return { weapon: remotes.weaponOf(remotes.positions()[0].id), sword: visible('Sword'), shield: visible('Shield'), model: other.getObjectByName('handR').children.filter((o) => o.isMesh && o.name !== 'Sword').length };
  });
  const LOOKS = { sword: 'true true 0', spear: 'false true 1', axe: 'false false 1' };
  const place = async (distance, block) => {
    for (const [page, z, yaw, blocks] of [[a, 0, 0, false], [b, distance, Math.PI, block]])
      await page.evaluate(([z, yaw, blocks]) => {
        const { player, session } = __game;
        session.hitsTaken.clear();
        player.cancelAttack();
        player.blockHeld = blocks;
        player.fighter.health = player.fighter.stamina = 100;
        player.placeAt(0, z, yaw);
      }, [z, yaw, blocks]);
    await a.waitForTimeout(450);
  };
  const look = (page) => page.evaluate(() => ({ z: __game.player.pos.z, health: __game.player.fighter.health, stamina: Math.round(__game.player.fighter.stamina) }));

  for (const weapon of ['spear', 'axe', 'sword']) {
    await choose(a, weapon);
    const view = await seen(b);
    check(`zmiana na ${label(weapon, false).split(' ')[0]}: widać u drugiego gracza`, view.weapon === weapon && `${view.sword} ${view.shield} ${view.model}` === LOOKS[weapon],
      `miecz ${view.sword ? 'jest' : 'nie ma'}, tarcza ${view.shield ? 'jest' : 'nie ma'}`);
    for (const [w, heavy, damage, , reach, pass, push, recoil] of TABLE.filter((row) => row[0] === weapon)) {
      const { windup, hitAt } = attackOf(heavy, w), swing = async (distance, block) => {
        await place(distance, block);
        await a.evaluate((heavy) => __game.player.attack(heavy), heavy);
        await a.waitForTimeout((windup + hitAt) * 1000 + 150);
        const early = await look(b);
        await a.waitForTimeout(850);
        return { early, anna: await look(a), bruno: await look(b) };
      };
      const hit = await swing(reach - 0.15, false), blocked = await swing(reach - 0.15, true);
      check(`${label(w, heavy)}: trafienie i odrzut`, hit.early.health === 100 - damage && near(hit.bruno.z - reach + 0.15, push, 0.06) && near(hit.anna.z, 0, 0.01), `-${100 - hit.early.health} życia z ${(reach - 0.15).toFixed(2)} m, odrzut ${(hit.bruno.z - reach + 0.15).toFixed(2)} m`);
      check(`${label(w, heavy)}: w tarczę`, blocked.early.health === 100 - pass && near(-blocked.anna.z, recoil, 0.06) && near(blocked.bruno.z, reach - 0.15, 0.01), `-${100 - blocked.early.health} życia, atakujący odlatuje ${(-blocked.anna.z).toFixed(2)} m`);
    }
  }

  // Blok trzonkiem topora i zrzuty.
  await choose(b, 'axe');
  await choose(a, 'spear');
  await place(2.4, true);
  await a.evaluate(() => __game.player.attack(true));
  await a.waitForTimeout(800);
  const haft = await look(b);
  check('blok trzonkiem przepuszcza połowę mocnego pchnięcia', haft.health === 85, `-${100 - haft.health} życia`);
  await place(2.4, false);
  await b.evaluate(() => __game.player.pressAttack('test', true));
  await a.waitForTimeout(1100);
  await a.screenshot({ path: `${shots}bron-topor-u-innych.png` });
  await b.evaluate(() => __game.player.cancelAttack());

  // ---------- kto dołącza później ----------
  const late = await open('Celina', 4);
  await late.waitForFunction(() => __game.remotes.positions().length === 2);
  await late.waitForTimeout(500);
  const known = await late.evaluate(() => __game.remotes.profiles().map((p) => `${p.name}:${p.weapon}`).sort().join());
  check('kto dołączy później, widzi wybrane bronie', known === 'Anna:spear,Bruno:axe', known);
  await late.close();

  // ---------- zmiana w trakcie zamachu i złe dane ----------
  await a.bringToFront();
  const odd = await a.evaluate(async () => {
    const { player, remotes } = __game, results = {};
    player.fighter.stamina = 100;
    player.pressAttack('test', true);
    player.setWeapon('sword');
    results.cancelled = player.fighter.swing === null && player.fighter.stamina === 100;
    for (const weapon of ['laser', 'constructor', 5, null]) {
      remotes.setProfile('zly', { name: 'Zly', color: 1, weapon });
      if (remotes.weaponOf('zly') !== 'sword') results.bad = weapon;
    }
    return results;
  });
  check('zmiana broni przerywa zamach, nieznana broń to miecz', odd.cancelled && odd.bad === undefined);
  await context.close();

  // ---------- ośmiu z toporami ----------
  const busy = watch(await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage());
  await busy.goto(`${url}?net=local`);
  await busy.waitForFunction(() => window.__game);
  const fps = await busy.evaluate(() => new Promise((done) => {
    __game.enter({ name: 'Test', color: 0, room: 'TOPORY' });
    const { remotes, player, handleEvent, session } = __game;
    session.settled = true;
    player.setWeapon('axe');
    player.placeAt(0, -7, 0);
    for (let i = 0; i < 7; i++) remotes.setProfile(`p${i}`, { name: `Gracz ${i + 2}`, color: i + 1, weapon: i % 3 ? 'axe' : 'spear' });
    let n = 0;
    setInterval(() => {
      const t = performance.now() / 1000;
      n++;
      for (let i = 0; i < 7; i++) {
        const angle = t * 0.7 + (i / 7) * Math.PI * 2, r = 3.4;
        remotes.receive(`p${i}`, [Math.sin(angle) * r, Math.cos(angle) * r, angle + Math.PI / 2, Math.cos(angle) * r * 0.7, -Math.sin(angle) * r * 0.7, i === 6 ? 1 : 0, 80, 100, 0, 0, 0, 0, 0]);
        if ((n + i * 5) % 36 === 0) handleEvent(`p${i}`, { t: 'windup', heavy: i % 2 === 0 });
        if ((n + i * 5) % 36 === 18) handleEvent(`p${i}`, { t: 'strike', heavy: i % 2 === 0 });
      }
    }, 50);
    setTimeout(() => {
      let frames = 0; const begin = performance.now();
      const tick = () => (++frames < 200 ? requestAnimationFrame(tick) : done(frames / ((performance.now() - begin) / 1000)));
      requestAnimationFrame(tick);
    }, 1500);
  }));
  await busy.screenshot({ path: `${shots}bron-osmiu.png` });
  check('płynność przy 8 graczach z toporami i włóczniami', fps > 55, `${fps.toFixed(0)} FPS`);
});
