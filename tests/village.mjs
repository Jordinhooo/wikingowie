// Sprawdza wioskę, pomost, łódź i góry: kolizje, przejścia, brak nakładania i płynność.
import { BOAT, PIER, SPAWN, VILLAGE } from '../src/config.js';
import { runTest, shots } from './helpers.mjs';

await runTest(5209, async ({ browser, url, check, watch }) => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const open = async (name, color) => {
    const page = watch(await context.newPage());
    await page.goto(`${url}?net=local`);
    await page.waitForFunction(() => window.__game, null, { timeout: 30000 });
    await page.evaluate((p) => { __game.enter(p); __game.session.settled = true; }, { name, color, room: 'WIOSKA' });
    return page;
  };
  const a = await open('Anna', 1), b = await open('Bruno', 3);
  const mapOf = (page) => page.evaluate(() => JSON.stringify([__game.world.solids.circles, __game.world.solids.boxes]));
  check('wioska taka sama u każdego gracza', (await mapOf(a)) === (await mapOf(b)));

  await a.evaluate(({ VILLAGE }) => {
    const sin = Math.sin(VILLAGE.yaw), cos = Math.cos(VILLAGE.yaw), center = Math.hypot(VILLAGE.x, VILLAGE.z);
    window.at = (x, z) => [VILLAGE.x + x * cos + z * sin, VILLAGE.z - x * sin + z * cos]; // z miejsca w wiosce na świat
    window.axis = (r) => at(0, r - center); // punkt na osi pomostu, r metrów od środka wyspy
    window.local = (b, x, z) => [(x - b.x) * b.cos - (z - b.z) * b.sin, (x - b.x) * b.sin + (z - b.z) * b.cos];
    // Metry od punktu do przedmiotu, ujemne w środku.
    window.gapTo = (s, x, z) => {
      if (s.halfX === undefined) return Math.hypot(x - s.x, z - s.z) - s.radius;
      const [lx, lz] = local(s, x, z).map(Math.abs), dx = lx - s.halfX, dz = lz - s.halfZ;
      return dx > 0 || dz > 0 ? Math.hypot(Math.max(0, dx), Math.max(0, dz)) : Math.max(dx, dz);
    };
  }, { VILLAGE });

  // ---------- nic się nie nakłada ----------
  const layout = await a.evaluate(() => {
    const { circles, boxes } = __game.world.solids, all = [...circles, ...boxes].filter((s) => Math.hypot(s.x, s.z) < 46.4), out = { pairs: 0, deepest: 0, names: '', crown: 9 };
    const outline = (s) => {
      const points = [[s.x, s.z]];
      if (s.halfX === undefined) for (let i = 0; i < 24; i++) points.push([s.x + Math.sin(i * 0.2618) * s.radius, s.z + Math.cos(i * 0.2618) * s.radius]);
      else for (let i = 0; i <= 20; i++) for (const e of [-1, 1]) for (const [x, z] of [[(i / 10 - 1) * s.halfX, e * s.halfZ], [e * s.halfX, (i / 10 - 1) * s.halfZ]]) points.push([s.x + x * s.cos + z * s.sin, s.z - x * s.sin + z * s.cos]);
      return points;
    };
    const smithy = __game.smith.root.position, points = new Map(all.map((s) => [s, outline(s)]));
    for (const s of all) for (const t of all) {
      if (s === t || Math.hypot(s.x - t.x, s.z - t.z) > 8) continue;
      if (Math.hypot(s.x - smithy.x, s.z - smithy.z) < 4 && Math.hypot(t.x - smithy.x, t.z - smithy.z) < 4) continue; // chatka kowala ma własny test
      if (s.solidAt && t.solidAt) continue; // sąsiednie przęsła mają wspólny słupek
      if (s.halfZ > 3 && t.radius < 0.2 || t.halfZ > 3 && s.radius < 0.2) continue; // słupy pomostu
      out.pairs++;
      const deep = -Math.min(...points.get(s).map(([x, z]) => gapTo(t, x, z)));
      if (deep > out.deepest) [out.deepest, out.names] = [deep, `${s.x.toFixed(1)},${s.z.toFixed(1)} i ${t.x.toFixed(1)},${t.z.toFixed(1)}`];
    }
    const trees = circles.filter((c) => c.kind === 'pine' || c.kind === 'oak');
    for (const t of trees) for (const h of boxes.filter((x) => Math.hypot(x.x, x.z) < 46.4)) out.crown = Math.min(out.crown, gapTo(h, t.x, t.z) - t.radius * 1.4 - (h.halfX > 1.5 ? 0.5 : 0));
    return out;
  });
  check('przedmioty się nie nakładają', layout.deepest < 0.03, `${layout.pairs} par, najgłębiej ${(layout.deepest * 100).toFixed(1)} cm ${layout.names}`);
  check('gałęzie nie wchodzą w chaty ani w płoty', layout.crown > 0, `najbliżej ${layout.crown.toFixed(2)} m`);

  const paths = await a.evaluate(({ paths, points, inland }) => {
    const { circles, boxes } = __game.world.solids, solids = [...circles, ...boxes].filter((s) => !(s.halfZ > 3)), out = { path: 9, spawn: 9 };
    for (const line of paths) for (let i = 1; i < line.length; i++) for (let t = 0; t <= 1; t += 0.05) {
      const [x, z] = at(line[i - 1][0] + (line[i][0] - line[i - 1][0]) * t, line[i - 1][1] + (line[i][1] - line[i - 1][1]) * t);
      out.path = Math.min(out.path, ...solids.map((s) => gapTo(s, x, z) + (s.halfX > 1.5 ? 1 : 0))); // ścieżki dochodzą do samych drzwi
    }
    for (let i = 0; i < points; i++) {
      const angle = (i / points) * Math.PI * 2;
      let r = 46;
      while (__game.world.shoreDistance(Math.cos(angle) * r, Math.sin(angle) * r) < inland) r -= 0.02;
      out.spawn = Math.min(out.spawn, ...[...circles, ...boxes].map((s) => gapTo(s, Math.cos(angle) * r, Math.sin(angle) * r)));
    }
    return out;
  }, { paths: VILLAGE.paths, points: SPAWN.points, inland: SPAWN.inland });
  check('ścieżki i miejsca startu są wolne', paths.path > 0.75 && paths.spawn > 0.4, `od ścieżki ${paths.path.toFixed(2)} m, od miejsca startu ${paths.spawn.toFixed(2)} m`);

  // ---------- szturm na wszystko: bieg, skok, przewrót ----------
  await a.evaluate(() => { __game.paused = true; });
  const storm = await a.evaluate(() => {
    const { player, world, camera } = __game, { circles, boxes } = world.solids, near = (s) => Math.hypot(s.x - at(0, 0)[0], s.z - at(0, 0)[1]) < 24 && Math.hypot(s.x, s.z) < 46.4;
    const things = [...circles, ...boxes].filter(near), walls = things.filter((s) => !s.stand), out = { runs: 0, deepest: 0, feet: 0, wall: 0, camera: 0, frames: 0, stuck: 0, places: 0, at: '' };
    const settle = () => { player.keys.clear(); player.fighter.stamina = 100; for (let i = 0; i < 25; i++) player.update(1 / 30); player.fighter.stamina = 100; };
    const go = (x, z, yaw, how, dt) => {
      settle();
      player.placeAt(x, z, yaw);
      if (walls.some((s) => gapTo(s, player.pos.x, player.pos.z) < 0.39)) return; // start wypadł w środku ściany
      player.keys.add('KeyW');
      if (how === 'roll') player.roll();
      out.runs++;
      for (let t = 0, i = 0; t < 1.1; t += dt, i++) {
        if (how === 'jump' && i === 3) player.jump();
        player.update(dt);
        const p = player.pos, c = camera.position;
        out.frames++;
        for (const s of walls) { const deep = 0.4 - gapTo(s, p.x, p.z); if (deep > out.deepest) [out.deepest, out.at] = [deep, `${s.x.toFixed(1)},${s.z.toFixed(1)} ${how}`]; }
        if (player.grounded) out.feet = Math.max(out.feet, Math.abs(p.y - world.supportAt(p.x, p.z, p.y).height));
        out.wall = Math.max(out.wall, Math.hypot(p.x, p.z));
        if (world.insideSolid(c.x, c.y, c.z, 0)) { out.camera++; out.cameraAt = `${c.x.toFixed(1)},${c.y.toFixed(1)},${c.z.toFixed(1)} gracz ${p.x.toFixed(1)},${p.y.toFixed(1)},${p.z.toFixed(1)} ${how}`; }
      }
    };
    for (const s of things) for (let i = 0; i < 8; i++) {
      const a = i * 0.785 + 0.2, away = (s.radius ?? Math.hypot(s.halfX, Math.min(s.halfZ, 2.5))) + 1.3;
      go(s.x - Math.sin(a) * away, s.z - Math.cos(a) * away, a, ['run', 'jump', 'roll'][i % 3], i % 4 ? 1 / 60 : 0.1);
    }
    // Z każdego miejsca w wiosce da się wyjść.
    for (let x = -11; x <= 11; x += 0.5) for (let z = -11; z <= 15; z += 0.5) {
      const [wx, wz] = at(x, z);
      player.keys.clear();
      player.placeAt(wx, wz, 0);
      const { x: sx, z: sz } = player.pos;
      let best = 0;
      for (let i = 0; i < 12 && best < 0.9; i++) {
        const spot = { x: sx, z: sz };
        for (let k = 0; k < 12; k++) world.moveWithCollisions(spot, Math.sin(i * 0.5236) * 0.1, Math.cos(i * 0.5236) * 0.1);
        best = Math.max(best, Math.hypot(spot.x - sx, spot.z - sz));
      }
      out.places++;
      if (best < 0.9) out.stuck++;
    }
    settle();
    return out;
  });
  check('chaty, beczki i łódź zatrzymują', storm.deepest < 0.01 && storm.wall <= 46.0001, `${storm.runs} prób biegiem, skokiem i przewrotem, najgłębiej ${(storm.deepest * 100).toFixed(1)} cm ${storm.at}`);
  check('stopy zawsze na podłożu, kamera poza ścianami', storm.feet < 1e-6 && storm.camera === 0, `${storm.frames} klatek, kamera w ścianie: ${storm.camera} ${storm.cameraAt ?? ''}`);
  check('nigdzie nie da się utknąć', storm.stuck === 0, `${storm.places} miejsc, bez wyjścia: ${storm.stuck}`);

  // ---------- pomost ----------
  const pier = await a.evaluate(({ PIER }) => {
    const { player, world, sound } = __game, out = {}, [x, z] = axis(PIER.start - 3), yaw = Math.atan2(...axis(1));
    const run = (seconds, each) => { for (let t = 0; t < seconds; t += 1 / 60) { player.update(1 / 60); each?.(); } };
    player.placeAt(x, z, yaw);
    sound.log.length = 0;
    player.keys.add('KeyW');
    let jump = 0, last = player.pos.y;
    run(3.5, () => { jump = Math.max(jump, Math.abs(player.pos.y - last)); last = player.pos.y; });
    player.keys.clear();
    Object.assign(out, { reach: Math.hypot(player.pos.x, player.pos.z), height: player.pos.y, jump, lift: player.snapshot()[10], surface: world.surfaceAt(player.pos.x, player.pos.z, player.pos.y) });
    // W bok do wody, a potem skokiem z powrotem.
    const [mx, mz] = axis(44.5);
    player.pos.set(mx, PIER.top, mz);
    player.view.yaw = yaw + Math.PI / 2;
    run(0.2);
    player.keys.add('KeyW');
    run(0.8);
    player.keys.clear();
    run(0.5);
    out.water = player.pos.y;
    player.view.yaw = yaw - Math.PI / 2;
    player.fighter.stamina = 100;
    player.keys.add('KeyW');
    run(0.6);
    out.stopped = player.pos.y;
    player.jump();
    run(0.35);
    player.keys.clear();
    run(0.5);
    out.back = player.pos.y;
    return out;
  }, { PIER });
  check('na pomost wchodzi się bez skoku i dochodzi do końca', pier.reach > 45.9 && Math.abs(pier.height - PIER.top) < 0.001 && pier.jump < 0.13 && pier.surface === 'wood', `${pier.reach.toFixed(1)} m od środka wyspy, stopy ${pier.height.toFixed(2)} m nad wodą, największy próg ${(pier.jump * 100).toFixed(0)} cm`);
  check('z pomostu spada się do wody, skokiem można wrócić', pier.water < -0.1 && pier.stopped < 0 && Math.abs(pier.back - PIER.top) < 0.001, `w wodzie ${pier.water.toFixed(2)} m, po skoku ${pier.back.toFixed(2)} m`);

  // ---------- płot ----------
  const fence = await a.evaluate(() => {
    const { player, world } = __game, out = { panels: 0, stopped: 0, over: 0, open: 0, rails: 0, roof: 0 };
    for (const f of world.solids.boxes.filter((s) => s.solidAt)) {
      out.panels++;
      for (const side of [-1, 1]) {
        const from = [f.x + f.sin * side * 1.3, f.z + f.cos * side * 1.3], yaw = Math.atan2(-f.sin * side, -f.cos * side), cross = () => local(f, player.pos.x, player.pos.z)[1] * side;
        if ([...world.solids.circles, ...world.solids.boxes].some((s) => !s.solidAt && [1.3, 0.6, -0.6, -1.2].some((d) => gapTo(s, f.x + f.sin * side * d, f.z + f.cos * side * d) < 0.45))) continue;
        out.tries = (out.tries ?? 0) + 1;
        for (const jump of [false, true]) {
          for (let i = 0; i < 40; i++) player.update(1 / 30);
          player.fighter.stamina = 100;
          player.placeAt(...from, yaw);
          player.keys.add('KeyW');
          for (let i = 0; i < 60; i++) { if (jump && i === 8) player.jump(); player.update(1 / 60); }
          player.keys.clear();
          if (!jump && cross() > 0.4) out.stopped++;
          if (jump && cross() < -0.4) out.over++;
        }
      }
      const ground = (f.bottom + f.top - 0.95) / 2;
      if (!world.arrowBlocked(f.x, ground + 0.63, f.z)) out.open++;
      if (world.arrowBlocked(f.x, ground + 0.42, f.z) && world.arrowBlocked(f.x, ground + 0.84, f.z)) out.rails++;
    }
    return out;
  });
  check('płot zatrzymuje, ale da się go przeskoczyć', fence.stopped === fence.tries && fence.over === fence.tries, `${fence.panels} przęseł, zatrzymuje ${fence.stopped}/${fence.tries}, przeskoczone ${fence.over}/${fence.tries}`);
  check('strzała przelatuje między żerdziami, a w żerdzi się wbija', fence.open === fence.panels && fence.rails === fence.panels);
  const arrows = await a.evaluate(({ huts, BOAT }) => {
    const { world } = __game, center = Math.hypot(...axis(0).map((v, i) => v - at(0, 0)[i]));
    const [bx, bz] = at(BOAT.x, BOAT.distance - center);
    return { walls: huts.every(({ x, z }) => { const [hx, hz] = at(x, z), g = world.heightAt(hx, hz); return world.arrowBlocked(hx, g + 1.2, hz) && world.arrowBlocked(hx, g + 3.6, hz) && !world.arrowBlocked(hx, g + 4.9, hz); }), hull: world.arrowBlocked(bx, 0.5, bz), mast: world.arrowBlocked(bx, 5.9, bz) };
  }, { huts: VILLAGE.huts, BOAT });
  check('strzały wbijają się w chaty, strzechę i łódź', arrows.walls && arrows.hull && arrows.mast, JSON.stringify(arrows));

  const far = await a.evaluate(() => {
    let nearest = 999, farthest = 0;
    __game.scene.traverse((o) => {
      if (!o.isMesh || !o.geometry.attributes.color || o.isInstancedMesh) return;
      const p = o.geometry.attributes.position;
      o.geometry.computeBoundingSphere();
      if (o.geometry.boundingSphere.radius < 150) return;
      for (let i = 0; i < p.count; i++) { const r = Math.hypot(p.getX(i), p.getZ(i)); nearest = Math.min(nearest, r); farthest = Math.max(farthest, r); }
    });
    return { nearest, farthest };
  });
  check('góry stoją daleko za ścianą', far.nearest > 100 && far.farthest < 330, `od ${far.nearest.toFixed(0)} do ${far.farthest.toFixed(0)} m`);

  // ---------- drugi gracz i płynność ----------
  await a.evaluate(() => { __game.paused = false; });
  await b.evaluate(() => { __game.paused = false; });
  const spots = await a.evaluate(() => [axis(45), axis(40)]);
  await a.evaluate(([x, z]) => __game.player.placeAt(x, z, 0), spots[1]);
  await b.evaluate(([[x, z], top]) => { const { player } = __game; player.placeAt(x, z, 1.18 + Math.PI); player.pos.set(x, top, z); }, [spots[0], PIER.top]);
  await a.waitForTimeout(500);
  const seen = await a.evaluate(() => __game.remotes.positions()[0]);
  check('drugi gracz stoi na pomoście, a nie w wodzie', Math.abs(seen.y - PIER.top) < 0.02, `stopy na ${seen.y.toFixed(2)} m`);
  await a.evaluate(() => { const [x, z] = at(0.6, 17); __game.player.placeAt(x, z, 1.18 + 0.2); __game.player.pos.y = 1; });
  await a.waitForTimeout(400);
  await a.screenshot({ path: `${shots}przystan.png` });

  await b.close();
  await a.bringToFront();
  await a.waitForTimeout(500);
  const fps = await a.evaluate(async () => {
    const { remotes, player, renderer } = __game;
    let t = 0;
    const feed = setInterval(() => { t += 0.05; for (let i = 0; i < 7; i++) { const [x, z] = at(Math.sin(i * 0.9 + t) * 2.4, i * 1.6 - 4); remotes.receive(`w${i}`, [x, z, t, 2, 0, 0, 80, 100, 0, 0, 0, 0]); } }, 50);
    for (let i = 0; i < 7; i++) remotes.setProfile(`w${i}`, { name: `Gracz ${i}`, color: i, hair: i % 6, skin: i % 5 });
    player.placeAt(...at(0.3, -14), 1.18);
    player.view.pitch = 0.1;
    await new Promise((r) => setTimeout(r, 700));
    const start = performance.now();
    let n = 0;
    await new Promise((done) => { const tick = () => (++n < 200 ? requestAnimationFrame(tick) : done()); requestAnimationFrame(tick); });
    const rate = n / ((performance.now() - start) / 1000);
    clearInterval(feed);
    return { rate, calls: renderer.info.render.calls, triangles: renderer.info.render.triangles };
  });
  check('płynność: 8 graczy w wiosce', fps.rate > 58, `${fps.rate.toFixed(0)} FPS, ${fps.calls} wywołań, ${fps.triangles} trójkątów z cieniami`);
  await a.screenshot({ path: `${shots}wioska.png` });
});
