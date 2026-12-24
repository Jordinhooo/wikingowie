// Tworzy grafiki interfejsu w public/ui: słoje drewna i ikony broni z modeli gry.
// Uruchomienie po zmianie modeli broni albo kolorów drewna: node tools/ui-art.mjs
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url)), out = `${root}public/ui/`;
mkdirSync(out, { recursive: true });
const server = await createServer({ root, logLevel: 'error', server: { port: 5480, strictPort: false, hmr: false } });
await server.listen();
const launch = (channel) => chromium.launch({ channel, args: ['--ignore-gpu-blocklist', '--enable-gpu'] });
const browser = await launch('chrome').catch(() => launch('msedge')), page = await browser.newPage();
page.on('pageerror', (e) => console.error(e.message));
await page.goto(`${server.resolvedUrls.local[0]}?net=local`);
await page.waitForFunction(() => window.__game);

const art = await page.evaluate(async () => {
  const { rng, recolor, lowPolyMaterial } = await import('/src/lowpoly.js');
  const { cloneModel } = await import('/src/viking.js');
  const { makeArrow, makeAxe, makeBow, makeSpear } = await import('/src/weapons.js');
  const { renderer: main, viking } = __game, files = {};

  // ---------- drewno: kafelek 768 x 512 bez widocznych łączeń, słoje poziomo ----------
  const W = 768, H = 512, canvas = Object.assign(document.createElement('canvas'), { width: W, height: H }), ctx = canvas.getContext('2d');
  const layer = (seed, cols, rows) => { // gładki szum, który powtarza się na brzegach kafelka
    const random = rng(seed), grid = Float32Array.from({ length: cols * rows }, random), smooth = (t) => t * t * (3 - 2 * t);
    return (u, v) => {
      const x = (((u % 1) + 1) % 1) * cols, y = (((v % 1) + 1) % 1) * rows, i = Math.floor(x), j = Math.floor(y), a = smooth(x - i), b = smooth(y - j);
      const at = (p, q) => grid[(q % rows) * cols + (p % cols)];
      return (at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b;
    };
  };
  const bend = layer(1, 5, 4), rings = layer(2, 3, 34), fibre = layer(3, 14, 170), pores = layer(4, 60, 256), spots = layer(5, 5, 5), image = ctx.createImageData(W, H);
  const dark = [70, 25, 16], light = [128, 56, 33];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const u = x / W, v = y / H, w = v + (bend(u, v) - 0.5) * 0.07;
    let shade = 0.42 * rings(u, w) + 0.3 * fibre(u, w) + 0.28 * spots(u, v);
    if (pores(u, w) > 0.86) shade -= 0.12;
    const i = (y * W + x) * 4;
    for (let k = 0; k < 3; k++) image.data[i + k] = dark[k] + (light[k] - dark[k]) * Math.min(1, Math.max(0, (shade - 0.12) * 1.15));
    image.data[i + 3] = 255;
  }
  ctx.putImageData(image, 0, 0);
  files['wood.webp'] = canvas.toDataURL('image/webp', 0.72);

  // ---------- ikony broni ----------
  const Mesh = viking.root.getObjectByName('Shield').constructor, V = viking.root.position.constructor;
  const Scene = __game.scene.constructor, Camera = __game.camera.constructor, Renderer = main.constructor;
  let sun, sky;
  __game.scene.traverse((o) => { if (o.isDirectionalLight) sun ??= o; if (o.isHemisphereLight) sky ??= o; });
  const renderer = new Renderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setSize(320, 260);
  renderer.toneMapping = main.toneMapping;
  const { root } = cloneModel(), part = (name) => { const mesh = root.getObjectByName(name); return recolor(mesh.geometry, name, '#b3382e').clone(); };
  const model = (geometry, place, turn, scale = 1) => {
    geometry.computeBoundingBox();
    geometry.translate(...geometry.boundingBox.getCenter(new V()).negate().toArray());
    const mesh = new Mesh(geometry, lowPolyMaterial());
    mesh.position.set(...place);
    mesh.rotation.set(...turn);
    mesh.scale.setScalar(scale);
    return mesh;
  };
  const shield = () => model(part('Shield'), [0.27, -0.19, 0.25], [0.05, -0.25, 0], 0.8);
  const looks = {
    sword: () => [model(part('Sword'), [-0.1, 0.05, 0], [0, 0.35, -0.72], 1.35), shield()],
    spear: () => [model(makeSpear(), [-0.08, 0.02, 0], [0, 0.2, -0.75], 0.62), shield()],
    axe: () => [model(makeAxe(), [0, 0, 0], [0, 0.25, -0.7], 0.95)],
    bow: () => [model(makeBow(), [-0.12, 0.04, 0], [0, 0.15, -0.65], 0.78), ...[0, 1, 2].map((i) => model(makeArrow().rotateX(-Math.PI / 2), [0.14 + i * 0.13, -0.16 - i * 0.03, 0.1], [0, 0.3, -0.72], 0.95))],
  };
  for (const [name, make] of Object.entries(looks)) {
    const scene = new Scene(), camera = new Camera(30, 320 / 260, 0.1, 20), light = sun.clone(), ambient = sky.clone();
    light.castShadow = false;
    light.position.set(-2, 3, 4);
    light.intensity = 5;
    ambient.intensity = 3.4;
    scene.add(light, ambient, ...make());
    camera.position.set(0, 0, 2.05);
    renderer.render(scene, camera);
    files[`weapon-${name}.webp`] = renderer.domElement.toDataURL('image/webp', 0.85);
  }
  return files;
});
for (const [name, data] of Object.entries(art)) {
  const bytes = Buffer.from(data.split(',')[1], 'base64');
  writeFileSync(out + name, bytes);
  console.log(name, `${Math.round(bytes.length / 1024)} kB`);
}
await browser.close();
await server.close();
process.exit(0);
