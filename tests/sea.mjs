// Sprawdza fale, wspólny czas graczy, wysokość lądu, drugą wyspę, niewidzialną ścianę i odległość gór.
// Uruchomienie: npm test. Zrzuty ekranu trafiają do tests/shots.
import { ISLANDS, SEA, WALL } from '../src/config.js';
import { runTest, shots, steady } from './helpers.mjs';

const OPEN_SEA = { x: 89, z: 12.5 }; // między małymi wyspami, daleko od każdego brzegu

await runTest(5320, async ({ browser, url, check, watch }) => {
  const context = await browser.newContext();
  // skew: o tyle sekund zegar tego komputera się spieszy
  const open = async (skew = 0) => {
    const page = watch(await context.newPage());
    page.setDefaultTimeout(8000);
    await page.setViewportSize({ width: 1280, height: 720 });
    if (skew) await page.addInitScript((skew) => { const real = Date.now; Date.now = () => real() + skew * 1000; }, skew);
    await page.goto(`${url}?net=local`);
    await page.waitForFunction(() => window.__game, null, { timeout: 30000 });
    return page;
  };
  const a = await open();

  // ---------- kształt ----------
  const map = await a.evaluate(({ WALL }) => {
    const { world, scene } = __game, out = { counts: [], tops: [], grass: 9, washed: 0, shallow: 9, areas: [], bare: 99, beaches: [] };
    const edge = ({ x, z, radius }) => Array.from({ length: 240 }, (_, k) => { const t = (k / 240) * Math.PI * 2; let r = radius + 6; while (world.shoreDistance(x + Math.cos(t) * r, z + Math.sin(t) * r) < 0) r -= 0.02; return [x + Math.cos(t) * r, z + Math.sin(t) * r]; });
    const small = world.islands.filter((s) => !s.continent), [home, other] = small.map(edge);
    out.gap = Math.min(...home.map(([x, z]) => Math.min(...other.map(([u, v]) => Math.hypot(x - u, z - v)))));
    small.forEach((s, i) => {
      let top = 0, area = 0;
      const step = i ? 0.4 : 0.25, reach = s.radius + 8;
      for (let x = -reach; x <= reach; x += step) for (let z = -reach; z <= reach; z += step) {
        const X = s.x + x, Z = s.z + z, h = world.heightAt(X, Z), wave = world.waveTop(X, Z);
        top = Math.max(top, h);
        if (world.shoreDistance(X, Z) > 0) area += step * step;
        if (h > 0 && world.surfaceAt(X, Z) === 'grass') out.grass = Math.min(out.grass, h - wave);
        if (h > 0 && h < wave) out.washed = Math.max(out.washed, world.shoreDistance(X, Z));
      }
      out.tops.push(top);
      out.areas.push(area);
      out.counts.push(world.obstacles.filter((o) => o.island === i).reduce((n, o) => ({ ...n, [o.kind]: (n[o.kind] ?? 0) + 1 }), {}));
    });
    // Na drugiej wyspie nie stoi nic poza drzewami, a drzewa nie stoją w wodzie.
    const far = world.islands[1], near = (s) => Math.hypot(s.x - far.x, s.z - far.z) < far.radius + 5;
    out.others = [...world.solids.circles, ...world.solids.boxes].filter((s) => near(s) && s.kind !== 'pine' && s.kind !== 'oak').length;
    out.dry = Math.min(...world.obstacles.filter((o) => o.kind !== 'rock').map((o) => world.heightAt(o.x, o.z)));
    for (const c of far.clearings) for (const o of world.obstacles) out.bare = Math.min(out.bare, Math.hypot(o.x - far.x - c.x, o.z - far.z - c.z) - o.radius - c.radius);
    // Plaża: od linii wody w głąb lądu szeroki, łagodny piasek bez drzew.
    for (const b of far.beaches) {
      let wide = 0, steep = 0, x = far.x + b.x, z = far.z + b.z;
      const grow = (x, z) => [world.shoreDistance(x + 0.5, z) - world.shoreDistance(x - 0.5, z), world.shoreDistance(x, z + 0.5) - world.shoreDistance(x, z - 0.5)];
      for (let i = 0; i < 400; i++) { const [gx, gz] = grow(x, z), way = -Math.sign(world.shoreDistance(x, z)) * 0.05; x += gx * way; z += gz * way; }
      const [gx, gz] = grow(x, z), size = Math.hypot(gx, gz);
      for (let d = 0.5; d < 20 && world.surfaceAt(x + (gx / size) * d, z + (gz / size) * d) === 'sand'; d += 0.25) { wide = d; steep = Math.max(steep, world.heightAt(x + (gx / size) * d, z + (gz / size) * d) / d); }
      out.beaches.push([wide, steep]);
    }
    const land = world.islands.find((s) => s.continent), coast = [];
    for (let k = 0; k < 720; k++) { const t = (k / 720) * Math.PI * 2; let r = land.radius + 6; while (world.shoreDistance(land.x + Math.cos(t) * r, land.z + Math.sin(t) * r) < 0) r -= 0.5; coast.push([land.x + Math.cos(t) * r, land.z + Math.sin(t) * r]); }
    out.wall = Math.max(...[...home, ...other, ...coast].map(([x, z]) => Math.hypot(x - WALL.x, z - WALL.z)));
    out.mountains = Infinity;
    scene.traverse((o) => {
      if (!o.isMesh || o.isInstancedMesh || !o.geometry.attributes.position) return;
      const p = o.geometry.attributes.position;
      if (o.material.defines && 'FAR_MOUNTAINS' in o.material.defines) for (let i = 0; i < p.count; i++) if (p.getY(i) > -1) out.mountains = Math.min(out.mountains, Math.hypot(p.getX(i) - WALL.x, p.getZ(i) - WALL.z));
    });
    for (let r = 42; r < 143; r++) { const x = far.x * r / Math.hypot(far.x, far.z), z = far.z * r / Math.hypot(far.x, far.z); if (world.shoreDistance(x, z) < -25) out.shallow = Math.min(out.shallow, -world.heightAt(x, z)); }
    return out;
  }, { WALL });
  check('druga wyspa ok. 100 m od brzegu', Math.abs(map.gap - 100) < 3, `${map.gap.toFixed(1)} m`);
  check('druga wyspa jest ok. 2,5 raza większa niż dawne 2830 m² i ma wzniesienia', Math.abs(map.areas[1] / 2830 - 2.5) < 0.15 && map.tops[1] > 5, `${map.areas[1].toFixed(0)} m², najwyżej ${map.tops[1].toFixed(1)} m, główna ${map.areas[0].toFixed(0)} m²`);
  check('ma dwie szerokie, łagodne plaże i polany bez drzew', map.beaches.length >= 2 && map.beaches.every(([wide, steep]) => wide > 6 && steep < 0.2) && map.bare > 0, map.beaches.map(([wide, steep]) => `${wide.toFixed(1)} m piasku, nachylenie do ${(steep * 100).toFixed(0)}%`).join('; '));
  check('na drugiej wyspie są tylko drzewa', map.others === 0 && Object.keys(map.counts[1]).sort().join() === 'oak,pine' && map.dry > 0.3, JSON.stringify(map.counts[1]));
  check('fale nie sięgają trawy, tylko obmywają piasek', map.grass > 0.3 && map.washed > 0.05 && map.washed < 1.5, `trawa co najmniej ${(map.grass * 100).toFixed(0)} cm nad falą, piasek mokry do ${map.washed.toFixed(1)} m od wody`);
  check('między wyspami jest głęboko', map.shallow > 2.5, `co najmniej ${map.shallow.toFixed(1)} m`);
  check('ściana obejmuje obie wyspy i kontynent, a góry są za nią', map.wall < WALL.radius - 30 && map.mountains > WALL.radius + 10, `od brzegów do ściany co najmniej ${(WALL.radius - map.wall).toFixed(0)} m, do gór ${map.mountains.toFixed(0)} m od środka`);

  // ---------- fale ----------
  const waves = await a.evaluate(({ OPEN_SEA }) => {
    const { world, island, scene, seaClock } = __game, range = (x, z) => { let low = 9, high = -9; for (let t = 0; t < 4000; t++) { const y = world.waveHeight(x, z, t * 0.11); low = Math.min(low, y); high = Math.max(high, y); } return high - low; };
    const out = { open: range(OPEN_SEA.x + 5, OPEN_SEA.z + 20), shore: 0, step: 0, drawn: 0 };
    for (let t = 0; t < 6; t++) { let r = 40; while (world.shoreDistance(Math.cos(t) * r, Math.sin(t) * r) > 0) r += 0.1; out.shore = Math.max(out.shore, range(Math.cos(t) * r, Math.sin(t) * r)); }
    for (let i = 0; i < 400; i++) { const x = 40 + i * 0.25; out.step = Math.max(out.step, Math.abs(world.waveHeight(x + 0.25, 12, 100) - world.waveHeight(x, 12, 100))); }
    // Narysowana tafla ma tę samą wysokość co funkcja.
    __game.paused = true;
    island.update(500, { x: 70, y: 0, z: 10 }, 0);
    let water = null;
    scene.traverse((o) => { if (o.isMesh && o.material.transparent && o.geometry.index?.count > 20000) water = o; });
    const p = water.geometry.attributes.position;
    for (let i = 0; i < p.count; i += 7) if (Math.hypot(p.getX(i), p.getZ(i)) < 45) out.drawn = Math.max(out.drawn, Math.abs(p.getY(i) - world.waveHeight(p.getX(i) + water.position.x, p.getZ(i) + water.position.z, 500)));
    island.update(seaClock.time, __game.player.pos, 0);
    __game.paused = false;
    return out;
  }, { OPEN_SEA });
  check('fale: ponad 1 m na otwartym morzu, przy brzegu ok. 0,2 m', waves.open > 1 && waves.open < 1.3 && waves.shore > 0.1 && waves.shore < 0.25, `${(waves.open * 100).toFixed(0)} cm i ${(waves.shore * 100).toFixed(0)} cm`);
  check('narysowana tafla zgadza się z funkcją fali', waves.drawn < 1e-4 && waves.step < 0.06);

  // ---------- wspólny czas, mimo że zegary komputerów się różnią ----------
  const b = await open(37);
  for (const [page, name, color] of [[a, 'Anna', 1], [b, 'Bruno', 3]]) await page.evaluate((p) => { __game.enter({ ...p, room: 'MORZE' }); __game.session.settled = true; }, { name, color });
  for (const page of [a, b]) await page.waitForFunction(() => __game.remotes.positions().length === 1);
  await a.waitForTimeout(300);
  // Wspólną miarą jest prawdziwy zegar testu, bo karty stoją na tym samym komputerze.
  // Czas zmienia się co klatkę, więc odczyt między klatkami bywa spóźniony. Największy z całej sekundy jest prawdziwy, nawet gdy Chrome na 0,4 s stanie.
  const read = (page, skew) => page.evaluate(async (skew) => {
    let best = -Infinity;
    for (let i = 0; i < 40; i++) {
      await new Promise((done) => setTimeout(done, 25));
      best = Math.max(best, __game.seaClock.time - (Date.now() / 1000 - skew));
    }
    return best;
  }, skew);
  const apart = async () => { const [p, q] = await Promise.all([read(a, 0), read(b, 37)]); return Math.abs(p - q); };
  await Promise.all([steady(a), steady(b)]);
  const first = await apart();
  const c = await open(-20);
  await c.evaluate(() => { __game.enter({ name: 'Celina', color: 5, room: 'MORZE' }); __game.session.settled = true; });
  await c.waitForFunction(() => __game.remotes.positions().length === 2);
  await c.waitForTimeout(300);
  await Promise.all([steady(a), steady(c)]);
  const [late, base] = await Promise.all([read(c, -20), read(a, 0)]), third = Math.abs(late - base);
  await a.waitForTimeout(2500);
  const later = await apart();
  check('wszyscy widzą te same fale, także dołączający później', first < 0.15 && third < 0.15 && later < 0.15, `różnica czasu ${[first, third, later].map((v) => `${(v * 1000).toFixed(0)} ms`).join(', ')}`);
  const bad = await a.evaluate(() => { const { handleEvent, seaClock, remotes } = __game, [o] = remotes.positions(), before = seaClock.time; for (const time of [NaN, Infinity, -5, '7', null, 1e12]) handleEvent(o.id, { t: 'clock', time }); seaClock.advance(0); return seaClock.time - before; });
  check('błędny czas z sieci jest odrzucany', Math.abs(bad) < 0.01);
  await b.close();
  await c.close();

  // ---------- łódź, granica i płynność ----------
  await a.bringToFront();
  const boat = await a.evaluate(() => {
    const { boat, world } = __game, out = { gap: 0, tilt: 0 };
    for (let t = 0; t < 200; t++) { boat.update(1 / 60, t * 0.2); const { position, rotation } = boat.root; out.gap = Math.max(out.gap, Math.abs(position.y - world.waveHeight(position.x, position.z, t * 0.2))); out.tilt = Math.max(out.tilt, Math.abs(rotation.x), Math.abs(rotation.z)); }
    return out;
  });
  check('łódź buja się na tych samych falach', boat.gap < 0.08 && boat.tilt > 0.005 && boat.tilt < 0.15, `przechył do ${((boat.tilt * 180) / Math.PI).toFixed(1)}°`);
  const rough = await a.evaluate(async ({ OPEN_SEA }) => {
    const { HULL, halfBeam, sheer } = await import('/src/sailing.js'), { boat, world } = __game, home = { ...boat.state }, out = [];
    // Rejs 40 s bez zawracania przez otwarte morze: największy przechył, jego najszybsza zmiana i najniższa burta nad wodą.
    for (const speed of [0, 7]) {
      const r = { tilt: 0, rate: 0, rail: 9, rise: 0 };
      let last = null;
      for (let i = 0; i < 2400; i++) {
        const t = i / 60;
        Object.assign(boat.state, { x: OPEN_SEA.x + 5, z: OPEN_SEA.z - 120 + speed * t, yaw: 0, vx: 0, vz: speed });
        boat.update(1 / 60, 3000 + t);
        if (i < 240) continue;
        const { x, z } = boat.tilt;
        r.tilt = Math.max(r.tilt, Math.abs(x), Math.abs(z));
        r.rise = Math.max(r.rise, Math.abs(boat.state.y));
        if (last) r.rate = Math.max(r.rate, Math.hypot(x - last.x, z - last.z) * 60);
        last = { x, z };
        for (let s = -0.95; s < 1; s += 0.19) for (const side of [-1, 1]) { const at = boat.toWorld(side * halfBeam(s), s * HULL.half); r.rail = Math.min(r.rail, boat.heightOf(side * halfBeam(s), sheer(s), s * HULL.half) - world.waveHeight(at.x, at.z, 3000 + t)); }
      }
      out.push(r);
    }
    Object.assign(boat.state, home);
    boat.update(1 / 60, 0);
    return out;
  }, { OPEN_SEA });
  const degrees = (v) => `${((v * 180) / Math.PI).toFixed(1)}°`;
  check('na morzu łódź wyraźnie się kołysze, w rejsie mocniej, ale fala nie przelewa się przez burtę', rough.every((r) => r.tilt > 0.07 && r.tilt < 0.27 && r.rate < 0.6 && r.rail > 0.3) && rough[1].tilt > rough[0].tilt && rough[0].rise > 0.25,
    rough.map((r) => `do ${degrees(r.tilt)}, ${degrees(r.rate)}/s, burta ${(r.rail * 100).toFixed(0)} cm nad falą`).join('; '));
  const held = await a.evaluate(({ WALL, other }) => {
    const { world } = __game;
    let worst = -99;
    const nearWall = (i) => [WALL.x + Math.sin(i) * (WALL.radius - 60), WALL.z + Math.cos(i) * (WALL.radius - 60)];
    for (let i = 0; i < 90; i++) for (const [x, z] of [[0, 0], [other.x, other.z], nearWall(i), nearWall(i + 0.6)]) {
      const pos = { x: x + Math.sin(i) * 20, y: 5, z: z + Math.cos(i) * 20 };
      world.moveWithCollisions(pos, Math.sin(i) * 300, Math.cos(i) * 300);
      worst = Math.max(worst, world.beyondLimit(pos.x, pos.z));
    }
    return worst;
  }, { WALL, other: ISLANDS[1] });
  check('nic nie wychodzi poza granicę', held <= 0.001, `najdalej ${held.toFixed(4)} m`);

  const shots2 = [['morze-z-plazy', 41, 5, 0.05], ['morze-wzdluz-brzegu', 38, 18, 0.15], ['druga-wyspa', 169, 30, 0.1]];
  for (const [name, x, z, pitch] of shots2) {
    await a.evaluate(([x, z, pitch, other]) => { const { player } = __game; player.placeAt(x, z, Math.atan2(other.x - x, other.z - z)); player.view.pitch = pitch; }, [x, z, pitch, ISLANDS[1]]);
    await a.waitForTimeout(500);
    await a.screenshot({ path: `${shots}${name}.png` });
  }
  const speeds = [];
  for (const [x, z, tx, tz] of [[41, 5, ISLANDS[1].x, ISLANDS[1].z], [169, 30, 0, 0]]) {
    await a.evaluate(([x, z, tx, tz]) => __game.player.placeAt(x, z, Math.atan2(tx - x, tz - z)), [x, z, tx, tz]);
    await a.waitForTimeout(300);
    speeds.push(await a.evaluate(() => new Promise((done) => { let n = 0; const start = performance.now(), tick = () => (++n < 150 ? requestAnimationFrame(tick) : done(n / ((performance.now() - start) / 1000))); requestAnimationFrame(tick); })));
  }
  const load = await a.evaluate(() => __game.renderer.info.render);
  check('płynność z widokiem na morze i obie wyspy', speeds.every((v) => v > 57), `${speeds.map((v) => v.toFixed(0)).join(' i ')} FPS, ${load.calls} wywołań, ${load.triangles} trójkątów`);
  check('suma wysokości fal w config.js', Math.abs(SEA.waves.reduce((sum, w) => sum + w.height, 0) - 1.26) < 0.1);
});
