// Wszystkie liczby balansu w jednym miejscu. Metry, sekundy, radiany.

export const WORLD = {
  seed: 7341, // zmiana ziarna = inna mapa u wszystkich graczy
  shoreRadius: 42,
  wallRadius: 46, // niewidzialna ściana w wodzie
  wallDepth: 0.6, // głębokość wody przy ścianie
  seaDepth: 2.5, // dno daleko za ścianą
  terrainRadius: 74,
  cell: 1.6, // bok trójkąta terenu
  beachHeight: 0.7,
  hillHeight: 1.8, // razem z plażą daje szczyty do ok. 2,5 m
  clearingRadius: 10, // polana bez drzew
  clearingHeight: 0.9,
  maxStep: 0.15, // najdłuższy ruch między sprawdzeniami kolizji
  minGap: 1.4, // wolne przejście między przeszkodami
};

// radius: promień kolizji przy skali 1. Obejmuje dolne gałęzie, żeby postać nie stała w środku korony.
export const OBSTACLES = {
  pine: { count: 42, radius: 0.9, top: 3.8, shoreGap: 5, sink: 0.12 },
  oak: { count: 28, radius: 0.8, top: 3.8, shoreGap: 5, sink: 0.12 },
  rock: { count: 20, radius: 0.72, top: 0.75, shoreGap: 1.5, sink: 0.05 },
};
export const OBSTACLE_VARIANTS = 3;
export const OBSTACLE_SCALE = [0.8, 1.4];

// Chatka kowala na skraju polany, otwartym frontem do środka wyspy.
export const SMITHY = {
  x: 8,
  z: -5.2,
  yaw: -0.994,
  width: 5,
  depth: 4,
  seed: 51,
  flatRadius: 4.8, // tu teren jest równy, dalej łagodnie przechodzi w pagórki
  blendRadius: 8.5,
  treeRadius: 5, // bliżej środka chatki nie sięga żadne drzewo ani kamień
  glow: 9, // jasność żaru
  smoke: { puffs: 14, life: 7, rise: 4.5, drift: 2.2 },
};

// Smiðr. Miejsce liczone od środka chatki.
export const SMITH = {
  x: 0.42,
  z: 0.12,
  turn: 0.3, // młot trzyma w prawej ręce, więc stoi lekko bokiem do kowadła
  radius: 0.4,
  tunic: '#5b4636',
  shoulders: 1.18,
  stoop: 0.16, // pochylenie nad kowadłem
  tagHeight: 2.0,
  hits: 3, // tyle uderzeń, potem przerwa
  hitEvery: 1.1,
  hitAt: 0.7,
  rest: 3.5,
  talkDistance: 2.5,
};

export const PLAYER = {
  radius: 0.4,
  runSpeed: 5,
  walkSpeed: 2.2,
  acceleration: 12, // jak szybko prędkość dogania klawisze (1/s)
  turnSpeed: 18, // jak szybko postać obraca się za kamerą (1/s)
  pushSpeed: 6, // jak szybko gracze rozsuwają się, gdy na siebie wejdą (szybciej niż bieg)
  health: 100,
  stamina: 100,
};

const DEGREES = Math.PI / 180;

// Dane broni. ready: czy można ją wybrać. shield: czy blokuje tarczą. blockPass: część obrażeń, którą przepuszcza blok bez tarczy.
// windup: najkrótszy zamach, dłużej trwa, dopóki przycisk jest wciśnięty. hitAt i duration liczone od wyprowadzenia ciosu.
// push: droga odrzutu trafionego. recoil: droga odrzutu atakującego, gdy trafi w blok. blocked*: ile traci blokujący tarczą.
export const WEAPONS = {
  sword: {
    name: 'Miecz', text: 'Równy we wszystkim. Szybki cios i pełna osłona tarczy.', ready: true, shield: true,
    light: {
      damage: 15, stamina: 15, windup: 0.25, windupSpeed: 0.6, hitAt: 0.09, duration: 0.36, reach: 2.0, arc: 100 * DEGREES,
      push: 0.6, recoil: 0.8, blockedDamage: 0, blockedStamina: 12,
    },
    heavy: {
      damage: 35, stamina: 40, windup: 0.5, windupSpeed: 0.4, hitAt: 0.09, duration: 0.36, reach: 2.4, arc: 120 * DEGREES,
      push: 1.4, recoil: 1.5, blockedDamage: 10, blockedStamina: 35,
    },
  },
  spear: {
    name: 'Włócznia', text: 'Pchnięcie sięga najdalej, ale trzeba dobrze celować.', ready: true, shield: true,
    light: {
      damage: 13, stamina: 13, windup: 0.25, windupSpeed: 0.6, hitAt: 0.09, duration: 0.38, reach: 2.8, arc: 40 * DEGREES,
      push: 0.6, recoil: 0.8, blockedDamage: 0, blockedStamina: 10,
    },
    heavy: {
      damage: 30, stamina: 35, windup: 0.5, windupSpeed: 0.4, hitAt: 0.1, duration: 0.42, reach: 2.8, arc: 40 * DEGREES,
      push: 1.2, recoil: 1.4, blockedDamage: 9, blockedStamina: 31,
    },
  },
  axe: {
    name: 'Duży topór', text: 'Wolny i ciężki. Mocno odrzuca, a blok trzonkiem przepuszcza połowę obrażeń.', ready: true, shield: false, blockPass: 0.5,
    light: {
      damage: 25, stamina: 25, windup: 0.45, windupSpeed: 0.5, hitAt: 0.12, duration: 0.5, reach: 2.3, arc: 140 * DEGREES,
      push: 1.1, recoil: 1.0, blockedDamage: 0, blockedStamina: 20,
    },
    heavy: {
      damage: 55, stamina: 50, windup: 0.8, windupSpeed: 0.35, hitAt: 0.13, duration: 0.6, reach: 2.3, arc: 140 * DEGREES,
      push: 2.2, recoil: 1.8, blockedDamage: 16, blockedStamina: 44,
    },
  },
  bow: {
    name: 'Łuk', text: 'Im dłużej napinasz, tym mocniej i dalej leci strzała. Bez bloku.', ready: true, shield: false,
    // Zakresy: od najkrótszego do pełnego napięcia. duration: przerwa między strzałami. ranged: trafia strzała, nie ręka.
    shot: {
      ranged: true, damage: [10, 25], speed: [25, 45], stamina: 10, windup: 0.3, fullDraw: 1, windupSpeed: 0.5, hitAt: 0.05, duration: 0.5,
      push: 0.3, blockedDamage: 0, blockedStamina: 5,
    },
  },
};

export const ARROW = {
  gravity: 10,
  life: 5, // tyle sekund leci albo tkwi, potem znika
  step: 0.1, // najdłuższy odcinek lotu między sprawdzeniami
  size: 1.5, // w locie większa niż na cięciwie, żeby było ją widać
  bodyRadius: 0.42,
  bodyHeight: 1.9,
  startHeight: 1.42, // wysokość łuku nad stopami
  aimRange: 90, // tak daleko szukamy punktu pod celownikiem
  max: 160,
};

export const JUMP = {
  height: 1.2,
  gravity: 20,
  stamina: 10,
  headRoom: 1.95, // na tej wysokości nad stopami skok zatrzymuje się na dachu
};

export const COMBAT = {
  blockArc: 140 * DEGREES, // blok chroni tylko od przodu
  reachHeight: 1.5, // przy większej różnicy wysokości cios nie trafia
  recoilLock: 0.3, // tyle atakujący nie może zacząć ataku po trafieniu w tarczę
  pushFade: 6, // jak szybko gaśnie odrzut (1/s)
  stun: 0.9, // ogłuszenie po przełamaniu gardy
  staminaRegen: 25,
  staminaRegenBlocking: 8,
  staminaDelay: 0.8, // przerwa po wydaniu staminy
  healthRegen: 5,
  healthDelay: 8, // przerwa po obrażeniach
  respawnTime: 4,
  protection: 2, // nietykalność po odrodzeniu
};

export const SPAWN = {
  points: 24, // miejsca startu dookoła brzegu
  inland: 2.5, // metry od wody
  crowded: 20, // bliżej niż tyle do innego gracza szukamy miejsca od nowa
  yieldTime: 1500, // ms, tyle drugi gracz czeka, aż ustąpi pierwszy
  settleTime: 10, // przez tyle sekund po wejściu, o ile gracz jeszcze się nie ruszył
};

export const NETWORK = {
  sendInterval: 50, // ms, czyli 20 stanów na sekundę
  delay: 100, // ms, z takim opóźnieniem rysujemy innych graczy
  maxGuess: 100, // ms, jak długo przedłużać ruch bez nowych danych
  jump: 5, // metry, większy skok przestawia postać od razu
  maxSpeed: 25, // szybsze stany odrzucamy jako błędne
  maxHeight: 4, // wyżej nad ziemią nikt nie doskoczy
  maxStates: 40,
  hitSlack: 3, // metry ponad zasięg ciosu, na ruch obu graczy w czasie opóźnienia sieci
  hitRate: 0.5, // ciosy jednego gracza częściej niż co tę część trwania ataku są odrzucane
  poseGrace: 400, // ms po zdarzeniu ciosu, w których spóźnione stany nie zmieniają zamachu
  recoilWindow: 1500, // ms od naszego trafienia, w których blok jeszcze nas odrzuca
  killWindow: 3000, // ms od naszego trafienia, w których śmierć liczy się jako nasze zabójstwo
  profileWait: 1000, // ms, potem gracz bez profilu pojawia się jako „Wiking”
};

export const SOUND = {
  volume: 0.7, // na start, potem decyduje suwak
  nearDistance: 3, // do tej odległości pełna głośność
  rolloff: 1.3,
  maxDistance: 45,
  maxVoices: 40,
  waveNear: 0.35, // głośność fal na brzegu i w głębi wyspy
  waveFar: 0.02,
  waveReach: 24,
  loudness: {
    swingLight: 0.35, swingHeavy: 0.5, hurtLight: 0.8, hurtHeavy: 1, shield: 0.8, guardBreak: 1, death: 0.9, respawn: 0.4,
    stepGrass: 0.22, stepSand: 0.16, stepWater: 0.28, jump: 0.25, land: 0.5, anvil: 0.45, bowShot: 0.55, arrowStick: 0.5,
  },
};

export const NAME_TAG = {
  y: 2.06, // dolna krawędź napisu
  size: 0.24, // wysokość napisu w metrach
  growFrom: 7, // od tej odległości napis rośnie, żeby dało się go przeczytać
  maxGrow: 3.5,
};

export const MENU_VIEW = {
  distance: 4.3,
  narrowDistance: 7.5, // wąskie okno: panel na dole, wiking nad nim
  narrowWidth: 760,
  height: 1.35,
  lookAt: 1.0,
  spin: 0.45, // obrót podglądu (rad/s)
};

export const CAMERA = {
  fov: 60,
  distance: 4.4,
  minDistance: 0.06, // plecami do drzewa albo ściany kamera podchodzi aż do głowy
  hideBodyDistance: 0.9, // bliżej niż tyle własna postać znika, żeby nie zasłaniać widoku
  height: 1.75, // punkt nad stopami, na który patrzy kamera
  side: 0.6, // przesunięcie nad prawe ramię, żeby własna postać nie zasłaniała przeciwnika
  startPitch: 0.28,
  aimDistance: 2.6, // bliżej przy napinaniu łuku
  minPitch: -0.45,
  maxPitch: 1.1,
  sensitivity: 0.0023, // radiany na piksel myszy
  groundClearance: 0.4,
  returnSpeed: 5, // powrót na pełną odległość po ominięciu drzewa (1/s)
};

export const ANIMATION = {
  walkStride: 1.6, // metry na jeden pełny cykl kroków, zmierzone z ruchu stóp w klipach
  runStride: 2.9,
  blendTime: 0.12,
  maxLegTurn: 0.9, // największy skręt nóg przy chodzeniu bokiem
  attackClip: { windup: 0.35, hit: 0.47, end: 0.85 }, // chwile w klipie Attack
  hitTime: 0.15, // odchylenie i błysk po trafieniu
  hitLean: 0.4,
  fallTime: 0.6, // przewrócenie na plecy
  lieHeight: 0.2, // żeby leżące ciało nie zapadało się w ziemię
  blinkTime: 0.12,
  // Skok: obroty uda i łydki w powietrzu (radiany), ugięcie kolan przy lądowaniu
  jump: { blendTime: 0.1, left: [-1.05, 1.45], right: [-0.4, 1.1], landTime: 0.24, landBend: 0.65, boneLength: 0.33 },
};
