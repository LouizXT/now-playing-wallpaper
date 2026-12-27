/* 루프 박자: 한 번의 일(step)을 하고, 다음 일까지 기다려도 되는 시간만큼 쉰다 */
(function () {
  'use strict';
  var NP = (typeof window !== 'undefined') ? (window.NP = window.NP || {}) : {};

  /* env: {requestFrame, setTimeout, clearTimeout, step}
     step()은 한 번의 일을 하고, 다음 일까지 기다려도 되는 시간(초)을 돌려준다. 0이면 다음 프레임에 바로 */
  function create(env) {
    var timer = 0;

    function next(w) {
      if (w > 0) {
        timer = env.setTimeout(function () { timer = 0; env.requestFrame(run); }, Math.ceil(w * 1000));
      } else env.requestFrame(run);
    }

    // step이 예외를 던져도 루프는 이어진다
    function run() {
      var w = 0;
      try { w = env.step(); } finally { next(w); }
    }

    return {
      start: function () { env.requestFrame(run); },
      // 타이머로 쉬는 중일 때만 깨운다. 그 밖에는 이미 프레임이 걸려 있으므로 아무것도 하지 않는다(루프가 둘로 늘지 않게)
      wake: function () {
        if (!timer) return;
        env.clearTimeout(timer);
        timer = 0;
        env.requestFrame(run);
      }
    };
  }

  // 이번에 쓸 fps: 글자 채움·마우스 시차(fast)는 60, 그 밖의 움직임은 30, 멈춰 있으면 12까지
  function rate(fps, moving, fast) { return Math.min(fps, fast ? 60 : moving ? 30 : 12); }

  /* 마스터 틱 하나: 0 = 쉼, 1 = 글자만, 2 = 글자 + 30fps짜리(LP·막대·배경)
     UI(60)와 배경(30)의 누적을 따로 두면 서로 다른 프레임에 떨어져 화면이 여전히 초당 60번 그려진다.
     그래서 누적은 하나만 두고, 30fps짜리는 항상 마스터 틱 위에서만 돈다 */
  function createTicker() {
    var acc = 0, base = 0, B = 1 / 30;
    return {
      tick: function (dt, fps) {
        var T = 1 / fps;
        acc += dt; base += dt;
        if (acc < T) return 0;
        acc %= T;
        if (fps <= 30) { base = 0; return 2; }
        if (base < B - T / 2) return 1;      // 가장 가까운 마스터 틱에 맞춘다
        base -= B;
        if (base > B) base = 0;              // 오래 멈췄다 돌아와도 몰아서 돌지 않게
        return 2;
      },
      wait: function (fps) { return Math.max(0, 1 / fps - acc); }
    };
  }

  var P = { create: create, rate: rate, createTicker: createTicker };
  NP.pace = P;
  if (typeof module !== 'undefined' && module.exports) module.exports = P;
})();
