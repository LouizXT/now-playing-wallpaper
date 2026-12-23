/* 재생 상태: Wallpaper Engine 미디어 이벤트를 모아 현재 곡·재생 위치를 추정한다 */
(function () {
  'use strict';
  var NP = (typeof window !== 'undefined') ? (window.NP = window.NP || {}) : {};

  function create(opts) {
    opts = opts || {};
    var C = opts.constants || { PLAYBACK_PLAYING: 1, PLAYBACK_PAUSED: 2, PLAYBACK_STOPPED: 0 };
    var nowFn = opts.now || function () { return performance.now(); };

    var s = {
      enabled: true,
      title: '', artist: '', album: '',
      playing: false, stopped: true,
      position: 0, duration: 0, receivedAt: 0, hasTimeline: false,
      thumbnail: '', hasCover: false,
      colors: { primary: '#000000', secondary: '#000000', tertiary: '#000000' }
    };
    var listeners = [];
    var trackCount = 0;
    var lastTimelineAt = null, lastTimelinePos = 0;
    // 타임라인 보정: 정수 초 이벤트마다 "실제 위치 - 시계" 오프셋 구간을 만들어 겹쳐 좁힌다
    // 재생이 이어지는 동안은 오래된 구간도 유효하다(위치와 시계가 함께 흐름). 그래서 길게(60개, Spotify 약 4.5분) 쌓는다.
    // 일시정지·곡 변경·모순(어긋남)은 이미 구간을 비운다
    var WIN_MAX = 60, SEEK_GAP = 0.2, MIN_FIX = 0.05;
    // WE가 위치를 약 1초에 한 번 확인한다(2026-12-24 실측): 내림 오차 0~1 + 확인 지연 0~1 → 실제 위치는 [p, p+2)
    var POLL_DELAY = 1;
    // 구간이 확인 지연 전체를 이미 품고 있고 틱 흔들림은 실측 약 0.01초뿐이라, 0.2초를 넘는 모순은 실제 위치가 움직인 것(탐색·멈춤)으로 보고 새로 시작한다
    var win = [];          // 최근 이벤트의 오프셋 구간 [{lo, hi}]
    var holdEst = false;   // 재개 뒤 첫 이벤트에서 기존 추정을 유지할지

    function emit(kind) {
      for (var i = 0; i < listeners.length; i++) listeners[i](kind, s);
    }

    function currentPosition() {
      var pos = s.position;
      if (s.playing) pos += Math.max(0, (nowFn() - s.receivedAt) / 1000);
      if (s.duration > 0 && pos > s.duration) pos = s.duration;
      return pos;
    }

    function effectiveDuration(lyricsDuration) {
      if (s.duration > 0) return s.duration;
      return lyricsDuration > 0 ? lyricsDuration : 0;
    }

    function hasMusic() {
      return s.enabled && s.title !== '' && !s.stopped;
    }

    function onStatus(e) {
      s.enabled = !!(e && e.enabled);
      emit('status');
    }

    function onProperties(e) {
      var title = String((e && e.title) || '');
      var artist = String((e && e.artist) || '');
      var album = String((e && e.albumTitle) || '');
      if (title === s.title && artist === s.artist) { s.album = album; return; }
      // 같은 곡인데 가수만 나중에 도착: 위치·길이는 그대로 두고 가수만 채운다(가사는 새 가수로 다시 찾는다)
      if (title === s.title && title !== '' && s.artist === '' && artist !== '') {
        s.artist = artist; s.album = album;
        emit('track');
        return;
      }
      var now = nowFn();
      var keep = false;
      if (title !== '') {
        if (trackCount === 0 && s.hasTimeline) keep = true;
        else if (lastTimelineAt !== null && now - lastTimelineAt <= 1500 && lastTimelinePos <= 5) keep = true;
      }
      s.title = title; s.artist = artist; s.album = album;
      if (title !== '') trackCount++;
      if (!keep) {
        s.position = 0; s.duration = 0; s.hasTimeline = false; s.receivedAt = now;
        win = []; holdEst = false;
      }
      emit('track');
    }

    function onThumbnail(e) {
      var th = String((e && e.thumbnail) || '');
      s.hasCover = th !== '' && th.charAt(th.length - 1) !== ',';
      s.thumbnail = s.hasCover ? th : '';
      s.colors = {
        primary: (e && e.primaryColor) || '#000000',
        secondary: (e && e.secondaryColor) || '#000000',
        tertiary: (e && e.tertiaryColor) || '#000000'
      };
      emit('cover');
    }

    function onPlayback(e) {
      var now = nowFn();
      s.position = currentPosition();
      s.receivedAt = now;
      var st = e && e.state;
      var playing = st === C.PLAYBACK_PLAYING, stopped = st === C.PLAYBACK_STOPPED;
      if (playing !== s.playing || stopped !== s.stopped) {
        win = [];                // 상태가 바뀌면 구간을 새로 쌓는다
        holdEst = playing;
      }
      s.playing = playing;
      s.stopped = stopped;
      emit('playback');
    }

    // 구간들의 교집합(비면 null)
    function intersect(list) {
      var lo = -Infinity, hi = Infinity;
      for (var i = 0; i < list.length; i++) {
        if (list[i].lo > lo) lo = list[i].lo;
        if (list[i].hi < hi) hi = list[i].hi;
      }
      return lo <= hi ? { lo: lo, hi: hi } : null;
    }

    // 이벤트 하나의 구간에서 고른 오프셋: 가운데(p+1). 곡 시작 p=0은 소수부가 0에 가까우니 0.5
    function lone(cur, p) {
      return p === 0 ? (cur.lo + cur.hi) / 2 - POLL_DELAY / 2 : (cur.lo + cur.hi) / 2;
    }

    function onTimeline(e) {
      var now = nowFn();
      var p = Math.max(0, Number(e && e.position) || 0);
      var d = Number(e && e.duration) || 0;
      var est = currentPosition();
      var fix = null;                       // 맞출 새 위치(없으면 그대로)
      if (!s.playing) {
        // 일시정지: 추정이 [p, p+1] 안이면 그대로 둔다
        if (est < p || est > p + 1) fix = p === 0 ? 0 : p + 0.5;
        win = []; holdEst = false;
      } else {
        var t = now / 1000;
        var cur = { lo: p - t, hi: p + 1 + POLL_DELAY - t };   // 실제 위치 = 오프셋 + t
        var prev = win.length ? intersect(win) : null;
        var mid;
        if (!prev) {
          win = [cur];
          // 재개 직후: 기존 추정이 [p, p+2] 안이면 위치를 유지한다
          if (!(holdEst && est >= p && est <= p + 1 + POLL_DELAY)) mid = lone(cur, p);
        } else if (intersect([prev, cur])) {
          win.push(cur);
          if (win.length > WIN_MAX) win.shift();
          var iv = intersect(win);
          mid = (iv.lo + iv.hi) / 2;
        } else {
          var gap = cur.lo > prev.hi ? cur.lo - prev.hi : prev.lo - cur.hi;
          win = [cur];
          if (gap > SEEK_GAP) mid = lone(cur, p);      // 탐색: 새로 시작
          else {                                                // 도착 시각 흔들림: 새 구간 안으로 흡수
            var o = (prev.lo + prev.hi) / 2;
            mid = o < cur.lo ? cur.lo : (o > cur.hi ? cur.hi : o);
          }
        }
        holdEst = false;
        if (mid !== undefined) {
          var np = mid + t;
          if (Math.abs(np - est) >= MIN_FIX) fix = np;
        }
      }
      if (fix !== null) {
        s.position = fix;
        s.receivedAt = now;
      }
      if (d > 0) s.duration = d;
      s.hasTimeline = true;
      lastTimelineAt = now;
      lastTimelinePos = p;
      emit('timeline');
    }

    return {
      state: s,
      subscribe: function (fn) { listeners.push(fn); },
      currentPosition: currentPosition,
      effectiveDuration: effectiveDuration,
      hasMusic: hasMusic,
      onStatus: onStatus,
      onProperties: onProperties,
      onThumbnail: onThumbnail,
      onPlayback: onPlayback,
      onTimeline: onTimeline
    };
  }

  var M = { create: create };
  NP.media = M;
  if (typeof module !== 'undefined' && module.exports) module.exports = M;
})();
