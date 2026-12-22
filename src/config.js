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

export const SPAWN = {
  points: 24, // miejsca startu dookoła brzegu
  inland: 2.5, // metry od wody
  crowded: 20, // bliżej niż tyle do innego gracza szukamy miejsca od nowa
  settleTime: 10, // przez tyle sekund po wejściu, o ile gracz jeszcze się nie ruszył
};

export const NETWORK = {
  sendInterval: 50, // ms, czyli 20 stanów na sekundę
  delay: 100, // ms, z takim opóźnieniem rysujemy innych graczy
  maxGuess: 100, // ms, jak długo przedłużać ruch bez nowych danych
  jump: 5, // metry, większy skok przestawia postać od razu
  maxSpeed: 25, // szybsze stany odrzucamy jako błędne
  maxStates: 40,
  profileWait: 1000, // ms, potem gracz bez profilu pojawia się jako „Wiking”
};

export const NAME_TAG = {
  y: 2.2,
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
  minDistance: 0.25, // plecami do drzewa kamera podchodzi aż do głowy
  hideBodyDistance: 0.9, // bliżej niż tyle własna postać znika, żeby nie zasłaniać widoku
  height: 1.7, // punkt nad stopami, na który patrzy kamera
  startPitch: 0.28,
  minPitch: -0.15,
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
};
