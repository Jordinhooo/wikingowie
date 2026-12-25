// Sprawdza walkę i skok: najpierw zasady i liczby z CLAUDE.md, potem prawdziwe ciosy między kartami (?net=local).
// Uruchomienie: npm test. Zrzuty ekranu trafiają do tests/shots.
import { aim, attackOf, createFighter, parseEvent, swingClipTime } from '../src/combat.js';
import { runTest, shots, steady } from './helpers.mjs';

const near = (a, b, tolerance = 0.01) => Math.abs(a - b) <= tolerance;
const FRONT = [0, -1]; // cios nadchodzi z +Z, a broniący patrzy w +Z (yaw 0)

// Przesuwa zasady o tyle sekund i zbiera, co się wydarzyło.
function run(fighter, seconds, input = {}, dt = 1 / 100) {
  const events = [];
  for (let i = 1; i <= Math.round(seconds / dt); i++) {
    const result = fighter.update(dt, input);
    for (const name of ['released', 'hit', 'respawned']) if (result[name]) events.push({ name, at: i * dt });
  }
  return events;
}
const when = (events, name) => events.find((e) => e.name === name)?.at ?? NaN;
const pushed = (fighter) => {
  let x = 0, z = 0;
  for (let i = 0; i < 300; i++) { const step = fighter.pushStep(1 / 60); x += step.x; z += step.z; }
  return Math.hypot(x, z);
};

function checkRules(check) {
  for (const [name, heavy, damage, cost, windup, hitAt, end, push, recoil, shieldDamage, shieldCost, reach, arc, kills, slowdown] of [
    ['lekki atak', false, 15, 15, 0.25, 0.34, 0.61, 0.6, 0.8, 0, 12, 2.0, 100, 7, 0.6],
    ['mocny atak', true, 35, 40, 0.5, 0.59, 0.86, 1.4, 1.5, 10, 35, 2.4, 120, 3, 0.4],
  ]) {
    const click = createFighter();
    click.startWindup(heavy);
    const unpaid = click.stamina, events = run(click, end - 0.02), during = click.swing !== null;
    run(click, 0.03);
    const choppy = createFighter();
    choppy.startWindup(heavy);
    const slow = run(choppy, 1, {}, 0.1).filter((e) => e.name === 'hit').length;
    check(`${name}: szybkie kliknięcie`, unpaid === 100 && near(when(events, 'released'), windup, 0.011) && near(when(events, 'hit'), hitAt, 0.011) && during && !click.swing && click.stamina === 100 - cost && slow === 1,
      `cios po ${when(events, 'released').toFixed(2)} s, trafienie po ${when(events, 'hit').toFixed(2)} s, koniec po ${end} s, -${cost} staminy dopiero przy ciosie`);

    const hold = createFighter();
    run(hold, 1);
    hold.stamina = 60;
    hold.startWindup(heavy);
    const waiting = run(hold, 5, { holding: true }), kept = hold.winding && hold.stamina === 60 && hold.speedFactor === slowdown && near(swingClipTime(hold.swing), 0.35, 0.001);
    const after = run(hold, 0.2);
    check(`${name}: trzymanie`, waiting.length === 0 && kept && near(when(after, 'released'), 0.01, 0.011) && near(when(after, 'hit'), 0.09, 0.011) && near(hold.stamina, 60 - cost),
      `po 5 s miecz nadal w górze (0,35 s klipu), stamina stoi, ruch ${slowdown * 100}%, trafienie 0,09 s po puszczeniu`);

    const quick = swingClipTime({ heavy, phase: 'strike', time: 0.09 }), last = swingClipTime({ heavy, phase: 'strike', time: 0.36 });
    check(`${name}: animacja trafia w chwili trafienia`, near(quick, 0.47) && near(last, 0.85));

    const b = createFighter(), hit = b.takeHit(heavy, ...FRONT, 0), moved = pushed(b);
    check(`${name}: obrażenia i odrzut trafionego`, hit.damage === damage && b.health === 100 - damage && near(moved, push), `-${hit.damage} życia, ${moved.toFixed(2)} m`);

    const c = createFighter();
    run(c, 0.1, { block: true });
    const blocked = c.takeHit(heavy, ...FRONT, 0), still = pushed(c), a = createFighter();
    a.bounceOff(heavy, 0, -1);
    const bounced = pushed(a), locked = a.startWindup(false) === 'busy';
    run(a, 0.29);
    const stillLocked = a.startWindup(false) === 'busy';
    run(a, 0.02);
    check(`${name}: w tarczę`, blocked.blocked && c.health === 100 - shieldDamage && c.stamina === 100 - shieldCost && still === 0 && near(bounced, recoil) && locked && stillLocked && a.startWindup(false) === 'started',
      `blokujący -${100 - c.health} życia, -${100 - c.stamina} staminy i stoi, atakujący odlatuje ${bounced.toFixed(2)} m i 0,3 s nie atakuje`);

    const d = createFighter();
    let count = 0;
    while (!d.dead) { d.takeHit(heavy, ...FRONT, 0); count++; }
    check(`${name}: trafienia do śmierci`, count === kills && d.deaths === 1, String(count));

    const spec = attackOf(heavy), at = (degrees, distance, y = 0) => {
      const angle = (degrees * Math.PI) / 180;
      return aim({ x: 0, y: 0, z: 0 }, 0, { x: Math.sin(angle) * distance, y, z: Math.cos(angle) * distance }, spec.reach, spec.arc) !== null;
    };
    check(`${name}: zasięg, kąt i wysokość`, at(0, reach - 0.01) && !at(0, reach + 0.01) && at(arc / 2 - 1, 1) && at(1 - arc / 2, 1) && !at(arc / 2 + 1, 1) && !at(180, 1) && at(0, 1, 1.49) && at(0, 1, -1.49) && !at(0, 1, 1.5) && !at(0, 1, -1.5),
      `${reach} m, ${arc}°, różnica wysokości poniżej 1,5 m`);
  }

  const tired = createFighter();
  tired.stamina = 14;
  check('bez staminy zamach się nie zaczyna', tired.startWindup(false) === 'tired' && tired.stamina === 14 && !tired.swing);

  const cancelled = createFighter();
  cancelled.startWindup(true);
  run(cancelled, 0.6, { holding: true });
  const lowered = cancelled.cancelWindup(), nothing = run(cancelled, 1);
  const struck = createFighter();
  struck.startWindup(false);
  run(struck, 0.27);
  check('anulowanie tylko w zamachu', lowered && nothing.length === 0 && cancelled.stamina === 100 && struck.swing.phase === 'strike' && !struck.cancelWindup(), 'bez ciosu i bez kosztu, wyprowadzonego ciosu nie da się cofnąć');

  const jumper = createFighter(), jumped = jumper.startJump(), paid = jumper.stamina;
  run(jumper, 0.1, { block: true, grounded: false });
  const airBlock = jumper.blocking;
  const reserve = createFighter();
  reserve.stamina = 45;
  reserve.startWindup(true);
  const kept = reserve.startJump();
  jumper.stamina = 9;
  check('skok: koszt, bez bloku w powietrzu', jumped === 'started' && paid === 90 && !airBlock && kept === 'tired' && jumper.startJump() === 'tired', '10 staminy, w zamachu nie zabiera staminy na cios');

  const guard = (degrees) => {
    const f = createFighter(), angle = (degrees * Math.PI) / 180;
    run(f, 0.1, { block: true });
    return f.takeHit(false, -Math.sin(angle), -Math.cos(angle), 0).blocked;
  };
  check('blok tylko od przodu (140°)', guard(0) && guard(69) && guard(-69) && !guard(71) && !guard(-71) && !guard(180));

  const weak = createFighter();
  run(weak, 0.1, { block: true });
  weak.stamina = 11;
  const broken = weak.takeHit(false, ...FRONT, 0), stunned = weak.stunned && weak.speedFactor === 0 && weak.startWindup(false) === 'busy' && weak.startJump() === 'busy', flew = pushed(weak);
  run(weak, 0.88, { block: true });
  const dazed = weak.stunned;
  run(weak, 0.04, { block: true });
  check('przełamanie gardy', broken.broken && !broken.blocked && broken.damage === 15 && stunned && near(flew, 0.6) && dazed && !weak.stunned, 'pełne obrażenia, odrzut broniącego i 0,9 s ogłuszenia');

  const rest = createFighter();
  rest.startWindup(false);
  run(rest, 0.26);
  run(rest, 0.78);
  const waiting = rest.stamina;
  rest.stamina = 20;
  run(rest, 1.01);
  const fast = rest.stamina - 20;
  rest.stamina = 20;
  run(rest, 1, { block: true });
  const slow = rest.stamina - 20;
  check('odnawianie staminy', waiting === 85 && near(fast, 25, 0.3) && near(slow, 8, 0.1), `po 0,8 s: ${fast.toFixed(1)}/s, z blokiem ${slow.toFixed(1)}/s`);

  const hurt = createFighter();
  hurt.takeHit(true, ...FRONT, 0);
  run(hurt, 7.99);
  const before = hurt.health;
  run(hurt, 1.01);
  check('odnawianie życia', before === 65 && near(hurt.health, 70, 0.1), `po 8 s bez obrażeń: ${(hurt.health - before).toFixed(1)}/s`);

  const dead = createFighter();
  dead.startWindup(true);
  for (let i = 0; i < 3; i++) dead.takeHit(true, ...FRONT, 0);
  const dropped = !dead.swing, ignored = dead.takeHit(true, ...FRONT, 0), back = when(run(dead, 4.05), 'respawned');
  const shielded = dead.takeHit(true, ...FRONT, 0);
  run(dead, 1.94);
  const lastMoment = dead.takeHit(true, ...FRONT, 0);
  run(dead, 0.1);
  check('śmierć i odrodzenie', dropped && ignored === null && near(back, 4, 0.02) && shielded === null && lastMoment === null && dead.takeHit(false, ...FRONT, 0)?.damage === 15,
    `śmierć przerywa zamach, odrodzenie po ${back.toFixed(1)} s, potem 2 s nietykalności`);

  const good = { t: 'hit', weapon: 'sword', to: 'x', heavy: true, dx: 0, dz: 1 };
  const junk = [null, 1, 'hit', [], {}, { t: 'atak' }, { t: 'windup' }, { t: 'windup', heavy: 1 }, { t: 'strike', heavy: 'tak' }, { ...good, to: 5 }, { ...good, to: '' }, { ...good, heavy: 'tak' },
    { ...good, dx: NaN }, { ...good, dx: 50 }, { ...good, dz: 0 }, { ...good, weapon: 'laser' }, { ...good, weapon: 'toString' }, { ...good, weapon: undefined }, { t: 'hurt', by: 'x', dmg: 1e9, blocked: false, broken: false }, { t: 'hurt', by: 'x', dmg: 5 }, { t: 'death' }, { t: 'death', by: {} }];
  check('błędne zdarzenia z sieci są odrzucane', junk.every((e) => parseEvent(e) === null) && parseEvent(good) !== null, `${junk.length} rodzajów`);
}

await runTest(5230, async ({ browser, url, check, watch }) => {
  checkRules(check);

  // ---------- dwóch graczy ----------
  const context = await browser.newContext();
  async function open(ctx, name, color, room, enter = true) {
    const page = watch(await ctx.newPage());
    page.setDefaultTimeout(8000);
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto(`${url}?net=local`);
    await page.waitForFunction(() => window.__game, null, { timeout: 30000 });
    if (enter) await page.evaluate((p) => __game.enter(p), { name, color, room });
    return page;
  }
  const a = await open(context, 'Anna', 1, 'WALKA'), b = await open(context, 'Bruno', 3, 'WALKA');
  await a.waitForFunction(() => __game.remotes.positions().length === 1);
  await b.waitForFunction(() => __game.remotes.positions().length === 1);

  // Anna w (0, 0) patrzy w +Z, Bruno przed nią i patrzy na nią. Obaj w pełni sił.
  const reset = async ({ distance = 1.5, brunoYaw = Math.PI, brunoBlocks = false, brunoStamina = 100, annaStamina = 100 } = {}) => {
    for (const [page, z, yaw, stamina, block] of [[a, 0, 0, annaStamina, false], [b, distance, brunoYaw, brunoStamina, brunoBlocks]])
      await page.evaluate(([z, yaw, stamina, block]) => {
        const { player, session } = __game;
        session.settled = true;
        session.hitsTaken.clear();
        player.cancelAttack();
        player.blockHeld = block;
        player.fighter.health = 100;
        player.fighter.stamina = stamina;
        player.placeAt(0, z, yaw);
      }, [z, yaw, stamina, block]);
    await a.waitForTimeout(450);
    await Promise.all([steady(a), steady(b)]);
  };
  const look = (page) => page.evaluate(() => {
    const { player, remotes } = __game, f = player.fighter, [other] = remotes.positions();
    return { x: player.pos.x, z: player.pos.z, speed: Math.hypot(player.vel.x, player.vel.z), health: Math.round(f.health), stamina: Math.round(f.stamina), kills: f.kills, deaths: f.deaths, dead: f.dead, stunned: f.stunned, blocking: f.blocking, isProtected: f.protected, swing: f.swing, other, seen: remotes.latest(other?.id) };
  });
  const focus = async (page) => {
    await page.bringToFront();
    if (await page.evaluate(() => __game.ui.menuOpen)) await page.click('#resume');
    else if (!(await page.evaluate(() => document.pointerLockElement))) await page.mouse.click(640, 300);
    await page.waitForFunction(() => document.pointerLockElement?.id === 'game' && !__game.ui.menuOpen);
  };
  // Zapisuje na ekranie Bruna, co widać u Anny: fazy ciosu i wysokość nad ziemią.
  const film = (seconds) => b.evaluate((seconds) => new Promise((done) => {
    const phases = [], heights = [], begin = performance.now();
    const tick = () => {
      const now = performance.now(), [p] = __game.remotes.positions(), phase = p.swing?.phase ?? 'brak';
      if (phases.at(-1)?.phase !== phase) phases.push({ phase, at: (now - begin) / 1000 });
      heights.push({ at: (now - begin) / 1000, y: p.y - __game.world.heightAt(p.x, p.z) });
      if (now - begin < seconds * 1000) requestAnimationFrame(tick); else done({ phases, heights });
    };
    tick();
  }), seconds);
  const story = (phases) => phases.map((p) => `${{ windup: 'zamach', strike: 'cios', brak: 'nic' }[p.phase]} ${p.at.toFixed(2)} s`).join(', ');
  const order = (phases) => phases.map((p) => p.phase).join();

  await focus(a);

  // ---------- atak na przytrzymanie ----------
  await reset();
  let filming = film(1.1);
  await a.mouse.down({ button: 'left' });
  await a.mouse.up({ button: 'left' });
  let seen = await filming, anna = await look(a), bruno = await look(b);
  check('szybkie kliknięcie: cios wychodzi sam', bruno.health === 85 && order(seen.phases) === 'brak,windup,strike,brak', `Bruno ${bruno.health} życia, widzi: ${story(seen.phases)}`);
  await a.waitForTimeout(500);
  [anna, bruno] = [await look(a), await look(b)];
  check('odrzut trafionego na obu ekranach', near(bruno.z - 1.5, 0.6, 0.03) && near(anna.other.z, bruno.z, 0.03) && near(anna.z, 0) && anna.seen.hp === 85, `${(bruno.z - 1.5).toFixed(2)} m`);

  await reset({ annaStamina: 50 });
  filming = film(2.4);
  await a.mouse.down({ button: 'left' });
  await a.waitForTimeout(100);
  const atStart = (await look(a)).stamina;
  await a.waitForTimeout(1400);
  const holding = await look(a), held = await look(b);
  await a.screenshot({ path: `${shots}zamach-wlasny.png` });
  await b.screenshot({ path: `${shots}zamach-u-innych.png` });
  await a.mouse.up({ button: 'left' });
  await a.waitForTimeout(200);
  const afterHold = await look(a);
  seen = await filming;
  bruno = await look(b);
  check('długie trzymanie: miecz czeka w górze', holding.swing?.phase === 'windup' && atStart < 80 && holding.stamina === atStart && held.health === 100 && held.other.swing?.phase === 'windup', `po 1,5 s nadal zamach, stamina stoi na ${atStart}, Bruno to widzi`);
  check('puszczenie wyprowadza cios bez premii', bruno.health === 85 && afterHold.stamina === atStart - 15 && order(seen.phases) === 'brak,windup,strike,brak', `15 obrażeń, -15 staminy, Bruno widzi: ${story(seen.phases)}`);

  await reset({ distance: 14 });
  await a.keyboard.down('KeyW');
  await a.mouse.down({ button: 'left' });
  await a.waitForTimeout(800);
  const lightSpeed = (await look(a)).speed;
  await a.mouse.down({ button: 'right' }); // blok przerywa
  await a.mouse.up({ button: 'right' });
  await a.mouse.up({ button: 'left' });
  await a.keyboard.down('KeyE');
  await a.waitForTimeout(700);
  const heavySpeed = (await look(a)).speed;
  await a.keyboard.up('KeyW');
  await a.evaluate(() => __game.player.cancelAttack());
  await a.keyboard.up('KeyE');
  check('zamach zwalnia', near(lightSpeed, 2.2, 0.1) && near(heavySpeed, 2, 0.1), `lekki ${lightSpeed.toFixed(1)} m/s, mocny ${heavySpeed.toFixed(1)} m/s zamiast 5`);

  for (const [name, down, up] of [
    ['scroll', () => a.mouse.down({ button: 'middle' }), () => a.mouse.up({ button: 'middle' })],
    ['klawisz E', () => a.keyboard.down('KeyE'), () => a.keyboard.up('KeyE')],
  ]) {
    await reset();
    await reset(); // za pierwszym razem wracająca na start Anna może Bruna trochę przesunąć
    const from = (await look(b)).z;
    await down();
    await a.waitForTimeout(900);
    const waiting = (await look(b)).health;
    await up();
    await a.waitForTimeout(1100);
    bruno = await look(b);
    check(`${name}: mocny atak po puszczeniu`, waiting === 100 && bruno.health === 65 && near(from, 1.5, 0.15) && near(bruno.z - from, 1.4, 0.03), `35 obrażeń, odrzut ${(bruno.z - from).toFixed(2)} m z miejsca ${from.toFixed(2)}`);
  }

  // ---------- anulowanie ----------
  await reset();
  filming = film(1.6);
  await a.mouse.down({ button: 'left' });
  await a.waitForTimeout(700);
  await a.mouse.down({ button: 'right' });
  await a.waitForTimeout(300);
  const shielding = await look(a), seenShield = (await look(b)).seen.pose === 1;
  await a.mouse.up({ button: 'left' });
  await a.waitForTimeout(500);
  seen = await filming;
  await a.mouse.up({ button: 'right' });
  [anna, bruno] = [await look(a), await look(b)];
  check('blok anuluje zamach', shielding.blocking && !shielding.swing && seenShield && bruno.health === 100 && anna.stamina === 100 && order(seen.phases) === 'brak,windup,brak', `bez ciosu i kosztu, Bruno widzi: ${story(seen.phases)}`);

  const cancelBy = async (action) => {
    await reset();
    await a.mouse.down({ button: 'left' });
    await a.waitForTimeout(400);
    const started = (await look(a)).swing?.phase === 'windup';
    await action();
    await a.waitForTimeout(150);
    await a.mouse.up({ button: 'left' });
    await a.waitForTimeout(500);
    const [me, other] = [await look(a), await look(b)];
    return started && !me.swing && !other.other.swing && other.health === 100 && me.stamina === 100;
  };
  const byFocus = await cancelBy(() => a.evaluate(() => window.dispatchEvent(new Event('blur'))));
  const byMenu = await cancelBy(() => a.evaluate(() => document.exitPointerLock()));
  check('utrata fokusu i Esc anulują zamach', byFocus && byMenu);
  await a.waitForTimeout(1200); // przeglądarka chwilę po Esc nie pozwala złapać myszy
  await focus(a);

  // ---------- skok ----------
  await reset({ distance: 5 });
  filming = film(1.8);
  const jumping = a.evaluate(() => new Promise((done) => {
    const { player, world } = __game, begin = performance.now();
    let top = 0, jumps = 0, was = true;
    const tick = () => {
      top = Math.max(top, player.pos.y - world.heightAt(player.pos.x, player.pos.z));
      if (was && !player.grounded) jumps++;
      was = player.grounded;
      if (performance.now() - begin < 1700) requestAnimationFrame(tick); else done({ top, jumps, stamina: player.fighter.stamina });
    };
    tick();
  }));
  await a.keyboard.down('Space');
  for (let i = 0; i < 12; i++) { await a.waitForTimeout(100); await a.keyboard.down('Space'); } // system powtarza przytrzymany klawisz
  await a.keyboard.up('Space');
  const mine = await jumping;
  seen = await filming;
  const top = Math.max(...seen.heights.map((h) => h.y)), air = seen.heights.filter((h) => h.y > 0.02);
  let jerk = 0;
  for (let i = 1; i < seen.heights.length; i++) {
    const { at, y } = seen.heights[i], last = seen.heights[i - 1];
    if (at - last.at > 0.004) jerk = Math.max(jerk, Math.abs(y - last.y) / (at - last.at));
  }
  check('skok: wysokość i jeden na wciśnięcie', near(mine.top, 1.2, 0.03) && mine.jumps === 1, `${mine.top.toFixed(2)} m, przytrzymana spacja dała ${mine.jumps} skok`);
  check('skok widać u drugiego gracza, płynnie', near(top, 1.2, 0.06) && near(air.at(-1).at - air[0].at, 0.69, 0.08) && jerk < 10 && seen.heights.at(-1).y === 0, `${top.toFixed(2)} m, w powietrzu ${(air.at(-1).at - air[0].at).toFixed(2)} s, najszybciej ${jerk.toFixed(1)} m/s`);

  await reset();
  await a.mouse.down({ button: 'right' });
  await a.waitForTimeout(150);
  const guarded = (await look(a)).blocking;
  await a.keyboard.press('Space');
  await a.waitForTimeout(150);
  const airborne = await look(a);
  await a.waitForTimeout(700);
  const landed = (await look(a)).blocking;
  await a.mouse.up({ button: 'right' });
  check('w powietrzu nie ma bloku', guarded && !airborne.blocking && landed, 'opada przy skoku, wraca po lądowaniu');

  await reset();
  await a.keyboard.press('Space');
  await a.waitForTimeout(60);
  await a.mouse.down({ button: 'left' });
  await a.mouse.up({ button: 'left' });
  await a.waitForTimeout(300);
  await b.screenshot({ path: `${shots}cios-z-wyskoku.png` });
  await a.waitForTimeout(400);
  check('w powietrzu można atakować', (await look(b)).health === 85);

  const terrain = await a.evaluate(() => {
    const { player, world } = __game, hyp = Math.hypot;
    __game.paused = true;
    let wall = -9, tree = 0, landing = 0, jumps = 0, highest = 0;
    const leap = (x, z, yaw) => {
      player.fighter.stamina = 100;
      player.placeAt(x, z, yaw);
      player.keys.add('KeyW');
      for (let i = 0; i < 90; i++) {
        if (i % 45 === 5) player.jump();
        player.update(1 / 60);
        wall = Math.max(wall, __game.world.beyondLimit(player.pos.x, player.pos.z));
        for (const o of world.obstacles) if (o.kind !== 'rock') tree = Math.max(tree, o.radius + 0.4 - hyp(player.pos.x - o.x, player.pos.z - o.z));
        const ground = world.supportAt(player.pos.x, player.pos.z, player.pos.y).height; // także kamień pod stopami
        landing = Math.max(landing, player.grounded ? Math.abs(player.pos.y - ground) : ground - player.pos.y);
        highest = Math.max(highest, player.pos.y - ground);
      }
      player.keys.clear();
      jumps += 2;
    };
    for (let i = 0; i < 36; i++) { const angle = (i / 36) * Math.PI * 2; leap(Math.sin(angle) * 43.5, Math.cos(angle) * 43.5, angle); }
    for (const o of world.obstacles) for (let i = 0; i < 3; i++) { const angle = i * 2.1; leap(o.x - Math.sin(angle) * (o.radius + 2.2), o.z - Math.cos(angle) * (o.radius + 2.2), angle); }
    for (let i = 0; i < 60; i++) { const angle = i * 2.4, r = 12 + (i % 24); leap(Math.sin(angle) * r, Math.cos(angle) * r, i); }
    __game.paused = false;
    return { wall, tree, landing, jumps, highest };
  });
  check('skok nie przenosi za ścianę ani w drzewo', terrain.wall <= 0.001 && terrain.tree < 0.001, `${terrain.jumps} skoków, najdalej ${terrain.wall.toFixed(2)} m od granicy`);
  check('lądowanie na pagórkach', terrain.landing < 1e-6 && terrain.highest < 4, 'stopy zawsze na ziemi, nigdy pod nią');

  // ---------- odrzut ----------
  const exchange = async (heavy, options) => {
    await reset(options);
    await a.evaluate((heavy) => __game.player.attack(heavy), heavy);
    await a.waitForTimeout(heavy ? 720 : 470);
    const early = [await look(a), await look(b)], busy = await a.evaluate(() => { const r = __game.player.fighter.startWindup(false); __game.player.fighter.cancelWindup(); return r; });
    await a.waitForTimeout(900);
    return { early, busy, anna: await look(a), bruno: await look(b) };
  };
  for (const [name, heavy, recoil, health, stamina] of [['lekki', false, 0.8, 100, 88], ['mocny', true, 1.5, 90, 65]]) {
    const { early, busy, anna, bruno } = await exchange(heavy, { brunoBlocks: true });
    check(`${name} w tarczę: odlatuje atakujący`, near(-anna.z, recoil, 0.05) && near(bruno.z, 1.5, 0.01) && early[1].health === health && early[1].stamina === stamina && busy === 'busy',
      `Anna ${(-anna.z).toFixed(2)} m do tyłu i chwilę nie atakuje, Bruno stoi, ${health} życia, ${stamina} staminy`);
  }
  let fight = await exchange(true, { brunoBlocks: true, brunoStamina: 20 });
  check('przełamanie gardy: odlatuje broniący', fight.early[1].stunned && fight.early[1].health === 65 && fight.early[0].seen.pose === 2 && near(fight.bruno.z - 1.5, 1.4, 0.05) && near(fight.anna.z, 0, 0.01), `Bruno ${(fight.bruno.z - 1.5).toFixed(2)} m i ogłuszony, Anna stoi`);
  fight = await exchange(false, { brunoBlocks: true, brunoYaw: 0 });
  check('cios w plecy omija blok', fight.early[1].health === 85 && near(fight.anna.z, 0, 0.01));
  fight = await exchange(false, { distance: 2.3 });
  check('za daleko: pudło', fight.bruno.health === 100);

  const shoved = await b.evaluate(() => {
    const { player, world } = __game;
    __game.paused = true;
    let wall = -9, tree = 0;
    const settle = (o) => {
      for (let k = 0; k < 60; k++) {
        player.update(1 / 60);
        wall = Math.max(wall, __game.world.beyondLimit(player.pos.x, player.pos.z));
        if (o) tree = Math.max(tree, o.radius + 0.4 - Math.hypot(player.pos.x - o.x, player.pos.z - o.z));
      }
    };
    const both = [(dx, dz) => player.takeHit(true, dx, dz), (dx, dz) => player.bounceOff(true, dx, dz)];
    for (const push of both) {
      for (let i = 0; i < 24; i++) {
        const angle = (i / 24) * Math.PI * 2;
        player.fighter.health = 100;
        player.placeAt(Math.sin(angle) * 45.9, Math.cos(angle) * 45.9);
        push(Math.sin(angle), Math.cos(angle));
        settle();
      }
      for (const o of world.obstacles) {
        player.fighter.health = 100;
        player.placeAt(o.x + o.radius + 0.6, o.z);
        push(-1, 0);
        settle(o);
      }
    }
    player.fighter.health = 100;
    __game.paused = false;
    return { wall, tree };
  });
  check('żaden odrzut nie wpycha za ścianę ani w drzewo', shoved.wall <= 0.001 && shoved.tree < 0.001, `trafiony i odbity, najdalej ${shoved.wall.toFixed(2)} m od granicy`);

  const prevented = await a.evaluate(() => {
    const fire = (type, button) => !document.querySelector('#game').dispatchEvent(new MouseEvent(type, { button, bubbles: true, cancelable: true }));
    return [fire('contextmenu', 2), fire('mousedown', 1), fire('auxclick', 1)];
  });
  await a.evaluate(() => { document.dispatchEvent(new MouseEvent('mouseup', { button: 1 })); __game.player.cancelAttack(); });
  check('menu przeglądarki i autoprzewijanie zablokowane', prevented.every(Boolean));

  // ---------- śmierć, wynik, odrodzenie ----------
  await reset();
  await b.evaluate(() => { __game.player.fighter.health = 10; });
  await a.evaluate(() => __game.player.attack(false));
  await a.waitForTimeout(700);
  [anna, bruno] = [await look(a), await look(b)];
  check('śmierć', bruno.dead && bruno.deaths === 1 && anna.kills === 1 && anna.other.dead, `Anna ${anna.kills} zabójstwo, Bruno ${bruno.deaths} śmierć`);
  // Symulacje powyżej zatrzymują stronę Bruna na kilka sekund, więc najpierw czekamy na świeży ping.
  await a.waitForFunction(() => __game.session.pings.size === 1, null, { timeout: 6000 }).catch(() => {});
  await a.keyboard.down('Tab');
  await a.waitForTimeout(150);
  const table = (await a.innerText('#scores')).replace(/\s+/g, ' ');
  await a.keyboard.up('Tab');
  await a.waitForSelector('#scores', { state: 'hidden', timeout: 1000 }).catch(() => {});
  check('Tab pokazuje graczy, a po puszczeniu znika', /Gracze \[Tab\] Online: 2 \/ 8 Gracz Ping Anna \[TY\]/i.test(table) && table.includes('Bruno') && await a.isHidden('#scores'), table);
  check('ping: kreska przy sobie, ms przy innych', /Anna \[TY\] –/i.test(table) && /Bruno \d+ ms/.test(table), table);
  await a.evaluate(() => { __game.session.realPing = __game.session.net.ping; __game.session.net.ping = () => new Promise(() => {}); });
  await a.keyboard.down('Tab');
  const silent = await a.waitForFunction(() => /Bruno\s+\?/.test(document.querySelector('#scores').innerText), null, { timeout: 5000 }).then(() => true, () => false);
  await a.evaluate(() => { __game.session.net.ping = __game.session.realPing; });
  const again = await a.waitForFunction(() => /Bruno\s+\d+ ms/.test(document.querySelector('#scores').innerText), null, { timeout: 3000 }).then(() => true, () => false);
  await a.keyboard.up('Tab');
  check('bez odpowiedzi jest „?”, a potem ping wraca', silent && again);
  check('komunikat o śmierci', (await b.innerText('#death')).includes('Zabija Cię: Anna'), (await b.innerText('#death')).replace(/\s+/g, ' '));
  await b.waitForFunction(() => !__game.player.fighter.dead, null, { timeout: 5000 });
  await b.waitForTimeout(250);
  [anna, bruno] = [await look(a), await look(b)];
  const far = Math.hypot(bruno.x - anna.x, bruno.z - anna.z);
  check('odrodzenie na brzegu z dala od innych', bruno.health === 100 && bruno.isProtected && far > 35 && anna.seen.isProtected, `${far.toFixed(0)} m od Anny, nietykalny`);
  await a.evaluate(() => { const [o] = __game.remotes.positions(); __game.player.placeAt(o.x, o.z - 1.5, 0); __game.player.fighter.stamina = 100; __game.player.attack(false); });
  await a.waitForTimeout(550);
  check('nietykalnego nie da się zranić', (await look(b)).health === 100);
  await b.waitForFunction(() => !__game.player.fighter.protected);

  // ---------- oszustwa ----------
  await reset();
  const cheats = await b.evaluate(async () => {
    const { handleEvent, session, remotes, player } = __game, [other] = remotes.positions(), hit = { t: 'hit', weapon: 'sword', to: session.selfId, heavy: true, dx: 0, dz: 1 };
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
    session.hitsGiven.clear();
    player.placeAt(0, 20);
    player.fighter.pushStep(10); // resztka odrzutu po poprzednich ciosach
    const bounce = { t: 'hurt', by: session.selfId, dmg: 0, blocked: true, broken: false };
    handleEvent(other.id, bounce);
    results.fakeBounce = Math.hypot(...Object.values(player.fighter.pushStep(1)));
    session.hitsGiven.set(other.id, { at: performance.now(), heavy: false, bounced: false });
    for (let i = 0; i < 10; i++) handleEvent(other.id, bounce);
    results.bounce = Math.hypot(...Object.values(player.fighter.pushStep(10)));
    return results;
  });
  check('niemożliwe ciosy są odrzucane', cheats.other === 100 && cheats.unknown === 100 && cheats.spam === 65 && cheats.far === 65 && cheats.kills === 0,
    'nie do nas, od nieznanego, 20 naraz, z drugiego końca wyspy, zabójstwo bez trafienia');
  check('fałszywy blok nie odrzuca', near(cheats.fakeBounce, 0, 1e-6) && near(cheats.bounce, 0.8), 'bez naszego trafienia nic, a 10 powtórek daje jeden odrzut');

  // ---------- otwarte menu, ukryta karta, dołączenie w trakcie zamachu ----------
  const late = await open(context, 'Celina', 4, 'WALKA', false); // nowa karta zabiera Annie fokus, więc najpierw karta, potem zamach
  await reset();
  await a.evaluate(() => __game.player.pressAttack('test', true));
  await a.waitForTimeout(300);
  await late.evaluate(() => __game.enter({ name: 'Celina', color: 4, room: 'WALKA' }));
  await late.waitForFunction(() => __game.remotes.positions().length === 2);
  await late.waitForTimeout(700);
  const sees = await late.evaluate(() => __game.remotes.positions().filter((p) => p.swing?.phase === 'windup' && p.swing.heavy).length);
  await late.close();
  await a.bringToFront(); // inaczej przeglądarka zwalnia kartę Anny i cios wychodzi z opóźnieniem
  await a.waitForFunction(() => __game.remotes.positions().length === 1);
  await a.evaluate(() => __game.player.cancelAttack());
  check('kto dołączy później, też widzi trzymany zamach', sees === 1);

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
  check('ukryta karta: śmierć i odrodzenie też działają', hiddenDead && !hiddenBack.dead && hiddenBack.health === 100, `po ciosie martwy: ${hiddenDead}, po 4 s martwy: ${hiddenBack.dead}, życie ${hiddenBack.health}`);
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
        const angle = t * 0.9 + (i / 7) * Math.PI * 2, r = 3.4, id = `p${i}`, jump = (t + i * 0.4) % 2;
        const lift = i % 2 && jump < 0.69 ? 6.93 * jump - 10 * jump * jump : 0;
        remotes.receive(id, [Math.sin(angle) * r, Math.cos(angle) * r, angle + Math.PI / 2, Math.cos(angle) * r * 0.9, -Math.sin(angle) * r * 0.9, i === 6 ? 1 : 0, 20 + ((n + i * 13) % 80), 100, i, 1, Math.max(0, lift), 0, 0]);
        if ((n + i * 4) % 24 === 0) handleEvent(id, { t: 'windup', heavy: i % 2 === 0 });
        if ((n + i * 4) % 24 === 8) handleEvent(id, { t: 'strike', heavy: i % 2 === 0 });
        if ((n + i * 5) % 23 === 0) handleEvent(id, { t: 'hurt', by: 'x', dmg: 15, blocked: i % 3 === 0, broken: false });
      }
    }, 50);
    setTimeout(() => {
      let frames = 0; const begin = performance.now();
      const tick = () => (++frames < 200 ? requestAnimationFrame(tick)
        : done({ players: remotes.positions().length, fps: frames / ((performance.now() - begin) / 1000), calls: renderer.info.render.calls }));
      requestAnimationFrame(tick);
    }, 1500);
  }));
  await busy.screenshot({ path: `${shots}walka-osmiu.png` });
  check('płynność przy 8 walczących', speed.players === 7 && speed.fps > 55, `${speed.fps.toFixed(0)} FPS, ${speed.calls} wywołań`);
});
