/* 배경 사진: 사용자가 고른 사진 한 장, 또는 폴더의 사진을 슬라이드쇼로 보여 준다.
   로컬 사진은 WebGL로 읽지 않는다(file:// 이미지는 캔버스를 오염시켜 texImage2D가 막힌다).
   2D 캔버스에 한 번 그려 보여 주기만 하고, 전환·어둡게는 opacity만 쓴다. */
(function () {
  'use strict';
  var NP = (typeof window !== 'undefined') ? (window.NP = window.NP || {}) : {};

  var FADE_MS = 1500;                // 사진이 바뀔 때 교차하는 시간(style.css와 같게)
  var TRIES = 3;                     // 폴더에서 못 읽는 파일을 만났을 때 다음 파일을 시도하는 최대 횟수
  var REDRAW_MS = 300;               // 크기·흐림이 바뀐 뒤 다시 그리기까지 모으는 시간
  var DIM_FAST = '0.3s';             // 어둡기 슬라이더를 움직일 때의 반응 시간

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

  /* file 속성 값은 이미 URL 인코딩되어 있어 그대로 쓴다. ondemand 콜백 경로(raw)는 인코딩되지 않았다. */
  function toUrl(path, raw) {
    var p = String(path).replace(/\\/g, '/').replace(/^\/+/, '');
    if (raw) p = p.replace(/%/g, '%25').replace(/#/g, '%23').replace(/\?/g, '%3F');
    return 'file:///' + p;
  }

  /* o: { layers:[캔버스, 캔버스], dim, body, width(), height(), makeImage(), requestFile(키, 콜백)|null,
          now()(초), setTimeout, clearTimeout } */
  function create(o) {
    var layers = o.layers, dimEl = o.dim, body = o.body;

    var mode = 'cover', photo = '', folder = '', minutes = 10, dim = 0.6, blur = 0;
    var selKey = '';                 // 사용자가 고른 것(사진 경로·폴더 경로). 바뀌면 새로 고른 것이다
    var token = 0;                   // 늦게 온 로드·콜백을 버리는 번호
    var redrawSeq = 0;
    var front = -1;                  // 지금 보이는(나타나는 중인) 캔버스 번호. 사진이 없으면 -1
    var busy = false;                // 교차 전환 중
    var curUrl = '';                 // 지금 보이는 사진의 주소(크기·흐림이 바뀔 때 다시 불러 그린다)
    var finishTimer = 0, redrawTimer = 0;
    var lastChange = 0, pausedAt = -1;

    function setBusy() {
      if (finishTimer) o.clearTimeout(finishTimer);
      busy = true;
      finishTimer = o.setTimeout(finish, FADE_MS + 100);
    }

    // 교차가 끝나면 안 쓰는 캔버스를 1x1로 줄여 메모리를 비운다
    function finish() {
      finishTimer = 0; busy = false;
      for (var i = 0; i < layers.length; i++) {
        if (i === front) continue;
        layers[i].classList.remove('on');
        layers[i].width = 1; layers[i].height = 1;
      }
    }

    function applyDim() {
      dimEl.style.opacity = front >= 0 ? String(dim) : '0';
      dimEl.classList.toggle('on', front >= 0);
    }

    // 화면 크기 캔버스에 cover 방식(비율 유지, 넘치는 부분 자름)으로 한 번 그린다
    function drawTo(c, img) {
      var iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
      var w = Math.max(1, Math.round(o.width())), h = Math.max(1, Math.round(o.height()));
      if (!iw || !ih) return false;
      c.width = w; c.height = h;
      var x = c.getContext('2d');
      if (!x) return false;
      var b = blur * h / 1080;
      var pad = b > 0 ? b * 2 : 0;                    // 흐리면 가장자리가 투명해지지 않게 넘치게 그린다
      var k = Math.max((w + pad * 2) / iw, (h + pad * 2) / ih);
      var dw = iw * k, dh = ih * k;
      x.imageSmoothingQuality = 'high';
      if (b > 0 && 'filter' in x) {
        x.filter = 'blur(' + b.toFixed(1) + 'px)';
        x.drawImage(img, (w - dw) / 2, (h - dh) / 2, dw, dh);
        x.filter = 'none';
      } else if (b > 0) {                              // filter가 없으면 작게 그렸다 키워 흐리게 한다
        var f = 1 + b / 2;
        var s = document.createElement('canvas');
        s.width = Math.max(1, Math.round(w / f)); s.height = Math.max(1, Math.round(h / f));
        s.getContext('2d').drawImage(img, (w - dw) / 2 / f, (h - dh) / 2 / f, dw / f, dh / f);
        x.drawImage(s, 0, 0, w, h);
      } else {
        x.drawImage(img, (w - dw) / 2, (h - dh) / 2, dw, dh);
      }
      return true;
    }

    // 이미지를 불러 onOk(img)를 부른 뒤 곧바로 놓아준다(onOk 안에서 그려야 한다)
    function fetchImage(url, onOk, onFail) {
      var img = o.makeImage();
      function release() { img.onload = null; img.onerror = null; img.src = ''; }
      img.onload = function () { onOk(img); release(); };
      img.onerror = function () { release(); onFail(); };
      img.src = url;
    }

    function resetOff(c) {
      c.style.transition = 'none';
      c.classList.remove('on');
      void c.offsetWidth;
      c.style.transition = '';
    }

    // 새 사진을 안 보이는 캔버스에 그려 위에서 서서히 나타낸다
    function paintNew(img, url) {
      var back = front === 0 ? 1 : 0;
      var c = layers[back];
      if (!drawTo(c, img)) return false;
      if (c.classList.contains('on')) resetOff(c);    // 앞 교차가 끝나기 전에 또 바뀐 경우
      if (front >= 0) layers[front].style.zIndex = '1';
      c.style.zIndex = '2';
      c.classList.add('on');
      front = back; curUrl = url;
      dimEl.style.transitionDuration = '';
      applyDim();
      body.classList.add('hasphoto');
      lastChange = o.now();
      setBusy();
      return true;
    }

    // 사진이 없을 때(폴백): 사진을 서서히 지워 앨범 커버 배경을 보여 준다
    function toCover() {
      ++token;
      if (front < 0) { applyDim(); return; }
      front = -1; curUrl = '';
      for (var i = 0; i < layers.length; i++) layers[i].classList.remove('on');
      dimEl.style.transitionDuration = '';
      applyDim();
      body.classList.remove('hasphoto');
      setBusy();
    }

    // 실패했을 때: 사용자가 고른 것이 바뀐 경우('select')만 커버로 돌아가고, 순환 중 실패는 이전 사진을 둔다
    function fail(kind) { if (kind === 'select') toCover(); }

    function loadPhoto(t) {
      var url = toUrl(photo, false);
      fetchImage(url, function (img) {
        if (t !== token) return;
        if (!paintNew(img, url)) fail('select');
      }, function () { if (t === token) fail('select'); });
    }

    function nextFromFolder(kind, tries, t) {
      if (!o.requestFile) { fail(kind); return; }
      o.requestFile('bgfolder', function (name, file) {
        if (t !== token) return;
        if (!file) { fail(kind); return; }              // 폴더가 비었거나 없다
        var url = toUrl(file, true);
        function bad() {
          if (t !== token) return;
          if (tries + 1 < TRIES) nextFromFolder(kind, tries + 1, t); else fail(kind);
        }
        fetchImage(url, function (img) {
          if (t !== token) return;
          if (!paintNew(img, url)) bad();
        }, bad);
      });
    }

    function select() {
      var t = ++token;
      lastChange = o.now();
      if (mode === 'photo' && photo) loadPhoto(t);
      else if (mode === 'folder' && folder) nextFromFolder('select', 0, t);
      else toCover();
    }

    function redraw() {
      redrawTimer = 0;
      if (front < 0 || !curUrl) return;
      var url = curUrl, r = ++redrawSeq;
      fetchImage(url, function (img) {
        if (r === redrawSeq && front >= 0 && curUrl === url) drawTo(layers[front], img);   // 실패하면 이전 그림을 둔다
      }, function () {});
    }

    function scheduleRedraw() {
      if (front < 0) return;
      if (redrawTimer) o.clearTimeout(redrawTimer);
      redrawTimer = o.setTimeout(redraw, REDRAW_MS);
    }

    var P = {};

    /* c: { mode('cover'|'photo'|'folder'), photo, folder, interval(분), dim, blur } — 바뀐 것만 처리한다 */
    P.apply = function (c) {
      mode = (c.mode === 'photo' || c.mode === 'folder') ? c.mode : 'cover';
      photo = typeof c.photo === 'string' ? c.photo : '';
      folder = typeof c.folder === 'string' ? c.folder : '';
      var iv = Math.round(Number(c.interval));
      minutes = isFinite(iv) ? clamp(iv, 1, 120) : 10;
      var d = Number(c.dim), b = Math.round(Number(c.blur));
      d = isFinite(d) ? clamp(d, 0, 0.9) : 0.6;
      b = isFinite(b) ? clamp(b, 0, 40) : 0;
      var dimChanged = d !== dim, blurChanged = b !== blur;
      dim = d; blur = b;
      if (dimChanged && front >= 0) dimEl.style.transitionDuration = DIM_FAST;
      var key = mode === 'photo' ? (photo ? 'p:' + photo : '') : mode === 'folder' ? (folder ? 'f:' + folder : '') : '';
      if (key !== selKey) { selKey = key; select(); }
      else if (blurChanged) scheduleRedraw();
      applyDim();
    };

    /* 매 프레임 부른다: 폴더 모드에서 간격이 지나면 다음 사진을 요청한다(타이머를 따로 두지 않는다) */
    P.tick = function () {
      if (mode !== 'folder' || !folder || pausedAt >= 0) return;
      var n = o.now();
      if (n - lastChange < minutes * 60) return;
      lastChange = n;
      nextFromFolder('cycle', 0, ++token);
    };

    // 일시정지 시간은 간격에 세지 않는다
    P.pause = function (isPaused) {
      var n = o.now();
      if (isPaused) { if (pausedAt < 0) pausedAt = n; }
      else if (pausedAt >= 0) { lastChange += n - pausedAt; pausedAt = -1; }
    };

    P.resize = function () { scheduleRedraw(); };

    /* 사진이 화면을 완전히 덮고 전환도 끝났으면 true: 이때는 뒤의 배경(scene)을 그리지 않아도 된다 */
    P.covering = function () { return front >= 0 && !busy; };
    P.shown = function () { return front >= 0; };

    return P;
  }

  var PH = { create: create, toUrl: toUrl };
  NP.photo = PH;
  if (typeof module !== 'undefined' && module.exports) module.exports = PH;
})();
