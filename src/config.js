// Wszystkie liczby balansu w jednym miejscu. Metry, sekundy, radiany.

const DEGREES = Math.PI / 180;

export const WORLD = {
  seed: 7341, // zmiana ziarna = inna mapa u wszystkich graczy
  shallow: { width: 4, depth: 0.6, slope: 20 }, // płycizna przy brzegu, a za nią zbocze do seaDepth
  seaDepth: 4,
  terrainMargin: 32, // tyle metrów dna wokół wyspy należy do siatki terenu
  cell: 1.6, // bok trójkąta terenu
  smoothRadius: 0.45, // z takiego koła uśrednia się wysokość, na której rysujemy postać
  beachHeight: 1.05, // trawa leży wyżej, niż sięgają fale
  beachSlope: 3.8, // im mniej, tym bardziej stroma plaża
  gentleSlope: 8, // to samo na łagodnych plażach drugiej wyspy
  sandHeight: [0.68, 0.2], // do tej wysokości leży piasek, druga liczba to nierówność granicy z trawą
  clearingRadius: 10, // polana bez drzew
  clearingHeight: 1.25,
  maxStep: 0.15, // najdłuższy ruch między sprawdzeniami kolizji
  stepHeight: 0.12, // taki próg pokonuje się bez skoku
  footRadius: 0.15, // o tyle środek stóp może wystawać poza krawędź skrzyni
  slidePush: 0.1, // metry na krok: tak łagodnie odsuwa się ktoś, kto spada z krawędzi
  minGap: 1.4, // wolne przejście między przeszkodami
};

// Wyspy. Główna leży w środku układu i jest prawie okrągła (radius). Druga ma tylko drzewa, od brzegu do brzegu jest ok. 100 m.
// hills: wysokość pagórków ponad plażę. trees: ile pojedynczych drzew każdego rodzaju, główna bierze je z OBSTACLES i GROVES.
// Wszystkie miejsca na drugiej wyspie liczone są od jej środka: x w stronę od głównej wyspy, z na południe.
// outline: punkty linii brzegu po kolei, wygładzone krzywą. mounds: wzniesienia. beaches: tu plaża jest szeroka i łagodna. clearings: polany bez drzew.
export const ISLANDS = [
  { x: 0, z: 0, radius: 42, hills: 1.8 },
  {
    x: 181.3, z: 25, hills: 2, seed: 4127,
    outline: [
      [-8, -33], [-5, -48], [1, -64], [10, -70], [17, -63], [15, -48], [20, -36], [33, -30], [42, -15], [43, 1],
      [34, 12], [21, 17], [23, 28], [36, 34], [41, 48], [31, 60], [12, 66], [-11, 61], [-28, 53], [-38, 39],
      [-37, 24], [-25, 14], [-15, 4], [-18, -7], [-31, -13], [-40, -21], [-35, -34], [-21, -38],
    ],
    mounds: [{ x: -2, z: 36, radius: 27, height: 5.5 }, { x: 14, z: -10, radius: 23, height: 4 }, { x: -25, z: -25, radius: 13, height: 1.5 }],
    beaches: [{ x: -15, z: 4, radius: 17 }, { x: 21, z: 17, radius: 15 }],
    clearings: [{ x: 4, z: 9, radius: 9 }, { x: -8, z: 47, radius: 7 }, { x: 25, z: -14, radius: 7 }, { x: 25, z: 44, radius: 6 }],
    trees: { pine: 42, oak: 40 },
    groves: { count: 13, pines: 6, radius: 5, apart: 11 },
  },
  // Mini kontynent. Jest za duży, żeby policzyć go z góry, więc teren i rośliny powstają kawałkami (continent.js, terrain.js, flora.js).
  // outline: brzeg po kolei, lakes: jeziora na poziomie morza (każde to zamknięta linia brzegu). hills: szerokie wzniesienia (sharp: góra zwężająca się ku szczytowi), valleys: doliny (punkty osi, width: połowa szerokości, keep: jaka część wzgórza zostaje).
  // beaches: szerokie i łagodne plaże, cliffs: skalisty brzeg. meadows: duże, prawie płaskie polany na podanej wysokości. deserts: pustynie. forests: gęste lasy, share: część drzew, które są sosnami.
  {
    x: 140, z: 2010, seed: 8803, continent: true,
    outline: [
      [253, -1610], [161, -1615], [98, -1553], [76, -1450], [30, -1347], [-33, -1315], [-102, -1347], [-153, -1427], [-211, -1439], [-284, -1413], [-379, -1444],
      [-465, -1442], [-508, -1398], [-532, -1300], [-687, -1307], [-756, -1212], [-827, -998], [-850, -833], [-782, -753], [-650, -732], [-507, -753], [-382, -735],
      [-294, -686], [-364, -633], [-502, -635], [-639, -613], [-764, -625], [-883, -581], [-931, -422], [-931, -311], [-899, -230], [-994, -155], [-1091, 42], [-1119, 276],
      [-1098, 517], [-1056, 562], [-874, 626], [-807, 613], [-739, 517], [-735, 454], [-626, 228], [-574, 76], [-377, 84], [-275, 50], [-114, -200], [-82, -48], [-3, 54],
      [46, 125], [10, 194], [-124, 333], [-268, 508], [-488, 584], [-684, 748], [-751, 866], [-763, 1005], [-788, 1052], [-759, 1251], [-700, 1273], [-431, 1182],
      [-361, 1104], [-167, 952], [-40, 885], [10, 893], [4, 950], [-98, 1138], [-98, 1298], [29, 1553], [146, 1651], [248, 1713], [410, 1658], [628, 1606], [782, 1501],
      [870, 1371], [947, 1062], [1015, 1030], [1085, 915], [1076, 680], [1094, 515], [1104, 253], [1064, 2], [1076, -265], [995, -466], [953, -476], [849, -284], [836, -78],
      [798, 121], [710, 408], [670, 432], [572, 245], [481, 27], [492, -16], [556, -66], [671, -305], [662, -422], [572, -551], [784, -586], [838, -615], [865, -660],
      [888, -959], [818, -1253], [757, -1339], [650, -1422], [493, -1427], [378, -1452], [321, -1541],
    ],
    lakes: [
      [[-193, -913], [-153, -981], [-90, -1021], [-44, -1090], [13, -1078], [18, -1021], [-27, -981], [-50, -913], [-113, -895], [-153, -867]],
      [[41, -655], [64, -713], [121, -735], [156, -764], [190, -741], [173, -684], [133, -661], [104, -615], [58, -615]],
      [[-542, -478], [-524, -524], [-484, -541], [-454, -530], [-462, -490], [-490, -455], [-524, -450]],
    ],
    hills: [
      { x: 369, z: -1045, radius: 350, height: 98, sharp: 1 }, { x: 424, z: -1141, radius: 170, height: 26, sharp: 1 },
      { x: 276, z: -970, radius: 170, height: 18, sharp: 1 }, { x: 230, z: -905, radius: 190, height: 20 }, { x: -560, z: -1075, radius: 260, height: 36 },
      { x: -300, z: -1324, radius: 150, height: 18 }, { x: 356, z: -478, radius: 230, height: 30 }, { x: -707, z: -490, radius: 180, height: 18 },
      { x: 289, z: -1435, radius: 150, height: 16 }, { x: -924, z: 333, radius: 230, height: 28 }, { x: 253, z: 116, radius: 140, height: 14 },
      { x: 356, z: 642, radius: 450, height: 118, sharp: 1 }, { x: 247, z: 539, radius: 210, height: 34, sharp: 1 }, { x: 481, z: 733, radius: 220, height: 40, sharp: 1 },
      { x: 378, z: 802, radius: 160, height: 24, sharp: 1 }, { x: -513, z: 893, radius: 220, height: 26 }, { x: 527, z: 1373, radius: 200, height: 12 },
      { x: 790, z: 1030, radius: 200, height: 24 }, { x: 973, z: 105, radius: 150, height: 20 }, { x: 950, z: 562, radius: 170, height: 22 },
    ],
    valleys: [
      { width: 95, keep: 0.12, line: [[-20, -1306], [36, -1095], [81, -833], [13, -524], [104, -238], [230, 25], [196, 219], [-10, 436], [-44, 710], [70, 1053], [207, 1510]] },
      { width: 70, keep: 0.2, line: [[-10, 436], [-262, 642], [-559, 1076]] }, { width: 60, keep: 0.25, line: [[196, 219], [584, 425], [813, 596], [950, 790]] },
    ],
    beaches: [
      { x: -27, z: -1318, radius: 190 }, { x: -96, z: -192, radius: 120 }, { x: 13, z: 893, radius: 150 }, { x: 681, z: 436, radius: 110 }, { x: -736, z: 454, radius: 110 },
      { x: -296, z: -682, radius: 80 }, { x: 1087, z: 276, radius: 180 }, { x: 493, z: 1648, radius: 160 }, { x: -947, z: -250, radius: 120 },
      { x: 881, z: -775, radius: 140 }, { x: -153, z: -878, radius: 80 }, { x: 1, z: -1061, radius: 70 }, { x: 53, z: -627, radius: 65 }, { x: 184, z: -753, radius: 50 },
      { x: -536, z: -461, radius: 50 },
    ],
    cliffs: [
      { x: -650, z: -741, radius: 150 }, { x: -456, z: -638, radius: 120 }, { x: 790, z: -1301, radius: 160 }, { x: 1, z: 1522, radius: 160 },
      { x: 973, z: -476, radius: 130 }, { x: -1102, z: 276, radius: 190 }, { x: -759, z: 1190, radius: 130 }, { x: 824, z: -10, radius: 150 },
      { x: 287, z: -1575, radius: 110 },
    ],
    meadows: [
      { x: -307, z: -1118, radius: 75, height: 4 }, { x: -10, z: -410, radius: 95, height: 5 }, { x: -284, z: -490, radius: 85, height: 5 },
      { x: 481, z: -684, radius: 70, height: 7 }, { x: -707, z: -438, radius: 55, height: 13 }, { x: -822, z: -55, radius: 65, height: 6 },
      { x: 70, z: 379, radius: 110, height: 5 }, { x: -353, z: 825, radius: 85, height: 6 }, { x: 173, z: 1065, radius: 90, height: 5.5 },
      { x: 367, z: 1453, radius: 95, height: 6 }, { x: 881, z: 768, radius: 65, height: 7 },
    ],
    deserts: [
      { x: 356, z: 1453, radius: 380 }, { x: 93, z: 1316, radius: 260 }, { x: 607, z: 1442, radius: 270 }, { x: 298, z: 1133, radius: 200 },
      { x: 733, z: 1259, radius: 190 }, { x: -56, z: 1145, radius: 140 },
    ],
    forests: [
      { x: -262, z: -970, radius: 190, share: 0.8 }, { x: 161, z: -490, radius: 170, share: 0.25 }, { x: 600, z: -1115, radius: 170, share: 0.9 },
      { x: -444, z: -318, radius: 160, share: 0.3 }, { x: 260, z: -1255, radius: 130, share: 0.6 }, { x: -690, z: -1115, radius: 150, share: 0.95 },
      { x: 698, z: -810, radius: 170, share: 0.5 }, { x: -822, z: -410, radius: 140, share: 0.7 }, { x: -924, z: 390, radius: 200, share: 0.6 },
      { x: 538, z: 368, radius: 170, share: 0.85 }, { x: 630, z: 848, radius: 220, share: 0.9 }, { x: 1019, z: 448, radius: 150, share: 0.3 },
      { x: -513, z: 1019, radius: 190, share: 0.35 }, { x: 104, z: 710, radius: 130, share: 0.2 }, { x: 150, z: 1362, radius: 200, share: 0.75 },
      { x: 630, z: 1396, radius: 180, share: 0.3 }, { x: 950, z: -238, radius: 120, share: 0.8 }, { x: 36, z: -90, radius: 90, share: 0.6 },
    ],
  },
];

// Teren i rośliny kontynentu, wspólne dla każdego takiego lądu.
export const CONTINENT = {
  fieldCell: 4, // co tyle metrów liczona jest odległość od brzegu
  fieldMargin: 80, // tyle morza dookoła też należy do tej siatki
  coastRough: [[170, 42], [60, 26], [21, 9]], // nierówności brzegu: [rozmiar, siła] w metrach
  lakeRough: 0.45, // brzeg jezior ma taką część tych nierówności
  cliff: { height: 6, width: 10, uneven: 0.7 }, // skalisty brzeg: wysokość, na ilu metrach rośnie i jak bardzo się zmienia
  crags: { size: 95, height: 13, grow: 0.03 }, // skaliste garby na wzgórzach: rozmiar i wysokość w metrach, grow: o taką część wysokości góry są większe
  beachSlope: [5, 15], // jak WORLD.beachSlope: brzeg z trawą blisko wody i szeroka plaża
  plain: 2.2, // wysokość równin ponad plażę
  rolling: 2.6, // drobne pofalowanie równin
  rise: [12, 130], // w takiej odległości od brzegu zaczynają się i osiągają pełną wysokość wzgórza
  rockSlope: [0.42, 0.95], // bardziej strome ścianki są skałą: w skalistej okolicy i poza nią
  thinForest: [45, 88], // między tymi wysokościami las rzednie i zostają w nim same sosny
  snow: { from: 76, uneven: 26, steep: 0.85, pines: 14 }, // śnieg od takiej wysokości, granica faluje o tyle metrów, na stromym jest skała, ośnieżone sosny rosną już tyle niżej
  desert: { uneven: 1.5, dunes: 6, duneSize: 52, plants: 0.03, dryGrass: 0.12 }, // granica, wysokość i rozstaw wydm, szansa na suche drzewo lub krzew, odkąd trawa jest sucha
  highGrass: 26, // wyżej trawa jest jaśniejsza i sucha
  cellTiles: 16, // tyle pól siatki terenu ma bok zapamiętanego kawałka wysokości
};

// Drzewa i kamienie kontynentu. Każde pole o boku cell ma najwyżej jedno, a miejsce i rodzaj wynikają tylko z ziarna i numeru pola.
export const FLORA = {
  cell: 4,
  tile: 48, // bok kawałka
  forest: 0.95, // szansa na drzewo na polu w gęstym lesie i na otwartej równinie
  open: 0.014,
  rocks: [0.006, 0.1], // szansa na kamień na równinie i na stromym zboczu
  gap: 1, // przejście między pniami i kamieniami, gracz ma 0,8 m
  treeScale: [0.9, 1.65], // las na kontynencie jest wyższy niż na małych wyspach
  rockScale: [0.8, 1.9],
  slopeSink: 0.3, // na zboczu drzewo stoi głębiej, żeby pień nie wisiał
};

// Rysowanie dużego lądu.
export const VIEW = {
  distance: 900, // na start, potem decyduje suwak
  range: [300, 2000],
  step: 50,
  fogStart: 0.3, // od tej części odległości rysowania zaczyna się mgła
  landHaze: '#84aabd', // w takim kolorze ląd ginie we mgle i widać go na horyzoncie
  snowHaze: '#c3d4df', // w takim kolorze giną we mgle ośnieżone szczyty
  hazeDepth: 2600, // tyle metrów za granicą rysowania sylwetka zlewa się z niebem
  mountainHaze: 0.8, // góry w tle nigdy nie giną we mgle całkiem
  chunk: 32, // pól siatki na bok kawałka terenu
  levels: 4, // każdy poziom ma dwa razy rzadszą siatkę
  detail: 1.15, // kawałek dzieli się na cztery, gdy jest bliżej niż tyle swoich boków
  spare: 60, // tyle niepotrzebnych kawałków czeka w pamięci na powrót
  treeShare: 0.8, // część odległości rysowania, do której widać drzewa
  treeBlock: 4, // tyle kawałków lasu na bok rysujemy razem: mniejsze grupy to więcej wywołań rysowania
  treeMax: 800,
  treeNear: 62, // bliżej drzewa są dokładne
  treeRefresh: 6, // co tyle metrów ruchu zbieramy dokładne drzewa od nowa
  budget: 2.5, // ms na klatkę na nowe kawałki
  hurry: 14, // ms, gdy pod graczem nie ma jeszcze dokładnego terenu
};

// Niewidzialna ściana: okrąg wokół wszystkich lądów i morza.
export const WALL = { x: 120, z: 1830, radius: 2050 };

// Morze. Suma height to największa wysokość fali od doliny do grzbietu na otwartej wodzie.
export const SEA = {
  waves: [
    { angle: 24 * DEGREES, length: 31, height: 0.54, speed: 4.4 },
    { angle: 78 * DEGREES, length: 21, height: 0.37, speed: 3.6 },
    { angle: -34 * DEGREES, length: 14.5, height: 0.23, speed: 2.9 },
    { angle: 141 * DEGREES, length: 9.5, height: 0.12, speed: 2.2 },
  ],
  calm: 0.15, // przy brzegu zostaje taka część wysokości
  calmStart: 5, // dopiero tyle metrów od brzegu fale zaczynają rosnąć, więc przy pomoście jest spokojnie
  calmWidth: 45, // tyle metrów od brzegu fale są już pełne
  cell: 2.1, // bok trójkąta tafli
  radius: 125, // do tej odległości od gracza woda faluje, dalej jest płaska
  fade: 45,
  bright: 0.62, // o tyle grzbiety są jaśniejsze, a doliny ciemniejsze
  foam: 0.3, // tak mocno bieleją najwyższe grzbiety
  horizon: 5600,
  color: '#1d7fa8',
  opacity: 0.8,
  epoch: 1760000000, // od tej chwili (sekundy) liczy się wspólny czas morza
  jump: 1, // przy większej różnicy czas przeskakuje od razu, przy mniejszej dogania
  catchUp: 0.15, // tyle sekund nadrabia na sekundę
};

// radius: promień kolizji przy skali 1. Obejmuje dolne gałęzie, żeby postać nie stała w środku korony.
export const OBSTACLES = {
  pine: { count: 42, radius: 0.9, top: 3.8, shoreGap: 5, sink: 0.12 },
  oak: { count: 28, radius: 0.8, top: 3.8, shoreGap: 5, sink: 0.12 },
  // stand: na kamieniu można stać. Promień, wysokość na środku i spadek ku krawędzi.
  rock: { count: 20, radius: 0.72, top: 0.75, shoreGap: 1.5, sink: 0.05, stand: { radius: 0.62, height: 0.6, drop: 0.17 } },
  // Tylko na kontynentach, dlatego bez count.
  snowPine: { radius: 0.9, top: 3.8, shoreGap: 5, sink: 0.12 },
  deadTree: { radius: 0.45, top: 3, shoreGap: 5, sink: 0.12 },
  bush: { radius: 0.5, top: 0.8, shoreGap: 5, sink: 0.08 },
};
// Kępy sosen, dokładane po pojedynczych drzewach. gap: przejście między sosnami w kępie, gracz ma 0,8 m.
export const GROVES = { count: 9, pines: 6, radius: 4.6, apart: 9.5, gap: 1, shoreGap: 7 };
export const OBSTACLE_VARIANTS = 3;
export const OBSTACLE_SCALE = [0.8, 1.4];

// Chatka kowala na skraju polany, otwartym frontem do środka wyspy.
export const SMITHY = {
  x: 8,
  z: -5.2,
  yaw: -0.994,
  width: 3,
  depth: 3.5,
  seed: 51,
  flatRadius: 4.8, // tu teren jest równy, dalej łagodnie przechodzi w pagórki
  blendRadius: 8.5,
  treeRadius: 5, // bliżej środka chatki nie sięga żadne drzewo ani kamień
  glow: 6, // jasność żaru
  smoke: { puffs: 14, life: 7, rise: 4, drift: 2 },
  // Skrzynie obok chatki: miejsce, bok i obrót. Między skrzynią a ścianą musi się zmieścić gracz (0,8 m).
  crates: [{ x: 3, z: 1.1, size: 0.8, turn: 0.25 }, { x: 3.05, z: 0.1, size: 0.55, turn: -0.4 }, { x: -3.15, z: 0.7, size: 0.7, turn: 0.6 }],
};

// Wioska między polaną a wschodnim brzegiem. Wszystkie miejsca w wiosce liczone są od jej środka: +z w stronę morza, środek wyspy leży na z = -24.
// Przejścia między przedmiotami muszą mieć ponad 0,8 m albo być całkiem zamknięte. Sprawdza to tests/village.mjs.
const VILLAGE_ANGLE = 22.5 * DEGREES; // między dwoma miejscami startu graczy
export const VILLAGE = {
  x: 24 * Math.cos(VILLAGE_ANGLE),
  z: 24 * Math.sin(VILLAGE_ANGLE),
  yaw: 90 * DEGREES - VILLAGE_ANGLE,
  seed: 77,
  height: 1.25,
  flatRadius: 11.5, // tu teren jest równy
  blendRadius: 17,
  treeRadius: 12, // bliżej nie rośnie żadne losowe drzewo
  pathHalf: 0.85,
  pathGap: 1.1, // odstęp drzew i kamieni od krawędzi ścieżki
  paths: [
    [[0.2, -15.6], [1.1, -12], [0, -8], [0.2, -2], [-0.2, 4], [0.3, 10], [0, 15.2]], // polana, wioska, pomost
    [[5.3, -19.7], [3.4, -16.4], [0.9, -12.4]], // do Smiðra
    [[-3.4, -4.6], [0.1, -4.2]], [[3.6, -3.8], [0.1, -3.3]], [[-3.7, 3.3], [-0.1, 3.7]], [[3.5, 4.4], [0, 4.9]], // do drzwi
  ],
  huts: [
    { x: -5.9, z: -4.6, turn: 90 * DEGREES }, { x: 6, z: -3.8, turn: -90 * DEGREES },
    { x: -6.1, z: 3.6, turn: 98 * DEGREES }, { x: 5.9, z: 4.2, turn: -98 * DEGREES },
  ],
  fences: [
    [[-2.1, -9.7], [-6.6, -9], [-9.7, -6.6], [-9.7, -1.4]],
    [[2.1, -9.7], [7, -8.6], [9.8, -5.6], [9.8, -0.8]],
    [[-9.8, 1.2], [-9.6, 7], [-4.3, 8.8]],
    [[3.2, 9], [8.7, 7.7]],
  ],
  barrels: [[-3.2, -6.05], [-3.15, -6.8], [3.25, -2.35], [3.1, 2.75], [-3.26, 5.35], [2, 13.2], [2.75, 13.1]],
  crates: [
    { x: 6.3, z: -1.42, size: 0.8, turn: 0.04 }, { x: 5.45, z: -1.56, size: 0.55, turn: -0.05 }, { x: 3.2, z: 6.75, size: 0.7, turn: 0.4 },
    { x: -2, z: 13.2, size: 0.75, turn: 0.3 }, { x: -2.95, z: 13.35, size: 0.55, turn: -0.2 },
  ],
  logs: [{ x: -6.2, z: -1.95, turn: 0 }],
  rocks: [[3.4, -7.5, 0.8], [8.9, 1.3, 1], [-8.4, 0, 0.85], [-2.9, 10.4, 1.1], [4.2, 11.3, 0.9]], // x, z, skala
};

// Pomost na przedłużeniu ścieżki. start i end: metry od środka wyspy.
export const PIER = { seed: 78, start: 38.6, end: 46.5, width: 2.1, top: 0.8 };

// Łódź. Na początku stoi burtą do końca pomostu. Miejsca na łodzi: x w stronę lewej burty, z w stronę dziobu.
export const BOAT = {
  seed: 79,
  distance: 48.15, // od środka wyspy
  x: 0.3,
  turn: 95 * DEGREES,
  mast: 6.2,
  yard: 4.4,
  sailTop: 5.7,
  sailBottom: 2,
  braceMax: 60 * DEGREES, // największy obrót żagla wokół masztu
  sailSpeed: 2.2, // jak szybko żagiel się rozwija (1/s)
  benches: [2.85, 1.75, -1.75],
  aisle: 0.62, // połowa przejścia między ławkami
  oars: [-1.1, 0.2, 1.1],
  strokes: 0.5, // ruchów wiosłami na sekundę
  moorings: [[2.6, 0.95, 4.5], [-2.4, 0.95, 4.7]], // gdzie cumy dochodzą do burty, liczone od środka pomostu
  // Kołysanie. Wysokość i przechyły biorą się z fali uśrednionej pod całym kadłubem.
  // sway: ile razy przechyły są mocniejsze niż sama fala, gdy łódź stoi i gdy płynie pełną prędkością.
  sway: [1.4, 2.1],
  swaySpeed: 7, // od tej prędkości buja najmocniej
  tiltBlend: 4, // ciężki kadłub przechyla się za falą z lekkim opóźnieniem (1/s), dzięki temu szybki rejs pod fale nie trzęsie
  swayBlend: 0.8, // jak szybko kołysanie dorównuje do prędkości (1/s)

  // Biegi: wstecz, stop, wiosła, pół żagla, pełny żagiel. speed: najwyższa prędkość, sail: ile żagla jest rozwinięte.
  gears: [
    { name: 'Wstecz', speed: -1.6 }, { name: 'Stop', speed: 0 }, { name: 'Wiosła', speed: 2.4 },
    { name: 'Pół żagla', speed: 4.6, sail: 0.5 }, { name: 'Pełny żagiel', speed: 7.5, sail: 1 },
  ],
  push: 0.42, // jak szybko łódź dochodzi do prędkości biegu (1/s)
  drag: 0.3, // jak szybko zwalnia bez napędu
  sideDrag: 1.6, // jak szybko gaśnie ruch bokiem
  turnRate: 0.5, // najszybszy skręt (rad/s)
  turnPush: 1.3, // jak szybko łódź zaczyna i kończy skręcać (1/s)
  turnSpeed: 3, // od tej prędkości ster działa w pełni
  oarTurn: 0.45, // na wiosłach nawet w miejscu działa taka część steru
  rudderSpeed: 1.8, // jak szybko wychyla się ster i wraca na środek
  rudderTurn: 0.5,
  maxSpeed: 12, // szybsze stany z sieci odrzucamy
  step: 1 / 60, // najdłuższy krok obliczeń
  draught: 0.55, // płycej łódź staje na dnie, ok. 3,7 m od linii wody
  inertia: 7, // im więcej, tym słabiej uderzenie obraca łódź

  rudder: [-0.95, 1.15, -3.3], // oś steru
  tiller: [0.58, 0.12, 0.5], // koniec rumpla względem osi
  helm: { x: 0, z: -3, reach: 1.3 }, // miejsce sternika i z jak daleka można chwycić ster
  railWidth: 0.25, // na tak szerokiej burcie można stanąć
  bodyRadius: 0.25, // tyle od burty i masztu trzyma się ktoś na pokładzie
  mastRadius: 0.11,
  deckEnd: 3.7, // dalej w stronę dziobu i rufy jest za wąsko, żeby stać
  climbReach: 1.4, // z takiej odległości od burty można wejść z wody
  climbTime: 0.5,

  // Kto liczy łódź. Czasy w sekundach.
  goneTime: 0.3, // tyle po wyjściu z gry łódź czeka na nowego gracza
  silentTime: 3, // tyle bez wiadomości od gracza, który ją liczył
  rankTime: 0.8, // o tyle dłużej czeka każdy następny w kolejce
  restInterval: 0.5, // stojąca łódź przypomina o sobie rzadziej
  maxGuess: 400, // ms, jak długo przedłużać ruch bez nowych danych
  blend: 5, // jak szybko znika różnica po zmianie gracza (1/s)
};

// Wiatr. swings: wahania kierunku [wychylenie w radianach, okres w sekundach]. Najszybciej zmienia się o ok. 1,6° na sekundę.
export const WIND = {
  start: 15 * DEGREES,
  swings: [[2.4, 1100], [1.5, 640]],
  side: 0.65, // siła żagla przy wietrze z boku
  deadAngle: 135 * DEGREES, // od takiego kąta między kursem a wiatrem żagiel nie działa
};

// Pływanie
export const SWIM = {
  depth: 1.3, // tak głęboko pod wodą są stopy, a gdy dno jest niżej, postać płynie
  leave: 0.08, // o tyle płycej musi być, żeby znów stanęła na dnie
  speed: 2.1,
  staminaMoving: 4, // na sekundę
  staminaIdle: 2,
  drown: 4, // życie na sekundę bez staminy
};

// Góry za niewidzialną ścianą. Kąty w stopniach (0 = wschód, 90 = południe), odległość od środka ściany i wysokość w metrach.
export const MOUNTAINS = {
  seed: 91,
  ranges: [
    { angle: 5, spread: 58, peaks: 9, distance: 2680, height: 390 },
    { angle: 92, spread: 62, peaks: 9, distance: 2720, height: 420 },
    { angle: 178, spread: 54, peaks: 8, distance: 2680, height: 380 },
    { angle: 268, spread: 60, peaks: 11, distance: 2560, height: 240 },
  ],
  snowLine: [0.54, 0.66], // od jakiej części wysokości leży śnieg
  rock: ['#646d80', '#586175', '#70798c'],
  snow: '#f3f6fa',
  forest: '#4d6f4c',
};

// Smiðr. Miejsce liczone od środka chatki.
export const SMITH = {
  x: 0.3,
  z: 0.25,
  turn: 0.3, // młot trzyma w prawej ręce, więc stoi lekko bokiem do kowadła
  radius: 0.4,
  tunic: '#5b4636',
  shoulders: 1.18,
  stoop: 0.16, // pochylenie nad kowadłem
  tagHeight: 1.9,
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
  // Zmiana prędkości w m/s²: rozpęd, hamowanie i zawracanie. Do biegu rozpędza się w ok. 0,23 s.
  acceleration: 22,
  braking: 28,
  turning: 38,
  turnSpeed: 9, // jak szybko postać obraca się w stronę marszu (1/s)
  turnLimit: 11, // najszybszy taki obrót (rad/s)
  actionTurnSpeed: 16, // w ataku i bloku postać obraca się tam, gdzie patrzy kamera (1/s)
  pushSpeed: 6, // jak szybko gracze rozsuwają się, gdy na siebie wejdą (szybciej niż bieg)
  health: 100,
  stamina: 100,
};


// Dane broni. ready: czy można ją wybrać. shield: czy blokuje tarczą. blockPass: część obrażeń, którą przepuszcza blok bez tarczy.
// windupSpeed: część prędkości w zamachu, ale najwyżej chód, bo postać stoi wtedy przodem do celu.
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
    name: 'Łuk', text: 'Im dłużej napinasz, tym mocniej leci strzała. Opada, więc daleko mierz wyżej. Bez bloku.', ready: true, shield: false,
    // Zakresy: od najkrótszego do pełnego napięcia. duration: przerwa między strzałami. ranged: trafia strzała, nie ręka.
    shot: {
      ranged: true, damage: [10, 25], speed: [30, 50], stamina: 10, windup: 0.3, fullDraw: 1, windupSpeed: 0.5, hitAt: 0.05, duration: 0.5,
      push: 0.3, blockedDamage: 0, blockedStamina: 5,
    },
  },
};

export const ARROW = {
  gravity: 18, // przy pełnym napięciu opada pod kropkę 0,4 m na 10 m, 1,4 m na 20 m i 5,8 m na 40 m
  life: 5, // tyle sekund leci albo tkwi w ziemi, potem znika
  step: 0.1, // najdłuższy odcinek lotu między sprawdzeniami
  size: 1.5, // w locie większa niż na cięciwie, żeby było ją widać
  bodyRadius: 0.42,
  bodyHeight: 1.9,
  chestHeight: 1.4, // stąd sprawdzamy, czy między łucznikiem a jego łukiem nie ma ściany
  aimRange: 90, // tak daleko szukamy punktu pod celownikiem
  openRange: 40, // gdy pod kropką jest niebo: w tej odległości lot bez opadu przecina linię patrzenia (łuk jest obok kamery)
  max: 160, // w locie i wbitych w wyspę
  // Strzały w ciele gracza
  bodyTime: 60,
  bodyMax: 30,
  bodySize: 1.1,
  bodyDepth: 0.12, // tyle grotu chowa się w ciele
  confirmTime: 1, // tyle czekamy, aż trafiony potwierdzi, że strzały nie zatrzymała tarcza
  waitTime: 0.35, // cudza strzała tyle czeka przy ciele na wiadomość o trafieniu, zanim poleci dalej
  maxTurn: 60 * DEGREES, // cel tuż przy łuku: strzała nie skręca mocniej niż tyle od kierunku patrzenia
  blockedSlack: 1, // metry: o tyle dalej niż na prostej może ją zatrzymać ta sama przeszkoda
  blockedAngle: 1.5 * DEGREES, // znak X, gdy strzała utknie o tyle obok kropki, patrząc z kamery
};

export const JUMP = {
  height: 1.2,
  gravity: 20,
  stamina: 10,
  headRoom: 1.95, // na tej wysokości nad stopami skok zatrzymuje się na dachu
};

export const ROLL = {
  distance: 3.5,
  duration: 0.85, // razem z wstawaniem
  tumble: 0.5, // tyle trwa sam obrót, potem przyklęk i wstawanie
  safeTime: 0.3, // nietykalność od początku przewrotu
  stamina: 25,
  startSpeed: 1.5, // na początku szybciej niż średnio, pod koniec wolniej
  tumbleShare: 0.85, // część drogi przebyta w obrocie, reszta to wytracanie prędkości przy wstawaniu
  riseTurn: 7, // jak szybko wstający obraca się w stronę marszu (1/s)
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
  maxHeight: 8, // wyżej nad dnem morza nikt nie doskoczy
  maxStates: 40,
  hitSlack: 3, // metry ponad zasięg ciosu, na ruch obu graczy w czasie opóźnienia sieci
  hitRate: 0.5, // ciosy jednego gracza częściej niż co tę część trwania ataku są odrzucane
  poseGrace: 400, // ms po zdarzeniu ciosu, w których spóźnione stany nie zmieniają zamachu
  recoilWindow: 1500, // ms od naszego trafienia, w których blok jeszcze nas odrzuca
  killWindow: 3000, // ms od naszego trafienia, w których śmierć liczy się jako nasze zabójstwo
  pingInterval: 2000, // ms, jak często mierzymy ping do innych graczy
  pingTimeout: 1900, // ms, po tylu bez odpowiedzi w tabeli jest „?”
  profileWait: 1000, // ms, potem gracz bez profilu pojawia się jako „Wiking”
};

export const SOUND = {
  volume: 0.7, // na start, potem decyduje suwak
  nearDistance: 3, // do tej odległości pełna głośność
  rolloff: 1.3,
  maxDistance: 45,
  maxVoices: 40,
  waveNear: 0.1, // głośność fal na brzegu i w głębi wyspy
  waveFar: 0.006,
  waveReach: 24,
  reach: { anvil: 10 }, // te dźwięki cichną równomiernie i dalej w ogóle ich nie słychać
  loudness: {
    swingLight: 0.35, swingHeavy: 0.5, hurtLight: 0.8, hurtHeavy: 1, shield: 0.8, guardBreak: 1, death: 0.9, respawn: 0.4,
    stepGrass: 0.22, stepSand: 0.16, stepWater: 0.28, stepWood: 0.24, jump: 0.25, land: 0.5, roll: 0.4, anvil: 0.7, bowShot: 0.55, arrowStick: 0.5,
  },
};

export const NAME_TAG = {
  y: 2.06, // dolna krawędź napisu
  size: 0.24, // wysokość napisu w metrach
  growFrom: 7, // od tej odległości napis rośnie, żeby dało się go przeczytać
  maxGrow: 3.5,
};

export const LIGHT = {
  sun: 4.6,
  sunColor: '#fff0d2',
  sky: 1.7, // światło otoczenia
  exposure: 0.92, // razem z tone mappingiem pilnuje, żeby jasne kolory się nie przepaliły
  zenith: '#3f93d6',
  horizon: '#bfe2f3',
  shadowBlur: 0.4,
  shadowHalf: 26, // połowa boku obszaru z cieniami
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
  far: 6200,
  distance: 4.4, // na start, potem decyduje kółko myszy
  zoom: [2, 8], // najbliżej i najdalej
  zoomStep: 1.13, // tyle razy dalej albo bliżej na jeden ząbek kółka
  zoomSpeed: 10, // jak szybko kamera dojeżdża na wybraną odległość (1/s)
  zoomPause: 0.2, // tyle po wciśnięciu kółka (mocny atak) jego obrót jest pomijany
  minDistance: 0.06, // plecami do drzewa albo ściany kamera podchodzi aż do głowy
  hideBodyDistance: 0.9, // bliżej niż tyle własna postać znika, żeby nie zasłaniać widoku
  height: 1.75, // punkt nad stopami, na który patrzy kamera
  side: 0.6, // przesunięcie nad prawe ramię, żeby własna postać nie zasłaniała przeciwnika
  startPitch: 0.28,
  aimDistance: 2.6, // bliżej przy napinaniu łuku
  minPitch: -85 * DEGREES, // w górę
  maxPitch: 85 * DEGREES, // w dół
  sensitivity: 0.0023, // radiany na piksel myszy
  groundClearance: 0.25, // tyle nad ziemią i wodą kamera się zatrzymuje
  returnSpeed: 5, // powrót na pełną odległość po ominięciu drzewa (1/s)
};

export const ANIMATION = {
  walkStride: 1.45, // metry na jeden pełny cykl kroków, zgodnie z ruchem stóp w gait
  runStride: 3.3,
  // Tor stopy na jeden cykl: [faza, przód-tył, wysokość kostki, pochylenie palców w dół]. Druga noga idzie pół cyklu później.
  // hips: średnia wysokość, wychylenie i faza najniższego położenia bioder (raz na krok), back: cofnięcie. spread: rozstaw stóp.
  gait: {
    walk: {
      hips: { height: 0.757, bob: 0.011, low: 0 }, spread: 0.03,
      foot: [[0, 0.27, 0.115, -0.3], [0.08, 0.155, 0.1, 0], [0.2, -0.015, 0.1, 0], [0.3, -0.16, 0.101, 0.03], [0.4, -0.29, 0.125, 0.25], [0.48, -0.37, 0.18, 0.55],
        [0.57, -0.36, 0.235, 0.75], [0.68, -0.2, 0.235, 0.5], [0.78, 0.03, 0.175, 0.1], [0.88, 0.22, 0.14, -0.2], [0.95, 0.285, 0.128, -0.32]],
    },
    run: {
      hips: { height: 0.725, bob: 0.018, low: 0.1, back: -0.05 }, spread: 0.01,
      foot: [[0, 0.29, 0.125, -0.12], [0.05, 0.125, 0.103, 0], [0.1, -0.04, 0.1, 0], [0.15, -0.205, 0.108, 0.1], [0.2, -0.37, 0.15, 0.42], [0.25, -0.51, 0.24, 0.8],
        [0.32, -0.6, 0.39, 1.15], [0.4, -0.55, 0.5, 1.3], [0.5, -0.33, 0.53, 1.05], [0.6, -0.02, 0.45, 0.55], [0.7, 0.24, 0.35, 0.15], [0.8, 0.39, 0.27, -0.12], [0.9, 0.42, 0.19, -0.2]],
    },
  },
  blendTime: 0.12,
  speedBlend: 0.07, // jak szybko kroki doganiają prawdziwą prędkość
  maxLegTurn: 0.8, // największy skręt bioder przy chodzeniu bokiem, resztę kąta robią same stopy
  // Bieg: pochylenie kolejno miednicy, pasa, klatki i głowy (razem z klipem tułów jest ok. 18° w przód, a wzrok przed siebie).
  // swing: o ile mocniej niż w klipie pracują ręce [prawa, lewa], elbow: zgięcie łokci [prawy, lewy].
  // out: odsunięcie ramion od ciała, żeby tarcza omijała udo.
  // early: ręce wyprzedzają stopy o tę część cyklu, tak jak uda.
  runPose: { early: 0.1, lean: [0.11, -0.09, -0.04, -0.05], swing: [0.25, 0.05], elbow: [-0.3, 0], out: [0, 0.22] },
  guardPose: { elbow: 0.25 }, // blok: łokieć mniej zgięty niż w klipie, żeby tarcza nie wchodziła w brodę
  bank: { factor: 0.02, max: 0.15, speed: 7 }, // przechył w skręcie: od prędkości i szybkości obrotu, największy (radiany), wygładzanie (1/s)
  backwards: [1.55, 1.95], // kąt ruchu, przy którym nogi przestają i zaczynają iść tyłem; różne, żeby nie przeskakiwały
  attackClip: { windup: 0.35, hit: 0.47, end: 0.85 }, // chwile w klipie Attack
  hitTime: 0.15, // odchylenie i błysk po trafieniu
  hitLean: 0.4,
  fallTime: 0.6, // przewrócenie na plecy
  lieHeight: 0.2, // żeby leżące ciało nie zapadało się w ziemię
  blinkTime: 0.12,
  // Łucznik. Udziały kąta patrzenia, o jakie pochylają się kolejno: pas, klatka i głowa; skręt bokiem do celu.
  bow: { lean: [0.3, 0.32], head: 0.85, twist: [-0.5, -0.8], hipTurn: -0.6, raiseTime: 0.24, lowerTime: 0.34 }, // raiseTime i lowerTime: podnoszenie i opuszczanie łuku
  // Przewrót: zgięcie uda, łydki i tułowia w kłębku, wysokość środka ciała stojącego i zwiniętego
  roll: { thigh: -2.0, shin: 2.2, curl: 0.65, center: 0.8, low: 0.42,
    lift: [0, 0.12, 0.14, 0.17, 0.16, 0.27, 0.38, 0.4, 0.3, 0.09, 0.01, -0.13, -0.18, -0.18, -0.19, -0.18, 0.09, 0.41, 0.47, 0.24, 0.05],
    riseLift: [0.06, 0.07, 0.09, 0.13, 0.13, 0.08, 0.02, 0], // to samo przy wstawaniu z kolana
    // Przyklęk: wysokość bioder, zgięcie [uda, łydki] nogi z przodu i klęczącej, pochylenie tułowia i głowy.
    // from: część obrotu, od której się zaczyna, hold: część wstawania, przez którą postać jeszcze klęczy.
    kneel: { hips: 0.48, front: [-1.55, 1.55], back: [0.15, 1.4], lean: 0.28, head: -0.3, from: 0.7, hold: 0.12 } },
  // Pływanie: pochylenie w ruchu i w miejscu, ruchy rąk na sekundę w miejscu i w ruchu, siła nóg, ułożenie rąk w miejscu [w przód, na bok].
  // center: wysokość klatki piersiowej, wokół której kładzie się ciało, deadRise: o tyle unosi się ciało na wodzie.
  swim: { blendTime: 0.3, tilt: 1.2, still: 0.15, strokes: [0.45, 0.85], kick: 0.3, scull: [0.9, 0.7], center: 1.35, deadRise: 0.95 },
  // Skok: obroty uda i łydki w powietrzu (radiany), ugięcie kolan przy lądowaniu
  jump: { blendTime: 0.1, left: [-1.05, 1.45], right: [-0.4, 1.1], landTime: 0.24, landBend: 0.65, boneLength: 0.33 },
};
