// Prawdziwe połączenie WebRTC przez publiczne przekaźniki, między dwiema osobnymi sesjami przeglądarki.
// npm run test:net             -> zwykłe połączenie (wymaga internetu)
// npm run test:net -- relay    -> bezpośrednie połączenia zablokowane, wszystko musi przejść przez serwer TURN,
//                                 tak jak u graczy, których sieci nie pozwalają połączyć się wprost
import { runTest } from './helpers.mjs';

const relayOnly = process.argv.includes('relay');

await runTest(5220, async ({ browser, url, check, watch }) => {
  const open = async () => {
    const page = watch(await (await browser.newContext({ viewport: { width: 640, height: 400 } })).newPage());
    await page.addInitScript((relayOnly) => {
      const Original = RTCPeerConnection;
      window.__connections = [];
      window.RTCPeerConnection = class extends Original {
        constructor(config) {
          super(relayOnly ? { ...config, iceTransportPolicy: 'relay' } : config);
          window.__connections.push(this);
        }
      };
    }, relayOnly);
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
  check(relayOnly ? 'połączenie tylko przez serwer TURN' : 'połączenie przez internet', met, `${((Date.now() - begin) / 1000).toFixed(1)} s`);
  if (!met) {
    console.log('     komunikat w grze:', (await a.innerText('#toasts')) || (await b.innerText('#toasts')) || 'brak');
    return;
  }
  // Jaką drogą idą dane i ile ich jest, z punktu widzenia pierwszego gracza.
  const traffic = () => a.evaluate(async () => {
    for (const pc of window.__connections) {
      if (pc.connectionState !== 'connected') continue;
      const stats = [...(await pc.getStats()).values()], transport = stats.find((s) => s.type === 'transport');
      const pair = stats.find((s) => s.id === transport?.selectedCandidatePairId), local = stats.find((s) => s.id === pair?.localCandidateId);
      if (pair) return { type: local.candidateType, protocol: local.relayProtocol ?? local.protocol, ping: pair.currentRoundTripTime * 1000, bytes: pair.bytesSent + pair.bytesReceived };
    }
    return null;
  });
  const first = await traffic();
  await a.waitForTimeout(4000);
  const second = await traffic();
  check('droga połączenia', Boolean(second) && (!relayOnly || second.type === 'relay'),
    second ? `${second.type} (${second.protocol}), ${second.ping.toFixed(0)} ms, ${((second.bytes - first.bytes) / 4 / 1024).toFixed(1)} KB/s` : 'nieznana');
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

  const ping = await a.waitForFunction(() => [...__game.session.pings.values()][0], null, { timeout: 6000 }).then((v) => v.jsonValue(), () => null);
  check('ping przez prawdziwą sieć', Number.isInteger(ping) && ping >= 0 && ping < 1900, `${ping} ms`);

  // Prawdziwy cios przez sieć: drugi gracz staje przed pierwszym i dostaje lekkim atakiem.
  await a.evaluate(() => { __game.session.settled = true; __game.player.placeAt(0, 0, 0); });
  await b.evaluate(() => { __game.player.placeAt(0, 1.5, Math.PI); });
  await a.waitForTimeout(700);
  const swung = Date.now();
  await a.evaluate(() => { __game.player.attack(false); });
  const landed = await a.waitForFunction(() => __game.remotes.scores().length && __game.remotes.latest(__game.remotes.positions()[0].id)?.hp === 85, null, { timeout: 4000 }).then(() => Date.now() - swung, () => null);
  check('cios trafia przez sieć', landed !== null && (await b.evaluate(() => Math.round(__game.player.fighter.health))) === 85,
    landed ? `atakujący widzi skutek po ${landed} ms, w tym 340 ms zamachu` : 'nie doszedł');

  // Łuk: zmiana broni i strzał z 8 m, obie rzeczy przez prawdziwą sieć.
  await a.evaluate(() => { __game.ui.openWeapons('sword'); document.querySelector('#weapon-list [data-weapon="bow"]').click(); });
  await b.evaluate(() => { __game.player.fighter.health = 100; __game.player.placeAt(0, 8, Math.PI); });
  await a.evaluate(() => { __game.player.fighter.stamina = 100; __game.player.placeAt(0, 0, 0); });
  await a.waitForTimeout(900);
  const bowSeen = await b.evaluate(() => __game.remotes.weaponOf(__game.remotes.positions()[0].id) === 'bow');
  await a.evaluate(() => {
    const { player } = __game, { pos, view } = player;
    for (let i = 0; i < 10; i++) {
      const px = pos.x - Math.cos(view.yaw) * 0.6, pz = pos.z + Math.sin(view.yaw) * 0.6;
      view.yaw = Math.atan2(-px, 8 - pz);
      view.pitch = Math.atan2(0.5, Math.hypot(px, 8 - pz));
    }
    player.pressAttack('test', false);
  });
  await a.waitForTimeout(1150);
  await a.evaluate(() => __game.player.releaseAttack('test'));
  const flew = await b.waitForFunction(() => __game.arrows.list.length > 0, null, { timeout: 3000, polling: 10 }).then(() => true, () => false);
  await a.waitForTimeout(1200);
  const left = await b.evaluate(() => Math.round(__game.player.fighter.health));
  check('łuk i strzał przez sieć', bowSeen && flew && left === 75, `drugi gracz widzi łuk i strzałę, zostaje mu ${left} życia`);

  // Kilka razy pod rząd, bo błąd powrotów potrafi ujawnić się dopiero przy drugim lub trzecim.
  const returns = [];
  for (let i = 0; i < 4; i++) {
    await b.evaluate(() => { __game.leave(); });
    if (!(await seen(a, 0, 12000))) { returns.push('postać nie zniknęła'); break; }
    await b.waitForFunction(() => window.__game && !__game.session && !document.querySelector('#menu').hidden);
    const back = Date.now();
    await b.evaluate((room) => __game.enter({ name: 'Drugi', color: 2, room }), room);
    returns.push((await seen(a, 1, 15000)) ? `${((Date.now() - back) / 1000).toFixed(1)} s` : 'nieudany');
  }
  check('wyjście i powrót do pokoju, 4 razy', returns.length === 4 && returns.every((r) => r.endsWith(' s')), returns.join(', '));
});
