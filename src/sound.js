// Dźwięki liczone w kodzie, bez plików. Każdy przepis to kilka warstw szumu i tonów, raz zamienionych na próbki.
import { SOUND } from './config.js';
import { rng } from './lowpoly.js';

const RATE = 44100;
const STORAGE_KEY = 'wikingowie-dzwiek';

// noise: szum przepuszczony wokół częstotliwości, tone: czysty ton. from -> to: częstotliwość na początku i końcu (Hz),
// time: długość (s), delay: opóźnienie, gain: głośność warstwy, attack: narastanie, fade: jak stromo cichnie, width: szerokość pasma szumu
const RECIPES = {
  swingLight: [{ noise: true, from: 900, to: 2600, time: 0.2, attack: 0.07, width: 0.7 }],
  swingHeavy: [{ noise: true, from: 320, to: 1300, time: 0.32, attack: 0.12, width: 0.8 }],
  hurtLight: [{ from: 190, to: 70, time: 0.16 }, { noise: true, from: 1400, to: 500, time: 0.08, gain: 0.7, width: 1.2 }],
  hurtHeavy: [{ from: 125, to: 42, time: 0.3 }, { noise: true, from: 800, to: 250, time: 0.14, gain: 0.8, width: 1.3 }],
  shield: [
    { from: 340, to: 290, time: 0.12 }, { from: 905, to: 890, time: 0.2, gain: 0.35 }, { from: 1420, to: 1400, time: 0.14, gain: 0.2 },
    { noise: true, from: 2200, to: 900, time: 0.05, gain: 0.8, width: 1.2 },
  ],
  guardBreak: [
    { noise: true, from: 2600, to: 400, time: 0.28, width: 1.4 }, { from: 420, to: 90, time: 0.35, gain: 0.8 },
    { noise: true, from: 1500, to: 700, time: 0.12, delay: 0.09, gain: 0.7, width: 1.2 },
  ],
  death: [
    { from: 210, to: 70, time: 0.6, attack: 0.03, gain: 0.7 }, { from: 90, to: 38, time: 0.25, delay: 0.55 },
    { noise: true, from: 500, to: 200, time: 0.16, delay: 0.55, gain: 0.8, width: 1.3 },
  ],
  respawn: [
    { from: 330, to: 330, time: 0.5, attack: 0.04, gain: 0.6 }, { from: 440, to: 440, time: 0.5, attack: 0.04, delay: 0.12, gain: 0.6 },
    { from: 660, to: 660, time: 0.7, attack: 0.04, delay: 0.24, gain: 0.6 },
  ],
  stepGrass: [{ noise: true, from: 620, to: 300, time: 0.09, attack: 0.012, width: 1.2 }, { from: 95, to: 60, time: 0.06, gain: 0.5 }],
  stepSand: [{ noise: true, from: 2100, to: 1100, time: 0.13, attack: 0.03, width: 1.4 }],
  stepWood: [{ from: 190, to: 120, time: 0.08, fade: 3 }, { noise: true, from: 900, to: 420, time: 0.05, gain: 0.7, width: 1.2 }],
  stepWater: [
    { noise: true, from: 500, to: 1700, time: 0.22, attack: 0.03, width: 0.9 }, { from: 260, to: 620, time: 0.09, delay: 0.05, gain: 0.25 },
  ],
  roll: [{ noise: true, from: 420, to: 900, time: 0.36, attack: 0.08, fade: 1.6, width: 1.1 }, { from: 90, to: 50, time: 0.12, delay: 0.16, gain: 0.7 }],
  jump: [{ noise: true, from: 350, to: 900, time: 0.14, attack: 0.03, width: 1 }],
  bowShot: [{ from: 210, to: 130, time: 0.22, fade: 3 }, { noise: true, from: 2400, to: 900, time: 0.09, gain: 0.6, width: 1 }],
  arrowStick: [{ from: 240, to: 110, time: 0.09 }, { noise: true, from: 1700, to: 700, time: 0.05, gain: 0.8, width: 1.2 }],
  anvil: [
    { from: 1180, to: 1175, time: 0.9, fade: 4 }, { from: 2790, to: 2780, time: 0.6, gain: 0.5, fade: 4 }, { from: 4430, to: 4420, time: 0.35, gain: 0.3, fade: 4 },
    { noise: true, from: 3000, to: 1500, time: 0.04, gain: 0.6, width: 1.2 },
  ],
  land: [{ from: 105, to: 48, time: 0.15 }, { noise: true, from: 700, to: 250, time: 0.12, gain: 0.7, width: 1.3 }],
};
export const SOUND_NAMES = Object.keys(RECIPES);

// Filtr pasmowy o przesuwanej częstotliwości.
function layerSamples({ noise, from, to, time, attack = 0.003, fade = 2.2, width = 1 }, random) {
  const out = new Float32Array(Math.ceil(time * RATE));
  let low = 0, band = 0, turn = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / RATE, k = t / time, frequency = from * (to / from) ** k;
    const envelope = Math.min(1, t / attack) * (1 - k) ** fade;
    if (noise) {
      const f = 2 * Math.sin((Math.PI * frequency) / RATE), high = random() * 2 - 1 - low - width * band;
      band += f * high;
      low += f * band;
      out[i] = band * envelope;
    } else {
      turn += frequency / RATE;
      out[i] = Math.sin(turn * Math.PI * 2) * envelope;
    }
  }
  return normalize(out);
}

function normalize(samples) {
  let peak = 0;
  for (const v of samples) peak = Math.max(peak, Math.abs(v));
  return peak ? samples.map((v) => v / peak) : samples;
}

export function renderSound(name) {
  const random = rng(SOUND_NAMES.indexOf(name) + 1), layers = RECIPES[name];
  const out = new Float32Array(Math.ceil(Math.max(...layers.map((l) => (l.delay ?? 0) + l.time)) * RATE) + 1);
  for (const layer of layers) {
    const start = Math.floor((layer.delay ?? 0) * RATE), { gain = 1 } = layer;
    layerSamples(layer, random).forEach((v, i) => { out[start + i] += v * gain; });
  }
  return normalize(out);
}

// Fale: szum, który dwa razy na pętlę przybiera i cichnie. Początek jest zmieszany z końcem, więc pętli nie słychać.
export function renderWaves(seconds = 9) {
  const random = rng(99), length = seconds * RATE, seam = RATE, raw = new Float32Array(length + seam);
  let low = 0;
  for (let i = 0; i < raw.length; i++) {
    const swell = (0.5 - 0.5 * Math.cos((i / length) * Math.PI * 4)) ** 1.5;
    low += (0.02 + 0.1 * swell) * (random() * 2 - 1 - low);
    raw[i] = low * (0.25 + 0.75 * swell);
  }
  const out = raw.slice(0, length);
  for (let i = 0; i < seam; i++) out[i] = raw[i] * (i / seam) + raw[length + i] * (1 - i / seam);
  return normalize(out);
}

function loadSettings() {
  try {
    const { volume, muted } = JSON.parse(localStorage.getItem(STORAGE_KEY)) ?? {};
    return { volume: volume >= 0 && volume <= 1 ? volume : SOUND.volume, muted: muted === true };
  } catch {
    return { volume: SOUND.volume, muted: false };
  }
}

export function createSound() {
  const settings = loadSettings(), buffers = {}, ear = { x: 0, y: 0, z: 0 };
  let context = null, master = null, waves = null, voices = 0;
  const log = import.meta.env?.DEV ? [] : null; // dla testów: co i kiedy zagrało

  function applyVolume() {
    if (master) master.gain.setTargetAtTime(settings.muted ? 0 : settings.volume ** 2, context.currentTime, 0.02);
  }

  function toBuffer(samples) {
    const buffer = context.createBuffer(1, samples.length, RATE);
    buffer.copyToChannel(samples, 0);
    return buffer;
  }

  // Przeglądarka pozwala grać dopiero po pierwszym kliknięciu albo klawiszu.
  function wake() {
    if (context) return void (document.hidden || context.resume());
    try { context = new AudioContext(); } catch { return; }
    master = context.createGain();
    master.gain.value = 0;
    const limiter = context.createDynamicsCompressor(); // wiele ciosów naraz nie przesteruje głośnika
    master.connect(limiter).connect(context.destination);
    for (const name of SOUND_NAMES) buffers[name] = toBuffer(renderSound(name));
    waves = context.createGain();
    waves.gain.value = 0;
    const loop = new AudioBufferSourceNode(context, { buffer: toBuffer(renderWaves()), loop: true });
    loop.connect(waves).connect(master);
    loop.start();
    applyVolume();
  }
  for (const event of ['pointerdown', 'keydown']) addEventListener(event, wake);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) context?.suspend();
    else context?.resume();
  });

  return {
    log,
    settings,
    get output() { return master; },
    get context() { return context; },
    setVolume(volume, muted) {
      Object.assign(settings, { volume, muted });
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(settings)); } catch { /* bez zapisu też gra */ }
      applyVolume();
    },

    // at: { x, y, z } źródła albo null dla własnej postaci, którą słychać zawsze pośrodku
    play(name, at = null, gain = 1) {
      const reach = SOUND.reach[name];
      if (at && Math.hypot(at.x - ear.x, at.y - ear.y, at.z - ear.z) > (reach ?? SOUND.maxDistance)) return;
      log?.push({ name, at: at && { ...at }, time: performance.now() });
      if (!context || context.state !== 'running' || voices >= SOUND.maxVoices) return;
      const source = new AudioBufferSourceNode(context, { buffer: buffers[name], playbackRate: 0.94 + Math.random() * 0.12 });
      const level = new GainNode(context, { gain: gain * SOUND.loudness[name] });
      source.connect(level);
      if (at) {
        const panner = new PannerNode(context, {
          panningModel: 'HRTF',
          ...(reach ? { distanceModel: 'linear', refDistance: 1, maxDistance: reach, rolloffFactor: 1 }
            : { distanceModel: 'inverse', refDistance: SOUND.nearDistance, rolloffFactor: SOUND.rolloff }),
          positionX: at.x, positionY: at.y, positionZ: at.z,
        });
        level.connect(panner).connect(master);
      } else level.connect(master);
      voices++;
      source.onended = () => { voices--; };
      source.start();
    },

    // Uszy są w głowie postaci i patrzą tam, gdzie kamera. shore: metry do brzegu albo null, gdy fal ma nie być.
    listen(head, yaw, shore) {
      Object.assign(ear, { x: head.x, y: head.y, z: head.z });
      if (!context) return;
      const { listener } = context, place = { positionX: head.x, positionY: head.y, positionZ: head.z, forwardX: Math.sin(yaw), forwardY: 0, forwardZ: Math.cos(yaw) };
      if (listener.positionX) for (const [name, value] of Object.entries(place)) listener[name].value = value;
      else { // starszy Firefox
        listener.setPosition(head.x, head.y, head.z);
        listener.setOrientation(place.forwardX, 0, place.forwardZ, 0, 1, 0);
      }
      const near = shore === null ? 0 : Math.max(0, 1 - Math.max(0, shore) / SOUND.waveReach);
      const level = shore === null ? 0 : SOUND.waveFar + (SOUND.waveNear - SOUND.waveFar) * near ** 2;
      waves.gain.setTargetAtTime(level, context.currentTime, 0.3);
    },
  };
}
