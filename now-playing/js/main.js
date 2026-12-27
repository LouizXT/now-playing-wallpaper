/* 연결: 속성·미디어·소리 listener(전부 최상위에서 한 번), rAF 루프 하나 */
(function () {
  'use strict';
  var NP = window.NP;
  var scene = NP.scene, view = NP.view, spectrum = NP.spectrum, L = NP.lyrics;

  // 코드 기본값 = 속성 기본값(설정-속성.txt)
  var settings = NP.settings = {
    fps: 30,                       // 사용자 FPS 설정이 도착하기 전까지의 안전한 제한
    showlyrics: true, titlelookup: true, karaoke: true, lyricsize: 1, lyricoffset: 0,
    showclock: true, clock24h: true,
    audioreactive: true, sensitivity: 1,
    mousereactive: true, vinylspin: true,
    bgbrightness: 1, covercolors: true, customcolor: [0.35, 0.37, 0.42],
    bgmode: 'cover', bgphoto: '', bgfolder: '', bginterval: 10, bgdim: 0.6, bgblur: 0
  };

  var media = NP.media.create({
    now: function () { return performance.now(); },
    constants: window.wallpaperMediaIntegration
  });

  // 내 사진 배경(photo.js): 캔버스·덮개는 index.html에 있다
  var photo = NP.photo.create({
    layers: [document.getElementById('phA'), document.getElementById('phB')],
    dim: document.getElementById('phDim'),
    body: document.body,
    width: function () { return window.innerWidth; },
    height: function () { return window.innerHeight; },
    makeImage: function () { return new Image(); },
    requestFile: function (key, cb) {              // 함수가 없는 환경에서는 '빈 폴더'로 알린다
      if (typeof window.wallpaperRequestRandomFileForProperty === 'function') window.wallpaperRequestRandomFileForProperty(key, cb);
      else cb(key, '');
    },
    now: function () { return performance.now() / 1000; },
    setTimeout: function (fn, ms) { return window.setTimeout(fn, ms); },
    clearTimeout: function (id) { window.clearTimeout(id); }
  });
  window.addEventListener('resize', photo.resize);

  var storage = null;
  try { storage = window.localStorage; } catch (e) { storage = null; }

  /* iTunes 검색(JSONP): 응답에 CORS 헤더가 없어 fetch는 막히고, <script> 요청은 file:// 페이지에서도 된다.
     주소는 고정된 https + URLSearchParams뿐이다. 실패·시간 초과는 조용히 빈 결과로 돌려 번역 단계만 건너뛴다. */
  var ITUNES_API = 'https://itunes.apple.com/search';
  var jsonpSeq = 0;
  function itunesLookup(params) {
    return new Promise(function (resolve) {
      var name = 'npItunes' + (++jsonpSeq);
      var script = null, timer = 0, done = false;
      function finish(results, late) {
        if (done) return;
        done = true;
        window.clearTimeout(timer);
        if (script) {
          script.onerror = null;
          if (script.parentNode) script.parentNode.removeChild(script);
        }
        // 시간 초과·오류 뒤에 응답이 늦게 도착해도 오류가 나지 않도록 빈 함수를 남긴다(성공하면 지운다)
        if (late) window[name] = function () {}; else delete window[name];
        resolve(results);
      }
      function go() {
        window[name] = function (data) { finish(data && Array.isArray(data.results) ? data.results : [], false); };
        script = document.createElement('script');
        script.async = true;
        script.onerror = function () { finish([], true); };
        timer = window.setTimeout(function () { finish([], true); }, 8000);
        script.src = ITUNES_API + '?' + new URLSearchParams(params).toString() + '&callback=' + name;
        document.head.appendChild(script);
      }
      // 페이지 로드가 끝난 뒤에만 요청한다(첫 속성 이벤트를 늦추지 않으려고)
      if (document.readyState === 'complete') go();
      else window.addEventListener('load', go, { once: true });
    });
  }

  var lyricsDuration = 0;
  var loader = L.createLoader({
    lookup: itunesLookup,
    fetch: function (url, o) { return window.fetch(url, o); },
    setTimeout: function (fn, ms) { return window.setTimeout(fn, ms); },
    clearTimeout: function (id) { window.clearTimeout(id); },
    storage: storage,
    onResult: function (r) {
      lyricsDuration = (r.status === 'ready' && r.duration > 0) ? r.duration : 0;
      view.setLyrics(r);
    }
  });

  /* ---------- 상태 반영 ---------- */

  // 루프 박자: 멈춰 있을 때는 타이머로 쉬고, 상태가 바뀌면 wake()로 바로 깨운다(frame은 아래의 함수 선언)
  var pace = NP.pace.create({
    requestFrame: function (fn) { window.requestAnimationFrame(fn); },
    setTimeout: function (fn, ms) { return window.setTimeout(fn, ms); },
    clearTimeout: function (id) { window.clearTimeout(id); },
    step: frame
  });

  var paused = false;
  var idle = true;

  function updateBackground() {
    if (settings.covercolors) {
      if (media.state.hasCover) scene.setSource(media.state.thumbnail, null);
      else scene.setSource(null, scene.NEUTRAL);
    } else scene.setSource(null, settings.customcolor);
  }

  function updateMode() {
    idle = !media.hasMusic();
    view.setIdle(idle);
    loader.setEnabled(settings.showlyrics && !idle);
  }

  var lastTitleKey = null;
  media.subscribe(function (kind, s) {
    updateMode();
    if (kind === 'track') {
      var key = s.title + '\n' + s.artist;
      if (key !== lastTitleKey) {
        lastTitleKey = key;
        if (s.title === '') loader.cancel();
        else {
          var nt = L.normalizeTrack({ title: s.title, artist: s.artist, album: s.album });
          loader.request({ title: nt.title, rawTitle: nt.rawTitle, artist: nt.artist, duration: s.duration });
        }
      }
      view.refreshInfo();
    } else if (kind === 'timeline') {
      loader.setDuration(s.duration);
    } else if (kind === 'cover') {
      updateBackground();
      view.refreshInfo();
    }
    pace.wake();
  });
  view.bindMedia(media);

  /* ---------- Wallpaper Engine listener ---------- */

  function num(v, lo, hi, def) {
    v = Number(v);
    if (!isFinite(v)) return def;
    return Math.max(lo, Math.min(hi, v));
  }

  window.wallpaperPropertyListener = {
    applyUserProperties: function (p) {
      if (p.showlyrics) settings.showlyrics = !!p.showlyrics.value;
      if (p.titlelookup) settings.titlelookup = !!p.titlelookup.value;
      if (p.karaoke) settings.karaoke = !!p.karaoke.value;
      if (p.lyricsize) settings.lyricsize = num(p.lyricsize.value, 0.7, 1.4, 1);
      if (p.lyricoffset) settings.lyricoffset = num(p.lyricoffset.value, -5, 5, 0);
      if (p.showclock) settings.showclock = !!p.showclock.value;
      if (p.clock24h) settings.clock24h = !!p.clock24h.value;
      if (p.audioreactive) settings.audioreactive = !!p.audioreactive.value;
      if (p.sensitivity) settings.sensitivity = num(p.sensitivity.value, 0.3, 2, 1);
      if (p.mousereactive) settings.mousereactive = !!p.mousereactive.value;
      if (p.vinylspin) settings.vinylspin = !!p.vinylspin.value;
      if (p.bgbrightness) settings.bgbrightness = num(p.bgbrightness.value, 0.5, 1.5, 1);
      if (p.covercolors) settings.covercolors = !!p.covercolors.value;
      if (p.customcolor && typeof p.customcolor.value === 'string') {
        var c = p.customcolor.value.split(' ').map(Number);
        if (c.length === 3 && c.every(isFinite)) settings.customcolor = c;
      }
      if (p.bgmode) settings.bgmode = String(p.bgmode.value);
      if (p.bgphoto) settings.bgphoto = typeof p.bgphoto.value === 'string' ? p.bgphoto.value : '';
      if (p.bgfolder) settings.bgfolder = typeof p.bgfolder.value === 'string' ? p.bgfolder.value : '';
      if (p.bginterval) settings.bginterval = Math.round(num(p.bginterval.value, 1, 120, 10));
      if (p.bgdim) settings.bgdim = num(p.bgdim.value, 0, 0.9, 0.6);
      if (p.bgblur) settings.bgblur = Math.round(num(p.bgblur.value, 0, 40, 0));
      view.setOptions({
        showlyrics: settings.showlyrics, karaoke: settings.karaoke, lyricsize: settings.lyricsize, lyricoffset: settings.lyricoffset,
        showclock: settings.showclock, clock24h: settings.clock24h, mousereactive: settings.mousereactive, vinylspin: settings.vinylspin
      });
      loader.setTitleLookup(settings.titlelookup);
      spectrum.invalidate();
      updateBackground();
      updateMode();
      photo.apply({ mode: settings.bgmode, photo: settings.bgphoto, folder: settings.bgfolder, interval: settings.bginterval, dim: settings.bgdim, blur: settings.bgblur });
      pace.wake();
    },
    applyGeneralProperties: function (p) {
      if (p.fps) settings.fps = p.fps;
      pace.wake();
    },
    setPaused: function (isPaused) {
      paused = !!isPaused;
      loader.setPaused(paused);
      photo.pause(paused);
      if (paused) {
        view.stopClock();
      } else {
        view.updateClock();           // 재개 시 시계를 바로 맞춘다
        lastUi = lastBg = performance.now() / 1000;
        pace.wake();
      }
    }
  };

  window.wallpaperRegisterAudioListener(function (arr) { spectrum.setAudio(arr); });
  window.wallpaperRegisterMediaStatusListener(media.onStatus);
  window.wallpaperRegisterMediaPropertiesListener(media.onProperties);
  window.wallpaperRegisterMediaThumbnailListener(media.onThumbnail);
  window.wallpaperRegisterMediaPlaybackListener(media.onPlayback);
  window.wallpaperRegisterMediaTimelineListener(media.onTimeline);

  /* ---------- 시작 ---------- */

  scene.init(document.getElementById('bg'));
  spectrum.init(document.getElementById('spec'));
  view.init();
  view.setOptions({});
  updateBackground();
  updateMode();

  /* ---------- 루프 ---------- */

  var last = performance.now() / 1000;
  var lastUi = last, lastBg = last;
  var ticker = NP.pace.createTicker();
  var filling = false, sliding = false;          // 글자가 채워지는 중, 마우스 시차가 움직이는 중(60fps가 필요한 것)
  var barsMoving = false, vinylMoving = false;
  var uiMoving = false;
  var bgInput = { now: 0, elapsed: 0, bass: 0, bright: 1, mouseActive: false, mouseX: 0.5, mouseY: 0.5 };
  var specInput = { elapsed: 0, reactive: true, sensitivity: 1 };

  // 내 사진이 화면을 덮으면 scene.frame을 부르지 않아 fade가 진행되지 않는다. 그때의 scene.active는 움직임으로 치지 않는다
  function bgFading() { return scene.active && !photo.covering(); }

  /* 한 번의 일. 다음 일까지 기다려도 되는 시간(초)을 돌려준다(0이면 다음 프레임에 바로).
     fps(사용자 설정이 상한): 글자 채움·마우스 시차는 60, 그 밖의 움직임은 30, 멈춰 있으면 12.
     마스터 틱 하나로 돈다: kind 1 = 시간·가사·시차, kind 2 = 거기에 막대·LP·배경(항상 30fps) */
  function frame() {
    var now = performance.now() / 1000;
    var dt = Math.min(now - last, 1);
    last = now;
    var playing = media.state.playing && !idle;
    var moving = playing || uiMoving || bgFading();
    var kind = ticker.tick(dt, NP.pace.rate(settings.fps, moving, filling || sliding));

    if (kind >= 1) {
      var el = Math.min(now - lastUi, 0.25);
      lastUi = now;
      var pos = 0, dur = 0, fill = false;
      if (!idle) {
        pos = media.currentPosition();
        dur = media.effectiveDuration(lyricsDuration);
        view.updateTimes(pos, dur);
        fill = view.updateLyrics(pos, dur);
      }
      filling = playing && fill;                   // 단어 중간에서 일시정지해도 60fps가 되지 않게
      view.setPlaying(playing || idle);
      sliding = view.parallax(el);
    }

    if (kind === 2) {
      var eb = Math.min(now - lastBg, 0.25);
      lastBg = now;
      specInput.elapsed = eb; specInput.reactive = settings.audioreactive; specInput.sensitivity = settings.sensitivity;
      barsMoving = spectrum.frame(specInput);
      vinylMoving = view.tickVinyl(eb, playing);
      bgInput.elapsed = eb;
      bgInput.now = now;
      bgInput.bass = spectrum.bass;
      bgInput.bright = settings.bgbrightness;
      bgInput.mouseActive = view.mouseActive();
      bgInput.mouseX = view.mouse.x; bgInput.mouseY = view.mouse.y;
      // 내 사진이 화면을 완전히 덮고 있으면 뒤의 배경은 그리지 않는다
      if (!photo.covering()) scene.frame(bgInput);
    }
    uiMoving = barsMoving || vinylMoving || sliding;
    photo.tick();
    // 이번 틱에서 바뀐 값으로 다시 판단한다: 멈춰 있으면 다음 12fps 틱까지 쉰다
    var still = !(media.state.playing && !idle) && !uiMoving && !bgFading();
    return still ? ticker.wait(NP.pace.rate(settings.fps, false, false)) : 0;
  }
  pace.start();
})();
