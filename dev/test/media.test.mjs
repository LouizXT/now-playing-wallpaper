import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const M = createRequire(import.meta.url)('../../now-playing/js/media.js');

function setup() {
  let t = 1000;
  const m = M.create({ now: () => t, constants: { PLAYBACK_PLAYING: 1, PLAYBACK_PAUSED: 2, PLAYBACK_STOPPED: 0 } });
  return { m, adv: (ms) => { t += ms; }, s: m.state };
}
const props = (title, artist = 'A') => ({ title, artist, albumTitle: '' });

test('재생 위치는 재생 중에만 흐르고 duration을 넘지 않는다', () => {
  const { m, adv } = setup();
  m.onProperties(props('곡'));
  m.onPlayback({ state: 1 });
  m.onTimeline({ position: 10, duration: 100 });
  assert.equal(m.currentPosition(), 11);      // 재생 중 한 이벤트: 구간 [10, 12)의 가운데
  adv(3000);
  assert.equal(m.currentPosition(), 14);
  m.onPlayback({ state: 2 });          // 일시정지: 현재 추정값으로 굳힌다
  adv(5000);
  assert.equal(m.currentPosition(), 14);
  m.onPlayback({ state: 1 });
  adv(200000);
  assert.equal(m.currentPosition(), 100);
});

test('타임라인 position은 내림 정수: 같은 초 이벤트가 오면 구간을 좁혀 추정이 항상 [p, p+2) 안', () => {
  const { m, adv } = setup();
  m.onProperties(props('곡'));
  m.onPlayback({ state: 1 });
  m.onTimeline({ position: 10, duration: 200 });       // 11
  adv(700);                                             // 11.7
  m.onTimeline({ position: 10, duration: 200 });       // [10,12)∩[9.3,11.3) → 가운데 10.65
  assert.ok(Math.abs(m.currentPosition() - 11.35) < 1e-9);
  adv(1000);                                            // 12.35
  m.onTimeline({ position: 11, duration: 200 });       // 이미 구간 안: 그대로
  assert.ok(Math.abs(m.currentPosition() - 12.35) < 1e-9);
});

test('탐색(큰 차이)이면 p+1로 맞춘다. p===0이면 0.5', () => {
  const { m, adv } = setup();
  m.onProperties(props('곡'));
  m.onPlayback({ state: 1 });
  m.onTimeline({ position: 10, duration: 200 });
  adv(1000);
  m.onTimeline({ position: 120, duration: 200 });
  assert.equal(m.currentPosition(), 121);
  m.onTimeline({ position: 0, duration: 200 });
  assert.equal(m.currentPosition(), 0.5);
});

// 가짜 시계 위에서 실제 위치(시계와 같은 속도)를 내림해 보내는 도우미
function sim(startLagMs = 0) {
  let t = 1000;
  const m = M.create({ now: () => t, constants: { PLAYBACK_PLAYING: 1, PLAYBACK_PAUSED: 2, PLAYBACK_STOPPED: 0 } });
  const t0 = t;
  t += startLagMs;                                    // 재생 시작 알림이 늦게 도착
  m.onProperties(props('곡'));
  m.onPlayback({ state: 1 });
  const truth = () => (t - t0) / 1000;
  return { m, truth, to: (ms) => { t = t0 + ms; }, at: () => t - t0 };
}

// 실제 환경: Spotify는 4.506초마다 갱신, WE는 1초 틱(위상 phase)마다 확인해 직전 갱신 위치의 내림값을 준다
function realistic(phase, count) {
  const { m, truth, to } = sim(700);
  const errs = [];
  for (let k = 0; k < count; k++) {
    const u = k * 4506;                                // 갱신 시각(= 실제 위치 ms)
    let tick = Math.ceil((u - phase * 1000) / 1000) * 1000 + phase * 1000;   // 갱신 뒤 첫 틱
    if (tick < 700) tick += 1000;                      // 시작 알림 이후
    to(tick);
    m.onTimeline({ position: Math.floor(u / 1000), duration: 1000 });
    errs.push(m.currentPosition() - truth());
  }
  return errs;
}

test('측정 재현: 1초 틱 폴링(위상 여러 개)에서도 4번째 이벤트부터 오차 0.35초 이하(60개 넘게)', () => {
  for (const phase of [0, 0.2, 0.4, 0.6, 0.8]) {
    const errs = realistic(phase, 70);
    for (let k = 3; k < errs.length; k++) {
      assert.ok(Math.abs(errs[k]) <= 0.35, 'phase=' + phase + ' k=' + k + ' err=' + errs[k]);
    }
  }
});

// 정지를 stallMs만큼, 20개 이벤트 뒤에 넣고 k번째 이벤트의 오차를 위상별로 돌려준다
function stallErrors(stallMs, upto) {
  const out = [];
  for (const phase of [0, 0.2, 0.4, 0.6, 0.8]) {
    const { m, to } = sim(700);
    const S = 20.5 * 4506;                             // 멈춤 시작(시계 ms)
    const posAt = (w) => (w < S ? w : (w < S + stallMs ? S : w - stallMs)) / 1000;
    const errs = [];
    for (let k = 0; k <= upto; k++) {
      const x = k * 4506;
      const w = x < S ? x : x + stallMs;               // 갱신이 일어난 시계 시각
      let tick = Math.ceil((w - phase * 1000) / 1000) * 1000 + phase * 1000;
      if (tick < 700) tick += 1000;
      to(tick);
      m.onTimeline({ position: Math.floor(x / 1000), duration: 1000 });
      errs.push(m.currentPosition() - posAt(tick));
    }
    out.push({ phase, errs });
  }
  return out;
}

test('알림 없는 1.0초 정지는 알려진 한계: 4개 이벤트 뒤 오차 0.75초 이하', () => {
  // 정수 초 위치를 1초마다 확인하면 1초 정지와 정지 없음을 구간만으로 구별할 수 없다
  for (const { phase, errs } of stallErrors(1000, 24)) {
    assert.ok(Math.abs(errs[24]) <= 0.75, 'phase=' + phase + ' errs=' + errs.slice(18).map((v) => v.toFixed(2)).join(' '));
  }
});

test('알림 없는 3.0초 정지는 4개 이벤트 뒤 0.5초 안으로 따라간다', () => {
  for (const { phase, errs } of stallErrors(3000, 24)) {
    assert.ok(Math.abs(errs[24]) <= 0.5, 'phase=' + phase + ' errs=' + errs.slice(18).map((v) => v.toFixed(2)).join(' '));
  }
});

test('실측표 재생: 마지막 이벤트의 오차 0.25초 이하', () => {
  // [Spotify 갱신 시각, 정확한 위치, 이벤트 도착 시각, event.position]
  const rows = [
    [26.571, 245.092, 26.898, 245], [31.079, 249.600, 31.896, 249], [35.583, 254.10, 35.893, 254],
    [40.096, 258.61, 40.901, 258], [44.610, 263.12, 44.890, 263], [49.124, 267.645, 49.900, 267]
  ];
  let t = 20000;
  const m = M.create({ now: () => t, constants: { PLAYBACK_PLAYING: 1, PLAYBACK_PAUSED: 2, PLAYBACK_STOPPED: 0 } });
  m.onProperties(props('곡'));
  m.onPlayback({ state: 1 });
  let err;
  for (const [wu, x, we, p] of rows) {
    t = Math.round(we * 1000);
    m.onTimeline({ position: p, duration: 300 });
    err = m.currentPosition() - (x + (we - wu));
  }
  assert.ok(Math.abs(err) <= 0.25, 'err=' + err);
});

test('도착 지연이 0~1.15초로 흔들려도 위치가 0.5초 넘게 튀지 않고 NaN 없음', () => {
  const { m, to } = sim();
  to(300);
  m.onTimeline({ position: 0, duration: 200 });
  for (let k = 1; k <= 40; k++) {
    const actualMs = Math.round(k * 4506);
    const delta = [0, 1150, 100, 900, 50, 1000, 0, 700][k % 8];
    to(actualMs + delta);
    const before = m.currentPosition();
    m.onTimeline({ position: Math.floor(actualMs / 1000), duration: 200 });
    const after = m.currentPosition();
    assert.ok(Number.isFinite(after));
    assert.ok(Math.abs(after - before) <= 0.5, 'k=' + k + ' jump=' + (after - before));
  }
});

test('앞/뒤 seek는 이벤트 한 번에 따라간다', () => {
  const { m, to } = sim();
  to(100);
  m.onTimeline({ position: 0, duration: 300 });
  for (let k = 1; k <= 4; k++) { to(k * 4506); m.onTimeline({ position: Math.floor(k * 4.506), duration: 300 }); }
  to(20000);
  m.onTimeline({ position: 150, duration: 300 });
  assert.ok(Math.abs(m.currentPosition() - 151) < 1e-9);
  to(25000);
  m.onTimeline({ position: 30, duration: 300 });
  assert.ok(Math.abs(m.currentPosition() - 31) < 1e-9);
});

test('일시정지→재개: 이벤트가 같은 초이면 위치가 0.1초 넘게 튀지 않는다', () => {
  const { m, to } = sim();
  to(100);
  m.onTimeline({ position: 0, duration: 200 });
  to(4556); m.onTimeline({ position: 4, duration: 200 });
  to(4600);
  m.onPlayback({ state: 2 });
  const paused = m.currentPosition();
  m.onTimeline({ position: 5, duration: 200 });        // 일시정지 중 같은 초: 그대로
  assert.equal(m.currentPosition(), paused);
  to(9000);
  m.onPlayback({ state: 1 });
  m.onTimeline({ position: 5, duration: 200 });        // 재개 뒤 같은 초: 유지
  assert.ok(Math.abs(m.currentPosition() - paused) <= 0.1);
  assert.ok(Number.isFinite(m.state.position));
});

test('이벤트가 처음 한 번뿐인 플레이어는 p+1에서 계속 흐른다(p=0이면 0.5)', () => {
  const { m, to } = sim();
  to(500);
  m.onTimeline({ position: 40, duration: 200 });
  assert.ok(Math.abs(m.currentPosition() - 41) < 1e-9);
  to(5500);
  assert.ok(Math.abs(m.currentPosition() - 46) < 1e-9);
});

test('곡이 바뀌면 이전 곡 구간이 남지 않는다', () => {
  const { m, to } = sim();
  to(100);
  m.onTimeline({ position: 100, duration: 200 });
  to(1100);
  m.onTimeline({ position: 101, duration: 200 });
  to(70000);
  m.onProperties(props('곡2'));
  assert.equal(m.state.position, 0);
  to(71000);
  m.onTimeline({ position: 0, duration: 250 });        // 새 곡: 이전 구간과 상관없이 0.5
  assert.ok(Math.abs(m.currentPosition() - 0.5) < 1e-9);
  to(72000);
  m.onTimeline({ position: 1, duration: 250 });
  assert.ok(Math.abs(m.currentPosition() - 1.5) < 0.6 && m.currentPosition() >= 1);
});

test('duration은 0보다 클 때만 갱신', () => {
  const { m, s } = setup();
  m.onTimeline({ position: 1, duration: 180 });
  m.onTimeline({ position: 2, duration: 0 });
  assert.equal(s.duration, 180);
});

test('곡이 바뀌면 위치 0·duration 0·타임라인 없음으로 초기화', () => {
  const { m, adv, s } = setup();
  m.onProperties(props('곡1'));
  m.onPlayback({ state: 1 });
  m.onTimeline({ position: 100, duration: 200 });
  adv(60000);                                           // 오래전에 받은 타임라인
  m.onProperties(props('곡2'));
  assert.equal(s.position, 0); assert.equal(s.duration, 0); assert.equal(s.hasTimeline, false);
  adv(2000);
  assert.equal(m.currentPosition(), 2);                 // 타임라인이 없어도 0초부터 흐른다
});

test('이벤트 순서 ①: 속성 → 타임라인', () => {
  const { m, s } = setup();
  m.onProperties(props('곡'));
  m.onTimeline({ position: 0, duration: 200 });
  assert.equal(s.title, '곡'); assert.equal(s.duration, 200); assert.equal(s.hasTimeline, true);
});

test('이벤트 순서 ②: 새 곡의 타임라인(위치 ≤5)이 속성보다 1.5초 안에 먼저 오면 유지', () => {
  const { m, adv, s } = setup();
  m.onProperties(props('곡1'));
  m.onPlayback({ state: 1 });
  m.onTimeline({ position: 150, duration: 200 });
  adv(30000);
  m.onTimeline({ position: 1, duration: 240 });         // 새 곡 타임라인이 먼저
  adv(300);
  m.onProperties(props('곡2'));
  assert.equal(s.duration, 240); assert.equal(s.hasTimeline, true);
  assert.ok(m.currentPosition() < 3);
});

test('이벤트 순서 ③: 위치가 5보다 크거나 1.5초가 지났으면 초기화', () => {
  const { m, adv, s } = setup();
  m.onProperties(props('곡1'));
  m.onTimeline({ position: 50, duration: 200 });
  m.onProperties(props('곡2'));
  assert.equal(s.duration, 0);
  m.onTimeline({ position: 2, duration: 240 });
  adv(2000);
  m.onProperties(props('곡3'));
  assert.equal(s.duration, 0);
});

test('첫 곡이고 타임라인을 이미 받았으면 유지', () => {
  const { m, s } = setup();
  m.onTimeline({ position: 80, duration: 200 });
  m.onProperties(props('첫 곡'));
  assert.equal(s.duration, 200); assert.equal(s.hasTimeline, true);
  assert.ok(Math.abs(s.position - 80.5) < 1e-9);
});

test('같은 제목·가수로 다시 온 이벤트는 무시', () => {
  const { m, adv, s } = setup();
  m.onProperties(props('곡'));
  m.onPlayback({ state: 1 });
  m.onTimeline({ position: 30, duration: 200 });
  adv(1000);
  let events = 0;
  m.subscribe(() => events++);
  m.onProperties({ title: '곡', artist: 'A', albumTitle: '앨범' });
  assert.equal(events, 0);
  assert.equal(s.duration, 200);
  assert.ok(Math.abs(m.currentPosition() - 32) < 1e-9);
});

test('타임라인을 주지 않는 플레이어: 곡 변경 시점부터 0초로 흐르고 effectiveDuration은 가사 길이', () => {
  const { m, adv } = setup();
  m.onProperties(props('곡'));
  m.onPlayback({ state: 1 });
  adv(12000);
  assert.equal(m.currentPosition(), 12);
  assert.equal(m.effectiveDuration(0), 0);
  assert.equal(m.effectiveDuration(214.2), 214.2);
});

test('hasMusic: 제목 없음·정지·미디어 통합 꺼짐이면 false', () => {
  const { m } = setup();
  assert.equal(m.hasMusic(), false);
  m.onProperties(props('곡'));
  assert.equal(m.hasMusic(), false);                    // 아직 STOPPED
  m.onPlayback({ state: 1 });
  assert.equal(m.hasMusic(), true);
  m.onPlayback({ state: 2 });
  assert.equal(m.hasMusic(), true);
  m.onPlayback({ state: 0 });
  assert.equal(m.hasMusic(), false);
  m.onPlayback({ state: 1 });
  m.onStatus({ enabled: false });
  assert.equal(m.hasMusic(), false);
});

test('커버: 쉼표로 끝나는 thumbnail은 커버 없음', () => {
  const { m, s } = setup();
  m.onThumbnail({ thumbnail: 'data:image/png;base64,', primaryColor: '#000000', secondaryColor: '#000000', tertiaryColor: '#000000' });
  assert.equal(s.hasCover, false);
  m.onThumbnail({ thumbnail: 'data:image/png;base64,AAAA', primaryColor: '#112233', secondaryColor: '#000000', tertiaryColor: '#000000' });
  assert.equal(s.hasCover, true);
  assert.equal(s.colors.primary, '#112233');
});

test('11: 제목이 같고 가수만 나중에 도착하면 같은 곡 — 위치·길이를 유지하고 가수만 채운다', () => {
  const { m, adv, s } = setup();
  m.onProperties({ title: '곡', artist: '', albumTitle: '' });
  m.onPlayback({ state: 1 });
  m.onTimeline({ position: 40, duration: 200 });
  adv(2000);
  let kinds = [];
  m.subscribe((k) => kinds.push(k));
  m.onProperties({ title: '곡', artist: '가수', albumTitle: '' });
  assert.equal(s.artist, '가수');
  assert.equal(s.duration, 200); assert.equal(s.hasTimeline, true);
  assert.ok(Math.abs(m.currentPosition() - 43) < 1e-9);
  assert.deepEqual(kinds, ['track']);
  // 다른 곡이면 여전히 초기화
  m.onProperties({ title: '다른 곡', artist: '가수', albumTitle: '' });
  assert.equal(s.duration, 0);
});
