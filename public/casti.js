/* ADICĂ! v1 – Hub Căști (/casti) client Socket.IO + YouTube IFrame API */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var unlocked = false, ytReady = false, player = null, apiLoaded = false;
  var current = { videoId: '', startSeconds: 0, artist: '', titlu: '' };
  var pendingPlay = false;

  var socket = io({ transports: ['websocket', 'polling'] });
  socket.on('connect', function () {
    $('conn-pill').className = 'hub-pill ok';
    $('conn-pill').textContent = '🎧 Conectat la ADICĂ!';
    socket.emit('hello', { role: 'casti', unlocked: unlocked });
  });
  socket.on('disconnect', function () {
    $('conn-pill').className = 'hub-pill off';
    $('conn-pill').textContent = '⏳ Reconectare…';
  });

  function loadYtApi(cb) {
    if (window.YT && window.YT.Player) return cb();
    (window.__castiYtQ = window.__castiYtQ || []).push(cb);
    if (apiLoaded) return;
    apiLoaded = true;
    var prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = function () {
      if (prev) try { prev(); } catch (e) {}
      (window.__castiYtQ || []).splice(0).forEach(function (f) { f(); });
    };
    var s = document.createElement('script');
    s.src = 'https://www.youtube.com/iframe_api';
    s.async = true;
    document.head.appendChild(s);
  }

  function ensurePlayer(videoId, startSec, autoPlay) {
    if (!videoId) return;
    loadYtApi(function () {
      if (!player) {
        player = new window.YT.Player('casti-yt', {
          width: '100%', height: '100%', videoId: videoId,
          playerVars: { playsinline: 1, rel: 0, modestbranding: 1, controls: 1, fs: 0, origin: location.origin, start: startSec || 0 },
          events: {
            onReady: function (e) {
              ytReady = true;
              if (autoPlay || pendingPlay) {
                pendingPlay = false;
                try { e.target.loadVideoById({ videoId: current.videoId || videoId, startSeconds: current.startSeconds || startSec || 0 }); } catch (err) {}
              } else {
                try { e.target.cueVideoById({ videoId: videoId, startSeconds: startSec || 0 }); } catch (err) {}
              }
            },
            onStateChange: function (e) {
              var playing = e.data === 1 || e.data === 3;
              setPlayState(playing ? 'Se redă acum 🎵' : e.data === 2 ? 'Pauză ⏸' : 'Pregătit');
              socket.emit('casti:status', { playing: playing, videoId: current.videoId });
            }
          }
        });
      } else if (ytReady) {
        try {
          if (autoPlay) player.loadVideoById({ videoId: videoId, startSeconds: startSec || 0 });
          else player.cueVideoById({ videoId: videoId, startSeconds: startSec || 0 });
        } catch (err) {}
      } else {
        pendingPlay = !!autoPlay;
      }
    });
  }

  function setPlayState(txt, ok) {
    $('play-state').textContent = txt;
    $('play-state').className = ok ? 'st-ok' : 'st-wait';
  }

  function updateSongUI(d) {
    if (!d || !d.videoId) return;
    current = { videoId: d.videoId, startSeconds: d.startSeconds | 0, artist: d.artist || '', titlu: d.titlu || '' };
    $('song-box').style.display = 'block';
    $('song-title').textContent = current.titlu || 'Melodie FREDONEAZĂ';
    $('song-artist').textContent = current.artist || '';
  }

  function unlockAudio() {
    unlocked = true;
    try {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (AC) {
        var ctx = new AC();
        var osc = ctx.createOscillator();
        var gain = ctx.createGain();
        gain.gain.value = 0.001;
        osc.connect(gain); gain.connect(ctx.destination);
        osc.start(); osc.stop(ctx.currentTime + 0.05);
      }
    } catch (e) {}
    $('audio-state').textContent = 'Activat ✔ (Gata de redare)';
    $('audio-state').className = 'st-ok';
    $('btn-unlock').textContent = '✔ Căști activate!';
    $('btn-unlock').classList.add('done');
    socket.emit('casti:ready', { unlocked: true });
    if (current.videoId) ensurePlayer(current.videoId, current.startSeconds, false);
    else loadYtApi(function () {});
  }

  $('btn-unlock').onclick = unlockAudio;
  $('btn-play').onclick = function () { if (player && ytReady) try { player.playVideo(); } catch (e) {} else if (current.videoId) ensurePlayer(current.videoId, current.startSeconds, true); };
  $('btn-pause').onclick = function () { if (player && ytReady) try { player.pauseVideo(); } catch (e) {} };
  $('btn-restart').onclick = function () { if (current.videoId) ensurePlayer(current.videoId, current.startSeconds, true); };
  $('btn-stop').onclick = function () { if (player && ytReady) try { player.stopVideo(); } catch (e) {} setPlayState('Oprit'); socket.emit('casti:status', { playing: false }); };

  socket.on('casti:load', function (d) {
    updateSongUI(d);
    setPlayState('Încărcat — așteaptă pornirea');
    ensurePlayer(d.videoId, d.startSeconds, false);
  });
  socket.on('casti:play', function (d) {
    if (d && d.videoId) updateSongUI(d);
    setPlayState('Se redă acum 🎵', true);
    if (player && ytReady && (!d || !d.videoId || d.videoId === current.videoId)) {
      try {
        var st = player.getPlayerState ? player.getPlayerState() : -1;
        if (st === 2) player.playVideo();
        else player.loadVideoById({ videoId: current.videoId, startSeconds: current.startSeconds });
      } catch (e) {}
    } else if (current.videoId) {
      ensurePlayer(current.videoId, current.startSeconds, true);
    }
  });
  socket.on('casti:pause', function () {
    if (player && ytReady) try { player.pauseVideo(); } catch (e) {}
    setPlayState('Pauză ⏸');
  });
  socket.on('casti:restart', function (d) {
    if (d && d.videoId) updateSongUI(d);
    setPlayState('De la refren ↺', true);
    if (current.videoId) ensurePlayer(current.videoId, current.startSeconds, true);
  });
  socket.on('casti:stop', function () {
    if (player && ytReady) try { player.stopVideo(); } catch (e) {}
    setPlayState('În așteptare');
    socket.emit('casti:status', { playing: false });
  });
  socket.on('casti:state', function (st) {
    if (st && st.round && st.round.song && st.round.song.videoId && st.round.song.videoId !== current.videoId) {
      updateSongUI(st.round.song);
    }
  });
})();
