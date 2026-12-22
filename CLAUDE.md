# Wikingowie: przeglądarkowe PvP low poly

Gra 3D dla 2-8 znajomych. Jeden gracz tworzy pokój i wysyła link, reszta wchodzi i biją się na wyspie.
Nie ma serwera gry: przeglądarki łączą się bezpośrednio (WebRTC). Strona to same pliki statyczne.

Rozmawiaj ze mną po polsku. Teksty w grze po polsku. Kod i nazwy zmiennych po angielsku.

## Stos

- Vite + czysty JavaScript (moduły ES), bez Reacta i bez silnika fizyki. Node 22.12 lub nowszy.
- `three` do grafiki, `trystero@0.27.0` do sieci (wersja przypięta na sztywno).
- API Trystero 0.27 różni się od starszych wersji. Nie pisz go z pamięci, sprawdzaj typy w `node_modules/@trystero-p2p/core/dist/types.d.mts`.
- W `vite.config.js` ustaw `base: './'`, żeby gra działała na GitHub Pages.

## Co już jest gotowe i sprawdzone

- `public/viking.glb`: postać gracza.
- `src/lowpoly.js`: `recolor()`, `makePine()`, `makeOak()`, `makeRock()`, `rng()`, `lowPolyMaterial()`, `PLAYER_COLORS`.
- `src/net.js`: `connect(roomCode, handlers)`. Z `?net=local` działa między kartami jednej przeglądarki, bez internetu.

Używaj tych plików zamiast pisać własne odpowiedniki. Zmieniaj je tylko, gdy jest konkretny powód.

## Podział plików

`main.js` (start i pętla), `config.js` (WSZYSTKIE liczby balansu), `world.js` (wyspa, woda, drzewa, kolizje),
`viking.js` (model, kolor, animacje, nazwa nad głową), `player.js` (sterowanie, kamera, stamina), `combat.js` (zasady walki),
`remote.js` (inni gracze i wygładzanie ruchu), `ui.js` (menu, paski, tabela wyników).

## Model viking.glb

- Wysokość ok. 1,87 m, stopy na y=0, przód patrzy w +Z, 2116 trójkątów, bez tekstur (kolory na wierzchołkach).
- Meshe: `Body` (ze szkieletem), `Helmet`, `Shield` (lewa ręka), `Sword` (prawa ręka).
- Klonuj przez `SkeletonUtils.clone`, zwykłe `.clone()` psuje szkielet.
- Kolor gracza: dla każdego mesha `mesh.geometry = recolor(mesh.geometry, mesh.name, hex)`. Zmienia tunikę i pola tarczy.
- Animacje: `Idle` 2,4 s, `Walk` 1,0 s, `Run` 0,64 s, `Attack` 0,85 s, `Block` 1,6 s (pętla).
- `Attack`: zamach do 0,35 s, trafienie w 0,47 s, powrót do 0,85 s.
- Nie ma animacji mocnego ataku, trafienia ani śmierci. Zrób je kodem:
  - mocny atak: klip `Attack`, zamach (do 0,35 s klipu) z prędkością 0,7, dalej 1,4;
  - trafienie: krótkie odchylenie do tyłu i błysk koloru (0,15 s);
  - śmierć: przewrócenie całego modelu na plecy w 0,6 s.
- Atak i blok w ruchu: podziel każdy klip na dwie warstwy i odtwarzaj je niezależnie.
  Dolna warstwa to ścieżki pasujące do `/^(hips|legL|legR|shinL|shinR|footL|footR)\./`, górna to cała reszta.
  Przykład: nogi z `Run` + góra z `Attack`. Przejścia `crossFade` ok. 0,12 s.

## Mapa

- Wyspa o promieniu 42 m, lekko nieregularny brzeg, łagodne pagórki do ok. 2,5 m, piasek przy wodzie, trawa wyżej.
- Teren low poly: `flatShading`, kolory na wierzchołkach z lekkim rozrzutem na każdą ściankę, jak w postaci.
- Funkcja `heightAt(x, z)` jest jedna dla siatki terenu i dla ustawiania postaci. Tafla wody na y=0.
- Granica: niewidzialna ściana w wodzie, okrąg o promieniu 46 m. Gdy gracz wyjdzie poza, cofnij go na okrąg, tak żeby
  ślizgał się wzdłuż ściany. Dno przy ścianie ok. 0,6 m pod wodą, gracz brodzi, nie pływa. Odrzut też nie może wypchnąć za ścianę.
- Ok. 70 drzew (sosny i liściaste) i ok. 20 kamieni. Po 3 warianty kształtu, `InstancedMesh`, losowy obrót i skala 0,8-1,4.
- Na środku polana o promieniu 10 m bez drzew. Kolizje: gracz to koło 0,4 m, drzewa i kamienie to koła, wypychanie po okręgu.
- Mapa powstaje ze stałego ziarna przez `rng(seed)`. Nigdy nie używaj tu `Math.random()`, bo gracze zobaczą różne mapy.
- Światło: `HemisphereLight` + ciepłe `DirectionalLight` z cieniem podążającym za graczem, lekka mgła w kolorze nieba.

## Menu

- Pole nazwy (1-16 znaków, polskie litery działają), 8 kolorów z `PLAYER_COLORS`, obracający się podgląd wikinga w wybranym kolorze.
- „Stwórz grę” losuje kod z 5 znaków i pokazuje link `?room=KOD` z przyciskiem „Kopiuj link”. Link otwiera menu z wpisanym kodem.
- Nazwę i kolor zapamiętaj w `localStorage` (w try/catch).
- Dwie osoby mogą mieć ten sam kolor.
- Nazwa i pasek życia wiszą nad każdą postacią i zawsze są zwrócone do kamery. Nazwy od innych graczy przycinaj do 16 znaków
  i wstawiaj przez `textContent` albo canvas, nigdy przez `innerHTML`.

## Sterowanie

- WASD ruch względem kamery, mysz obraca kamerę (pointer lock, widok zza pleców), postać patrzy tam gdzie kamera.
- Lewy przycisk: lekki atak. Prawy przytrzymany: blok. Wciśnięcie scrolla: mocny atak. Klawisz `E`: też mocny atak (dla laptopów).
- Zablokuj domyślne akcje przeglądarki: `contextmenu` oraz `mousedown` i `auxclick` dla przycisku 1 (inaczej scroll włącza autoprzewijanie).
- Esc: pauza z menu, ale gra trwa dalej. Tab: tabela wyników.

## Walka (wartości startowe, trzymaj je w config.js)

| | Lekki atak | Mocny atak |
|---|---|---|
| Obrażenia | 15 | 35 |
| Koszt staminy | 15 | 40 |
| Trafienie po / koniec | 0,34 s / 0,61 s | 0,59 s / 0,86 s |
| Zasięg / kąt | 2,0 m / 100° | 2,4 m / 120° |
| Odrzut | ok. 0,6 m | ok. 1,4 m |
| W tarczę | 0 obrażeń, -12 staminy | 10 obrażeń, -35 staminy |

- Życie 100, stamina 100. Lekki atak zabija w 7 trafień, mocny w 3.
- Stamina wraca 25/s po 0,8 s bez wydawania, a przy trzymanym bloku 8/s. Bez wystarczającej staminy atak nie startuje.
- Blok działa tylko od przodu (140°), chód 2,2 m/s zamiast biegu 5 m/s. Odrzut przy bloku to 1/3 zwykłego.
- Gdy staminy nie starcza na zablokowanie: przełamanie gardy, pełne obrażenia i 0,9 s ogłuszenia.
- Odrzut to prędkość gasnąca wykładniczo (współczynnik 6/s), dodawana do ruchu. Musi uwzględniać kolizje. Ma być lekki, bez utraty sterowania.
- Mocny atak: ruch zwolniony do 40% podczas zamachu, żeby przeciwnik zdążył zareagować.
- Śmierć: odrodzenie po 4 s na brzegu, najdalej od innych, 2 s nietykalności (postać miga). Życie wraca 5/s po 8 s bez obrażeń.

## Sieć (każdy odpowiada za siebie, nie ma hosta)

- Każdy gracz sam liczy swoją pozycję, życie, staminę, zabójstwa i śmierci. Wyjście dowolnej osoby nie przerywa gry.
- 20 razy na sekundę: `sendState([x, z, yaw, vx, vz, anim, hp, stamina, kills, deaths])`, liczby zaokrąglone do 2 miejsc.
- Zdarzenia przez `sendEvent`:
  - `{t:'attack', heavy}` na starcie ataku, żeby inni od razu widzieli zamach;
  - `{t:'hit', to, heavy, dx, dz}` wysyła atakujący w chwili trafienia, według tego co widzi u siebie;
  - `{t:'hurt', by, dmg, blocked, broken}` wysyła trafiony. To ON sprawdza blok, nietykalność i odejmuje życie;
  - `{t:'death', by}` wysyła ginący, a gracz `by` dolicza sobie zabójstwo.
- Obrażenia bierz z `config.js`, nie z wiadomości. Sprawdzaj typy i zakresy wszystkiego, co przychodzi z sieci.
- Innych graczy rysuj z opóźnieniem 100 ms, interpolując między dwoma ostatnimi stanami. Przy skoku ponad 5 m przestaw od razu.
- Wysyłaj stan z `setInterval`, nie z `requestAnimationFrame`, bo w ukrytej karcie ten drugi staje.
- Brak stanu przez `PEER_TIMEOUT_MS`: usuń postać. Gdy stan znów przyjdzie, przywróć ją z zapamiętanym profilem.
- WebRTC i kryptografia wymagają `localhost` albo HTTPS. Adres `http://192.168...` nie zadziała.
- Błędy z `onError` pokazuj po polsku: `room-full`, `relay-failed`, `peer-connect-failed` (temu graczowi potrzebny TURN).

## Jak sprawdzać swoją pracę

- Po każdym etapie uruchom grę i obejrzyj zrzuty ekranu z Playwrighta, nie zgaduj.
- Test gry wieloosobowej: dwie strony w JEDNYM kontekście przeglądarki z `?net=local&room=TEST`.
- W trybie deweloperskim wystaw `window.__game` (pozycje, życie, wymuszenie ataku), bo pointer lock trudno testować automatycznie.
- Pilnuj 60 FPS na zwykłym laptopie przy 8 graczach: cienie 2048, `setPixelRatio(Math.min(devicePixelRatio, 2))`.
- Rób tylko etap, o który proszę. Na koniec napisz krótko, co mam sam kliknąć, żeby to sprawdzić, i zrób commit.
