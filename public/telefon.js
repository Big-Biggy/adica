/* ADICĂ! v1 – aplicația de pe telefon (/joc) */
(function () {
  'use strict';
  const U = window.ADICAU, esc = U.esc;
  const $ = (s) => document.querySelector(s);
  const LS = {
    get: (k) => { try { return JSON.parse(localStorage.getItem('adica_' + k)); } catch (e) { return null; } },
    set: (k, v) => localStorage.setItem('adica_' + k, JSON.stringify(v)),
    del: (k) => localStorage.removeItem('adica_' + k)
  };
  const SYMS = ['😀', '🎉', '⭐', '🦁', '🐼', '🦊', '🐸', '🦄', '🎸', '🎨', '🎤', '🎭', '🍕', '🍦', '🚀', '🌈', '👑', '⚡', '🎈', '🏆', '🐶', '🐱', '🌻', '🎵'];
  const COLORS = ['#111111', '#e8261f', '#1f6bff', '#18b24a', '#f27a00', '#9b30ff', '#ffd60a', '#795548'];

  let ST = null, ME = null, tab = 'joc';
  let ui = { sym: '😀', joinErr: '', drawHiddenN: -1, dovCard: false };
  let lastKey = '';

  const socket = io({ transports: ['websocket', 'polling'] });
  socket.on('connect', () => {
    $('#offline').style.display = 'none';
    socket.emit('hello', { role: 'phone' });
    const cred = LS.get('cred');
    if (cred) socket.emit('join', cred, (r) => { if (!r || !r.ok) { ui.joinErr = (r && r.error) || ''; LS.del('cred'); } render(true); });
  });
  socket.on('disconnect', () => { $('#offline').style.display = 'block'; });
  socket.on('state', (st) => { ST = st; ME = st.me || null; render(); });
  socket.on('kicked', () => { LS.del('cred'); ME = null; toast('Adminul te-a scos din joc.', true); render(true); });
  socket.on('ev', (e) => onEvent(e.name, e.data));
  socket.on('draw:stroke', (s) => { if (liveCanvas) U.drawStroke(liveCanvas.getContext('2d'), s, liveCanvas.width, liveCanvas.height); liveStrokes.push(s); });
  socket.on('draw:clear', () => { liveStrokes = []; if (liveCanvas) clearC(liveCanvas); });
  socket.on('draw:aspect', (d) => { if (ST && ST.round && d && d.a) { ST.round.drawAspect = d.a; if (!ME || !ME.isPerformer) render(true); } });

  function act(type, data) {
    return new Promise((res) => socket.emit('act', Object.assign({ type }, data || {}), (r) => {
      if (!r || !r.ok) toast((r && r.error) || 'Eroare', true);
      res(r || {});
    }));
  }
  function toast(msg, isErr) {
    const d = document.createElement('div'); d.textContent = msg; if (isErr) d.className = 'e';
    $('#toast').appendChild(d); setTimeout(() => d.remove(), isErr ? 3500 : 2600);
  }
  function onEvent(name, d) {
    if (!ME) return;
    if (name === 'insigna') toast(d.insigna.emoji + ' ' + d.nick + ': ' + d.insigna.nume);
    if (name === 'toti-joaca') toast('🔥 TOȚI JOACĂ! Categoria: ' + d.mode);
    if (name === 'mod-ales') toast('👉 ' + d.nick + ' a ales ' + d.mode);
    if (name === 'gresit') toast('❌ ' + d.nick + ' a greșit!');
  }

  function team(id) { return ST && U.teamById(ST, id); }
  function player(id) { return ST && U.playerById(ST, id); }
  function myTeam() { return ME && ME.teamId ? team(ME.teamId) : null; }

  function render(force) {
    let key = '', html = '';
    if (!ME) {
      key = 'join:' + ui.joinErr + ':' + ui.sym;
      html = viewJoin();
      $('#top').className = ''; $('#tabs').className = '';
    } else {
      renderTop();
      renderTabs();
      if (tab === 'scor') { key = 'scor:' + JSON.stringify(ST.teams) + ':' + ST.roundNo; html = viewScor(); }
      else if (tab === 'profil') { key = 'profil:' + ME.puncte + ':' + ME.insigne.length; html = viewProfil(); }
      else if (tab === 'admin' && ME.isAdmin) { key = 'admin:' + ST.phase + ':' + ST.players.length + ':' + JSON.stringify(ST.teams); html = viewAdmin(); }
      else { const j = viewJoc(); key = 'joc:' + j.key; html = j.html; }
    }
    if (force || key !== lastKey) {
      lastKey = key;
      $('#main').innerHTML = html;
      const slot = document.getElementById('liveslot');
      if (slot && ST && ST.round && ST.round.mode === 'DESENEAZĂ') mountLive(slot);
    }
    updateTimers();
    syncDrawOverlay();
    ytSync();
  }

  function renderTop() {
    const t = myTeam();
    const top = $('#top'); top.className = 'on';
    top.innerHTML = '<div class="top-brand">' + U.brandLogo() + '</div>' +
      '<div class="top-me">' + U.coin(t ? t.culoare : '#6b6478', U.initial(ME), 34) + '<span>' + esc(ME.nick) + '</span></div>';
  }
  function renderTabs() {
    const el = $('#tabs'); el.className = 'on';
    const items = [['joc', '🎮 Joc'], ['scor', '📊 Scor'], ['profil', '👤 Profil']];
    if (ME && ME.isAdmin) items.push(['admin', '⚙️ Admin']);
    el.innerHTML = items.map(([id, lbl]) => '<button type="button" data-tab="' + id + '" class="' + (tab === id ? 'on' : '') + '">' + lbl + '</button>').join('');
  }

  function viewJoin() {
    return '<div class="join-hero"><img src="/img/coperta-portret.png" alt="ADICĂ! – Arena distracției"></div>' +
      '<div class="panel"><h2>INTRĂ ÎN ARENĂ!</h2><p class="muted">Joc pentru toată familia · „Amuză-te, nu fi pufi!”</p>' +
      (ui.joinErr ? '<div class="err-box">' + esc(ui.joinErr) + '</div>' : '') +
      '<div class="field"><label>Porecla ta (pentru admin: Biggy)</label><input id="nick" maxlength="16" placeholder="ex. Andrei, Maria, Biggy" autocomplete="off"></div>' +
      '<div class="field"><label>PIN de 4 cifre (ca să revii oricând)</label><input id="pin" maxlength="4" inputmode="numeric" placeholder="ex. 1234"></div>' +
      '<div class="field"><label>Alege simbolul tău</label><div class="syms">' + SYMS.map(s => '<button type="button" data-act="sym" data-v="' + s + '" class="' + (ui.sym === s ? 'on' : '') + '">' + s + '</button>').join('') + '</div></div>' +
      '<button type="button" class="btn" data-act="join">INTRĂ ÎN JOC!</button></div>';
  }

  function hubStatusLine() {
    const hub = ST && ST.castiHub;
    if (hub && hub.connected) return '<div class="hub-pill ok">🎧 Hub Căști conectat' + (hub.ready ? ' (Audio activ)' : ' — apasă pe S8 Activează audio') + '</div>';
    return '<div class="hub-pill off">📱 Fără hub căști — audio pe telefon</div>';
  }

  function viewJoc() {
    if (!ST) return { key: 'wait', html: '<div class="panel center"><p>Se încarcă…</p></div>' };
    const r = ST.round, amPerf = !!(ME && ME.isPerformer);

    if (ST.phase === 'lobby') {
      const t = myTeam();
      const canStart = ME.isAdmin && !ST.teamError && ST.teams.length >= 2;
      return {
        key: 'lobby:' + (t ? t.id : '') + ':' + ST.players.length + ':' + (ST.castiHub && ST.castiHub.connected) + ':' + canStart,
        html: '<div class="panel center"><h2>EȘTI ÎN LOBBY!</h2>' +
          (t ? '<p>Faci parte din <b style="color:' + t.culoare + '">' + esc(t.nume) + '</b>.</p>' : '<p class="muted">Așteptăm ca <b>Biggy</b> să formeze echipele…</p>') +
          '<div style="margin:10px 0">' + hubStatusLine() + '</div>' +
          '<p class="muted">' + ST.players.length + ' jucători conectați acum.</p>' +
          (ME.isAdmin ? '<div style="margin-top:12px">' + (canStart ? '<button class="btn green" data-act="start">▶ PORNEȘTE JOCUL!</button>' : '<button class="btn blue small" data-tab="admin">⚙️ Configurează echipele</button>') + '</div>' : '') +
          '</div>'
      };
    }

    if (ST.phase === 'order') {
      const list = ST.order.map((id, i) => { const t = team(id); return '<div style="font-size:20px;font-weight:800;color:' + t.culoare + '">' + (i + 1) + '. ' + esc(t.nume) + '</div>'; }).join('');
      return {
        key: 'order:' + ST.order.join(','),
        html: '<div class="panel center"><h2>ORDINEA ECHIPELOR</h2>' + list +
          '<div style="margin-top:14px"><button class="btn" data-act="skipOrder">ÎNCEPE ACUM!</button></div></div>'
      };
    }

    if (ST.phase === 'turn' && r) {
      const t = team(r.teamId);
      const sqText = r.alegeTu ? '🔵 ALEGE TU (alegi categoria!)' : r.toti ? '🔴 TOȚI JOACĂ! (categorie aleatorie)' : ('Pătrățica #' + r.square + ' · ' + r.squareType);
      return {
        key: 'turn:' + r.n + ':' + amPerf,
        html: (r.toti ? '<div class="toti-banner">TOȚI JOACĂ!<small>Toate echipele participă în runda asta!</small></div>' : '') +
          '<div class="panel center"><h3>Rândul: <span style="color:' + t.culoare + '">' + esc(t.nume) + '</span></h3>' +
          '<p style="font-size:18px;font-weight:800">Joacă: ' + esc(r.performerNick) + '</p>' +
          '<p class="muted">' + esc(sqText) + '</p>' +
          ((amPerf || ME.isAdmin) ? '<div style="margin-top:14px"><button class="btn" data-act="draw">' + (r.alegeTu ? '🎯 ALEGE CATEGORIA' : '🃏 TRAGE CARTONAȘUL!') + '</button></div>' : '<p class="muted" style="margin-top:12px">Așteptăm ca ' + esc(r.performerNick) + ' să tragă cartonașul…</p>') +
          '</div>'
      };
    }

    if (ST.phase === 'choose' && r) {
      const cats = [
        ['MIMEAZĂ', '#e8261f', '/cards/assets/icon-mimeaza.png'],
        ['DESENEAZĂ', '#1f6bff', '/cards/assets/icon-deseneaza.png'],
        ['EXPLICĂ', '#f27a00', '/cards/assets/icon-explica.png'],
        ['FREDONEAZĂ', '#9b30ff', '/cards/assets/icon-fredoneaza.png']
      ];
      return {
        key: 'choose:' + r.n + ':' + amPerf,
        html: '<div class="panel center"><h2>🔵 ALEGE TU!</h2>' +
          ((amPerf || ME.isAdmin)
            ? '<p class="muted">Alege una dintre cele 4 categorii pentru cartonașul tău:</p><div class="cat-grid">' +
              cats.map(([m, col, ic]) => '<button type="button" class="cat-btn" style="background:' + col + '" data-act="choose" data-mode="' + m + '"><img src="' + ic + '" alt="">' + m + '</button>').join('') + '</div>'
            : '<p>' + esc(r.performerNick) + ' alege categoria…</p>') +
          '</div>'
      };
    }

    if (ST.phase === 'casti' && r) {
      const hubConnected = !!(ST.castiHub && ST.castiHub.connected);
      const useHub = hubConnected && r.casti === 'hub';
      return {
        key: 'casti:' + r.n + ':' + amPerf + ':' + r.casti + ':' + hubConnected + ':' + (ST.castiHub && ST.castiHub.ready),
        html: (r.toti ? '<div class="toti-banner">TOȚI JOACĂ! · FREDONEAZĂ<small>Toate echipele ghicesc melodia!</small></div>' : '') +
          ((amPerf || ME.isAdmin)
            ? window.ADICACard.renderCardHtml(r.card) +
              '<div class="panel center">' + hubStatusLine() +
              (useHub
                ? '<div class="hub-controls" style="margin-top:10px"><button class="btn green" data-act="castiStart">▶ PORNEȘTE PE CĂȘTI<small>Redă pe Hub Căști (/casti) & pornește cronometrul</small></button>' +
                  '<button class="btn dark small" data-act="castiMode" data-mode="local">📱 Redă pe telefonul meu</button></div>'
                : '<div style="margin-top:10px"><div id="ytslot"></div><div style="margin-top:10px;display:flex;flex-direction:column;gap:8px">' +
                  '<button class="btn green" data-act="castiStart">▶ PORNEȘTE PE TELEFON<small>Redă melodia aici & pornește cronometrul</small></button>' +
                  (hubConnected ? '<button class="btn purple small" data-act="castiMode" data-mode="hub">🎧 Folosește Hub Căști (/casti)</button>' : '') +
                  '</div></div>') +
              '<button class="btn white small" style="margin-top:10px" data-act="castiMode" data-mode="fara">🎤 Fără căști (fredonez din cap)</button></div>'
            : '<div class="panel center"><h3>🎧 FREDONEAZĂ</h3><p>' + esc(r.performerNick) + ' își pregătește căștile…</p><p class="muted">Doar jucătorul activ vede melodia.</p></div>')
      };
    }

    if (ST.phase === 'countdown' && r) {
      return {
        key: 'cd:' + r.n + ':' + r.countdown,
        html: (r.toti ? '<div class="toti-banner">TOȚI JOACĂ!<small>Categoria: ' + esc(r.mode) + '</small></div>' : '') +
          '<div class="panel center"><div>' + U.modeBadge(r.mode) + '</div><div style="font-family:var(--f-title);font-size:110px;color:var(--yellow);text-shadow:5px 5px 0 #0b0a10">' + r.countdown + '</div></div>'
      };
    }

    if (ST.phase === 'play' && r) {
      const hubConnected = !!(ST.castiHub && ST.castiHub.connected);
      const useHub = r.mode === 'FREDONEAZĂ' && hubConnected && r.casti === 'hub';
      const useLocal = r.mode === 'FREDONEAZĂ' && r.casti === 'local';
      let h = (r.toti ? '<div class="toti-banner">TOȚI JOACĂ! · ' + esc(r.mode) + '<small>Prima echipă care ghicește câștigă punctul!</small></div>' : '');
      h += '<div class="timer js-time"></div><div class="tbar"><i class="js-tbar"></i></div>';

      if (amPerf) {
        h += window.ADICACard.renderCardHtml(r.card);
        if (r.mode === 'DESENEAZĂ') {
          h += '<button class="btn blue" data-act="drawOpen">✏️ DESCHIDE PLANȘA DE DESEN</button>';
        }
        if (useHub) {
          h += '<div class="hub-controls">' + hubStatusLine() +
            '<div class="row">' +
            '<button class="btn green small" data-act="castiControl" data-cmd="play">▶ Pornește</button>' +
            '<button class="btn small" data-act="castiControl" data-cmd="pause">⏸ Pauză</button>' +
            '<button class="btn purple small" data-act="castiControl" data-cmd="restart">↺ Refren</button>' +
            '</div>' +
            '<button class="btn dark small" data-act="castiMode" data-mode="local">📱 Redă pe telefonul meu</button></div>';
        } else if (useLocal) {
          h += '<div id="ytslot"></div><div class="row">' +
            '<button class="btn green small" data-act="ytLocalPlay">▶ Redă</button>' +
            '<button class="btn small" data-act="ytLocalPause">⏸ Pauză</button>' +
            '<button class="btn purple small" data-act="ytLocalRestart">↺ Refren</button></div>' +
            (hubConnected ? '<button class="btn dark small" data-act="castiMode" data-mode="hub">🎧 Mută pe Hub Căști (/casti)</button>' : '');
        }
      } else {
        h += '<div class="panel center"><div>' + U.modeBadge(r.mode) + '</div><p style="margin:8px 0 0"><b>' + esc(r.performerNick) + '</b> joacă acum!</p></div>';
        if (r.mode === 'DESENEAZĂ') {
          h += '<div class="live-canvas-wrap" id="liveslot"></div>';
        }
      }

      // Claim / Validation box
      if (r.claim) {
        h += claimHtml(r, amPerf);
      } else if (!amPerf) {
        const canGuess = r.toti ? !r.locked.includes(ME.id) : (ME.teamId === r.teamId || r.solo);
        if (canGuess && ME.teamId) {
          h += '<button class="btn green" data-act="claim" data-via="' + (r.toti ? 'toti' : 'ghicit') + '">' + (r.toti ? '⚡ AM GHICIT! (TOȚI JOACĂ)' : '✔ AM GHICIT!') + '</button>';
        } else if (r.toti && r.locked.includes(ME.id)) {
          h += '<div class="panel center muted">Ai greșit deja runda asta — îi lăsăm pe ceilalți!</div>';
        }
      }

      // Quick award controls for Performer / Admin (especially on TOȚI JOACĂ)
      if ((amPerf || ME.isAdmin) && !r.claim) {
        if (r.toti) {
          h += '<div class="award-box"><div class="lbl">🏆 TOȚI JOACĂ — Cine a ghicit primul?</div><div class="award-grid">' +
            ST.teams.map(t => '<button class="btn small" style="background:' + t.culoare + ';color:#fff;text-shadow:1px 1px 0 #000" data-act="award" data-team="' + t.id + '">' + esc(t.nume) + '</button>').join('') +
            '</div><button class="btn dark small" data-act="award" data-team="">✖ Nimeni (încheie runda)</button></div>';
        } else {
          const at = team(r.teamId);
          h += '<div class="row">' +
            '<button class="btn green small" data-act="award" data-team="' + r.teamId + '">✔ A ghicit ' + esc(at ? at.nume.replace('Echipa ', '') : '') + '!</button>' +
            '<button class="btn red small" data-act="giveUp">✖ Abandon</button></div>';
        }
      }

      return { key: 'play:' + r.n + ':' + amPerf + ':' + r.casti + ':' + hubConnected + ':' + (r.claim ? r.claim.playerId + ':' + r.claim.yes.length + ':' + r.claim.no.length : '0') + ':' + r.locked.length, html: h };
    }

    if (ST.phase === 'result' && r) {
      const out = r.outcome || {};
      const wt = out.guesserTeam ? team(out.guesserTeam) : null;
      const canNext = ME.isAdmin || amPerf || (ST.upcoming && ST.upcoming.performerId === ME.id);
      return {
        key: 'res:' + r.n + ':' + r.myRating + ':' + canNext,
        html: '<div class="panel center"><h2>' + (wt ? '🎉 PUNCT PENTRU ' + esc(wt.nume.toUpperCase()) + '!' : '😅 RUNDA S-A ÎNCHEIAT') + '</h2>' +
          (out.msg ? '<p>' + esc(out.msg) + '</p>' : '') +
          '</div>' +
          window.ADICACard.renderCardHtml(r.card) +
          '<div class="panel center"><p class="muted" style="margin:0 0 6px">Cât de fain a fost cartonașul?</p><div class="stars">' +
          [1, 2, 3, 4, 5].map(n => '<button type="button" data-act="rate" data-n="' + n + '" class="' + (r.myRating >= n ? 'on' : '') + '">⭐</button>').join('') +
          '</div></div>' +
          (canNext ? '<button class="btn green" data-act="next">▶ RUNDA URMĂTOARE</button>' : '<div class="panel center muted">Așteptăm runda următoare…</div>')
      };
    }

    if (ST.phase === 'win') {
      const w = team(ST.winner);
      return {
        key: 'win:' + ST.winner,
        html: '<div class="panel center"><h2>🏆 VICTORIE! 🏆</h2><p style="font-size:24px;font-weight:800;color:' + (w ? w.culoare : '#ffd60a') + '">' + esc(w ? w.nume : '') + ' a ajuns la FINISH!</p>' +
          (ME.isAdmin ? '<button class="btn" data-act="newGame">🔄 JOC NOU (LOBBY)</button>' : '') + '</div>'
      };
    }
    return { key: 'other', html: '' };
  }

  function claimHtml(r, amPerf) {
    const c = r.claim;
    if (c.playerId === ME.id) {
      return '<div class="claim-box"><div class="q">Spune răspunsul cu voce tare! 🗣️</div><div class="muted">Validare: ' + c.yes.length + '/2 „Corect”</div><button class="btn white small" data-act="cancelClaim">Am greșit, retrag</button></div>';
    }
    const voted = c.yesIds.includes(ME.id) || c.noIds.includes(ME.id);
    return '<div class="claim-box"><div class="q">' + esc(c.nick) + ' zice că a ghicit! Corect?</div>' +
      (voted ? '<div class="muted">Ai votat (' + c.yes.length + '/2 „Corect”)</div>' :
        '<div class="row"><button class="btn green small" data-act="vote" data-ok="1">✔ CORECT</button><button class="btn red small" data-act="vote" data-ok="0">✖ GREȘIT</button></div>') +
      '</div>';
  }

  function viewScor() {
    const ts = (ST.teams || []).slice().sort((a, b) => b.pos - a.pos || b.puncte - a.puncte);
    return '<div class="panel"><h3>CLASAMENT ECHIPE</h3>' +
      (ts.length ? ts.map(t => '<div class="team-card" style="--tc:' + t.culoare + '"><div style="display:flex;justify-content:space-between;font-weight:800"><span style="color:' + t.culoare + '">' + esc(t.nume) + '</span><span>Pătr. ' + t.pos + '/48 · ' + t.puncte + ' pct</span></div></div>').join('') : '<p class="muted">Încă nu s-au format echipe.</p>') +
      '</div>' +
      '<div class="panel"><h3>HUB CĂȘTI (/casti)</h3>' + hubStatusLine() + '<p class="muted" style="margin:8px 0 0">Deschide <b>/casti</b> pe telefonul dedicat (Samsung S8) pentru redare automată în căști la FREDONEAZĂ.</p></div>';
  }

  function viewProfil() {
    return '<div class="panel center"><h3>' + esc(ME.nick) + '</h3><p>Puncte în acest joc: <b>' + (ME.puncte || 0) + '</b></p>' +
      '<button class="btn red small" data-act="logout">🚪 Ieși de pe acest telefon</button></div>';
  }

  function viewAdmin() {
    const noTeam = ST.players.filter(p => !p.teamId);
    let h = '<div class="panel"><h3>⚙️ ADMIN (Biggy)</h3>';
    if (ST.phase === 'lobby') {
      h += '<p class="muted">Număr de echipe:</p><div class="row" style="margin-bottom:10px">' +
        [2, 3, 4, 5, 6].map(n => '<button class="btn small ' + (ST.teams.length === n ? '' : 'dark') + '" data-act="teamCount" data-n="' + n + '">' + n + '</button>').join('') +
        '</div><button class="btn blue small" style="margin-bottom:10px" data-act="shuffle">🎲 Amestecă jucătorii în echipe</button>';
      ST.teams.forEach(t => {
        const mem = t.members.map(id => player(id)).filter(Boolean);
        h += '<div class="team-card" style="--tc:' + t.culoare + '"><b style="color:' + t.culoare + '">' + esc(t.nume) + '</b><div class="chip-row">' +
          (mem.length ? mem.map(p => '<span class="pchip">' + esc(p.nick) + ' <button type="button" style="background:none;border:0;color:#ff8a8a;cursor:pointer" data-act="assign" data-p="' + p.id + '" data-t="">✕</button></span>').join('') : '<span class="muted">goală</span>') +
          '</div></div>';
      });
      if (noTeam.length) {
        h += '<div class="panel" style="margin-top:8px"><p class="muted">Fără echipă:</p>' + noTeam.map(p =>
          '<div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:6px"><b>' + esc(p.nick) + '</b><div style="display:flex;gap:4px;flex-wrap:wrap">' +
          ST.teams.map(t => '<button type="button" style="background:' + t.culoare + ';color:#fff;border:2px solid #000;border-radius:8px;padding:3px 7px;font-weight:800;cursor:pointer" data-act="assign" data-p="' + p.id + '" data-t="' + t.id + '">' + esc(t.nume.replace('Echipa ', '')[0]) + '</button>').join('') +
          '</div></div>').join('') + '</div>';
      }
      h += '<div style="margin-top:12px">' + (!ST.teamError && ST.teams.length >= 2
        ? '<button class="btn green" data-act="start">▶ PORNEȘTE JOCUL!</button>'
        : '<div class="err-box">' + esc(ST.teamError || 'Alege numărul de echipe (2–6).') + '</div>') + '</div>';
    } else {
      h += '<p class="muted">Joc în desfășurare (Runda ' + ST.roundNo + ' · 600 cartonașe Tip A).</p>' +
        '<button class="btn red small" data-act="newGameAsk">🔄 Oprește jocul & revino în lobby</button>';
    }
    h += '</div>';
    return h;
  }

  function updateTimers() {
    if (!ST || !ST.round || ST.phase !== 'play') return;
    const t = ST.round.timeLeft, pct = Math.max(0, Math.min(100, (t / ST.timp) * 100));
    document.querySelectorAll('.js-time').forEach(el => { el.textContent = t + 's'; el.classList.toggle('alarm', t <= 10); });
    document.querySelectorAll('.js-tbar').forEach(el => { el.style.width = pct + '%'; });
  }

  /* ---------- desen live (performer + spectatori) ---------- */
  function clearC(c) { const ctx = c.getContext('2d'); ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, c.width, c.height); }
  const draw = { n: -1, canvas: null, color: '#111111', size: 0.012, eraser: false, strokes: [], cur: null, sent: 0, timer: null, aspect: 1 };
  function syncDrawOverlay() {
    const ov = $('#drawov');
    const r = ST && ST.round;
    const show = !!(r && ME && ME.isPerformer && ST.phase === 'play' && r.mode === 'DESENEAZĂ' && ui.drawHiddenN !== r.n);
    if (!show) { ov.style.display = 'none'; return; }
    ov.style.display = 'flex';
    if (draw.n !== r.n) {
      draw.n = r.n; draw.strokes = []; draw.color = '#111111'; draw.eraser = false;
      ov.innerHTML = '<div class="dov-bar"><b style="font-family:var(--f-title);font-size:24px;color:var(--yellow)">🎨 ' + esc(r.card ? r.card.text : '') + '</b>' +
        '<button type="button" class="btn green small" style="width:auto;padding:6px 12px" data-act="drawDone">Gata</button></div>' +
        '<div class="dov-canvas-wrap"><canvas id="dcanvas" width="900" height="900"></canvas></div>' +
        '<div class="dov-tools">' +
        COLORS.map(c => '<button type="button" class="swatch' + (c === draw.color ? ' on' : '') + '" style="background:' + c + '" data-act="dcolor" data-c="' + c + '"></button>').join('') +
        '<button type="button" class="btn dark small" style="width:auto;padding:6px 10px" data-act="deraser">🧽</button>' +
        '<button type="button" class="btn dark small" style="width:auto;padding:6px 10px" data-act="dundo">↩</button>' +
        '<button type="button" class="btn red small" style="width:auto;padding:6px 10px" data-act="dclear">🗑</button></div>';
      draw.canvas = $('#dcanvas');
      clearC(draw.canvas);
      const sz = Math.min(window.innerWidth - 16, window.innerHeight - 150);
      draw.canvas.style.width = sz + 'px'; draw.canvas.style.height = sz + 'px';
      draw.canvas.addEventListener('pointerdown', pDown);
      draw.canvas.addEventListener('pointermove', pMove);
      draw.canvas.addEventListener('pointerup', pUp);
      draw.canvas.addEventListener('pointercancel', pUp);
      socket.emit('draw:aspect', { a: 1 });
    }
  }
  function pt(e) { const b = draw.canvas.getBoundingClientRect(); return [Math.max(0, Math.min(1, (e.clientX - b.left) / b.width)), Math.max(0, Math.min(1, (e.clientY - b.top) / b.height))]; }
  function pDown(e) {
    e.preventDefault(); draw.canvas.setPointerCapture && draw.canvas.setPointerCapture(e.pointerId);
    draw.cur = { id: Math.random().toString(36).slice(2, 9), c: draw.eraser ? '#ffffff' : draw.color, w: draw.eraser ? 0.05 : draw.size, p: [pt(e)] };
    draw.sent = 0; draw.strokes.push(draw.cur);
    U.drawStroke(draw.canvas.getContext('2d'), draw.cur, draw.canvas.width, draw.canvas.height);
    if (!draw.timer) draw.timer = setInterval(flush, 45);
  }
  function pMove(e) {
    if (!draw.cur) return; e.preventDefault();
    const p = pt(e), last = draw.cur.p[draw.cur.p.length - 1];
    draw.cur.p.push(p);
    U.drawStroke(draw.canvas.getContext('2d'), { c: draw.cur.c, w: draw.cur.w, p: [last, p] }, draw.canvas.width, draw.canvas.height);
  }
  function pUp() { if (!draw.cur) return; flush(); draw.cur = null; clearInterval(draw.timer); draw.timer = null; }
  function flush() {
    const s = draw.cur; if (!s || (s.p.length <= draw.sent && draw.sent > 0)) return;
    const chunk = s.p.slice(Math.max(0, draw.sent - 1));
    if (!chunk.length) return;
    socket.emit('draw:stroke', { id: s.id, c: s.c, w: s.w, p: chunk.slice(0, 300) });
    draw.sent = s.p.length;
  }
  function redrawAll() { clearC(draw.canvas); draw.strokes.forEach(s => U.drawStroke(draw.canvas.getContext('2d'), s, draw.canvas.width, draw.canvas.height)); }

  let liveCanvas = null, liveStrokes = [], liveRound = -1;
  function mountLive(slot) {
    const r = ST.round;
    if (!liveCanvas || liveRound !== r.n) {
      liveCanvas = document.createElement('canvas'); liveCanvas.width = 700; liveCanvas.height = 700; clearC(liveCanvas);
      liveRound = r.n; liveStrokes = [];
      socket.emit('draw:sync', {}, (d) => { if (d && d.n === r.n && liveCanvas) { liveStrokes = d.strokes || []; clearC(liveCanvas); liveStrokes.forEach(s => U.drawStroke(liveCanvas.getContext('2d'), s, liveCanvas.width, liveCanvas.height)); } });
    }
    slot.innerHTML = ''; slot.appendChild(liveCanvas);
  }

  /* ---------- YouTube local fallback player (când /casti nu e conectat sau userul alege telefonul) ---------- */
  const YT = { api: false, player: null, vid: null, start: 0, n: -1, ready: false, started: false, pausedByUs: false };
  function ytLoadApi(cb) {
    if (window.YT && window.YT.Player) return cb();
    (window.__ytq = window.__ytq || []).push(cb);
    if (YT.api) return; YT.api = true;
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => { if (prev) try { prev(); } catch (e) {} (window.__ytq || []).splice(0).forEach(f => f()); };
    const s = document.createElement('script'); s.src = 'https://www.youtube.com/iframe_api'; s.async = true; document.head.appendChild(s);
  }
  function ytEnsure(card, n) {
    if (YT.n === n && YT.vid === card.youtubeId) return;
    ytDestroy();
    YT.n = n; YT.vid = card.youtubeId; YT.start = card.startSeconds | 0; YT.ready = false; YT.started = false; YT.pausedByUs = false;
    const wrap = $('#ytwrap'); wrap.innerHTML = '<div id="ytplayer"></div>'; wrap.style.display = 'block';
    ytLoadApi(() => {
      if (YT.n !== n || !document.getElementById('ytplayer')) return;
      YT.player = new window.YT.Player('ytplayer', {
        width: '100%', height: '100%', videoId: YT.vid,
        playerVars: { playsinline: 1, rel: 0, modestbranding: 1, controls: 0, fs: 0, disablekb: 1, origin: location.origin, start: YT.start },
        events: { onReady: (e) => { if (YT.n !== n) return; YT.ready = true; try { e.target.cueVideoById({ videoId: YT.vid, startSeconds: YT.start }); } catch (err) {} } }
      });
    });
  }
  function ytDestroy() {
    if (YT.player) { try { YT.player.stopVideo(); } catch (e) {} try { YT.player.destroy(); } catch (e) {} }
    YT.player = null; YT.vid = null; YT.n = -1; YT.ready = false; YT.started = false; YT.pausedByUs = false;
    const w = $('#ytwrap'); if (w) { w.innerHTML = ''; w.style.display = 'none'; }
  }
  function ytPlace() {
    const w = $('#ytwrap'), slot = document.getElementById('ytslot');
    if (!w || w.style.display === 'none') return;
    if (!slot || tab !== 'joc') { w.classList.add('off'); return; }
    const b = slot.getBoundingClientRect();
    w.classList.remove('off');
    w.style.left = Math.round(b.left) + 'px'; w.style.top = Math.round(b.top) + 'px';
    w.style.width = Math.round(b.width) + 'px'; w.style.height = Math.round(b.height) + 'px';
  }
  function ytSync() {
    const r = ST && ST.round;
    const on = !!(r && ME && ME.isPerformer && r.mode === 'FREDONEAZĂ' && r.card && r.card.youtubeId && r.casti === 'local' && (ST.phase === 'casti' || ST.phase === 'play'));
    if (!on) { if (YT.n !== -1) ytDestroy(); return; }
    ytEnsure(r.card, r.n);
    if (YT.player && YT.ready && ST.phase === 'play') {
      if (r.claim) { try { YT.player.pauseVideo(); } catch (e) {} YT.pausedByUs = true; }
      else if (YT.pausedByUs) { YT.pausedByUs = false; try { YT.player.playVideo(); } catch (e) {} }
      else if (!YT.started) { YT.started = true; try { YT.player.loadVideoById({ videoId: YT.vid, startSeconds: YT.start }); } catch (e) {} }
    }
    requestAnimationFrame(ytPlace);
  }

  /* ---------- clicuri ---------- */
  document.addEventListener('click', (e) => {
    const tb = e.target.closest('[data-tab]');
    if (tb) { tab = tb.dataset.tab; render(true); window.scrollTo(0, 0); return; }
    const b = e.target.closest('[data-act]'); if (!b || b.disabled) return;
    const d = b.dataset, a = d.act;
    switch (a) {
      case 'sym': ui.sym = d.v; render(true); break;
      case 'join': {
        const nick = ($('#nick') || {}).value.trim(), pin = ($('#pin') || {}).value.trim();
        const cred = { nick, pin, sym: ui.sym };
        socket.emit('join', cred, (r) => { if (r && r.ok) { LS.set('cred', cred); ui.joinErr = ''; tab = 'joc'; } else ui.joinErr = (r && r.error) || 'Eroare'; render(true); });
        break;
      }
      case 'teamCount': act('teamCount', { n: +d.n }); break;
      case 'assign': act('assign', { playerId: d.p, teamId: d.t || null }); break;
      case 'shuffle': act('shuffle'); break;
      case 'start': act('start'); break;
      case 'skipOrder': act('skipOrder'); break;
      case 'draw': act('draw'); break;
      case 'choose': act('choose', { mode: d.mode }); break;
      case 'castiMode': act('castiMode', { mode: d.mode }); break;
      case 'castiStart':
        if (ST && ST.round && ST.round.casti === 'local' && YT.player && YT.ready) {
          try { YT.player.loadVideoById({ videoId: YT.vid, startSeconds: YT.start }); YT.started = true; } catch (err) {}
        }
        act('castiStart'); break;
      case 'castiControl': act('castiControl', { cmd: d.cmd }); break;
      case 'ytLocalPlay': if (YT.player && YT.ready) try { YT.player.playVideo(); } catch (err) {} break;
      case 'ytLocalPause': if (YT.player && YT.ready) try { YT.player.pauseVideo(); } catch (err) {} break;
      case 'ytLocalRestart': if (YT.player && YT.ready) try { YT.player.loadVideoById({ videoId: YT.vid, startSeconds: YT.start }); } catch (err) {} break;
      case 'claim': act('claim', { via: d.via }); break;
      case 'cancelClaim': act('cancelClaim'); break;
      case 'vote': act('vote', { ok: d.ok === '1' }); break;
      case 'award': act('award', { teamId: d.team || null }); break;
      case 'giveUp': if (confirm('Închei runda fără punct?')) act('giveUp'); break;
      case 'rate': act('rate', { nota: +d.n }); break;
      case 'next': act('next'); break;
      case 'newGame': act('newGame'); break;
      case 'newGameAsk': if (confirm('Oprești jocul curent și revii în lobby?')) act('newGame'); break;
      case 'logout': if (confirm('Ieși de pe acest telefon?')) { socket.emit('leave'); LS.del('cred'); ME = null; render(true); } break;
      case 'drawDone': ui.drawHiddenN = ST.round ? ST.round.n : -1; render(true); break;
      case 'drawOpen': ui.drawHiddenN = -1; render(true); break;
      case 'dcolor': draw.color = d.c; draw.eraser = false; document.querySelectorAll('.swatch').forEach(x => x.classList.toggle('on', x.dataset.c === d.c)); break;
      case 'deraser': draw.eraser = !draw.eraser; break;
      case 'dclear': draw.strokes = []; clearC(draw.canvas); socket.emit('draw:clear'); break;
      case 'dundo': draw.strokes.pop(); redrawAll(); socket.emit('draw:clear'); draw.strokes.forEach(s => socket.emit('draw:stroke', s)); break;
    }
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.target.id === 'pin' || e.target.id === 'nick')) { const b = document.querySelector('[data-act="join"]'); if (b) b.click(); } });
  render(true);
})();
