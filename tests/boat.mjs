// Sprawdza łódź i pływanie: wiatr i biegi, zderzenia, chodzenie po pokładzie w rejsie, przejmowanie steru między graczami, wodę i utonięcie.
// Uruchomienie: npm test. Zrzuty ekranu trafiają do tests/shots.
import { BOAT, ISLANDS, SWIM, WALL, WIND } from '../src/config.js';
import { sail, sailPower, parseBoat, windAt } from '../src/sailing.js';
import { runTest, shots } from './helpers.mjs';

await runTest(5330, async ({ browser, url, check, watch }) => {
  // ---------- zasady ----------
  let fastest = 0, spread = new Set();
  for (let t = 0; t < 7000; t++) { const a = windAt(t), b = windAt(t + 1); fastest = Math.max(fastest, Math.abs(Math.atan2(Math.sin(b - a), Math.cos(b - a)))); spread.add(Math.round(a / (Math.PI / 4)) & 7); }
  check('wiatr zmienia się powoli i wieje w każdą stronę', fastest < 0.035 && spread.size === 8, `najszybciej ${((fastest * 180) / Math.PI).toFixed(1)}° na sekundę`);
  check('żagiel: najlepiej z wiatrem, z boku słabiej, pod wiatr wcale', sailPower(0) === 1 && Math.abs(sailPower(Math.PI / 2) - WIND.side) < 1e-6 && sailPower(Math.PI) === 0 && sailPower(WIND.deadAngle) < 1e-6 && sailPower(2) > 0);

  const empty = { boxes: [], circles: [] }, middle = { x: 89, z: 12.5 }, far = { x: middle.x, z: middle.z + 60 }; // otwarte morze między małymi wyspami
  const make = (more) => ({ ...far, yaw: 0, vx: 0, vz: 0, turn: 0, rudder: 0, gear: 0, ...more }), speedOf = (b) => Math.hypot(b.vx, b.vz);
  const run = (boat, seconds, steering = 0, wind = boat.yaw) => { for (let t = 0; t < seconds; t += 1 / 60) sail(boat, steering, wind, 1 / 60, empty); return boat; };
  const speeds = [-1, 1, 2, 3].map((gear) => speedOf(run(make({ gear, yaw: Math.PI / 2, x: middle.x - 60 }), 14))), against = speedOf(run(make({ gear: 3 }), 12, 0, Math.PI));
  check('każdy bieg jest szybszy, a pod wiatr działają tylko wiosła', speeds[0] > 1.4 && speeds[1] > speeds[0] && speeds[2] > speeds[1] * 1.5 && speeds[3] > speeds[2] * 1.4 && against < 0.01, `${speeds.map((v) => v.toFixed(1)).join(', ')} m/s`);
  const start = make({ gear: 3 }), early = speedOf(run(start, 0.5));
  run(start, 7);
  const full = speedOf(start);
  start.gear = 0;
  const glide = speedOf(run(start, 1.5));
  check('łódź ma bezwładność', early < full * 0.3 && glide > full * 0.5 && speedOf(run(start, 20)) < 0.05, `po 0,5 s ${early.toFixed(1)}, pełna ${full.toFixed(1)}, 1,5 s po zwinięciu żagla ${glide.toFixed(1)} m/s`);
  const turning = make({ gear: 3, vz: 7 });
  let jerk = 0, last = 0;
  for (let i = 0; i < 180; i++) { sail(turning, i < 90 ? 1 : 0, 0, 1 / 60, empty); jerk = Math.max(jerk, Math.abs(turning.turn - last)); last = turning.turn; }
  check('skręca płynnie w lewo na A', turning.yaw > 0.3 && jerk < 0.02 && turning.turn < 0.25, `${((turning.yaw * 180) / Math.PI).toFixed(0)}° w 3 s`);
  const good = { term: 3, steered: true, x: 60, z: 10, yaw: 1, vx: 1, vz: 1, turn: 0, rudder: 0, gear: 2 };
  const wrong = [null, 7, {}, { ...good, x: NaN }, { ...good, x: 9999 }, { ...good, vx: 90 }, { ...good, gear: 9 }, { ...good, gear: 1.5 }, { ...good, term: -1 }, { ...good, steered: 1 }, { ...good, rudder: 4 }, { ...good, yaw: '1' }];
  check('błędny stan łodzi z sieci jest odrzucany', parseBoat(good) && wrong.every((w) => parseBoat(w) === null));

  // ---------- gra ----------
  const context = await browser.newContext();
  const open = async (name, color) => {
    const page = watch(await context.newPage());
    page.setDefaultTimeout(8000);
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto(`${url}?net=local`);
    await page.waitForFunction(() => window.__game, null, { timeout: 30000 });
    await page.evaluate((p) => { __game.enter({ ...p, room: 'LODZ' }); __game.session.settled = true; }, { name, color });
    await page.waitForFunction(() => __game.session.selfId);
    await page.evaluate(() => {
      window.steps = (seconds, each) => { for (let t = 0; t < seconds; t += 1 / 60) { each?.(t); __game.step(1 / 60); } };
      // Stawia gracza na łodzi w miejscu liczonym względem niej.
      window.board = (x, z) => { const { player, boat } = __game, at = boat.toWorld(x, z); player.placeAt(0, 0, 0); player.pos.set(at.x, boat.heightOf(x, 0.3, z), at.z); player.update(1 / 60); };
    });
    return page;
  };
  const a = await open('Anna', 1);

  const crash = await a.evaluate(async ({ WALL, ISLANDS }) => {
    const { sail, OUTLINE } = await import('/src/sailing.js'), { world } = __game, out = { runs: 0, ground: -9, wall: -9, pier: 9, hits: 0, stuck: 0 };
    const pier = world.solids.boxes.find((b) => b.surface === 'wood' && b.halfZ > 3), dock = { boxes: [pier], circles: world.solids.circles.filter((c) => c.full) };
    let seed = 5;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 70; i++) {
      const goal = [ISLANDS[0], ISLANDS[1], pier, { x: WALL.x + Math.cos(i) * (WALL.radius + 5), z: WALL.z + Math.sin(i) * (WALL.radius + 5) }][i % 4], angle = random() * 6.3;
      const from = [62, 95, 14, 62][i % 4], boat = { x: goal.x + Math.cos(angle) * from, z: goal.z + Math.sin(angle) * from, vx: 0, vz: 0, turn: 0, rudder: 0, gear: 3 };
      if (i % 4 === 3) [boat.x, boat.z] = [WALL.x + Math.cos(i) * (WALL.radius - 40), WALL.z + Math.sin(i) * (WALL.radius - 40)];
      if (world.shoreDistance(boat.x, boat.z) > -10) continue;
      out.runs++;
      boat.yaw = Math.atan2(goal.x - boat.x, goal.z - boat.z);
      for (let t = 0; t < 16; t += 1 / 30) {
        sail(boat, Math.sin(t * 0.7 + i) * 0.5, boat.yaw, 1 / 30, dock);
        if (t > 14 && Math.hypot(boat.vx, boat.vz) < 4) out.hits++;
        for (const { z, radius } of OUTLINE) {
          const x = boat.x + z * Math.sin(boat.yaw), y = boat.z + z * Math.cos(boat.yaw), lx = Math.abs((x - pier.x) * pier.cos - (y - pier.z) * pier.sin), lz = Math.abs((x - pier.x) * pier.sin + (y - pier.z) * pier.cos);
          out.ground = Math.max(out.ground, world.heightAt(x, y));
          out.wall = Math.max(out.wall, Math.hypot(x - WALL.x, y - WALL.z) + radius - WALL.radius);
          out.pier = Math.min(out.pier, Math.hypot(Math.max(0, lx - pier.halfX), Math.max(0, lz - pier.halfZ)) - radius);
        }
      }
      // Z brzegu da się odpłynąć na wiosłach do tyłu.
      const { x, z } = boat;
      boat.gear = -1;
      for (let t = 0; t < 10; t += 1 / 30) sail(boat, 0, 0, 1 / 30, dock);
      if (Math.hypot(boat.x - x, boat.z - z) < 1 && i % 4 !== 3) out.stuck++;
    }
    return out;
  }, { WALL, ISLANDS });
  check('łódź nie wpływa na wyspy, w pomost ani za granicę', crash.ground < -0.4 && crash.wall < 0.05 && crash.pier > -0.05 && crash.hits > 20 && crash.stuck === 0,
    `${crash.runs} rejsów na wprost, pod kadłubem co najmniej ${(-crash.ground).toFixed(2)} m wody, do pomostu ${crash.pier.toFixed(2)} m`);

  // ---------- pokład ----------
  const walkOn = await a.evaluate(() => {
    const { player } = __game, at = Math.PI / 8;
    __game.paused = true;
    player.placeAt(0, 0, Math.PI / 2 - at);
    player.pos.set(Math.cos(at) * 43, 0.8, Math.sin(at) * 43);
    player.keys.add('KeyW');
    steps(2);
    player.keys.clear();
    steps(0.2);
    return { aboard: player.aboard, surface: __game.world.surfaceAt(player.pos.x, player.pos.z, player.pos.y), moorings: true };
  });
  check('z pomostu wchodzi się na łódź bez skoku', walkOn.aboard && walkOn.surface === 'wood');

  const deck = await a.evaluate(() => {
    const { player, boat } = __game, out = { frames: 0, off: 0, wide: 0, long: 0, feet: 0, distance: 0, turned: 0, mast: 9 };
    Object.assign(boat.state, { x: 80, z: 70, yaw: 1.2 });
    board(0, 1);
    boat.takeHelm();
    let seed = 3;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647, keys = ['KeyW', 'KeyA', 'KeyS', 'KeyD'];
    let { x, z, yaw } = boat.state;
    steps(60, (t) => {
      const i = Math.round(t * 60);
      if (i === 0) for (let g = 0; g < 3; g++) boat.shiftGear(1);
      boat.state.turn = 0.45 * Math.sin(t * 0.5) + 0.12; // ostre skręty w obie strony
      if (i % 40 === 0) { player.keys.clear(); player.keys.add(keys[Math.floor(random() * 4)]); if (random() < 0.5) player.keys.add(keys[Math.floor(random() * 4)]); }
      if (i % 200 === 100) { player.fighter.stamina = 100; player.roll(); }
      if (i > 2) {
        const local = boat.toLocal(player.pos.x, player.pos.z);
        out.frames++;
        if (!player.aboard) out.off++;
        out.wide = Math.max(out.wide, Math.abs(local.x));
        out.long = Math.max(out.long, Math.abs(local.z));
        out.mast = Math.min(out.mast, Math.hypot(local.x, local.z));
        out.feet = Math.max(out.feet, Math.abs(player.pos.y - boat.heightOf(local.x, 0.24, local.z)));
      }
      out.distance += Math.hypot(boat.state.x - x, boat.state.z - z);
      out.turned += Math.abs(Math.atan2(Math.sin(boat.state.yaw - yaw), Math.cos(boat.state.yaw - yaw)));
      ({ x, z, yaw } = boat.state);
    });
    player.keys.clear();
    out.shore = -__game.world.shoreDistance(boat.state.x, boat.state.z);
    Object.assign(boat.state, { x: 80, z: 70, vx: 0, vz: 0, gear: 2 }); // na środek morza, a pasażer razem z łodzią
    // Stojący pasażer nie zjeżdża z miejsca, a kamera obraca się z łodzią.
    steps(0.5);
    const before = boat.toLocal(player.pos.x, player.pos.z), view = player.view.yaw - boat.state.yaw;
    steps(4, () => { boat.state.turn = 0.4; });
    const after = boat.toLocal(player.pos.x, player.pos.z);
    out.drift = Math.hypot(after.x - before.x, after.z - before.z);
    out.view = Math.abs(Math.sin((player.view.yaw - boat.state.yaw - view) / 2));
    // Skok w rejsie: ląduje na tym samym miejscu pokładu.
    player.fighter.stamina = 100;
    player.jump();
    steps(1);
    const landed = boat.toLocal(player.pos.x, player.pos.z);
    out.jump = player.aboard ? Math.hypot(landed.x - after.x, landed.z - after.z) : 9;
    // Przez burtę da się wyskoczyć do wody.
    board(0.8, 0.6);
    player.view.yaw = boat.state.yaw + Math.PI / 2;
    player.fighter.stamina = 100;
    player.keys.add('KeyW');
    player.jump();
    steps(1.5);
    player.keys.clear();
    out.over = player.swimming && !player.aboard;
    out.overAt = [player.swimming, player.aboard, player.pos.y.toFixed(2), JSON.stringify(boat.toLocal(player.pos.x, player.pos.z))].join(' ');
    Object.assign(boat.state, { x: 80, z: 70, vx: 0, vz: 0, turn: 0 });
    boat.dropHelm();
    return out;
  });
  check('po pokładzie chodzi się w rejsie i nikt nie wypada ani nie zapada się w deski', deck.off === 0 && deck.wide < 1.05 && deck.long < 3.75 && deck.feet < 0.02 && deck.mast > 0.35 && deck.distance > 120,
    `${deck.frames} klatek, rejs ${deck.distance.toFixed(0)} m i ${((deck.turned * 180) / Math.PI).toFixed(0)}° skrętów, stopy najdalej ${(deck.feet * 100).toFixed(1)} cm od desek, poza łodzią ${deck.off}, zasięg ${deck.wide.toFixed(2)} i ${deck.long.toFixed(2)} m, maszt ${deck.mast.toFixed(2)} m`);
  check('pasażer płynie, obraca się i skacze razem z łodzią', deck.drift < 0.01 && deck.view < 0.001 && deck.jump < 0.05, `przesunięcie ${(deck.drift * 100).toFixed(1)} cm, po skoku ${(deck.jump * 100).toFixed(1)} cm`);
  check('przez burtę da się wyskoczyć do wody', deck.over, deck.overAt);

  const arrow = await a.evaluate(() => {
    steps(1); // łódź przestawiona wyżej układa się na fali
    const { boat, arrows } = __game, side = boat.toWorld(6, 0), aim = boat.toWorld(0, 0), dx = aim.x - side.x, dz = aim.z - side.z, d = Math.hypot(dx, dz);
    arrows.spawn({ key: 'test', x: side.x, y: boat.heightOf(1.2, 0.6, 0), z: side.z, vx: (dx / d) * 45, vy: 0, vz: (dz / d) * 45 });
    steps(0.3);
    const it = arrows.list.find((o) => o.key === 'test'), before = it && boat.root.worldToLocal(it.pos.clone());
    boat.state.x += 3; boat.state.yaw += 0.7;
    steps(0.1);
    const after = it && boat.root.worldToLocal(it.pos.clone());
    return { stuck: Boolean(it?.stuck), x: before?.x, moved: it ? after.distanceTo(before) : 9 };
  });
  check('strzała wbita w burtę płynie z łodzią', arrow.stuck && Math.abs(Math.abs(arrow.x) - 1.25) < 0.25 && arrow.moved < 0.02, `${arrow.x?.toFixed(2)} m od środka łodzi`);

  // ---------- pływanie ----------
  const water = await a.evaluate(({ SWIM, ISLANDS }) => {
    const { player, world, seaClock, viking } = __game, { fighter } = player, out = {};
    player.placeAt(80, -40, 0);
    fighter.health = fighter.stamina = 100;
    steps(1);
    out.floats = player.swimming && Math.abs(player.pos.y + SWIM.depth - world.waveHeight(player.pos.x, player.pos.z, seaClock.time)) < 0.01;
    out.head = -9;
    fighter.stamina = 100;
    player.keys.add('KeyW');
    steps(5, (t) => { if (t > 0.5) { viking.root.updateMatrixWorld(true); const { x, y, z } = viking.bones[9].localToWorld(viking.root.position.clone().set(0, 0.12, 0)); out.head = Math.max(out.head, world.waveHeight(x, z, seaClock.time) - y); } });
    out.speed = Math.hypot(player.vel.x, player.vel.z);
    out.used = 100 - fighter.stamina;
    player.pressAttack(0, false); player.jump(); player.roll(); player.blockHeld = true;
    steps(0.2);
    out.calm = !fighter.swing && !fighter.blocking && fighter.roll === null && player.swimming;
    player.blockHeld = false; player.releaseAttack(0);
    out.weapon = viking.root.getObjectByName('Sword').visible || viking.root.getObjectByName('Shield').visible;
    // Na plażę drugiej wyspy i z powrotem do wody.
    const other = ISLANDS[1];
    player.placeAt(other.x - 36, other.z + 4, Math.PI / 2);
    fighter.stamina = 100;
    steps(0.1);
    let steepest = 0, last = player.pos.y;
    steps(9, () => { steepest = Math.max(steepest, Math.abs(player.pos.y - last)); last = player.pos.y; });
    out.beach = !player.swimming && player.pos.y > 0.3; out.steepest = steepest;
    player.view.yaw += Math.PI;
    steps(8);
    out.back = player.swimming;
    // Utonięcie
    player.keys.clear();
    fighter.stamina = 0.5; fighter.health = 20;
    const { deaths } = fighter;
    let time = 0;
    steps(8, () => { if (!fighter.dead) time += 1 / 60; });
    out.time = time; out.dead = fighter.dead && fighter.deaths === deaths + 1;
    out.screen = document.querySelector('#death-by').textContent;
    steps(3);
    out.alive = !fighter.dead && !player.swimming && world.shoreDistance(player.pos.x, player.pos.z) > 1;
    return out;
  }, { SWIM, ISLANDS });
  check('na głębokiej wodzie postać pływa z głową nad falą', water.floats && water.head < -0.03 && Math.abs(water.speed - SWIM.speed) < 0.05, `${water.speed.toFixed(1)} m/s, głowa co najmniej ${(-water.head * 100).toFixed(0)} cm nad wodą`);
  check('pływanie zużywa staminę, a w wodzie nie ma ataku, bloku, skoku ani broni', Math.abs(water.used - 5 * SWIM.staminaMoving) < 1.5 && water.calm && !water.weapon, `${water.used.toFixed(0)} staminy w 5 s`);
  check('z wody wychodzi się na plażę i wraca do wody', water.beach && water.back && water.steepest < 0.12, `największy próg ${(water.steepest * 100).toFixed(0)} cm`);
  check('bez staminy powoli ubywa życia, a utopiony wraca na brzeg', Math.abs(water.time - 0.25 - 20 / SWIM.drown) < 0.4 && water.dead && water.screen === 'Toniesz' && water.alive, `20 życia w ${water.time.toFixed(1)} s`);

  // Do obu plaż drugiej wyspy da się przybić, zejść na ląd i wrócić na pokład.
  const landing = await a.evaluate(async ({ ISLANDS }) => {
    const { sail } = await import('/src/sailing.js'), { player, boat, world } = __game, home = { ...boat.state }, out = [], [, far] = ISLANDS;
    for (const [i, b] of far.beaches.entries()) {
      const side = i ? 1 : -1, x = far.x + b.x, z = far.z + b.z; // pierwsza plaża od zachodu, druga od wschodu
      Object.assign(boat.state, { x: x + side * 45, z, yaw: (-side * Math.PI) / 2, vx: 0, vz: 0, turn: 0, rudder: 0, gear: 1 });
      for (let t = 0; t < 40; t += 1 / 60) sail(boat.state, 0, 0, 1 / 60, { boxes: [], circles: [] });
      boat.state.gear = 0;
      const shore = -world.shoreDistance(boat.state.x, boat.state.z);
      steps(1);
      board(0.6, 0.9); // skok przez burtę, potem prosto na brzeg
      player.view.yaw = boat.state.yaw + 0.9;
      player.fighter.stamina = 100;
      player.keys.add('KeyW');
      let dry = 0;
      steps(9, (t) => { if (player.aboard && player.grounded) player.jump(); if (!player.aboard) player.view.yaw = boat.state.yaw; if (!player.aboard && !player.swimming && world.shoreDistance(player.pos.x, player.pos.z) > 1.5) dry = Math.max(dry, player.pos.y); });
      player.keys.clear();
      out.push({ shore, dry, still: Math.hypot(boat.state.vx, boat.state.vz) });
      const near = boat.toWorld(1.9, 0);
      player.placeAt(near.x, near.z, 0);
      steps(0.2);
      if (player.boatAction() === 'climb') { player.useBoat(); steps(1); }
      out.at(-1).back = player.aboard;
    }
    Object.assign(boat.state, home, { vx: 0, vz: 0, turn: 0, gear: 0 });
    player.fighter.health = player.fighter.stamina = 100;
    return out;
  }, { ISLANDS });
  check('na dwie plaże drugiej wyspy da się przypłynąć, zejść i wrócić na łódź', landing.length >= 2 && landing.every((l) => l.shore < 11 && l.dry > 0.2 && l.still < 0.3 && l.back), JSON.stringify(landing.map((l) => ({ ...l, shore: +l.shore.toFixed(1), dry: +l.dry.toFixed(2), still: +l.still.toFixed(2) }))));

  const climb = await a.evaluate(() => {
    const { player, boat } = __game, out = { ways: 0, bad: 0, from: 0 };
    for (let z = -5.5; z <= 5.5; z += 0.5) for (const side of [-1, 1]) {
      const at = boat.toWorld(side * 1.7, z);
      player.placeAt(at.x, at.z, 0);
      steps(0.3);
      if (player.boatAction() !== 'climb') continue;
      out.ways++;
      player.useBoat();
      steps(0.8);
      const local = boat.toLocal(player.pos.x, player.pos.z);
      if (!player.aboard || player.climbing || Math.abs(local.x) > 1.05 || Math.abs(player.pos.y - boat.heightOf(local.x, 0.24, local.z)) > 0.02) out.bad++;
    }
    const near = boat.toWorld(4.5, 0);
    player.placeAt(near.x, near.z, 0);
    steps(0.2);
    out.far = player.boatAction();
    return out;
  });
  check('z wody wchodzi się na łódź klawiszem F z każdej strony', climb.ways > 30 && climb.bad === 0 && climb.far === null, `${climb.ways} miejsc, nieudanych ${climb.bad}`);

  // ---------- trzech graczy ----------
  await a.evaluate(() => { Object.assign(__game.boat.state, { x: 95, z: 82, yaw: 2 }); __game.paused = false; });
  const b = await open('Bruno', 3);
  await b.evaluate(() => { __game.paused = false; });
  const same = (page) => page.evaluate(() => { const { x, z, yaw, gear } = __game.boat.state; return { x, z, yaw, gear, owner: __game.boat.owner, helmsman: __game.boat.helmsman, me: __game.session.selfId, mine: __game.boat.mine }; });
  const apart = async (p, q) => { const [m, n] = await Promise.all([same(p), same(q)]); return { gap: Math.hypot(m.x - n.x, m.z - n.z), agree: m.owner === n.owner && m.owner !== null, m, n }; };
  await b.waitForFunction(() => __game.boat.owner !== null);
  await b.waitForTimeout(500);
  const late = await apart(a, b);
  check('dołączający widzi łódź tam, gdzie jest', late.gap < 0.05 && late.agree && late.m.mine && Math.hypot(late.n.x - 95, late.n.z - 82) < 0.1, `różnica ${(late.gap * 100).toFixed(0)} cm`);

  // Anna steruje, Bruno stoi na pokładzie.
  await a.evaluate(() => { Object.assign(__game.boat.state, { x: 85, z: 60, yaw: 0.5, vx: 0, vz: 0, turn: 0 }); });
  await b.waitForFunction(() => Math.hypot(__game.boat.state.x - 85, __game.boat.state.z - 60) < 0.1);
  await b.evaluate(() => { board(0.5, 0.8); });
  await a.bringToFront();
  await a.evaluate(() => { board(0, -2.6); __game.ui.hideMenu(); __game.player.setActive(true); });
  await a.waitForTimeout(100);
  const prompt = await a.textContent('#prompt');
  await a.keyboard.press('KeyF');
  await a.waitForFunction(() => __game.player.steering);
  const panel = await a.evaluate(() => ({ shown: !document.querySelector('#boat').hidden, gear: document.querySelector('#gears [data-on]')?.textContent, gears: document.querySelectorAll('#gears li').length, wind: document.querySelector('#wind-text').textContent }));
  check('F chwyta ster, a na ekranie widać wiatr i bieg', prompt === 'F: chwyć ster' && panel.shown && panel.gear === 'Stop' && panel.gears === 5 && panel.wind.length > 0, JSON.stringify(panel));
  await a.keyboard.press('KeyW');
  await a.keyboard.press('KeyW');
  await a.keyboard.press('KeyW');
  await b.waitForFunction(() => __game.boat.state.gear === 3);
  // Wiatr może być przeciwny, więc wspólny czas zostaje, a łódź obracamy z wiatrem.
  await a.evaluate(async () => { const { windAt } = await import('/src/sailing.js'); __game.boat.state.yaw = windAt(__game.seaClock.time); });
  await a.waitForTimeout(3500);
  await a.keyboard.down('KeyA');
  await a.waitForTimeout(700);
  await a.keyboard.up('KeyA');
  const voyage = await b.evaluate(() => new Promise((done) => {
    const { boat, player, remotes } = __game, out = { n: 0, off: 0, jump: 0, speed: 0, helm: 0, drift: 0 }, first = boat.toLocal(player.pos.x, player.pos.z);
    let last = null;
    const tick = () => {
      const { x, z, vx, vz } = boat.state, now = performance.now(), [anna] = remotes.positions(), at = boat.toLocal(anna.x, anna.z), here = boat.toLocal(player.pos.x, player.pos.z);
      if (last) out.jump = Math.max(out.jump, Math.abs(Math.hypot(x - last.x, z - last.z) - Math.hypot(vx, vz) * Math.min(0.1, (now - last.now) / 1000)));
      last = { x, z, now };
      out.speed = Math.max(out.speed, Math.hypot(vx, vz));
      out.helm = Math.max(out.helm, Math.hypot(at.x, at.z + 3));
      out.drift = Math.max(out.drift, Math.hypot(here.x - first.x, here.z - first.z));
      if (!player.aboard) out.off++;
      if (++out.n < 120) requestAnimationFrame(tick); else done(out);
    };
    requestAnimationFrame(tick);
  }));
  check('pasażer płynie płynnie i widzi sternika przy rumplu', voyage.off === 0 && voyage.speed > 3 && voyage.helm < 0.06 && voyage.drift < 0.01 && voyage.jump < 0.2,
    `${voyage.speed.toFixed(1)} m/s, sternik ${(voyage.helm * 100).toFixed(0)} cm od miejsca, najw. szarpnięcie ${(voyage.jump * 100).toFixed(0)} cm`);
  const seen = await a.evaluate(() => { const { boat, remotes } = __game, [o] = remotes.positions(), at = boat.toLocal(o.x, o.z); return { gap: Math.hypot(at.x - 0.5, at.z - 0.8), y: Math.abs(o.y - boat.heightOf(at.x, 0.24, at.z)) }; });
  check('sternik widzi pasażera stojącego na deskach', seen.gap < 0.35 && seen.y < 0.03, `${(seen.gap * 100).toFixed(0)} cm od miejsca`);
  await b.evaluate(() => { __game.player.view.yaw = __game.boat.state.yaw + 2.6; });
  await b.bringToFront();
  await b.waitForTimeout(300);
  await b.screenshot({ path: `${shots}lodz-pasazer.png` });
  const fps = await b.evaluate(() => new Promise((done) => { let n = 0; const start = performance.now(), tick = () => (++n < 150 ? requestAnimationFrame(tick) : done(n / ((performance.now() - start) / 1000))); requestAnimationFrame(tick); }));
  check('płynność w rejsie', fps > 57, `${fps.toFixed(0)} FPS`);

  // Zajętego steru nie da się zabrać, a oddany może wziąć ktoś inny.
  const taken = await b.evaluate(() => { board(0, -2); const { player } = __game, action = player.boatAction(); player.useBoat(); return { action, steering: player.steering }; });
  await a.evaluate(() => __game.player.useBoat());
  await b.waitForFunction(() => __game.boat.helmsman === null);
  await b.evaluate(() => __game.player.useBoat());
  await a.waitForFunction(() => __game.boat.helmsman !== null && !__game.boat.mine);
  await a.waitForTimeout(700);
  const passed = await apart(a, b);
  check('ster trzyma jedna osoba, a oddany przejmuje następna', taken.action === 'taken' && !taken.steering && passed.n.mine && passed.agree && passed.gap < 1.5, `różnica ${passed.gap.toFixed(2)} m`);

  // Obaj chwytają wolny ster w tej samej chwili.
  await b.evaluate(() => __game.player.useBoat());
  await a.waitForFunction(() => __game.boat.helmsman === null);
  const both = { a: 0, b: 0, rounds: 0 };
  for (let i = 0; i < 4; i++) {
    for (const page of [a, b]) await page.evaluate(() => board(0, -2.4));
    await Promise.all([a, b].map((page) => page.evaluate(() => __game.player.useBoat())));
    await a.waitForTimeout(500);
    const [p, q] = await Promise.all([a, b].map((page) => page.evaluate(() => __game.player.steering && __game.boat.mine))), { agree } = await apart(a, b);
    if (p !== q && agree) both.rounds++;
    for (const page of [a, b]) await page.evaluate(() => { if (__game.player.steering) __game.player.useBoat(); });
    await a.waitForTimeout(200);
  }
  check('gdy dwie osoby chwycą ster naraz, zostaje jedna', both.rounds === 4, `${both.rounds} z 4 prób`);

  // Sternik wychodzi z gry w trakcie rejsu.
  const c = await open('Celina', 5);
  await c.evaluate(() => { __game.paused = false; });
  await c.waitForFunction(() => __game.remotes.positions().length === 2 && __game.boat.owner !== null);
  await b.waitForFunction(() => __game.boat.helmsman === null);
  await b.evaluate(() => { board(0, -2.4); __game.player.useBoat(); for (let i = 0; i < 3; i++) __game.boat.shiftGear(1); });
  await c.waitForFunction(() => __game.boat.state.gear === 3 && __game.boat.helmsman !== null);
  await c.waitForTimeout(2000);
  const before = await same(c);
  await b.close();
  await a.waitForTimeout(2500);
  const left = await apart(a, c), owners = [left.m.mine, left.n.mine].filter(Boolean).length;
  check('po wyjściu sternika łódź przejmuje jeden z pozostałych', owners === 1 && left.agree && left.m.helmsman === null && left.m.gear === 0 && left.gap < 1 && /* łódź jeszcze płynie, a inni widzą ją z opóźnieniem 100 ms */ Math.hypot(left.n.x - before.x, left.n.z - before.z) < 20, `różnica ${(left.gap * 100).toFixed(0)} cm`);
  // Gracz z zawieszoną kartą też oddaje łódź.
  const [holder, other] = left.m.mine ? [a, c] : [c, a];
  await holder.evaluate(() => { __game.boat.message = () => null; });
  await other.waitForFunction(() => __game.boat.mine, null, { timeout: 8000 });
  check('gdy gracz przestaje wysyłać, łódź przejmuje inny', true);

  // Pływaka widać u innych na powierzchni i bez broni.
  await other.evaluate(() => { __game.player.placeAt(80, -40, 0); });
  await holder.waitForTimeout(700);
  const swimmer = await holder.evaluate(() => { const { remotes, world, seaClock } = __game, [o] = remotes.positions(), root = remotes.vikingOf(o.id).root; return { y: o.y - world.waveHeight(o.x, o.z, seaClock.time), sword: root.getObjectByName('Sword').visible }; });
  check('innych widać pływających na powierzchni', Math.abs(swimmer.y + SWIM.depth) < 0.05 && !swimmer.sword, `stopy ${swimmer.y.toFixed(2)} m`);
  const bad = await holder.evaluate(() => { const { boat, handleEvent } = __game, { x } = boat.state, [o] = __game.remotes.positions(); for (const v of [NaN, 9999, 'x', null]) handleEvent(o.id, { t: 'boat', term: 1e8, steered: true, x: v, z: 0, yaw: 0, vx: 0, vz: 0, turn: 0, rudder: 0, gear: 0 }); return Math.abs(boat.state.x - x); });
  check('błędna wiadomość nie rusza łodzi', bad < 0.01);
});
