/* ADICĂ! v1 – randare cartonaș Tip A */
(function (global) {
  'use strict';
  var MODES = {
    'MIMEAZĂ': { color: '#e8261f', icon: '/cards/assets/icon-mimeaza.png', hint: 'Fără cuvinte, doar gesturi!' },
    'DESENEAZĂ': { color: '#1f6bff', icon: '/cards/assets/icon-deseneaza.png', hint: 'Fără litere sau cifre!' },
    'EXPLICĂ': { color: '#f27a00', icon: '/cards/assets/icon-explica.png', hint: 'Descrie fără cuvântul din indiciu!' },
    'FREDONEAZĂ': { color: '#9b30ff', icon: '/cards/assets/icon-fredoneaza.png', hint: 'Fredonează melodia, fără versuri!' }
  };
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function renderCardHtml(card) {
    if (!card) return '';
    var m = MODES[card.mod] || MODES['MIMEAZĂ'];
    var body = '';
    if (card.mod === 'FREDONEAZĂ') {
      var lyric = '';
      var idx = (card.text || '').indexOf('– Răspuns:');
      if (idx > 0) lyric = card.text.slice(0, idx).trim();
      var showLyric = lyric && card.titlu && lyric.toLowerCase().indexOf(card.titlu.toLowerCase()) < 0;
      body = '<div class="adica-card-song-title">🎵 ' + esc(card.titlu || card.text) + '</div>' +
        (card.artist ? '<div class="adica-card-song-artist">' + esc(card.artist) + '</div>' : '') +
        (showLyric ? '<div class="adica-card-lyric">' + esc(lyric) + '</div>' : '');
    } else {
      body = '<div class="adica-card-prompt">' + esc(card.text) + '</div>';
    }
    return '<div class="adica-card" style="--accent:' + m.color + '">' +
      '<div class="adica-card-head"><span class="cat"><img src="' + m.icon + '" alt="">' + esc(card.mod) + '</span><span class="nr">' + esc(card.nr || '') + '</span></div>' +
      '<div class="adica-card-body">' + body + '</div>' +
      '<div class="adica-card-foot"><span>' + esc(m.hint) + '</span><span>ADICĂ!</span></div>' +
      '</div>';
  }
  global.ADICACard = { renderCardHtml: renderCardHtml, MODES: MODES };
})(window);
