// Pilnuje, żeby Ctrl z klawiszami ruchu nie zamknął gry. Pełny ekran i blokada klawiatury przejmują skróty przeglądarki,
// a gdzie ich nie ma (Firefox, Safari), zostaje pytanie przed zamknięciem karty.
// Esc celowo nie jest blokowany: zawsze wychodzi z pełnego ekranu i oddaje mysz.
const KEYS = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyC', 'KeyE', 'KeyF', 'Space', 'Tab', 'ShiftLeft', 'ShiftRight', 'ControlLeft', 'ControlRight'];

// isPlaying(): czy trwa gra, której nie wolno zamknąć przypadkiem
export function createKeyGuard(isPlaying) {
  const supported = Boolean(navigator.keyboard?.lock && document.fullscreenEnabled);
  let locked = false, refused = false, busy = false;
  const isSafe = () => locked && Boolean(document.fullscreenElement);

  document.addEventListener('fullscreenchange', () => {
    if (document.fullscreenElement) return;
    locked = false;
    navigator.keyboard?.unlock?.();
  });
  // Zatrzymuje też Trystero, które przy tym zdarzeniu od razu opuszcza pokój, nawet gdy gracz postanowi zostać.
  addEventListener('beforeunload', (e) => {
    if (!isPlaying() || isSafe()) return;
    e.stopImmediatePropagation();
    e.preventDefault();
    e.returnValue = '';
  });

  return {
    isSafe,
    // Czy Ctrl jest bezpieczny do przewrotu. Gdy nie, menu każe używać C.
    get ctrlWorks() { return supported && !refused; },
    // Pełny ekran i blokada są możliwe, ale teraz wyłączone: gra pokazuje przycisk powrotu.
    get lost() { return supported && !refused && !busy && !isSafe(); },
    // Najpierw pełny ekran, dopiero po nim blokada klawiszy. Wołać z kliknięcia albo klawisza, inaczej przeglądarka odmówi.
    async engage() {
      if (!supported || busy || isSafe()) return;
      busy = true;
      try {
        if (!document.fullscreenElement) await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
        await navigator.keyboard.lock(KEYS);
        locked = true;
        refused = false;
      } catch {
        refused = !document.fullscreenElement && navigator.userActivation?.isActive === true;
      }
      busy = false;
    },
  };
}
