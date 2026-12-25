// Menu, zaproszenia, podpowiedzi i komunikaty. Teksty od graczy trafiają na stronę tylko przez textContent.
import { BOAT, PLAYER, VIEW, WEAPONS, WIND } from './config.js';
import { HAIR_COLORS, PLAYER_COLORS, SKIN_COLORS } from './lowpoly.js';
import { MAX_PLAYERS } from './net.js';
import { cleanName, parseLook } from './remote.js';

const $ = (selector) => document.querySelector(selector);
const STORAGE_KEY = 'wikingowie', MESSAGE_KEY = 'wikingowie-komunikat';
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 32 znaki, bez mylących 0/O i 1/I
const VIEW_KEY = 'wikingowie-widok';
const TOAST_MS = 4500, WARNING_MS = 12000;

const cleanCode = (text) => text.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
const randomCode = () => [...crypto.getRandomValues(new Uint8Array(5))].map((b) => CODE_ALPHABET[b % 32]).join('');
const roomFromUrl = () => cleanCode(new URLSearchParams(location.search).get('room') ?? '');

function inviteLink(room) {
  const url = new URL(location.href);
  url.searchParams.set('room', room);
  url.hash = '';
  return url.href;
}

function loadProfile() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    return { name: cleanName(saved?.name), look: parseLook(saved) };
  } catch {
    return { name: '', look: parseLook(null) };
  }
}

function saveProfile(profile) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(profile)); } catch { /* tryb prywatny: gramy bez zapisu */ }
}

// Odległość rysowania zapamiętana w tej przeglądarce.
export function loadView() {
  try {
    const meters = Number(localStorage.getItem(VIEW_KEY));
    return meters >= VIEW.range[0] && meters <= VIEW.range[1] ? meters : VIEW.distance;
  } catch {
    return VIEW.distance;
  }
}

// Komunikat, który ma się pokazać w menu po ponownym wczytaniu strony.
export function keepMessage(text) {
  try { sessionStorage.setItem(MESSAGE_KEY, text); } catch { /* bez komunikatu też da się grać */ }
}

export function takeMessage() {
  try {
    const text = sessionStorage.getItem(MESSAGE_KEY) ?? '';
    sessionStorage.removeItem(MESSAGE_KEY);
    return text;
  } catch {
    return '';
  }
}

// actions: { onProfile({ name, color, hair, skin }), onEnter({ name, color, hair, skin, room }), onResume(), onLeave(), onVolume(volume, muted), onView(meters), onWeapon(key), onCloseWeapons() }
export function createUI(actions, { volume, muted }) {
  const menu = $('#menu'), screens = Object.fromEntries([...menu.querySelectorAll('section')].map((section) => [section.id, section]));
  let trail = []; // otwarte zakładki po kolei, ostatnia jest na ekranie
  const nameInput = $('#name'), codeInput = $('#code'), errorBox = $('#home-error');
  const { name: savedName, look } = loadProfile();
  let createdRoom = '', shownScores = '';
  nameInput.value = savedName;

  const profile = () => ({ name: cleanName(nameInput.value), ...look });
  const previewProfile = () => actions.onProfile(profile());

  for (const box of document.querySelectorAll('.invite')) {
    box.append($('#invite-template').content.cloneNode(true));
    const link = box.querySelector('.link'), button = box.querySelector('.copy');
    link.addEventListener('focus', () => link.select());
    button.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(link.value);
        button.textContent = 'Skopiowano';
      } catch {
        link.select(); // bez zgody na schowek zostaje Ctrl+C
        button.textContent = 'Wciśnij Ctrl+C';
      }
      setTimeout(() => { button.textContent = 'Kopiuj link'; }, 2000);
    });
  }
  const localOnly = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
  const fillInvites = (room) => {
    for (const box of document.querySelectorAll('.invite')) {
      box.querySelector('.room-code').textContent = room;
      box.querySelector('.link').value = inviteLink(room);
      box.querySelector('.note').hidden = !localOnly;
    }
  };

  for (const [key, list] of Object.entries({ color: PLAYER_COLORS, hair: HAIR_COLORS, skin: SKIN_COLORS })) {
    const shownName = $(`#${key}-name`);
    list.forEach(({ name, hex }, i) => {
      const label = document.createElement('label'), input = document.createElement('input'), dot = document.createElement('span');
      Object.assign(input, { type: 'radio', name: key, value: i, checked: i === look[key] });
      input.setAttribute('aria-label', name);
      label.title = name;
      dot.style.background = hex;
      input.addEventListener('change', () => {
        look[key] = i;
        shownName.textContent = name;
        previewProfile();
      });
      label.append(input, dot);
      $(`#${key}s`).append(label);
    });
    shownName.textContent = list[look[key]].name;
  }

  const volumeInput = $('#volume'), mutedInput = $('#muted');
  volumeInput.value = Math.round(volume * 100);
  mutedInput.checked = muted;
  for (const input of [volumeInput, mutedInput])
    input.addEventListener('input', () => actions.onVolume(volumeInput.value / 100, mutedInput.checked));

  const distanceInput = $('#distance'), distanceText = $('#view output');
  const showDistance = () => { distanceText.textContent = `${distanceInput.value} m`; };
  Object.assign(distanceInput, { min: VIEW.range[0], max: VIEW.range[1], step: VIEW.step });
  distanceInput.value = loadView();
  showDistance();
  distanceInput.addEventListener('input', () => {
    showDistance();
    try { localStorage.setItem(VIEW_KEY, distanceInput.value); } catch { /* bez zapisu też działa */ }
    actions.onView(Number(distanceInput.value));
  });

  // ---------- okno z bronią ----------

  const meters = (...values) => `${[...new Set(values)].map((v) => String(v).replace('.', ',')).join('-')} m`;
  const facts = ({ light, heavy, shot, shield, blockPass }) => [
    ...(shot ? [['Strzał', `${shot.damage.join('-')} obrażeń, ${shot.stamina} staminy`]] : [
      ['Lekki', `${light.damage} obrażeń, ${light.stamina} staminy`], ['Mocny', `${heavy.damage} obrażeń, ${heavy.stamina} staminy`],
    ]),
    ['Zasięg', shot ? 'daleki' : meters(light.reach, heavy.reach)],
    ['Tarcza', shield ? 'tak' : blockPass ? 'nie, blok trzonkiem' : 'nie'],
  ];
  const make = (tag, text = '', className = '') => Object.assign(document.createElement(tag), { textContent: text, className });
  for (const [key, weapon] of Object.entries(WEAPONS)) {
    const card = make('button'), list = make('dl');
    card.type = 'button';
    card.dataset.weapon = key;
    card.disabled = !weapon.ready;
    for (const [name, value] of facts(weapon)) {
      const pair = make('div');
      pair.append(make('dt', `${name}: `), make('dd', value));
      list.append(pair);
    }
    const icon = make('img');
    Object.assign(icon, { src: `${import.meta.env.BASE_URL}ui/weapon-${key}.webp`, alt: '', width: 320, height: 260 });
    card.append(icon, make('strong', weapon.name), make('span', weapon.text), list);
    if (!weapon.ready) card.append(make('em', 'Smiðr jeszcze nad tym pracuje'));
    card.addEventListener('click', () => actions.onWeapon(key));
    $('#weapon-list').append(card);
  }
  $('#weapons-close').addEventListener('click', () => actions.onCloseWeapons());

  // Kolejne ekrany od pierwszego do widocznego. Bez argumentów menu się zamyka.
  function show(...path) {
    trail = path;
    menu.hidden = !path.length;
    for (const [name, element] of Object.entries(screens)) element.hidden = name !== path.at(-1);
    menu.scrollTop = 0;
  }

  // Zakładka wyżej. false, gdy to już pierwszy ekran.
  function back() {
    if (trail.length < 2) return false;
    const left = trail.at(-1);
    if (left === 'character' && cleanName(nameInput.value)) saveProfile(profile());
    showError('');
    show(...trail.slice(0, -1));
    (screens[trail.at(-1)].querySelector(`[data-open="${left}"]`) ?? screens[trail.at(-1)].querySelector('button')).focus();
    return true;
  }

  for (const button of menu.querySelectorAll('[data-open]')) button.addEventListener('click', () => {
    showError('');
    show(...trail, button.dataset.open);
    (screens[button.dataset.open].querySelector('#name') ?? screens[button.dataset.open].querySelector('.back')).focus({ preventScroll: true });
  });
  for (const button of menu.querySelectorAll('.back')) button.addEventListener('click', back);

  function showError(text, input) {
    errorBox.textContent = text;
    errorBox.hidden = !text;
    for (const field of [nameInput, codeInput]) field.toggleAttribute('aria-invalid', false);
    if (!input) return;
    input.setAttribute('aria-invalid', 'true');
    input.focus();
  }

  function readProfile() {
    const current = profile();
    if (!current.name) {
      show(...trail, 'character');
      showError('Wpisz nazwę, od 1 do 16 znaków, i kliknij „Wstecz”.', nameInput);
      return null;
    }
    showError('');
    nameInput.value = current.name;
    saveProfile(current);
    return current;
  }

  function enter(room) {
    const current = readProfile();
    if (!current) return;
    history.replaceState(null, '', inviteLink(room)); // odświeżenie strony wraca do tego samego pokoju
    fillInvites(room);
    actions.onEnter({ ...current, room });
  }

  function create() {
    if (!readProfile()) return;
    createdRoom = randomCode();
    fillInvites(createdRoom);
    show(...trail, 'created');
    $('#enter').focus();
  }

  function join() {
    const room = cleanCode(codeInput.value);
    if (!profile().name) return void readProfile();
    if (room.length < 3) return showError('Wpisz kod gry od znajomego, na przykład K7MQ2.', codeInput);
    enter(room);
  }

  function showHome(error = '') {
    const room = roomFromUrl();
    codeInput.value = room;
    menu.toggleAttribute('data-invited', Boolean(room));
    $('#join').classList.toggle('primary', Boolean(room));
    $('#create').classList.toggle('primary', !room);
    $('#create').textContent = room ? 'Stwórz nową grę' : 'Stwórz grę';
    $('#toasts').replaceChildren(); // powiadomienia z gry, z której właśnie wyszliśmy
    show(...(room ? ['home', 'play'] : ['home'])); // link od znajomego otwiera od razu „Graj” z wpisanym kodem
    showError(error);
    previewProfile();
  }

  nameInput.addEventListener('input', () => {
    showError('');
    previewProfile();
  });
  codeInput.addEventListener('input', () => showError(''));
  nameInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') back(); });
  codeInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') join(); });
  $('#join').addEventListener('click', join);
  $('#create').addEventListener('click', create);
  $('#enter').addEventListener('click', () => enter(createdRoom));
  $('#resume').addEventListener('click', () => actions.onResume());
  $('#leave').addEventListener('click', () => actions.onLeave());

  $('#gears').replaceChildren(...[...BOAT.gears].reverse().map(({ name }) => make('li', name)));

  return {
    get menuOpen() { return !menu.hidden; },
    get panelSize() { return { width: menu.offsetWidth, height: menu.offsetHeight }; },
    onPanelResize: (handler) => new ResizeObserver(handler).observe(menu),
    showHome,
    back,
    showPause() {
      showError('');
      show('pause');
    },
    // Czy przewrót z Ctrl jest bezpieczny, czy przeglądarka mogłaby przez Ctrl+W zamknąć grę.
    setCtrlWorks(works) {
      $('#roll-ctrl').hidden = !works;
      for (const note of document.querySelectorAll('.ctrl-note')) note.hidden = works;
    },
    // Gra czeka na kliknięcie, żeby wrócić na pełny ekran: przycisk stoi na środku ekranu.
    offerFullscreen(offer) {
      $('#fullscreen').hidden = !offer;
    },
    setWalking(walking) {
      $('#walking').hidden = !walking;
    },
    hideMenu: () => show(),
    get weaponsOpen() { return !$('#weapons').hidden; },
    openWeapons(current) {
      $('#weapons').hidden = false;
      for (const card of $('#weapon-list').children) card.setAttribute('aria-pressed', card.dataset.weapon === current);
      $(`#weapon-list [data-weapon="${current}"]`).focus();
    },
    closeWeapons() {
      $('#weapons').hidden = true;
      document.activeElement?.blur();
    },
    setPrompt(text) {
      if ($('#prompt').textContent === text) return;
      $('#prompt').hidden = !text;
      $('#prompt').textContent = text;
    },
    // fighter: { health, stamina } albo null poza grą
    setVitals(fighter) {
      $('#vitals').hidden = !fighter;
      if (!fighter) return;
      for (const [name, max] of [['health', PLAYER.health], ['stamina', PLAYER.stamina]]) {
        const value = Math.ceil(fighter[name]), bar = $(`#${name}`);
        if (bar.dataset.value === String(value)) continue;
        bar.dataset.value = value;
        bar.setAttribute('aria-valuenow', value);
        bar.firstElementChild.style.transform = `scaleX(${value / max})`;
        bar.lastElementChild.textContent = value;
      }
    },
    // Panel łodzi: gear to numer biegu, angle: dokąd wieje wiatr względem dziobu, power: siła żagla 0-1. Albo null poza łodzią.
    setBoat(state) {
      $('#boat').hidden = !state;
      if (!state) return;
      const { gear, angle, power } = state, degrees = Math.round((-angle * 180) / Math.PI);
      if ($('#wind').dataset.angle !== String(degrees)) {
        $('#wind').dataset.angle = degrees;
        $('#wind-arrow').setAttribute('transform', `rotate(${degrees})`);
        $('#wind').dataset.power = power === 0 ? 'none' : power < WIND.side ? 'weak' : 'good';
        $('#wind-text').textContent = power === 0 ? 'Pod wiatr' : power < WIND.side ? 'Słaby wiatr' : power < 0.9 ? 'Wiatr z boku' : 'Z wiatrem';
      }
      if ($('#gears').dataset.gear === String(gear)) return;
      $('#gears').dataset.gear = gear;
      [...$('#gears').children].forEach((item, i) => item.toggleAttribute('data-on', BOAT.gears.length - 2 - i === gear));
    },
    // draw: napięcie łuku 0-1 albo null bez łuku. Kółko wokół kropki zaciska się aż do pełnego napięcia.
    // reaches: cios bronią białą dosięgnie teraz przeciwnika. blocked: { x, y } na ekranie, gdy coś zatrzyma strzałę przed kropką.
    setCrosshair(visible, { draw, reaches, blocked }) {
      const cross = $('#crosshair'), mark = $('#blocked');
      cross.hidden = !visible;
      cross.classList.toggle('reaches', reaches);
      mark.hidden = !visible || !blocked;
      if (blocked) mark.style.transform = `translate(${blocked.x.toFixed(1)}px, ${blocked.y.toFixed(1)}px)`;
      cross.classList.toggle('bow', draw !== null);
      if (draw === null) return;
      cross.style.setProperty('--ring', `${Math.round(44 - 26 * draw)}px`);
      cross.classList.toggle('full', draw === 1);
    },
    // Pasek staminy drga, gdy brakuje jej na cios.
    showTired() {
      $('#stamina').getAnimations().forEach((a) => a.cancel());
      $('#stamina').animate([{ translate: '0' }, { translate: '-6px' }, { translate: '6px' }, { translate: '0' }], { duration: 180 });
    },
    // { killer, seconds } albo null
    setDeath(death) {
      $('#death').hidden = !death;
      if (!death) return;
      const text = `Odrodzenie za ${death.seconds} s`;
      if ($('#death-time').textContent === text) return;
      $('#death-by').textContent = death.killer ? `Zabija Cię: ${death.killer}` : 'Toniesz';
      $('#death-time').textContent = text;
    },
    // rows: [{ name, ping, me }] albo null, własny gracz pierwszy. Bez `ping` gracz nie odpowiada.
    setScores(rows) {
      $('#scores').hidden = !rows;
      if (!rows) return void (shownScores = '');
      const key = JSON.stringify(rows);
      if (key === shownScores) return;
      shownScores = key;
      $('#online').textContent = `Online: ${rows.length} / ${MAX_PLAYERS}`;
      $('#scores tbody').replaceChildren(...rows.map((p) => {
        const row = make('tr', '', p.me ? 'me' : '');
        row.append(make('td', p.me ? `${p.name} [TY]` : p.name), make('td', p.me ? '–' : p.ping === undefined ? '?' : `${p.ping} ms`));
        return row;
      }));
    },
    setHint(text) {
      if ($('#hint').textContent === text && $('#hint').hidden === !text) return;
      $('#hint').hidden = !text;
      $('#hint').textContent = text;
    },
    // count: liczba graczy razem z nami, 0 poza grą
    setPlayers(room, count) {
      $('#hud').hidden = !count;
      $('#hud').textContent = `Kod: ${room}   Graczy: ${count}`;
    },
    toast(text, warning = false) {
      for (const old of $('#toasts').children) if (old.textContent === text) old.remove(); // bez powtórek
      const item = document.createElement('div');
      item.className = 'toast';
      item.textContent = text;
      $('#toasts').append(item);
      while ($('#toasts').children.length > 4) $('#toasts').firstChild.remove();
      setTimeout(() => item.remove(), warning ? WARNING_MS : TOAST_MS);
    },
  };
}
