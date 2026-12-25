// Sprawdza dźwięki: próbki liczone wprost, potem czy grają we właściwej chwili u obu graczy (?net=local).
// Uruchomienie: npm test
import { SOUND } from '../src/config.js';
import { SOUND_NAMES, renderSound, renderWaves } from '../src/sound.js';
import { runTest, steady } from './helpers.mjs';

// Średnia jasność dźwięku: ile razy na sekundę sygnał przechodzi przez zero.
const brightness = (s) => { let n = 0; for (let i = 1; i < s.length; i++) if (s[i] > 0 !== s[i - 1] > 0) n++; return (n / s.length) * 22050; };

await runTest(5240, async ({ browser, url, check, watch }) => {
  const samples = Object.fromEntries(SOUND_NAMES.map((name) => [name, renderSound(name)]));
  check('każdy dźwięk ma poprawne próbki i głośność', SOUND_NAMES.every((name) => {
    const s = samples[name];
    return s.every(Number.isFinite) && Math.max(...s) <= 1 && Math.min(...s) >= -1 && Math.abs(s.at(-1)) < 0.02 && s.length < 44100 * 1.5 && SOUND.loudness[name] > 0;
  }), `${SOUND_NAMES.length} dźwięków`);
  check('mocny atak brzmi niżej i dłużej', ['swing', 'hurt'].every((k) => brightness(samples[`${k}Heavy`]) < brightness(samples[`${k}Light`]) && samples[`${k}Heavy`].length > samples[`${k}Light`].length));
  const waves = renderWaves(4);
  check('fale nie trzeszczą na końcu pętli', Math.abs(waves[0] - waves.at(-1)) < 0.05);

  const context = await browser.newContext();
  const open = async (name, color) => {
    const page = watch(await context.newPage());
    page.setDefaultTimeout(8000);
    await page.goto(`${url}?net=local`);
    await page.waitForFunction(() => window.__game, null, { timeout: 30000 });
    await page.mouse.click(700, 300); // odblokowuje dźwięk
    await page.evaluate((p) => __game.enter(p), { name, color, room: 'DZWIEK' });
    return page;
  };
  const a = await open('Anna', 1), b = await open('Bruno', 3);
  await a.waitForFunction(() => __game.remotes.positions().length === 1);
  await b.waitForFunction(() => __game.remotes.positions().length === 1);

  const place = (page, x, z, yaw, block = false) => page.evaluate(([x, z, yaw, block]) => {
    const { player, session } = __game;
    session.settled = true;
    session.hitsTaken.clear();
    player.cancelAttack();
    player.blockHeld = block;
    player.fighter.health = player.fighter.stamina = 100;
    player.placeAt(x, z, yaw);
  }, [x, z, yaw, block]);
  // Nazwy dźwięków od chwili wyczyszczenia zapisu, każdy z dopiskiem, czy był nasz, czy z miejsca innego gracza.
  const clear = () => Promise.all([a, b].map((p) => p.evaluate(() => { __game.sound.log.length = 0; })));
  const heard = (page) => page.evaluate(() => __game.sound.log.filter((s) => s.name !== 'anvil').map((s) => `${s.name}${s.at ? '@' : ''}`));
  const scene = async (block, health, heavy = false, stamina = 100) => {
    await place(a, 0, 0, 0);
    await place(b, 0, 1.5, Math.PI, block);
    await a.waitForTimeout(400);
    await Promise.all([steady(a), steady(b)]);
    await b.evaluate(([health, stamina]) => Object.assign(__game.player.fighter, { health, stamina }), [health, stamina]);
    await clear();
    await a.evaluate((heavy) => __game.player.attack(heavy), heavy);
    await a.waitForTimeout(900);
    return [await heard(a), await heard(b)];
  };
  const both = ([mine, theirs], swing, effect) => mine.includes(swing) && mine.includes(`${effect}@`) && theirs.includes(`${swing}@`) && theirs.includes(effect);

  check('lekki cios: świst i trafienie u obu', both(await scene(false, 100), 'swingLight', 'hurtLight'));
  check('mocny cios: świst i trafienie u obu', both(await scene(false, 100, true), 'swingHeavy', 'hurtHeavy'));
  check('tarcza u obu', both(await scene(true, 100), 'swingLight', 'shield'));
  check('przełamana garda u obu', both(await scene(true, 100, false, 5), 'swingLight', 'guardBreak'));
  const died = await scene(false, 5);
  await b.waitForFunction(() => !__game.player.fighter.dead, null, { timeout: 6000 });
  await a.waitForTimeout(300);
  check('śmierć i odrodzenie u obu', both(died, 'hurtLight', 'death') === false && died[0].includes('death@') && died[1].includes('death')
    && (await heard(a)).includes('respawn@') && (await heard(b)).includes('respawn'));

  const steps = {};
  for (const [surface, radius] of [['Grass', 0], ['Sand', 38], ['Water', 44.5]]) {
    // Miejsce z właściwym podłożem na tym promieniu, marsz wzdłuż brzegu.
    await place(a, 0, -4, 0);
    await a.evaluate(([radius, want]) => {
      const { world, player } = __game;
      for (let i = 0; i < 360 && radius; i++) {
        for (const r of [radius, radius + 1, radius + 2]) {
          const x = Math.sin(i / 57.3) * r, z = Math.cos(i / 57.3) * r;
          if (world.surfaceAt(x, z) !== want || world.surfaceAt(x + Math.cos(i / 57.3) * 2.5, z - Math.sin(i / 57.3) * 2.5) !== want) continue;
          if (world.obstacles.some((o) => Math.hypot(o.x - x, o.z - z) < o.radius + 4)) continue;
          return player.placeAt(x, z, i / 57.3 + Math.PI / 2);
        }
      }
    }, [radius, surface.toLowerCase()]);
    const near = await a.evaluate(() => [__game.player.pos.x * 0.8 + 3, __game.player.pos.z * 0.8 + 3]);
    await place(b, ...near, 0); // dalej niż 45 m kroków nie słychać
    await a.waitForTimeout(300);
    await clear();
    await a.evaluate(() => __game.player.keys.add('KeyW'));
    await a.waitForTimeout(1000);
    await a.evaluate(() => __game.player.keys.clear());
    await a.waitForTimeout(250);
    const mine = (await heard(a)).filter((n) => n === `step${surface}`).length, theirs = (await heard(b)).filter((n) => n === `step${surface}@`).length;
    steps[surface] = `${mine}/${theirs}`;
    check(`kroki: ${surface}`, mine >= 2 && mine <= 6 && Math.abs(mine - theirs) <= 1, `u siebie/u drugiego gracza: ${mine}/${theirs}`);
  }
  await place(a, 0, 0, 0);
  await a.waitForTimeout(300);
  await clear();
  await a.waitForTimeout(500);
  const quiet = (await heard(a)).length;
  await a.evaluate(() => __game.player.jump());
  await a.waitForTimeout(1000);
  check('skok i lądowanie u obu, w bezruchu cisza', quiet === 0 && (await heard(a)).join() === 'jump,land' && (await heard(b)).join() === 'jump@,land@');

  // Prawdziwy sygnał: z której strony i jak głośno.
  await a.bringToFront();
  await a.mouse.click(700, 300);
  const loud = await a.evaluate(async () => {
    const { sound, player } = __game, { context, output } = sound, splitter = context.createChannelSplitter(2);
    await context.resume();
    __game.paused = true;
    const meters = [0, 1].map((i) => { const m = context.createAnalyser(); m.fftSize = 8192; splitter.connect(m, i); return m; });
    output.connect(splitter);
    const level = async (at) => {
      const top = [0, 0], data = new Float32Array(8192);
      sound.play('hurtHeavy', at);
      for (let t = 0; t < 8; t++) {
        await new Promise((r) => setTimeout(r, 45));
        meters.forEach((m, i) => { m.getFloatTimeDomainData(data); top[i] = Math.max(top[i], ...data.map(Math.abs)); });
      }
      return top;
    };
    sound.listen({ x: 0, y: 1.7, z: 0 }, 0, null); // patrzymy w +Z, więc prawa strona to -X
    await new Promise((r) => setTimeout(r, 1500));
    const right = await level({ x: -4, y: 1.7, z: 0 }), left = await level({ x: 4, y: 1.7, z: 0 }), far = await level({ x: -25, y: 1.7, z: 0 });
    const { volume } = sound.settings;
    sound.setVolume(volume, true);
    await new Promise((r) => setTimeout(r, 300));
    const muted = await level({ x: -4, y: 1.7, z: 0 });
    sound.setVolume(volume, false);
    __game.paused = false;
    return { state: context.state, right, left, far, muted };
  });
  const text = (v) => v.map((x) => x.toFixed(3)).join('/');
  check('kierunek i odległość', loud.right[1] > loud.right[0] * 1.2 && loud.left[0] > loud.left[1] * 1.2 && loud.far[1] < loud.right[1] * 0.4 && loud.far[1] > 0,
    `lewe/prawe ucho: z prawej ${text(loud.right)}, z lewej ${text(loud.left)}, daleko z prawej ${text(loud.far)}`);
  check('wyciszenie', Math.max(...loud.muted) < 0.001);

  await a.evaluate(() => { document.exitPointerLock(); __game.ui.showPause(); });
  await a.click('#pause [data-open="settings"]');
  await a.locator('#volume').fill('30');
  await a.locator('#muted').check();
  a.once('dialog', (dialog) => dialog.accept()); // pytanie przed zamknięciem gry
  await a.reload();
  await a.waitForFunction(() => window.__game);
  check('głośność zapamiętana', (await a.inputValue('#volume')) === '30' && (await a.isChecked('#muted')) && (await a.evaluate(() => __game.sound.settings.volume)) === 0.3);
  await a.screenshot({ path: new URL('./shots/menu-glosnosc.png', import.meta.url).pathname.slice(1) });
});
