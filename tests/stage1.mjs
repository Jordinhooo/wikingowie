// Sprawdza wyspę i chodzenie w prawdziwej przeglądarce (Chrome albo Edge z tego komputera).
// Uruchomienie: npm test. Zrzuty ekranu trafiają do tests/shots.
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

const shots = fileURLToPath(new URL('./shots/', import.meta.url));
mkdirSync(shots, { recursive: true });
const server = await createServer({
  root: fileURLToPath(new URL('..', import.meta.url)), logLevel: 'error', server: { port: 5199, strictPort: false, hmr: false },
});
await server.listen();
const url = server.resolvedUrls.local[0];
const launch = (channel) => chromium.launch({ channel, args: ['--ignore-gpu-blocklist', '--enable-gpu'] });
const browser = await launch('chrome').catch(() => launch('msedge'));

let failed = 0;
const problems = [];
function check(name, ok, detail) {
  if (!ok) failed++;
  console.log(`${ok ? 'OK  ' : 'BŁĄD'} ${name}: ${detail}`);
}

async function openGame() {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on('console', (m) => { if (m.type() === 'error') problems.push(m.text()); });
  page.on('pageerror', (e) => problems.push(e.message));
  await page.goto(url);
  await page.waitForFunction(() => window.__game, null, { timeout: 30000 });
  return page;
}

try {
  const page = await openGame();
  const mapOf = (p) => p.evaluate(() => JSON.stringify(__game.world.obstacles));

  // ---------- prawdziwa klawiatura i mysz ----------
  const position = () => page.evaluate(() => ({ x: __game.player.pos.x, z: __game.player.pos.z, yaw: __game.player.view.yaw }));
  const hold = async (keys, ms) => {
    await page.evaluate(() => __game.player.placeAt(0, 0, 0));
    for (const k of keys) await page.keyboard.down(k);
    await page.waitForTimeout(ms);
    const state = await page.evaluate(() => {
      const { player, viking } = __game, w = (a) => a.getEffectiveWeight();
      return {
        x: player.pos.x, z: player.pos.z, speed: Math.hypot(player.vel.x, player.vel.z),
        idle: w(viking.actions.idle), walk: w(viking.actions.walk), run: w(viking.actions.run),
      };
    });
    for (const k of keys) await page.keyboard.up(k);
    return state;
  };
  const show = (s) => `x=${s.x.toFixed(2)} z=${s.z.toFixed(2)} v=${s.speed.toFixed(2)} idle/walk/run=${[s.idle, s.walk, s.run].map((v) => v.toFixed(2)).join('/')}`;

  await page.mouse.click(640, 300);
  await page.waitForTimeout(300);
  const locked = await page.evaluate(() => document.pointerLockElement?.id === 'game' && document.querySelector('#hint').hidden);
  check('kliknięcie łapie mysz i chowa podpowiedź', locked, String(locked));
  await page.mouse.move(640, 300);
  const before = await position();
  await page.mouse.move(840, 300, { steps: 10 });
  await page.waitForTimeout(100);
  const after = await position();
  check('mysz w prawo obraca w prawo', after.yaw < before.yaw - 0.2, `${before.yaw.toFixed(2)} -> ${after.yaw.toFixed(2)}`);

  const still = await hold([], 700);
  check('bez klawiszy: Idle', still.idle > 0.95 && still.speed < 0.05, show(still));
  const w = await hold(['KeyW'], 900);
  check('W: bieg do przodu', w.z > 3 && Math.abs(w.x) < 0.05 && w.run > 0.95 && Math.abs(w.speed - 5) < 0.1, show(w));
  const slow = await hold(['ShiftLeft', 'KeyW'], 1100);
  check('Shift+W: chód', slow.z > 1.5 && slow.walk > 0.95 && Math.abs(slow.speed - 2.2) < 0.1, show(slow));
  const s = await hold(['KeyS'], 700);
  check('S: do tyłu', s.z < -2, show(s));
  // Przy yaw = 0 kamera patrzy w +Z, więc prawa strona ekranu to -X.
  const a = await hold(['KeyA'], 700), d = await hold(['KeyD'], 700);
  check('A w lewo, D w prawo', a.x > 2 && d.x < -2, `A x=${a.x.toFixed(2)}, D x=${d.x.toFixed(2)}`);
  const diagonal = await hold(['KeyW', 'KeyD'], 900);
  check('po skosie nie szybciej', Math.abs(diagonal.speed - 5) < 0.1, show(diagonal));

  const fps = await page.evaluate(() => new Promise((done) => {
    let n = 0; const start = performance.now();
    const tick = () => (++n < 120 ? requestAnimationFrame(tick) : done(n / ((performance.now() - start) / 1000)));
    requestAnimationFrame(tick);
  }));
  const load = await page.evaluate(() => ({ calls: __game.renderer.info.render.calls, triangles: __game.renderer.info.render.triangles }));
  check('płynność', fps > 50, `${fps.toFixed(0)} FPS, ${load.calls} wywołań, ${load.triangles} trójkątów z cieniami`);

  // ---------- ściana i przeszkody, symulacja z przyspieszonym czasem ----------
  // Każda symulacja ma własną kartę, więc liczą się równolegle.
  const simulate = async (run) => {
    const tab = await openGame();
    await tab.evaluate(() => { __game.paused = true; });
    const result = await tab.evaluate(run);
    await tab.close();
    return result;
  };

  const wallRun = simulate(() => {
    const { player, world } = __game, r = () => Math.hypot(player.pos.x, player.pos.z);
    let maxRadius = 0, minReached = 99, minSlide = 99, deepest = 0, runs = 0;
    for (const dt of [1 / 60, 0.1])
      for (const keys of [['KeyW'], ['KeyW', 'KeyD'], ['KeyW', 'KeyA']])
        for (let i = 0; i < 72; i++) {
          const angle = (i / 72) * Math.PI * 2;
          player.placeAt(Math.sin(angle) * 44.5, Math.cos(angle) * 44.5, angle);
          const from = Math.atan2(player.pos.x, player.pos.z);
          keys.forEach((k) => player.keys.add(k));
          for (let t = 0; t < 2.5; t += dt) { player.update(dt); maxRadius = Math.max(maxRadius, r()); }
          player.keys.clear();
          minReached = Math.min(minReached, r());
          deepest = Math.min(deepest, player.pos.y);
          const turned = Math.atan2(player.pos.x, player.pos.z) - from;
          if (keys.length > 1) minSlide = Math.min(minSlide, Math.abs(Math.atan2(Math.sin(turned), Math.cos(turned))) * 46);
          runs++;
        }
    for (let i = 0; i < 72; i++) { // bardzo mocny odrzut w stronę morza
      const pos = { x: Math.sin(i) * 45, z: Math.cos(i) * 45 };
      world.moveWithCollisions(pos, Math.sin(i) * 40, Math.cos(i) * 40);
      maxRadius = Math.max(maxRadius, Math.hypot(pos.x, pos.z));
    }
    return { maxRadius, minReached, minSlide, deepest, runs };
  });

  const treesRun = simulate(() => {
    const { player, world } = __game;
    let overlap = 0, runs = 0, touched = 0;
    for (const o of world.obstacles)
      for (const dt of [1 / 60, 0.1])
        for (let i = 0; i < 16; i++) {
          const angle = (i / 16) * Math.PI * 2, start = o.radius + 1.4;
          player.placeAt(o.x + Math.sin(angle) * start, o.z + Math.cos(angle) * start);
          player.view.yaw = Math.atan2(o.x - player.pos.x, o.z - player.pos.z);
          player.keys.add('KeyW');
          let nearest = 99;
          for (let t = 0; t < 0.8; t += dt) {
            player.update(dt);
            for (const other of world.obstacles)
              overlap = Math.max(overlap, other.radius + 0.4 - Math.hypot(player.pos.x - other.x, player.pos.z - other.z));
            nearest = Math.min(nearest, Math.hypot(player.pos.x - o.x, player.pos.z - o.z) - o.radius - 0.4);
          }
          player.keys.clear();
          if (nearest < 0.01) touched++;
          runs++;
        }
    return { overlap, runs, touched, count: world.obstacles.length };
  });
  const wanderRun = simulate(() => {
    const { player, world, camera } = __game, all = ['KeyW', 'KeyA', 'KeyS', 'KeyD'];
    let maxRadius = 0, overlap = 0, footError = 0, cameraUnder = -99, cameraInTree = 0, bad = false, length = 0, seed = 1;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    player.placeAt(0, 0, 0);
    for (let i = 0; i < 18000; i++) {
      if (i % 40 === 0) {
        player.keys.clear();
        all.forEach((k) => { if (random() < (k === 'KeyW' ? 0.8 : 0.25)) player.keys.add(k); });
        player.view.yaw += (random() - 0.5) * 1.6;
        player.view.pitch = random() * 1.2 - 0.15;
      }
      const { x, z } = player.pos;
      player.update(1 / 60);
      const p = player.pos, c = camera.position;
      length += Math.hypot(p.x - x, p.z - z);
      bad ||= ![p.x, p.y, p.z, c.x, c.y, c.z].every(Number.isFinite);
      maxRadius = Math.max(maxRadius, Math.hypot(p.x, p.z));
      footError = Math.max(footError, Math.abs(p.y - world.heightAt(p.x, p.z)));
      cameraUnder = Math.max(cameraUnder, world.heightAt(c.x, c.z) - c.y, -c.y);
      for (const o of world.obstacles) {
        overlap = Math.max(overlap, o.radius + 0.4 - Math.hypot(p.x - o.x, p.z - o.z));
        if (c.y < o.top && Math.hypot(c.x - o.x, c.z - o.z) < o.radius) cameraInTree++;
      }
    }
    player.keys.clear();
    return { maxRadius, overlap, footError, cameraUnder, cameraInTree, bad, length };
  });

  const [wall, trees, wander] = await Promise.all([wallRun, treesRun, wanderRun]);
  check('nie da się wyjść za ścianę', wall.maxRadius <= 46.0001 && wall.minReached > 45.9,
    `${wall.runs} prób i 72 odrzuty, najdalej ${wall.maxRadius.toFixed(4)} m (ściana 46 m), dno ${wall.deepest.toFixed(2)} m`);
  check('po ścianie można się ślizgać', wall.minSlide > 3, `co najmniej ${wall.minSlide.toFixed(1)} m wzdłuż ściany w 2,5 s`);
  check('nie da się wejść w drzewo ani kamień', trees.overlap < 0.001 && trees.touched > trees.runs * 0.95,
    `${trees.count} przeszkód, ${trees.runs} prób, ${trees.touched} zakończonych dotknięciem, największe wejście ${(trees.overlap * 1000).toFixed(2)} mm`);
  check('5 minut losowego biegania', !wander.bad && wander.maxRadius <= 46.0001 && wander.overlap < 0.001 && wander.footError < 1e-6,
    `${wander.length.toFixed(0)} m, najdalej ${wander.maxRadius.toFixed(2)} m, wejście w przeszkodę ${(Math.max(0, wander.overlap) * 1000).toFixed(2)} mm`);
  check('kamera nad ziemią i poza drzewami', wander.cameraUnder < -0.3 && wander.cameraInTree === 0,
    `najniżej ${(-wander.cameraUnder).toFixed(2)} m nad powierzchnią, klatek w drzewie: ${wander.cameraInTree}`);

  // ---------- mapa ----------
  const second = await openGame();
  check('mapa taka sama po każdym wczytaniu', (await mapOf(page)) === (await mapOf(second)), 'porównane wszystkie przeszkody');
  await second.close();
  const map = await page.evaluate(() => {
    const list = __game.world.obstacles;
    return { rocks: list.filter((o) => o.kind === 'rock').length, trees: list.filter((o) => o.kind !== 'rock').length, nearest: Math.min(...list.map((o) => Math.hypot(o.x, o.z))) };
  });
  check('liczba drzew i kamieni, wolna polana', map.trees === 70 && map.rocks === 20 && map.nearest > 10, `${map.trees} drzew, ${map.rocks} kamieni, najbliżej środka ${map.nearest.toFixed(1)} m`);

  // ---------- zrzuty ----------
  await page.evaluate(() => { __game.paused = true; });
  const pose = async (name, setup, arg) => {
    await page.evaluate(setup, arg);
    await page.waitForTimeout(120);
    await page.screenshot({ path: `${shots}${name}.png` });
  };
  const run = (keys, seconds) => pose(`ruch-${keys.join('-') || 'stoi'}`, ([keys, seconds]) => {
    const { player, step } = __game;
    player.placeAt(0, -6, 0); player.view.pitch = 0.28;
    keys.forEach((k) => player.keys.add(k));
    for (let t = 0; t < seconds; t += 1 / 60) step(1 / 60);
    player.keys.clear();
  }, [keys, seconds]);
  await run([], 1);
  await run(['KeyW'], 1);
  await run(['ShiftLeft', 'KeyW'], 1.15);
  await run(['KeyD'], 0.8);
  for (const kind of ['pine', 'oak', 'rock'])
    await pose(`przy-${kind}`, (kind) => {
      const { player, step, world } = __game;
      const o = world.obstacles.filter((v) => v.kind === kind).sort((a, b) => Math.abs(a.scale - 1) - Math.abs(b.scale - 1))[0];
      player.placeAt(o.x + o.radius + 1.5, o.z);
      player.view.yaw = Math.atan2(o.x - player.pos.x, o.z - player.pos.z);
      player.view.pitch = 0.2;
      player.keys.add('KeyW');
      for (let i = 0; i < 40; i++) step(1 / 60);
      player.keys.clear();
      for (let i = 0; i < 40; i++) step(1 / 60);
      player.view.yaw += 1.1; // widok z boku, żeby było widać odstęp
      for (let i = 0; i < 40; i++) step(1 / 60);
    }, kind);
  await pose('przy-scianie', () => {
    const { player, step } = __game;
    player.placeAt(0, -44, Math.PI); player.view.pitch = 0.3;
    player.keys.add('KeyW');
    for (let i = 0; i < 90; i++) step(1 / 60);
    player.keys.clear();
    for (let i = 0; i < 40; i++) step(1 / 60);
  });

  check('brak błędów w konsoli', problems.length === 0, problems.length ? problems.join(' | ').slice(0, 600) : 'czysto');
} catch (error) {
  failed++;
  console.error(error);
} finally {
  await browser.close();
  await server.close();
}
console.log(failed ? `\nNieudane: ${failed}` : '\nWszystko działa.');
process.exit(failed ? 1 : 0);
