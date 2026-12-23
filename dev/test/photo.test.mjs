// 내 사진 배경(photo.js): 가짜 캔버스·이미지·시간으로 동작을 확인한다. 실제 사진은 쓰지 않는다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const PH = createRequire(import.meta.url)('../../now-playing/js/photo.js');

function fakeClassList() {
  const set = new Set();
  return {
    add: (c) => set.add(c), remove: (c) => set.delete(c), contains: (c) => set.has(c),
    toggle: (c, on) => { if (on) set.add(c); else set.delete(c); },
  };
}
function fakeCanvas(name) {
  const ctx = {
    filter: 'none', imageSmoothingQuality: 'low', draws: [],
    drawImage(img, ...r) { this.draws.push({ img, filter: this.filter, rect: r }); },
  };
  return { name, width: 1, height: 1, style: {}, classList: fakeClassList(), offsetWidth: 0, getContext: () => ctx, ctx };
}

function setup(opts = {}) {
  let now = 100;
  let timers = [], timerId = 0, clock = 0;
  const A = fakeCanvas('A'), B = fakeCanvas('B');
  const dim = { style: {}, classList: fakeClassList() };
  const body = { classList: fakeClassList() };
  const images = [];
  const requests = [];
  const screen = { w: 1920, h: 1080 };
  const env = {
    A, B, dim, body, images, requests, screen,
    advance(ms) {
      clock += ms;
      for (;;) {
        const due = timers.filter((t) => t.at <= clock).sort((a, b) => a.at - b.at)[0];
        if (!due) break;
        timers = timers.filter((t) => t !== due);
        due.fn();
      }
    },
    setNow(s) { now = s; },
    get now() { return now; },
    ok(img, w = 1800, h = 1200) { img.done = true; img.naturalWidth = w; img.naturalHeight = h; img.onload && img.onload(); },
    bad(img) { img.done = true; img.onerror && img.onerror(); },
    urls() { return images.filter((i) => i.src !== '').map((i) => i.src); },
  };
  env.photo = PH.create({
    layers: [A, B], dim, body,
    width: () => screen.w, height: () => screen.h,
    makeImage() {
      const im = { onload: null, onerror: null, done: false, _src: '' };
      Object.defineProperty(im, 'src', { get() { return this._src; }, set(v) { this._src = v; if (v !== '') this.requestedUrl = v; } });
      images.push(im);
      return im;
    },
    requestFile: opts.noRequest ? null : (key, cb) => { requests.push({ key, cb }); },
    now: () => now,
    setTimeout: (fn, ms) => { const id = ++timerId; timers.push({ id, at: clock + ms, fn }); return id; },
    clearTimeout: (id) => { timers = timers.filter((t) => t.id !== id); },
  });
  // 아직 처리하지 않은 이미지 중 요청한 주소가 맞는 것
  env.img = (url) => images.filter((i) => i.requestedUrl === url && !i.done).pop();
  return env;
}
const cfg = (o = {}) => ({ mode: 'cover', photo: '', folder: '', interval: 10, dim: 0.6, blur: 0, ...o });
const P1 = 'C%3A/Users/Ana/My%20Pictures/%ED%95%98%EB%8A%98.jpg';
const U1 = 'file:///' + P1;

test('경로: file 속성 값은 그대로, ondemand 경로는 %→%25, #→%23(?도)로 바꾼다', () => {
  assert.equal(PH.toUrl(P1, false), U1);
  assert.equal(PH.toUrl('C:/pics/a#1%.jpg', true), 'file:///C:/pics/a%231%25.jpg');
  assert.equal(PH.toUrl('C:/pics/내 사진/하늘 (1).jpg', true), 'file:///C:/pics/내 사진/하늘 (1).jpg');
  assert.equal(PH.toUrl('C:/pics/what?.jpg', true), 'file:///C:/pics/what%3F.jpg');
  assert.equal(PH.toUrl('C:\\pics\\a#1.jpg', true), 'file:///C:/pics/a%231.jpg');
  // 이미 인코딩된 file 값의 %는 다시 바꾸지 않는다
  assert.equal(PH.toUrl('C%3A/a%231%25.jpg', false), 'file:///C%3A/a%231%25.jpg');
});

test('기본값(앨범 커버): 아무것도 불러오지 않고, 보이는 것도 없다', () => {
  const e = setup();
  e.photo.apply(cfg());
  assert.equal(e.images.length, 0);
  assert.equal(e.requests.length, 0);
  assert.equal(e.photo.covering(), false);
  assert.equal(e.photo.shown(), false);
  assert.equal(e.body.classList.contains('hasphoto'), false);
  assert.equal(e.dim.style.opacity, '0');
  assert.equal(e.dim.classList.contains('on'), false);
  e.photo.tick();
  e.advance(10000);
  assert.equal(e.images.length, 0);
});

test('사진 한 장: file:/// + 값으로 불러 cover 방식으로 한 번 그리고, 전환이 끝나면 화면을 덮는다', () => {
  const e = setup();
  e.photo.apply(cfg({ mode: 'photo', photo: P1 }));
  assert.deepEqual(e.urls(), [U1]);
  assert.equal(e.photo.shown(), false, '불러오기 전에는 보이지 않는다');
  e.ok(e.img(U1), 1800, 1200);
  // 3:2 사진을 16:9 화면에: 폭에 맞추고 위아래를 자른다
  const d = e.A.ctx.draws;
  assert.equal(d.length, 1);
  assert.equal(e.A.width, 1920); assert.equal(e.A.height, 1080);
  assert.deepEqual(d[0].rect.map(Math.round), [0, -100, 1920, 1280]);
  assert.equal(d[0].filter, 'none');
  assert.ok(e.A.classList.contains('on'));
  assert.ok(e.body.classList.contains('hasphoto'));
  assert.equal(e.dim.style.opacity, '0.6');
  assert.ok(e.dim.classList.contains('on'));
  assert.equal(e.photo.shown(), true);
  assert.equal(e.photo.covering(), false, '교차 전환 중에는 뒤 배경도 그린다');
  assert.equal(e.images[0].src, '', 'Image를 놓아준다');
  e.advance(1700);
  assert.equal(e.photo.covering(), true);
  assert.equal(e.B.width, 1, '안 쓰는 캔버스는 1x1');
});

test('세로로 긴 사진은 높이에 맞추고 양옆을 자른다', () => {
  const e = setup();
  e.photo.apply(cfg({ mode: 'photo', photo: P1 }));
  e.ok(e.img(U1), 1000, 3000);
  const r = e.A.ctx.draws[0].rect;
  assert.equal(Math.round(r[2]), 1920); assert.equal(Math.round(r[3]), 5760);
  assert.equal(Math.round(r[1]), Math.round((1080 - 5760) / 2));
});

test('흐림: 그릴 때 한 번 filter를 쓰고 가장자리가 비지 않게 넘치게 그린다. 해상도에 비례한다', () => {
  const e = setup();
  e.photo.apply(cfg({ mode: 'photo', photo: P1, blur: 20 }));
  e.ok(e.img(U1), 1920, 1080);
  const d = e.A.ctx.draws[0];
  assert.equal(d.filter, 'blur(20.0px)');
  assert.ok(d.rect[0] < 0 && d.rect[1] < 0 && d.rect[2] > 1920 && d.rect[3] > 1080);
  assert.equal(e.A.ctx.filter, 'none', '그린 뒤 filter를 되돌린다');
});

test('흐림만 바뀌면 현재 경로를 다시 불러 같은 캔버스에 다시 그린다(짧게 모아서 한 번, 전환 없음)', () => {
  const e = setup();
  e.photo.apply(cfg({ mode: 'photo', photo: P1 }));
  e.ok(e.img(U1));
  e.advance(2000);
  const before = e.images.length;
  e.photo.apply(cfg({ mode: 'photo', photo: P1, blur: 5 }));
  e.photo.apply(cfg({ mode: 'photo', photo: P1, blur: 10 }));
  e.photo.apply(cfg({ mode: 'photo', photo: P1, blur: 15 }));
  assert.equal(e.images.length, before, '바로 다시 불러오지 않는다');
  e.advance(400);
  assert.equal(e.images.length, before + 1);
  e.ok(e.img(U1));
  assert.equal(e.A.ctx.draws.length, 2);
  assert.equal(e.A.ctx.draws[1].filter, 'blur(15.0px)');
  assert.equal(e.B.ctx.draws.length, 0);
  assert.equal(e.photo.covering(), true);
});

test('크기가 바뀌면(resize) 다시 불러 새 크기로 그린다', () => {
  const e = setup();
  e.photo.apply(cfg({ mode: 'photo', photo: P1 }));
  e.ok(e.img(U1));
  e.advance(2000);
  e.screen.w = 2560; e.screen.h = 1080;
  e.photo.resize(); e.photo.resize(); e.photo.resize();
  e.advance(400);
  assert.equal(e.images.length, 2);
  e.ok(e.img(U1));
  assert.equal(e.A.width, 2560);
});

test('다시 그리기에 실패하면 이전 그림을 그대로 둔다', () => {
  const e = setup();
  e.photo.apply(cfg({ mode: 'photo', photo: P1 }));
  e.ok(e.img(U1));
  e.advance(2000);
  e.photo.resize(); e.advance(400);
  e.bad(e.img(U1));
  assert.equal(e.photo.covering(), true);
  assert.ok(e.body.classList.contains('hasphoto'));
});

test('토큰: 사진을 빠르게 바꾸면 늦게 온 이전 로드는 버린다', () => {
  const e = setup();
  const P2 = 'C%3A/p/b.jpg', U2 = 'file:///' + P2;
  e.photo.apply(cfg({ mode: 'photo', photo: P1 }));
  e.photo.apply(cfg({ mode: 'photo', photo: P2 }));
  e.ok(e.img(U2));
  e.ok(e.img(U1));                                   // 늦게 도착
  const total = e.A.ctx.draws.length + e.B.ctx.draws.length;
  assert.equal(total, 1, 'B 사진만 그린다');
  assert.equal(e.A.ctx.draws[0].img.requestedUrl, U2);
});

test('토큰: 모드를 바꾸면(사진→커버) 늦게 온 로드는 버리고 사진이 나타나지 않는다', () => {
  const e = setup();
  e.photo.apply(cfg({ mode: 'photo', photo: P1 }));
  e.photo.apply(cfg({ mode: 'cover', photo: P1 }));
  e.ok(e.img(U1));
  assert.equal(e.photo.shown(), false);
  assert.equal(e.body.classList.contains('hasphoto'), false);
  assert.equal(e.A.ctx.draws.length, 0);
});

test('폴백: 처음 고른 사진을 못 읽으면 커버 배경 그대로', () => {
  const e = setup();
  e.photo.apply(cfg({ mode: 'photo', photo: P1 }));
  e.bad(e.img(U1));
  assert.equal(e.photo.shown(), false);
  assert.equal(e.body.classList.contains('hasphoto'), false);
  assert.equal(e.dim.style.opacity, '0');
});

test('폴백: 사용자가 사진을 바꿨는데 못 읽으면, 이전 사진이 있어도 커버 배경으로 돌아간다', () => {
  const e = setup();
  const P2 = 'C%3A/p/b.jpg', U2 = 'file:///' + P2;
  e.photo.apply(cfg({ mode: 'photo', photo: P1 }));
  e.ok(e.img(U1));
  e.advance(2000);
  e.photo.apply(cfg({ mode: 'photo', photo: P2 }));
  e.bad(e.img(U2));
  assert.equal(e.photo.shown(), false);
  assert.equal(e.photo.covering(), false);
  assert.equal(e.body.classList.contains('hasphoto'), false);
  assert.equal(e.A.classList.contains('on') || e.B.classList.contains('on'), false);
  assert.equal(e.dim.classList.contains('on'), false);
  e.advance(2000);
  assert.equal(e.A.width + e.B.width, 2, '둘 다 1x1로 비운다');
});

test('빈 경로(사진 안 고름)는 커버 배경', () => {
  const e = setup();
  e.photo.apply(cfg({ mode: 'photo', photo: '' }));
  assert.equal(e.images.length, 0);
  e.photo.apply(cfg({ mode: 'folder', folder: '' }));
  assert.equal(e.requests.length, 0);
  assert.equal(e.photo.shown(), false);
});

test('모드 전환: 사진 → 커버 → 사진(같은 경로)은 다시 불러온다', () => {
  const e = setup();
  e.photo.apply(cfg({ mode: 'photo', photo: P1 }));
  e.ok(e.img(U1));
  e.advance(2000);
  e.photo.apply(cfg({ mode: 'cover', photo: P1 }));
  assert.equal(e.photo.shown(), false);
  assert.equal(e.photo.covering(), false, '커버로 돌아갈 때는 뒤 배경을 다시 그려야 한다');
  assert.equal(e.body.classList.contains('hasphoto'), false);
  e.advance(2000);
  e.photo.apply(cfg({ mode: 'photo', photo: P1 }));
  assert.equal(e.images.length, 2);
  e.ok(e.img(U1));
  assert.equal(e.photo.shown(), true);
});

test('사진이 바뀌면 안 보이던 캔버스에 그려 위로 올린다(번갈아 쓴다)', () => {
  const e = setup();
  const P2 = 'C%3A/p/b.jpg', U2 = 'file:///' + P2;
  e.photo.apply(cfg({ mode: 'photo', photo: P1 }));
  e.ok(e.img(U1));
  e.advance(2000);
  e.photo.apply(cfg({ mode: 'photo', photo: P2 }));
  e.ok(e.img(U2));
  assert.equal(e.B.ctx.draws.length, 1);
  assert.equal(e.B.style.zIndex, '2'); assert.equal(e.A.style.zIndex, '1');
  assert.ok(e.A.classList.contains('on') && e.B.classList.contains('on'), '전환 중에는 둘 다 켜져 있다');
  e.advance(1700);
  assert.equal(e.A.classList.contains('on'), false);
  assert.equal(e.A.width, 1);
  assert.equal(e.photo.covering(), true);
});

test('전환이 끝나기 전에 또 바뀌어도 오류 없이 마지막 사진이 위에 온다', () => {
  const e = setup();
  const P2 = 'C%3A/p/b.jpg', P3 = 'C%3A/p/c.jpg';
  e.photo.apply(cfg({ mode: 'photo', photo: P1 }));
  e.ok(e.img(U1));
  e.advance(300);
  e.photo.apply(cfg({ mode: 'photo', photo: P2 }));
  e.ok(e.img('file:///' + P2));
  e.advance(300);
  e.photo.apply(cfg({ mode: 'photo', photo: P3 }));
  e.ok(e.img('file:///' + P3));
  const last = e.A.ctx.draws.at(-1).img.requestedUrl === 'file:///' + P3 ? e.A : e.B;
  assert.equal(last.style.zIndex, '2');
  e.advance(2000);
  assert.equal(e.photo.covering(), true);
});

test('어둡게: 값을 덮개의 opacity로 쓰고, 범위를 벗어나거나 이상한 값은 고친다', () => {
  const e = setup();
  e.photo.apply(cfg({ mode: 'photo', photo: P1, dim: 0.3 }));
  e.ok(e.img(U1));
  assert.equal(e.dim.style.opacity, '0.3');
  e.photo.apply(cfg({ mode: 'photo', photo: P1, dim: 5 }));
  assert.equal(e.dim.style.opacity, '0.9');
  assert.equal(e.dim.style.transitionDuration, '0.3s', '슬라이더를 움직일 때는 빠르게 반응');
  e.photo.apply(cfg({ mode: 'photo', photo: P1, dim: 'abc' }));
  assert.equal(e.dim.style.opacity, '0.6');
  e.photo.apply({ mode: 'photo', photo: P1 });
  assert.equal(e.dim.style.opacity, '0.6');
});

/* ---------- 폴더 ---------- */

test('폴더: 정해지면 바로 ondemand로 한 장 받아 경로를 인코딩해 불러온다', () => {
  const e = setup();
  e.photo.apply(cfg({ mode: 'folder', folder: 'C:/pics' }));
  assert.equal(e.requests.length, 1);
  assert.equal(e.requests[0].key, 'bgfolder');
  e.requests[0].cb('bgfolder', 'C:/pics/a#1%.jpg');
  assert.deepEqual(e.urls(), ['file:///C:/pics/a%231%25.jpg']);
  e.ok(e.img('file:///C:/pics/a%231%25.jpg'));
  assert.equal(e.photo.shown(), true);
});

test('폴더: 간격이 지나면 다음 사진을 요청하고, 그 전에는 요청하지 않는다', () => {
  const e = setup();
  e.photo.apply(cfg({ mode: 'folder', folder: 'C:/pics', interval: 2 }));
  e.requests[0].cb('bgfolder', 'C:/pics/a.jpg');
  e.ok(e.img('file:///C:/pics/a.jpg'));
  e.setNow(100 + 119); e.photo.tick();
  assert.equal(e.requests.length, 1);
  e.setNow(100 + 121); e.photo.tick();
  assert.equal(e.requests.length, 2);
  e.photo.tick();
  assert.equal(e.requests.length, 2, '같은 간격 안에서 또 요청하지 않는다');
  e.requests[1].cb('bgfolder', 'C:/pics/b.jpg');
  e.ok(e.img('file:///C:/pics/b.jpg'));
  assert.equal(e.photo.shown(), true);
  e.setNow(100 + 121 + 119); e.photo.tick();
  assert.equal(e.requests.length, 2);
  e.setNow(100 + 121 + 121); e.photo.tick();
  assert.equal(e.requests.length, 3);
});

test('폴더: 일시정지한 시간은 간격에 세지 않는다', () => {
  const e = setup();
  e.photo.apply(cfg({ mode: 'folder', folder: 'C:/pics', interval: 1 }));
  e.requests[0].cb('bgfolder', 'C:/pics/a.jpg');
  e.ok(e.img('file:///C:/pics/a.jpg'));
  e.setNow(100 + 30); e.photo.pause(true);
  e.setNow(100 + 530); e.photo.tick();
  assert.equal(e.requests.length, 1, '정지 중에는 요청하지 않는다');
  e.photo.pause(false);
  e.photo.tick();
  assert.equal(e.requests.length, 1, '재개 직후에도 곧바로 바뀌지 않는다');
  e.setNow(100 + 530 + 29); e.photo.tick();
  assert.equal(e.requests.length, 1);
  e.setNow(100 + 530 + 31); e.photo.tick();
  assert.equal(e.requests.length, 2);
});

test('폴더: 간격을 바꾸면(분) 다음 판단부터 새 값을 쓴다', () => {
  const e = setup();
  e.photo.apply(cfg({ mode: 'folder', folder: 'C:/pics', interval: 10 }));
  e.requests[0].cb('bgfolder', 'C:/pics/a.jpg');
  e.ok(e.img('file:///C:/pics/a.jpg'));
  e.setNow(100 + 90); e.photo.tick();
  assert.equal(e.requests.length, 1);
  e.photo.apply(cfg({ mode: 'folder', folder: 'C:/pics', interval: 1 }));
  assert.equal(e.requests.length, 1, '간격만 바뀌면 사진을 다시 고르지 않는다');
  e.photo.tick();
  assert.equal(e.requests.length, 2);
});

test('폴더: 순환 중 못 읽는 파일은 다음 파일을 최대 3번 시도하고, 그래도 안 되면 이전 사진을 둔다', () => {
  const e = setup();
  e.photo.apply(cfg({ mode: 'folder', folder: 'C:/pics', interval: 1 }));
  e.requests[0].cb('bgfolder', 'C:/pics/a.jpg');
  e.ok(e.img('file:///C:/pics/a.jpg'));
  e.advance(2000);
  e.setNow(100 + 61); e.photo.tick();
  assert.equal(e.requests.length, 2);
  e.requests[1].cb('bgfolder', 'C:/pics/x1.jpg'); e.bad(e.img('file:///C:/pics/x1.jpg'));
  assert.equal(e.requests.length, 3);
  e.requests[2].cb('bgfolder', 'C:/pics/x2.jpg'); e.bad(e.img('file:///C:/pics/x2.jpg'));
  assert.equal(e.requests.length, 4);
  e.requests[3].cb('bgfolder', 'C:/pics/x3.jpg'); e.bad(e.img('file:///C:/pics/x3.jpg'));
  assert.equal(e.requests.length, 4, '3번까지만');
  assert.equal(e.photo.shown(), true, '이전 사진 유지');
  assert.equal(e.body.classList.contains('hasphoto'), true);
  e.setNow(100 + 61 + 61); e.photo.tick();                 // 다음 간격에 다시 시도한다
  assert.equal(e.requests.length, 5);
});

test('폴더: 두 번째 시도에서 읽히면 그 사진을 보여 준다', () => {
  const e = setup();
  e.photo.apply(cfg({ mode: 'folder', folder: 'C:/pics' }));
  e.requests[0].cb('bgfolder', 'C:/pics/bad.jpg'); e.bad(e.img('file:///C:/pics/bad.jpg'));
  assert.equal(e.requests.length, 2);
  e.requests[1].cb('bgfolder', 'C:/pics/good.jpg'); e.ok(e.img('file:///C:/pics/good.jpg'));
  assert.equal(e.photo.shown(), true);
});

test('폴더: 처음 고른 폴더의 파일을 3번 다 못 읽으면 커버 배경', () => {
  const e = setup();
  e.photo.apply(cfg({ mode: 'folder', folder: 'C:/pics' }));
  for (let i = 0; i < 3; i++) {
    assert.equal(e.requests.length, i + 1);
    e.requests[i].cb('bgfolder', `C:/pics/x${i}.jpg`); e.bad(e.img(`file:///C:/pics/x${i}.jpg`));
  }
  assert.equal(e.requests.length, 3);
  assert.equal(e.photo.shown(), false);
  assert.equal(e.body.classList.contains('hasphoto'), false);
});

test('폴더: 빈 폴더(빈 경로)는 처음이면 커버 배경, 순환 중이면 이전 사진 유지', () => {
  const e = setup();
  e.photo.apply(cfg({ mode: 'folder', folder: 'C:/empty' }));
  e.requests[0].cb('bgfolder', '');
  assert.equal(e.requests.length, 1, '빈 폴더는 다시 시도하지 않는다');
  assert.equal(e.photo.shown(), false);
  // 순환 중
  const f = setup();
  f.photo.apply(cfg({ mode: 'folder', folder: 'C:/pics', interval: 1 }));
  f.requests[0].cb('bgfolder', 'C:/pics/a.jpg'); f.ok(f.img('file:///C:/pics/a.jpg'));
  f.setNow(100 + 61); f.photo.tick();
  f.requests[1].cb('bgfolder', '');
  assert.equal(f.photo.shown(), true);
});

test('폴더: 처음에 실패해 커버로 있다가, 간격이 지나 읽히면 사진이 나타난다', () => {
  const e = setup();
  e.photo.apply(cfg({ mode: 'folder', folder: 'C:/pics', interval: 1 }));
  e.requests[0].cb('bgfolder', '');
  e.setNow(100 + 61); e.photo.tick();
  assert.equal(e.requests.length, 2);
  e.requests[1].cb('bgfolder', 'C:/pics/a.jpg'); e.ok(e.img('file:///C:/pics/a.jpg'));
  assert.equal(e.photo.shown(), true);
});

test('폴더: 폴더를 바꾸면 늦게 온 이전 콜백·로드는 버린다', () => {
  const e = setup();
  e.photo.apply(cfg({ mode: 'folder', folder: 'C:/one' }));
  e.photo.apply(cfg({ mode: 'folder', folder: 'C:/two' }));
  assert.equal(e.requests.length, 2);
  e.requests[0].cb('bgfolder', 'C:/one/late.jpg');          // 늦은 콜백
  assert.equal(e.images.length, 0);
  e.requests[1].cb('bgfolder', 'C:/two/a.jpg');
  e.ok(e.img('file:///C:/two/a.jpg'));
  assert.equal(e.photo.shown(), true);
});

test('폴더 → 사진 모드로 바꾸면 폴더 순환은 멈춘다', () => {
  const e = setup();
  e.photo.apply(cfg({ mode: 'folder', folder: 'C:/pics', interval: 1 }));
  e.requests[0].cb('bgfolder', 'C:/pics/a.jpg'); e.ok(e.img('file:///C:/pics/a.jpg'));
  e.photo.apply(cfg({ mode: 'photo', photo: P1, folder: 'C:/pics', interval: 1 }));
  e.ok(e.img(U1));
  e.setNow(100 + 600); e.photo.tick();
  assert.equal(e.requests.length, 1);
});

test('requestFile이 없는 환경에서도 오류 없이 커버 배경', () => {
  const e = setup({ noRequest: true });
  assert.doesNotThrow(() => e.photo.apply(cfg({ mode: 'folder', folder: 'C:/pics' })));
  assert.equal(e.photo.shown(), false);
  assert.doesNotThrow(() => { e.setNow(100000); e.photo.tick(); });
});

test('알 수 없는 모드 값은 커버로 본다', () => {
  const e = setup();
  e.photo.apply(cfg({ mode: 'video', photo: P1 }));
  assert.equal(e.images.length, 0);
  assert.equal(e.photo.shown(), false);
});

test('토큰: 이전 사진의 오류가 늦게 와도 새로 고른 사진을 지우지 않는다', () => {
  const e = setup();
  const P2 = 'C%3A/p/b.jpg';
  e.photo.apply(cfg({ mode: 'photo', photo: P1 }));
  e.photo.apply(cfg({ mode: 'photo', photo: P2 }));
  e.ok(e.img('file:///' + P2));
  e.bad(e.img(U1));
  assert.equal(e.photo.shown(), true);
  assert.equal(e.body.classList.contains('hasphoto'), true);
});
