// Sprawdza łuk: siłę strzału, lot, blok, przeszkody i to, co widzą inni (?net=local).
// Uruchomienie: npm test. Zrzuty ekranu trafiają do tests/shots.
import { byPower, createFighter, drawPower, parseEvent } from '../src/combat.js';
import { SMITHY, WEAPONS } from '../src/config.js';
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
  check('napięcie 0,3-1 s: obrażenia 10-25, prędkość 25-45 m/s', near(quick.at, 0.3, 0.02) && quick.damage === 10 && near(quick.speed, 25, 0.5) && near(half.damage, 17.5, 1) && full.damage === 25 && near(full.speed, 45, 0.1) && long.damage === 25,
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
  const good = { t: 'shot', n: 1, x: 0, y: 1, z: 0, vx: 0, vy: 0, vz: 30 };
  check('błędne strzały są odrzucane', parseEvent(good) !== null && [{ ...good, vz: 200 }, { ...good, vz: 1 }, { ...good, n: -1 }, { ...good, x: NaN }, { ...good, y: '1' }, { t: 'hit', weapon: 'bow', to: 'x', heavy: false, dx: 0, dz: 1 },
    { t: 'hit', weapon: 'sword', arrow: 3, to: 'x', heavy: false, dx: 0, dz: 1 }].every((e) => parseEvent(e) === null));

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
  const setUp = async (from, to, { block = false, turn = 0, power = 1 } = {}) => {
    const yaw = Math.atan2(to[0] - from[0], to[1] - from[1]);
    await b.evaluate(([x, z, yaw, block]) => { const { player } = __game; player.blockHeld = block; player.fighter.health = player.fighter.stamina = 100; player.placeAt(x, z, yaw); }, [...to, yaw + Math.PI + turn, block]);
    await a.evaluate(([x, z, yaw]) => { const { player } = __game; player.cancelAttack(); player.fighter.stamina = 100; player.placeAt(x, z, yaw); __game.sound.log.length = 0; }, [...from, yaw]);
    await a.waitForTimeout(550);
    await a.evaluate(([to, power]) => {
      const { player, world } = __game, { pos, view } = player, distance = Math.hypot(to[0] - pos.x, to[1] - pos.z), speed = 25 + 20 * power;
      const y = world.heightAt(...to) + 1.1 + 5 * (distance / speed) ** 2;
      for (let i = 0; i < 12; i++) { // środek ekranu to prosta przez punkt nad prawym ramieniem
        const px = pos.x - Math.cos(view.yaw) * 0.6, pz = pos.z + Math.sin(view.yaw) * 0.6;
        view.yaw = Math.atan2(to[0] - px, to[1] - pz);
        view.pitch = Math.atan2(pos.y + 1.75 - y, Math.hypot(to[0] - px, to[1] - pz));
      }
    }, [to, power]);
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
  check('drugi gracz widzi napinanie i lecącą strzałę', aiming === 'windup' && flying.length === 1 && !flying[0].stuck && gone.every((n) => n === 0), 'po trafieniu strzała znika u obu');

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
  await setUp(spot(-6, 0.9), spot(-1.4, 0.9));
  await fire(1100);
  await a.waitForTimeout(600);
  const wall = await count(a);
  check('strzał przez ścianę chatki', (await health()) === 100 && wall.length === 1 && wall[0].stuck, 'strzała tkwi w balach');
  await a.screenshot({ path: `${shots}luk-sciana.png` });
  await setUp(spot(-1.3, 7), spot(-1.3, 0.9));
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
      const angle = i * 2.4, from = 9 + (i % 5) * 3, aim = [hx + Math.sin(i) * 2, 1 + (i % 9) * 0.55, hz + Math.cos(i * 3) * 2], x = hx + Math.sin(angle) * from, z = hz + Math.cos(angle) * from, y = world.heightAt(x, z) + 1.4;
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
  check('ostrzał chatki z każdej strony', rain.floating === 0 && rain.through === 0, `${rain.n} strzałów, każda strzała w coś się wbiła`);

  // ---------- oszustwa i dołączenie później ----------
  await setUp([0, -6], [0, 6]);
  const cheats = await b.evaluate(() => {
    const { handleEvent, session, remotes, player } = __game, [other] = remotes.positions(), hit = { t: 'hit', weapon: 'bow', to: session.selfId, heavy: false, dx: 0, dz: 1 };
    const health = () => player.fighter.health, results = {};
    handleEvent(other.id, { ...hit, arrow: 777 });
    results.noShot = health();
    handleEvent(other.id, { t: 'shot', n: 778, x: 30, y: 2, z: 30, vx: 0, vy: 0, vz: 45 });
    handleEvent(other.id, { ...hit, arrow: 778 });
    results.farShot = health();
    handleEvent(other.id, { t: 'shot', n: 779, x: other.x, y: 2, z: other.z, vx: 0, vy: 0, vz: 45 });
    for (let i = 0; i < 5; i++) handleEvent(other.id, { ...hit, arrow: 779 });
    results.five = health();
    return results;
  });
  check('niemożliwe trafienia są odrzucane', cheats.noShot === 100 && cheats.farShot === 100 && cheats.five === 75, 'bez strzału, strzał z innego miejsca, jedna strzała rani raz');
  const late = await open('Celina', 4);
  await late.waitForFunction(() => __game.remotes.positions().length === 2);
  await late.waitForTimeout(400);
  check('kto dołączy później, widzi łuk', (await late.evaluate(() => __game.remotes.profiles().map((p) => `${p.name}:${p.weapon}`).sort().join())) === 'Anna:bow,Bruno:sword');
});
