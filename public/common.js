/* ADICĂ! v1 – utilitare comune TV + telefon + hub căști */
(function (g) {
  'use strict';
  var MODES = {
    'MIMEAZĂ': { icon: '/cards/assets/icon-mimeaza.png', color: '#e8261f', sub: 'Arată prin gesturi, fără cuvinte!' },
    'EXPLICĂ': { icon: '/cards/assets/icon-explica.png', color: '#f27a00', sub: 'Descrie fără cuvântul interzis!' },
    'DESENEAZĂ': { icon: '/cards/assets/icon-deseneaza.png', color: '#1f6bff', sub: 'Desenează indiciul pe ecran!' },
    'FREDONEAZĂ': { icon: '/cards/assets/icon-fredoneaza.png', color: '#9b30ff', sub: 'Fredonează melodia, fără cuvinte!' },
    'ALEGE TU': { icon: '/cards/assets/icon-toti.png', color: '#1f6bff', sub: 'Alege categoria preferată!' },
    'TOȚI JOACĂ': { icon: '/cards/assets/icon-toti.png', color: '#e8261f', sub: 'Toate echipele ghicesc odată!' }
  };
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function initial(p) { return p && p.sym ? p.sym : Array.from((p && p.nick) || '?')[0].toUpperCase(); }
  function isLight(hex) {
    hex = String(hex || '#888888').replace('#', '');
    var r = parseInt(hex.substr(0, 2), 16), gg = parseInt(hex.substr(2, 2), 16), b = parseInt(hex.substr(4, 2), 16);
    return (r * 299 + gg * 587 + b * 114) / 1000 > 165;
  }
  function coin(color, label, size, extraCls) {
    color = color || '#888';
    var light = isLight(color);
    return '<span class="coin ' + (extraCls || '') + (light ? ' coin-light' : '') + '" style="--c:' + color + ';--s:' + (size || 40) + 'px"><span class="coin-in">' + esc(label) + '</span></span>';
  }
  function teamById(st, id) { return (st && st.teams || []).filter(function (t) { return t.id === id; })[0] || null; }
  function playerById(st, id) { return (st && st.players || []).filter(function (p) { return p.id === id; })[0] || null; }
  function teamCoinLabel(st, t) {
    if (!t || !t.members || !t.members.length) return (t && t.nume ? t.nume.replace('Echipa ', '')[0] : '?').toUpperCase();
    var p = playerById(st, t.members[0]);
    return p ? initial(p) : t.nume.replace('Echipa ', '')[0].toUpperCase();
  }
  function modeBadge(mode) {
    var m = MODES[mode] || { icon: '/cards/assets/icon-toti.png', color: '#444' };
    return '<span class="mode-badge" style="--m:' + m.color + '"><img src="' + m.icon + '" alt=""><b>' + esc(mode) + '</b></span>';
  }
  function drawStroke(ctx, s, w, h) {
    if (!s || !s.p || !s.p.length) return;
    ctx.save();
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.strokeStyle = s.c || '#111111';
    ctx.lineWidth = Math.max(2, (s.w || 0.01) * Math.min(w, h));
    ctx.beginPath();
    ctx.moveTo(s.p[0][0] * w, s.p[0][1] * h);
    if (s.p.length === 1) ctx.lineTo(s.p[0][0] * w + 0.1, s.p[0][1] * h + 0.1);
    else for (var i = 1; i < s.p.length; i++) ctx.lineTo(s.p[i][0] * w, s.p[i][1] * h);
    ctx.stroke();
    ctx.restore();
  }
  function brandLogo() {
    return 'A<span class="yl">D</span>I<span class="yl">C</span>Ă!';
  }
  g.ADICAU = { MODES: MODES, esc: esc, initial: initial, coin: coin, teamById: teamById, playerById: playerById, teamCoinLabel: teamCoinLabel, modeBadge: modeBadge, drawStroke: drawStroke, brandLogo: brandLogo };
})(window);
