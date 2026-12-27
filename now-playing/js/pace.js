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

  var P = { create: create };
  NP.pace = P;
  if (typeof module !== 'undefined' && module.exports) module.exports = P;
})();
