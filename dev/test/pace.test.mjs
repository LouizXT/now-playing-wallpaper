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
