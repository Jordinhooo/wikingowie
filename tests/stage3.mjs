// Sprawdza walkę: najpierw zasady i liczby z CLAUDE.md, potem prawdziwe ciosy między kartami (?net=local).
// Uruchomienie: npm test. Zrzuty ekranu trafiają do tests/shots.
import { aim, attackOf, createFighter, parseEvent, swingClipTime } from '../src/combat.js';
import { runTest, shots } from './helpers.mjs';

const near = (a, b, tolerance = 0.01) => Math.abs(a - b) <= tolerance;
const run = (fighter, seconds, block = false, dt = 1 / 100) => {
  const events = [];
  for (let i = 1; i <= Math.round(seconds / dt); i++) {
    const { strike, respawned } = fighter.update(dt, block);
    if (strike) events.push({ at: i * dt, heavy: strike.heavy });
    if (respawned) events.push({ at: i * dt, respawned });
  }
  return events;
};
const FRONT = [0, -1]; // cios nadchodzi z +Z, a broniący patrzy w +Z (yaw 0)

function checkRules(check) {
  // liczba, obrażenia, stamina, trafienie, koniec, odrzut, obrażenia w tarczę, stamina w tarczę, zasięg, kąt, ciosy do śmierci
  for (const [name, heavy, damage, cost, hitAt, end, push, shieldDamage, shieldCost, reach, arc, kills] of [
    ['lekki atak', false, 15, 15, 0.34, 0.61, 0.6, 0, 12, 2.0, 100, 7],
    ['mocny atak', true, 35, 40, 0.59, 0.86, 1.4, 10, 35, 2.4, 120, 3],
  ]) {
    const a = createFighter();
    a.startAttack(heavy);
    const spent = 100 - a.stamina, strikes = run(a, hitAt + 0.02), during = a.swing !== null;
    run(a, end - hitAt);
    const slowFrames = createFighter();
    slowFrames.startAttack(heavy);
    const slow = run(slowFrames, 1, false, 0.1).length;
    check(`${name}: koszt i czas`, spent === cost && strikes.length === 1 && near(strikes[0].at, hitAt, 0.011) && during && !a.swing && slow === 1,
      `-${spent} staminy, trafienie po ${strikes[0]?.at.toFixed(2)} s, koniec po ${end} s, jedno trafienie także przy 10 FPS`);

    const b = createFighter(), hit = b.takeHit(heavy, ...FRONT, 0);
    let moved = 0;
    for (let i = 0; i < 300; i++) moved += Math.abs(b.pushStep(1 / 60).z);
    check(`${name}: obrażenia i odrzut`, hit.damage === damage && b.health === 100 - damage && near(moved, push), `-${hit.damage} życia, odrzut ${moved.toFixed(2)} m`);

    const c = createFighter();
    run(c, 0.1, true);
    const blocked = c.takeHit(heavy, ...FRONT, 0);
    let shoved = 0;
    for (let i = 0; i < 300; i++) shoved += Math.abs(c.pushStep(1 / 60).z);
    check(`${name}: w tarczę`, blocked.blocked && c.health === 100 - shieldDamage && c.stamina === 100 - shieldCost && near(shoved, push / 3),
      `-${100 - c.health} życia, -${100 - c.stamina} staminy, odrzut ${shoved.toFixed(2)} m`);

    const d = createFighter();
    let count = 0;
    while (!d.dead) { d.takeHit(heavy, ...FRONT, 0); count++; }
    check(`${name}: trafienia do śmierci`, count === kills && d.deaths === 1, String(count));

    const spec = attackOf(heavy), at = (degrees, distance) => {
      const angle = (degrees * Math.PI) / 180;
      return aim({ x: 0, z: 0 }, 0, { x: Math.sin(angle) * distance, z: Math.cos(angle) * distance }, spec.reach, spec.arc) !== null;
    };
    check(`${name}: zasięg i kąt`, at(0, reach - 0.01) && !at(0, reach + 0.01) && at(arc / 2 - 1, 1) && at(1 - arc / 2, 1) && !at(arc / 2 + 1, 1) && !at(180, 1), `${reach} m, ${arc}°`);
    check(`${name}: animacja trafia w chwili trafienia`, near(swingClipTime(heavy, hitAt), 0.47) && near(swingClipTime(heavy, end), 0.85) && (!heavy || near(swingClipTime(true, 0.5), 0.35)));
  }

  const tired = createFighter();
  tired.stamina = 14;
  check('bez staminy atak nie startuje', tired.startAttack(false) === 'tired' && tired.stamina === 14 && !tired.swing);

  const guard = (degrees) => {
    const f = createFighter(), angle = (degrees * Math.PI) / 180;
    run(f, 0.1, true);
    return f.takeHit(false, -Math.sin(angle), -Math.cos(angle), 0).blocked;
  };
  check('blok tylko od przodu (140°)', guard(0) && guard(69) && guard(-69) && !guard(71) && !guard(-71) && !guard(180));

  const weak = createFighter();
  run(weak, 0.1, true);
  weak.stamina = 11;
  const broken = weak.takeHit(false, ...FRONT, 0), stunned = weak.stunned && weak.speedFactor === 0 && weak.startAttack(false) === 'busy';
  run(weak, 0.88, true);
  const still = weak.stunned;
  run(weak, 0.04, true);
  check('przełamanie gardy', broken.broken && broken.damage === 15 && stunned && still && !weak.stunned, 'pełne obrażenia i 0,9 s ogłuszenia');

  const rest = createFighter();
  rest.startAttack(false);
  run(rest, 0.79);
  const waiting = rest.stamina;
  rest.stamina = 20;
  run(rest, 1.01);
  const fast = rest.stamina - 20;
  rest.stamina = 20;
  run(rest, 1, true);
  const slow = rest.stamina - 20;
  check('odnawianie staminy', waiting === 85 && near(fast, 25, 0.3) && near(slow, 8, 0.1), `po 0,8 s: ${fast.toFixed(1)}/s, z blokiem ${slow.toFixed(1)}/s`);

  const hurt = createFighter();
  hurt.takeHit(true, ...FRONT, 0);
  run(hurt, 7.99);
  const before = hurt.health;
  run(hurt, 1.01);
  check('odnawianie życia', before === 65 && near(hurt.health, 70, 0.1), `po 8 s bez obrażeń: ${(hurt.health - before).toFixed(1)}/s`);

  const windup = createFighter();
  windup.startAttack(true);
  const during = windup.speedFactor;
  run(windup, 0.51);
  check('zamach mocnego ataku zwalnia do 40%', during === 0.4 && windup.speedFactor === 1);

  const dead = createFighter();
  for (let i = 0; i < 3; i++) dead.takeHit(true, ...FRONT, 0);
  const ignored = dead.takeHit(true, ...FRONT, 0), back = run(dead, 4.05).find((e) => e.respawned);
  const shielded = dead.takeHit(true, ...FRONT, 0);
  run(dead, 1.94);
  const lastMoment = dead.takeHit(true, ...FRONT, 0);
  run(dead, 0.1);
  check('śmierć i odrodzenie', ignored === null && near(back.at, 4, 0.02) && shielded === null && lastMoment === null && dead.takeHit(false, ...FRONT, 0)?.damage === 15,
    `odrodzenie po ${back.at.toFixed(1)} s, potem 2 s nietykalności`);

  const good = { t: 'hit', to: 'x', heavy: true, dx: 0, dz: 1 };
  const junk = [null, 1, 'hit', [], {}, { t: 'atak' }, { t: 'attack' }, { t: 'attack', heavy: 1 }, { ...good, to: 5 }, { ...good, to: '' }, { ...good, heavy: 'tak' },
    { ...good, dx: NaN }, { ...good, dx: 50 }, { ...good, dz: 0 }, { t: 'hurt', by: 'x', dmg: 1e9, blocked: false, broken: false }, { t: 'hurt', by: 'x', dmg: 5 }, { t: 'death' }, { t: 'death', by: {} }];
  check('błędne zdarzenia z sieci są odrzucane', junk.every((e) => parseEvent(e) === null) && parseEvent(good) !== null, `${junk.length} rodzajów`);
}

await runTest(5230, async ({ browser, url, check, watch }) => {
  checkRules(check);

  // ---------- dwóch graczy ----------
  const context = await browser.newContext();
  async function open(ctx, name, color, room) {
    const page = watch(await ctx.newPage());
    page.setDefaultTimeout(8000);
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto(`${url}?net=local`);
    await page.waitForFunction(() => window.__game, null, { timeout: 30000 });
    await page.evaluate((p) => __game.enter(p), { name, color, room });
    return page;
  }
  const a = await open(context, 'Anna', 1, 'WALKA'), b = await open(context, 'Bruno', 3, 'WALKA');
  await a.waitForFunction(() => __game.remotes.positions().length === 1);
  await b.waitForFunction(() => __game.remotes.positions().length === 1);

  // Anna w (0, 0) patrzy w +Z, Bruno przed nią i patrzy na nią. Obaj w pełni sił.
  const reset = async (distance = 1.5, brunoYaw = Math.PI) => {
    for (const [page, z, yaw] of [[a, 0, 0], [b, distance, brunoYaw]])
      await page.evaluate(([z, yaw]) => {
        const { player, session } = __game;
        session.settled = true;
        session.hitsTaken.clear();
        player.blockHeld = false;
        player.fighter.health = player.fighter.stamina = 100;
        player.placeAt(0, z, yaw);
      }, [z, yaw]);
    await a.waitForTimeout(450);
  };
  const look = (page) => page.evaluate(() => {
    const { player, remotes } = __game, f = player.fighter, [other] = remotes.positions();
    return { x: player.pos.x, z: player.pos.z, health: Math.round(f.health), stamina: Math.round(f.stamina), kills: f.kills, deaths: f.deaths, dead: f.dead, stunned: f.stunned, blocking: f.blocking, isProtected: f.protected, swing: f.swing, other, seen: remotes.latest(other?.id) };
  });
  const focus = async (page) => {
    await page.bringToFront();
    if (await page.evaluate(() => __game.ui.menuOpen)) await page.click('#resume');
    else await page.mouse.click(640, 300);
    await page.waitForFunction(() => document.pointerLockElement?.id === 'game' && !__game.ui.menuOpen);
  };

  await focus(a);
  await reset();
  await a.mouse.down({ button: 'left' });
  await a.mouse.up({ button: 'left' });
  await a.waitForTimeout(200);
  const windup = await b.evaluate(() => Boolean(__game.scene.getObjectByName('Body')) && __game.remotes.positions().length);
  await a.waitForTimeout(500);
  let [anna, bruno] = [await look(a), await look(b)];
  check('lewy przycisk: lekki cios trafia', bruno.health === 85 && anna.stamina === 85 && windup === 1, `Bruno ${bruno.health} życia, Anna ${anna.stamina} staminy`);
  check('atakujący widzi życie trafionego', anna.seen.hp === 85);
  await a.waitForTimeout(800); // odrzut wygasa płynnie, więc całą drogę widać dopiero po chwili
  [anna, bruno] = [await look(a), await look(b)];
  check('odrzut na ekranie obu graczy', near(bruno.z - 1.5, 0.6, 0.03) && near(anna.other.z, bruno.z, 0.03), `${(bruno.z - 1.5).toFixed(2)} m`);

  for (const [name, press] of [['scroll', async () => { await a.mouse.down({ button: 'middle' }); await a.mouse.up({ button: 'middle' }); }], ['klawisz E', () => a.keyboard.press('KeyE')]]) {
    await reset();
    await press();
    await a.waitForTimeout(1500);
    [anna, bruno] = [await look(a), await look(b)];
    check(`${name}: mocny atak`, bruno.health === 65 && near(bruno.z - 1.5, 1.4, 0.05), `Bruno ${bruno.health} życia, odrzut ${(bruno.z - 1.5).toFixed(2)} m`);
  }

  await reset(2.3);
  await a.evaluate(() => __game.player.attack(false));
  await a.waitForTimeout(600);
  check('za daleko: pudło', (await look(b)).health === 100);

  await reset();
  await a.waitForTimeout(200);
  await a.screenshot({ path: `${shots}walka-naprzeciwko.png` });

  // ---------- blok ----------
  const attack = async (heavy, brunoYaw, stamina = 100) => {
    await reset(1.5, brunoYaw);
    await b.evaluate((stamina) => { __game.player.fighter.stamina = stamina; __game.player.blockHeld = true; }, stamina);
    await b.waitForTimeout(250);
    await a.evaluate((heavy) => __game.player.attack(heavy), heavy);
    await a.waitForTimeout(heavy ? 700 : 450);
    return look(b);
  };
  bruno = await attack(false, Math.PI);
  check('blok lekkiego ciosu', bruno.health === 100 && bruno.stamina === 88, `${bruno.health} życia, ${bruno.stamina} staminy`);
  bruno = await attack(true, Math.PI);
  check('blok mocnego ciosu', bruno.health === 90 && bruno.stamina === 65, `${bruno.health} życia, ${bruno.stamina} staminy`);
  bruno = await attack(false, 0);
  check('cios w plecy omija blok', bruno.health === 85);
  bruno = await attack(true, Math.PI, 20);
  const seenStun = (await look(a)).seen.pose === 2;
  check('przełamana garda ogłusza', bruno.health === 65 && bruno.stunned && seenStun, 'widać to też u atakującego');
  await b.evaluate(() => { __game.player.blockHeld = false; });

  await focus(a);
  await reset(12);
  await a.mouse.down({ button: 'right' });
  await a.keyboard.down('KeyW');
  await a.waitForTimeout(700);
  const walking = await a.evaluate(() => ({ blocking: __game.player.fighter.blocking, speed: Math.hypot(__game.player.vel.x, __game.player.vel.z) }));
  const annaBlocks = (await look(b)).seen.pose === 1;
  await a.keyboard.up('KeyW');
  await a.mouse.up({ button: 'right' });
  await a.waitForTimeout(100);
  check('prawy przycisk: blok', walking.blocking && near(walking.speed, 2.2, 0.1) && annaBlocks && !(await look(a)).blocking, `chód ${walking.speed.toFixed(1)} m/s`);
  const prevented = await a.evaluate(() => {
    const fire = (type, button) => !document.querySelector('#game').dispatchEvent(new MouseEvent(type, { button, bubbles: true, cancelable: true }));
    return [fire('contextmenu', 2), fire('mousedown', 1), fire('auxclick', 1)];
  });
  check('menu przeglądarki i autoprzewijanie zablokowane', prevented.every(Boolean));

  // ---------- śmierć, wynik, odrodzenie ----------
  await reset();
  await b.evaluate(() => { __game.player.fighter.health = 10; });
  await a.evaluate(() => __game.player.attack(false));
  await a.waitForTimeout(700);
  [anna, bruno] = [await look(a), await look(b)];
  check('śmierć', bruno.dead && bruno.deaths === 1 && anna.kills === 1 && anna.other.dead, `Anna ${anna.kills} zabójstwo, Bruno ${bruno.deaths} śmierć`);
  await a.keyboard.down('Tab');
  await a.waitForTimeout(150);
  const table = (await a.innerText('#scores')).replace(/\s+/g, ' ');
  await a.screenshot({ path: `${shots}walka-wyniki.png` });
  await a.keyboard.up('Tab');
  await a.waitForTimeout(100);
  check('Tab pokazuje wyniki', table.includes('Anna 1 0') && table.includes('Bruno 0 1') && await a.isHidden('#scores'), table);
  check('komunikat o śmierci', (await b.innerText('#death')).includes('Zabija Cię: Anna'), (await b.innerText('#death')).replace(/\s+/g, ' '));
  const lying = await b.evaluate(() => { __game.player.keys.add('KeyW'); const { x, z } = __game.player.pos; return new Promise((r) => setTimeout(() => { __game.player.keys.clear(); r(Math.hypot(__game.player.pos.x - x, __game.player.pos.z - z)); }, 400)); });
  await b.waitForFunction(() => !__game.player.fighter.dead, null, { timeout: 5000 });
  await b.waitForTimeout(250);
  [anna, bruno] = [await look(a), await look(b)];
  const far = Math.hypot(bruno.x - anna.x, bruno.z - anna.z);
  check('odrodzenie na brzegu z dala od innych', lying < 0.05 && bruno.health === 100 && bruno.isProtected && far > 35 && anna.seen.isProtected, `${far.toFixed(0)} m od Anny, nietykalny`);

  await a.evaluate(() => { const [o] = __game.remotes.positions(); __game.player.placeAt(o.x, o.z - 1.5, 0); __game.player.fighter.stamina = 100; __game.player.attack(false); });
  await a.waitForTimeout(550);
  const untouched = (await look(b)).health;
  check('nietykalnego nie da się zranić', untouched === 100);
  await b.waitForFunction(() => !__game.player.fighter.protected);

  // ---------- oszustwa i odrzut przy przeszkodach ----------
  await reset();
  const cheats = await b.evaluate(async () => {
    const { handleEvent, session, remotes, player } = __game, [other] = remotes.positions(), hit = { t: 'hit', to: session.selfId, heavy: true, dx: 0, dz: 1 };
    const health = () => Math.round(player.fighter.health), results = {};
    handleEvent(other.id, { ...hit, to: 'ktos-inny' });
    results.other = health();
    handleEvent('nieznany', hit);
    results.unknown = health();
    handleEvent(other.id, hit);
    for (let i = 0; i < 20; i++) handleEvent(other.id, hit);
    results.spam = health();
    session.hitsTaken.clear();
    player.placeAt(0, 20);
    handleEvent(other.id, hit);
    results.far = health();
    const { kills } = player.fighter;
    handleEvent(other.id, { t: 'death', by: session.selfId });
    results.kills = player.fighter.kills - kills;
    return results;
  });
  check('niemożliwe ciosy są odrzucane', cheats.other === 100 && cheats.unknown === 100 && cheats.spam === 65 && cheats.far === 65 && cheats.kills === 0,
    'nie do nas, od nieznanego, 20 naraz, z drugiego końca wyspy, zabójstwo bez trafienia');

  const shoved = await b.evaluate(() => {
    const { player, world } = __game;
    __game.paused = true;
    let wall = 0, tree = 0;
    for (let i = 0; i < 24; i++) {
      const angle = (i / 24) * Math.PI * 2;
      player.fighter.health = 100;
      player.placeAt(Math.sin(angle) * 45.9, Math.cos(angle) * 45.9);
      player.takeHit(true, Math.sin(angle), Math.cos(angle));
      for (let k = 0; k < 60; k++) { player.update(1 / 60); wall = Math.max(wall, Math.hypot(player.pos.x, player.pos.z)); }
    }
    for (const o of world.obstacles) {
      player.fighter.health = 100;
      player.placeAt(o.x + o.radius + 0.6, o.z);
      player.takeHit(true, -1, 0);
      for (let k = 0; k < 40; k++) { player.update(1 / 60); tree = Math.max(tree, o.radius + 0.4 - Math.hypot(player.pos.x - o.x, player.pos.z - o.z)); }
    }
    player.fighter.health = 100;
    __game.paused = false;
    return { wall, tree };
  });
  check('odrzut nie wypycha za ścianę ani w drzewo', shoved.wall <= 46.0001 && shoved.tree < 0.001, `najdalej ${shoved.wall.toFixed(2)} m`);

  // ---------- otwarte menu i ukryta karta ----------
  await reset();
  await b.evaluate(() => { document.exitPointerLock(); __game.ui.showPause(); __game.player.setActive(false); });
  await a.evaluate(() => __game.player.attack(false));
  await a.waitForTimeout(550);
  check('w menu pod Esc nadal można oberwać', (await look(b)).health === 85);
  await b.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
    __game.renderer.setAnimationLoop(null);
    __game.player.fighter.health = 10;
  });
  await a.evaluate(() => { __game.player.fighter.stamina = 100; const [o] = __game.remotes.positions(); __game.player.placeAt(o.x, o.z - 1.5, 0); });
  await a.waitForTimeout(300);
  await a.evaluate(() => __game.player.attack(false));
  await a.waitForTimeout(700);
  const hiddenDead = (await look(b)).dead;
  await a.waitForTimeout(4000);
  const hiddenBack = await look(b);
  check('ukryta karta: śmierć i odrodzenie też działają', hiddenDead && !hiddenBack.dead && hiddenBack.health === 100);
  await context.close();

  // ---------- ośmiu walczących ----------
  const busy = await open(await browser.newContext(), 'Test', 0, 'BITWA');
  const speed = await busy.evaluate(() => new Promise((done) => {
    const { remotes, player, renderer, handleEvent, session } = __game;
    session.settled = true;
    player.placeAt(0, -7, 0);
    for (let i = 0; i < 7; i++) remotes.setProfile(`p${i}`, { name: `Gracz ${i + 2}`, color: i + 1 });
    let n = 0;
    setInterval(() => {
      const t = performance.now() / 1000;
      n++;
      for (let i = 0; i < 7; i++) {
        const angle = t * 0.9 + (i / 7) * Math.PI * 2, r = 3.4, id = `p${i}`;
        remotes.receive(id, [Math.sin(angle) * r, Math.cos(angle) * r, angle + Math.PI / 2, Math.cos(angle) * r * 0.9, -Math.sin(angle) * r * 0.9, i === 6 ? 1 : 0, 20 + ((n + i * 13) % 80), 100, i, 1]);
        if ((n + i * 4) % 18 === 0) handleEvent(id, { t: 'attack', heavy: i % 2 === 0 });
        if ((n + i * 5) % 23 === 0) handleEvent(id, { t: 'hurt', by: 'x', dmg: 15, blocked: i % 3 === 0, broken: false });
      }
    }, 50);
    setTimeout(() => {
      let frames = 0; const begin = performance.now();
      const tick = () => (++frames < 200 ? requestAnimationFrame(tick)
        : done({ fps: frames / ((performance.now() - begin) / 1000), calls: renderer.info.render.calls }));
      requestAnimationFrame(tick);
    }, 1500);
  }));
  await busy.screenshot({ path: `${shots}walka-osmiu.png` });
  check('płynność przy 8 walczących', speed.fps > 55, `${speed.fps.toFixed(0)} FPS, ${speed.calls} wywołań`);
});
