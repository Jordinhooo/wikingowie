# Wikingowie: przeglądarkowa gra low poly

Gra 3D dla 2-8 znajomych. Jeden gracz tworzy pokój i wysyła link, reszta wchodzi i razem są na wyspie.
Na razie powstaje baza gry. Kierunek (eksploracja, PvP albo survival) wybiorę później, więc nie zakładaj, że to tylko PvP:
broń, postacie niezależne i budynki to osobne moduły.
Nie ma serwera gry: przeglądarki łączą się bezpośrednio (WebRTC). Strona to same pliki statyczne.

Rozmawiaj ze mną po polsku. Teksty w grze po polsku. Kod i nazwy zmiennych po angielsku.

## Stos

- Vite + czysty JavaScript (moduły ES), bez Reacta i bez silnika fizyki. Node 22.12 lub nowszy.
- `three` do grafiki, `trystero@0.27.0` do sieci (wersja przypięta na sztywno).
- API Trystero 0.27 różni się od starszych wersji. Nie pisz go z pamięci, sprawdzaj typy w `node_modules/@trystero-p2p/core/dist/types.d.mts`.
- W `vite.config.js` ustaw `base: './'`, żeby gra działała na GitHub Pages.

## Co już jest gotowe i sprawdzone

- `public/viking.glb`: postać gracza.
- `src/lowpoly.js`: `recolor()`, `markLook()`, `makePine()`, `makeOak()`, `makeRock()`, `rng()`, `lowPolyMaterial()`, `PLAYER_COLORS`, `HAIR_COLORS`, `SKIN_COLORS`.
- `src/net.js`: `connect(roomCode, handlers)`. Z `?net=local` działa między kartami jednej przeglądarki, bez internetu.

Używaj tych plików zamiast pisać własne odpowiedniki. Zmieniaj je tylko, gdy jest konkretny powód.

## Podział plików

`main.js` (start i pętla), `config.js` (WSZYSTKIE liczby balansu), `world.js` (wyspa, woda, drzewa, kolizje),
`viking.js` (model, kolor, animacje, nazwa nad głową), `player.js` (sterowanie, skok, kamera), `combat.js` (zasady walki i stamina),
`remote.js` (inni gracze i wygładzanie ruchu), `ui.js` (menu, paski, lista graczy), `sound.js` (dźwięki),
`keyguard.js` (pełny ekran i ochrona przed Ctrl+W), `gait.js` (chód i bieg liczone z toru stóp), `smithy.js` (chatka kowala), `village.js` (chaty, płoty, beczki, skrzynie), `harbor.js` (pomost), `sailing.js` (zasady żeglowania: kadłub, wiatr, biegi, zderzenia), `boat.js` (model łodzi, pokład i to, kto ją liczy), `mountains.js` (góry w tle), `coast.js` (zarys lądów, głębokość i niewidzialna ściana), `continent.js` (wysokość, las i kolory kontynentu, bez grafiki), `terrain.js` (rysowanie terenu kontynentu kawałkami), `flora.js` (rysowanie drzew i kamieni kontynentu), `haze.js` (mgła i sylwetki lądów), `sea.js` (fale, wspólny czas morza, tafla wody), `npc.js` (postacie niezależne), `weapons.js` (modele i ruchy broni), `arrows.js` (lot strzał). Dane broni są w `WEAPONS` w `config.js`.

## Model viking.glb

- Wysokość ok. 1,87 m, stopy na y=0, przód patrzy w +Z, 2116 trójkątów, bez tekstur (kolory na wierzchołkach).
- Meshe: `Body` (ze szkieletem), `Helmet`, `Shield` (lewa ręka), `Sword` (prawa ręka).
- Klonuj przez `SkeletonUtils.clone`, zwykłe `.clone()` psuje szkielet.
- Kolor gracza: dla każdego mesha `mesh.geometry = recolor(mesh.geometry, mesh.name, hex, { hair, skin })`. Zmienia tunikę, pola tarczy, włosy z brodą i skórę.
- Pas, buty i futro mają odcień włosów i skóry, więc `markLook()` rozpoznaje włosy i skórę po bryłach modelu i ich kościach, a nie po samym kolorze.
- Animacje: `Idle` 2,4 s, `Walk` 1,0 s, `Run` 0,64 s, `Attack` 0,85 s, `Block` 1,6 s (pętla).
- `Attack`: zamach do 0,35 s, trafienie w 0,47 s, powrót do 0,85 s.
- Nie ma animacji zamachu na przytrzymanie, skoku, przewrotu, trafienia ani śmierci. Są zrobione kodem:
  - bieg: `ANIMATION.runPose` pochyla tułów o ok. 19° w przód (głowa patrzy prosto) i wzmacnia pracę rąk, naprzemiennie z nogami.
    Włócznia i topór mają w biegu osobne ułożenie `run` w `WEAPON_MOVES`. Przenikanie broni przez ciało jest zmierzone, więc po zmianie tych liczb sprawdź je od nowa;
  - skręt: biegnąca postać przechyla się do środka (`ANIMATION.bank`), liczone z obrotu modelu, więc tak samo u innych graczy;
  - atak: klip `Attack` do 0,35 s to zamach (lekki trwa 0,25 s, mocny 0,5 s), tam klip czeka, dopóki trzymany jest przycisk,
    a po puszczeniu gra dalej z prędkością ok. 1,4;
  - skok: podkurczone nogi w powietrzu i krótkie ugięcie kolan przy lądowaniu;
  - przewrót: postać zwija się, robi pełny obrót wokół środka ciała, wychodzi na jedno kolano i wstaje. `ANIMATION.roll.lift` i `riseLift`
    to zmierzone poprawki, które trzymają ją tuż nad ziemią, więc po zmianie ułożenia ciała trzeba je zmierzyć od nowa;
  - trafienie: krótkie odchylenie do tyłu i błysk koloru (0,15 s);
  - śmierć: przewrócenie całego modelu na plecy w 0,6 s.
- Nogi i biodra w chodzie i biegu liczy co klatkę `gait.js` z toru stóp w `ANIMATION.gait`, a nie klipy modelu. Tor obraca się w stronę ruchu,
  więc stopy nie ślizgają się też przy chodzeniu bokiem i tyłem. W modelu biodra opadały dwa razy na krok i postać podskakiwała. `walkStride` i `runStride` muszą pasować do toru: stopa na ziemi cofa się z prędkością biegu, więc się nie ślizga.
- Postać i kamerę rysujemy na `smoothHeightAt()` (teren bez ostrych krawędzi trójkątów), a zasady gry liczą `heightAt()`.
- Atak i blok w ruchu: podziel każdy klip na dwie warstwy i odtwarzaj je niezależnie.
  Dolna warstwa to ścieżki pasujące do `/^(hips|legL|legR|shinL|shinR|footL|footR)\./`, górna to cała reszta.
  Przykład: nogi z `gait.js` + góra z `Attack`. Przejścia `crossFade` ok. 0,12 s.

## Mapa

- Trzy lądy z `ISLANDS`: dwie małe wyspy i kontynent (niżej). Małe: główna o promieniu 42 m w środku układu i druga o powierzchni ok. 7100 m², od brzegu do brzegu ok. 100 m. Druga ma tylko drzewa.
  Piasek przy wodzie, trawa wyżej, pagórki do ok. 3 m, a na drugiej wzniesienia do ok. 7 m. Każda wyspa ma swój wycinek siatki terenu.
- Druga wyspa: `outline` to punkty brzegu (dwie zatoki, półwysep), `mounds` wzniesienia, `beaches` szerokie i łagodne plaże w zatokach, `clearings` polany,
  `groves` kępy sosen. Miejsca liczone są od jej środka. `coast.js` liczy z zarysu prawdziwą odległość od brzegu (`inlandOf`), a kierunek w morze daje `seawardOf()`.
  Główna wyspa ma prostszy wzór z promienia (`shoreRadiusAt`) i on działa tylko dla niej.
- Drzewa drugiej wyspy mają własne ziarno, więc zmiana jednej wyspy nie przestawia drugiej. Drzewa rysujemy osobno dla każdej wyspy.
- Fale: `waveHeight(x, z, czas)` to jedyna wysokość wody, także dla łodzi i pływania. Cztery długie fale z różnych kierunków (`SEA`): od doliny do grzbietu
  do ok. 1,2 m na otwartym morzu (45 m od brzegu), a do 5 m od brzegu i przy pomoście ok. 0,2 m.
  Tafla z trójkątów idzie za graczem skokami o całe pola, a dalej niż `SEA.radius` jest płaska. Kamera omija prawdziwą falę z tej chwili (`clearDistance`).
- Czas fal to `seaClock.time`, a nie zwykły czas gry. Każdy rozsyła swój w `{t:'clock', time}` przy dołączeniu i co 2 s, a wszyscy dorównują do największego.
  Przy wysyłaniu i odbieraniu liczy się też czas od ostatniej klatki (`sinceFrame()`), inaczej po przycięciu fale u graczy się rozjeżdżają.
- Trawa leży co najmniej 0,6 m nad najwyższą falą, fale obmywają tylko piasek. Sprawdza to `tests/sea.mjs`.
- Teren low poly: `flatShading`, kolory na wierzchołkach z lekkim rozrzutem na każdą ściankę, jak w postaci.
- Funkcja `heightAt(x, z)` jest jedna dla siatki terenu i dla ustawiania postaci. Średni poziom wody to y=0.
- Granica: niewidzialna ściana `WALL`, okrąg o promieniu 2050 m wokół wszystkich lądów. `holdInside()` cofa na okrąg, tak żeby gracz
  ślizgał się wzdłuż ściany. Odrzut też nie może wypchnąć za nią. `beyondLimit()` mówi, o ile metrów miejsce leży za granicą.
- Dno opada do 4 m ok. 24 m od brzegu.
- Na głównej wyspie 114 drzew (sosny pojedyncze i w kępach z `GROVES`, liściaste) i 25 kamieni. Po 3 warianty kształtu, `InstancedMesh`, losowy obrót i skala 0,8-1,4.
- Na środku polana o promieniu 10 m bez drzew. Kolizje: gracz to koło 0,4 m, drzewa i kamienie to koła, wypychanie po okręgu.
- Kolizje mają wysokość. Na przeszkodach ze `stand` (kamienie, kowadło, skrzynie) można stać, z krawędzi się spada.
  Wysokość podłoża pod stopami daje `supportAt(x, z, y)`, a nie samo `heightAt`. Pni, koron i ścian nie da się przeskoczyć.
- Chatka kowala (3 x 3,5 m, obok 3 skrzynie) stoi na skraju polany (`SMITHY`): teren pod nią jest równy, a drzewa trzymają się z daleka.
- Wioska (`VILLAGE`) leży między polaną a wschodnim brzegiem: 4 chaty ze strzechą (zamknięte), płoty, beczki, skrzynie, drewno i ścieżki.
  Miejsca są liczone od jej środka: +z w stronę morza, środek wyspy na z = -24. Teren pod nią jest równy, a losowe drzewa i kamienie
  omijają wioskę, ścieżki i pomost (`reserved()` w `world.js`). Przejścia mają ponad 0,8 m albo są zamknięte. Po zmianie miejsc uruchom `tests/village.mjs`.
- Ścieżki to kolor terenu na drobniej podzielonych trójkątach, kształt ziemi się nie zmienia. Kroki brzmią na nich jak na piasku.
- Pomost (`PIER`) wchodzi w plażę bez progu. Łódź na początku stoi burtą do jego końca. Cumy widać, dopóki się stamtąd nie ruszy.
- Płot da się przeskoczyć, a strzały i kamera przechodzą między żerdziami (`solidAt` w kolizji).
- Góry (`MOUNTAINS`) stoją za niewidzialną ścianą, 2,5-2,7 km od jej środka, bez kolizji i cieni. We mgle bledną, ale nie znikają (`VIEW.mountainHaze`). Wioska, pomost i góry to po jednej siatce.
- Budynki i postacie niezależne dopisują swoje kolizje przez `addSolids()` w `world.js`: koła, obrócone prostokąty i dachy.
  Prostokąty zatrzymują gracza i kamerę, dachy tylko kamerę i głowę przy skoku. Ruchomy pokład łodzi to `solids.decks`. `insideSolid()` mówi, czy punkt w czymś leży.
- Kolizje szukają tylko w pobliżu: `near(x, z)` w `world.js` zapamiętuje krótką listę dla każdego pola 12 m, razem z drzewami kontynentu. `world.obstacles` to tylko małe wyspy.
- Mapa powstaje ze stałego ziarna przez `rng(seed)`. Nigdy nie używaj tu `Math.random()`, bo gracze zobaczą różne mapy.
- Światło (`LIGHT` w `config.js`): mocne, ciepłe `DirectionalLight` z ostrym cieniem podążającym za graczem, słabsze `HemisphereLight`,
  niebo z tarczą słońca, mgła zależna od odległości rysowania. `NeutralToneMapping` i `exposure` pilnują, żeby kolory się nie przepaliły.

## Kontynent

- Ląd 2,3 x 3,3 km (4,6 km²), ok. 350 m na południe od głównej wyspy, w kształcie z rysunku Jordana. Opisany danymi w `ISLANDS` (`continent: true`): `outline`, `lakes`, `hills`, `valleys`, `beaches`, `cliffs`, `meadows`, `deserts`, `forests`. Punkty są względem środka lądu.
  Następny kontynent to następny taki wpis i powiększenie `WALL`. Rejs z pomostu na najbliższą plażę trwa ok. 2 min z dobrym wiatrem, przejście lądu w poprzek ok. 6 min, a z północy na południe ok. 11 min.
- Jeziora (`lakes`) to dodatkowe linie brzegu na poziomie morza, więc plaża, dno, pływanie i odległość od wody działają tak samo jak nad morzem. Fale są tam zawsze małe (`inLake()` w `coast.js`).
- Krainy zależą tylko od ziarna, miejsca i wysokości: pustynia (`desertAt()`, liczby w `CONTINENT.desert`) i śnieg (`aboveSnow()`, `CONTINENT.snow`). To sam wygląd, bez wpływu na zasady gry. Kroki brzmią na nich jak na piasku (`softGround()`).
  Rośliny krain (`snowPine`, `deadTree`, `bush`) są w `OBSTACLES` bez `count`, dlatego małe wyspy ich nie losują. Nowe rodzaje dopisuj na końcu, bo kolejność wyznacza ziarno kształtów.
- Góry z `sharp` zwężają się ku szczytowi, najwyższa ma ok. 175 m. Skała jest tam, gdzie jest stromo i skaliście (`cragAt()`, `cliffAt()`), a przejście musi być szerokie, bo wąski próg szumu daje z góry cienkie szare kreski.
- Śnieg na dalekiej sylwetce poznaje shader mgły po jasnym kolorze ścianki (`VIEW.snowHaze`).
- `meadows` to duże, prawie płaskie polany bez drzew, zostawione pod budowanie. Wszędzie da się wejść, także na skały.
- Wysokość liczy `landHeight()` w punktach tej samej siatki trójkątów 1,6 m co na wyspach. `heightAt()` zależy tylko od ziarna i miejsca. Kawałki wysokości, roślin i siły fal liczą się przy pierwszym pytaniu, dla dowolnego miejsca,
  więc zasady gry działają tam, gdzie jest którykolwiek gracz, a nie tam, gdzie coś narysowano. Nie używaj w nich niczego z `terrain.js` ani `flora.js`.
- Rośliny (`FLORA`): każde pole 4 m ma najwyżej jedną, wylosowaną z ziarna i numeru pola (`chance()`). Z dwóch zbyt bliskich zostaje ta z większym `order`, więc między nimi jest co najmniej 1 m, a kolejność wczytywania nic nie zmienia.
  Przy zmianie skal pilnuj, żeby suma dwóch promieni i `gap` nie przekroczyła pola 4 m.
- Teren rysuje drzewo kawałków (`VIEW.levels`): każdy ma 32 x 32 pola, a daleko pole jest 2, 4, 8 i 16 razy większe. Kawałek ustępuje mniejszym, dopiero gdy wszystkie cztery są gotowe, a szpary zasłaniają fartuchy.
  Praca jest rozłożona na klatki (`VIEW.budget` ms), a gdy pod graczem brakuje terenu, przyspiesza (`VIEW.hurry`). Niepotrzebne kawałki są zwalniane.
- Drzewa do 62 m są dokładne, dalej proste. Rozstrzyga to shader z odległości od gracza, więc żadne nie znika i nie rysuje się dwa razy.
- Mgła (`haze.js`) podmienia fragmenty shaderów three.js. Ląd ginie w kolorze `VIEW.landHaze`, a woda w kolorze nieba (`OPEN_SEA`), dlatego za granicą rysowania zostaje sylwetka z tych samych, najrzadszych kawałków.
- Odległość rysowania: suwak w „Ustawieniach”, 300-2000 m, na start 900 m, w `localStorage` (`wikingowie-widok`), `island.setView()`. Zmienia tylko grafikę.
- Odradzanie jest zawsze na głównej wyspie. Łódź jest jedna, więc zostawiona na kontynencie nie wraca sama.
- Sprawdza to `tests/continent.mjs`, a płynność mierzy `node tests/speed.mjs 300,900,2000` (także jezioro, pustynia i widok ze szczytu, `--long`: 5 minut biegu, `--vsync`: z limitem ekranu, `--root=folder`: inna wersja gry).

## Łódź

- F przy rumplu na rufie chwyta i puszcza ster. Steruje jedna osoba. W i S zmieniają bieg (`BOAT.gears`: wstecz, stop, wiosła, pół żagla, pełny żagiel), A i D to ster,
  który po puszczeniu sam wraca na środek. Gdy ster zostaje pusty, bieg wraca na stop i łódź powoli staje.
- Układ łodzi: +Z dziób, +X lewa burta. Kształt kadłuba (`halfBeam`, `sheer`, `keel`, `OUTLINE`) jest jeden dla modelu, pokładu i zderzeń.
- Wiatr `windAt(czas morza)` jest funkcją wspólnego czasu, więc nie trzeba go wysyłać. `sailPower()`: 1 z wiatrem, 0,65 z boku, 0 powyżej 135° od wiatru.
- Łódź zderza się z lądem (staje, gdzie woda ma `BOAT.draught`, ok. 3,7 m od linii wody), pomostem i ścianą. Uderzenie dziobem ją obraca.
- Kołysanie każdy liczy u siebie z `waveHeight()` uśrednionego w 10 punktach pod kadłubem. Nie jest wysyłane. Przechyły rosną z prędkością (`BOAT.sway`),
  a `tiltBlend` sprawia, że są ciężkie i nie drżą: na morzu do ok. 12°, przy pomoście ok. 1°. Kamera się nie przechyla.
- Fala bywa wyżej niż pokład, ale nie burta. Wody wewnątrz kadłuba nie widać dzięki pokrywie, która zapisuje samą głębię (`makeWaterLid()`).
- Kamera i strzały sprawdzają kadłub, żagiel i maszt w przechylonym układzie łodzi (`toHull`), a nie samym `toLocal()`.
- Pasażer (`aboard` w `player.js`) ma miejsce zapisane względem łodzi i co klatkę płynie i obraca się razem z nią i kamerą. Dlatego `boat.update()` musi być przed `player.update()`.
  Przez burtę przechodzi się tylko skokiem. Pokład zatrzymuje na nim, a w wodzie wypycha poza kadłub (`push()` w `boat.js`).
- Kamera omija maszt i dzioby, ale nie wchodzi w kadłub ani w żagiel. Strzała wbita w łódź płynie z nią.
- Liczby i zachowanie sprawdza `tests/boat.mjs`.

## Pływanie

- Gdy dno jest głębiej niż `SWIM.depth` pod falą, postać pływa (2,1 m/s). Stamina spada o 4/s w ruchu i 2/s w miejscu, a bez niej życie o 4/s.
  Przepłynięcie między wyspami jest możliwe, ale kosztuje prawie całe życie.
- W wodzie i przy sterze broń jest schowana i nie ma ataku, bloku, skoku ani przewrotu (`handsBusy()`).
- Na plażę wychodzi się normalnie, a na łódź klawiszem F przy burcie. Utopiony odradza się jak po śmierci w walce, a `{t:'death', by}` niesie wtedy jego własny identyfikator.

## Smiðr

- Stary kowal na szkielecie z `viking.glb`, stoi przy kowadle i uderza w nie seriami. Nie jest graczem: nie da się go zranić ani trafić.
- W odległości 2,5 m pojawia się „F: wybierz broń”. F otwiera okno z 4 broniami, Esc zamyka. Otwarte okno puszcza mysz, ale nie włącza pauzy.
- Wszystkie 4 bronie są gotowe. Broń z `ready: false` widać w oknie, ale nie da się jej jeszcze wybrać.

## Wygląd interfejsu

- Wszystkie okna, tabliczki, paski i przyciski są z drewna: wspólne style na początku `style.css` (klasa `.wood`, zmienne `--wood`, `--frame`, `--gold`).
  Nowe okno dostaje klasę `.wood`, a najważniejszy przycisk `.primary` (złoty z plecionką). Nie dodawaj osobnych kolorów.
- Nagłówki, menu i komunikaty są czcionką runiczną. Tabela pod Tab i liczby przy broniach zwykłą (`--plain`), żeby dało się je szybko przeczytać.
- Grafiki w `public/ui` (słoje drewna, ikony broni z modeli gry) tworzy `node tools/ui-art.mjs`. Uruchom to po zmianie modelu broni.
- Okno pod Tab: panel na środku, przyciemnione i rozmyte tło, kolumny Gracz i Ping, własny wiersz pierwszy, złoty, z dopiskiem [TY].
  Zabójstwa i śmierci nadal są liczone i wysyłane, ale tabela ich nie pokazuje.
- Okno broni stoi z lewej, żeby było widać chatkę, i na ten czas chowa paski życia i staminy.

## Menu

- Menu główne i menu Esc to przyciski (`data-open`), a każdy otwiera zakładkę z „Wstecz”. Esc też cofa. Otwarte zakładki po kolei trzyma `trail` w `ui.js`.
  Główne: Graj, Postać, Sterowanie, Ustawienia. Esc: Wróć do gry, Sterowanie, Ustawienia, Wyjdź z gry, a pod nimi kod i link do gry.
- Opis klawiszy jest tylko w zakładce „Sterowanie” (`#controls` w `index.html`). Po zmianie klawiszy popraw ją. Ma się mieścić bez przewijania w oknie 1280 x 720.
- Postać: pole nazwy (1-16 znaków, polskie litery działają), 8 kolorów z `PLAYER_COLORS`, 6 kolorów włosów z brodą, 5 kolorów skóry i obracający się podgląd wikinga.
- Czcionka w całej grze, także nad głowami, to `public/fonts/runy.woff2` (Caesar Dressing na licencji OFL z dorobionymi polskimi literami i czytelniejszą ósemką,
  dlatego pod inną nazwą). Ma tylko jedną grubość. Kod gry i link są zwykłą czcionką, żeby dało się je przepisać co do znaku.
  Napisy na canvasie wymagają wcześniejszego `loadTagFont()`.
- „Stwórz grę” losuje kod z 5 znaków i pokazuje link `?room=KOD` z przyciskiem „Kopiuj link”. Link otwiera od razu zakładkę „Graj” z wpisanym kodem.
  Bez nazwy gra otwiera „Postać” i o nią prosi.
- Nazwę i kolory zapamiętaj w `localStorage` (w try/catch).
- Dwie osoby mogą mieć ten sam kolor.
- Nazwa i pasek życia wiszą nad innymi graczami i zawsze są zwrócone do kamery. Własne życie i stamina są na dole ekranu. Nazwy od innych graczy przycinaj do 16 znaków
  i wstawiaj przez `textContent` albo canvas, nigdy przez `innerHTML`.

## Sterowanie

- WASD ruch względem kamery, mysz obraca kamerę dookoła postaci (pointer lock). Kierunek kamery to `view.yaw`, a postaci `bodyYaw`.
  Stojąca postać nie obraca się z kamerą, a idąca płynnie obraca się w stronę marszu, także bokiem i tyłem do kamery.
- W zamachu, ciosie, bloku i przy łuku (`acting()`) postać szybko staje przodem tam, gdzie kamera, i do końca akcji najwyżej chodzi (2,2 m/s), także bokiem i tyłem.
- Obrót kółka: zoom kamery 2-8 m (`CAMERA.zoom`), zapamiętany w `localStorage`. Przy wciśniętym kółku i 0,2 s po nim obrót jest pomijany.
  Strona się nie przewija ani nie powiększa. Napięty łuk przybliża kamerę najwyżej do 2,6 m.
- Shift przełącza chód i bieg jednym kliknięciem (przytrzymanie nic więcej nie zmienia). Przy chodzie widać ikonę obok pasków.
- Ctrl albo C: przewrót w stronę trzymanych WASD, bez nich tam, gdzie zwrócona jest postać.
- Prędkość zmienia się o stałą wartość na sekundę (`PLAYER.acceleration`, `braking`, `turning`), pełny bieg po ok. 0,23 s.
- Ctrl+W nie może zamknąć gry: wejście do gry włącza pełny ekran, a po nim `navigator.keyboard.lock()` (bez Esc). Wyjście z pełnego ekranu
  otwiera menu, a „Wróć do gry” włącza pełny ekran i blokadę od nowa. Bez kliknięcia przeglądarka na to nie pozwala. Bez blokady
  (Firefox, Safari, poza pełnym ekranem) przeglądarka pyta przed zamknięciem, a menu każe używać C.
- Lewy przycisk: lekki atak. Wciśnięcie kółka: mocny atak. Klawisz `E`: też mocny atak (dla laptopów).
  Wciśnięcie zaczyna zamach, puszczenie wyprowadza cios.
- Prawy przytrzymany: blok, przerywa też własny zamach. Spacja: skok, przytrzymana nie powtarza skoku.
- Zablokuj domyślne akcje przeglądarki: `contextmenu` oraz `mousedown` i `auxclick` dla przycisku 1 (inaczej scroll włącza autoprzewijanie).
- Esc: pauza z menu, ale gra trwa dalej. Tab (przytrzymany): lista graczy z pingiem. F: wybór broni przy Smiðrze, ster na łodzi, a z wody wejście na łódź.
- Kropka na środku ekranu jest widoczna zawsze w grze, a w menu ukryta. Cel to pierwszy punkt na promieniu z kamery przez kropkę (`aimPoint()` w `main.js`).
  Ciosy też celują w ten punkt, a nie prosto przed postać. Kropka robi się czerwona, gdy cios bronią białą dosięgnie przeciwnika.
- Kamera patrzy od -85° do +85°. Nie wchodzi pod ziemię ani w ściany, tylko przybliża się do postaci.
- Kamera stoi nad prawym ramieniem, a własna nazwa jest w grze ukryta, żeby nie zasłaniały przeciwnika.

## Walka (wartości startowe, trzymaj je w config.js)

Ta tabela dotyczy miecza. Pełne dane wszystkich broni są w `WEAPONS`.

| | Lekki atak | Mocny atak |
|---|---|---|
| Obrażenia | 15 | 35 |
| Koszt staminy | 15 | 40 |
| Najkrótszy zamach | 0,25 s | 0,5 s |
| Ruch w czasie zamachu | chód, 2,2 m/s | 40% biegu |
| Po puszczeniu: trafienie / koniec | 0,09 s / 0,36 s | 0,09 s / 0,36 s |
| Zasięg / kąt | 2,0 m / 100° | 2,4 m / 120° |
| Odrzut trafionego | 0,6 m | 1,4 m |
| W tarczę | 0 obrażeń, -12 staminy | 10 obrażeń, -35 staminy |
| Odrzut atakującego po trafieniu w tarczę | 0,8 m | 1,5 m |

- Życie 100, stamina 100. Lekki atak zabija w 7 trafień, mocny w 3.
- Zamach trwa, dopóki przycisk jest wciśnięty. Po szybkim kliknięciu cios wychodzi sam po najkrótszym zamachu.
  Dłuższe trzymanie nie zwiększa obrażeń.
- Staminę zabiera dopiero cios. Gdy jej brakuje, zamach się nie zaczyna. W zamachu stamina nie wraca.
- Zamach przepada bez ciosu i bez kosztu przez: prawy przycisk, ogłuszenie, śmierć, Esc i utratę fokusu okna.
  Wyprowadzonego ciosu nie da się cofnąć.
- Stamina wraca 25/s po 0,8 s bez wydawania, a przy trzymanym bloku 8/s.
- Blok działa tylko od przodu postaci (`bodyYaw`, 140°) i tylko na ziemi, chód 2,2 m/s zamiast biegu 5 m/s.
- Zablokowany cios odrzuca ATAKUJĄCEGO od blokującego i przez 0,3 s nie może on zacząć ataku. Blokujący stoi w miejscu.
- Gdy staminy nie starcza na zablokowanie: przełamanie gardy, pełne obrażenia, odrzut broniącego się i 0,9 s ogłuszenia.
- Odrzut to prędkość gasnąca wykładniczo (współczynnik 6/s), dodawana do ruchu. Musi uwzględniać kolizje. Ma być lekki, bez utraty sterowania.
- Skok: wysokość 1,2 m, grawitacja 20 m/s², 10 staminy, tylko z ziemi. W powietrzu można atakować, ale nie blokować.
  W zamachu skok nie może zabrać staminy potrzebnej na cios. Drzewa, kamienie i ściana zatrzymują też w powietrzu.
- Przewrót (`ROLL`): 3,5 m, 0,85 s (0,5 s obrotu i 0,35 s wstawania z kolana), 25 staminy, tylko z ziemi, nietykalność przez pierwsze 0,3 s.
  Przerywa zamach, ale nie wyprowadzony cios. W trakcie nie ma ataku, bloku ani skoku. Przeszkody i ściana zatrzymują jak zwykle.
- Atak wciśnięty w przewrocie czeka i rusza zaraz po nim. Gdy przycisk już puszczono, cios albo strzał wychodzi po najkrótszym zamachu.
  Prawy przycisk go kasuje.
- Cios trafia tylko przy różnicy wysokości stóp poniżej 1,5 m.
- Śmierć: odrodzenie po 4 s na brzegu, najdalej od innych, 2 s nietykalności (postać miga). Życie wraca 5/s po 8 s bez obrażeń.

## Bronie

| Broń | Lekki: obrażenia / stamina / zamach | Mocny: obrażenia / stamina / zamach | Zasięg / kąt | Tarcza |
|---|---|---|---|---|
| Miecz | 15 / 15 / 0,25 s | 35 / 40 / 0,5 s | 2,0-2,4 m / 100-120° | tak |
| Włócznia | 13 / 13 / 0,25 s | 30 / 35 / 0,5 s | 2,8 m / 40° | tak |
| Duży topór | 25 / 25 / 0,45 s | 55 / 50 / 0,8 s | 2,3 m / 140° | nie |

- Topór odrzuca trafionego o 1,1 m (lekki) i 2,2 m (mocny). Blok jego trzonkiem przepuszcza połowę obrażeń (`blockPass`).
- Modele są w `weapons.js` i wiszą na kości `handR`, tak jak miecz. Miecz chowa się przy innej broni, tarcza przy toporze.
- Ruchy włóczni i topora to tor prawej dłoni w `WEAPON_MOVES` na skali czasu klipu `Attack` (0,35 zamach, 0,47 trafienie, 0,85 koniec).
  `viking.js` dopasowuje do niego barki i łokcie, a przy toporze także lewą dłoń na trzonku. Miecz używa klipów z modelu.
- Broń wybiera się u Smiðra. Trafia do profilu gracza, więc widzą ją wszyscy, także ci, którzy dołączą później. Zmiana przerywa zamach.
- Zdarzenie `hit` niesie nazwę broni. Obrażenia trafiony bierze z `WEAPONS`, nieznaną broń odrzuca.

## Łuk

- Przytrzymanie lewego napina, puszczenie strzela, prawy przerywa. Bez bloku i bez mocnego ataku. Strzał kosztuje 10 staminy, potem 0,5 s przerwy.
- Napięcie od 0,3 s do 1 s daje 10-25 obrażeń i 30-50 m/s. Szybkie kliknięcie strzela samo po 0,3 s z najmniejszą siłą.
- Daleki strzał wymaga umiejętności: `ARROW.gravity` 18 m/s², przy pełnym napięciu strzała opada pod kropkę 0,4 m na 10 m, 1,4 m na 20 m i 5,8 m na 40 m.
  Rusza z łuku w dłoni prosto w punkt pod kropką, bez żadnej poprawki na opad, więc daleko trzeba celować nad przeciwnikiem.
  Gdy pod kropką jest niebo, leci w kierunku patrzenia (`ARROW.openRange` wyrównuje tylko to, że łuk jest obok kamery).
- Gdy coś zasłania łuk, ale nie kropkę, czerwony X pokazuje, gdzie strzała utknie. X nie może pokazywać samego opadu, bo podpowiadałby, gdzie strzała spadnie.
- Strzała wbija się w ziemię, ściany i widoczny kształt drzew (`arrowBlocked()` w `world.js`, węższy niż koła kolizji) i znika po 5 s.
- Tor zależy tylko od startu, więc każdy liczy go u siebie. Trafienia w graczy sprawdza wyłącznie strzelający.
- Postawa łucznika (`poseArcher()` w `viking.js`, liczby w `BOW_POSE` i `ANIMATION.bow`). W strzale lewa ręka jest prosta, łuk
  pionowy, prawa dłoń na cięciwie przy policzku. Bez celowania łuk jest niesiony ukośnie w lekko ugiętej ręce, z dala od ciała. Liczby i kolejność ruchów
  (`order`) są dobrane pomiarem przenikania, więc po zmianie trzeba je sprawdzić od nowa. Kołczan jest na plecach tylko z łukiem.
- Dłoń w modelu to jeden klocek, dlatego łucznik ma zamiast niej pięści z palcami (`makeFist()`), a trójkąty dłoni są ukryte (`handlessIndex()`).
  Łuk składa się z majdanu i dwóch ramion, które uginają się razem z cięciwą.
- Strzały zostają w ciele (`arrows.inBodies`): 60 s albo do śmierci, najwyżej 30 na gracza. Miejsce to `spot`: numer kości z `BODY_PARTS`, punkt
  i kierunek względem tej kości. Liczy je strzelający (`findSpot()`), a trafiony potwierdza w `hurt`. Strzał zatrzymany tarczą nie zostaje.
  Dołączający później dostaje listę w zdarzeniu `{t:'arrows', list}`.
- Cudza strzała przy ciele gracza chwilę czeka (`ARROW.waitTime`) na wiadomość o trafieniu, żeby nikogo nie przelatywała.
- `{t:'shot', n, x, y, z, vx, vy, vz}` pokazuje strzałę innym. Trafienie to `hit` z `weapon: 'bow'`, numerem `arrow` i `spot`. Trafiony uznaje je tylko
  wtedy, gdy widział ten strzał, raz na strzałę, a siłę bierze z jej prędkości.
- Tarcza od przodu zatrzymuje strzałę zawsze (5 staminy, bez przełamania gardy), trzonek topora połowę obrażeń. Łucznika nic nie odrzuca.

## Dźwięki

- Liczone w kodzie w `sound.js` (warstwy szumu i tonów), bez plików. Głośności i odległości są w `SOUND` w `config.js`.
- Własną postać słychać pośrodku, innych z kierunku i odległości. Kroki zależą od podłoża (`surfaceAt`, na pomoście i skrzyniach drewno), fale od odległości do brzegu.
- Kowadło słychać do 10 m (`SOUND.reach`), im bliżej, tym głośniej, w chwili uderzenia młota. Suwak głośności jest w zakładce „Ustawienia”.
- Przeglądarka pozwala grać dopiero po pierwszym kliknięciu. W ukrytej karcie dźwięk milknie.
- `__game.sound.log` zapisuje w trybie deweloperskim, co i kiedy zagrało, bo w testach nic nie słychać.

## Sieć (każdy odpowiada za siebie, nie ma hosta)

- Każdy gracz sam liczy swoją pozycję, życie, staminę, zabójstwa i śmierci. Wyjście dowolnej osoby nie przerywa gry.
- 20 razy na sekundę: `sendState([x, z, yaw, vx, vz, anim, hp, stamina, kills, deaths, lift, pitch, place])`, liczby zaokrąglone do 2 miejsc.
  `yaw` to kierunek postaci, a nie kamery. `lift` to wysokość stóp nad ziemią, `pitch` to patrzenie w górę (ujemne) i w dół. `anim` to poza z `POSE` w `combat.js` (także trzymany zamach i przewrót), +8 przy nietykalności.
  `place`: 0 ląd i powietrze, 1 łódź (miejsce, kierunek i prędkość są względem łodzi, a `lift` nad pokładem), 2 woda.
- Łódź liczy jeden gracz (`owner`): sternik, a bez niego ten, kto miał ją ostatni. Wysyła `{t:'boat', term, steered, gear, x, z, yaw, vx, vz, turn, rudder}` 20 razy na sekundę,
  a gdy łódź stoi, 2 razy. Reszta rysuje ją z opóźnieniem 100 ms.
  Każde przejęcie ma większy `term`, a przy równym wygrywa mniejszy identyfikator, więc wszyscy zgadzają się co do jednego gracza. Gdy ktoś dołącza, `renew()` podnosi `term`,
  żeby jego łódź spod pomostu nie wygrała z prawdziwą. Po wyjściu albo 3 s milczenia łódź przejmuje gracz z najmniejszym identyfikatorem.
- Zdarzenia przez `sendEvent`:
  - `{t:'windup', heavy}` na starcie zamachu, `{t:'strike', heavy}` przy wyprowadzeniu ciosu, `{t:'cancel'}` przy anulowaniu,
    żeby inni widzieli to od razu;
  - `{t:'hit', to, weapon, heavy, dx, dz}` wysyła atakujący w chwili trafienia, według tego co widzi u siebie;
  - `{t:'hurt', by, dmg, blocked, broken}` wysyła trafiony. To ON sprawdza blok, nietykalność i odejmuje życie.
    Przy `blocked: true` gracz `by` odrzuca sam siebie, ale tylko raz i tylko gdy naprawdę przed chwilą trafił tego gracza;
  - `{t:'death', by}` wysyła ginący, a gracz `by` dolicza sobie zabójstwo.
- Obrażenia bierz z `config.js`, nie z wiadomości. Sprawdzaj typy i zakresy wszystkiego, co przychodzi z sieci.
- Innych graczy rysuj z opóźnieniem 100 ms, interpolując między dwoma ostatnimi stanami. Przy skoku ponad 5 m przestaw od razu.
- Wysyłaj stan z `setInterval`, nie z `requestAnimationFrame`, bo w ukrytej karcie ten drugi staje.
- Brak stanu przez `PEER_TIMEOUT_MS`: usuń postać. Gdy stan znów przyjdzie, przywróć ją z zapamiętanym profilem.
- WebRTC i kryptografia wymagają `localhost` albo HTTPS. Adres `http://192.168...` nie zadziała.
- Błędy z `onError` pokazuj po polsku: `room-full`, `relay-failed`, `peer-connect-failed`.
- Gdy sieci graczy nie pozwalają połączyć się wprost, dane idą przez serwer TURN (konto ExpressTURN, dane w `net.js`).
- Wyjście z pokoju wczytuje stronę od nowa: Trystero nadaje identyfikator raz na wczytanie, a powrót ze starym często się nie udaje.
- Ping mierzy `net.ping(id)` (w sieci `room.ping()`) co `NETWORK.pingInterval`. W tabeli przy sobie jest kreska, a „?”, gdy gracz nie odpowiada.
- Profil to `{ name, color, hair, skin, weapon }`. Brakujące i błędne kolory zamienia na domyślne `parseLook()`. Po zmianie broni wyślij go przez `sendProfile`, a dołączający później dostają aktualny z `getProfile`.
- Gracze ze starą i nową wersją gry mogą się nie zobaczyć, więc po publikacji wszyscy odświeżają stronę.

## Jak sprawdzać swoją pracę

- Po każdym etapie uruchom grę i obejrzyj zrzuty ekranu z Playwrighta, nie zgaduj.
- Test gry wieloosobowej: dwie strony w JEDNYM kontekście przeglądarki z `?net=local&room=TEST`.
- W trybie deweloperskim wystaw `window.__game` (pozycje, życie, wymuszenie ataku), bo pointer lock trudno testować automatycznie.
- Gotowe testy: `npm test` (wyspa, wioska, menu, walka, dźwięki, chatka, bronie, łuk, wszystkie bronie razem, przewrót i ruch, w `view.mjs` menu, zoom, obracanie i bieg, w `sea.mjs` fale, druga wyspa i granica, w `boat.mjs` łódź i pływanie, a w `continent.mjs` kontynent), `npm run test:net -- relay` (przez serwer TURN), `npm run test:page` (gotowa wersja).
- Na baterii Chrome obcina każdą stronę do 30 FPS i testy płynności nie przechodzą. Podłącz ładowarkę albo ustaw `FULL_FPS=1`.
- Chrome staje na ok. 0,4 s przy starcie i ok. 2 s po złapaniu myszy, dlatego pomiar ruchu w teście poprzedź `steady(page)` z `helpers.mjs`.
- Pełny ekran jest w testach wyłączony (dwie karty naraz potrafią wywrócić Chrome bez okna). Sprawdza go tylko `moves.mjs`.
- Wysłanie gałęzi `main` na GitHuba od razu publikuje grę.
- Pilnuj 60 FPS na zwykłym laptopie przy 8 graczach: cienie 2048, `setPixelRatio(Math.min(devicePixelRatio, 2))`.
- Rób tylko etap, o który proszę. Na koniec napisz krótko, co mam sam kliknąć, żeby to sprawdzić, i zrób commit.
