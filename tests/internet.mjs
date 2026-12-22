// Prawdziwe połączenie WebRTC przez publiczne przekaźniki, między dwiema osobnymi sesjami przeglądarki.
// Uruchomienie: npm run test:net. Wymaga internetu. Nie sprawdza dwóch różnych sieci domowych.
import { runTest } from './helpers.mjs';

await runTest(5220, async ({ browser, url, check, watch }) => {
  const open = async () => {
    const page = watch(await (await browser.newContext({ viewport: { width: 640, height: 400 } })).newPage());
    await page.goto(url);
    await page.waitForFunction(() => window.__game, null, { timeout: 30000 });
    return page;
  };
  const [a, b] = await Promise.all([open(), open()]);
  // Trystero łączy się z kilkoma przekaźnikami naraz, więc awaria jednego nie jest błędem gry.
  const room = `T${Math.random().toString(36).slice(2, 10).toUpperCase()}`;
  const seen = (page, n, timeout) => page.waitForFunction((n) => __game.remotes.positions().length === n, n, { timeout }).then(() => true, () => false);

  const begin = Date.now();
  await a.evaluate((room) => __game.enter({ name: 'Pierwszy', color: 1, room }), room);
  await b.evaluate((room) => __game.enter({ name: 'Drugi', color: 2, room }), room);
  const met = (await Promise.all([seen(a, 1, 45000), seen(b, 1, 45000)])).every(Boolean);
  check('połączenie przez internet', met, `${((Date.now() - begin) / 1000).toFixed(1)} s`);
  if (!met) return;
  await a.waitForTimeout(500);
  const names = [await a.evaluate(() => __game.remotes.profiles()[0].name), await b.evaluate(() => __game.remotes.profiles()[0].name)];
  check('nazwy doszły', names.join() === 'Drugi,Pierwszy', names.join(', '));

  await b.evaluate(() => { __game.session.settled = true; __game.player.placeAt(0, -5, 0); });
  await b.keyboard.down('KeyW');
  await b.waitForTimeout(1500);
  await b.keyboard.up('KeyW');
  await b.waitForTimeout(700);
  const real = await b.evaluate(() => ({ x: __game.player.pos.x, z: __game.player.pos.z })), shown = await a.evaluate(() => __game.remotes.positions()[0]);
  const error = Math.hypot(real.x - shown.x, real.z - shown.z);
  check('ruch dochodzi', error < 0.02 && real.z > 0, `różnica ${(error * 100).toFixed(1)} cm`);

  await b.evaluate(() => __game.leave());
  check('wyjście usuwa postać', await seen(a, 0, 12000));
  await b.evaluate((room) => __game.enter({ name: 'Drugi', color: 2, room }), room);
  check('powrót do pokoju', await seen(a, 1, 45000));
});
