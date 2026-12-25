// Morze: jedna funkcja wysokości fali dla grafiki, łodzi i wszystkiego, co pływa, wspólny czas graczy i tafla wody.
import * as THREE from 'three';
import { inLake, shoreDistance } from './coast.js';
import { SEA } from './config.js';

const { clamp, lerp, smoothstep } = THREE.MathUtils;

// ---------- fale ----------

const waves = SEA.waves.map(({ angle, length, height, speed }) => {
  const k = (2 * Math.PI) / length;
  return { x: Math.cos(angle) * k, z: Math.sin(angle) * k, turn: speed * k, amplitude: height / 2 };
});
const CREST = waves.reduce((sum, w) => sum + w.amplitude, 0);

function openWave(x, z, time) {
  let y = 0;
  for (const w of waves) y += w.amplitude * Math.sin(w.x * x + w.z * z - w.turn * time);
  return y;
}

// Siła fal w danym miejscu: 1 na otwartym morzu, SEA.calm przy brzegu. Linia brzegu jest kosztowna, więc każdy kwadrat morza
// liczymy raz, gdy ktoś pierwszy raz o niego zapyta. Kwadrat w całości na otwartym morzu to null.
const CELL = 2.5, TILE = 24, SIDE = TILE + 1, SPAN = TILE * CELL, strengths = new Map();
function measureTile(tx, tz) {
  const middleX = (tx + 0.5) * SPAN, middleZ = (tz + 0.5) * SPAN;
  if (shoreDistance(middleX, middleZ) < -(SEA.calmWidth + SPAN) && !inLake(middleX, middleZ)) return null;
  return Float32Array.from({ length: SIDE * SIDE }, (_, n) => {
    const x = (tx * TILE + (n % SIDE)) * CELL, z = (tz * TILE + Math.floor(n / SIDE)) * CELL;
    return inLake(x, z) ? SEA.calm : lerp(SEA.calm, 1, smoothstep(-shoreDistance(x, z), SEA.calmStart, SEA.calmWidth));
  });
}
let lastKey = NaN, lastTile = null;
function strengthAt(x, z) {
  const u = x / CELL, v = z / CELL, i = Math.floor(u), j = Math.floor(v), tx = Math.floor(i / TILE), tz = Math.floor(j / TILE), key = tx * 65536 + tz;
  if (key !== lastKey) {
    lastTile = strengths.get(key);
    if (lastTile === undefined) strengths.set(key, lastTile = measureTile(tx, tz));
    lastKey = key;
  }
  if (!lastTile) return 1;
  const n = (j - tz * TILE) * SIDE + i - tx * TILE;
  return lerp(lerp(lastTile[n], lastTile[n + 1], u - i), lerp(lastTile[n + SIDE], lastTile[n + SIDE + 1], u - i), v - j);
}

// Wysokość powierzchni wody w danej chwili wspólnego czasu.
export const waveHeight = (x, z, time) => openWave(x, z, time) * strengthAt(x, z);
// Najwyżej tyle sięga tu fala.
export const waveTop = (x, z) => CREST * strengthAt(x, z);

// ---------- wspólny czas ----------

// Każdy zaczyna od zegara komputera, a potem dorównuje do tego, kto jest najdalej. Spóźniona wiadomość podaje czas trochę
// za mały, więc nikt nie wyprzedza innych i czas nie przyspiesza sam od siebie. Różnica między graczami to najwyżej opóźnienie sieci.
export function createClock() {
  let time = Date.now() / 1000 - SEA.epoch, behind = 0;
  return {
    get time() { return time; },
    advance(dt) {
      const catchUp = behind > SEA.jump ? behind : Math.min(behind, SEA.catchUp * dt);
      behind -= catchUp;
      time += dt + catchUp;
    },
    // waiting: ile sekund minęło od ostatniej klatki. Najbliższe advance() i tak je doliczy, więc nie są zaległością.
    hear(other, waiting = 0) { behind = Math.max(behind, other - time - waiting); },
  };
}

// ---------- tafla ----------

const STEP = SEA.cell, ROW = (STEP * Math.sqrt(3)) / 2, COLS = Math.ceil(SEA.radius / STEP), ROWS = 2 * Math.ceil(SEA.radius / ROW / 2);

// Siatka równych trójkątów idzie za graczem skokami o całe pola, więc jej wierzchołki trzymają się stałych miejsc na morzu.
// Dalej od SEA.radius woda jest płaska aż po horyzont.
export function makeWater() {
  const width = 2 * COLS + 1, height = 2 * ROWS + 1, inner = width * height, spots = [], index = [];
  for (let j = -ROWS; j <= ROWS; j++) for (let i = -COLS; i <= COLS; i++) spots.push((i + (Math.abs(j) % 2) / 2) * STEP, 0, j * ROW);
  for (let j = 0; j < height - 1; j++) for (let i = 0; i < width - 1; i++) {
    const a = j * width + i, b = a + 1, c = a + width, d = c + 1;
    if (Math.abs(j - ROWS) % 2) index.push(a, c, d, a, d, b);
    else index.push(a, c, b, b, c, d);
  }
  // Pas do horyzontu: brzeg siatki połączony z dużym prostokątem.
  const edge = [];
  for (let i = 0; i < width; i++) edge.push(i);
  for (let j = 1; j < height; j++) edge.push(j * width + width - 1);
  for (let i = width - 2; i >= 0; i--) edge.push((height - 1) * width + i);
  for (let j = height - 2; j > 0; j--) edge.push(j * width);
  edge.forEach((n) => { const x = spots[3 * n], z = spots[3 * n + 2], far = SEA.horizon / Math.hypot(x, z); spots.push(x * far, 0, z * far); });
  edge.forEach((n, i) => {
    const next = (i + 1) % edge.length;
    index.push(n, edge[next], inner + next, n, inner + next, inner + i);
  });

  const geometry = new THREE.BufferGeometry().setIndex(index), position = new THREE.Float32BufferAttribute(spots, 3).setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('position', position);
  const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({
    color: SEA.color, transparent: true, opacity: SEA.opacity, flatShading: true, roughness: 0.35, metalness: 0,
  }));
  // Kolor każdej ścianki zależy od wysokości fali, dzięki temu łagodne fale widać też z góry i pod słońce.
  mesh.material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nflat varying float vWave;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWave = position.y;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nflat varying float vWave;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        float crest = vWave / ${CREST.toFixed(3)};
        diffuseColor.rgb *= 1.0 + ${SEA.bright.toFixed(3)} * crest;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.75, 0.93, 0.97), ${SEA.foam.toFixed(3)} * smoothstep(0.35, 0.9, crest));`);
  };
  mesh.material.defines = { STANDARD: '', OPEN_SEA: '' }; // woda ginie w kolorze nieba, a nie lądu (haze.js)
  mesh.frustumCulled = false;
  const power = new Float32Array(inner), heights = new Float64Array(inner), { array } = position;
  let atX = NaN, atZ = NaN;
  return {
    mesh,
    update(time, center) {
      const x = Math.round(center.x / STEP) * STEP, z = Math.round(center.z / (2 * ROW)) * 2 * ROW;
      if (x !== atX || z !== atZ) {
        [atX, atZ] = [x, z];
        mesh.position.set(x, 0, z);
        for (let n = 0; n < inner; n++) {
          const dx = array[3 * n], dz = array[3 * n + 2];
          power[n] = strengthAt(x + dx, z + dz) * clamp((SEA.radius - Math.hypot(dx, dz)) / SEA.fade, 0, 1);
        }
      }
      // To samo co openWave(), ale szybciej: w rzędzie punkty są co STEP, więc sinus i cosinus następnego to obrót poprzednich o stały kąt.
      heights.fill(0);
      for (const w of waves) {
        const turnSin = Math.sin(w.x * STEP), turnCos = Math.cos(w.x * STEP);
        for (let n = 0; n < inner; n += width) {
          const phase = w.x * (x + array[3 * n]) + w.z * (z + array[3 * n + 2]) - w.turn * time;
          let sin = w.amplitude * Math.sin(phase), cos = w.amplitude * Math.cos(phase);
          for (let i = n; i < n + width; i++) {
            heights[i] += sin;
            [sin, cos] = [sin * turnCos + cos * turnSin, cos * turnCos - sin * turnSin];
          }
        }
      }
      for (let n = 0; n < inner; n++) array[3 * n + 1] = heights[n] * power[n];
      position.needsUpdate = true;
    },
  };
}
