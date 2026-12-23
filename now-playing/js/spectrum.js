/* 소리: 자동 게인 + 스무딩, 카드 안의 막대 40개(저음이 왼쪽) */
(function () {
  'use strict';
  var NP = window.NP = window.NP || {};

  var BARS = 40, GROUPS = 6, MAX_H = 28, BAR_W = 3;
  var audio = new Float32Array(128);
  var levels = new Float32Array(BARS);
  var peak = 0.001, audioAge = 0;
  var cv = null, ctx = null, cw = 0, ch = 0, scale = 1, dirty = true;
  var styles = [];
  for (var g = 0; g < GROUPS; g++) styles.push('rgba(255,255,255,' + (0.45 + 0.5 * g / (GROUPS - 1)).toFixed(3) + ')');

  var S = NP.spectrum = { bass: 0, eq: [0, 0, 0] };

  S.init = function (canvas) { cv = canvas; ctx = cv.getContext('2d'); };

  // 화면 크기가 바뀔 때: 카드 안 폭(레퍼런스 238px)을 화면 배율에 맞춘다
  S.resize = function (pxScale) {
    scale = pxScale;
    cw = Math.max(40, Math.round(238 * scale));
    ch = Math.max(8, Math.round(MAX_H * scale));
    cv.width = cw; cv.height = ch;
    dirty = true;
  };

  S.setAudio = function (arr) {
    var n = arr.length < 128 ? arr.length : 128;
    for (var i = 0; i < n; i++) audio[i] = arr[i];
    audioAge = 0;
  };

  S.invalidate = function () { dirty = true; };

  var rr = (typeof CanvasRenderingContext2D !== 'undefined' && CanvasRenderingContext2D.prototype.roundRect) ? true : false;

  function draw() {
    ctx.clearRect(0, 0, cw, ch);
    var pitch = cw / BARS, bw = Math.max(2, Math.round(BAR_W * scale)), minH = Math.max(2, Math.round(2 * scale));
    var r = bw / 2;
    for (var g = 0; g < GROUPS; g++) {
      ctx.beginPath();
      var any = false;
      for (var i = 0; i < BARS; i++) {
        var lv = levels[i];
        if (Math.min(GROUPS - 1, Math.floor(lv * GROUPS)) !== g) continue;
        var h = Math.max(minH, Math.round(lv * ch)), x = Math.round(i * pitch + (pitch - bw) / 2);
        if (rr) ctx.roundRect(x, ch - h, bw, h, r); else ctx.rect(x, ch - h, bw, h);
        any = true;
      }
      if (any) { ctx.fillStyle = styles[g]; ctx.fill(); }
    }
  }

  /* input: {elapsed, reactive, sensitivity}. 반환: 바뀐 것이 있으면 true */
  S.frame = function (input) {
    audioAge += input.elapsed;
    var receiving = audioAge < 0.5 && input.reactive;
    var mx = 0, i;
    for (i = 0; i < 128; i++) if (audio[i] > mx) mx = audio[i];
    peak = Math.max(mx, peak * Math.exp(-0.5 * input.elapsed), 0.001);
    var rise = 1 - Math.exp(-30 * input.elapsed), fall = 1 - Math.exp(-8 * input.elapsed);
    var moving = false;
    for (i = 0; i < BARS; i++) {
      var tgt = 0;
      if (receiving) {
        var a = Math.floor(i * 64 / BARS), b = Math.max(a + 1, Math.floor((i + 1) * 64 / BARS)), sum = 0, n = 0;
        for (var k = a; k < b; k++) { sum += audio[k] + audio[64 + k]; n += 2; }
        var v = sum / n * (0.85 + 0.8 * i / (BARS - 1));       // 고음은 원래 약해서 조금 올린다
        tgt = Math.min(Math.sqrt(v / peak) * input.sensitivity, 1);
      }
      var d = tgt - levels[i];
      if (Math.abs(d) * ch < 0.4) { if (levels[i] !== tgt) { levels[i] = tgt; moving = true; } }
      else { levels[i] += d * (d > 0 ? rise : fall); moving = true; }
    }
    var e0 = 0, e1 = 0, e2 = 0;
    for (i = 0; i < 6; i++) e0 += levels[i];
    for (i = 14; i < 22; i++) e1 += levels[i];
    for (i = 30; i < 40; i++) e2 += levels[i];
    S.eq[0] = e0 / 6; S.eq[1] = e1 / 8; S.eq[2] = e2 / 10;
    S.bass = input.reactive ? e0 / 6 : 0;
    if (moving || dirty) { dirty = false; draw(); }
    return moving;
  };
})();
