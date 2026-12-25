// Sprawdza menu i grę kilku osób w kartach jednej przeglądarki (?net=local, bez internetu).
// Uruchomienie: npm test. Zrzuty ekranu trafiają do tests/shots.
import { runTest, shots, steady } from './helpers.mjs';

await runTest(5210, async ({ browser, url, check, watch }) => {
  const base = `${url}?net=local`;
  const ready = (page) => page.waitForFunction(() => window.__game, null, { timeout: 30000 });
  const seen = (page, count, timeout = 5000) =>
    page.waitForFunction((n) => __game.remotes.positions().length === n, count, { timeout }).then(() => true, () => false);
  const shot = (page, name) => page.screenshot({ path: `${shots}${name}.png` });
  async function open(context, address, viewport = { width: 1280, height: 720 }) {
    const page = watch(await context.newPage());
    page.setDefaultTimeout(8000);
    await page.setViewportSize(viewport);
    await page.goto(address);
    await ready(page);
    return page;
  }
  const join = (page, name, color, room) => page.evaluate((p) => __game.enter(p), { name, color, room });

  // ---------- menu ----------
  const context = await browser.newContext();
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const anna = await open(context, base);
  await anna.waitForTimeout(500);

  await anna.click('#home [data-open="play"]');
  await anna.click('#create');
  check('pusta nazwa: komunikat', (await anna.textContent('#home-error')).includes('Wpisz nazwę'), await anna.textContent('#home-error'));
  await anna.fill('#name', 'Żółć Łukasz');
  check('komunikat znika przy pisaniu', await anna.isHidden('#home-error'));
  await anna.click('#colors label:nth-child(2)');
  await anna.click('#hairs label:nth-child(5)');
  await anna.click('#skins label:nth-child(4)');
  await anna.waitForTimeout(300);
  await shot(anna, 'menu-start');
  const chosen = await anna.evaluate(async () => {
    const { HAIR_COLORS, SKIN_COLORS } = await import('/src/lowpoly.js'), { createViking } = await import('/src/viking.js');
    // Które wierzchołki zmienia wybór: włosy tylko na głowie, skóra tylko na głowie, szyi i dłoniach.
    const plain = createViking({ color: 0, hair: 0, skin: 1 }).root.getObjectByName('Body'), a = plain.geometry.attributes;
    const changed = (look) => {
      const now = createViking({ color: 0, hair: 0, skin: 1, ...look }).root.getObjectByName('Body').geometry.attributes.color, bones = {};
      for (let i = 0; i < now.count; i++) if (now.getX(i) !== a.color.getX(i) || now.getZ(i) !== a.color.getZ(i)) {
        const bone = plain.skeleton.bones[a.skinIndex.getX(i)].name;
        bones[bone] = (bones[bone] ?? 0) + 1;
      }
      return Object.keys(bones).sort().join();
    };
    // Znak, którego nie ma w czcionce, bierze szerokość z zapasowej, więc przy dwóch zapasowych wychodzą różne liczby.
    const ctx = document.createElement('canvas').getContext('2d'), wide = (char, spare) => { ctx.font = `100px Runy, ${spare}`; return ctx.measureText(char).width; };
    const missing = [...'AĄBCĆDEĘFGHIJKLŁMNŃOÓPQRSŚTUVWXYZŹŻaąbcćdeęfghijklłmnńoópqrsśtuvwxyzźżðÐ0123456789.,:;!?()/+-–„”%'].filter((c) => wide(c, 'monospace') !== wide(c, 'serif'));
    return {
      hair: HAIR_COLORS.length, skin: SKIN_COLORS.length, names: ['#hair-name', '#skin-name'].map((s) => document.querySelector(s).textContent).join(),
      hairOn: [1, 2, 3, 4, 5].map((hair) => changed({ hair })), skinOn: [0, 2, 3, 4].map((skin) => changed({ skin })),
      font: document.fonts.check('16px Runy', 'ą') && [...document.fonts].some((f) => f.family === 'Runy' && f.status === 'loaded'), missing: missing.join(''),
    };
  });
  check('6 kolorów włosów i 5 skóry', chosen.hair === 6 && chosen.skin === 5 && chosen.names === 'Czarne,Brązowa', chosen.names);
  check('włosy zmieniają tylko głowę, a skóra głowę, szyję i dłonie', chosen.hairOn.every((b) => b === 'head') && chosen.skinOn.every((b) => b === 'chest,handL,handR,head'), `${chosen.hairOn[0]} | ${chosen.skinOn[0]}`);
  check('czcionka jest wczytana i ma wszystkie polskie znaki', chosen.font && !chosen.missing, chosen.missing ? `brakuje: ${chosen.missing}` : 'żadnego nie brakuje');
  await anna.click('#character .back');
  await anna.click('#join');
  check('pusty kod: komunikat', (await anna.textContent('#home-error')).includes('Wpisz kod'), await anna.textContent('#home-error'));
  await anna.click('#create');
  const code = await anna.textContent('#created .room-code'), link = await anna.inputValue('#created .link');
  check('kod gry ma 5 znaków, a link go zawiera', /^[A-Z2-9]{5}$/.test(code) && new URL(link).searchParams.get('room') === code, link);
  await anna.click('#created .copy');
  const copied = await anna.evaluate(() => navigator.clipboard.readText());
  check('„Kopiuj link” kopiuje link', copied === link, await anna.textContent('#created .copy'));
  await shot(anna, 'menu-link');
  await anna.click('#enter');
  await anna.waitForTimeout(400);
  const entered = await anna.evaluate(() => ({ locked: document.pointerLockElement?.id === 'game', menu: __game.ui.menuOpen, hud: document.querySelector('#hud').textContent }));
  check('wejście na wyspę łapie mysz i chowa menu', entered.locked && !entered.menu, entered.hud);

  const bob = await open(context, link);
  const invited = await bob.evaluate(() => ({ code: document.querySelector('#code').value, primary: document.querySelector('#join').classList.contains('primary'), name: document.querySelector('#name').value }));
  check('link otwiera menu z wpisanym kodem', invited.code === code && invited.primary, `kod ${invited.code}, zapamiętana nazwa: ${invited.name}`);
  check('włosy i skóra zapamiętane', await bob.isChecked('#hairs label:nth-child(5) input') && await bob.isChecked('#skins label:nth-child(4) input'));
  check('link otwiera od razu zakładkę „Graj”', await bob.isVisible('#join'));
  await bob.keyboard.press('Escape');
  await bob.click('#home [data-open="character"]');
  await bob.click('#hairs label:nth-child(2)');
  await bob.click('#skins label:nth-child(1)');
  await bob.fill('#name', 'Ewa');
  await bob.click('#colors label:nth-child(4)');
  await bob.waitForTimeout(300);
  await shot(bob, 'menu-zaproszenie');
  await bob.click('#character .back');
  await bob.click('#home [data-open="play"]');
  await bob.click('#join');

  // ---------- dwóch graczy ----------
  check('obaj gracze się widzą', (await seen(anna, 1)) && (await seen(bob, 1)));
  await anna.waitForTimeout(300);
  const names = [await anna.evaluate(() => __game.remotes.profiles()[0]), await bob.evaluate(() => __game.remotes.profiles()[0])];
  check('nazwy i kolory się zgadzają', names[0].name === 'Ewa' && names[0].color === 3 && names[1].name === 'Żółć Łukasz' && names[1].color === 1, JSON.stringify(names));
  check('włosy i skórę widzą inni', names[0].hair === 1 && names[0].skin === 0 && names[1].hair === 4 && names[1].skin === 3);
  const where = (page) => page.evaluate(() => ({ x: __game.player.pos.x, z: __game.player.pos.z }));
  const gap = (p, q) => Math.hypot(p.x - q.x, p.z - q.z);
  const start = [await where(anna), await where(bob)];
  check('start na brzegu, daleko od siebie', gap(...start) > 20 && start.every((p) => Math.hypot(p.x, p.z) > 33), `${gap(...start).toFixed(1)} m`);

  // Obaj wchodzą w tej samej chwili w to samo miejsce: ma ustąpić jeden, a nie obaj naraz.
  const spreads = [];
  for (let i = 0; i < 3; i++) {
    for (const page of [anna, bob])
      await page.evaluate((x) => { __game.player.placeAt(x, -38); Object.assign(__game.session, { settled: false, crowdedAt: null, joinedAt: performance.now() }); }, i);
    await anna.waitForTimeout(2300);
    spreads.push(gap(await where(anna), await where(bob)));
  }
  check('wejście w to samo miejsce rozdziela graczy', spreads.every((d) => d > 20), spreads.map((d) => `${d.toFixed(0)} m`).join(', '));

  const put = (page, x, z, yaw) => page.evaluate(([x, z, yaw]) => { __game.session.settled = true; __game.player.placeAt(x, z, yaw); }, [x, z, yaw]);
  await put(anna, 3, 0, -Math.PI / 2);
  await put(bob, 0, -5, 0);
  await anna.waitForTimeout(400);
  await steady(bob);
  await steady(anna);
  const recording = anna.evaluate(() => new Promise((done) => {
    const foot = __game.scene.getObjectsByProperty('name', 'footL').find((f) => { let o = f; while (o.parent) { if (o === __game.viking.root || o === __game.smith.root) return false; o = o.parent; } return true; });
    const rows = [], begin = performance.now();
    const tick = () => {
      const [p] = __game.remotes.positions();
      rows.push({ t: performance.now(), x: p.x, z: p.z, foot: foot.matrixWorld.elements[13] - __game.world.heightAt(p.x, p.z) });
      if (performance.now() - begin < 2000) requestAnimationFrame(tick); else done(rows);
    };
    tick();
  }));
  await bob.keyboard.down('KeyW');
  await bob.waitForTimeout(1200);
  await bob.keyboard.up('KeyW');
  const rows = await recording;
  let backwards = 0, fastest = 0;
  for (let i = 1; i < rows.length; i++) {
    backwards = Math.max(backwards, rows[i - 1].z - rows[i].z);
    if (rows[i].t - rows[i - 1].t > 4) fastest = Math.max(fastest, (rows[i].z - rows[i - 1].z) / ((rows[i].t - rows[i - 1].t) / 1000));
  }
  const lift = Math.max(...rows.map((r) => r.foot)) - Math.min(...rows.map((r) => r.foot));
  const seenBob = await anna.evaluate(() => __game.remotes.positions()[0]), realBob = await where(bob);
  check('ruch dochodzi do drugiego gracza', gap(seenBob, realBob) < 0.02 && realBob.z > 0, `różnica ${(gap(seenBob, realBob) * 100).toFixed(1)} cm po zatrzymaniu`);
  check('ruch jest płynny', backwards < 0.05 && fastest < 9, `${rows.length} klatek, cofnięcie najwyżej ${(backwards * 100).toFixed(1)} cm, najszybciej ${fastest.toFixed(1)} m/s`);
  check('nogi drugiego gracza biegną', lift > 0.1, `stopa podnosi się o ${(lift * 100).toFixed(0)} cm`);

  // ---------- gracze nie przenikają przez siebie ----------
  await put(anna, 0, 0, Math.PI);
  await put(bob, 0.05, -4, 0);
  await bob.waitForTimeout(400);
  const closest = bob.evaluate(() => new Promise((done) => {
    let min = 99; const begin = performance.now();
    const tick = () => {
      const [p] = __game.remotes.positions(), me = __game.player.pos;
      min = Math.min(min, Math.hypot(p.x - me.x, p.z - me.z));
      if (performance.now() - begin < 1800) requestAnimationFrame(tick); else done(min);
    };
    tick();
  }));
  await bob.keyboard.down('KeyW');
  await bob.waitForTimeout(900);
  await shot(anna, 'dwoch-graczy');
  await bob.waitForTimeout(500);
  await bob.keyboard.up('KeyW');
  const min = await closest;
  check('wbieganie w gracza zatrzymuje', min > 0.6, `najbliżej ${min.toFixed(2)} m między środkami postaci`);
  await put(anna, 0, 0, 0);
  await put(bob, 0, 0, 0);
  await bob.waitForTimeout(1200);
  const apart = gap(await where(anna), await where(bob));
  check('gracze w tym samym miejscu rozchodzą się', apart > 0.75, `${apart.toFixed(2)} m`);

  // ---------- menu w trakcie gry, wyjście i powrót ----------
  await bob.evaluate(() => document.exitPointerLock());
  await bob.waitForTimeout(300);
  await bob.keyboard.down('KeyW');
  await bob.waitForTimeout(300);
  const paused = await bob.evaluate(() => ({ open: !document.querySelector('#pause').hidden, speed: Math.hypot(__game.player.vel.x, __game.player.vel.z), buttons: [...document.querySelectorAll('#pause nav button')].map((b) => b.textContent).join() }));
  await bob.keyboard.up('KeyW');
  check('Esc otwiera menu, klawisze nie ruszają postacią', paused.open && paused.speed < 0.05 && paused.buttons === 'Wróć do gry,Sterowanie,Ustawienia,Wyjdź z gry', paused.buttons);
  check('w tym czasie inni nadal widzą gracza', await seen(anna, 1, 500));
  await shot(bob, 'menu-pauza');
  await bob.click('#resume');
  await bob.waitForTimeout(200);
  check('„Wróć do gry” zamyka menu', !(await bob.evaluate(() => __game.ui.menuOpen)));
  await bob.evaluate(() => { document.exitPointerLock(); });
  await bob.waitForTimeout(500);
  if (!(await bob.evaluate(() => __game.ui.menuOpen))) await bob.keyboard.press('Escape');
  await bob.click('#leave');
  await bob.waitForSelector('#play:not([hidden])');
  check('wyjście usuwa postać u innych', await seen(anna, 0, 1500));
  check('po wyjściu menu pamięta kod', (await bob.inputValue('#code')) === code);
  await bob.click('#join');
  check('powrót do tego samego pokoju', (await seen(anna, 1)) && (await seen(bob, 1)));
  await bob.close();
  check('zamknięcie karty usuwa postać u innych', await seen(anna, 0, 3000));

  // ---------- komunikaty o błędach ----------
  await anna.evaluate(() => __game.showNetworkError({ code: 'peer-connect-failed', message: 'test' }));
  check('błąd połączenia: komunikat po polsku', (await anna.innerText('#toasts')).includes('Nie udało się połączyć z jednym z graczy'));
  await anna.evaluate(() => { __game.session.joinedAt -= 60000; __game.showNetworkError({ code: 'room-full', message: 'test' }); });
  check('„pokój pełny” nie wyrzuca kogoś, kto już gra', await anna.evaluate(() => Boolean(__game.session)));
  await anna.evaluate(() => { __game.session.joinedAt = performance.now(); __game.showNetworkError({ code: 'room-full', message: 'test' }); });
  await anna.waitForSelector('#home-error:not([hidden])');
  const full = await anna.evaluate(() => ({ session: Boolean(__game.session), text: document.querySelector('#home-error').innerText }));
  check('pełny pokój: powrót do menu z wyjaśnieniem', !full.session && full.text.includes('pełny'), full.text);
  await anna.setViewportSize({ width: 560, height: 800 });
  await anna.waitForTimeout(300);
  await shot(anna, 'menu-waskie');
  await context.close();

  // ---------- reszta równolegle, każda część ma własne karty ----------
  const badData = async () => {
    const page = await open(await browser.newContext(), base);
    await join(page, 'Test', 0, 'SMIECI');
    const result = await page.evaluate(async () => {
      const { remotes, scene } = __game, good = [1, 2, 0.5, 0, 0, 0, 100, 100, 0, 0, 0, 0.2, 0];
      const frame = () => new Promise((r) => setTimeout(r, 120));
      const change = (i, v) => good.map((old, k) => (k === i ? v : old));
      const bad = [null, undefined, 5, 'tekst', {}, [], good.slice(1), [...good, 1], change(0, NaN), change(1, Infinity), change(0, '1'),
        change(0, 500), change(3, 9999), change(6, -5), change(6, 1e9), change(2, null), change(5, 7), change(10, -1), change(10, 50), change(11, 3), change(12, 3), change(12, 0.5), change(12, '1'), change(12, 1).with(0, 5), { length: 13 }];
      bad.forEach((data, i) => remotes.receive(`zly${i}`, data));
      [null, 7, 'x', { name: 5, color: 'red' }, { name: {}, color: -1, hair: 99, skin: '1' }].forEach((p, i) => remotes.setProfile(`zly${i}`, p));
      await frame();
      const ghosts = remotes.positions().length;
      remotes.setProfile('haker', { name: '<img src=x onerror=alert(1)>\u202e\u0000 bardzo długa nazwa', color: 99, hair: -3, skin: 1.5 });
      remotes.receive('haker', good);
      await frame();
      const [profile] = remotes.profiles();
      const html = document.querySelector('#toasts').querySelectorAll('img').length;
      for (let i = 0; i < 30; i++) { remotes.setProfile(`tlum${i}`, { name: `Gracz ${i}`, color: 1 }); remotes.receive(`tlum${i}`, good); }
      await frame();
      let broken = false;
      scene.traverse((o) => { if (o.matrixWorld.elements.some((v) => !Number.isFinite(v))) broken = true; });
      return { ghosts, profile, html, crowd: remotes.positions().length, broken };
    });
    check('złe dane z sieci są odrzucane', result.ghosts === 0 && !result.broken, 'żadna błędna wiadomość nie stworzyła postaci');
    check('nazwa z sieci jest przycięta i nie działa jak HTML', [...result.profile.name].length <= 16 && result.html === 0 && result.profile.color === 0 && result.profile.hair === 0 && result.profile.skin === 1, result.profile.name);
    check('najwyżej 7 innych graczy', result.crowd === 7, String(result.crowd));
  };

  const silence = async () => {
    const ctx = await browser.newContext(), small = { width: 480, height: 300 };
    const a = await open(ctx, base, small), b = await open(ctx, base, small);
    await join(a, 'Olaf', 0, 'CISZA');
    await join(b, 'Milczek', 5, 'CISZA');
    const met = await seen(a, 1);
    await b.evaluate(() => clearInterval(__game.session.timer));
    const early = await a.waitForTimeout(8000).then(() => seen(a, 1, 200));
    const gone = await seen(a, 0, 4000);
    await b.evaluate(() => { __game.session.timer = setInterval(() => __game.session.net.sendState(__game.player.snapshot()), 50); });
    const back = await seen(a, 1, 3000), name = await a.evaluate(() => __game.remotes.profiles()[0]?.name);
    check('milczący gracz znika po 10 s i wraca z nazwą', met && early && gone && back && name === 'Milczek', `po 8 s jeszcze jest: ${early}, potem znika: ${gone}, wraca jako: ${name}`);
  };

  const eight = async () => {
    const ctx = await browser.newContext();
    const pages = await Promise.all(Array.from({ length: 8 }, () => open(ctx, base, { width: 320, height: 200 })));
    await Promise.all(pages.map((page, i) => join(page, `Gracz ${i + 1}`, i, 'OSMIU')));
    const all = await Promise.all(pages.map((page) => seen(page, 7, 10000)));
    const lists = await Promise.all(pages.map((page) => page.evaluate(() => new Set(__game.remotes.profiles().map((p) => p.name)).size)));
    check('8 kart w jednym pokoju, każdy widzi 7 innych', all.every(Boolean) && lists.every((n) => n === 7), lists.join(', '));
    await ctx.close();
  };
  await Promise.all([badData(), silence(), eight()]);

  // ---------- płynność przy 8 graczach ----------
  const busy = await open(await browser.newContext(), base);
  await join(busy, 'Test', 0, 'TLUM');
  const speed = await busy.evaluate(() => new Promise((done) => {
    const { remotes, player, renderer } = __game;
    __game.session.settled = true;
    player.placeAt(0, -7, 0);
    for (let i = 0; i < 7; i++) remotes.setProfile(`p${i}`, { name: `Gracz ${i + 2}`, color: i + 1 });
    const send = () => {
      const t = performance.now() / 1000;
      for (let i = 0; i < 7; i++) {
        const a = t * 0.9 + (i / 7) * Math.PI * 2, r = 3.6;
        remotes.receive(`p${i}`, [Math.sin(a) * r, Math.cos(a) * r, a + Math.PI / 2, Math.cos(a) * r * 0.9, -Math.sin(a) * r * 0.9, 0, 100, 100, 0, 0, 0, 0, 0]);
      }
    };
    setInterval(send, 50);
    setTimeout(() => {
      let n = 0; const begin = performance.now();
      const tick = () => {
        if (++n < 200) requestAnimationFrame(tick);
        else done({ fps: n / ((performance.now() - begin) / 1000), calls: renderer.info.render.calls, triangles: renderer.info.render.triangles });
      };
      requestAnimationFrame(tick);
    }, 1500);
  }));
  await shot(busy, 'osmiu-graczy');
  check('płynność przy 8 graczach', speed.fps > 55, `${speed.fps.toFixed(0)} FPS, ${speed.calls} wywołań, ${speed.triangles} trójkątów z cieniami`);
});
