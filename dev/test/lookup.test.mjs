// 가수 표기 단계·제목 번역(iTunes) 단계·재시도·캐시 v2. 가사 본문은 지어낸 짧은 문자열만 쓴다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const L = createRequire(import.meta.url)('../../now-playing/js/lyrics.js');

const SYNCED = '[00:01.00]가\n[00:05.00]나';
const mkc = (o) => ({ id: 1, trackName: 'Cherry Blossom Ending', artistName: 'Busker Busker', albumName: '', duration: 261, instrumental: false, plainLyrics: 'p', syncedLyrics: SYNCED, ...o });
const inst = (o) => mkc({ instrumental: true, plainLyrics: null, syncedLyrics: null, ...o });
const itune = (o) => ({ trackName: 'Cherry Blossom Ending', artistName: 'Busker Busker', artistId: 10, trackTimeMillis: 261000, ...o });
// iTunes 가짜: entity=musicArtist면 가수 검색 결과, 아니면 노래 검색 결과
const ARTIST = { artistName: 'Busker Busker', artistId: 10 };
const lk = (songs, artists = [ARTIST]) => (p) => (p.entity === 'musicArtist' ? artists : songs);

function harness(handler, lookupHandler, storage = null) {
  const timers = [], results = [], calls = [], lookups = [];
  const env = {
    fetch: async (url) => {
      const params = Object.fromEntries(new URL(url).searchParams);
      calls.push(params);
      const body = handler(params);
      if (body === 'fail') throw new TypeError('Failed to fetch');
      if (body && body.status) return { ok: false, status: body.status, headers: { get: (k) => (k === 'Retry-After' ? body.retryAfter : null) }, json: async () => [] };
      return { ok: true, status: 200, json: async () => body };
    },
    setTimeout: (fn, ms) => {
      if (ms === 300) { Promise.resolve().then(fn); return 0; }     // 요청 사이 간격은 바로 지나간 것으로 친다
      timers.push({ fn, ms }); return timers.length;
    },
    clearTimeout: (id) => { if (timers[id - 1]) timers[id - 1].fn = null; },
    storage,
    onResult: (r) => results.push(r),
  };
  if (lookupHandler) {
    env.lookup = async (params) => {
      lookups.push(params);
      const r = await lookupHandler(params);
      if (r === 'fail') throw new Error('jsonp failed');
      return r;
    };
  }
  const flush = async () => { for (let i = 0; i < 25; i++) await new Promise((r) => setImmediate(r)); };
  const fire = async (ms) => { const t = timers.find((x) => x.fn && x.ms === ms); if (t) { const f = t.fn; t.fn = null; f(); } await flush(); };
  return { env, results, calls, lookups, fire, flush, timers, last: () => results.at(-1) };
}

const memStorage = () => {
  const store = new Map();
  return { store, getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
};

/* ---------- 가수 표기 단계 ---------- */

test('표기 단계: 전체 → 라틴 → 한글 → 제목만 순서, 중복 요청 없음', () => {
  const t = (a) => L.stagesFor({ title: '곡', artist: a });
  assert.deepEqual(t('아이유(IU)').slice(0, 4), [
    { track_name: '곡', artist_name: '아이유(IU)' }, { track_name: '곡', artist_name: 'IU' },
    { track_name: '곡', artist_name: '아이유' }, { track_name: '곡' }]);
  assert.deepEqual(t('DAY6 (데이식스)').slice(0, 4), [
    { track_name: '곡', artist_name: 'DAY6 (데이식스)' }, { track_name: '곡', artist_name: 'DAY6' },
    { track_name: '곡', artist_name: '데이식스' }, { track_name: '곡' }]);
  // 표기가 하나뿐이면 요청도 하나
  assert.deepEqual(t('아이유').slice(0, 2), [{ track_name: '곡', artist_name: '아이유' }, { track_name: '곡' }]);
  assert.deepEqual(t('Queen').slice(0, 2), [{ track_name: '곡', artist_name: 'Queen' }, { track_name: '곡' }]);
  for (const a of ['아이유(IU)', 'X (Y) 및 Z', 'A, B', '']) {
    const st = L.stagesFor({ title: 'A - B', artist: a });
    assert.ok(st.length <= 7);
    assert.equal(new Set(st.map((x) => JSON.stringify(x))).size, st.length);
  }
});

test('표기 단계: 좋은 후보(synced, 길이 차 3초 이내)가 나오면 바로 멈춘다', async () => {
  const h = harness((p) => (p.artist_name === 'IU' ? [mkc({ id: 5, trackName: '곡', artistName: 'IU', duration: 200 })] : []));
  const loader = L.createLoader(h.env);
  loader.request({ title: '곡', artist: '아이유(IU)', duration: 200 });
  await h.fire(800);
  assert.deepEqual(h.calls.map((c) => c.artist_name), ['아이유(IU)', 'IU']);
  assert.equal(h.last().status, 'ready');
});

test('표기 단계: 길이를 모르면 synced 후보 하나로 바로 멈춘다', async () => {
  const h = harness(() => [mkc({ trackName: '곡', artistName: '아이유' })]);
  const loader = L.createLoader(h.env);
  loader.request({ title: '곡', artist: '아이유', duration: 0 });
  await h.fire(800);
  assert.equal(h.calls.length, 1);
  assert.equal(h.last().kind, 'synced');
});

/* ---------- iTunes 제목 번역 ---------- */

const Q = { title: '벚꽃 엔딩', rawTitle: '벚꽃 엔딩', artist: '버스커 버스커', duration: 261 };

test('번역 단계: 못 찾으면 iTunes로 영어 제목을 얻어 다시 찾고, 번역 제목·가수로 평가한다', async () => {
  const found = mkc({ id: 7 });
  const h = harness((p) => (p.track_name === 'Cherry Blossom Ending' ? [found] : []), lk([itune()]));
  const loader = L.createLoader(h.env);
  loader.request({ ...Q });
  await h.fire(800);
  assert.equal(h.lookups.length, 2, '가수 검색 1번 + 노래 검색 1번');
  assert.equal(h.lookups[0].entity, 'musicArtist');
  assert.equal(h.lookups[0].term, '버스커 버스커');
  assert.equal(h.lookups[1].entity, 'song');
  assert.equal(h.lookups[1].country, 'US');
  assert.equal(h.lookups[1].lang, 'en_us');
  assert.equal(h.lookups[1].term, '벚꽃 엔딩', '제목만으로 검색');
  assert.equal(h.lookups[1].limit, '25');
  const r = h.last();
  assert.equal(r.status, 'ready'); assert.equal(r.kind, 'synced');
  assert.equal(r.info.viaTitle, true);
  assert.deepEqual(h.calls.at(-1), { track_name: 'Cherry Blossom Ending', artist_name: 'Busker Busker' });
  assert.ok(h.calls.length <= 7);
});

test('번역 단계: 가수 포함 검색에 없으면 제목만으로 다시 찾는다', async () => {
  const h = harness((p) => (p.track_name === 'Cherry Blossom Ending' && !p.artist_name ? [mkc({ id: 7 })] : []), lk([itune()]));
  const loader = L.createLoader(h.env);
  loader.request({ ...Q });
  await h.fire(800);
  assert.deepEqual(h.calls.slice(-2), [{ track_name: 'Cherry Blossom Ending', artist_name: 'Busker Busker' }, { track_name: 'Cherry Blossom Ending' }]);
  assert.equal(h.last().status, 'ready');
});

test('번역 단계: 좋은 후보가 이미 있으면 iTunes를 부르지 않는다', async () => {
  const h = harness(() => [mkc({ trackName: '벚꽃 엔딩', artistName: '버스커 버스커' })], lk([itune()]));
  const loader = L.createLoader(h.env);
  loader.request({ ...Q });
  await h.fire(800);
  assert.equal(h.lookups.length, 0);
  assert.equal(h.last().status, 'ready');
});

test('번역 단계: 싱크 없는 가사(plain)만 있어도 시도하고, 더 좋은 번역 후보를 고른다', async () => {
  const plainOrig = mkc({ id: 1, trackName: '벚꽃 엔딩', artistName: '버스커 버스커', syncedLyrics: null });
  const h = harness((p) => (p.track_name === 'Cherry Blossom Ending' ? [mkc({ id: 2 })] : p.track_name === '벚꽃 엔딩' ? [plainOrig] : []), lk([itune()]));
  const loader = L.createLoader(h.env);
  loader.request({ ...Q });
  await h.fire(800);
  assert.equal(h.lookups.length, 2);
  assert.equal(h.last().kind, 'synced');
  assert.equal(h.last().info.viaTitle, true);
});

test('번역 단계: 곡 길이를 모르면 실행하지 않고(못 찾음도 기억하지 않고), 길이가 나중에 오면 이어서 실행', async () => {
  const h = harness((p) => (p.track_name === 'Cherry Blossom Ending' ? [mkc({ id: 7 })] : []), lk([itune()]));
  const loader = L.createLoader(h.env);
  loader.request({ ...Q, duration: 0 });
  await h.fire(800);
  assert.equal(h.lookups.length, 0);
  assert.equal(h.last().status, 'none');
  loader.setDuration(261);
  await h.flush();
  assert.equal(h.lookups.length, 2);
  assert.equal(h.last().status, 'ready');
  assert.equal(h.last().info.viaTitle, true);
  // 길이를 모르고 끝난 "못 찾음"은 기억하지 않는다
  const h2 = harness(() => [], lk([]));
  const l2 = L.createLoader(h2.env);
  l2.request({ ...Q, duration: 0 });
  await h2.fire(800);
  const n = h2.calls.length;
  assert.ok(n > 0);
  l2.request({ ...Q, duration: 0 });
  await h2.fire(800);
  assert.ok(h2.calls.length > n, '다시 요청해야 한다');
});

test('번역 단계: 길이를 알고 끝난 "못 찾음"은 기억한다', async () => {
  const h = harness(() => [], lk([]));
  const loader = L.createLoader(h.env);
  loader.request({ ...Q });
  await h.fire(800);
  assert.equal(h.last().status, 'none');
  const n = h.calls.length;
  loader.request({ ...Q });
  await h.fire(800);
  assert.equal(h.calls.length, n);
  assert.equal(h.last().status, 'none');
});

test('pickItunes: 엉뚱한 결과 거절 — 맞지?/Siren Remix 197초, 재생 곡과 길이가 다름, inst/live/cover/remix', () => {
  const q = { title: '맞지?', rawTitle: '맞지?', artist: '언에듀케이티드 키드', duration: 230 };
  assert.equal(L.pickItunes([itune({ trackName: 'Siren - Remix', artistName: 'Unknown', trackTimeMillis: 197000 })], q), null);
  // 길이가 2초 넘게 다르면 거절, 2초 이내면 통과
  const q2 = { ...Q };
  const AL = L.makeAlias([ARTIST], Q.artist);
  assert.equal(L.pickItunes([itune({ trackTimeMillis: 264000 })], q2, AL), null);
  assert.equal(L.pickItunes([itune({ trackTimeMillis: 262900 })], q2, AL).title, 'Cherry Blossom Ending');
  for (const bad of ['Cherry Blossom Ending (Inst.)', 'Cherry Blossom Ending (Instrumental)', 'Cherry Blossom Ending MR', 'Cherry Blossom Ending (Live)', 'Cherry Blossom Ending - Cover', 'Cherry Blossom Ending (Remix)', 'Cherry Blossom Ending (Karaoke Version)']) {
    assert.equal(L.pickItunes([itune({ trackName: bad })], q2, AL), null, bad);
  }
  // 원래 제목에 있으면 허용
  assert.ok(L.pickItunes([itune({ trackName: 'Song (Live)' })], { ...q2, title: '노래 (Live)', rawTitle: '노래 (Live)' }, AL));
  // 가수가 다르고 문자 체계도 같으면 거절, 표기만 다르면 통과, 첫 조건 맞는 결과를 고른다
  assert.equal(L.pickItunes([itune({ artistName: '다른가수', artistId: 77 })], q2, AL), null);
  assert.ok(L.pickItunes([itune({ artistName: 'IU' })], { ...q2, artist: '아이유(IU)' }, AL));
  const pick = L.pickItunes([itune({ trackName: 'Wrong (Remix)' }), itune({ trackName: 'Right' }), itune({ trackName: 'Later' })], q2, AL);
  assert.equal(pick.title, 'Right');
  // 길이를 모르면 고르지 않는다
  assert.equal(L.pickItunes([itune()], { ...q2, duration: 0 }, AL), null);
  assert.equal(L.pickItunes(null, q2, AL), null);
});

test('번역 단계: 엉뚱한 iTunes 결과(Siren Remix 197초)는 쓰지 않고 LRCLIB도 더 부르지 않는다', async () => {
  const h = harness(() => [], lk([{ trackName: 'Siren - Remix', artistName: 'Unknown', artistId: 99, trackTimeMillis: 197000 }], []));
  const loader = L.createLoader(h.env);
  loader.request({ title: '맞지?', rawTitle: '맞지?', artist: '언에듀케이티드 키드', duration: 230 });
  await h.fire(800);
  assert.equal(h.lookups.length, 2);
  assert.ok(!h.calls.some((c) => c.track_name === 'Siren'));
  assert.equal(h.last().status, 'none');
});

test('번역 후보는 재생 곡과 길이 차 3초 이내가 필수 — 길이가 다르거나 없으면 버린다', async () => {
  for (const dur of [270, 0]) {
    const h = harness((p) => (p.track_name === 'Cherry Blossom Ending' ? [mkc({ id: 7, duration: dur })] : []), lk([itune()]));
    const loader = L.createLoader(h.env);
    loader.request({ ...Q });
    await h.fire(800);
    assert.equal(h.last().status, 'none', 'duration=' + dur);
  }
});

test('번역 후보의 가수가 번역 가수와 다르면 버린다', async () => {
  const h = harness((p) => (p.track_name === 'Cherry Blossom Ending' ? [mkc({ id: 7, artistName: 'Someone Else' })] : []), lk([itune()]));
  const loader = L.createLoader(h.env);
  loader.request({ ...Q });
  await h.fire(800);
  assert.equal(h.last().status, 'none');
});

test('번역 단계: iTunes 조회가 실패하면 조용히 건너뛰고 못 찾음은 기억하지 않는다', async () => {
  const h = harness(() => [], () => 'fail');
  const loader = L.createLoader(h.env);
  loader.request({ ...Q });
  await h.fire(800);
  assert.equal(h.last().status, 'none');
  assert.ok(!h.results.some((r) => r.status === 'offline'));
  const n = h.calls.length;
  loader.request({ ...Q });
  await h.fire(800);
  assert.ok(h.calls.length > n);
});

test('요청 한도: LRCLIB 최대 7번 + iTunes 2번(가수, 노래)', async () => {
  const h = harness(() => [], lk([itune()]));
  const loader = L.createLoader(h.env);
  loader.request({ title: '가수 - 곡', rawTitle: '가수 - 곡', artist: 'DAY6 (데이식스) 및 누군가', duration: 261 });
  await h.fire(800);
  assert.ok(h.calls.length <= 7, String(h.calls.length));
  assert.ok(h.lookups.length <= 2);
  const keys = h.calls.map((c) => JSON.stringify(c));
  assert.equal(new Set(keys).size, keys.length, '중복 요청 없음');
});

test('titlelookup 끄기: iTunes 요청을 하지 않고, 값이 바뀌면 현재 곡을 다시 찾는다', async () => {
  const h = harness((p) => (p.track_name === 'Cherry Blossom Ending' ? [mkc({ id: 7 })] : []), lk([itune()]));
  const loader = L.createLoader(h.env);
  loader.setTitleLookup(false);
  loader.request({ ...Q });
  await h.fire(800);
  assert.equal(h.lookups.length, 0);
  assert.equal(h.last().status, 'none');
  loader.setTitleLookup(true);
  assert.equal(h.last().status, 'loading');
  await h.fire(800);
  assert.equal(h.lookups.length, 2);
  assert.equal(h.last().status, 'ready');
  loader.setTitleLookup(true);                 // 같은 값이면 아무 일도 없다
  assert.equal(h.last().status, 'ready');
});

test('곡이 바뀌면 늦게 도착한 lookup 결과는 무시한다', async () => {
  let release;
  const gate = new Promise((r) => { release = r; });
  const h = harness((p) => (p.track_name === 'Cherry Blossom Ending' ? [mkc({ id: 7 })] : []), async (p) => { await gate; return p.entity === 'musicArtist' ? [ARTIST] : [itune()]; });
  const loader = L.createLoader(h.env);
  loader.request({ ...Q });
  await h.fire(800);                            // lookup 대기 중
  assert.equal(h.lookups.length, 1);
  const before = h.calls.length;
  loader.request({ title: '다른 곡', rawTitle: '다른 곡', artist: '누군가', duration: 100 });
  release();
  await h.flush();
  assert.equal(h.calls.length, before, '이전 곡의 번역 검색이 나가면 안 돼요');
  assert.ok(!h.results.some((r) => r.status === 'ready'));
});

/* ---------- 연주곡 오판 ---------- */

test('연주곡: 같은 곡의 가사 후보가 뒤 단계에서 나오면 연주곡이라 하지 않는다(Tik Tak Tok)', async () => {
  const real = mkc({ id: 3, trackName: 'Tik Tak Tok', artistName: '실리카겔', duration: 240 });
  const h = harness((p) => (p.artist_name ? [inst({ id: 2, trackName: 'Tik Tak Tok', artistName: '실리카겔', duration: 240 })] : [real]));
  const loader = L.createLoader(h.env);
  loader.request({ title: 'Tik Tak Tok', artist: '실리카겔', duration: 240 });
  await h.fire(800);
  assert.equal(h.calls.length, 2);
  assert.equal(h.last().status, 'ready');
});

test('연주곡: 길이를 아는데 길이가 3초 넘게 다른 연주곡 항목은 인정하지 않는다', async () => {
  const wrongLen = inst({ id: 2, trackName: 'Tik Tak Tok', artistName: '실리카겔', duration: 100 });
  const h = harness(() => [wrongLen], lk([]));
  const loader = L.createLoader(h.env);
  loader.request({ title: 'Tik Tak Tok', artist: '실리카겔', duration: 240 });
  await h.fire(800);
  assert.equal(h.last().status, 'none');
  // 길이가 맞으면 인정, 번역 단계까지 끝낸 뒤에만
  const ok = inst({ id: 2, trackName: 'Tik Tak Tok', artistName: '실리카겔', duration: 241 });
  const h2 = harness(() => [ok], lk([]));
  const l2 = L.createLoader(h2.env);
  l2.request({ title: 'Tik Tak Tok', artist: '실리카겔', duration: 240 });
  await h2.fire(800);
  assert.equal(h2.last().status, 'instrumental');
  assert.ok(h2.lookups.length >= 1, '남은 단계를 끝까지 해 본 뒤에 연주곡을 낸다');
});

test('연주곡: 번역 단계에서 가사가 나오면 연주곡보다 가사', async () => {
  const ok = inst({ id: 2, trackName: '벚꽃 엔딩', artistName: '버스커 버스커', duration: 261 });
  const h = harness((p) => (p.track_name === 'Cherry Blossom Ending' ? [mkc({ id: 9 })] : [ok]), lk([itune()]));
  const loader = L.createLoader(h.env);
  loader.request({ ...Q });
  await h.fire(800);
  assert.equal(h.last().status, 'ready');
});

/* ---------- 재시도 ---------- */

test('429: 4초 뒤 조용히 다시 시도(Retry-After가 있으면 그 값, 최대 60초)', async () => {
  let n = 0;
  const h = harness(() => (n++ === 0 ? { status: 429 } : [mkc({ trackName: '곡', artistName: '아이유' })]));
  const loader = L.createLoader(h.env);
  loader.request({ title: '곡', artist: '아이유', duration: 253 });
  await h.fire(800);
  assert.ok(h.timers.some((t) => t.fn && t.ms === 4000));
  assert.ok(!h.results.some((r) => r.status === 'offline'));
  await h.fire(4000);
  assert.equal(h.last().status, 'ready');
  assert.deepEqual(h.calls[0], h.calls[1], '같은 요청을 다시 보낸다');

  let m = 0;
  const h2 = harness(() => (m++ === 0 ? { status: 429, retryAfter: '7' } : [mkc({ trackName: '곡', artistName: '아이유' })]));
  const l2 = L.createLoader(h2.env);
  l2.request({ title: '곡', artist: '아이유', duration: 253 });
  await h2.fire(800);
  assert.ok(h2.timers.some((t) => t.fn && t.ms === 7000));
  await h2.fire(7000);
  assert.equal(h2.last().status, 'ready');

  let k = 0;
  const h3 = harness(() => (k++ === 0 ? { status: 429, retryAfter: '600' } : [mkc({ trackName: '곡', artistName: '아이유' })]));
  const l3 = L.createLoader(h3.env);
  l3.request({ title: '곡', artist: '아이유', duration: 253 });
  await h3.fire(800);
  assert.ok(h3.timers.some((t) => t.fn && t.ms === 60000));
});

test('5xx도 4초 → 12초 재시도, 그 밖의 4xx는 조용한 재시도 없이 바로 안내', async () => {
  let n = 0;
  const h = harness(() => (n++ < 2 ? { status: 503 } : [mkc({ trackName: '곡', artistName: '아이유' })]));
  const loader = L.createLoader(h.env);
  loader.request({ title: '곡', artist: '아이유', duration: 253 });
  await h.fire(800);
  await h.fire(4000);
  assert.ok(h.timers.some((t) => t.fn && t.ms === 12000));
  await h.fire(12000);
  assert.equal(h.last().status, 'ready');
  const h2 = harness(() => ({ status: 400 }));
  const l2 = L.createLoader(h2.env);
  l2.request({ title: '곡', artist: '아이유', duration: 253 });
  await h2.fire(800);
  assert.equal(h2.last().status, 'offline');
  assert.equal(h2.calls.length, 1);
});

test('단계가 끝내 실패해도 이미 모은 후보가 쓸 만하면 그것을 쓴다(offline 안내 없이)', async () => {
  const plain = mkc({ trackName: '곡', artistName: '아이유', syncedLyrics: null });
  const h = harness((p) => (p.artist_name ? [plain] : 'fail'));
  const loader = L.createLoader(h.env);
  loader.request({ title: '곡', artist: '아이유', duration: 253 });
  await h.fire(800);
  await h.fire(4000);
  await h.fire(12000);
  assert.equal(h.last().status, 'ready');
  assert.equal(h.last().kind, 'plain');
  assert.ok(!h.results.some((r) => r.status === 'offline'));
});

/* ---------- 캐시 v2 ---------- */

test('캐시 v2: 옛 v1 키는 지우고, 새 캐시는 v2 키에 쓴다', async () => {
  assert.equal(L.CACHE_KEY, 'nowplaying.lyrics.v2');
  const st = memStorage();
  st.setItem('nowplaying.lyrics.v1', '[]');
  const h = harness(() => [mkc({ trackName: '곡', artistName: '아이유' })], null, st);
  const loader = L.createLoader(h.env);
  assert.equal(st.getItem('nowplaying.lyrics.v1'), null);
  loader.request({ title: '곡', artist: '아이유', duration: 253 });
  await h.fire(800);
  assert.ok(st.getItem('nowplaying.lyrics.v2'));
  assert.equal(st.getItem('nowplaying.lyrics.v1'), null);
  // removeItem이 없는 저장소여도 죽지 않는다
  L.createLoader({ ...h.env, storage: { getItem: () => null, setItem: () => {} } });
});

test('번역 단계로 찾은 가사도 원래 제목·가수 키로 캐시되어 다음엔 요청이 없다', async () => {
  const st = memStorage();
  const h = harness((p) => (p.track_name === 'Cherry Blossom Ending' ? [mkc({ id: 7 })] : []), lk([itune()]), st);
  const loader = L.createLoader(h.env);
  loader.request({ ...Q });
  await h.fire(800);
  const calls = h.calls.length, looks = h.lookups.length;
  loader.request({ ...Q });
  await h.fire(800);
  assert.equal(h.calls.length, calls);
  assert.equal(h.lookups.length, looks);
  assert.equal(h.last().status, 'ready');
});

/* ---------- 가수 확인(alias) ---------- */

test('pickItunes 가수 확인: 식케이/Coogie — 표기 차이(scriptsDiffer)만으로는 통과하지 않는다', () => {
  const q = { title: 'LOV3', rawTitle: 'LOV3', artist: '식케이 (Sik-K) 및 Lil Moshpit', duration: 223 };
  const song = { trackName: "Watch Me Ballin'", artistName: 'Coogie', artistId: 55, trackTimeMillis: 223000 };
  assert.equal(L.pickItunes([song], q, null), null, 'alias 없음');
  assert.equal(L.pickItunes([song], q, L.makeAlias([{ artistName: 'Sik-K', artistId: 1 }], q.artist)), null, 'alias는 Sik-K, 곡의 가수는 Coogie');
});

test('pickItunes 가수 확인: artistId가 가수 검색 상위 3개 안이면 통과, 첫 결과 이름과 artistMatch여도 통과', () => {
  const q = { title: '비의 랩소디', rawTitle: '비의 랩소디', artist: '임재현', duration: 235 };
  const song = { trackName: 'Rhapsody of Sadness', artistName: 'Jaehyun Lim', artistId: 5, trackTimeMillis: 235000 };
  const al = L.makeAlias([{ artistName: 'Lim Jae Hyun', artistId: 1 }, { artistName: 'x', artistId: 2 }, { artistName: 'Jaehyun Lim', artistId: 5 }, { artistName: 'y', artistId: 9 }], q.artist);
  assert.deepEqual(al.ids, ['1', '2', '5'], '상위 3개만');
  assert.equal(L.pickItunes([song], q, al).artist, 'Jaehyun Lim');
  assert.equal(L.pickItunes([{ ...song, artistId: 9 }], q, al), null, '4번째 결과의 id는 인정하지 않는다');
  assert.ok(L.pickItunes([{ ...song, artistName: 'LIM JAE HYUN', artistId: 99 }], q, al), '첫 결과 이름과 artistMatch');
});

test('alias: 가수 표기에 있는 라틴 표기도 이름 목록에 들어간다', () => {
  const al = L.makeAlias([{ artistName: 'IU', artistId: 1 }, { artistName: 'IU (Korean)', artistId: 2 }], '아이유(IU)');
  assert.deepEqual(al.names, ['IU']);
  const al2 = L.makeAlias([{ artistName: 'Younha', artistId: 3 }], '윤하 (YOUNHA)');
  assert.deepEqual(al2.names, ['Younha', 'YOUNHA']);
  assert.equal(L.makeAlias([], '아이유'), null);
  assert.equal(L.makeAlias(null, '아이유'), null);
});

test('가수 검색 실패·0건이면 이름 비교(artistMatch)만 인정하고, 번역 단계는 아무것도 고르지 않는다', async () => {
  for (const artists of ['fail', []]) {
    const h = harness((p) => (p.track_name === 'Cherry Blossom Ending' ? [mkc({ id: 7 })] : []),
      (p) => (p.entity === 'musicArtist' ? (artists === 'fail' ? 'fail' : artists) : [itune()]));
    const loader = L.createLoader(h.env);
    loader.request({ ...Q });
    await h.fire(800);
    assert.equal(h.last().status, 'none', String(artists));
  }
});

test('회전목마/lapiz: alias(sokodomo)를 알면 표기 차이로 통과하던 다른 가수 후보를 거절한다', async () => {
  const lapiz = mkc({ id: 4, trackName: '회전목마', artistName: 'lapiz', duration: 250 });
  const q = { title: '회전목마', rawTitle: '회전목마', artist: '소코도모', duration: 250 };
  // alias를 모르면(가수 검색 실패) 기존 규칙 그대로
  const h0 = harness(() => [lapiz], () => 'fail');
  const l0 = L.createLoader(h0.env);
  l0.request({ ...q });
  await h0.fire(800);
  assert.equal(h0.last().status, 'ready');
  // alias를 알면 거절
  const h = harness(() => [lapiz], lk([], [{ artistName: 'sokodomo', artistId: 3 }]));
  const loader = L.createLoader(h.env);
  loader.request({ ...q });
  await h.fire(800);
  assert.equal(h.last().status, 'none');
  assert.ok(!h.results.some((r) => r.status === 'ready'));
  // alias가 후보 가수와 맞으면 통과
  const h2 = harness(() => [lapiz], lk([], [{ artistName: 'lapiz', artistId: 3 }]));
  const l2 = L.createLoader(h2.env);
  l2.request({ ...q });
  await h2.fire(800);
  assert.equal(h2.last().status, 'ready');
});

test('alias가 원래 표기와 다르면 원래 제목 + alias 가수로 LRCLIB를 한 번 더 찾는다(전체 7번 이내)', async () => {
  const h = harness((p) => (p.artist_name === 'Busker Busker' && p.track_name === '벚꽃 엔딩' ? [mkc({ id: 8, trackName: '벚꽃 엔딩' })] : []), lk([itune()]));
  const loader = L.createLoader(h.env);
  loader.request({ ...Q });
  await h.fire(800);
  assert.deepEqual(h.calls.filter((c) => c.artist_name === 'Busker Busker'), [{ track_name: '벚꽃 엔딩', artist_name: 'Busker Busker' }]);
  assert.equal(h.last().status, 'ready');
  assert.equal(h.last().info.viaTitle, false);
  assert.ok(h.calls.length <= 7);
  assert.equal(h.lookups.length, 1, '가수 검색만, 노래 검색은 필요 없다');
});

test('번역 후보(LRCLIB)는 번역 가수·alias와 artistMatch여야 하고, 표기 차이 허용은 쓰지 않는다', async () => {
  const h = harness((p) => (p.track_name === 'Cherry Blossom Ending' ? [mkc({ id: 7, artistName: '버스커' })] : []), lk([itune()]));
  const loader = L.createLoader(h.env);
  loader.request({ ...Q });
  await h.fire(800);
  assert.equal(h.last().status, 'none');
  // alias 이름(가수 검색 첫 결과 / 표기의 라틴 이름)과 맞으면 통과
  const h2 = harness((p) => (p.track_name === 'Cherry Blossom Ending' ? [mkc({ id: 7, artistName: 'Bus Ker' })] : []),
    lk([itune({ artistName: 'Busker Busker' })], [{ artistName: 'Bus Ker', artistId: 10 }]));
  const l2 = L.createLoader(h2.env);
  l2.request({ ...Q });
  await h2.fire(800);
  assert.equal(h2.last().status, 'ready');
});

test('가수 검색 결과는 메모리에 캐시되어 같은 가수의 다음 곡에서는 다시 묻지 않는다', async () => {
  const h = harness(() => [], lk([]));
  const loader = L.createLoader(h.env);
  loader.request({ ...Q });
  await h.fire(800);
  const n = h.lookups.filter((l) => l.entity === 'musicArtist').length;
  assert.equal(n, 1);
  loader.request({ ...Q, title: '다른 곡', rawTitle: '다른 곡' });
  await h.fire(800);
  assert.equal(h.lookups.filter((l) => l.entity === 'musicArtist').length, 1);
});

test('River Flows In You: 후보 가수 이름이 제목 전체와 같으면 제목 속 가수로 보지 않는다', () => {
  assert.equal(L.artistInTitle('River Flows In You', 'River Flows In You'), false);
  assert.equal(L.artistInTitle('River Flows In You', 'River Flows In You (Piano)'), false);
  assert.equal(L.pickBest([mkc({ trackName: 'River Flows in You', artistName: 'River Flows In You', duration: 185 })],
    { title: 'River Flows In You', rawTitle: 'River Flows In You', artist: '이루마', duration: 189 }), null);
  // 제목에 다른 글자가 더 있으면(유튜브식 "가수 - 제목") 지금처럼 인정
  assert.equal(L.artistInTitle('Taylor Swift', 'Taylor Swift - Love Story'), true);
  assert.equal(L.artistInTitle('IU', '[MV] IU(아이유) _ 밤편지'), true);
});
