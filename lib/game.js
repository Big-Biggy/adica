'use strict';
// ADICĂ! v1 – logica jocului (server-autoritar, 100% Tip A, pentru toată familia).
const crypto = require('crypto');
const INSIGNE = require('./insigne');
const MESAJE = require('./mesaje');

const FINISH = 48;
const TIMP_RUNDA = 60;
const NUMARATOARE = 3;
const RESET_DUPA_VICTORIE = 45; // secunde
const CATEGORII = ['MIMEAZĂ', 'DESENEAZĂ', 'EXPLICĂ', 'FREDONEAZĂ'];
const CULORI = [
  { id: 'rosu', nume: 'Roșie', hex: '#e8261f' },
  { id: 'galben', nume: 'Galbenă', hex: '#ffd400' },
  { id: 'albastru', nume: 'Albastră', hex: '#1f6bff' },
  { id: 'mov', nume: 'Mov', hex: '#9b30ff' },
  { id: 'portocaliu', nume: 'Portocalie', hex: '#f27a00' },
  { id: 'verde', nume: 'Verde', hex: '#18b24a' }
];
const ADMIN_NICK = 'Biggy';

function pinHash(pin, salt) { return crypto.createHash('sha256').update(salt + ':' + pin).digest('hex'); }
function rid() { return crypto.randomBytes(6).toString('hex'); }
function shuffle(a, rnd) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
function cardKey(c) { return c.serie + '#' + c.nr; }
function emptyStats() {
  return {
    puncte: 0, ghiciri: 0, ghiciriExplica: 0, runde: 0, rundePerformer: 0,
    perf: { 'MIMEAZĂ': 0, 'DESENEAZĂ': 0, 'EXPLICĂ': 0, 'FREDONEAZĂ': 0 },
    totiPrimul: 0, ghicitDeCoechipieri: 0, note: {}, insigne: []
  };
}

class Game {
  constructor(opts) {
    this.board = opts.board;
    this.cards = opts.cards;
    this.store = opts.store;
    this.rnd = opts.random || Math.random;
    this.timeScale = opts.timeScale || 1;
    this.onChange = () => {};
    this.onEvent = () => {};
    this.onCastiCmd = () => {};
    this.getCastiHub = () => ({ connected: false, ready: false, count: 0, playing: false });
    this.players = new Map();
    this.adminId = null;
    this.teams = [];
    this.options = {};
    this._resetGameState();
    this.phase = 'lobby';
  }

  // ---------------------------------------------------------------- utilitare
  _resetGameState() {
    this.order = [];
    this.turnIdx = -1;
    this.roundNo = 0;
    this.round = null;
    this.lastRound = null;
    this.winner = null;
    this.used = new Set();
    this.log = [];
    this.gameStartedAt = null;
    this._clearTimer();
    this.onCastiCmd('stop', {});
    for (const p of this.players.values()) p.stats = emptyStats();
    for (const t of this.teams) { t.pos = 0; t.perfIdx = Math.floor(this.rnd() * Math.max(1, t.members.length)); t.puncte = 0; }
  }
  _clearTimer() { if (this._timer) clearInterval(this._timer); this._timer = null; if (this._timeout) clearTimeout(this._timeout); this._timeout = null; }
  _changed() { this.onChange(); }
  err(msg) { const e = new Error(msg); e.userMessage = msg; throw e; }
  team(id) { return this.teams.find(t => t.id === id); }
  teamOf(pid) { const p = this.players.get(pid); return p && p.teamId ? this.team(p.teamId) : null; }
  activeTeam() { return this.order.length ? this.team(this.order[this.turnIdx]) : null; }
  square(n) { return this.board.patratele[Math.max(0, Math.min(FINISH, n))]; }
  nickOf(pid) { const p = this.players.get(pid); return p ? p.nick : '?'; }
  isAdmin(pid) { return !!pid && pid === this.adminId; }
  _needAdmin(pid) { if (!this.isAdmin(pid)) this.err('Doar adminul (' + ADMIN_NICK + ') poate face asta.'); }

  // ---------------------------------------------------------------- jucători
  join({ nick, pin, sym }) {
    nick = String(nick || '').replace(/\s+/g, ' ').trim().slice(0, 16);
    pin = String(pin || '').trim();
    sym = Array.from(String(sym || '').trim()).slice(0, 2).join('');
    if (nick.length < 2) this.err('Porecla trebuie să aibă cel puțin 2 litere.');
    if (!/^\d{4}$/.test(pin)) this.err('PIN-ul trebuie să aibă exact 4 cifre.');

    const key = nick.toLowerCase();
    for (const p of this.players.values()) {
      if (p.nick.toLowerCase() === key) {
        if (pinHash(pin, p.salt) !== p.pinHash) this.err('Porecla e deja luată (sau PIN greșit).');
        if (sym) p.sym = sym;
        return p;
      }
    }
    if (this.phase !== 'lobby' && this.phase !== 'win') {
      // Permite reconectarea jucătorilor noi în lobby sau chiar în timpul jocului (fără echipă, adminul îi poate asigna)
    }
    const isBiggy = key === ADMIN_NICK.toLowerCase();
    const salt = crypto.randomBytes(8).toString('hex');
    const p = {
      id: rid(), nick: isBiggy ? ADMIN_NICK : nick, sym, salt, pinHash: pinHash(pin, salt),
      teamId: null, online: 0, joinedAt: Date.now(), stats: emptyStats()
    };
    this.players.set(p.id, p);
    if (isBiggy) this.adminId = p.id;
    this._changed();
    return p;
  }
  setOnline(pid, delta) {
    const p = this.players.get(pid); if (!p) return;
    p.online = Math.max(0, p.online + delta);
    this._changed();
  }
  removePlayer(pid, targetId) {
    this._needAdmin(pid);
    if (targetId === this.adminId) this.err('Nu poți scoate adminul.');
    const p = this.players.get(targetId); if (!p) return;
    this.players.delete(targetId);
    this._syncMembers();
    this.onEvent('kick', { playerId: targetId });
    this._changed();
  }

  // ---------------------------------------------------------------- echipe
  setTeamCount(pid, n) {
    this._needAdmin(pid);
    if (this.phase !== 'lobby') this.err('Echipele se fac în lobby.');
    n = Math.max(2, Math.min(6, parseInt(n, 10) || 2));
    const old = this.teams;
    this.teams = [];
    for (let i = 0; i < n; i++) {
      const c = CULORI[i];
      const prev = old[i];
      this.teams.push({
        id: c.id, nume: 'Echipa ' + c.nume, culoare: c.hex,
        members: prev ? prev.members.slice() : [], pos: 0, perfIdx: 0, puncte: 0
      });
    }
    const validIds = new Set(this.teams.map(t => t.id));
    for (const p of this.players.values()) if (p.teamId && !validIds.has(p.teamId)) p.teamId = null;
    this._syncMembers();
    this._changed();
  }
  assign(pid, targetId, teamId) {
    this._needAdmin(pid);
    const p = this.players.get(targetId); if (!p) this.err('Jucător inexistent.');
    if (teamId && !this.team(teamId)) this.err('Echipă inexistentă.');
    p.teamId = teamId || null;
    this._syncMembers();
    this._changed();
  }
  shuffleTeams(pid) {
    this._needAdmin(pid);
    if (this.phase !== 'lobby') this.err('Amestecarea se face în lobby.');
    if (this.teams.length < 2) this.setTeamCount(pid, 2);
    const list = shuffle([...this.players.values()], this.rnd);
    list.forEach((p, i) => { p.teamId = this.teams[i % this.teams.length].id; });
    this._syncMembers();
    this._changed();
  }
  _syncMembers() {
    for (const t of this.teams) {
      const keep = t.members.filter(id => { const p = this.players.get(id); return p && p.teamId === t.id; });
      for (const p of this.players.values()) if (p.teamId === t.id && !keep.includes(p.id)) keep.push(p.id);
      t.members = keep;
    }
  }
  validateTeams() {
    if (this.teams.length < 2 || this.teams.length > 6) return 'Sunt necesare între 2 și 6 echipe.';
    for (const t of this.teams) {
      if (t.members.length < 1) return t.nume + ' nu are niciun jucător. Minimum 1.';
      if (t.members.length > 5) return t.nume + ' are prea mulți jucători. Maximum 5.';
    }
    return null;
  }

  // ---------------------------------------------------------------- start joc
  biggyPresent() { const b = this.adminId && this.players.get(this.adminId); return !!(b && b.online > 0); }
  start(pid) {
    if (!this.adminId || !this.players.get(this.adminId)) this.err('Jocul pornește cu ' + ADMIN_NICK + ' (admin).');
    this._needAdmin(pid);
    if (!this.biggyPresent()) this.err('Jocul nu poate porni fără ' + ADMIN_NICK + ' conectat.');
    if (this.phase !== 'lobby') this.err('Jocul e deja pornit.');
    this._syncMembers();
    const e = this.validateTeams(); if (e) this.err(e);
    this._resetGameState();
    this.gameStartedAt = Date.now();
    this.order = shuffle(this.teams.map(t => t.id), this.rnd);
    this.turnIdx = -1;
    this.phase = 'order';
    this.onEvent('ordine', { order: this.order });
    this._changed();
    this._timeout = setTimeout(() => { if (this.phase === 'order') this.nextTurn(); }, 8000 / this.timeScale);
  }
  skipOrder(pid) { if (this.phase === 'order' && (this.players.get(pid)?.teamId || this.isAdmin(pid))) { this._clearTimer(); this.nextTurn(); } }

  _saveRoundRatings(r) {
    if (!r || !r.key || r._noteSalvate) return;
    r._noteSalvate = true;
    const v = Object.values(r.ratings);
    const c = this.store.statistici.cartonase[r.key];
    if (v.length && c) { c.notaSuma += v.reduce((a, b) => a + b, 0); c.notaNr += v.length; this.store.save('statistici.json'); }
  }

  nextTurn() {
    this._clearTimer();
    this.onCastiCmd('stop', {});
    this._saveRoundRatings(this.round);
    if (!this.order.length) return;
    if (this.round) this.lastRound = this.round;
    this.turnIdx = (this.turnIdx + 1) % this.order.length;
    const t = this.activeTeam();
    let perf = null;
    for (let k = 0; k < t.members.length; k++) {
      const id = t.members[(t.perfIdx + k) % t.members.length];
      const p = this.players.get(id);
      if (p && p.online > 0) { perf = id; t.perfIdx = (t.perfIdx + k + 1) % t.members.length; break; }
    }
    if (!perf) { perf = t.members[t.perfIdx % t.members.length]; t.perfIdx = (t.perfIdx + 1) % t.members.length; }
    this.roundNo++;
    const sq = this.square(t.pos);
    const cat = sq.categorie || sq.iconita || null;
    const isAlege = cat === 'ALEGE TU';
    const isToti = cat === 'TOȚI JOACĂ';
    this.round = {
      n: this.roundNo,
      teamId: t.id,
      performerId: perf,
      square: t.pos,
      squareColor: sq.culoare,
      squareType: cat || 'START',
      alegeTu: isAlege,
      toti: isToti,
      forcedMode: (!isAlege && !isToti && CATEGORII.includes(cat)) ? cat : null,
      drawAspect: 1,
      card: null,
      key: null,
      tip: 'A',
      mode: null,
      casti: null,        // 'hub' | 'local' | 'fara' | null
      castiPlaying: false,
      timeLeft: TIMP_RUNDA,
      countdown: 0,
      claim: null,
      locked: [],
      strokes: [],
      outcome: null,
      ratings: {},
      startedAt: Date.now()
    };
    this.phase = 'turn';
    this._changed();
  }

  upcoming() {
    if (!this.order.length) return null;
    const t = this.team(this.order[(this.turnIdx + 1) % this.order.length]);
    if (!t) return null;
    return { teamId: t.id, performerId: t.members.length ? t.members[t.perfIdx % t.members.length] : null };
  }

  // ---------------------------------------------------------------- tragerea cartonașului (Tip A ONLY)
  _pickCard(mode) {
    const service = new Set(this.store.service.map(s => s.key));
    const ok = c => c.tip === 'A' && c.mod === mode && !service.has(cardKey(c));
    let pool = this.cards.filter(c => ok(c) && !this.used.has(cardKey(c)));
    if (!pool.length) {
      const all = this.cards.filter(ok); if (!all.length) return null;
      all.forEach(c => this.used.delete(cardKey(c))); pool = all;
    }
    return pool[Math.floor(this.rnd() * pool.length)];
  }

  _startWithCard(mode) {
    const r = this.round;
    const card = this._pickCard(mode);
    if (!card) this.err('Nu mai sunt cartonașe disponibile pentru ' + mode + '.');
    this.used.add(cardKey(card));
    r.card = card;
    r.key = cardKey(card);
    r.tip = 'A';
    r.mode = mode;

    if (r.toti) {
      this.onEvent('toti-joaca', { mode, nick: this.nickOf(r.performerId) });
    }

    if (mode === 'FREDONEAZĂ') {
      const hub = this.getCastiHub();
      r.casti = hub.connected ? 'hub' : 'local';
      r.castiPlaying = false;
      this.phase = 'casti';
      if (hub.connected && card.youtubeId) {
        this.onCastiCmd('load', {
          videoId: card.youtubeId,
          startSeconds: card.startSeconds || 0,
          artist: card.artist || '',
          titlu: card.titlu || '',
          roundNo: r.n
        });
      }
      this._changed();
    } else {
      this._countdown();
    }
  }

  draw(pid) {
    const r = this.round;
    if (this.phase !== 'turn' || !r) this.err('Nu e momentul să tragi un cartonaș.');
    if (pid !== r.performerId && !this.isAdmin(pid)) this.err('Doar jucătorul activ trage cartonașul.');

    // ALEGE TU: deschide selectorul de 4 categorii pe telefonul jucătorului activ
    if (r.alegeTu) {
      this.phase = 'choose';
      this._changed();
      return;
    }
    // TOȚI JOACĂ: categoria se trage ALEATORIU de către server
    if (r.toti) {
      const randomCat = CATEGORII[Math.floor(this.rnd() * CATEGORII.length)];
      this._startWithCard(randomCat);
      return;
    }
    // Pătrățică normală sau START (0 -> categorie aleatorie)
    const mode = r.forcedMode || CATEGORII[Math.floor(this.rnd() * CATEGORII.length)];
    this._startWithCard(mode);
  }

  choose(pid, mode) {
    const r = this.round;
    if (this.phase !== 'choose' || !r) this.err('Nu e momentul alegerii.');
    if (pid !== r.performerId && !this.isAdmin(pid)) this.err('Doar jucătorul activ alege categoria.');
    if (!CATEGORII.includes(mode)) this.err('Categorie necunoscută.');
    this.onEvent('mod-ales', { mode, nick: this.nickOf(r.performerId) });
    this._startWithCard(mode);
  }

  // ---------------------------------------------------------------- FREDONEAZĂ & Hub /casti
  castiMode(pid, mode) {
    const r = this.round;
    if (!r || r.mode !== 'FREDONEAZĂ') this.err('Nu e rundă FREDONEAZĂ.');
    if (pid !== r.performerId && !this.isAdmin(pid)) this.err('Doar jucătorul activ poate schimba sursa audio.');
    if (!['hub', 'local', 'fara'].includes(mode)) this.err('Mod căști necunoscut.');
    if (mode === 'fara') {
      r.casti = 'fara';
      r.castiPlaying = false;
      this.onCastiCmd('stop', {});
      if (this.phase === 'casti') this._countdown();
      else this._changed();
      return;
    }
    if (mode === 'local') {
      r.casti = 'local';
      r.castiPlaying = false;
      this.onCastiCmd('stop', {});
      this._changed();
      return;
    }
    if (mode === 'hub') {
      const hub = this.getCastiHub();
      if (!hub.connected) this.err('Hub-ul de căști (/casti) nu este conectat.');
      r.casti = 'hub';
      if (r.card && r.card.youtubeId) {
        this.onCastiCmd('load', {
          videoId: r.card.youtubeId,
          startSeconds: r.card.startSeconds || 0,
          artist: r.card.artist || '',
          titlu: r.card.titlu || '',
          roundNo: r.n
        });
      }
      this._changed();
    }
  }

  castiStart(pid) {
    const r = this.round;
    if (this.phase !== 'casti' || !r || r.mode !== 'FREDONEAZĂ') this.err('Nu e momentul pornirii audio.');
    if (pid !== r.performerId && !this.isAdmin(pid)) this.err('Doar jucătorul activ pornește runda.');
    if (r.casti === 'hub') {
      const hub = this.getCastiHub();
      if (hub.connected && r.card && r.card.youtubeId) {
        r.castiPlaying = true;
        this.onCastiCmd('play', {
          videoId: r.card.youtubeId,
          startSeconds: r.card.startSeconds || 0,
          artist: r.card.artist || '',
          titlu: r.card.titlu || '',
          roundNo: r.n
        });
      } else {
        r.casti = 'local';
      }
    }
    this._play();
  }

  castiControl(pid, cmd) {
    const r = this.round;
    if (!r || r.mode !== 'FREDONEAZĂ' || (this.phase !== 'play' && this.phase !== 'casti')) this.err('Nu e rundă FREDONEAZĂ activă.');
    if (pid !== r.performerId && !this.isAdmin(pid)) this.err('Doar jucătorul activ controlează redarea.');
    if (!['play', 'pause', 'restart', 'stop'].includes(cmd)) this.err('Comandă audio necunoscută.');
    const hub = this.getCastiHub();
    if (!hub.connected) this.err('Hub-ul /casti nu este conectat.');
    const payload = r.card ? {
      videoId: r.card.youtubeId,
      startSeconds: r.card.startSeconds || 0,
      artist: r.card.artist || '',
      titlu: r.card.titlu || '',
      roundNo: r.n
    } : {};
    r.castiPlaying = (cmd === 'play' || cmd === 'restart');
    this.onCastiCmd(cmd, payload);
    this._changed();
  }

  _countdown() {
    const r = this.round; this.phase = 'countdown'; r.countdown = NUMARATOARE; this._changed();
    this._timer = setInterval(() => {
      r.countdown--;
      if (r.countdown <= 0) { this._clearTimer(); this._play(); } else this._changed();
    }, 1000 / this.timeScale);
  }

  _play() {
    const r = this.round; this.phase = 'play'; r.timeLeft = TIMP_RUNDA; r.playStartedAt = Date.now(); this._changed();
    this._timer = setInterval(() => {
      if (this.phase !== 'play') return;
      if (r.claim) return;
      r.timeLeft--;
      if (r.timeLeft <= 0) { this._clearTimer(); this._finishNoGuess('timp'); } else this._changed();
    }, 1000 / this.timeScale);
  }

  // ---------------------------------------------------------------- desen live
  stroke(pid, s) {
    const r = this.round;
    if (!r || this.phase !== 'play' || r.mode !== 'DESENEAZĂ' || pid !== r.performerId) return false;
    if (r.strokes.length > 4000) return false;
    r.strokes.push(s); return true;
  }
  setDrawAspect(pid, a) {
    const r = this.round;
    if (!r || r.mode !== 'DESENEAZĂ' || pid !== r.performerId) return false;
    a = +a; if (!(a >= 0.3 && a <= 3)) return false;
    r.drawAspect = Math.round(a * 1000) / 1000; this._changed(); return true;
  }
  clearDrawing(pid) {
    const r = this.round;
    if (!r || pid !== r.performerId) return false;
    r.strokes = []; return true;
  }

  // ---------------------------------------------------------------- ghicire, validare și acordare punct (TOȚI JOACĂ & normal)
  soloRound(r) {
    if (!r || r.toti) return false;
    const t = this.team(r.teamId);
    return !!t && t.members.filter(id => id !== r.performerId).length === 0;
  }

  claim(pid, via) {
    const r = this.round;
    if (this.phase !== 'play' || !r) this.err('Runda nu e în desfășurare.');
    if (r.claim) this.err('Altcineva răspunde acum. Așteaptă validarea.');
    if (pid === r.performerId) this.err('Tu joci cartonașul, nu poți ghici.');
    const p = this.players.get(pid); if (!p || !p.teamId) this.err('Doar jucătorii din echipe pot răspunde.');
    if (r.toti) {
      if (r.locked.includes(pid)) this.err('Ai răspuns greșit runda asta. Lasă-i pe ceilalți.');
    } else if (p.teamId !== r.teamId && !this.soloRound(r)) {
      this.err('Nu e cartonașul echipei tale. Așteaptă TOȚI JOACĂ.');
    }
    r.claim = { playerId: pid, via: via === 'toti' ? 'toti' : 'ghicit', yes: [pid], no: [], at: Date.now() };
    if (r.toti) p.stats.totiPrimul++;
    if (r.mode === 'FREDONEAZĂ' && r.casti === 'hub') {
      r.castiPlaying = false;
      this.onCastiCmd('pause', {});
    }
    this.onEvent('claim', { nick: p.nick, toti: r.toti });
    this._changed();
  }

  cancelClaim(pid) {
    const r = this.round; if (!r || !r.claim || r.claim.playerId !== pid) return;
    this._rejectClaim();
  }

  vote(pid, ok) {
    const r = this.round;
    if (this.phase !== 'play' || !r || !r.claim) this.err('Nu e nimic de validat acum.');
    const c = r.claim;
    if (pid === c.playerId) this.err('Votul tău e deja „Corect”.');
    if (!this.players.get(pid)) this.err('Intră întâi în joc.');
    if (c.yes.includes(pid) || c.no.includes(pid)) this.err('Ai votat deja.');
    if (ok) c.yes.push(pid); else c.no.push(pid);
    if (c.yes.length >= 2) return this._validate();
    if (!ok && (c.no.length >= 2 || pid === r.performerId)) return this._rejectClaim();
    this._changed();
  }

  // Acordare directă a punctului (în special pe TOȚI JOACĂ: Echipa 1, Echipa 2, ..., sau Nimeni)
  award(pid, winnerTeamId) {
    const r = this.round;
    if (this.phase !== 'play' || !r) this.err('Runda nu e în desfășurare.');
    if (pid !== r.performerId && !this.isAdmin(pid)) this.err('Doar jucătorul activ sau adminul poate acorda punctul.');
    this._clearTimer();
    this.onCastiCmd('stop', {});
    r.castiPlaying = false;
    r.claim = null;

    if (!winnerTeamId) {
      return this._finishNoGuess('nimeni');
    }
    const winTeam = this.team(winnerTeamId);
    if (!winTeam) this.err('Echipă inexistentă.');
    if (!r.toti && winnerTeamId !== r.teamId && !this.soloRound(r)) {
      this.err('În runda normală punctul revine echipei active.');
    }

    const perf = this.players.get(r.performerId);
    const active = this.team(r.teamId);
    const moves = [];
    winTeam.puncte += 1;
    this._move(winTeam, 1, moves);
    if (perf) {
      perf.stats.puncte++;
      if (winTeam === active) perf.stats.ghicitDeCoechipieri++;
    }
    const type = r.toti ? (winTeam === active ? 'toti-activ' : 'toti-adversar') : 'ghicit';
    r.outcome = { type, guesserId: null, guesserNick: winTeam.nume, guesserTeam: winTeam.id, moves, awardedBy: pid };
    this._recordStats(true);
    this._checkBadges();
    this._checkWinOrResult();
  }

  _rejectClaim() {
    const r = this.round, c = r.claim; if (!c) return;
    if (r.toti && !r.locked.includes(c.playerId)) r.locked.push(c.playerId);
    r.claim = null;
    if (r.mode === 'FREDONEAZĂ' && r.casti === 'hub') {
      r.castiPlaying = true;
      this.onCastiCmd('play', r.card ? { videoId: r.card.youtubeId, startSeconds: r.card.startSeconds || 0, roundNo: r.n } : {});
    }
    this.onEvent('gresit', { nick: this.nickOf(c.playerId), toti: r.toti });
    if (r.toti) {
      const left = [...this.players.values()].filter(p => p.teamId && p.id !== r.performerId && !r.locked.includes(p.id));
      if (!left.length) { this._clearTimer(); return this._finishNoGuess('toti-gresit'); }
    }
    this._changed();
  }

  _validate() {
    const r = this.round, c = r.claim;
    this._clearTimer();
    this.onCastiCmd('stop', {});
    r.castiPlaying = false;
    const guesser = this.players.get(c.playerId), perf = this.players.get(r.performerId);
    const active = this.team(r.teamId), gTeam = this.team(guesser.teamId);
    guesser.stats.ghiciri++; guesser.stats.puncte++;
    if (r.mode === 'EXPLICĂ') guesser.stats.ghiciriExplica++;
    if (perf) { perf.stats.puncte++; if (gTeam === active) perf.stats.ghicitDeCoechipieri++; }

    const moves = [];
    let type = 'ghicit';
    if (r.toti) {
      // Pe TOȚI JOACĂ, echipa care ghicește prima câștigă punctul și avansează pionul!
      gTeam.puncte += 1;
      this._move(gTeam, 1, moves);
      type = gTeam === active ? 'toti-activ' : 'toti-adversar';
    } else if (gTeam !== active && this.soloRound(r)) {
      active.puncte += 1; gTeam.puncte += 1;
      this._move(active, 1, moves);
      this._move(gTeam, 1, moves);
      type = 'ghicit-adversar';
    } else {
      active.puncte += 1;
      this._move(active, 1, moves);
    }
    r.outcome = { type, guesserId: guesser.id, guesserNick: guesser.nick, guesserTeam: gTeam.id, moves, validatedBy: c.yes.slice() };
    r.claim = null;
    this._recordStats(true);
    this._checkBadges();
    this._checkWinOrResult();
  }

  giveUp(pid) {
    const r = this.round;
    if ((this.phase !== 'play' && this.phase !== 'casti' && this.phase !== 'choose') || !r) this.err('Nu e o rundă în desfășurare.');
    if (pid !== r.performerId && !this.isAdmin(pid)) this.err('Doar jucătorul activ sau adminul poate încheia runda.');
    this._clearTimer();
    this._finishNoGuess('abandon');
  }

  _finishNoGuess(reason) {
    const r = this.round;
    this.onCastiCmd('stop', {});
    r.castiPlaying = false;
    r.claim = null;
    const msg = MESAJE[Math.floor(this.rnd() * MESAJE.length)];
    r.outcome = { type: reason, msg, moves: [] };
    this._recordStats(false);
    this._checkWinOrResult();
  }

  _move(team, steps, moves) {
    const from = team.pos;
    team.pos = Math.min(FINISH, Math.max(0, team.pos + steps));
    moves.push({ teamId: team.id, from, to: team.pos, delta: team.pos - from });
  }

  _recordStats(guessed) {
    const r = this.round;
    if (!r || !r.mode) return;
    const perf = this.players.get(r.performerId);
    for (const p of this.players.values()) if (p.teamId) p.stats.runde++;
    if (perf) { perf.stats.rundePerformer++; if (guessed) perf.stats.perf[r.mode] = (perf.stats.perf[r.mode] || 0) + 1; }
    const st = this.store.statistici;
    st.totalRunde++;
    if (guessed) st.totalGhicite++;
    st.moduri[r.mode] = (st.moduri[r.mode] || 0) + 1;
    if (r.key) {
      const c = (st.cartonase[r.key] = st.cartonase[r.key] || { mod: r.mode, text: (r.card && r.card.text) || '', jucat: 0, ghicit: 0, notaSuma: 0, notaNr: 0 });
      c.jucat++; if (guessed) c.ghicit++;
    }
    this.log.push({ n: r.n, team: r.teamId, mode: r.mode, toti: r.toti, guessed, outcome: r.outcome && r.outcome.type });
    this.store.save('statistici.json');
  }

  _checkBadges() {
    for (const p of this.players.values()) {
      for (const b of INSIGNE) {
        if (!p.stats.insigne.includes(b.id) && b.check(p.stats)) {
          p.stats.insigne.push(b.id);
          this.onEvent('insigna', { nick: p.nick, insigna: { id: b.id, emoji: b.emoji, nume: b.nume, desc: b.desc } });
        }
      }
    }
  }

  _checkWinOrResult() {
    const win = this.teams.find(t => t.pos >= FINISH);
    if (win) {
      this.winner = win.id;
      this.phase = 'win';
      this.store.statistici.jocuri.unshift({ sfarsit: new Date().toISOString(), castigator: win.nume, runde: this.roundNo });
      this.store.statistici.jocuri = this.store.statistici.jocuri.slice(0, 50);
      this.store.save('statistici.json');
      this.onEvent('victorie', { teamId: win.id, nume: win.nume });
      this._changed();
      this._timeout = setTimeout(() => { if (this.phase === 'win') this.newGame(this.adminId); }, (RESET_DUPA_VICTORIE * 1000) / this.timeScale);
      return;
    }
    this.phase = 'result';
    this._changed();
  }

  next(pid) {
    if (this.phase !== 'result') this.err('Nu e momentul rundei următoare.');
    const up = this.upcoming();
    const ok = this.isAdmin(pid) || (this.round && pid === this.round.performerId) || (up && pid === up.performerId);
    if (!ok) this.err('Doar jucătorul activ, următorul sau adminul trece la runda următoare.');
    this.nextTurn();
  }

  newGame(pid) {
    if (pid && !this.isAdmin(pid)) this._needAdmin(pid);
    this._resetGameState();
    this.phase = 'lobby';
    this._changed();
  }

  // ---------------------------------------------------------------- note, rapoarte, feedback, opțiuni
  rate(pid, nota) {
    const r = this.round;
    if (!r || !r.key || (this.phase !== 'result' && this.phase !== 'win')) this.err('Poți da notă la finalul rundei.');
    nota = Math.max(1, Math.min(5, parseInt(nota, 10) || 0));
    if (!nota) this.err('Notă invalidă.');
    r.ratings[pid] = nota;
    this._changed();
  }
  report(pid, motiv) {
    const r = this.round;
    if (!r || !r.card) this.err('Nu există un cartonaș activ.');
    this.store.rapoarte.unshift({
      at: new Date().toISOString(), de: this.nickOf(pid), key: r.key,
      mod: r.card.mod, text: r.card.text, motiv: String(motiv || '').trim().slice(0, 200)
    });
    this.store.rapoarte = this.store.rapoarte.slice(0, 300);
    this.store.save('rapoarte.json');
    this._changed();
    return { id: r.key };
  }
  feedback(pid, text) {
    text = String(text || '').trim().slice(0, 400);
    if (!text) this.err('Scrie un mesaj înainte să trimiți.');
    this.store.feedback.unshift({ at: new Date().toISOString(), de: this.nickOf(pid), text });
    this.store.feedback = this.store.feedback.slice(0, 200);
    this.store.save('feedback.json');
    this._changed();
  }
  setService(pid, key, on) {
    this._needAdmin(pid);
    if (on) {
      if (!this.store.service.some(s => s.key === key)) {
        const c = this.cards.find(x => cardKey(x) === key);
        this.store.service.push({ key, mod: c ? c.mod : '', text: c ? c.text : '', at: new Date().toISOString() });
      }
    } else {
      this.store.service = this.store.service.filter(s => s.key !== key);
    }
    this.store.save('service.json');
    this._changed();
  }
  setOption(pid, k, v) {
    this._needAdmin(pid);
    this.options[k] = v;
    this._changed();
  }

  // ---------------------------------------------------------------- proiecție stare (TV vs telefon)
  publicPlayer(p) {
    return { id: p.id, nick: p.nick, sym: p.sym, teamId: p.teamId, online: p.online > 0, admin: p.id === this.adminId, puncte: p.stats.puncte, insigne: p.stats.insigne };
  }
  view(pid) {
    const me = pid ? this.players.get(pid) : null;
    const r = this.round;
    const isPerf = !!(r && me && me.id === r.performerId);
    const reveal = !!(r && (this.phase === 'result' || this.phase === 'win'));
    const hub = this.getCastiHub();

    let roundView = null;
    if (r) {
      roundView = {
        n: r.n,
        teamId: r.teamId,
        performerId: r.performerId,
        performerNick: this.nickOf(r.performerId),
        square: r.square,
        squareColor: r.squareColor,
        squareType: r.squareType,
        alegeTu: r.alegeTu,
        toti: r.toti,
        forcedMode: r.forcedMode,
        mode: r.mode,
        casti: r.casti,
        castiPlaying: r.castiPlaying,
        timeLeft: r.timeLeft,
        countdown: r.countdown,
        drawAspect: r.drawAspect,
        solo: this.soloRound(r),
        locked: r.locked.slice(),
        outcome: r.outcome,
        myRating: me ? (r.ratings[me.id] || 0) : 0,
        claim: r.claim ? {
          playerId: r.claim.playerId,
          nick: this.nickOf(r.claim.playerId),
          via: r.claim.via,
          yes: r.claim.yes.map(id => this.nickOf(id)),
          no: r.claim.no.map(id => this.nickOf(id)),
          yesIds: r.claim.yes.slice(),
          noIds: r.claim.no.slice()
        } : null,
        card: (r.card && (isPerf || reveal)) ? {
          nr: r.card.nr,
          tip: 'A',
          mod: r.card.mod,
          text: r.card.text,
          artist: r.card.artist || '',
          titlu: r.card.titlu || '',
          youtubeId: r.card.youtubeId || '',
          youtube: r.card.youtubeId || '',
          startSeconds: r.card.startSeconds || 0,
          youtubeStart: r.card.startSeconds || 0
        } : null
      };
    }

    const v = {
      phase: this.phase,
      adminId: this.adminId,
      adminNick: ADMIN_NICK,
      biggyPresent: this.biggyPresent(),
      teamError: this.validateTeams(),
      players: [...this.players.values()].map(p => this.publicPlayer(p)),
      teams: this.teams.map(t => ({ id: t.id, nume: t.nume, culoare: t.culoare, members: t.members.slice(), pos: t.pos, puncte: t.puncte })),
      order: this.order.slice(),
      activeTeam: this.activeTeam() ? this.activeTeam().id : null,
      roundNo: this.roundNo,
      timp: TIMP_RUNDA,
      round: roundView,
      upcoming: this.upcoming(),
      winner: this.winner,
      castiHub: hub,
      options: this.options
    };
    if (me) {
      v.me = Object.assign(this.publicPlayer(me), { stats: me.stats, isAdmin: me.id === this.adminId, isPerformer: isPerf });
      if (me.id === this.adminId) v.admin = this.adminView();
    }
    return v;
  }

  adminView() {
    const st = this.store.statistici;
    const cards = Object.entries(st.cartonase).map(([k, c]) => Object.assign({ key: k }, c));
    const rated = cards.filter(c => c.notaNr > 0).map(c => Object.assign(c, { medie: +(c.notaSuma / c.notaNr).toFixed(2) }));
    const byKey = {};
    for (const r of this.store.rapoarte) {
      (byKey[r.key] = byKey[r.key] || { key: r.key, text: r.text, mod: r.mod, nr: 0, motive: [] });
      byKey[r.key].nr++;
      byKey[r.key].motive.push(r.de + ': ' + (r.motiv || '(fără motiv)'));
    }
    return {
      rapoarte: Object.values(byKey).map(x => Object.assign(x, { inService: this.store.service.some(s => s.key === x.key) })),
      service: this.store.service,
      feedback: this.store.feedback.slice(0, 100),
      statistici: {
        jocuri: st.jocuri.length, totalRunde: st.totalRunde, totalGhicite: st.totalGhicite, moduri: st.moduri,
        ultimeleJocuri: st.jocuri.slice(0, 5),
        celeMaiApreciate: rated.sort((a, b) => b.medie - a.medie).slice(0, 5),
        jocCurent: { runde: this.roundNo, istoric: this.log.slice(-15).reverse().map(l => Object.assign({}, l, { team: (this.team(l.team) || {}).nume })) }
      },
      totalCartonase: this.cards.length,
      folositeInJoc: this.used.size
    };
  }
}

Game.CULORI = CULORI;
Game.CATEGORII = CATEGORII;
Game.ADMIN_NICK = ADMIN_NICK;
Game.pinHash = pinHash;
Game.FINISH = FINISH;
Game.cardKey = cardKey;
module.exports = Game;
