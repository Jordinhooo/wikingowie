// Sprawdza gotową wersję gry tak, jak widzą ją gracze: klikając w menu, przez prawdziwą sieć.
// npm run build, potem npm run test:page                 -> katalog dist podany jak na GitHub Pages
// npm run test:page -- https://nazwa.github.io/gra/      -> gra już opublikowana
// dopisek relay na końcu blokuje bezpośrednie połączenia  -> wszystko musi przejść przez serwer TURN
import { readFileSync, readdirSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { shots } from './helpers.mjs';

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.glb': 'model/gltf-binary' };
const SUBPATH = '/wikingowie/';

// Podkatalog i wielkość liter w nazwach plików mają znaczenie, tak samo jak na GitHub Pages.
async function serveDist() {
  const dist = fileURLToPath(new URL('../dist/', import.meta.url));
  const files = new Set(readdirSync(dist, { recursive: true, withFileTypes: true })
    .filter((f) => f.isFile()).map((f) => relative(dist, join(f.parentPath, f.name)).replaceAll('\\', '/')));
  const server = createServer((request, response) => {
    const { pathname } = new URL(request.url, 'http://localhost');
    const name = pathname === SUBPATH ? 'index.html' : pathname.slice(SUBPATH.length);
    if (!pathname.startsWith(SUBPATH) || !files.has(name)) return response.writeHead(404).end();
    response.writeHead(200, { 'content-type': TYPES[extname(name)] ?? 'application/octet-stream' }).end(readFileSync(dist + name));
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  return { url: `http://localhost:${server.address().port}${SUBPATH}`, close: () => server.close() };
}

const relayOnly = process.argv.includes('relay'), given = process.argv.slice(2).find((a) => a.startsWith('http')), local = given ? null : await serveDist(), url = given ?? local.url;
const launch = (channel) => chromium.launch({ channel, args: ['--ignore-gpu-blocklist', '--enable-gpu'] });
const browser = await launch('chrome').catch(() => launch('msedge'));
const problems = [];
let failed = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'OK  ' : 'BŁĄD'} ${name}${detail === '' ? '' : `: ${detail}`}`);
};

async function open(address) {
  const page = await (await browser.newContext({ viewport: { width: 1000, height: 640 } })).newPage();
  page.setDefaultTimeout(20000);
  if (relayOnly) await page.addInitScript(() => {
    const Original = RTCPeerConnection;
    window.RTCPeerConnection = class extends Original {
      constructor(config) { super({ ...config, iceTransportPolicy: 'relay' }); }
    };
  });
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !m.text().startsWith('WebSocket connection to')) problems.push(m.text()); });
  page.on('response', (r) => { if (r.status() >= 400) problems.push(`${r.status()} ${r.url()}`); });
  await page.goto(address);
  await page.waitForSelector('#menu:not([hidden])');
  return page;
}
const players = (page, n, timeout) => page.waitForFunction((n) => document.querySelector('#hud').textContent.endsWith(`Graczy: ${n}`), n, { timeout }).then(() => true, () => false);

try {
  const host = await open(url);
  check('strona się wczytuje', await host.isVisible('#home [data-open="play"]'), url);
  check('narzędzia testowe nie trafiły do gry', await host.evaluate(() => window.__game === undefined));
  await host.click('#home [data-open="character"]');
  await host.fill('#name', 'Gospodarz');
  await host.click('#character .back');
  await host.click('#home [data-open="play"]');
  await host.click('#create');
  const link = await host.inputValue('#created .link');
  check('link prowadzi do tego samego adresu', link.startsWith(`${url}?room=`), link);
  await host.click('#enter');

  const guest = await open(link);
  await guest.click('#play .back');
  await guest.click('#home [data-open="character"]');
  await guest.fill('#name', 'Gość');
  await guest.click('#colors label:nth-child(2)');
  await guest.click('#character .back');
  await guest.click('#home [data-open="play"]');
  const begin = Date.now();
  await guest.click('#join');
  const met = (await Promise.all([players(host, 2, 45000), players(guest, 2, 45000)])).every(Boolean);
  check(`gość z linku i gospodarz są razem na wyspie${relayOnly ? ' (tylko przez TURN)' : ''}`, met, `${((Date.now() - begin) / 1000).toFixed(1)} s`);
  await guest.waitForTimeout(500);
  await guest.screenshot({ path: `${shots}opublikowana.png` });
  await guest.context().close();
  check('zamknięcie strony usuwa gracza', await players(host, 1, 15000));
  check('brak błędów i brakujących plików', problems.length === 0, problems.length ? problems.join(' | ').slice(0, 600) : 'czysto');
} catch (error) {
  failed++;
  console.error(error, problems);
} finally {
  await browser.close();
  local?.close();
}
console.log(failed ? `\nNieudane: ${failed}` : '\nWszystko działa.');
process.exit(failed ? 1 : 0);
