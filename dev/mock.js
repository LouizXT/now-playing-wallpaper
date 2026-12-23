/* 개발용: Wallpaper Engine을 흉내 낸다. serve.mjs가 now-playing/index.html에만 주입한다. */
(function () {
  'use strict';
  var q = new URLSearchParams(location.search);
  var scene = q.get('scene') || 'word';
  var t0 = parseFloat(q.get('t') || '0') || 0;
  var live = q.get('live') === '1';
  // 장면마다 캐시 없이 시작한다(캐시 동작을 보려면 &cache=1)
  if (q.get('cache') !== '1') { try { localStorage.removeItem('nowplaying.lyrics.v2'); } catch (e) { /* 무시 */ } }

  window.wallpaperMediaIntegration = { PLAYBACK_PLAYING: 1, PLAYBACK_PAUSED: 2, PLAYBACK_STOPPED: 0 };
  var cb = {};
  window.wallpaperRegisterAudioListener = function (f) { cb.audio = f; };
  window.wallpaperRegisterMediaStatusListener = function (f) { cb.status = f; };
  window.wallpaperRegisterMediaPropertiesListener = function (f) { cb.props = f; };
  window.wallpaperRegisterMediaThumbnailListener = function (f) { cb.thumb = f; };
  window.wallpaperRegisterMediaPlaybackListener = function (f) { cb.playback = f; };
  window.wallpaperRegisterMediaTimelineListener = function (f) { cb.timeline = f; };

  /* ---------- 가짜 곡(전부 이 파일을 위해 지어낸 것) ---------- */
  var LONG = scene === 'long';
  var DUR = parseFloat(q.get('dur') || '214');
  var TRACKS = [
    { title: LONG ? '아주 길고 길고 또 길어서 화면에는 도저히 다 들어가지 않는 노래의 제목 (Extended Mix)' : 'Lantern Hour',
      artist: LONG ? 'The Extraordinarily Long Named Orchestra 및 이름이 아주 긴 가수들' : '파도와 등대 및 Paper Boats', album: 'Lantern Hour' },
    { title: '밤바다 산책', artist: '하늘색 정거장', album: '정거장' },
  ];
  var cur = 0;
  var TRACK = { title: q.get('title') || TRACKS[0].title, artist: q.get('artist') || TRACKS[0].artist, album: TRACKS[0].album };

  var DEMO = [
    [8, 'Paper boats로 건너가'],
    [13, 'Slow light 없이 outside'],
    [19, '새벽 항구에 불빛이 하나둘 꺼지고'],
    [26, '나는 오래된 부두 끝에 앉아'],
    [32, ''],
    [38, 'Tide는 아무 말도 하지 않지만'],
    [44, '멀리서 배 한 척이 돌아와요'],
    [50, 'Lantern을 높이 들어 올려'],
    [57, '젖은 밧줄 냄새와 낮은 뱃고동'],
    [64, 'Yeah, 오늘도 하늘은 밝아져'],
    [71, '수평선 위로 작은 해가 떠오르면'],
    [78, '내 그림자도 물 위에 길게 누워요'],
    [86, ''],
    [92, '낮이 되면 모든 게 선명해지겠죠'],
    [99, 'Golden hour 속에 잠깐 멈춰'],
    [106, '조금만 더 여기 앉아 있을래요'],
    [114, '바람이 불면 종이배처럼 흔들려'],
    [121, '아무도 모르게 웃어 보아요'],
    [130, ''],
    [136, '해는 천천히 하늘을 건너가고'],
    [143, '나는 그 뒤를 따라 걸어요'],
    [151, '노을이 물들 때까지 이 길 끝까지'],
    [159, '돌아보면 발자국도 반짝이고'],
    [167, 'Sea는 오늘도 나를 안아 줘요'],
    [176, ''],
    [182, '밤이 오면 다시 불을 켜 두세요'],
    [189, '내가 돌아올 수 있도록'],
    [197, '아주 작은 등대 하나면 충분해요'],
    [205, '안녕, 오늘의 수평선'],
  ];
  var GAPLINES = [
    [4, 'Paper boats로 건너가'],
    [10, 'Slow light 없이 outside'],
    [23, '긴 간주가 끝나고 다시 시작해요'],
    [29, '다음 줄은 미리 보여요'],
    [36, '이제 곧 끝나요'],
  ];
  var LONGLINES = [
    [8, '짧은 줄'],
    [14, '이 줄은 일부러 아주 길게 써서 화면 폭을 넘어 두 줄 세 줄로 접히는지 그리고 글자 크기가 단계적으로 줄어드는지 확인하기 위한 문장입니다'],
    [26, 'A very long line of invented text that should wrap nicely and stay inside the lyric area without being cut off at the screen edges'],
    [36, '조금 긴 줄이지만 두 줄이면 충분히 들어가는 길이의 문장이에요 정말로요'],
    [46, ''],
    [52, '가나다라마바사아자차카타파하가나다라마바사아자차카타파하가나다라마바사아자차카타파하가나다라마바사아자차카타파하가나다라마바사아자차카타파하'],
    [66, '마지막으로 평범한 줄'],
    [76, '그리고 또 하나의 평범한 줄'],
    [86, '끝'],
  ];
  var NEXTSONG = [
    [6, 'Blue platform에서 기다려'],
    [12, '막차는 아직 오지 않았어'],
    [19, '별이 하나씩 켜지는 동안'],
    [27, '나는 네 이름을 불러 봐'],
  ];
  var LINES = scene === 'gap' ? GAPLINES : LONG ? LONGLINES : DEMO;
  var wordMode = scene !== 'line' && scene !== 'unsynced';

  function lines() { return cur === 1 ? NEXTSONG : LINES; }

  function toLrc() {
    return lines().map(function (l) {
      var m = Math.floor(l[0] / 60), s = l[0] % 60;
      return '[' + (m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s.toFixed(2) + ']' + l[1];
    }).join('\n');
  }
  function toPlain() { return lines().filter(function (l) { return l[1]; }).map(function (l) { return l[1]; }).join('\n'); }

  // LRCLIB lyricsfile 모양(YAML). 마지막 단어의 end_ms는 일부러 시작과 같게 둔다(실제 데이터에 많다).
  function toYaml() {
    var L = lines(), out = ["version: '1.0'", 'metadata:', '  title: demo', 'lines:'];
    function sq(s) { return "'" + s.replace(/'/g, "''") + "'"; }
    L.forEach(function (l, i) {
      var start = Math.round(l[0] * 1000);
      var span = Math.min(((i + 1 < L.length ? L[i + 1][0] : l[0] + 6) - l[0]) - 0.8, 5.5);
      if (!l[1]) { out.push('- text: ""', '  start_ms: ' + start, '  end_ms: ' + start); return; }
      var parts = l[1].split(' ');
      var total = parts.reduce(function (a, w) { return a + w.length + 1; }, 0), acc = 0, ws = [];
      parts.forEach(function (w, k) {
        ws.push({ t: w + (k < parts.length - 1 ? ' ' : ''), ms: start + Math.round(acc / total * span * 1000) });
        acc += w.length + 1;
      });
      out.push('- text: ' + sq(l[1]), '  start_ms: ' + start, '  end_ms: ' + ws[ws.length - 1].ms, '  words:');
      ws.forEach(function (w) { out.push('  - text: ' + sq(w.t), '    start_ms: ' + w.ms); });
    });
    out.push('plain: |-', '  demo');
    return out.join('\n');
  }

  /* ---------- 가짜 커버(그림은 전부 코드로 만든다) ---------- */
  function rng(seed) { return function () { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }; }
  function makeCover(kind, seed) {
    var cv = document.createElement('canvas');
    cv.width = cv.height = 256;
    var x = cv.getContext('2d'), r = rng(seed || 11), i;
    if (kind === 'bw') {              // 레퍼런스와 비교하기 위한 거친 흑백 사진 느낌
      x.fillStyle = '#0c0c0c'; x.fillRect(0, 0, 256, 256);
      x.filter = 'blur(10px)';
      for (i = 0; i < 26; i++) {
        var g = Math.round(40 + r() * 215);
        x.fillStyle = 'rgb(' + g + ',' + g + ',' + g + ')';
        x.beginPath(); x.ellipse(r() * 256, r() * 256, 14 + r() * 46, 10 + r() * 36, r() * 3, 0, 7); x.fill();
      }
      x.filter = 'none';
      for (i = 0; i < 2600; i++) { var n = Math.round(r() * 255); x.fillStyle = 'rgba(' + n + ',' + n + ',' + n + ',0.14)'; x.fillRect(r() * 256, r() * 256, 2, 2); }
      x.fillStyle = '#fff'; x.fillRect(96, 128, 64, 22); x.fillStyle = '#111'; x.fillRect(98, 130, 60, 18);
      return { url: cv.toDataURL('image/png'), colors: ['#aaaaaa', '#555555', '#222222'] };
    }
    var SOLID = { orange: ['#f08a24', '#ffb347', '#ffd27a'], green: ['#1f9d55', '#2ecc71', '#b8f2c9'], red: ['#c0262d', '#e03a3e', '#ff8a80'], blue: ['#1e4fd8', '#3d7bff', '#9ec1ff'] };
    if (SOLID[kind]) {                // 한 색이 거의 전부인 커버(배경이 탁해지지 않는지 보려고)
      var sp = SOLID[kind], sg = x.createLinearGradient(0, 0, 256, 256);
      sg.addColorStop(0, sp[0]); sg.addColorStop(1, sp[1]);
      x.fillStyle = sg; x.fillRect(0, 0, 256, 256);
      x.fillStyle = sp[2]; x.beginPath(); x.arc(128, 128, 40, 0, 7); x.fill();
      return { url: cv.toDataURL('image/png'), colors: sp };
    }
    var pal = kind === 'white' ? ['#fbfbf8', '#e9e9e4', '#ffffff'] : seed === 2 ? ['#0d3b66', '#16a085', '#f4d35e'] : ['#2d2a6e', '#c9456f', '#f6a85a'];
    var gr = x.createLinearGradient(0, 0, 0, 256);
    gr.addColorStop(0, pal[0]); gr.addColorStop(1, pal[1]);
    x.fillStyle = gr; x.fillRect(0, 0, 256, 256);
    x.fillStyle = pal[2]; x.beginPath(); x.arc(128, 150, 54, Math.PI, 0); x.fill();
    x.fillStyle = 'rgba(0,0,0,0.18)'; x.fillRect(0, 150, 256, 106);
    return { url: cv.toDataURL('image/png'), colors: pal };
  }
  var bgMode = q.get('bg') || 'cover';
  var coverKind = scene === 'whitecover' ? 'white' : (scene === 'bwcover' || q.get('cover') === 'bw') ? 'bw' : (q.get('cover') || 'color');

  /* ---------- 가짜 사진(내 사진 배경용, 전부 코드로 만든다) ---------- */
  // 실제 배경화면 코드는 'file:///' + 경로로 불러오므로, Image의 src 설정을 감싸 가짜 경로(C:/mock/...)만 그림으로 바꿔 준다.
  var MOCK_FOLDER = ['C:/mock/folder/a#1 하늘%.jpg', 'C:/mock/folder/b 바다.jpg', 'C:/mock/folder/c.jpg'];
  var MOCK_PHOTO = 'C%3A/mock/My%20Photos/%ED%95%98%EB%8A%98.jpg';        // file 속성 값 모양(이미 URL 인코딩)
  var photoKind = q.get('photo') || '';                                    // '' | white
  var wide = q.get('ratio') === 'wide';                                    // 21:9 사진
  function makePhoto(seed) {
    var W = wide ? 2520 : 1800, H = wide ? 1080 : 1200;
    var cv = document.createElement('canvas');
    cv.width = W; cv.height = H;
    var x = cv.getContext('2d'), r = rng(seed * 7 + 3), i;
    if (photoKind === 'white') {      // 밝은 사진(눈·구름·흰 벽): 글자 대비의 가장 나쁜 경우
      x.fillStyle = '#f7f7f3'; x.fillRect(0, 0, W, H);
      x.fillStyle = '#ffffff';
      for (i = 0; i < 40; i++) { x.beginPath(); x.ellipse(r() * W, r() * H, 80 + r() * 240, 30 + r() * 90, 0, 0, 7); x.fill(); }
      x.strokeStyle = 'rgba(190,190,185,0.5)'; x.lineWidth = 3;
      for (i = 0; i < 24; i++) { x.beginPath(); x.moveTo(0, r() * H); x.lineTo(W, r() * H); x.stroke(); }
      return cv.toDataURL('image/jpeg', 0.9);
    }
    var hue = [28, 205, 285][seed % 3];
    var g = x.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, 'hsl(' + hue + ',55%,62%)'); g.addColorStop(0.6, 'hsl(' + (hue + 30) + ',70%,78%)'); g.addColorStop(1, 'hsl(' + hue + ',40%,30%)');
    x.fillStyle = g; x.fillRect(0, 0, W, H);
    x.fillStyle = 'rgba(255,250,220,0.95)'; x.beginPath(); x.arc(W * 0.68, H * 0.38, H * 0.09, 0, 7); x.fill();
    for (var layer = 0; layer < 4; layer++) {
      x.fillStyle = 'hsl(' + hue + ',' + (35 - layer * 6) + '%,' + (52 - layer * 11) + '%)';
      x.beginPath(); x.moveTo(0, H);
      for (i = 0; i <= 60; i++) x.lineTo(i / 60 * W, H * (0.58 + layer * 0.1) - Math.sin(i * 0.4 + layer * 2 + seed) * H * 0.05 - r() * H * 0.02);
      x.lineTo(W, H); x.fill();
    }
    x.strokeStyle = 'rgba(255,255,255,0.35)'; x.lineWidth = 2;      // 흐림 효과가 보이도록 가는 선과 점
    for (i = 0; i < 30; i++) { x.beginPath(); x.moveTo(r() * W, r() * H); x.lineTo(r() * W, r() * H); x.stroke(); }
    for (i = 0; i < 1500; i++) { x.fillStyle = 'rgba(255,255,255,' + (r() * 0.5).toFixed(2) + ')'; x.fillRect(r() * W, r() * H * 0.6, 3, 3); }
    return cv.toDataURL('image/jpeg', 0.9);
  }
  var photoCache = {};
  window.__mockFileSrc = [];
  var imgSrc = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src');
  Object.defineProperty(HTMLImageElement.prototype, 'src', {
    configurable: true, enumerable: imgSrc.enumerable, get: imgSrc.get,
    set: function (v) {
      v = String(v);
      if (v.indexOf('file:///') === 0) {
        window.__mockFileSrc.push(v);
        var name = null;
        try { name = decodeURIComponent(v.slice(8)); } catch (e) { name = null; }
        var fi = MOCK_FOLDER.indexOf(name);
        if (name === 'C:/mock/My Photos/하늘.jpg') { v = photoCache.p || (photoCache.p = makePhoto(0)); }
        else if (fi >= 0) { v = photoCache['f' + fi] || (photoCache['f' + fi] = makePhoto(fi + 1)); }
        else v = 'data:,';                                    // 없는 파일: 불러오기 오류
      }
      imgSrc.set.call(this, v);
    }
  });
  var folderNext = 0;
  window.wallpaperRequestRandomFileForProperty = function (key, callback) {
    setTimeout(function () {
      if (key !== 'bgfolder' || bgMode !== 'folder') { callback(key, ''); return; }
      callback(key, MOCK_FOLDER[folderNext++ % MOCK_FOLDER.length]);
    }, 50);
  };

  /* ---------- 네트워크 가로채기 ---------- */
  // iTunes 검색(JSONP <script>): live=1이 아니면 실제로 나가지 않게 막고 빈 결과로 응답한다.
  if (!live) {
    window.__mockItunes = [];
    var realAppend = Node.prototype.appendChild;
    Node.prototype.appendChild = function (node) {
      if (node && node.tagName === 'SCRIPT' && /itunes\.apple\.com/.test(node.src || '')) {
        var cbName = /[?&]callback=([^&]+)/.exec(node.src)[1];
        window.__mockItunes.push(node.src);
        setTimeout(function () { if (window[cbName]) window[cbName]({ resultCount: 0, results: [] }); }, 100);
        return node;
      }
      return realAppend.call(this, node);
    };
  }
  // offline 장면: 조용한 재시도(4초·12초)를 기다리지 않고 바로 안내가 뜨게 줄인다
  if (scene === 'offline') {
    var realSetTimeout = window.setTimeout.bind(window);
    window.setTimeout = function (fn, ms) { return realSetTimeout(fn, (ms === 4000 || ms === 12000) ? 50 : ms); };
  }

  /* ---------- fetch 가로채기 ---------- */
  var realFetch = window.fetch.bind(window);
  window.fetch = function (url, o) {
    var u = String(url);
    if (u.indexOf('lrclib.net') < 0 || live) return realFetch(url, o);
    return new Promise(function (resolve, reject) {
      setTimeout(function () {
        if (scene === 'offline') { reject(new TypeError('Failed to fetch')); return; }
        var list = [];
        if (scene !== 'nolyrics') {
          var t = cur === 1 ? TRACKS[1] : TRACK;
          list.push({
            id: 1 + cur, trackName: t.title, artistName: t.artist, albumName: t.album,
            duration: (cur === 1 ? 30 : DUR) + 0.2, instrumental: false,
            plainLyrics: toPlain(), syncedLyrics: scene === 'unsynced' ? null : toLrc(),
            hasWordSync: wordMode && scene !== 'unsynced', lyricsfile: wordMode ? toYaml() : null,
          });
        }
        resolve(new Response(JSON.stringify(list), { status: 200, headers: { 'Content-Type': 'application/json' } }));
      }, 120);
    });
  };

  /* ---------- 소리 ---------- */
  var arr = new Array(128).fill(0);
  var audioStart = performance.now();
  var audioOn = false, audioTimer = 0;
  function audioTick() {
    var t = (performance.now() - audioStart) / 1000;
    var beat = (t * 2) % 1;                       // 120bpm
    var kick = Math.exp(-beat * 6);
    var off = ((t * 4) % 1);
    var snare = Math.exp(-off * 9) * (Math.floor(t * 2) % 2 ? 1 : 0.3);
    for (var side = 0; side < 2; side++) {
      for (var i = 0; i < 64; i++) {
        var base = 0.1 + 0.4 * Math.exp(-i / 34);
        var low = i < 10 ? kick * (0.9 - i * 0.05) : 0;
        var mid = (i > 12 && i < 40) ? snare * 0.3 : 0;
        var pn = Math.abs(Math.sin(i * 0.9 + t * 1.1 + side) * Math.cos(i * 0.37 - t * 0.7));   // 막대마다 다른 높낮이
        var hat = i > 40 ? 0.1 * (Math.floor(t * 8) % 2) * Math.exp(-((t * 8) % 1) * 5) : 0;
        arr[side * 64 + i] = Math.max(0, (base * (0.35 + pn * 1.1) + low + mid + hat) * 0.5);
      }
    }
    if (cb.audio) cb.audio(arr);
  }
  function setAudio(on) {
    if (on && !audioTimer) audioTimer = setInterval(audioTick, 33);
    if (!on && audioTimer) { clearInterval(audioTimer); audioTimer = 0; }
  }

  /* ---------- 이벤트 ---------- */
  var startPerf = 0, frozen = null;
  function pos() { return frozen !== null ? frozen : t0 + (performance.now() - startPerf) / 1000; }
  var tlTimer = 0;

  function sendTimeline() {
    if (!cb.timeline || scene === 'notimeline') return;
    cb.timeline({ position: Math.floor(pos()), duration: Math.floor(cur === 1 ? 30 : DUR) });
  }

  function sendTrack(i) {
    var t = i === 1 ? TRACKS[1] : TRACK;
    cb.props({ title: t.title, artist: t.artist, subTitle: '', albumTitle: t.album, albumArtist: t.artist, genres: '', contentType: 'music' });
    if (scene === 'nocover') {
      cb.thumb({ thumbnail: 'data:image/png;base64,', primaryColor: '#000000', secondaryColor: '#000000', tertiaryColor: '#000000', textColor: '#000000', highContrastColor: '#000000' });
    } else {
      var cv = makeCover(i === 1 ? 'color' : coverKind, i === 1 ? 2 : 11);
      cb.thumb({ thumbnail: cv.url, primaryColor: cv.colors[0], secondaryColor: cv.colors[1], tertiaryColor: cv.colors[2], textColor: '#ffffff', highContrastColor: '#ffffff' });
    }
  }

  // 개발 도구: 장면 중간에 상태를 바꿔 움직임을 확인한다
  window.__mock = {
    pause: function () { frozen = pos(); cb.playback({ state: 2 }); setAudio(false); },
    play: function () { t0 = frozen !== null ? frozen : t0; startPerf = performance.now(); frozen = null; cb.playback({ state: 1 }); sendTimeline(); setAudio(true); },
    next: function () { cur = 1; t0 = 0; startPerf = performance.now(); frozen = null; sendTrack(1); cb.playback({ state: 1 }); sendTimeline(); setAudio(true); },
    stop: function () {
      cb.props({ title: '', artist: '', subTitle: '', albumTitle: '', albumArtist: '', genres: '', contentType: '' });
      cb.thumb({ thumbnail: 'data:image/png;base64,', primaryColor: '#000000', secondaryColor: '#000000', tertiaryColor: '#000000', textColor: '#000000', highContrastColor: '#000000' });
      cb.playback({ state: 0 }); setAudio(false);
    },
    seek: function (s) { t0 = s; startPerf = performance.now(); if (frozen !== null) frozen = s; sendTimeline(); },
    pos: pos,
  };

  function start() {
    startPerf = performance.now();
    var wpl = window.wallpaperPropertyListener;
    if (wpl.applyGeneralProperties) wpl.applyGeneralProperties({ fps: parseInt(q.get('fps') || '60', 10), language: 'ko-kr' });
    if (wpl.applyUserProperties) {
      var p = {
        showlyrics: { value: true }, karaoke: { value: true }, lyricsize: { value: 1 }, lyricoffset: { value: 0 },
        showclock: { value: true }, clock24h: { value: true },
        audioreactive: { value: true }, sensitivity: { value: 1 },
        mousereactive: { value: true }, vinylspin: { value: true },
        bgbrightness: { value: 1 }, covercolors: { value: true }, customcolor: { value: '0.35 0.37 0.42' },
        bgmode: { value: bgMode }, bgphoto: { value: bgMode === 'photo' ? MOCK_PHOTO : '' }, bgfolder: { value: bgMode === 'folder' ? 'C:/mock/folder' : '' },
        bginterval: { value: parseInt(q.get('interval') || '10', 10) }, bgdim: { value: parseFloat(q.get('dim') || '0.6') }, bgblur: { value: parseInt(q.get('blur') || '0', 10) },
      };
      if (q.get('nocolor') === '1') p.covercolors.value = false;
      if (q.get('h12') === '1') p.clock24h.value = false;
      wpl.applyUserProperties(p);
    }

    cb.status({ enabled: true });
    if (scene === 'idle') { window.__mock.stop(); return; }
    sendTrack(0);
    var paused = scene === 'paused';
    if (paused && !q.get('t')) t0 = 95;
    if (paused) frozen = t0;
    cb.playback({ state: paused ? 2 : 1 });
    sendTimeline();
    if (!paused) { tlTimer = setInterval(sendTimeline, 5000); setAudio(true); }
  }
  window.addEventListener('load', function () { setTimeout(start, 0); });
})();
