import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const L = createRequire(import.meta.url)('../../now-playing/js/lyrics.js');

test('parseLrc: 여러 타임스탬프·형식·정렬', () => {
  const r = L.parseLrc('[ar:가수]\n[ti:제목]\n[00:10.50]둘째\n[00:05.5][00:20]첫째와 넷째\n[01:02.345]마지막\n[00:07]정수 초');
  assert.deepEqual(r.map((x) => [x.time, x.text]), [
    [5.5, '첫째와 넷째'], [7, '정수 초'], [10.5, '둘째'], [20, '첫째와 넷째'], [62.345, '마지막'],
  ]);
});

test('parseLrc: offset(양수면 앞당김), 단어 싱크 태그 제거', () => {
  const r = L.parseLrc('[offset:+500]\n[00:10.00]<00:10.00>안녕 <00:10.50>하세요');
  assert.equal(r.length, 1);
  assert.equal(r[0].time, 9.5);
  assert.equal(r[0].text, '안녕 하세요');
  assert.equal(L.parseLrc('[offset:-1000]\n[00:10.00]가')[0].time, 11);
});

test('parseLrc: 빈 줄은 간주로 남기되 연속 빈 줄은 하나로, 맨 앞 빈 줄은 버린다', () => {
  const r = L.parseLrc('[00:01.00]\n[00:05.00]가\n[00:09.00]\n[00:10.00]\n[00:15.00]나');
  assert.deepEqual(r.map((x) => x.text), ['가', '', '나']);
});

test('cleanTitle: 유튜브식 꼬리표만 지운다', () => {
  assert.equal(L.cleanTitle('Song (feat. Someone)'), 'Song');
  assert.equal(L.cleanTitle('Song [Official Video]'), 'Song');
  assert.equal(L.cleanTitle('Song (Official Audio)'), 'Song');
  assert.equal(L.cleanTitle('Song (Lyrics)'), 'Song');
  assert.equal(L.cleanTitle('Song - Remastered 2011'), 'Song');
  assert.equal(L.cleanTitle('Song - 2011 Remaster'), 'Song');
  assert.equal(L.cleanTitle('  Song  '), 'Song');
  // 다른 녹음이거나 일반 괄호이면 남긴다
  assert.equal(L.cleanTitle('Song - Live'), 'Song - Live');
  assert.equal(L.cleanTitle('Through the Night (밤편지)'), 'Through the Night (밤편지)');
});

test('titleMatch: 괄호 안팎을 나눠 비교', () => {
  assert.ok(L.titleMatch('Through the Night (밤편지)', '밤편지'));
  assert.ok(L.titleMatch('밤편지', 'Through the Night (밤편지)'));
  assert.ok(L.titleMatch('Hello, World!', 'hello world'));
  assert.ok(!L.titleMatch('다른 노래', '밤편지'));
});

const synced = '[00:01.00]가\n[00:05.00]나';
const cand = (o) => ({ id: 1, trackName: '밤편지', artistName: '아이유', albumName: '', duration: 253, instrumental: false, plainLyrics: 'p', syncedLyrics: synced, ...o });

test('pickBest: 밤편지 사례 — 뮤직비디오(282.9초)보다 IU 등록 원본(253초)을 고른다', () => {
  const mv = cand({ id: 10, duration: 282.9 });
  const orig = cand({ id: 20, artistName: 'IU', duration: 253.4 });
  const best = L.pickBest([mv, orig], { title: '밤편지', artist: '아이유', duration: 253 });
  assert.equal(best.candidate.id, 20);
  assert.equal(best.kind, 'synced');
});

test('pickBest: 길이를 아는데 싱크 후보와 7초 넘게 다르면 plain으로 취급', () => {
  const best = L.pickBest([cand({ id: 10, duration: 282.9 })], { title: '밤편지', artist: '아이유', duration: 253 });
  assert.equal(best.kind, 'plain');
});

test('pickBest: 제목이 안 맞으면 제외, 가수도 안 맞고 길이도 모르면 제외', () => {
  assert.equal(L.pickBest([cand({ trackName: '다른 노래' })], { title: '밤편지', artist: '아이유', duration: 253 }), null);
  assert.equal(L.pickBest([cand({ artistName: '누군가' })], { title: '밤편지', artist: '아이유', duration: 0 }), null);
  // 가수가 달라도 길이가 2초 안이면 인정(IU = 아이유)
  assert.ok(L.pickBest([cand({ artistName: 'IU', duration: 254 })], { title: '밤편지', artist: '아이유', duration: 253 }));
  // 가수도 다르고 길이도 2초 넘게 다르면 제외
  assert.equal(L.pickBest([cand({ artistName: 'IU', duration: 262 })], { title: '밤편지', artist: '아이유', duration: 253 }), null);
});

test('pickBest: 길이를 모르면 가수가 맞는 synced를 인정', () => {
  const best = L.pickBest([cand({ duration: 282.9 })], { title: '밤편지', artist: '아이유', duration: 0 });
  assert.equal(best.kind, 'synced');
});

test('pickBest: 연주곡', () => {
  const inst = cand({ instrumental: true, plainLyrics: null, syncedLyrics: null });
  assert.equal(L.pickBest([inst], { title: '밤편지', artist: '아이유', duration: 253 }).kind, 'instrumental');
});

test('pickBest: 가수 토큰 포함 비교', () => {
  assert.ok(L.artistMatch('Artist A, Artist B', 'artist b'));
  assert.ok(L.artistMatch('아이유 (IU)', '아이유'));
  assert.ok(!L.artistMatch('누군가', '아이유'));
});

// ---- 단계 검색(loader) ----
function harness(handler, lookupHandler) {
  const timers = [];
  const results = [];
  const calls = [];
  const lookups = [];
  const env = {
    fetch: async (url) => {
      const params = Object.fromEntries(new URL(url).searchParams);
      calls.push(params);
      const body = handler(params);
      if (body === 'fail') throw new TypeError('Failed to fetch');
      if (typeof body === 'number') return { ok: false, status: body, headers: { get: () => null }, json: async () => [] };
      if (body && body.status) return { ok: false, status: body.status, headers: { get: (k) => (k === 'Retry-After' ? body.retryAfter : null) }, json: async () => [] };
      return { ok: true, status: 200, json: async () => body };
    },
    // 요청 사이 간격(300ms)은 바로 지나간 것으로 친다. 나머지 타이머는 fire(ms)로 직접 울린다.
    setTimeout: (fn, ms) => {
      if (ms === 300) { Promise.resolve().then(fn); return 0; }
      timers.push({ fn, ms }); return timers.length;
    },
    clearTimeout: (id) => { if (timers[id - 1]) timers[id - 1].fn = null; },
    storage: null,
    onResult: (r) => results.push(r),
  };
  if (lookupHandler) {
    env.lookup = async (params) => {
      lookups.push(params);
      const r = lookupHandler(params);
      if (r === 'fail') throw new Error('jsonp failed');
      return r;
    };
  }
  const flush = async () => { for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r)); };
  const fire = async (ms) => { const t = timers.find((x) => x.fn && x.ms === ms); if (t) { const f = t.fn; t.fn = null; f(); } await flush(); };
  return { env, results, calls, lookups, fire, flush, timers };
}

test('loader: 길이를 알면 1단계 결과(뮤직비디오)가 좋은 후보가 아니라 2단계까지 가서 원본을 고른다', async () => {
  const mv = cand({ id: 10, duration: 282.9 });
  const orig = cand({ id: 20, artistName: 'IU', duration: 253.4 });
  const h = harness((p) => (p.artist_name ? [mv] : [mv, orig]));
  const loader = L.createLoader(h.env);
  loader.request({ title: '밤편지', artist: '아이유', duration: 253 });
  assert.equal(h.results.at(-1).status, 'loading');
  await h.fire(800);
  assert.equal(h.calls.length, 2);
  assert.deepEqual(h.calls[0], { track_name: '밤편지', artist_name: '아이유' });
  assert.deepEqual(h.calls[1], { track_name: '밤편지' });
  const r = h.results.at(-1);
  assert.equal(r.status, 'ready'); assert.equal(r.kind, 'synced');
  assert.ok(Math.abs(r.duration - 253.4) < 0.01);
});

test('loader: 길이가 나중에 도착하면 이미 받은 후보에서 다시 고르고 다음 단계를 이어간다', async () => {
  const mv = cand({ id: 10, duration: 282.9 });
  const orig = cand({ id: 20, artistName: 'IU', duration: 253.4 });
  const h = harness((p) => (p.artist_name ? [mv] : [mv, orig]));
  const loader = L.createLoader(h.env);
  loader.request({ title: '밤편지', artist: '아이유', duration: 0 });
  await h.fire(800);
  assert.equal(h.calls.length, 1);                       // 길이를 모르니 뮤직비디오가 "좋은 후보"
  assert.ok(Math.abs(h.results.at(-1).duration - 282.9) < 0.01);
  loader.setDuration(253);
  await h.flush();
  assert.equal(h.calls.length, 2);
  assert.ok(Math.abs(h.results.at(-1).duration - 253.4) < 0.01);
});

test('loader: 곡이 바뀌면 이전 요청의 늦은 결과는 버린다', async () => {
  let release;
  const gate = new Promise((r) => { release = r; });
  const h = harness((p) => (p.track_name === 'A' ? [cand({ id: 1, trackName: 'A', artistName: 'x' })] : []));
  const origFetch = h.env.fetch;
  let n = 0;
  h.env.fetch = async (url, o) => { if (n++ === 0) await gate; return origFetch(url, o); };
  const loader = L.createLoader(h.env);
  loader.request({ title: 'A', artist: 'x', duration: 0 });
  await h.fire(800);                                   // A의 요청이 대기 중
  loader.request({ title: 'B', artist: 'y', duration: 0 });
  release();                                           // A의 응답이 뒤늦게 도착
  await h.flush();
  assert.ok(!h.results.some((r) => r.status === 'ready'), 'A의 가사가 표시되면 안 돼요');
  await h.fire(800);
  assert.equal(h.results.at(-1).status, 'none');
});

test('loader: 네트워크 실패는 4초·12초 조용히 재시도한 뒤에야 offline, 60초 뒤 재시도', async () => {
  let fail = true;
  const orig = cand({ id: 20 });
  const h = harness(() => (fail ? 'fail' : [orig]));
  const loader = L.createLoader(h.env);
  loader.request({ title: '밤편지', artist: '아이유', duration: 253 });
  await h.fire(800);
  assert.equal(h.results.at(-1).status, 'loading', '아직 조용히 기다리는 중');
  await h.fire(4000);
  assert.equal(h.results.at(-1).status, 'loading');
  await h.fire(12000);
  assert.equal(h.calls.length, 3);
  assert.equal(h.results.at(-1).status, 'offline');
  assert.ok(h.timers.some((t) => t.fn && t.ms === 60000));
  fail = false;
  await h.fire(60000);
  assert.equal(h.results.at(-1).status, 'ready');
});

test('loader: 끄면 요청을 보내지 않는다', async () => {
  const h = harness(() => []);
  const loader = L.createLoader(h.env);
  loader.setEnabled(false);
  loader.request({ title: 'A', artist: 'b', duration: 0 });
  await h.fire(800);
  assert.equal(h.calls.length, 0);
  assert.equal(h.results.at(-1).status, 'idle');
});

test('loader: 캐시는 localStorage 키 nowplaying.lyrics.v2, 최대 50곡', async () => {
  const store = new Map();
  const storage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
  const h = harness((p) => [cand({ id: 1, trackName: p.track_name, artistName: 'x', duration: 100 })]);
  h.env.storage = storage;
  const loader = L.createLoader(h.env);
  for (let i = 0; i < 55; i++) {
    loader.request({ title: 'song' + i, artist: 'x', duration: 100 });
    await h.fire(800);
  }
  const list = JSON.parse(store.get('nowplaying.lyrics.v2'));
  assert.equal(list.length, 50);
  assert.ok(list[49].k.startsWith('song54'));
  const before = h.calls.length;
  loader.request({ title: 'song54', artist: 'x', duration: 100 });
  await h.fire(800);
  assert.equal(h.calls.length, before); // 캐시 적중
});

// ---- 정확도(틀린 가사를 띄우느니 안 띄운다) ----
const q0 = { title: '밤편지', artist: '아이유', duration: 253 };

test('12: 같은 문자 체계인데 가수가 다르면 길이가 같아도 제외, 표기 차이(아이유/IU)만 허용', () => {
  assert.equal(L.pickBest([cand({ trackName: 'Hello', artistName: 'Someone', duration: 200 })], { title: 'Hello', artist: 'Other Guy', duration: 200 }), null);
  assert.equal(L.pickBest([cand({ artistName: '다른가수', duration: 253 })], q0), null);
  assert.ok(L.pickBest([cand({ artistName: 'IU', duration: 253 })], q0));
  assert.ok(L.scriptsDiffer('IU', '아이유'));
  assert.ok(!L.scriptsDiffer('Someone', 'Other Guy'));
});

test('13: 후보 가수 이름이 곡 제목 안에 있으면 일치(라틴 4글자 미만은 단어 단위)', () => {
  assert.ok(L.artistInTitle('IU', '[MV] IU(아이유) _ 밤편지'));
  assert.ok(!L.artistInTitle('iu', 'aquarium'));
  assert.ok(L.artistInTitle('Taylor Swift', 'Taylor Swift - Love Story'));
  const c = cand({ artistName: 'IU', duration: 282.9 });
  assert.ok(L.pickBest([c], { title: '밤편지', rawTitle: '[MV] IU(아이유) _ 밤편지', artist: '채널명', duration: 0 }));
  assert.equal(L.pickBest([cand({ artistName: 'iu', trackName: 'aquarium' })], { title: 'aquarium', artist: '채널명', duration: 0 }), null);
});

test('14: 부분 포함 후보는 정확 일치보다 낮은 점수, 길이 차 7초 초과면 제외', () => {
  const exact = { id: 1, trackName: 'Love', artistName: 'A', duration: 200, plainLyrics: 'p', syncedLyrics: synced };
  const part = { id: 2, trackName: 'Love Story', artistName: 'A', duration: 200, plainLyrics: 'p', syncedLyrics: synced };
  const q = { title: 'Love', artist: 'A', duration: 200 };
  assert.equal(L.pickBest([part, exact], q).candidate.id, 1);
  assert.equal(L.pickBest([part], q).candidate.id, 2);
  assert.equal(L.pickBest([{ ...part, duration: 215 }], q), null);
  assert.equal(L.titleLevel('Through the Night (밤편지)', '밤편지'), 2);
  assert.equal(L.titleLevel('사랑했지만', '사랑'), 1);
});

test('YouTube Music 한국어판 가수: "식케이 (Sik-K) 및 Lil Moshpit"', () => {
  const A = '식케이 (Sik-K) 및 Lil Moshpit';
  assert.ok(L.artistMatch('식케이', A));
  assert.ok(L.artistMatch('Sik-K', A));
  assert.ok(L.artistMatch('Lil Moshpit', A));
  assert.ok(!L.artistMatch('다른가수', A));
  const c = { id: 5, trackName: '곡', artistName: 'Sik-K', duration: 180, plainLyrics: 'p', syncedLyrics: synced };
  assert.ok(L.pickBest([c], { title: '곡', artist: A, duration: 180 }));
});

test('가수가 여러 명이면 전체 → 라틴 → 한글 표기 순으로 검색 단계가 들어가고 요청은 최대 7번', () => {
  const st = L.stagesFor({ title: '곡', artist: '식케이 (Sik-K) 및 Lil Moshpit' });
  assert.deepEqual(st[0], { track_name: '곡', artist_name: '식케이 (Sik-K) 및 Lil Moshpit' });
  assert.deepEqual(st[1], { track_name: '곡', artist_name: 'Sik-K' });
  assert.deepEqual(st[2], { track_name: '곡', artist_name: '식케이' });
  assert.ok(st.length <= 7);
  assert.ok(L.stagesFor({ title: 'A - B', artist: 'X (Y) 및 Z' }).length <= 7);
  assert.equal(L.stagesFor({ title: '밤편지', artist: '아이유' }).length, 3);
});

test('15: 캐시 적중 뒤 길이가 3초 넘게 다르게 도착하면 다시 검색', async () => {
  const store = new Map();
  const storage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
  const other = cand({ id: 30, duration: 253.2 });
  const h = harness(() => [other]);
  h.env.storage = storage;
  store.set('nowplaying.lyrics.v2', JSON.stringify([{ k: L.norm('밤편지') + '|' + L.norm('아이유'), kind: 'synced', text: synced, dur: 282.9 }]));
  const loader = L.createLoader(h.env);
  loader.request({ title: '밤편지', artist: '아이유', duration: 0 });
  await h.fire(800);
  assert.equal(h.calls.length, 0);                       // 캐시 적중
  loader.setDuration(283);                               // 캐시 길이와 같으면 그대로
  await h.flush();
  assert.equal(h.calls.length, 0);
  loader.request({ title: '밤편지', artist: '아이유', duration: 0 });
  await h.fire(800);
  loader.setDuration(253);                               // 3초 넘게 다르다
  await h.flush();
  assert.ok(h.calls.length >= 1);
  assert.ok(Math.abs(h.results.at(-1).duration - 253.2) < 0.01);
});

/* ---------- 단어 싱크(lyricsfile) ---------- */

const YAML = [
  "version: '1.0'",
  'metadata:',
  '  title: 지어낸 곡',
  'lines:',
  '- text: 가나 다라, ',
  '  start_ms: 1000',
  '  end_ms: 2400',
  '  words:',
  "  - text: '가나 '",
  '    start_ms: 1000',
  '  - text: "다라, "',
  '    start_ms: 1800',
  '  - text: 마',
  '    start_ms: 2400',
  '- text: ""',
  '  start_ms: 4000',
  '  end_ms: 4000',
  '- text: 바사',
  '  start_ms: 12000',
  '  end_ms: 13000',
  '  words:',
  "  - text: 'it''s '",
  '    start_ms: 12000',
  '  - text: 아자',
  '    start_ms: 13000',
  'plain: |-',
  '  지어낸 곡',
  '  본문',
].join('\n');

test('parseLyricsfile: 따옴표 3종, 단어 끝 = 다음 단어 시작, 마지막 단어는 글자 수로 추정', () => {
  const r = L.parseLyricsfile(YAML);
  assert.equal(r.length, 3);
  assert.deepEqual(r[0].words.map((w) => w.text), ['가나 ', '다라, ', '마']);
  assert.deepEqual(r[0].words.map((w) => w.s), [1, 1.8, 2.4]);
  assert.equal(r[0].words[0].e, 1.8);
  assert.equal(r[0].words[1].e, 2.4);
  // 마지막 단어: end_ms(2.4)가 시작과 같으면 0.25 + 0.08×1글자
  assert.ok(Math.abs(r[0].words[2].e - 2.73) < 1e-9);
  assert.equal(r[0].text, '가나 다라, 마');
  assert.equal(r[1].text, '');
  assert.equal(r[1].words, undefined);
  assert.equal(r[2].words[0].text, "it's ");
  // 다음 줄 시작을 넘지 않는다, 한 줄의 마지막 단어는 end_ms를 쓰되 1.5초 상한
  assert.ok(r[2].words[1].e <= 14.5 + 1e-9);
});

test('parseLyricsfile: 단어 사이가 길어도 단어 끝은 시작+1.5초', () => {
  const y = "lines:\n- text: a b\n  start_ms: 0\n  words:\n  - text: 'a '\n    start_ms: 0\n  - text: b\n    start_ms: 9000\n";
  const r = L.parseLyricsfile(y);
  assert.equal(r[0].words[0].e, 1.5);
});

test('parseLyricsfile: 들여쓴 lines, 단어 없는 줄만 있으면 null, 깨진 입력은 null', () => {
  const indented = "lines:\n  - text: 가\n    start_ms: 500\n    words:\n    - text: 가\n      start_ms: 500\n";
  assert.equal(L.parseLyricsfile(indented)[0].words[0].s, 0.5);
  assert.equal(L.parseLyricsfile("lines:\n- text: 가\n  start_ms: 500\n  end_ms: 900\n"), null);
  assert.equal(L.parseLyricsfile(''), null);
  assert.equal(L.parseLyricsfile(null), null);
  assert.equal(L.parseLyricsfile('plain: 가\n'), null);
  assert.equal(L.parseLyricsfile("lines:\n- text: 'ab\n  start_ms: 1\n  words:\n  - text: a\n    start_ms: 1\n"), null);
  assert.equal(L.parseLyricsfile("lines:\n- text: 가\n  start_ms: x\n  words:\n  - text: 가\n    start_ms: 1\n"), null);
  assert.equal(L.parseLyricsfile("lines:\n- text: 가\n  words:\n  - text: 가\n    start_ms: 1\n"), null);
  assert.equal(L.parseLyricsfile("lines:\n- text: |\n   긴\n  start_ms: 1\n"), null);
});

const mk = (id, artist, dur, extra) => Object.assign({
  id, trackName: '지어낸 곡', artistName: artist, duration: dur, instrumental: false,
  plainLyrics: '가\n나', syncedLyrics: '[00:01.00]가\n[00:05.00]나',
}, extra || {});

test('pickBest: 길이가 같은 후보끼리는 단어 싱크가 이긴다, 가수 불일치는 못 뒤집는다', () => {
  const q = { title: '지어낸 곡', artist: '지어낸 가수', duration: 100 };
  const line = mk(1, '지어낸 가수', 100);
  const word = mk(2, '지어낸 가수', 102.5, { hasWordSync: true, lyricsfile: YAML });
  const best = L.pickBest([line, word], q);
  assert.equal(best.candidate.id, 2);
  assert.ok(best.wordLines && best.wordLines.length === 3);
  // 길이 차 3초 초과면 가산점 없음
  assert.equal(L.pickBest([line, mk(3, '지어낸 가수', 104, { hasWordSync: true, lyricsfile: YAML })], q).candidate.id, 1);
  // 다른 가수의 단어 싱크는 고르지 않는다
  assert.equal(L.pickBest([line, mk(4, '완전히 다른 사람', 100, { hasWordSync: true, lyricsfile: YAML })], q).candidate.id, 1);
  // lyricsfile이 깨져 있으면 줄 싱크로
  const broken = mk(5, '지어낸 가수', 100, { hasWordSync: true, lyricsfile: 'lines:\n- 뭔가 이상\n' });
  const b = L.pickBest([broken], q);
  assert.equal(b.wordLines, null);
  assert.equal(b.kind, 'synced');
});

test('loader: 단어 싱크 결과는 wordSync 줄로 나오고, 캐시에는 해석한 줄만 들어가며 다시 읽힌다', async () => {
  const store = new Map();
  const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
  const cand = mk(2, '지어낸 가수', 100, { hasWordSync: true, lyricsfile: YAML });
  let calls = 0;
  const env = (onResult) => ({
    fetch: async () => { calls++; return { ok: true, status: 200, json: async () => [cand] }; },
    setTimeout: (fn, ms) => setTimeout(fn, Math.min(ms, 5)), clearTimeout,
    storage, onResult,
  });
  const first = await new Promise((resolve) => {
    L.createLoader(env((r) => { if (r.status !== 'loading') resolve(r); })).request({ title: '지어낸 곡', artist: '지어낸 가수', duration: 100 });
  });
  assert.equal(first.wordSync, true);
  assert.equal(first.lines[0].words.length, 3);
  const saved = store.get('nowplaying.lyrics.v2');
  assert.ok(!saved.includes('plain:') && !saved.includes('metadata'), '원문 YAML은 캐시에 넣지 않는다');
  const before = calls;
  const second = await new Promise((resolve) => {
    L.createLoader(env((r) => { if (r.status !== 'loading') resolve(r); })).request({ title: '지어낸 곡', artist: '지어낸 가수', duration: 100 });
  });
  assert.equal(calls, before, '캐시 적중이면 요청 없음');
  assert.equal(second.wordSync, true);
  assert.deepEqual(second.lines[0].words.map((w) => w.text), ['가나 ', '다라, ', '마']);
});
