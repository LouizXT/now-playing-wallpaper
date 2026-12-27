import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const P = createRequire(import.meta.url)('../../now-playing/js/pace.js');

// 가짜 환경: requestFrame·setTimeout은 큐에 쌓아 두고 테스트가 직접 실행한다
function setup(stepFn) {
  const env = {
    frames: [], timers: new Map(), seq: 0, steps: 0, cleared: 0,
    requestFrame: (fn) => { env.frames.push(fn); },
    setTimeout: (fn, ms) => { const id = ++env.seq; env.timers.set(id, { fn, ms }); return id; },
    clearTimeout: (id) => { env.cleared++; env.timers.delete(id); },
    step: () => { env.steps++; return stepFn(env); }
  };
  const p = P.create(env);
  const frame = () => { const f = env.frames.shift(); f(); };
  const fire = () => { const [id, t] = [...env.timers][0]; env.timers.delete(id); t.fn(); };
  return { env, p, frame, fire };
}

test('step이 0을 돌려주면 매 프레임 이어진다', () => {
  const { env, p, frame } = setup(() => 0);
  p.start();
  for (let i = 0; i < 5; i++) { assert.equal(env.frames.length, 1); frame(); }
  assert.equal(env.steps, 5);
  assert.equal(env.timers.size, 0);
});

test('step이 양수를 돌려주면 타이머를 거쳐 한 프레임 뒤에 다시 돈다', () => {
  const { env, p, frame, fire } = setup(() => 0.0834);
  p.start();
  frame();
  assert.equal(env.frames.length, 0);
  assert.equal(env.timers.size, 1);
  assert.equal([...env.timers.values()][0].ms, 84);     // 올림
  fire();
  assert.equal(env.frames.length, 1);
  frame();
  assert.equal(env.steps, 2);
});

test('기다리는 중 wake()는 타이머를 지우고 바로 한 프레임을 건다', () => {
  const { env, p, frame } = setup(() => 1);
  p.start();
  frame();
  assert.equal(env.timers.size, 1);
  p.wake();
  assert.equal(env.cleared, 1);
  assert.equal(env.timers.size, 0);
  assert.equal(env.frames.length, 1);
});

test('프레임이 걸려 있을 때 wake()를 여러 번 불러도 루프는 하나', () => {
  const { env, p, frame } = setup(() => 0);
  p.start();
  p.wake(); p.wake(); p.wake();
  assert.equal(env.frames.length, 1);
  frame();
  p.wake(); p.wake();
  assert.equal(env.frames.length, 1);
  // 쉬는 중에 여러 번 불러도 한 프레임뿐
  const s = setup(() => 1);
  s.p.start(); s.frame();
  s.p.wake(); s.p.wake(); s.p.wake();
  assert.equal(s.env.frames.length, 1);
  assert.equal(s.env.timers.size, 0);
});

test('step이 예외를 던져도 다음이 걸린다', () => {
  let n = 0;
  const { env, p, frame } = setup(() => { n++; if (n === 1) throw new Error('boom'); return 0; });
  p.start();
  assert.throws(frame, /boom/);
  assert.equal(env.frames.length, 1);
  frame();
  assert.equal(env.steps, 2);
});

/* ---------- 마스터 틱: 초당 몇 번 그리는가 ---------- */

// 고정 시드 난수(mulberry32)
function rng(seed) {
  return () => {
    seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 모니터 주사율 hz로 프레임이 오고(±0.5ms 흔들림), 매 프레임 ticker.tick을 부른다.
// plan(t초)이 그때 쓸 fps를 돌려준다. 돌려주는 값: 틱이 일어난 시각들 [{t, kind}]
function simulate(hz, seconds, plan, seed = 1) {
  const rand = rng(seed);
  const tk = P.createTicker();
  const out = [];
  let t = 0, last = 0;
  while (t < seconds) {
    t += 1 / hz + (rand() - 0.5) * 0.001;
    const dt = Math.min(t - last, 1);
    last = t;
    const kind = tk.tick(dt, plan(t));
    if (kind) out.push({ t, kind });
  }
  return out;
}
const perSec = (ticks, from, to, pred = () => true) => ticks.filter((x) => x.t >= from && x.t < to && pred(x)).length / (to - from);
const near = (v, want, tol, msg) => assert.ok(Math.abs(v - want) <= tol, `${msg}: ${v} (기대 ${want}±${tol})`);

for (const hz of [60, 143]) {
  test(`${hz}Hz: 글자 채움(fast) + 사용자 60fps → 마스터 약 60/s, 30fps짜리(kind 2) 약 30/s`, () => {
    const r = simulate(hz, 60, () => P.rate(60, true, true));
    near(perSec(r, 1, 60), 60, 1.5, '전체');
    near(perSec(r, 1, 60, (x) => x.kind === 2), 30, 1, 'kind 2');
  });

  test(`${hz}Hz: 움직이기만(30fps) → 전체 약 30/s이고 전부 kind 2`, () => {
    const r = simulate(hz, 60, () => P.rate(60, true, false));
    near(perSec(r, 1, 60), 30, 1, '전체');
    assert.ok(r.every((x) => x.kind === 2));
  });

  test(`${hz}Hz: 멈춤 → 약 12/s`, () => {
    const r = simulate(hz, 60, () => P.rate(60, false, false));
    near(perSec(r, 1, 60), 12, 0.5, '전체');
  });

  test(`${hz}Hz: 사용자 fps 15·24·45를 넘지 않는다`, () => {
    for (const u of [15, 24, 45]) {
      const r = simulate(hz, 60, () => P.rate(u, true, true));
      assert.ok(perSec(r, 1, 60) <= u + 0.5, `fps ${u}: ${perSec(r, 1, 60)}`);
      assert.ok(perSec(r, 1, 60, (x) => x.kind === 2) <= Math.min(u, 30) + 0.5, `fps ${u} kind 2`);
    }
  });

  test(`${hz}Hz: 60→30→60 전환 뒤에도 30 구간의 틱이 30/s를 넘지 않는다`, () => {
    const r = simulate(hz, 30, (t) => P.rate(60, true, t < 10 || t >= 20));
    near(perSec(r, 10.5, 20), 30, 1, '30 구간');
    near(perSec(r, 20.5, 30), 60, 1.5, '다시 60 구간');
    near(perSec(r, 20.5, 30, (x) => x.kind === 2), 30, 1, '다시 60 구간의 kind 2');
    // 어느 1초 창에서도 kind 2는 30(+전환 한 번의 여유)을 넘지 않는다
    for (let s = 1; s < 29; s += 0.25) assert.ok(perSec(r, s, s + 1, (x) => x.kind === 2) <= 32, `창 ${s}`);
  });
}

test('큰 dt(1초) 뒤에도 kind 2가 몰리지 않는다', () => {
  const tk = P.createTicker();
  const kinds = [];
  kinds.push(tk.tick(1, 60));            // 오래 쉬었다 돌아온 첫 틱
  for (let i = 0; i < 12; i++) kinds.push(tk.tick(1 / 60, 60));
  assert.equal(kinds[0], 2);
  // 이어지는 12프레임(0.2초) 안에 kind 2는 많아야 7번(30fps = 6번 + 여유 1)
  assert.ok(kinds.slice(1).filter((k) => k === 2).length <= 7, kinds.join(''));
  // 두 번 연달아 kind 2가 나오지 않는다
  for (let i = 1; i < kinds.length; i++) assert.ok(!(kinds[i] === 2 && kinds[i - 1] === 2), kinds.join(''));
});

test('wait: 다음 틱까지 남은 시간', () => {
  const tk = P.createTicker();
  tk.tick(0.03, 12);                       // 1/12 = 0.0833 안 됨
  near(tk.wait(12), 1 / 12 - 0.03, 1e-9, '남은 시간');
  tk.tick(0.06, 12);
  assert.equal(tk.wait(12) >= 0, true);
});
