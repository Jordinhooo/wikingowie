// Pomiar płynności przy 8 graczach. Nie należy do `npm test`, bo wynik zależy od komputera. Mierz na ładowarce.
// Uruchomienie: node tests/speed.mjs [odległości rysowania po przecinku] [--root=folder innej wersji] [--long] [--vsync]
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

const flag = (name) => process.argv.find((a) => a.startsWith(`--${name}`))?.split('=')[1] ?? process.argv.includes(`--${name}`);
const root = resolve(flag('root') || new URL('..', import.meta.url).pathname.replace(/^\/(\w:)/, '$1'));
const distances = (process.argv[2]?.startsWith('--') ? '' : process.argv[2] ?? '').split(',').filter(Boolean).map(Number);
const { ISLANDS } = await import(pathToFileURL(`${root}/src/config.js`).href), land = ISLANDS.find((i) => i.continent), other = land ?? ISLANDS[1];

const SHORT = 12000; // ms na jedno miejsce
const forestRun = land && [-0.8, 0.8].map((k) => [land.x + land.forests[0].x + k * land.forests[0].radius, land.z + land.forests[0].z]);

const server = await createServer({ root, logLevel: 'error', server: { port: 5460, strictPort: false, hmr: false } });
await server.listen();
const browser = await chromium.launch({ channel: 'chrome', args: ['--ignore-gpu-blocklist', '--enable-gpu', '--enable-precise-memory-info', '--js-flags=--expose-gc', ...(flag('vsync') ? [] : ['--disable-frame-rate-limit', '--disable-gpu-vsync'])] });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
page.on('pageerror', (e) => console.log('BŁĄD', e.message));
await page.addInitScript(() => Object.defineProperty(Document.prototype, 'fullscreenEnabled', { get: () => false }));
const url = `${server.resolvedUrls.local[0]}?net=local`;
await page.goto(url); // pierwsze wejście tylko rozgrzewa serwer
await page.waitForFunction(() => window.__game, null, { timeout: 60000 });
await page.reload();
await page.waitForFunction(() => window.__game, null, { timeout: 60000 });
console.log(await page.evaluate(() => { const gl = __game.renderer.getContext(), info = gl.getExtension('WEBGL_debug_renderer_info'); return `${gl.getParameter(info.UNMASKED_RENDERER_WEBGL)}, ${innerWidth}x${innerHeight}, wczytanie ${(performance.now() / 1000).toFixed(2)} s`; }));

await page.evaluate(() => {
  __game.enter({ name: 'Anna', color: 1, room: 'POMIAR' });
  __game.session.settled = true;
  __game.ui.hideMenu();
  __game.player.zoom = 6;
  // Siedmiu graczy biegnie obok nas.
  for (let i = 0; i < 7; i++) __game.remotes.setProfile(`w${i}`, { name: `Gracz ${i}`, color: i, hair: i % 6, skin: i % 5 });
  setInterval(() => {
    const { player, remotes, boat } = __game, { pos, vel } = player;
    for (let i = 0; i < 7; i++) remotes.receive(`w${i}`, player.aboard ? [i % 2 ? 0.45 : -0.45, i * 0.8 - 1.6, i, 0, 0, 0, 80, 100, 0, 0, 0, 0, 1]
      : [pos.x + Math.sin(i * 0.9) * 4, pos.z + Math.cos(i * 0.9) * 4, player.bodyYaw, vel.x, vel.z, 0, 80, 100, 0, 0, 0, 0, 0].map((v, k) => (k === 5 ? 0 : v)));
  }, 50);
  // drive(): co klatkę przed pomiarem. Zwraca zmierzone klatki.
  window.record = (ms, drive) => new Promise((done) => {
    const frames = [], start = performance.now();
    let last = start, calls = 0, triangles = 0;
    const tick = () => {
      const now = performance.now(), { render } = __game.renderer.info;
      frames.push(now - last);
      last = now;
      calls = Math.max(calls, render.calls);
      triangles = Math.max(triangles, render.triangles);
      drive?.((now - start) / 1000);
      if (now - start < ms) return requestAnimationFrame(tick);
      frames.shift();
      const sorted = [...frames].sort((a, b) => b - a), slow = sorted.slice(0, Math.ceil(frames.length / 100));
      done({ fps: 1000 * frames.length / frames.reduce((a, b) => a + b), slow: slow.reduce((a, b) => a + b) / slow.length, worst: sorted[0], over: frames.filter((f) => f > 25).length, calls, triangles });
    };
    requestAnimationFrame(tick);
  });
});
await page.waitForFunction(() => __game.session.selfId && __game.remotes.positions().length === 7);
const wait = (ms) => page.waitForTimeout(ms);
const memory = () => page.evaluate(() => { globalThis.gc?.(); const { memory, programs } = __game.renderer.info; return `sterta ${(performance.memory.usedJSHeapSize / 1e6).toFixed(0)} MB, ${memory.geometries} geometrii, ${programs.length} shaderów`; });
const show = (name, r) => console.log(`${name.padEnd(34)} ${r.fps.toFixed(0).padStart(4)} FPS | 1% najwolniejszych ${r.slow.toFixed(1)} ms | najdłuższa ${r.worst.toFixed(1)} ms | ponad 25 ms: ${r.over} | ${r.calls} wywołań | ${(r.triangles / 1000).toFixed(0)} tys. trójkątów`);

// Biegnie prosto w stronę celu, a na przeszkodach lekko skręca.
// round: kolejne punkty trasy w kółko zamiast biegu tam i z powrotem.
const run = (from, to, ms, round) => page.evaluate(async ([from, to, ms, round]) => {
  const { player } = __game;
  player.placeAt(from[0], from[1], Math.atan2(to[0] - from[0], to[1] - from[1]));
  await new Promise((d) => setTimeout(d, 3000));
  player.keys.add('KeyW');
  let goal = to, next = 1;
  const result = await record(ms, () => {
    const { pos, vel } = player;
    if (Math.hypot(goal[0] - pos.x, goal[1] - pos.z) < 6) goal = round ? round[++next % round.length] : goal === to ? from : to;
    player.view.yaw = Math.atan2(goal[0] - pos.x, goal[1] - pos.z) + (Math.hypot(vel.x, vel.z) < 3 ? 1.2 : 0);
  });
  player.keys.clear();
  return { ...result, at: [player.pos.x, player.pos.z] };
}, [from, to, ms, round]);

for (const distance of distances.length ? distances : [null]) {
  if (distance) await page.evaluate((d) => __game.setView(d), distance);
  const label = distance ? `${distance} m: ` : '';
  await page.evaluate(() => { __game.player.placeAt(14, 2, Math.PI / 2 - 0.4); });
  await wait(3000);
  show(`${label}wioska, stoi`, await page.evaluate(() => record(6000)));
  const [from, to] = land ? forestRun : [[other.x - 4, other.z + 52], [other.x + 24, other.z - 20]];
  show(`${label}bieg przez las`, await run(from, to, SHORT));
  if (land?.lakes) {
    // Dookoła największego jeziora, 12 m od wody: kolejne punkty brzegu odsunięte od środka.
    const line = land.lakes[0], mid = [0, 1].map((q) => line.reduce((sum, p) => sum + p[q], 0) / line.length);
    const round = line.map(([x, z]) => { const far = Math.hypot(x - mid[0], z - mid[1]), k = 1 + 25 / far; return [land.x + mid[0] + (x - mid[0]) * k, land.z + mid[1] + (z - mid[1]) * k]; });
    show(`${label}bieg wokół jeziora`, await run(round[0], round[1], SHORT, round));
  }
  if (land?.deserts) {
    const { x, z, radius } = land.deserts[0];
    show(`${label}bieg przez pustynię`, await run([land.x + x - radius * 0.6, land.z + z], [land.x + x + radius * 0.6, land.z + z], SHORT));
    const top = land.hills.reduce((a, b) => (b.height > a.height ? b : a));
    await page.evaluate(([x, z]) => { __game.player.placeAt(x, z, Math.PI); __game.player.view.pitch = 0.1; }, [land.x + top.x, land.z + top.z]);
    await wait(3000);
    show(`${label}widok ze szczytu`, await page.evaluate(() => record(6000)));
  }
  // Rejs wzdłuż brzegu 15 m od linii wody, 7,5 m/s.
  await page.evaluate(async (at) => {
    const { boat, player, world } = __game;
    let z = at.z - (at.radius ?? 80) - 120;
    while (world.shoreDistance(at.x, z) < -15) z += 0.5;
    Object.assign(boat.state, { x: at.x, z, vx: 0, vz: 0 });
    boat.update(1 / 60, __game.seaClock.time);
    const spot = boat.toWorld(0, -2.4);
    player.placeAt(0, 0, 0);
    player.pos.set(spot.x, boat.heightOf(0, 0.3, -2.4), spot.z);
    player.update(1 / 60);
    player.useBoat();
    for (let i = 0; i < 3; i++) boat.shiftGear(1);
  }, { x: other.x, z: other.z, radius: other.radius ?? (land ? Math.max(...land.outline.map((p) => -p[1])) : 80) });
  await wait(2500);
  show(`${label}rejs wzdłuż brzegu`, await page.evaluate(() => record(12000, () => {
    const { boat: { state }, world } = __game, d = (x, z) => world.shoreDistance(x, z), here = d(state.x, state.z);
    const gx = d(state.x + 1, state.z) - d(state.x - 1, state.z), gz = d(state.x, state.z + 1) - d(state.x, state.z - 1), size = Math.hypot(gx, gz) || 1, back = Math.max(-0.8, Math.min(0.8, (-15 - here) * 0.1));
    let vx = gz / size + (gx / size) * back, vz = -gx / size + (gz / size) * back;
    const speed = Math.hypot(vx, vz);
    vx /= speed; vz /= speed;
    Object.assign(state, { yaw: Math.atan2(vx, vz), vx: vx * 7.5, vz: vz * 7.5, turn: 0 });
  })));
  await page.evaluate(() => __game.player.useBoat());
}
console.log('pamięć:', await memory());
if (flag('long') && land) {
  const [from, to] = [[land.x - 600, land.z - 300], [land.x + 600, land.z + 300]];
  for (let minute = 1; minute <= 5; minute++) {
    const r = await run(minute === 1 ? from : JSON.parse(await page.evaluate(() => JSON.stringify([__game.player.pos.x, __game.player.pos.z]))), minute % 2 ? to : from, 57000);
    console.log(`po ${minute} min biegu: ${r.fps.toFixed(0)} FPS, najdłuższa ${r.worst.toFixed(1)} ms,`, await memory());
  }
}
await browser.close();
await server.close();
process.exit(0);
