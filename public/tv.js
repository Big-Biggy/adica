/* ADICĂ! v1 – ecranul TV */
(function () {
  'use strict';
  var U = window.ADICAU, esc = U.esc;
  var $ = function (id) { return document.getElementById(id); };
  var BOARD = null, ST = null, disp = {}, drawRound = -1, strokes = [];
  var BOARD_SCALE = 0.8;

  function fit() {
    var s = Math.min(window.innerWidth / 1920, window.innerHeight / 1080);
    var st = $('stage');
    st.style.transform = 'translate(' + Math.round((window.innerWidth - 1920 * s) / 2) + 'px,' + Math.round((window.innerHeight - 1080 * s) / 2) + 'px) scale(' + s + ')';
  }
  window.addEventListener('resize', fit); fit();

  var socket = io({ transports: ['websocket', 'polling'] });
  socket.on('connect', function () {
    $('conn').style.display = 'none';
    socket.emit('hello', { role: 'tv' }, function (r) {
      if (r && r.retea) setRetea(r.retea);
      else if (r && r.phoneUrl) setUrls(r.phoneUrl, r.castiUrl);
    });
  });
  socket.on('retea', function (n) { setRetea(n); });
  socket.on('disconnect', function () { $('conn').style.display = 'block'; $('conn').textContent = 'Conexiune pierdută. Reîncerc…'; });
  socket.on('state', function (st) { ST = st; render(); });
  socket.on('ev', function (e) { onEvent(e.name, e.data); });
  socket.on('draw:stroke', function (s) { if (!ST || !ST.round) return; strokes.push(s); paint(s); });
  socket.on('draw:clear', function () { strokes = []; clearCanvas(); });
  socket.on('draw:aspect', function (d) { if (d && d.a) setAspect(d.a); });

  function setUrls(pUrl, cUrl) {
    $('phone-url').textContent = String(pUrl || '').replace(/^https?:\/\//, '');
    $('casti-url').textContent = String(cUrl || '').replace(/^https?:\/\//, '');
    $('qr').src = '/qr.svg?t=' + Date.now();
    $('qr-casti').src = '/qr-casti.svg?t=' + Date.now();
  }

  var RETEA = null;
  function setRetea(n) {
    if (!n) return;
    RETEA = n;
    $('phone-url').textContent = String(n.phoneUrl || '').replace(/^https?:\/\//, '');
    $('casti-url').textContent = String(n.castiUrl || '').replace(/^https?:\/\//, '');
    // Online (domeniu public, fără adrese locale): codurile QR vin mereu din /qr.svg și /qr-casti.svg
    if (n.online || !n.candidati || n.candidati.length === 0) {
      $('qr').src = '/qr.svg?t=' + Date.now();
      $('qr-casti').src = '/qr-casti.svg?t=' + Date.now();
      $('wifi-box').innerHTML = 'Joc online · Scanează QR sau deschide linkul de oriunde';
      $('wifi-box').style.display = 'block';
      $('ip-alt').style.display = 'none';
      return;
    }
    $('qr').src = '/qr/' + encodeURIComponent(n.ip) + '.svg?t=' + Date.now();
    $('qr-casti').src = '/qr-casti/' + encodeURIComponent(n.ip) + '.svg?t=' + Date.now();
    var nume = '';
    for (var k = 0; k < n.candidati.length; k++) if (n.candidati[k].address === n.ip) nume = n.candidati[k].retea || '';
    $('wifi-name').textContent = nume;
    $('wifi-box').style.display = nume ? 'block' : 'none';
    var alte = [];
    for (var i = 0; i < n.candidati.length; i++) if (n.candidati[i].address !== n.ip) alte.push(n.candidati[i].address + ':' + n.port + '/joc');
    $('ip-alt').style.display = n.candidati.length > 1 ? 'block' : 'none';
    $('ip-alt-list').textContent = alte.length ? 'alte adrese: ' + alte.join(' · ') : '';
  }
  function nextIp() { if (RETEA && RETEA.candidati && RETEA.candidati.length > 1) socket.emit('retea:next'); }
  $('ip-next').onclick = function () { nextIp(); this.blur(); };
  document.addEventListener('keydown', function (e) {
    if ((e.key === 'n' || e.key === 'N') && !e.ctrlKey && !e.altKey && !e.metaKey && $('lobby').className.indexOf(' on') >= 0) nextIp();
  });

  var xhr = new XMLHttpRequest();
  xhr.open('GET', '/config/tabla.json');
  xhr.onload = function () { BOARD = JSON.parse(xhr.responseText); placeHeader(); render(); };
  xhr.send();

  function placeHeader() {
    ['scor', 'tura', 'timp'].forEach(function (k) {
      var p = BOARD.tabela[k].patch, el = $('hv-' + k);
      el.style.left = Math.round(p[0] * BOARD_SCALE) + 'px';
      el.style.top = Math.round(p[1] * BOARD_SCALE) + 'px';
      el.style.width = Math.round((p[2] - p[0]) * BOARD_SCALE) + 'px';
      el.style.height = Math.round((p[3] - p[1]) * BOARD_SCALE) + 'px';
    });
  }

  function hubPillHtml(hub) {
    if (hub && hub.connected) {
      return '<span class="hub-pill ok">🎧 Hub Căști conectat' + (hub.ready ? ' (Audio activ)' : '') + '</span>';
    }
    return '<span class="hub-pill off">📱 Fără hub căști — audio pe telefon</span>';
  }

  function render() {
    if (!ST || !BOARD) return;
    var lobby = ST.phase === 'lobby';
    $('lobby').className = 'screen' + (lobby ? ' on' : '');
    $('arena').className = 'screen' + (lobby ? '' : ' on');
    if (lobby) { renderLobby(); hidePopup(); return; }
    renderHeader(); renderTokens(); renderStrip(); renderSide(); renderDraw(); renderPopup();
  }

  function renderLobby() {
    var ps = ST.players;
    $('lobby-count').textContent = ps.length + (ps.length === 1 ? ' jucător' : ' jucători');
    var adm = U.playerById(ST, ST.adminId);
    var bn = ST.adminNick || 'Biggy';
    $('lobby-hub-status').outerHTML = hubPillHtml(ST.castiHub).replace('class="hub-pill', 'id="lobby-hub-status" class="hub-pill');
    $('lobby-hint').textContent = !adm
      ? 'Scanați codul QR! ' + bn + ' (admin) intră cu porecla lui, face echipele și pornește jocul.'
      : (!ST.biggyPresent ? bn + ' s-a deconectat. Așteptăm reconectarea adminului.'
      : (ST.teams.length ? (ST.teamError ? bn + ' face echipele… (' + ST.teamError + ')' : 'Echipele sunt gata! ' + bn + ' pornește jocul de pe telefon.')
      : bn + ' (admin) formează echipele de pe telefon.'));
    var h = '';
    function chip(p, color) {
      return '<span class="lp' + (p.online ? '' : ' off') + '">' + U.coin(color || '#6b6478', U.initial(p), 38) + esc(p.nick) + (p.admin ? '<span class="adm">ADMIN</span>' : '') + '</span>';
    }
    ST.teams.forEach(function (t) {
      var mem = t.members.map(function (id) { return U.playerById(ST, id); }).filter(Boolean);
      h += '<span class="lp-team" style="--tc:' + t.culoare + '"><span class="tn">' + esc(t.nume.replace('Echipa ', '').toUpperCase()) + '</span>' +
        (mem.length ? mem.map(function (p) { return chip(p, t.culoare); }).join('') : '<i style="color:#aaa">goală</i>') + '</span>';
    });
    ps.filter(function (p) { return !p.teamId; }).forEach(function (p) { h += chip(p); });
    $('lobby-players').innerHTML = h || '<span style="font-size:24px;color:#bbb;font-family:var(--f-ui)">Încă nu a intrat nimeni. Scanați codul QR!</span>';
  }

  function fitText(el, maxPx, minPx) {
    var inner = el.firstChild, s = maxPx; el.style.fontSize = s + 'px';
    if (!inner || !inner.getBoundingClientRect) return;
    var scale = el.getBoundingClientRect().width / el.offsetWidth || 1;
    while (s > minPx && inner.getBoundingClientRect().width / scale > el.clientWidth - 8) { s -= 2; el.style.fontSize = s + 'px'; }
  }

  function renderHeader() {
    var sc = $('hv-scor'), tu = $('hv-tura'), ti = $('hv-timp');
    [sc, tu, ti].forEach(function (e) { e.className = 'hdr-val on'; });
    var order = ST.order.length ? ST.order : ST.teams.map(function (t) { return t.id; });
    sc.innerHTML = '<span>' + order.map(function (id) { var t = U.teamById(ST, id); return '<span style="color:' + t.culoare + '">' + t.puncte + '</span>'; }).join('<span class="sep">:</span>') + '</span>';
    fitText(sc, order.length <= 2 ? 44 : 32, 16);
    tu.innerHTML = '<span>' + (ST.roundNo < 10 ? '0' : '') + Math.max(ST.roundNo, 0) + '</span>';
    fitText(tu, 44, 20);
    var r = ST.round, t = ST.timp;
    if (r && ST.phase === 'play') t = r.timeLeft;
    ti.innerHTML = '<span>' + t + ' SEC</span>';
    if (r && ST.phase === 'play' && t <= 10) ti.className += ' alarm';
    else if (r && ST.phase === 'play' && t <= 20) ti.className += ' warn';
    fitText(ti, 40, 18);
  }

  function sqPos(n) { var s = BOARD.patratele[Math.max(0, Math.min(48, n))]; return { x: s.x, y: s.y }; }
  var tokEls = {}, stepping = null, glowEls = {};
  function renderTokens() {
    var wrap = $('tokens');
    var order = ST.order.length ? ST.order : ST.teams.map(function (t) { return t.id; });
    ST.teams.forEach(function (t) {
      if (disp[t.id] == null) disp[t.id] = t.pos;
      if (!tokEls[t.id]) { var d = document.createElement('div'); d.className = 'tok'; wrap.appendChild(d); tokEls[t.id] = d; }
    });
    Object.keys(tokEls).forEach(function (id) { if (!U.teamById(ST, id)) { wrap.removeChild(tokEls[id]); delete tokEls[id]; delete disp[id]; } });
    stepTokens(order);
  }
  function stepTokens(order) {
    var moving = false;
    ST.teams.forEach(function (t) { if (disp[t.id] !== t.pos) moving = true; });
    layoutTokens(order);
    if (moving && !stepping) {
      stepping = setTimeout(function () {
        stepping = null;
        ST.teams.forEach(function (t) {
          if (disp[t.id] < t.pos) { disp[t.id]++; hop(t.id); }
          else if (disp[t.id] > t.pos) { disp[t.id]--; hop(t.id); }
        });
        stepTokens(ST.order.length ? ST.order : ST.teams.map(function (t) { return t.id; }));
      }, 360);
    }
  }
  function hop(id) { var e = tokEls[id]; if (!e) return; e.className = e.className.replace(' hop', ''); void e.offsetWidth; e.className += ' hop'; }
  function layoutGlows() {
    var wrap = $('glows');
    Object.keys(glowEls).forEach(function (id) { if (!U.teamById(ST, id)) { wrap.removeChild(glowEls[id]); delete glowEls[id]; } });
    ST.teams.forEach(function (t) {
      var d = glowEls[t.id];
      if (!d) { d = document.createElement('div'); d.className = 'sqglow'; wrap.appendChild(d); glowEls[t.id] = d; }
      var n = disp[t.id], sq = BOARD.patratele[Math.max(0, Math.min(48, n))];
      if (!n || !sq || !sq.cutie) { d.style.display = 'none'; return; }
      var c = sq.cutie;
      d.style.display = 'block';
      d.style.left = c[0] + 'px'; d.style.top = c[1] + 'px'; d.style.width = (c[2] - c[0]) + 'px'; d.style.height = (c[3] - c[1]) + 'px';
      d.style.setProperty('--tc', t.culoare);
    });
  }
  function layoutTokens(order) {
    layoutGlows();
    var atStart = order.filter(function (id) { return disp[id] === 0; });
    var slots = [[-64, -21], [0, -21], [64, -21], [-64, 25], [0, 25], [64, 25]];
    var counts = {};
    order.forEach(function (id) {
      var t = U.teamById(ST, id); if (!t) return;
      var e = tokEls[id], p = sqPos(disp[id]), small = false, x = p.x, y = p.y, size = 74;
      if (disp[id] === 0) { var k = atStart.indexOf(id), sl = slots[k % 6]; x += sl[0]; y += sl[1]; size = 46; small = true; }
      else { var key = disp[id]; counts[key] = (counts[key] || 0) + 1; if (counts[key] > 1) { x += 34 * (counts[key] - 1); y -= 10; } }
      var active = ST.activeTeam === id && ['turn', 'choose', 'casti', 'countdown', 'play'].indexOf(ST.phase) >= 0;
      e.style.left = x + 'px'; e.style.top = y + 'px';
      var hopping = e.className.indexOf(' hop') >= 0;
      e.className = 'tok' + (small ? ' small' : '') + (active ? ' active' : '') + (hopping ? ' hop' : '');
      e.style.zIndex = active ? 9 : 5;
      var html = U.coin(t.culoare, U.teamCoinLabel(ST, t), size) + '<span class="tname" style="--tc:' + t.culoare + '">' + esc(t.nume.replace('Echipa ', '').toUpperCase()) + '</span>';
      if (e._h !== html) { e.innerHTML = html; e._h = html; }
    });
  }

  function renderStrip() {
    var el = $('strip'), r = ST.round;
    if (!r || ST.phase === 'order') {
      el.innerHTML = '<div class="st-mid"><div class="st-big">ORDINEA ECHIPELOR</div><div class="st-sub">Pregătiți-vă — începe distracția în ADICĂ!</div></div>';
      return;
    }
    var t = U.teamById(ST, r.teamId);
    var head = '<div class="st-team" style="--tc:' + t.culoare + '">' + U.coin(t.culoare, U.teamCoinLabel(ST, t), 82) +
      '<div><div class="t1">' + esc(t.nume.toUpperCase()) + '</div><div class="t2">Joacă: ' + esc(r.performerNick) + '</div></div></div>';
    var sqCls = r.alegeTu ? 'blue' : r.toti ? 'red' : (r.squareColor === 'ALB' ? 'white' : '');
    var sqLbl = r.square === 0 ? 'START' : r.square;
    var chip = '<div class="sq-chip ' + sqCls + '">' + sqLbl + '<small>' + esc(r.squareType) + '</small></div>';

    var mid = '';
    if (ST.phase === 'turn') {
      mid = '<div class="st-big">' + (r.alegeTu ? 'ALEGE TU!' : r.toti ? 'TOȚI JOACĂ!' : 'TRAGE CARTONAȘUL!') + '</div>' +
        '<div class="st-sub">' + esc(r.performerNick) + ' apasă pe telefon pentru a începe runda.</div>';
    } else if (ST.phase === 'choose') {
      mid = '<div class="st-big">ALEGE TU CATEGORIA!</div><div class="st-sub">' + esc(r.performerNick) + ' alege între MIMEAZĂ, DESENEAZĂ, EXPLICĂ sau FREDONEAZĂ…</div>';
    } else if (ST.phase === 'casti') {
      mid = '<div class="st-big">' + U.modeBadge('FREDONEAZĂ') + '</div><div class="st-sub">' + esc(r.performerNick) + ' pregătește căștile…</div>';
    } else if (ST.phase === 'countdown') {
      mid = '<div class="st-big">' + (r.toti ? 'TOȚI JOACĂ! · ' : '') + U.modeBadge(r.mode) + '</div><div class="st-sub">Începem imediat…</div>';
    } else if (ST.phase === 'play') {
      var sub = r.claim ? ('🗣️ ' + esc(r.claim.nick) + ' răspunde! Se validează…')
        : (r.toti ? 'TOȚI JOACĂ! Prima echipă care ghicește ia punctul!' : (U.MODES[r.mode] ? U.MODES[r.mode].sub : ''));
      mid = '<div class="st-big">' + (r.toti ? '<span style="color:#ff5454">TOȚI JOACĂ!</span> ' : '') + U.modeBadge(r.mode) + '</div><div class="st-sub">' + sub + '</div>';
    } else if (ST.phase === 'result') {
      var out = r.outcome || {};
      var msg = out.guesserTeam ? ('✔ Punct pentru ' + esc((U.teamById(ST, out.guesserTeam) || {}).nume || '') + '!') : (out.msg || 'Nu a ghicit nimeni runda asta.');
      mid = '<div class="st-big">' + msg + '</div><div class="st-sub">' + (r.card ? 'Indiciu: ' + esc(r.card.titlu ? r.card.titlu + ' – ' + r.card.artist : r.card.text) : '') + '</div>';
    } else if (ST.phase === 'win') {
      var w = U.teamById(ST, ST.winner);
      mid = '<div class="st-big">🏆 ' + esc(w ? w.nume.toUpperCase() : 'VICTORIE') + ' A CÂȘTIGAT!</div><div class="st-sub">Felicitări tuturor!</div>';
    }
    el.innerHTML = head + '<div class="st-mid">' + mid + '</div>' + chip;
  }

  function renderSide() {
    $('side-hub').innerHTML = hubPillHtml(ST.castiHub);
    $('toti-banner').className = (ST.round && ST.round.toti && ['turn', 'casti', 'countdown', 'play'].indexOf(ST.phase) >= 0) ? 'on' : '';
    var ts = ST.teams.slice().sort(function (a, b) { return b.pos - a.pos || b.puncte - a.puncte; });
    $('side-teams').innerHTML = ts.map(function (t) {
      return '<div class="st-row' + (ST.activeTeam === t.id ? ' act' : '') + '">' +
        U.coin(t.culoare, U.teamCoinLabel(ST, t), 40) +
        '<div class="nm" style="color:' + t.culoare + '">' + esc(t.nume.replace('Echipa ', '')) + '<small>' + t.puncte + ' pct</small></div>' +
        '<div class="pos">' + (t.pos === 0 ? 'START' : t.pos >= 48 ? 'FIN' : '#' + t.pos) + '</div></div>';
    }).join('');
    var topP = ST.players.filter(function (p) { return p.puncte > 0; }).sort(function (a, b) { return b.puncte - a.puncte; }).slice(0, 5);
    $('side-top').innerHTML = '<h4>TOP JUCĂTORI</h4>' + (topP.length
      ? topP.map(function (p) { return '<div class="top-line"><span>' + esc(p.nick) + '</span><b>' + p.puncte + ' pct</b></div>'; }).join('')
      : '<div style="color:#b8add8;font-size:14px">Punctele apar pe măsură ce ghiciți!</div>');
  }

  /* ---------- desen live ---------- */
  function clearCanvas() { var c = $('dp-canvas'), ctx = c.getContext('2d'); ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, c.width, c.height); }
  function setAspect(a) {
    var c = $('dp-canvas');
    c.width = a >= 1 ? 1000 : Math.round(1000 * a);
    c.height = a >= 1 ? Math.round(1000 / a) : 1000;
    clearCanvas();
    strokes.forEach(paint);
  }
  function paint(s) { var c = $('dp-canvas'); U.drawStroke(c.getContext('2d'), s, c.width, c.height); }
  function renderDraw() {
    var r = ST.round;
    var show = !!(r && ST.phase === 'play' && r.mode === 'DESENEAZĂ');
    $('draw-panel').className = show ? 'on' : '';
    if (!show) return;
    $('dp-who').textContent = r.performerNick;
    if (drawRound !== r.n) {
      drawRound = r.n; strokes = []; setAspect(r.drawAspect || 1);
      socket.emit('draw:sync', {}, function (d) { if (d && d.n === r.n) { strokes = d.strokes || []; setAspect(d.a || 1); } });
    }
  }

  /* ---------- popups ---------- */
  function hidePopup() { $('popup').className = ''; $('popup').innerHTML = ''; }
  function renderPopup() {
    var p = $('popup'), r = ST.round;
    if (ST.phase === 'order') {
      var list = ST.order.map(function (id, i) { var t = U.teamById(ST, id); return '<span style="color:' + t.culoare + '">' + (i + 1) + '. ' + esc(t.nume) + '</span>'; }).join(' &nbsp;→&nbsp; ');
      p.className = 'on';
      p.innerHTML = '<div class="pop-card"><h2>ORDINEA DE START</h2><p>' + list + '</p></div>';
    } else if (ST.phase === 'countdown' && r) {
      p.className = 'on';
      p.innerHTML = '<div class="pop-card">' + (r.toti ? '<p style="color:#ff5454;font-size:38px">🔥 TOȚI JOACĂ! 🔥</p>' : '') +
        '<div>' + U.modeBadge(r.mode) + '</div><div class="cd-num">' + r.countdown + '</div></div>';
    } else if (ST.phase === 'win') {
      var w = U.teamById(ST, ST.winner);
      p.className = 'on';
      p.innerHTML = '<div class="pop-card"><h2>🏆 VICTORIE! 🏆</h2><p style="font-size:48px;color:' + (w ? w.culoare : '#ffd60a') + '">' + esc(w ? w.nume.toUpperCase() : '') + '</p><p>Amuză-te, nu fi pufi! Felicitări tuturor!</p></div>';
    } else {
      hidePopup();
    }
  }

  function addToast(txt) {
    var d = document.createElement('div'); d.className = 'tv-toast'; d.textContent = txt;
    $('toasts').appendChild(d);
    setTimeout(function () { if (d.parentNode) d.parentNode.removeChild(d); }, 4500);
  }
  function onEvent(name, d) {
    if (name === 'toti-joaca') addToast('🔥 TOȚI JOACĂ! Categoria: ' + d.mode);
    if (name === 'mod-ales') addToast('👉 ' + d.nick + ' a ales ' + d.mode);
    if (name === 'insigna') addToast(d.insigna.emoji + ' ' + d.nick + ': ' + d.insigna.nume);
  }
})();
