// Wspólne dla testów: własny serwer Vite, przeglądarka z tego komputera i wypisywanie wyników.
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

export const shots = fileURLToPath(new URL('./shots/', import.meta.url));
mkdirSync(shots, { recursive: true });

// Czeka, aż strona narysuje `frames` równych klatek z rzędu. Świeża przeglądarka przez pierwsze sekundy staje na ułamek sekundy,
// gdy karta graficzna przygotowuje shadery, a przy dwóch kartach staje na nich obu. Ruch mierzymy dopiero potem.
export const steady = (page, frames = 40) => page.evaluate((frames) => new Promise((done) => {
  const start = performance.now();
  let last = start, calm = 0;
  const tick = () => {
    const now = performance.now();
    calm = now - last < 45 ? calm + 1 : 0;
    last = now;
    if (calm >= frames || now - start > 10000) done(calm >= frames);
    else requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}), frames);

// run({ browser, url, check, watch }): watch(page) zbiera błędy z konsoli
export async function runTest(port, run) {
  const server = await createServer({
    root: fileURLToPath(new URL('..', import.meta.url)), logLevel: 'error', server: { port, strictPort: false, hmr: false },
  });
  await server.listen();
  // Na baterii Chrome obcina wszystko do 30 FPS. FULL_FPS=1 zdejmuje limit, żeby zmierzyć samą grę.
  const unlimited = process.env.FULL_FPS ? ['--disable-frame-rate-limit', '--disable-gpu-vsync'] : [];
  const launch = (channel) => chromium.launch({ channel, args: ['--ignore-gpu-blocklist', '--enable-gpu', ...unlimited] });
  const browser = await launch('chrome').catch(() => launch('msedge'));
  const problems = [], relayFailures = new Set();
  let failed = 0;
  const check = (name, ok, detail = '') => {
    if (!ok) failed++;
    console.log(`${ok ? 'OK  ' : 'BŁĄD'} ${name}${detail === '' ? '' : `: ${detail}`}`);
  };
  // Chrome bez okna potrafi paść, gdy dwie karty naraz wchodzą w pełny ekran, więc domyślnie go tu nie ma. Sprawdza go moves.mjs.
  const watch = (page, { fullscreen = false } = {}) => {
    if (!fullscreen) page.addInitScript(() => Object.defineProperty(Document.prototype, 'fullscreenEnabled', { get: () => false })).catch(() => {});
    page.on('console', (m) => {
      if (m.type() !== 'error') return;
      if (m.text().startsWith('WebSocket connection to')) relayFailures.add(m.text().split("'")[1]);
      else problems.push(m.text());
    });
    page.on('pageerror', (e) => problems.push(e.message));
    return page;
  };
  try {
    await run({ browser, url: server.resolvedUrls.local[0], check, watch });
    check('brak błędów w konsoli', problems.length === 0, problems.length ? problems.join(' | ').slice(0, 600) : 'czysto');
    if (relayFailures.size) console.log(`     niedostępne przekaźniki publiczne: ${[...relayFailures].join(', ')}`);
  } catch (error) {
    failed++;
    console.error(error);
    if (problems.length) console.error('Konsola:', problems.join(' | ').slice(0, 1000));
  } finally {
    await browser.close();
    await server.close();
  }
  console.log(failed ? `\nNieudane: ${failed}` : '\nWszystko działa.');
  process.exit(failed ? 1 : 0);
}
