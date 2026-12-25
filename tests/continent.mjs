// Sprawdza kontynent: tę samą mapę u każdego, wczytywanie kawałkami, chodzenie, łódź, walkę, dołączanie i suwak odległości rysowania.
// Uruchomienie: npm test. Zrzuty ekranu trafiają do tests/shots.
import { FLORA, ISLANDS, VIEW, WALL } from '../src/config.js';
import { runTest, shots } from './helpers.mjs';

const LAND = ISLANDS.find((island) => island.continent);
const spread = (list, q) => list.map((p) => Math.abs(p[q])), HALF = [0, 1].map((q) => Math.max(...spread(LAND.outline, q)) + 100); // połowa szerokości i długości z zapasem
const middle = (line) => [0, 1].map((q) => line.reduce((sum, p) => sum + p[q], 0) / line.length);
const LAKES = LAND.lakes.map(middle), PEAK = LAND.hills.reduce((a, b) => (b.height > a.height ? b : a)), DESERT = LAND.deserts[0];

await runTest(5340, async ({ browser, url, check, watch }) => {
  const context = await browser.newContext();
  const open = async (name, color, view) => {
    const page = watch(await context.newPage());
    page.setDefaultTimeout(15000);
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto(`${url}?net=local`);
    await page.waitForFunction(() => window.__game, null, { timeout: 30000 });
    await page.evaluate(([name, color, view]) => {
      __game.island.setView(view);
      __game.enter({ name, color, room: 'LAD' });
      __game.session.settled = true;
      __game.ui.hideMenu();
      window.steps = (seconds, each) => { for (let t = 0; t < seconds; t += 1 / 60) { each?.(t); __game.step(1 / 60); } };
      window.board = (x, z) => { const { player, boat } = __game, at = boat.toWorld(x, z); player.placeAt(0, 0, 0); player.pos.set(at.x, boat.heightOf(x, 0.3, z), at.z); player.update(1 / 60); };
    }, [name, color, view]);
    await page.waitForFunction(() => __game.session.selfId);
    return page;
  };
  const a = await open('Anna', 1, VIEW.range[0]), b = await open('Bruno', 3, VIEW.range[1]);

  // ---------- ta sama mapa ----------
  // Każda strona pyta w innej kolejności i ma inną odległość rysowania, a Bruno chodził już po lądzie.
  await b.evaluate(({ x, z }) => { const { island, player } = __game; for (const k of [-600, 0, 500]) island.prepare({ x: x + k, y: 0, z: z + k * 2 }); island.prepare(player.pos); }, LAND);
  const mapOf = (page, back) => page.evaluate(([LAND, FLORA, HALF, back]) => {
    const { world } = __game, heights = [], trees = [], spots = [];
    for (let i = 0; i < 6000; i++) spots.push(i);
    if (back) spots.reverse();
    for (const i of spots) heights[i] = world.heightAt(LAND.x + ((i * 733.37) % (2 * HALF[0])) - HALF[0], LAND.z + ((i * 419.71) % (2 * HALF[1])) - HALF[1]);
    const from = [LAND.x, LAND.z].map((v, q) => Math.floor((v - HALF[q]) / FLORA.tile)), [count, rows] = HALF.map((v) => Math.ceil((2 * v) / FLORA.tile) + 1);
    const order = Array.from({ length: count * rows }, (_, i) => i);
    if (back) order.reverse();
    for (const i of order) trees[i] = world.floraTile(from[0] + (i % count), from[1] + Math.floor(i / count));
    window.flora = trees.flat();
    return { heights: heights.join(), trees: JSON.stringify(trees), count: Object.groupBy ? Object.fromEntries(Object.entries(Object.groupBy(window.flora, (o) => o.kind)).map(([k, v]) => [k, v.length])) : {} };
  }, [LAND, FLORA, HALF, back]);
  const [mapA, mapB] = await Promise.all([mapOf(a, false), mapOf(b, true)]);
  check('teren i rośliny kontynentu takie same na dwóch stronach', mapA.heights === mapB.heights && mapA.trees === mapB.trees, `6000 wysokości i wszystkie rośliny: ${JSON.stringify(mapA.count)}, widok ${VIEW.range.join(' i ')} m`);

  const shape = await a.evaluate(([LAND, small, HALF]) => {
    const { world } = __game, out = { area: 0, top: 0, low: 99, grass: 9, west: 0, east: 0, north: 1e9, south: 0, gap: 1e9, steep: 0, flat: [], beaches: [], pairs: 9, wet: 9, sands: 0, desert: 0, snow: 0, lakes: [] };
    for (let x = -HALF[0]; x <= HALF[0]; x += 6) for (let z = -HALF[1]; z <= HALF[1]; z += 6) {
      const X = LAND.x + x, Z = LAND.z + z, inland = world.shoreDistance(X, Z);
      if (inland <= 0) continue;
      const h = world.heightAt(X, Z);
      out.area += 36;
      if (h > 60 && world.surfaceAt(X, Z) === 'sand') out.snow += 36;
      if (h < 30 && inland > 25 && z > 700 && world.surfaceAt(X, Z) === 'sand') out.desert += 36;
      out.top = Math.max(out.top, h);
      if (inland > 40) out.low = Math.min(out.low, h);
      if (world.surfaceAt(X, Z) === 'grass') out.grass = Math.min(out.grass, h - world.waveTop(X, Z));
      [out.west, out.east, out.north, out.south] = [Math.min(out.west, x), Math.max(out.east, x), Math.min(out.north, z), Math.max(out.south, z)];
      for (const s of small) out.gap = Math.min(out.gap, Math.hypot(X - s.x, Z - s.z) - (s.radius ?? 78));
      out.steep = Math.max(out.steep, Math.abs(world.heightAt(X + 1, Z) - h), Math.abs(world.heightAt(X, Z + 1) - h));
    }
    for (const m of LAND.meadows) {
      let low = 99, high = -99;
      for (let i = 0; i < 400; i++) { const r = m.radius * Math.sqrt(i / 400), h = world.heightAt(LAND.x + m.x + Math.cos(i * 2.4) * r, LAND.z + m.z + Math.sin(i * 2.4) * r); low = Math.min(low, h); high = Math.max(high, h); }
      out.flat.push([high - low, window.flora.filter((o) => Math.hypot(o.x - LAND.x - m.x, o.z - LAND.z - m.z) < m.radius).length]);
    }
    // Jeziora: cała woda wewnątrz linii brzegu, tylko małe fale, a dookoła suchy ląd.
    for (const line of LAND.lakes) {
      const xs = line.map((p) => p[0]), zs = line.map((p) => p[1]), lake = { area: 0, deep: 0, wave: 0, long: Math.max(...line.flatMap((p) => line.map((q) => Math.hypot(p[0] - q[0], p[1] - q[1])))) };
      for (let x = Math.min(...xs) - 30; x < Math.max(...xs) + 30; x += 2) for (let z = Math.min(...zs) - 30; z < Math.max(...zs) + 30; z += 2) {
        const X = LAND.x + x, Z = LAND.z + z;
        if (world.shoreDistance(X, Z) >= 0) continue;
        lake.area += 4;
        lake.deep = Math.min(lake.deep, world.heightAt(X, Z));
        lake.wave = Math.max(lake.wave, world.waveTop(X, Z));
      }
      out.lakes.push(lake);
    }
    // Szerokość piasku od linii wody w środku każdej plaży.
    for (const spot of LAND.beaches) {
      let x = LAND.x + spot.x, z = LAND.z + spot.z, wide = 0;
      const d = world.shoreDistance, slope = () => { const gx = d(x + 1, z) - d(x - 1, z), gz = d(x, z + 1) - d(x, z - 1), size = Math.hypot(gx, gz) || 1; return [gx / size, gz / size]; };
      for (let i = 0; i < 3000 && Math.abs(d(x, z)) > 0.1; i++) { const [gx, gz] = slope(), way = -Math.sign(d(x, z)) * 0.1; x += gx * way; z += gz * way; }
      const [gx, gz] = slope();
      for (let k = 0.5; k < 60 && world.surfaceAt(x + gx * k, z + gz * k) === 'sand'; k += 0.5) wide = k;
      out.beaches.push(wide);
    }
    // Najwęższe przejście między sąsiednimi roślinami, z siatki pól 6 m.
    const cells = new Map();
    for (const o of window.flora) { const key = `${Math.floor(o.x / 6)},${Math.floor(o.z / 6)}`; cells.set(key, [...(cells.get(key) ?? []), o]); out.wet = Math.min(out.wet, world.heightAt(o.x, o.z)); }
    for (const o of window.flora) for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const p of cells.get(`${Math.floor(o.x / 6) + i},${Math.floor(o.z / 6) + j}`) ?? []) if (p !== o) out.pairs = Math.min(out.pairs, Math.hypot(o.x - p.x, o.z - p.z) - o.radius - p.radius);
    return out;
  }, [LAND, ISLANDS.filter((s) => !s.continent), HALF]);
  check('kontynent ma ok. 2,2 x 3,3 km i leży 250-500 m od małych wysp', shape.east - shape.west > 2000 && shape.east - shape.west < 2500 && shape.south - shape.north > 3000 && shape.south - shape.north < 3600 && shape.area > 4e6 && shape.gap > 250 && shape.gap < 500,
    `${(shape.east - shape.west).toFixed(0)} x ${(shape.south - shape.north).toFixed(0)} m, ${(shape.area / 1e6).toFixed(2)} km², najbliżej małych wysp ${shape.gap.toFixed(0)} m`);
  check('są wysokie wzgórza, a w głębi lądu nigdzie nie ma wody', shape.top > 120 && shape.low > 0.8 && shape.grass > 0.3, `najwyżej ${shape.top.toFixed(0)} m, najniżej ${shape.low.toFixed(1)} m, trawa ${(shape.grass * 100).toFixed(0)} cm nad falą, największe nachylenie ${(shape.steep * 100).toFixed(0)}%`);
  check('trzy jeziora różnej wielkości, spokojne i do pływania', shape.lakes.length === 3 && shape.lakes.every((l) => l.area > 3000 && l.deep < -2.5 && l.wave < 0.15) && shape.lakes[0].area > 2 * shape.lakes[2].area, shape.lakes.map((l) => `${l.long.toFixed(0)} m, ${(l.area / 1e4).toFixed(1)} ha, ${(-l.deep).toFixed(1)} m głębokości`).join('; '));
  check('jest śnieg w górach i pustynia na południu', shape.snow > 3e4 && shape.desert > 4e5, `śnieg ${(shape.snow / 1e4).toFixed(0)} ha, pustynia ${(shape.desert / 1e4).toFixed(0)} ha`);
  check('polany pod budowę są płaskie i puste', shape.flat.every(([high, things]) => high < 2 && things === 0), shape.flat.map(([high]) => `${high.toFixed(1)} m`).join(', '));
  check('plaże są szerokie', shape.beaches.every((wide) => wide >= 9), shape.beaches.map((v) => `${v} m`).join(', '));
  check('między drzewami i kamieniami da się przejść, żadne nie stoi w wodzie', shape.pairs > 0.8 && shape.wet > 0, `najwęziej ${shape.pairs.toFixed(2)} m, gracz ma 0,8 m`);

  // ---------- narysowany teren ----------
  const drawn = await b.evaluate(([LAND, PEAK, LAKE]) => {
    const { island, player, world, scene } = __game, out = { worst: 0, points: 0, holes: [], shown: 0, geometries: [] }, meadow = LAND.meadows[1];
    __game.paused = true;
    for (const [x, z] of [[LAND.x + PEAK.x, LAND.z + PEAK.z], [LAND.x + meadow.x, LAND.z + meadow.z], [LAND.x + LAND.beaches[0].x, LAND.z + LAND.beaches[0].z], [LAND.x + LAKE[0], LAND.z + LAKE[1]]]) {
      player.placeAt(x, z, 0);
      island.prepare(player.pos);
      const chunks = scene.children.filter((m) => m.isMesh && m.geometry.attributes.normal?.itemSize === 4 && m.geometry.drawRange.count < 1e6);
      out.shown = Math.max(out.shown, chunks.length);
      for (const m of chunks.filter((m) => m.castShadow)) {
        const p = m.geometry.attributes.position;
        for (let i = 0; i < m.geometry.drawRange.count; i += 3) { // środek ścianki, bez fartuchów
          const [cx, cz, y] = ['getX', 'getZ', 'getY'].map((get) => (p[get](i) + p[get](i + 1) + p[get](i + 2)) / 3), area = Math.abs((p.getX(i + 1) - p.getX(i)) * (p.getZ(i + 2) - p.getZ(i)) - (p.getX(i + 2) - p.getX(i)) * (p.getZ(i + 1) - p.getZ(i)));
          if (area < 0.1) continue;
          out.points++;
          out.worst = Math.max(out.worst, Math.abs(world.heightAt(m.position.x + cx, m.position.z + cz) - y));
        }
      }
      // Pionowy promień w wielu miejscach dookoła musi trafić w jakiś kawałek: nie ma dziur.
      for (let i = 0; i < 160; i++) {
        const r = 4 + (i / 160) ** 2 * 1200, px = x + Math.cos(i * 2.4) * r, pz = z + Math.sin(i * 2.4) * r;
        if (world.shoreDistance(px, pz) < 5 || pz < 250) continue; // małe wyspy mają własną siatkę
        const inside = chunks.some((m) => {
          const p = m.geometry.attributes.position, lx = px - m.position.x, lz = pz - m.position.z;
          if (Math.hypot(lx, lz) > m.geometry.boundingSphere.radius) return false;
          for (let t = 0; t < m.geometry.drawRange.count; t += 3) {
            const side = (q, s) => (p.getX(s) - p.getX(q)) * (lz - p.getZ(q)) - (p.getZ(s) - p.getZ(q)) * (lx - p.getX(q)), e = [side(t, t + 1), side(t + 1, t + 2), side(t + 2, t)];
            if ((e.every((v) => v >= -1e-3) || e.every((v) => v <= 1e-3)) && Math.abs(e[0] + e[1] + e[2]) > 0.1) return true;
          }
          return false;
        });
        if (!inside) out.holes.push([px, pz].map(Math.round));
      }
    }
    return out;
  }, [LAND, PEAK, LAKES[0]]);
  check('najbliższy teren jest narysowany dokładnie tam, gdzie liczą go zasady, i nie ma dziur', drawn.worst < 0.001 && drawn.points > 20000 && drawn.holes.length === 0, `${drawn.points} ścianek, różnica do ${(drawn.worst * 1000).toFixed(3)} mm, dziur ${drawn.holes.length} ${drawn.holes.join(' ')}`);

  // ---------- przejście przez ląd ----------
  const walks = await Promise.all([
    // Z północy na południe, w poprzek przez jezioro i górę, na szczyt i z powrotem, przez pustynię i na oba półwyspy.
    [a, [[-20, -1270, 420, 1560], [-780, -1000, 830, -1010], [PEAK.x, PEAK.z, 350, -100]]],
    [b, [[DESERT.x, DESERT.z, PEAK.x, PEAK.z], [-40, 1200, 660, 1330], [-960, 480, -200, -400], [990, -200, 760, 700]]],
  ].map(([page, ways]) => page.evaluate(([LAND, ways]) => {
    const { player, world } = __game, out = [];
    __game.paused = true;
    for (const [x0, z0, x1, z1] of ways) {
      const goal = { x: LAND.x + x1, z: LAND.z + z1 }, r = { time: 0, feet: 0, slow: 0, length: Math.hypot(x1 - x0, z1 - z0), left: 0, under: 9 };
      player.placeAt(LAND.x + x0, LAND.z + z0, 0);
      player.keys.add('KeyW');
      let still = 0, turn = 0, lastX = player.pos.x, lastZ = player.pos.z;
      for (let i = 0; i < 40000; i++) {
        const { pos, vel } = player, dx = goal.x - pos.x, dz = goal.z - pos.z;
        if (Math.hypot(dx, dz) < 8) break;
        if (Math.hypot(vel.x, vel.z) < 3.5) turn = 25;
        player.view.yaw = Math.atan2(dx, dz) + (turn-- > 0 ? 1.1 : 0);
        player.fighter.stamina = player.fighter.health = 100; // zatokę w poprzek trasy przepływa
        player.update(1 / 30);
        r.time += 1 / 30;
        if (player.grounded && !player.swimming) r.feet = Math.max(r.feet, Math.abs(pos.y - world.supportAt(pos.x, pos.z, pos.y).height));
        r.under = Math.min(r.under, pos.y - world.heightAt(pos.x, pos.z));
        if (i % 60 === 59) { still = Math.hypot(pos.x - lastX, pos.z - lastZ) < 0.5 ? still + 2 : 0; r.slow = Math.max(r.slow, still); [lastX, lastZ] = [pos.x, pos.z]; }
      }
      player.keys.clear();
      r.left = Math.hypot(goal.x - player.pos.x, goal.z - player.pos.z);
      out.push(r);
    }
    return out;
  }, [LAND, ways])));
  const all = walks.flat();
  check('przejście przez kontynent 7 trasami, także na ośnieżony szczyt i przez pustynię, bez utknięcia i wpadania pod teren', all.every((r) => r.left < 8 && r.slow <= 2 && r.feet < 1e-6 && r.under > -1e-6), all.map((r) => `${r.length.toFixed(0)} m w ${(r.time / 60).toFixed(1)} min`).join(', '));

  // ---------- jeziora ----------
  const swims = await a.evaluate(([LAND, LAKES]) => {
    const { player, world } = __game, d = world.shoreDistance;
    __game.paused = true;
    return LAKES.map(([lx, lz]) => {
      const x = LAND.x + lx, z = LAND.z + lz, out = { swam: 0, low: 100, jump: 0, sound: 0 };
      let west = x, east = x;
      while (d(west, z) < 6) west -= 0.5;
      while (d(east, z) < 6) east += 0.5;
      player.placeAt(west, z, Math.PI / 2);
      player.fighter.stamina = player.fighter.health = 100;
      const dry = !player.swimming;
      player.keys.add('KeyW');
      let last = player.pos.y;
      for (let t = 0; t < 240 && player.pos.x < east; t += 1 / 60) {
        player.view.yaw = Math.atan2(east + 4 - player.pos.x, z - player.pos.z);
        player.fighter.health = 100;
        __game.step(1 / 60);
        if (player.swimming) { out.swam += 1 / 60; out.low = Math.min(out.low, player.fighter.stamina); }
        out.jump = Math.max(out.jump, Math.abs(player.pos.y - last));
        last = player.pos.y;
      }
      player.keys.clear();
      return { ...out, dry, out: player.pos.x >= east && !player.swimming };
    });
  }, [LAND, LAKES]);
  check('do każdego jeziora da się wejść, przepłynąć je i wyjść', swims.every((s) => s.dry && s.out && s.swam > 5 && s.low < 95 && s.jump < 0.3), swims.map((s) => `${s.swam.toFixed(0)} s pływania`).join(', '));
  const drowned = await a.evaluate(([LAND, LAKE]) => {
    const { player } = __game;
    player.placeAt(LAND.x + LAKE[0], LAND.z + LAKE[1], 0);
    steps(1);
    const swimming = player.swimming;
    player.fighter.stamina = 0;
    player.fighter.health = 3;
    steps(2);
    const dead = player.fighter.dead;
    steps(5);
    return { swimming, dead, home: Math.hypot(player.pos.x, player.pos.z) };
  }, [LAND, LAKES[0]]);
  check('w jeziorze można utonąć, a odrodzenie jest na głównej wyspie', drowned.swimming && drowned.dead && drowned.home < 45, JSON.stringify(drowned));

  // ---------- pamięć ----------
  const memory = await b.evaluate((LAND) => {
    const { island, renderer, scene, camera } = __game, seen = [];
    for (let i = 0; i < 700; i++) {
      const t = i / 70;
      island.prepare({ x: LAND.x + Math.cos(t) * 550, y: 0, z: LAND.z + Math.sin(t * 1.3) * 1100 });
      if (i % 5 === 0) renderer.render(scene, camera);
      if (i % 100 === 99) seen.push(renderer.info.memory.geometries, island.terrain.stats.nodes, island.flora.stats.tiles);
    }
    return seen;
  }, LAND);
  const geometries = memory.filter((_, i) => i % 3 === 0);
  check('kawałki za graczem są zwalniane', Math.max(...geometries.slice(2)) < 1.25 * Math.max(...geometries.slice(0, 2)) && Math.max(...geometries) < 700, `geometrii na karcie: ${geometries.join(', ')}`);

  // ---------- razem ----------
  await a.evaluate(() => { __game.paused = false; __game.player.placeAt(14, 2, 1); });
  const meadow = { x: LAND.x + LAND.meadows[1].x, z: LAND.z + LAND.meadows[1].z };
  await b.evaluate(({ x, z }) => { __game.paused = false; __game.player.placeAt(x, z, 0); }, meadow);
  await a.waitForFunction(({ x, z }) => { const [o] = __game.remotes.positions(); return o && Math.hypot(o.x - x, o.z - z) < 0.05; }, meadow);
  const apart = await a.evaluate(() => { const [o] = __game.remotes.positions(); return { gap: Math.abs(o.y - __game.world.heightAt(o.x, o.z)), far: Math.hypot(o.x - __game.player.pos.x, o.z - __game.player.pos.z) }; });
  check('gracz w wiosce widzi drugiego na kontynencie we właściwym miejscu', apart.gap < 0.02 && apart.far > 1000, `${apart.far.toFixed(0)} m stąd, stopy ${(apart.gap * 100).toFixed(1)} cm od ziemi`);
  // Kolizje działają także daleko od miejsca, które ta strona rysuje.
  const solid = await a.evaluate(() => { const { world } = __game; let deep = 0, blocked = 0; const some = window.flora.filter((o, i) => i % 97 === 0 && o.kind !== 'rock'); for (const o of some) { const pos = { x: o.x - o.radius - 2, y: world.heightAt(o.x, o.z), z: o.z }; world.moveWithCollisions(pos, 2.5, 0); deep = Math.max(deep, o.radius + 0.4 - Math.hypot(pos.x - o.x, pos.z - o.z)); if (world.arrowBlocked(o.x, o.top - 3 * o.scale, o.z)) blocked++; } return { deep, blocked, count: some.length }; });
  check('kolizje działają z dala od gracza, który je liczy', solid.deep < 0.001 && solid.blocked === solid.count && solid.count > 50, `${solid.count} drzew`);

  // Łódź przy plaży kontynentu, na niej Bruno, a Celina dołącza w wiosce.
  const landing = await b.evaluate(async (LAND) => {
    const { windAt } = await import('/src/sailing.js'), { boat, player, seaClock, world } = __game, spot = LAND.beaches[0];
    __game.paused = true;
    Object.assign(boat.state, { x: 60, z: 330, yaw: 0, vx: 0, vz: 0 });
    boat.update(1 / 60, seaClock.time);
    board(0, -2.4);
    player.useBoat();
    boat.shiftGear(1);
    let sailed = 0;
    for (; sailed < 400; sailed += 1 / 60) { // na wiosłach prosto na plażę
      const { state } = boat, want = Math.atan2(LAND.x + spot.x - state.x, LAND.z + spot.z + 60 - state.z), turn = Math.atan2(Math.sin(want - state.yaw), Math.cos(want - state.yaw));
      player.keys.clear();
      if (Math.abs(turn) > 0.04) player.keys.add(turn > 0 ? 'KeyA' : 'KeyD');
      __game.step(1 / 60);
      if (sailed > 20 && Math.hypot(state.vx, state.vz) < 0.1) break;
    }
    player.keys.clear();
    const out = { sailed, steered: player.steering, speed: Math.hypot(boat.state.vx, boat.state.vz), shore: -world.shoreDistance(boat.state.x, boat.state.z) };
    player.useBoat();
    // Skok przez burtę i na plażę.
    player.view.yaw = 0;
    player.keys.add('KeyW');
    steps(14, (t) => { player.fighter.stamina = 100; if (player.aboard && t > 0.5) player.jump(); });
    player.keys.clear();
    out.ashore = !player.aboard && !player.swimming && world.shoreDistance(player.pos.x, player.pos.z) > 2;
    __game.paused = false;
    return out;
  }, LAND);
  check('łódź staje przy plaży, a gracz schodzi na ląd', landing.speed < 0.1 && landing.steered && landing.ashore, `${landing.sailed.toFixed(0)} s na wiosłach, stoi ${landing.shore.toFixed(1)} m od linii wody`);
  // Fiord: łódź wpływa do końca, zawraca w środku i wypływa, a po drodze nie grzęźnie.
  const fjord = await a.evaluate(async () => {
    const { sail } = await import('/src/sailing.js'), { world } = __game, out = { stuck: 0, deepest: -1e9 }, boat = { x: -790, z: 1322, yaw: Math.PI / 2, vx: 0, vz: 0, turn: 0, rudder: 0, gear: 2 };
    const goals = [[-560, 1325], [-400, 1325], [-240, 1325], [-400, 1325], [-560, 1325], [-790, 1322]];
    let last = 0;
    for (let t = 0; t < 900 && goals.length; t += 1 / 60) {
      const [gx, gz] = goals[0], want = Math.atan2(gx - boat.x, gz - boat.z), turn = Math.atan2(Math.sin(want - boat.yaw), Math.cos(want - boat.yaw));
      sail(boat, Math.abs(turn) > 0.04 ? Math.sign(turn) : 0, boat.yaw, 1 / 60, { boxes: [], circles: [] });
      out.deepest = Math.max(out.deepest, boat.x);
      if (t > 10 && Math.hypot(boat.vx, boat.vz) < 0.2) out.stuck += 1 / 60;
      if (Math.hypot(gx - boat.x, gz - boat.z) < 14) goals.shift();
      last = t;
    }
    return { ...out, left: goals.length, time: last, shore: -world.shoreDistance(boat.x, boat.z) };
  });
  check('łódź wpływa do fiordu, zawraca i wypływa', fjord.left === 0 && fjord.stuck < 1, JSON.stringify(fjord));
  const c = await open('Celina', 5, VIEW.distance);
  await c.waitForFunction(() => __game.remotes.positions().length === 2 && __game.boat.owner);
  await c.waitForTimeout(1500);
  const place = (page) => page.evaluate(() => { const { x, z } = __game.boat.state; return { boat: [x, z], me: [__game.player.pos.x, __game.player.pos.z, __game.player.pos.y], others: __game.remotes.positions().map((p) => [p.x, p.z, p.y]) }; });
  const [fromB, fromC] = await Promise.all([place(b), place(c)]), away = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);
  check('kto dołącza, widzi łódź i gracza na kontynencie', away(fromB.boat, fromC.boat) < 0.3 && fromC.others.some((p) => away(p, fromB.me) < 0.05 && Math.abs(p[2] - fromB.me[2]) < 0.05) && Math.hypot(fromC.me[0], fromC.me[1]) < 60, `łódź ${away(fromB.boat, fromC.boat).toFixed(2)} m różnicy, sam jest na głównej wyspie`);
  const back = await b.evaluate(() => {
    const { player, boat } = __game;
    __game.paused = true;
    const at = boat.toWorld(1.9, 0.5);
    player.placeAt(at.x, at.z, 0);
    steps(0.3);
    const swam = player.swimming, action = player.boatAction();
    player.useBoat();
    steps(1);
    const aboard = player.aboard;
    player.keys.add('KeyW');
    // Najpierw na środek pokładu za masztem, potem przejściem między ławkami na dziób.
    steps(4, (t) => { const goal = boat.toWorld(t < 1 ? 0.4 : 0, t < 1 ? 0.9 : 3.4); player.view.yaw = Math.atan2(goal.x - player.pos.x, goal.z - player.pos.z); });
    player.keys.clear();
    const onDeck = player.aboard, local = boat.toLocal(player.pos.x, player.pos.z);
    __game.paused = false;
    return { swam, action, aboard, onDeck, z: local.z };
  });
  check('powrót na łódź i chodzenie po pokładzie', back.action === 'climb' && back.aboard && back.onDeck && back.z > 2, JSON.stringify(back));

  // ---------- walka i łuk na kontynencie ----------
  await b.evaluate(({ x, z }) => __game.player.placeAt(x, z, 0), meadow);
  await c.evaluate(({ x, z }) => __game.player.placeAt(x, z + 1.5, Math.PI), meadow);
  await c.bringToFront();
  await b.waitForFunction(({ x, z }) => __game.remotes.positions().some((p) => Math.hypot(p.x - x, p.z - z - 1.5) < 0.2), meadow);
  await b.bringToFront();
  await b.waitForTimeout(300);
  await b.evaluate(() => { __game.player.view.yaw = 0; __game.player.view.pitch = 0.1; __game.player.attack(false); });
  await c.waitForFunction(() => __game.player.fighter.health === 85).catch(() => {});
  check('cios mieczem na kontynencie', (await c.evaluate(() => __game.player.fighter.health)) === 85);
  const arrow = await b.evaluate(async () => {
    const { player, world, arrows } = __game, { x, z } = player.pos;
    const open = (o, ax, az) => { for (let k = 0; k < 1; k += 0.02) { const px = ax + (o.x - ax) * k, pz = az + (o.z - az) * k; if (Math.hypot(o.x - px, o.z - pz) > o.radius + 0.5 && window.flora.some((q) => q !== o && Math.hypot(q.x - px, q.z - pz) < q.radius + 0.8)) return false; } return Math.abs(world.heightAt(ax, az) - world.heightAt(o.x, o.z)) < 0.6; };
    for (const o of window.flora.filter((o) => o.kind === 'oak').sort((p, q) => Math.hypot(p.x - x, p.z - z) - Math.hypot(q.x - x, q.z - z)).slice(0, 200)) if (open(o, o.x - 9, o.z)) {
      player.setWeapon('bow');
      player.placeAt(o.x - 9, o.z, Math.PI / 2);
      window.goal = o;
      return true;
    }
    return arrows === null;
  });
  await b.waitForTimeout(500);
  const stuck = await b.evaluate(async () => {
    const { player, camera, arrows } = __game, o = window.goal, frame = () => new Promise(requestAnimationFrame);
    for (let i = 0; i < 40; i++) { const t = { x: o.x - camera.position.x, y: o.base + 2.6 * o.scale - camera.position.y, z: o.z - camera.position.z }; player.view.yaw = Math.atan2(t.x, t.z); player.view.pitch = -Math.atan2(t.y, Math.hypot(t.x, t.z)); await frame(); }
    player.pressAttack('test', false);
    await new Promise((d) => setTimeout(d, 1300));
    player.releaseAttack('test');
    await new Promise((d) => setTimeout(d, 700));
    const hit = arrows.list.find((s) => s.stuck);
    return hit ? Math.hypot(hit.pos.x - o.x, hit.pos.z - o.z) / o.scale : 99;
  });
  await a.waitForTimeout(300);
  const seen = await c.evaluate(() => __game.arrows.list.filter((s) => s.stuck).map((s) => [s.pos.x, s.pos.z]));
  const own = await b.evaluate(() => __game.arrows.list.filter((s) => s.stuck).map((s) => [s.pos.x, s.pos.z]));
  check('strzała wbija się w drzewo, a inni widzą ją w tym samym miejscu', arrow && stuck < 1.9 && seen.length === 1 && away(seen[0], own[0]) < 0.05, `${stuck.toFixed(2)} m od środka pnia`);

  // ---------- odradzanie i granica ----------
  const spawns = await b.evaluate(() => { const { player } = __game, far = []; for (let i = 0; i < 40; i++) { player.spawn(__game.remotes.positions()); far.push(Math.hypot(player.pos.x, player.pos.z)); } return Math.max(...far); });
  check('odradzanie tylko na głównej wyspie', spawns < 45);
  const wall = await a.evaluate(async (WALL) => {
    const { sail } = await import('/src/sailing.js'), { player, world } = __game, out = { player: -99, boat: -99, moved: 99 };
    __game.paused = true;
    for (let i = 0; i < 24; i++) {
      const t = (i / 24) * Math.PI * 2, nx = Math.sin(t), nz = Math.cos(t);
      player.placeAt(WALL.x + nx * (WALL.radius - 6), WALL.z + nz * (WALL.radius - 6), t + 0.5);
      player.keys.add('KeyW');
      for (let k = 0; k < 360; k++) { player.fighter.stamina = 100; player.update(1 / 60); out.player = Math.max(out.player, world.beyondLimit(player.pos.x, player.pos.z)); }
      player.keys.clear();
      const boat = { x: WALL.x + nx * (WALL.radius - 40), z: WALL.z + nz * (WALL.radius - 40), yaw: t + 0.5, vx: nx * 7, vz: nz * 7, turn: 0, rudder: 0, gear: 3 };
      for (let k = 0; k < 1200; k++) { sail(boat, 0, boat.yaw, 1 / 60, { boxes: [], circles: [] }); out.boat = Math.max(out.boat, world.beyondLimit(boat.x, boat.z)); }
    }
    __game.paused = false;
    return out;
  }, WALL);
  check('granica zatrzymuje gracza i łódź', wall.player <= 0.001 && wall.player > -0.5 && wall.boat < 0 && wall.boat > -6, `gracz ${wall.player.toFixed(3)} m, środek łodzi ${wall.boat.toFixed(1)} m od granicy`);

  // ---------- suwak ----------
  await a.bringToFront();
  await a.evaluate(() => { __game.ui.showPause(); });
  await a.click('#pause [data-open="settings"]');
  const slide = (value) => a.evaluate((value) => { const input = document.querySelector('#distance'); input.value = value; input.dispatchEvent(new Event('input', { bubbles: true })); return { text: document.querySelector('#view output').textContent, view: __game.island.view, fog: __game.scene.fog.far, height: __game.world.heightAt(400, 1000) }; }, value);
  const low = await slide(VIEW.range[0]), high = await slide(1200);
  await a.screenshot({ path: `${shots}ustawienia.png` });
  await a.reload();
  await a.waitForFunction(() => window.__game, null, { timeout: 30000 });
  const kept = await a.evaluate(() => [__game.island.view, document.querySelector('#distance').value]);
  check('suwak działa od razu, pokazuje metry i zostaje zapamiętany', low.text === `${VIEW.range[0]} m` && low.view === VIEW.range[0] && high.fog === 1200 && high.text === '1200 m' && low.height === high.height && kept[0] === 1200 && kept[1] === '1200');
});
