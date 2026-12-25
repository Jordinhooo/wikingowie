// Rysowanie kontynentów. Teren dzieli się na kawałki: im bliżej gracza, tym mniejsze i gęstsze, a daleki ląd to kilka dużych
// kawałków, które za granicą rysowania mgła zamienia w sylwetkę. Zasady gry z tego nie korzystają, liczą heightAt().
import * as THREE from 'three';
import { chance, continents, landColor } from './continent.js';
import { inlandOf } from './coast.js';
import { VIEW, WORLD } from './config.js';
import { lowPolyMaterial } from './lowpoly.js';

const N = VIEW.chunk, TOP = VIEW.levels, SHADES = 8, FLOOR = 0.01 - WORLD.seaDepth;
const FACES = 2 * N * N + 8 * N; // ścianki i fartuch dookoła, który zasłania szpary między kawałkami o różnej gęstości
const palette = new Map(), color = new THREE.Color(), hsl = {};

// Kolor z palety w kilku odcieniach, tak jak w paint().
function shadesOf(hex) {
  let list = palette.get(hex);
  if (!list) {
    list = Array.from({ length: SHADES }, (_, k) => {
      color.set(hex).getHSL(hsl, THREE.SRGBColorSpace);
      color.setHSL(hsl.h, hsl.s, hsl.l + ((k + 0.5) / SHADES - 0.5) * 0.07, THREE.SRGBColorSpace);
      return color.toArray();
    });
    palette.set(hex, list);
  }
  return list;
}

// grid: { gridX(i, j), row, point(i, j) } siatka trójkątów z world.js. Punkty rzadszych poziomów leżą dokładnie na niej.
export function createTerrain(scene, { gridX, row, point }) {
  const material = lowPolyMaterial(), nodes = new Map(), free = [], sideOf = (level) => N * WORLD.cell * 2 ** level;
  let stamp = 0, shown = new Set(), built = 0;

  const roots = [], step = N * 2 ** TOP;
  for (const land of continents) {
    const j0 = Math.floor((land.z - land.reachZ) / row / step), j1 = Math.floor((land.z + land.reachZ) / row / step);
    for (let b = j0; b <= j1; b++) {
      const shift = ((b + 0.5) * step) / 2, i0 = Math.floor(((land.x - land.reachX) / WORLD.cell - shift) / step) - 1, i1 = Math.floor(((land.x + land.reachX) / WORLD.cell - shift) / step) + 1;
      for (let a = i0; a <= i1; a++) roots.push(nodeAt(land, TOP, a, b));
    }
  }

  function nodeAt(land, level, a, b) {
    const key = `${level},${a},${b}`;
    let node = nodes.get(key);
    if (!node) {
      const size = N * 2 ** level, x = gridX((a + 0.5) * size, (b + 0.5) * size), z = (b + 0.5) * size * row;
      // state: null jeszcze nie policzony, false puste dno, mesh gotowy
      node = { key, land, level, a, b, x, z, mesh: null, used: 0, children: null };
      if (inlandOf(land, x, z) < -(0.9 * sideOf(level) + 30)) node.mesh = false;
      nodes.set(key, node);
    }
    return node;
  }

  const childrenOf = (node) => (node.children ??= [0, 1, 2, 3].map((k) => nodeAt(node.land, node.level - 1, node.a * 2 + (k % 2), node.b * 2 + (k >> 1))));

  function takeMesh() {
    const old = free.pop();
    if (old) return old;
    const geometry = new THREE.BufferGeometry(), add = (name, array, size, normalized) => geometry.setAttribute(name, new THREE.BufferAttribute(array, size, normalized));
    add('position', new Float32Array(FACES * 9), 3, false);
    add('normal', new Int8Array(FACES * 12), 4, true);
    add('color', new Float32Array(FACES * 9), 3, false); // ten sam układ co w paint(), więc teren używa tego samego shadera co wyspy
    geometry.boundingSphere = new THREE.Sphere();
    const mesh = new THREE.Mesh(geometry, material);
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    return mesh;
  }

  const xs = new Float64Array((N + 1) ** 2), ys = new Float64Array((N + 1) ** 2), zs = new Float64Array((N + 1) ** 2);
  // Liczy kawałek na raty: po każdym `yield` można przerwać i dokończyć w następnej klatce.
  function* build(node) {
    const { land, level, a, b } = node, stride = 2 ** level, i0 = a * N * stride, j0 = b * N * stride, width = N + 1;
    let low = Infinity, high = -Infinity;
    for (let v = 0; v < width; v++) {
      for (let u = 0; u < width; u++) {
        const n = v * width + u, i = i0 + u * stride, j = j0 + v * stride, y = point(i, j);
        xs[n] = gridX(i, j) - node.x;
        zs[n] = j * row - node.z;
        ys[n] = y;
        low = Math.min(low, y);
        high = Math.max(high, y);
      }
      if (v % 4 === 3) yield;
    }
    built++;
    if (high <= FLOOR) return void (node.mesh = false);
    const mesh = takeMesh(), { position: { array: at }, normal: { array: normal }, color: { array: paint } } = mesh.geometry.attributes;
    let n = 0;
    const put = (p, y, nx, ny, nz, tint) => {
      at[n * 3] = xs[p];
      at[n * 3 + 1] = y;
      at[n * 3 + 2] = zs[p];
      normal[n * 4] = nx;
      normal[n * 4 + 1] = ny;
      normal[n * 4 + 2] = nz;
      paint[n * 3] = tint[0];
      paint[n * 3 + 1] = tint[1];
      paint[n * 3 + 2] = tint[2];
      n++;
    };
    const depth = 0.5 * WORLD.cell * stride + 0.3;
    // edge: para punktów na brzegu kawałka albo null
    const face = (p, q, r, shade, edge) => {
      if (ys[p] <= FLOOR && ys[q] <= FLOOR && ys[r] <= FLOOR) return; // równe dno rysuje makeSeabed()
      const ax = xs[q] - xs[p], ay = ys[q] - ys[p], az = zs[q] - zs[p], bx = xs[r] - xs[p], by = ys[r] - ys[p], bz = zs[r] - zs[p];
      const nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx, size = Math.hypot(nx, ny, nz), y = (ys[p] + ys[q] + ys[r]) / 3;
      const tint = shadesOf(landColor(land, node.x + (xs[p] + xs[q] + xs[r]) / 3, node.z + (zs[p] + zs[q] + zs[r]) / 3, y, Math.hypot(nx, nz) / ny))[shade];
      const up = [(nx / size) * 127, (ny / size) * 127, (nz / size) * 127];
      put(p, ys[p], ...up, tint);
      put(q, ys[q], ...up, tint);
      put(r, ys[r], ...up, tint);
      if (!edge) return;
      const [e, f] = edge;
      for (const [s, down] of [[e, 0], [e, depth], [f, 0], [f, 0], [e, depth], [f, depth]]) put(s, ys[s] - down, ...up, tint);
    };
    for (let v = 0; v < N; v++) {
      for (let u = 0; u < N; u++) {
        const p = v * width + u, q = p + 1, r = p + width, s = r + 1, shade = Math.floor(chance(land.seed, i0 + u * stride, j0 + v * stride, level) * SHADES * SHADES);
        face(p, r, q, shade % SHADES, v === 0 ? [q, p] : null);
        if (u === 0) skirt(p, r);
        face(q, r, s, Math.floor(shade / SHADES), v === N - 1 ? [r, s] : null);
        if (u === N - 1) skirt(s, q);
      }
      if (v % 4 === 3) yield;
    }
    // Drugi fartuch: ścianka przy lewym i prawym brzegu ma już zajęty swój bok, więc kolor bierze z ostatnio dodanej.
    function skirt(e, f) {
      if (!n || (ys[e] <= FLOOR && ys[f] <= FLOOR)) return;
      const last = (n - 1) * 4, hue = (n - 1) * 3, up = [normal[last], normal[last + 1], normal[last + 2]], tint = [paint[hue], paint[hue + 1], paint[hue + 2]];
      for (const [s, down] of [[e, 0], [e, depth], [f, 0], [f, 0], [e, depth], [f, depth]]) put(s, ys[s] - down, ...up, tint);
    }
    for (const attribute of Object.values(mesh.geometry.attributes)) {
      attribute.clearUpdateRanges();
      attribute.addUpdateRange(0, n * attribute.itemSize);
      attribute.needsUpdate = true;
    }
    mesh.geometry.setDrawRange(0, n);
    mesh.geometry.boundingSphere.center.set(0, (low + high) / 2, 0);
    mesh.geometry.boundingSphere.radius = Math.hypot(0.87 * sideOf(level), (high - low) / 2 + depth);
    mesh.position.set(node.x, 0, node.z);
    mesh.updateMatrix();
    mesh.castShadow = level === 0;
    node.mesh = mesh;
  }

  function release(node) {
    if (node.mesh) {
      scene.remove(node.mesh);
      shown.delete(node.mesh);
      if (free.length < 24) free.push(node.mesh);
      else node.mesh.geometry.dispose();
    }
    nodes.delete(node.key);
  }

  // Metry od gracza do najbliższego miejsca kawałka (w przybliżeniu, nigdy za dużo).
  const gap = (node, pos) => Math.max(0, Math.hypot(node.x - pos.x, node.z - pos.z) - 0.87 * sideOf(node.level));
  const splits = (node, pos, distance) => node.level > 0 && gap(node, pos) < Math.min(distance, VIEW.detail * sideOf(node.level - 1));

  // Wybiera, co narysować. Kawałek ustępuje mniejszym dopiero, gdy wszystkie cztery są gotowe, więc nigdy nie ma dziury.
  function select(pos, distance, visible, missing) {
    const visit = (node) => {
      node.used = stamp;
      if (node.mesh === false) return;
      if (splits(node, pos, distance)) {
        const children = childrenOf(node), waiting = children.filter((c) => c.mesh === null);
        for (const c of children) c.used = stamp;
        if (!waiting.length || node.mesh === null) {
          if (node.mesh === null) missing.push(node);
          return children.forEach(visit);
        }
        missing.push(...waiting);
      }
      if (node.mesh) visible.add(node.mesh);
      else if (node.mesh === null) {
        missing.push(node);
        for (const c of node.children ?? []) if (c.mesh) { c.used = stamp; visible.add(c.mesh); } // wracając na rzadszy poziom, czekamy z gęstszym
      }
    };
    roots.forEach(visit);
  }

  let current = null; // kawałek, którego nie zdążyliśmy skończyć w poprzedniej klatce
  // Liczy do chwili `end`. Zwraca true, gdy kawałek jest gotowy.
  function work(node, end) {
    current ??= build(node);
    while (!current.next().done) if (performance.now() >= end) return false;
    current = null;
    return true;
  }

  return {
    get stats() { return { nodes: nodes.size, shown: shown.size, built }; },
    // Czy pod graczem jest już najdokładniejszy teren.
    ready(pos) {
      for (const root of roots) {
        for (let node = root; node.mesh !== false && gap(node, pos) === 0; ) {
          if (node.mesh === null) return false;
          if (node.level === 0) break;
          const next = childrenOf(node).find((c) => Math.hypot(c.x - pos.x, c.z - pos.z) === Math.min(...node.children.map((o) => Math.hypot(o.x - pos.x, o.z - pos.z))));
          node = next;
        }
      }
      return true;
    },
    // budget: ile ms wolno teraz liczyć nowe kawałki
    update(pos, distance, budget) {
      const end = performance.now() + budget;
      if (current && !work(null, end)) budget = 0;
      let visible, missing;
      for (;;) {
        stamp++;
        visible = new Set();
        missing = [];
        select(pos, distance, visible, missing);
        if (!missing.length || budget === 0 || performance.now() >= end) break;
        // Najpierw duże kawałki bez niczego na ekranie, potem najbliższe graczowi.
        missing.sort((a, b) => gap(a, pos) - a.level * 40 - gap(b, pos) + b.level * 40);
        let done = 0;
        for (const node of missing) {
          if (node.mesh === null && !work(node, end)) break;
          done++;
          if (performance.now() >= end) break;
        }
        if (budget !== Infinity && done < missing.length) { // zostaje na następną klatkę, ale pokazujemy to, co gotowe
          stamp++;
          visible = new Set();
          select(pos, distance, visible, []);
          break;
        }
      }
      for (const mesh of shown) if (!visible.has(mesh)) scene.remove(mesh);
      for (const mesh of visible) if (!shown.has(mesh)) scene.add(mesh);
      shown = visible;
      if (nodes.size > 4 * roots.length + VIEW.spare + visible.size * 2) {
        const old = [...nodes.values()].filter((node) => node.used < stamp - 1 && node.level < TOP).sort((a, b) => a.used - b.used);
        for (const node of old.slice(0, Math.max(0, old.length - VIEW.spare))) release(node);
        for (const node of nodes.values()) if (node.children?.some((c) => nodes.get(c.key) !== c)) node.children = null;
      }
    },
  };
}
