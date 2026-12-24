// Sieć P2P bez serwera gry. Reszta gry używa tylko connect() i nie wie, co jest pod spodem.
// Normalnie:   Trystero (WebRTC, gracze znajdują się przez publiczne przekaźniki Nostr).
// ?net=local:  BroadcastChannel, dwie karty tej samej przeglądarki, działa offline (do testów).
import { joinRoom } from 'trystero';

const APP_ID = 'wikingowie-pvp-wyspa-7k2m'; // unikalny identyfikator gry, nie zmieniaj po wydaniu
export const MAX_PLAYERS = 8;
export const PEER_TIMEOUT_MS = 10000; // nagle zamknięta karta nie zawsze daje onLeave od razu

// Serwer pośredniczący dla graczy, których sieci nie pozwalają połączyć się wprost (np. NAT symetryczny).
// Darmowe konto ExpressTURN, 1000 GB miesięcznie. Te dane i tak widzi przeglądarka każdego gracza.
// Gdy ktoś zużyje limit: „Refresh Credentials” w panelu expressturn.com i nowe wartości tutaj.
const TURN = [{
  urls: ['turn:free.expressturn.com:3478?transport=udp', 'turn:free.expressturn.com:3478?transport=tcp'],
  username: '000000002113339802',
  credential: 'u2gRNn7RQi0aEIw2ukktdmwvtJ8=',
}];

// handlers: { getProfile(), onJoin(id), onProfile(id, data), onState(id, data), onEvent(id, data), onLeave(id), onError(err) }
export function connect(roomCode, handlers) {
  const local = new URLSearchParams(location.search).get('net') === 'local';
  return (local ? connectLocal : connectP2P)(roomCode.trim().toUpperCase(), handlers);
}

function connectP2P(roomCode, h) {
  const room = joinRoom({ appId: APP_ID, identity: 'none', maxUsers: MAX_PLAYERS, turnConfig: TURN }, roomCode);
  const profile = room.makeAction('profile');
  const state = room.makeAction('state');
  const event = room.makeAction('event');
  profile.onMessage((d, { peerId }) => h.onProfile(peerId, d));
  state.onMessage((d, { peerId }) => h.onState(peerId, d));
  event.onMessage((d, { peerId }) => h.onEvent(peerId, d));
  room.onPeerJoin(({ peerId }) => {
    h.onJoin(peerId);
    profile.send(h.getProfile(), { target: peerId }).catch(() => {}); // także spóźnialscy dostają nazwę i kolor
  });
  room.onPeerLeave(({ peerId }) => h.onLeave(peerId));
  room.onError((e) => h.onError(e)); // e.code: 'room-full', 'peer-connect-failed', 'relay-failed'...
  return {
    getSelfId: async () => (await room.getSelf()).peerId,
    sendProfile: (d) => profile.send(d).catch(() => {}),
    sendState: (d) => state.send(d).catch(() => {}),
    sendEvent: (d) => event.send(d).catch(() => {}),
    ping: (id) => room.ping(id), // ms w obie strony
    leave: () => room.leave(),
  };
}

function connectLocal(roomCode, h) {
  const id = crypto.randomUUID(), known = new Set(), waiting = new Map(), ch = new BroadcastChannel(APP_ID + roomCode);
  let open = true;
  const post = (type, data, to) => { if (open) ch.postMessage({ from: id, to, type, data }); };
  ch.onmessage = ({ data: m }) => {
    if (m.to && m.to !== id) return;
    if (m.type === 'bye') { if (known.delete(m.from)) h.onLeave(m.from); return; }
    if (!known.has(m.from)) {
      known.add(m.from);
      h.onJoin(m.from);
      post('profile', h.getProfile(), m.from);
    }
    if (m.type === 'profile') h.onProfile(m.from, m.data);
    if (m.type === 'state') h.onState(m.from, m.data);
    if (m.type === 'event') h.onEvent(m.from, m.data);
    if (m.type === 'ping') post('pong', m.data, m.from);
    if (m.type === 'pong') {
      waiting.get(m.data)?.();
      waiting.delete(m.data);
    }
  };
  const leave = () => { post('bye'); open = false; ch.close(); };
  addEventListener('pagehide', leave, { once: true });
  post('hello');
  return {
    getSelfId: async () => id,
    sendProfile: (d) => post('profile', d),
    sendState: (d) => post('state', d),
    sendEvent: (d) => post('event', d),
    ping: (to) => new Promise((done) => {
      const key = crypto.randomUUID(), start = performance.now();
      waiting.set(key, () => done(Math.round(performance.now() - start)));
      post('ping', key, to);
    }),
    leave,
  };
}
