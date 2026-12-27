/* 화면: 가사(단어 채움·간주 점), 오른쪽 열(커버·LP·곡 정보·재생 바), 시계, 마우스 시차 */
(function () {
  'use strict';
  var NP = window.NP = window.NP || {};
  var V = NP.view = {};

  function $(id) { return document.getElementById(id); }
  var el = {};
  var W = 0, Hh = 0, p = 1;               // 화면 크기, p = 레퍼런스(1920x1080) 1px에 해당하는 화면 px
  var opts = { showlyrics: true, karaoke: true, lyricsize: 1, lyricoffset: 0, showclock: true, clock24h: true, mousereactive: true, vinylspin: true };
  var body = document.body;

  var WEEK = ['일', '월', '화', '수', '목', '금', '토'];
  var YC = 470 - 540;                      // 현재 줄 중심의 화면 가운데 기준 위치(레퍼런스 px)
  var SIZES = [88, 72, 58];                // 글자 크기 단계(레퍼런스 px). 두 줄을 넘으면 한 단계씩 낮춘다
  var NEXT_PX = 52;                        // 지금 줄이 아닌 줄이 보이는 글자 크기
  var PLAIN_PX = 52;                       // 싱크 없는 가사 글자 크기(s3 클래스)
  var PLAIN_N = 7;                         // 싱크 없는 가사가 한 번에 보이는 줄 수
  var GAP_CUR = 46, GAP_REST = 34;         // 줄 사이 간격(레퍼런스 px): 지금 줄 둘레 / 나머지
  var TOP_LIMIT = 170, BOTTOM_LIMIT = 980; // 이 밖으로 나가는 줄은 숨긴다(시계와 겹침·화면 밖)
  var INTERLUDE = 6;                       // 이보다 길게 비면 간주 점을 보인다

  /* ---------- 초기화 ---------- */

  V.init = function () {
    ['lyricsInner', 'notice', 'clockDate', 'clockHm', 'clockAp', 'clockPar', 'bigHm', 'bigAp', 'bigDate', 'bigPar', 'colPar', 'clPar', 'lpSpin', 'lpGroove', 'lpLabel',
      'cover', 'title', 'artist', 'tNow', 'tTotal', 'barFill', 'spec'].forEach(function (id) { el[id] = $(id); });
    drawGrooves();
    window.addEventListener('resize', onResize);
    window.addEventListener('mousemove', onMouse);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { remeasure(); });
    onResize();
    V.updateClock();
  };

  function onResize() {
    W = window.innerWidth; Hh = window.innerHeight;
    p = Math.min(Hh, W * 0.5625) / 1080;
    // 가운데로 모을 때: 커버(400)와 LP(522까지)를 눈으로 균형 맞춰 열 왼쪽에서 255 지점을 화면 가운데에 둔다
    var colLeft = W - W * 0.078125 - 480 * p;
    var cardCenter = colLeft + 255 * p;
    document.documentElement.style.setProperty('--cx', (W / 2 - cardCenter).toFixed(1) + 'px');
    NP.spectrum.resize(p);
    remeasure();
  }

  V.setOptions = function (o) {
    var sizeChanged = o.lyricsize !== undefined && o.lyricsize !== opts.lyricsize;
    var kChanged = o.karaoke !== undefined && o.karaoke !== opts.karaoke;
    for (var k in o) opts[k] = o[k];
    document.documentElement.style.setProperty('--ls', String(opts.lyricsize));
    body.classList.toggle('noclock', !opts.showclock);
    V.updateClock();
    updateLayoutClasses();
    if (sizeChanged) remeasure();
    if (kChanged && curSlot) curSlot.done = -2;
  };

  /* 가사가 없거나 끄면 오른쪽 열이 가로 가운데로 간다. 불러오는 중에는 움직이지 않는다 */
  var lyricStatus = 'idle';
  function updateLayoutClasses() {
    var noLyr = !opts.showlyrics;
    var center = noLyr || lyricStatus === 'none' || lyricStatus === 'instrumental' || lyricStatus === 'offline';
    body.classList.toggle('center', center);
    body.classList.toggle('nolyrics', noLyr);
  }

  /* ---------- LP 홈(한 번만 그린다) ---------- */

  function drawGrooves() {
    var c = el.lpGroove, x = c.getContext('2d'), S = c.width, R = S / 2, k = S / 380;   // k: 380px 기준 선 굵기 배율
    var g = x.createRadialGradient(R, R, 0, R, R, R);
    g.addColorStop(0, '#16161a'); g.addColorStop(1, '#0b0b0d');
    x.fillStyle = g; x.beginPath(); x.arc(R, R, R, 0, Math.PI * 2); x.fill();
    var seed = 7;
    function rnd() { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }
    // 홈: 가는 동심원. 돌아가는 게 보이도록 호마다 밝기가 조금씩 다르다
    for (var r = R * 0.40; r < R * 0.97; r += 3.2 * k) {
      var a = rnd() * Math.PI * 2;
      var segs = 1 + Math.floor(rnd() * 3);
      for (var s = 0; s < segs; s++) {
        var len = Math.PI * (0.5 + rnd() * 1.2);
        x.strokeStyle = 'rgba(255,255,255,' + (0.025 + rnd() * 0.06).toFixed(3) + ')';
        x.lineWidth = 1.5 * k;
        x.beginPath(); x.arc(R, R, r, a, a + len); x.stroke();
        a += len + rnd() * 0.8;
      }
    }
    // 곡 사이 넓은 홈, 바깥 테두리
    [0.62, 0.78, 0.88].forEach(function (f) {
      x.strokeStyle = 'rgba(0,0,0,0.55)'; x.lineWidth = 4.6 * k;
      x.beginPath(); x.arc(R, R, R * f, 0, Math.PI * 2); x.stroke();
    });
    x.strokeStyle = 'rgba(255,255,255,0.10)'; x.lineWidth = 3.8 * k;
    x.beginPath(); x.arc(R, R, R - 2 * k, 0, Math.PI * 2); x.stroke();
    // 라벨 둘레와 가운데 구멍
    x.strokeStyle = 'rgba(0,0,0,0.7)'; x.lineWidth = 5.7 * k;
    x.beginPath(); x.arc(R, R, R * 0.36, 0, Math.PI * 2); x.stroke();
    x.fillStyle = '#0a0a0b'; x.beginPath(); x.arc(R, R, R * 0.03, 0, Math.PI * 2); x.fill();
  }

  /* ---------- 가사 ---------- */

  var slots = [];            // {kind:'line'|'rest'|'blank'|'plain', el, h, size, time, end, words, ...}
  var lyr = { kind: 'none', n: 0 };
  var onFlag = null;
  var curIdx = -2, curStart = -1, curSlot = null;
  var noticeTimer = null;

  function clearSlots() {
    el.lyricsInner.textContent = '';
    slots.length = 0; onFlag = null; curSlot = null;
    curIdx = -2; curStart = -1;
  }

  function makeLine(text, words) {
    var d = document.createElement('div');
    d.className = 'ly s0';
    var list = null;
    if (words && words.length) {
      list = [];
      words.forEach(function (w) {
        var m = /^(\s*)([\s\S]*?)(\s*)$/.exec(w.text);
        if (m[1]) d.appendChild(document.createTextNode(m[1]));
        if (m[2]) {
          var sp = document.createElement('span');
          sp.className = 'w'; sp.textContent = m[2];
          d.appendChild(sp);
          list.push({ s: w.s, e: w.e, el: sp });
        }
        if (m[3]) d.appendChild(document.createTextNode(m[3]));
      });
    } else d.textContent = text;
    return { el: d, words: list };
  }

  function makeRest() {
    var d = document.createElement('div');
    d.className = 'ly s0 rest';
    var dots = [];
    for (var i = 0; i < 3; i++) { var dot = document.createElement('i'); d.appendChild(dot); dots.push(dot); }
    return { el: d, dots: dots };
  }

  V.setLyrics = function (r) {
    clearSlots();
    hideNotice();
    lyr.kind = 'none'; lyr.n = 0;
    lyricStatus = r ? r.status : 'idle';
    updateLayoutClasses();
    if (!r) return;
    if (r.status === 'none') { showNotice('가사를 찾지 못했어요'); return; }
    if (r.status === 'instrumental') { showNotice('연주곡이에요'); return; }
    if (r.status === 'offline') { showNotice('인터넷에 연결되면 가사를 불러올게요'); return; }
    if (r.status !== 'ready') return;

    var frag = document.createDocumentFragment(), i;
    function add(s) { s.h = 0; s.size = 0; slots.push(s); frag.appendChild(s.el); }
    if (r.kind === 'synced') {
      var L = r.lines, n = L.length;
      if (n && L[0].time > INTERLUDE) add(Object.assign(makeRest(), { kind: 'rest', time: 0, end: L[0].time }));
      for (i = 0; i < n; i++) {
        var l = L[i], nextT = i + 1 < n ? L[i + 1].time : Infinity;
        if (!l.text) {
          if (nextT - l.time > INTERLUDE && nextT !== Infinity) add(Object.assign(makeRest(), { kind: 'rest', time: l.time, end: nextT }));
          else add({ kind: 'blank', el: makeLine('', null).el, time: l.time, end: nextT });
          continue;
        }
        var ln = makeLine(l.text, l.words);
        var lineEnd = l.words && l.words.length ? l.words[l.words.length - 1].e : nextT;
        add({ kind: 'line', el: ln.el, words: ln.words, time: l.time, end: lineEnd, done: -2, act: -2, x: -1 });
        if (l.words && nextT !== Infinity && L[i + 1].text && nextT - lineEnd > INTERLUDE) {
          add(Object.assign(makeRest(), { kind: 'rest', time: lineEnd + 0.3, end: nextT }));
        }
      }
    } else {
      for (i = 0; i < r.lines.length; i++) add({ kind: 'plain', el: makeLine(r.lines[i], null).el, time: 0, end: 0 });
    }
    lyr.kind = r.kind; lyr.n = slots.length;
    el.lyricsInner.appendChild(frag);
    onFlag = new Uint8Array(lyr.n);
    remeasure();
  };

  var SIZE_CLASSES = ['s0', 's1', 's2', 's3'];

  function setSize(s, k) {
    s.size = k;
    s.el.className = s.el.className.replace(/\bs[0-3]\b/, SIZE_CLASSES[k]);
  }

  // 줄 높이를 미리 잰다. 싱크 가사는 줄바꿈을 지금 줄 크기로 정하고, 다른 줄은 같은 모양으로 줄여 보인다.
  function remeasure() {
    if (!slots.length) return;
    var n = slots.length, i;
    if (lyr.kind === 'plain') {
      for (i = 0; i < n; i++) { setSize(slots[i], 3); slots[i].h = slots[i].el.offsetHeight; }
    } else {
      // 한 줄로 들어가는 가장 큰 글자부터 고른다: 88 한 줄 → 72 한 줄 → 88 두 줄 → 72 두 줄 → 58.
      // 단계마다 쓰기를 모두 한 뒤 읽어서 레이아웃 계산을 단계 수(최대 5번)로 줄인다.
      var STAGES = [[0, 1.5], [1, 1.5], [0, 2.5], [1, 2.5]];
      var pending = slots.slice(), j;
      for (var st = 0; st < STAGES.length && pending.length; st++) {
        var sz = STAGES[st][0], maxH = SIZES[sz] * opts.lyricsize * p * 1.22 * STAGES[st][1];
        for (j = 0; j < pending.length; j++) setSize(pending[j], sz);
        for (j = 0; j < pending.length; j++) pending[j].h = pending[j].el.offsetHeight;
        pending = pending.filter(function (q) { return q.h > maxH; });
      }
      for (j = 0; j < pending.length; j++) setSize(pending[j], 2);
      for (j = 0; j < pending.length; j++) pending[j].h = pending[j].el.offsetHeight;
    }
    for (i = 0; i < n; i++) { onFlag[i] = 0; slots[i].el.classList.remove('on', 'cur'); }
    var c = curIdx, st = curStart;
    curIdx = -2; curStart = -1; curSlot = null;
    if (lyr.kind === 'synced' && c !== -2) placeSynced(c);
    else if (lyr.kind === 'plain' && st >= 0) placePlain(st);
  }

  var ctr = new Float64Array(12);
  var OPA = [0.16, 1, 0.42, 0.24, 0.11];   // 오프셋 -1..3

  function yCenter() { return Hh / 2 + YC * p; }
  function scaleOf(s) { return NEXT_PX / SIZES[s.size]; }          // 글자 크기 배율(lyricsize)은 양쪽에 같이 곱해지니 빠진다
  // 화면 위(시계 자리)나 아래 밖으로 나가는 줄인가
  function offscreen(center, h) {
    return center - h / 2 < Hh / 2 + (TOP_LIMIT - 540) * p || center + h / 2 > Hh / 2 + (BOTTOM_LIMIT - 540) * p;
  }

  function placeSynced(c) {
    curIdx = c;
    var n = slots.length, k;
    var hv = SIZES[0] * opts.lyricsize * p * 1.22;
    function hs(kk) {
      var idx = c + kk;
      if (kk === 0) return idx < 0 ? hv : slots[idx].h;
      return (idx < 0 || idx >= n) ? 0 : slots[idx].h * scaleOf(slots[idx]);
    }
    // ctr[kk + 1], kk = -1..3
    ctr[1] = yCenter();
    for (k = 1; k <= 3; k++) ctr[k + 1] = ctr[k] + hs(k - 1) / 2 + (k === 1 ? GAP_CUR : GAP_REST) * p + hs(k) / 2;
    ctr[0] = ctr[1] - hs(0) / 2 - GAP_CUR * p - hs(-1) / 2;
    var prevCur = curSlot;
    curSlot = (c >= 0 && c < n) ? slots[c] : null;
    if (prevCur && prevCur !== curSlot) prevCur.el.classList.remove('cur');
    if (curSlot) {
      curSlot.el.classList.add('cur');
      curSlot.done = -2; curSlot.act = -2; curSlot.x = -1;
    }
    applyWindow(c - 1, 5, function (kk) { return ctr[kk]; },
      function (kk, s) { return kk === 1 ? 1 : scaleOf(s); },
      function (kk, s) {
        if (s.kind === 'blank') return 0;
        if (kk !== 1 && offscreen(ctr[kk], s.h * scaleOf(s))) return 0;
        return OPA[kk];
      });
  }

  // 싱크 없는 가사: 52px로 PLAIN_N줄, 세로 가운데
  function placePlain(st) {
    curStart = st;
    var n = slots.length, gap = 12 * p, k, i;
    var total = 0, cnt = 0;
    for (i = st; i < st + PLAIN_N && i < n; i++) { total += slots[i].h; cnt++; }
    total += gap * Math.max(0, cnt - 1);
    var y = Hh / 2 - total / 2;
    for (k = 0; k < PLAIN_N; k++) {
      i = st + k;
      var hh = i < n ? slots[i].h : 0;
      ctr[k + 1] = y + hh / 2;
      y += hh + gap;
    }
    var h0 = (st - 1 >= 0) ? slots[st - 1].h : 0;
    ctr[0] = ctr[1] - slots[Math.min(st, n - 1)].h / 2 - gap - h0 / 2;
    var hN = (st + PLAIN_N < n) ? slots[st + PLAIN_N].h : 0;
    var last = Math.min(st + PLAIN_N - 1, n - 1);
    ctr[PLAIN_N + 1] = ctr[PLAIN_N] + slots[last].h / 2 + gap + hN / 2;
    applyWindow(st - 1, PLAIN_N + 2, function (kk) { return ctr[kk]; }, function () { return 1; },
      function (kk, s) { return (kk === 0 || kk === PLAIN_N + 1 || offscreen(ctr[kk], s.h)) ? 0 : 0.78; });
  }

  var snapList = [];

  function applyWindow(first, count, centerOf, scaleFn, opacityFn) {
    var n = slots.length, kk, i;
    snapList.length = 0;
    for (i = 0; i < n; i++) {
      if (onFlag[i] && (i < first || i >= first + count)) {
        onFlag[i] = 0;
        slots[i].el.classList.remove('on');
        slots[i].el.style.opacity = '0';
      }
    }
    for (kk = 0; kk < count; kk++) {
      i = first + kk;
      if (i < 0 || i >= n) continue;
      var s = slots[i];
      var y = centerOf(kk) - s.h / 2;
      if (!onFlag[i]) {
        onFlag[i] = 1;
        s.el.classList.add('snap', 'on');
        s.el.style.opacity = '0';
        snapList.push(s);
      }
      s.el.style.transform = 'translate3d(0,' + y.toFixed(1) + 'px,0) scale(' + scaleFn(kk, s).toFixed(4) + ')';
    }
    if (snapList.length) void el.lyricsInner.offsetHeight;   // 새로 들어온 줄은 제자리에서 시작
    for (i = 0; i < snapList.length; i++) snapList[i].el.classList.remove('snap');
    for (kk = 0; kk < count; kk++) {
      i = first + kk;
      if (i < 0 || i >= n) continue;
      slots[i].el.style.opacity = String(opacityFn(kk, slots[i]));
    }
  }

  function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }

  // 지금 부르는 줄: 단어 상태는 바뀔 때만, 부르는 중인 단어의 채움만 프레임마다. 채우는 중인 단어가 있으면 true
  function updateWords(s, t) {
    var w = s.words, n = w.length, i;
    if (!opts.karaoke) {
      if (s.done !== n) { for (i = 0; i < n; i++) w[i].el.className = 'w done'; s.done = n; s.act = -1; }
      return false;
    }
    var lo = 0, hi = n - 1, k = 0;             // k = 시작한 단어 수
    while (lo <= hi) {
      var mid = (lo + hi) >> 1;
      if (w[mid].s <= t) { k = mid + 1; lo = mid + 1; } else hi = mid - 1;
    }
    var act = -1, done = k;
    if (k > 0 && t < w[k - 1].e) { act = k - 1; done = k - 1; }
    if (done !== s.done || act !== s.act) {
      for (i = 0; i < n; i++) w[i].el.className = i < done ? 'w done' : i === act ? 'w act' : 'w todo';
      s.done = done; s.act = act; s.x = -1;
    }
    if (act >= 0) {
      var f = clamp01((t - w[act].s) / Math.max(0.05, w[act].e - w[act].s));
      var x = Math.round(f * 200) / 2;
      if (x !== s.x) { s.x = x; w[act].el.style.setProperty('--x', String(x)); }
    }
    return act >= 0;
  }

  var dotKey = '';
  function updateRest(s, t) {
    var f = clamp01((t - s.time) / Math.max(0.1, s.end - s.time));
    var key = '';
    var v = [];
    for (var k = 0; k < 3; k++) { var q = Math.round(clamp01(f * 3 - k) * 10) / 10; v.push(q); key += q + ','; }
    if (key === s.dotKey) return;
    s.dotKey = key;
    for (k = 0; k < 3; k++) s.dots[k].style.setProperty('--f', String(v[k]));
  }

  // 매 틱: 줄이 바뀔 때만 배치를 건드린다. 단어 가사의 글자가 채워지는 중이면 true(그때만 60fps로 부드럽게 그린다)
  V.updateLyrics = function (pos, duration) {
    if (!opts.showlyrics) return false;
    if (lyr.kind === 'synced') {
      var t = pos + opts.lyricoffset;
      var lo = 0, hi = lyr.n - 1, idx = -1;
      while (lo <= hi) {
        var mid = (lo + hi) >> 1;
        if (slots[mid].time <= t) { idx = mid; lo = mid + 1; } else hi = mid - 1;
      }
      if (idx !== curIdx) placeSynced(idx);
      if (curSlot) {
        if (curSlot.kind === 'rest') updateRest(curSlot, t);
        else if (curSlot.words) return updateWords(curSlot, t);
      }
    } else if (lyr.kind === 'plain') {
      var st = 0;
      if (duration > 0 && lyr.n > PLAIN_N) st = Math.max(0, Math.min(lyr.n - PLAIN_N, Math.round(pos / duration * (lyr.n - PLAIN_N))));
      if (st !== curStart) placePlain(st);
    }
    return false;
  };

  /* ---------- 안내 문구(막대 아래) ---------- */

  function showNotice(text) {
    if (!opts.showlyrics) return;
    el.notice.textContent = text;
    el.notice.classList.add('show');
    if (noticeTimer) clearTimeout(noticeTimer);
    noticeTimer = setTimeout(function () { noticeTimer = null; el.notice.classList.remove('show'); }, 6000);
  }

  function hideNotice() {
    if (noticeTimer) { clearTimeout(noticeTimer); noticeTimer = null; }
    el.notice.classList.remove('show');
  }

  /* ---------- 재생 시간·바·LP ---------- */

  function pad(n) { return n < 10 ? '0' + n : String(n); }

  function fmt(sec) {
    sec = Math.floor(sec);
    var h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60), s = sec % 60;
    return h > 0 ? h + ':' + pad(m) + ':' + pad(s) : m + ':' + pad(s);
  }

  var lastNow = '', lastTotal = '', lastFill = -1, lastNoTime = null;

  V.updateTimes = function (pos, duration) {
    var t = fmt(pos);
    if (t !== lastNow) { lastNow = t; el.tNow.textContent = t; }
    var noTime = !(duration > 0);
    if (noTime !== lastNoTime) { lastNoTime = noTime; body.classList.toggle('notime', noTime); }
    var fill = 0;
    if (!noTime) {
      var tt = fmt(duration);
      if (tt !== lastTotal) { lastTotal = tt; el.tTotal.textContent = tt; }
      fill = Math.round(clamp01(pos / duration) * 1000) / 1000;
    }
    if (fill !== lastFill) { lastFill = fill; el.barFill.style.transform = 'scaleX(' + fill + ')'; }
  };

  var angle = 0, spin = 0, lastAngle = -1;
  // LP: 재생 중에는 약 40°/초, 멈추면 약 0.8초에 걸쳐 감속. 움직이는 중이면 true
  V.tickVinyl = function (elapsed, playing) {
    var target = (playing && opts.vinylspin) ? 40 : 0;
    spin += (target - spin) * (1 - Math.exp(-elapsed * 4));
    if (Math.abs(spin) < 0.05 && target === 0) spin = 0;
    angle = (angle + spin * elapsed) % 360;
    if (Math.abs(angle - lastAngle) > 0.05) { lastAngle = angle; el.lpSpin.style.transform = 'rotate(' + angle.toFixed(2) + 'deg)'; }
    return spin !== 0;
  };

  var lastPlaying = null;
  V.setPlaying = function (playing) {
    if (playing === lastPlaying) return;
    lastPlaying = playing;
    body.classList.toggle('paused', !playing);
  };

  /* ---------- 곡 정보 ---------- */

  var shown = { title: null, artist: null, cover: null };
  var swapTimer = null;
  var media = null;

  V.bindMedia = function (m) { media = m; };

  // 화면에 보일 가수: 애플 뮤직의 "가수 — 앨범", 유튜브 "- Topic" 꼬리를 뗀다
  function shownArtist(s) { return NP.lyrics.displayArtist(s.artist, s.album); }

  V.refreshInfo = function () {
    if (!media) return;
    var s = media.state;
    if (s.title === shown.title && shownArtist(s) === shown.artist && (s.hasCover ? s.thumbnail : '') === shown.cover) return;
    if (shown.title === null) { applyInfo(); return; }
    if (swapTimer) return;
    body.classList.add('swap');
    swapTimer = setTimeout(function () {
      swapTimer = null;
      applyInfo();
      body.classList.remove('swap');
    }, 280);
  };

  function applyInfo() {
    var s = media.state;
    shown.title = s.title; shown.artist = shownArtist(s);
    shown.cover = s.hasCover ? s.thumbnail : '';
    el.title.textContent = s.title;
    el.artist.textContent = shown.artist;
    if (shown.cover) { el.cover.src = shown.cover; el.lpLabel.src = shown.cover; }
    else { el.cover.removeAttribute('src'); el.lpLabel.removeAttribute('src'); }
    body.classList.toggle('hascover', !!shown.cover);
    body.classList.toggle('noartist', shown.artist === '');
  }

  V.setIdle = function (idle) { body.classList.toggle('idle', idle); };

  /* ---------- 시계 ---------- */

  var clockTimer = null;

  V.updateClock = function () {
    if (!el.clockHm) return;
    var d = new Date();
    var h = d.getHours(), m = d.getMinutes();
    var time, ap = '';
    if (opts.clock24h) time = pad(h) + ':' + pad(m);
    else { ap = h < 12 ? '오전' : '오후'; time = ((h % 12) || 12) + ':' + pad(m); }
    var date = (d.getMonth() + 1) + '월 ' + d.getDate() + '일 ' + WEEK[d.getDay()] + '요일';
    if (el.clockHm.textContent !== time) { el.clockHm.textContent = time; el.bigHm.textContent = time; }
    if (el.clockAp.textContent !== ap) { el.clockAp.textContent = ap; el.bigAp.textContent = ap; }
    if (el.clockDate.textContent !== date) { el.clockDate.textContent = date; el.bigDate.textContent = date; }
    if (clockTimer) clearTimeout(clockTimer);
    clockTimer = setTimeout(V.updateClock, 60000 - (Date.now() % 60000) + 50);
  };

  V.stopClock = function () { if (clockTimer) { clearTimeout(clockTimer); clockTimer = null; } };

  /* ---------- 마우스 시차 ---------- */

  var mouse = { x: 0.5, y: 0.5, last: -1e9 };
  var par = { lx: 0, ly: 0 };
  V.mouse = mouse;

  function onMouse(e) {
    mouse.x = e.clientX / Math.max(1, W);
    mouse.y = e.clientY / Math.max(1, Hh);
    mouse.last = performance.now();
  }

  V.mouseActive = function () {
    return opts.mousereactive && performance.now() - mouse.last < 5000;
  };

  function shift(node, k) {
    var u = p * 10.8;
    node.style.transform = 'translate3d(' + (par.lx * k * u).toFixed(2) + 'px,' + (par.ly * k * u).toFixed(2) + 'px,0)';
  }

  // 가사 .5u, 오른쪽 열 .5u, 커버·LP는 열보다 .25u 더, 시계 .3u. 커서 반대쪽, 지수 스무딩
  V.parallax = function (elapsed) {
    var tx = 0, ty = 0;
    if (opts.mousereactive) { tx = -(mouse.x - 0.5) * 2; ty = -(mouse.y - 0.5) * 2; }
    var k = 1 - Math.exp(-4 * elapsed);
    if (Math.abs(tx - par.lx) <= 0.002 && Math.abs(ty - par.ly) <= 0.002) return false;
    par.lx += (tx - par.lx) * k; par.ly += (ty - par.ly) * k;
    shift(el.lyricsInner, 0.5);
    shift(el.colPar, 0.5);
    shift(el.clPar, 0.25);
    shift(el.clockPar, 0.3);
    shift(el.bigPar, 0.3);
    return true;
  };

  V.state = function () { return { kind: lyr.kind, n: lyr.n, idx: curIdx }; };
})();
