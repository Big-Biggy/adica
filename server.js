'use strict';
// ADICĂ! v1 – server (local pe Wi-Fi sau online pe Render) (Express + Socket.IO + Hub /casti). Pornește cu: node server.js
const path = require('path');
const fs = require('fs');
const http = require('http');
const express = require('express');
const { Server } = require('socket.io');
const QRCode = require('qrcode');
const Game = require('./lib/game');
const Store = require('./lib/store');
const Retea = require('./lib/retea');

const VERSIUNE = 'v1';
const ROOT = __dirname;
const board = JSON.parse(fs.readFileSync(path.join(ROOT, 'config', 'tabla.json'), 'utf8'));
const cards = JSON.parse(fs.readFileSync(path.join(ROOT, 'config', 'cartonase.json'), 'utf8'));
const store = new Store(process.env.ADICA_DATE || path.join(ROOT, 'date-salvate'));
const game = new Game({ board, cards, store, timeScale: +process.env.ADICA_TIME_SCALE || 1 });

// ------------------------------------------------------------ IP în rețeaua locală
function lanIps() { return Retea.candidates(); }
const numeRetea = Retea.createNames();
let PORT = 0;
const MANUAL_IP = Retea.overrideIp();
let ales = MANUAL_IP || null;
let aleasaManual = !!MANUAL_IP;

function candidati() {
  const list = lanIps();
  if (MANUAL_IP && !list.some(x => x.address === MANUAL_IP)) list.unshift({ name: 'aleasă manual', address: MANUAL_IP, score: 0, kind: 'manual' });
  return list;
}
function bestIp() {
  const list = candidati();
  if (ales && (aleasaManual || list.some(x => x.address === ales))) return ales;
  return (list[0] || {}).address || 'localhost';
}
function nextIp() {
  const list = candidati();
  if (list.length < 2) return bestIp();
  const i = list.findIndex(x => x.address === bestIp());
  ales = list[(i + 1) % list.length].address;
  aleasaManual = true;
  return ales;
}
function phoneUrl() { return 'http://' + bestIp() + ':' + PORT + '/joc'; }
function castiUrl() { return 'http://' + bestIp() + ':' + PORT + '/casti'; }
function tvUrl() { return 'http://' + bestIp() + ':' + PORT + '/'; }

// ------------------------------------------------------------ mod online (domeniu public) sau local (Wi-Fi)
// PUBLIC_URL (opțional) forțează adresa publică. Altfel, dacă cererea vine pe un domeniu public
// (nu localhost / 127.x / 192.168.x / 10.x / 172.16-31.x / 169.254.x / nume fără punct / .local),
// codurile QR și linkurile folosesc adresa publică HTTPS din care a fost deschisă pagina.
const PUBLIC_URL = (process.env.PUBLIC_URL || '').trim().replace(/\/+$/, '');
function hostName(host) {
  host = String(host || '').split(',')[0].trim().toLowerCase();
  if (host.startsWith('[')) return host.slice(1, host.indexOf(']'));
  return host.replace(/:\d+$/, '');
}
function isLocalHost(host) {
  const h = hostName(host);
  if (!h || h === 'localhost' || h === '::1' || h === '0.0.0.0') return true;
  if (!h.includes('.') && !h.includes(':')) return true;            // ex. „ham-pc”
  if (/\.(local|lan|home|internal)$/.test(h)) return true;
  if (/^(127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/.test(h)) return true;
  if (/^(fc|fd)[0-9a-f]{2}:/.test(h) || /^fe80:/.test(h)) return true; // IPv6 privat
  return false;
}
function hdr(req, name) {
  const h = (req && req.headers) || {};
  const v = h[name];
  return Array.isArray(v) ? v[0] : v;
}
function reqHost(req) { return hdr(req, 'x-forwarded-host') || hdr(req, 'host') || ''; }
function publicBase(req) {
  if (PUBLIC_URL) return PUBLIC_URL;
  if (!req) return null;
  const host = String(reqHost(req)).split(',')[0].trim();
  if (!host || isLocalHost(host)) return null;
  let proto = String(hdr(req, 'x-forwarded-proto') || (req.socket && req.socket.encrypted ? 'https' : 'http')).split(',')[0].trim().toLowerCase();
  if (proto !== 'http' && proto !== 'https') proto = 'https';
  // pe domenii publice folosim mereu HTTPS (Render servește doar HTTPS)
  return 'https://' + host;
}
function urlsFor(req) {
  const base = publicBase(req);
  if (base) return { online: true, base, phoneUrl: base + '/joc', castiUrl: base + '/casti', tvUrl: base + '/' };
  return { online: false, base: null, phoneUrl: phoneUrl(), castiUrl: castiUrl(), tvUrl: tvUrl() };
}
function netInfoFor(req) {
  const u = urlsFor(req);
  if (!u.online) return Object.assign({ online: false }, netInfo());
  return { online: true, ip: 'online', port: 443, phoneUrl: u.phoneUrl, castiUrl: u.castiUrl, manual: false, candidati: [] };
}
function numePentru(x) {
  const a = lanIps().find(c => c.address === x.address) || x;
  return numeRetea.get(a.name) || '';
}
function netInfo() {
  const ip = bestIp();
  return {
    ip, port: PORT, phoneUrl: phoneUrl(), castiUrl: castiUrl(), manual: aleasaManual || !!MANUAL_IP,
    candidati: candidati().map(x => ({ address: x.address, name: x.name, kind: x.kind, ales: x.address === ip, retea: numePentru(x) }))
  };
}

// ------------------------------------------------------------ Hub /casti (Samsung S8 / telefon dedicat căști)
const castiSockets = new Map(); // socket.id -> { unlocked: bool, playing: bool }
function getCastiHub() {
  let unlocked = false, playing = false;
  for (const v of castiSockets.values()) {
    if (v.unlocked) unlocked = true;
    if (v.playing) playing = true;
  }
  return { connected: castiSockets.size > 0, ready: unlocked, count: castiSockets.size, playing };
}
game.getCastiHub = getCastiHub;

// ------------------------------------------------------------ HTTP
const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

app.get('/', (req, res) => res.sendFile(path.join(ROOT, 'public', 'tv.html')));
app.get(['/joc', '/telefon', '/j'], (req, res) => res.sendFile(path.join(ROOT, 'public', 'telefon.html')));
app.get(['/casti', '/hub'], (req, res) => res.sendFile(path.join(ROOT, 'public', 'casti.html')));
app.get('/termeni', (req, res) => res.sendFile(path.join(ROOT, 'public', 'termeni.html')));
app.get('/confidentialitate', (req, res) => res.sendFile(path.join(ROOT, 'public', 'confidentialitate.html')));
app.get('/disclaimer', (req, res) => res.sendFile(path.join(ROOT, 'public', 'disclaimer.html')));
app.get('/config/tabla.json', (req, res) => res.json(board));
app.get('/info', (req, res) => res.json({
  versiune: VERSIUNE,
  nume: 'ADICĂ!',
  online: urlsFor(req).online,
  phoneUrl: urlsFor(req).phoneUrl,
  castiUrl: urlsFor(req).castiUrl,
  tvUrl: urlsFor(req).tvUrl,
  ips: lanIps().map(x => x.address),
  retea: netInfoFor(req),
  castiHub: getCastiHub(),
  totalCartonase: cards.length
}));

async function sendQr(res, url) {
  try {
    const svg = await QRCode.toString(url, { type: 'svg', margin: 1, errorCorrectionLevel: 'M', color: { dark: '#0b0a10', light: '#ffffff' } });
    res.type('image/svg+xml').send(svg);
  } catch (e) { res.status(500).send(String(e)); }
}
app.get('/qr.svg', (req, res) => sendQr(res, urlsFor(req).phoneUrl));
app.get('/qr-casti.svg', (req, res) => sendQr(res, urlsFor(req).castiUrl));
app.get('/qr/:ip.svg', (req, res) => {
  const u = urlsFor(req);
  if (u.online) return sendQr(res, u.phoneUrl);
  const ip = req.params.ip;
  if (!candidati().some(x => x.address === ip) && !/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)) return res.status(400).send('IP invalid');
  sendQr(res, 'http://' + ip + ':' + PORT + '/joc');
});
app.get('/qr-casti/:ip.svg', (req, res) => {
  const u = urlsFor(req);
  if (u.online) return sendQr(res, u.castiUrl);
  const ip = req.params.ip;
  if (!candidati().some(x => x.address === ip) && !/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)) return res.status(400).send('IP invalid');
  sendQr(res, 'http://' + ip + ':' + PORT + '/casti');
});

app.use(express.static(path.join(ROOT, 'public'), { maxAge: 0 }));

const server = http.createServer(app);
const io = new Server(server, { maxHttpBufferSize: 1e6, pingInterval: 10000, pingTimeout: 20000 });

// ------------------------------------------------------------ stare -> clienți
let pending = null;
function broadcast() {
  if (pending) return;
  pending = setTimeout(() => {
    pending = null;
    for (const s of io.sockets.sockets.values()) {
      if (!s.data.role) continue;
      if (s.data.role === 'casti') {
        s.emit('casti:state', {
          phase: game.phase,
          castiHub: getCastiHub(),
          round: game.round ? {
            n: game.round.n,
            mode: game.round.mode,
            performerNick: game.nickOf(game.round.performerId),
            casti: game.round.casti,
            castiPlaying: game.round.castiPlaying,
            song: (game.round.mode === 'FREDONEAZĂ' && game.round.card) ? {
              videoId: game.round.card.youtubeId,
              startSeconds: game.round.card.startSeconds || 0,
              artist: game.round.card.artist || '',
              titlu: game.round.card.titlu || ''
            } : null
          } : null
        });
      } else {
        s.emit('state', game.view(s.data.pid || null));
      }
    }
  }, 25);
}

game.onChange = broadcast;
game.onEvent = (name, data) => {
  if (name === 'kick') {
    for (const s of io.sockets.sockets.values()) if (s.data.pid === data.playerId) { s.data.pid = null; s.emit('kicked'); }
    return;
  }
  io.emit('ev', { name, data });
};
game.onCastiCmd = (cmd, payload) => {
  for (const s of io.sockets.sockets.values()) {
    if (s.data.role === 'casti') s.emit('casti:' + cmd, payload || {});
  }
};

const ACTIONS = {
  teamCount: (pid, a) => game.setTeamCount(pid, a.n),
  assign: (pid, a) => game.assign(pid, a.playerId, a.teamId),
  shuffle: (pid) => game.shuffleTeams(pid),
  remove: (pid, a) => game.removePlayer(pid, a.playerId),
  start: (pid) => game.start(pid),
  skipOrder: (pid) => game.skipOrder(pid),
  draw: (pid) => game.draw(pid),
  choose: (pid, a) => game.choose(pid, a.mode),
  castiMode: (pid, a) => game.castiMode(pid, a.mode),
  castiStart: (pid) => game.castiStart(pid),
  castiControl: (pid, a) => game.castiControl(pid, a.cmd),
  claim: (pid, a) => game.claim(pid, a.via),
  cancelClaim: (pid) => game.cancelClaim(pid),
  vote: (pid, a) => game.vote(pid, !!a.ok),
  award: (pid, a) => game.award(pid, a.teamId || null),
  giveUp: (pid) => game.giveUp(pid),
  rate: (pid, a) => game.rate(pid, a.nota),
  report: (pid, a) => game.report(pid, a.motiv),
  feedback: (pid, a) => game.feedback(pid, a.text),
  service: (pid, a) => game.setService(pid, a.key, a.on),
  option: (pid, a) => game.setOption(pid, a.k, a.v),
  next: (pid) => game.next(pid),
  newGame: (pid) => game.newGame(pid)
};

if (process.env.ADICA_DEBUG === '1') {
  ACTIONS.debugPos = (pid, a) => { const t = game.team(a.teamId); if (t) { t.pos = a.pos; game.onChange(); } };
}

io.on('connection', (socket) => {
  socket.on('hello', (msg, ack) => {
    const role = msg && (msg.role === 'tv' || msg.role === 'casti') ? msg.role : 'phone';
    socket.data.role = role;
    if (role === 'casti') {
      castiSockets.set(socket.id, { unlocked: !!(msg && msg.unlocked), playing: false });
      broadcast();
      if (typeof ack === 'function') ack({ ok: true, versiune: VERSIUNE, castiHub: getCastiHub() });
      return;
    }
    socket.emit('state', game.view(socket.data.pid || null));
    const rq = socket.request;
    if (typeof ack === 'function') ack({ ok: true, versiune: VERSIUNE, online: urlsFor(rq).online, phoneUrl: urlsFor(rq).phoneUrl, castiUrl: urlsFor(rq).castiUrl, retea: netInfoFor(rq), castiHub: getCastiHub() });
  });

  socket.on('casti:ready', (msg) => {
    if (socket.data.role !== 'casti') return;
    const entry = castiSockets.get(socket.id) || { unlocked: false, playing: false };
    entry.unlocked = !!(msg && msg.unlocked);
    castiSockets.set(socket.id, entry);
    broadcast();
  });

  socket.on('casti:status', (msg) => {
    if (socket.data.role !== 'casti') return;
    const entry = castiSockets.get(socket.id) || { unlocked: true, playing: false };
    entry.playing = !!(msg && msg.playing);
    castiSockets.set(socket.id, entry);
    if (game.round && game.round.mode === 'FREDONEAZĂ' && game.round.casti === 'hub') {
      game.round.castiPlaying = entry.playing;
    }
    broadcast();
  });

  socket.on('join', (msg, ack) => {
    try {
      const p = game.join(msg || {});
      if (socket.data.pid && socket.data.pid !== p.id) game.setOnline(socket.data.pid, -1);
      if (socket.data.pid !== p.id) { socket.data.pid = p.id; game.setOnline(p.id, +1); }
      socket.data.role = 'phone';
      broadcast();
      if (typeof ack === 'function') ack({ ok: true, id: p.id, nick: p.nick });
    } catch (e) { if (typeof ack === 'function') ack({ ok: false, error: e.userMessage || 'Eroare: ' + e.message }); }
  });

  socket.on('leave', () => {
    if (socket.data.pid) { game.setOnline(socket.data.pid, -1); socket.data.pid = null; broadcast(); }
  });

  socket.on('act', (msg, ack) => {
    const fn = msg && ACTIONS[msg.type];
    try {
      if (!fn) throw new Error('Acțiune necunoscută');
      if (!socket.data.pid) { const e = new Error('Intră întâi în joc.'); e.userMessage = e.message; throw e; }
      const r = fn(socket.data.pid, msg);
      if (typeof ack === 'function') ack({ ok: true, result: r && r.id ? { id: r.id } : null });
    } catch (e) {
      if (!e.userMessage) console.error(e);
      if (typeof ack === 'function') ack({ ok: false, error: e.userMessage || 'Eroare: ' + e.message });
    }
  });

  // desen live
  socket.on('draw:stroke', (s) => {
    if (!s || !Array.isArray(s.p) || s.p.length > 400) return;
    const clean = {
      id: String(s.id || '').slice(0, 20),
      c: /^#[0-9a-f]{3,8}$/i.test(s.c) ? s.c : '#111111',
      w: Math.max(0.002, Math.min(0.08, +s.w || 0.01)),
      p: s.p.filter(q => Array.isArray(q) && q.length === 2).map(q => [Math.max(0, Math.min(1, +q[0] || 0)), Math.max(0, Math.min(1, +q[1] || 0))])
    };
    if (game.stroke(socket.data.pid, clean)) socket.broadcast.emit('draw:stroke', clean);
  });
  socket.on('draw:aspect', (a) => { if (game.setDrawAspect(socket.data.pid, a && a.a)) socket.broadcast.emit('draw:aspect', { a: game.round.drawAspect }); });
  socket.on('draw:clear', () => { if (game.clearDrawing(socket.data.pid)) io.emit('draw:clear'); });
  socket.on('draw:sync', (_, ack) => {
    const r = game.round;
    if (typeof ack === 'function') ack(r && r.mode === 'DESENEAZĂ' ? { n: r.n, strokes: r.strokes, a: r.drawAspect || 1 } : { n: r ? r.n : 0, strokes: [] });
  });

  socket.on('retea:next', (_, ack) => {
    if (socket.data.role === 'tv') { nextIp(); emitRetea(); }
    if (typeof ack === 'function') ack(netInfo());
  });

  socket.on('disconnect', () => {
    if (socket.data.role === 'casti') {
      castiSockets.delete(socket.id);
      if (castiSockets.size === 0 && game.round && game.round.mode === 'FREDONEAZĂ' && game.round.casti === 'hub') {
        game.round.casti = 'local';
        game.round.castiPlaying = false;
      }
      broadcast();
    }
    if (socket.data.pid) game.setOnline(socket.data.pid, -1);
  });
});

// Trimite fiecărui TV informațiile de rețea potrivite (local = IP Wi-Fi, online = adresa publică)
function emitRetea() {
  for (const s of io.sockets.sockets.values()) if (s.data.role === 'tv') s.emit('retea', netInfoFor(s.request));
}

// ------------------------------------------------------------ pornire cu port de rezervă
function listen(port, triesLeft) {
  server.once('error', (e) => {
    if (e.code === 'EADDRINUSE' && triesLeft > 0) { console.log('Portul ' + port + ' e ocupat, încerc ' + (port + 1) + '...'); listen(port + 1, triesLeft - 1); }
    else { console.error('Nu pot porni serverul:', e.message); process.exit(1); }
  });
  server.listen(port, '0.0.0.0');
}

server.once('listening', () => {
  PORT = server.address().port;
  const ips = candidati();
  const alesAcum = bestIp();
  const line = '='.repeat(66);
  console.log(line);
  console.log('  ADICĂ! ' + VERSIUNE + ' – Arena distracției („Amuză-te, nu fi pufi!”)');
  console.log(line);
  console.log('  TV (deschide în browserul televizorului):   ' + tvUrl());
  console.log('  Telefoane (sau scanează codul QR de pe TV): ' + phoneUrl());
  console.log('  Hub Căști (Samsung S8 / audio dedicat):     ' + castiUrl());
  console.log('  Pe acest PC:                                http://localhost:' + PORT + '/');
  if (MANUAL_IP) console.log('  Adresa a fost aleasă manual (HOST_IP / --ip): ' + MANUAL_IP);
  console.log('  Adrese găsite în rețea (► = cea din codul QR):');
  for (const x of ips) console.log('   ' + (x.address === alesAcum ? '► ' : '  ') + 'http://' + x.address + ':' + PORT + '/joc   (' + x.name + (x.kind && x.kind !== x.name ? ', ' + x.kind : '') + ')');
  if (ips.length > 1) console.log('  Dacă un telefon nu se conectează: pe TV, în lobby, apasă tasta N sau „altă adresă”.');
  if (!ips.length) console.log('  ATENȚIE: nu am găsit o rețea Wi-Fi/LAN. Telefoanele nu se vor putea conecta.');
  console.log('  Oprește jocul cu Ctrl+C sau închizând fereastra.');
  console.log(line);
  const actualizeazaNume = () => numeRetea.refresh().then(ch => { if (ch) emitRetea(); });
  actualizeazaNume();
  setInterval(actualizeazaNume, 20000).unref();
  if (process.env.ADICA_OPEN === '1') {
    const url = 'http://localhost:' + PORT + '/';
    const cmd = process.platform === 'win32' ? 'start "" "' + url + '"' : process.platform === 'darwin' ? 'open "' + url + '"' : 'xdg-open "' + url + '" >/dev/null 2>&1';
    require('child_process').exec(cmd, () => {});
  }
});

listen(+process.env.PORT || 3000, 10);

function shutdown() { try { store.flush(); } catch (e) {} process.exit(0); }
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
module.exports = { server, game };
