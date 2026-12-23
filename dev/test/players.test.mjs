// 플레이어별 표기 정리(normalizeTrack 등). 실제 앱에서 확인한 형식이 아니라 알려진 표기를 흉내 낸 입력이다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const L = createRequire(import.meta.url)('../../now-playing/js/lyrics.js');
const N = (title, artist = '', album = '') => L.normalizeTrack({ title, artist, album });

test('애플 뮤직: 가수 칸 "가수 — 앨범"에서 앨범을 뗀다(album이 있으면 일치할 때만, 없으면 — 뒤 전부). 카드 표시에도 적용', () => {
  assert.equal(L.displayArtist('아이유 — 밤편지', '밤편지'), '아이유');
  assert.equal(L.displayArtist('아이유 — 밤편지 - Single', '밤편지 - Single'), '아이유');
  assert.equal(L.displayArtist('아이유 — 아무 앨범', ''), '아이유');
  assert.equal(L.displayArtist('A — 진짜 이름의 일부', '전혀 다른 앨범'), 'A — 진짜 이름의 일부');
  assert.equal(L.displayArtist('아이유', '밤편지'), '아이유');
  assert.equal(N('밤편지', '아이유 — 밤편지', '밤편지').artist, '아이유');
});

test('유튜브 자동 채널: "- Topic"/"- 주제" 꼬리를 뗀다(카드 표시에도)', () => {
  assert.equal(L.displayArtist('아이유 - Topic', ''), '아이유');
  assert.equal(L.displayArtist('아이유 - 주제', ''), '아이유');
  assert.equal(L.displayArtist('The Weeknd - topic', ''), 'The Weeknd');
  assert.equal(N('밤편지', '아이유 - Topic').artist, '아이유');
});

test('유튜브 채널명 꼬리(VEVO, Official, 공식)는 검색에서만 뗀다', () => {
  assert.equal(L.searchArtist('TheWeekndVEVO', ''), 'TheWeeknd');
  assert.ok(L.artistMatch('The Weeknd', L.searchArtist('TheWeekndVEVO', '')));
  assert.equal(L.searchArtist('IU Official', ''), 'IU');
  assert.equal(L.searchArtist('아이유 공식', ''), '아이유');
  assert.equal(L.displayArtist('TheWeekndVEVO', ''), 'TheWeekndVEVO', '표시는 그대로');
  assert.equal(L.displayArtist('IU Official', ''), 'IU Official');
  assert.equal(L.searchArtist('Vevo', ''), 'Vevo', '이름 전체가 VEVO면 건드리지 않는다');
});

test('스포티파이: 가수 "A, B"·"A;B", 제목 꼬리표 정리(Radio Edit·Live는 다른 녹음이라 남긴다)', () => {
  for (const a of ['아이유, 누군가', '아이유;누군가']) {
    const st = L.stagesFor({ title: '곡', artist: a });
    assert.deepEqual(st[0], { track_name: '곡', artist_name: a });
    assert.ok(st.some((x) => x.artist_name === '아이유'), a);
  }
  assert.equal(L.cleanTitle('Song - 2011 Remaster'), 'Song');
  assert.equal(L.cleanTitle('Song - Remastered 2011'), 'Song');
  assert.equal(L.cleanTitle('Song - From "Some Movie"'), 'Song');
  assert.equal(L.cleanTitle('Song (with Someone)'), 'Song');
  assert.equal(L.cleanTitle('Song - feat. Someone'), 'Song');
  assert.equal(L.cleanTitle('Song - Radio Edit'), 'Song - Radio Edit');
  assert.equal(L.cleanTitle('Song - Live at Somewhere 2019'), 'Song - Live at Somewhere 2019');
  assert.equal(N('Song - 2011 Remaster', 'A, B').title, 'Song');
});

test('유튜브 뮤직: " 및 ", " & ", "A, B 및 C"', () => {
  for (const [a, first] of [['A 및 B', 'A'], ['A & B', 'A'], ['A, B 및 C', 'A']]) {
    const st = L.stagesFor({ title: '곡', artist: a });
    assert.ok(st.some((x) => x.artist_name === first), a);
    assert.ok(L.artistMatch('B', a) && L.artistMatch('A', a), a);
  }
});

test('유튜브 영상 제목: "가수 - 제목 (Official Video)" — 채널명 가수는 제목의 가수와 같으면 그대로, 제목은 나눈다', () => {
  const n = N('The Weeknd - Blinding Lights (Official Video)', 'TheWeekndVEVO');
  assert.equal(n.title, 'Blinding Lights');
  assert.ok(L.artistMatch('The Weeknd', n.artist));
  assert.equal(n.rawTitle, 'The Weeknd - Blinding Lights (Official Video)');
  // 가수 칸이 제목과 무관한 채널이면 " - " 꼴은 그대로 두고(곡 제목에 " - "가 있을 수 있다) 나눈 검색 단계를 추가한다
  const m = N('Taylor Swift - Love Story', 'Some Channel');
  assert.equal(m.title, 'Taylor Swift - Love Story');
  const st = L.stagesFor(m);
  assert.deepEqual(st[1], { track_name: 'Love Story', artist_name: 'Taylor Swift' });
});

test('유튜브 영상 제목: "[MV] 가수(표기) _ 제목(영어 제목)" → IU(아이유) / Through the Night(밤편지)', () => {
  const n = N('[MV] IU(아이유) _ Through the Night(밤편지)', 'HYBE LABELS');
  assert.equal(n.title, 'Through the Night(밤편지)');
  assert.equal(n.artist, 'IU(아이유)');
  const n2 = N('IU(아이유) _ Through the Night(밤편지)', '');
  assert.deepEqual([n2.title, n2.artist], ['Through the Night(밤편지)', 'IU(아이유)']);
  // 가수 칸이 제목의 가수와 맞으면 가수 칸을 쓴다
  assert.equal(N('[MV] IU(아이유) _ 밤편지', '아이유').artist, '아이유');
  assert.ok(L.titleMatch('Through the Night (밤편지)', n.title));
  const st = L.stagesFor(n);
  assert.deepEqual(st[0], { track_name: 'Through the Night(밤편지)', artist_name: 'IU(아이유)' });
  assert.deepEqual(st[1], { track_name: 'Through the Night(밤편지)', artist_name: 'IU' });
});

test("유튜브 영상 제목: 가수 '제목' MV, 가수 「제목」", () => {
  const a = N("The Weeknd 'Blinding Lights' MV", 'Some Channel');
  assert.deepEqual([a.title, a.artist], ['Blinding Lights', 'The Weeknd']);
  const b = N('YOASOBI「アイドル」 Official Music Video', 'Ayase');
  assert.deepEqual([b.title, b.artist], ['アイドル', 'YOASOBI']);
  const c = N('YOASOBI「アイドル」', '');
  assert.deepEqual([c.title, c.artist], ['アイドル', 'YOASOBI']);
  // 따옴표가 제목 중간에 있는 평범한 제목은 나누지 않는다
  assert.deepEqual([N("Rock 'n' Roll", 'Artist').title, N("Rock 'n' Roll", 'Artist').artist], ["Rock 'n' Roll", 'Artist']);
});

test('가수 칸이 비어 오면: 제목에서 나눌 수 있을 때만 가수를 얻고, 못 나누면 가수 없음 → 다른 가수의 후보는 표시하지 않는다', () => {
  const n = N('Taylor Swift - Love Story', '');
  assert.deepEqual([n.title, n.artist], ['Love Story', 'Taylor Swift']);
  const none = N('Love Story', '');
  assert.equal(none.artist, '');
  const c = { id: 1, trackName: 'Love Story', artistName: 'Someone', duration: 200, plainLyrics: 'p', syncedLyrics: '[00:01.00]가' };
  assert.equal(L.pickBest([c], { ...none, duration: 200 }), null);
  assert.equal(L.pickBest([c], { ...none, duration: 0 }), null);
});

/* ---------- 같은 곡을 플레이어별 형식으로 넣어도 같은 곡이 골라진다(가짜 서비스) ---------- */

test('플레이어별 입력 → 같은 후보 선택(가짜 LRCLIB)', async () => {
  const good = { id: 1, trackName: 'Through the Night (밤편지)', artistName: 'IU', duration: 253, instrumental: false, plainLyrics: 'p', syncedLyrics: '[00:01.00]가\n[00:05.00]나' };
  const svc = (p) => {
    const t = (p.track_name || p.q || '');
    return /Through the Night|밤편지/.test(t) && (!p.artist_name || /IU|아이유/.test(p.artist_name)) ? [good] : [];
  };
  const inputs = [
    ['애플 뮤직', { title: '밤편지', artist: '아이유 — 밤편지 - Single', album: '밤편지 - Single' }],
    ['유튜브 자동 채널', { title: '밤편지', artist: '아이유 - Topic', album: '' }],
    ['유튜브 영상', { title: '[MV] IU(아이유) _ Through the Night(밤편지)', artist: 'HYBE LABELS', album: '' }],
    ['스포티파이', { title: '밤편지 - 2011 Remaster', artist: '아이유', album: '' }],
    ['가수 칸 없음', { title: 'IU(아이유) _ Through the Night(밤편지)', artist: '', album: '' }],
  ];
  for (const [name, inp] of inputs) {
    const results = [];
    const env = {
      fetch: async (url) => ({ ok: true, status: 200, json: async () => svc(Object.fromEntries(new URL(url).searchParams)) }),
      setTimeout: (fn, ms) => { if (ms === 300 || ms === 800) { Promise.resolve().then(fn); return 0; } return 1; },
      clearTimeout: () => {}, storage: null, onResult: (r) => results.push(r),
    };
    const loader = L.createLoader(env);
    const nt = L.normalizeTrack(inp);
    loader.request({ title: nt.title, rawTitle: nt.rawTitle, artist: nt.artist, duration: 253 });
    for (let i = 0; i < 30; i++) await new Promise((r) => setImmediate(r));
    assert.equal(results.at(-1).status, 'ready', name);
    assert.equal(results.at(-1).info.artist, 'IU', name);
  }
});
