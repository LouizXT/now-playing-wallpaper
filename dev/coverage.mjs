// 개발용: 실제 LRCLIB·iTunes로 40곡의 가사 찾기 결과를 잰다. 가사 본문은 출력하지 않는다.
//   node dev/coverage.mjs [--only 제목일부] [--lrclib-gap 2500] [--itunes-gap 3200]
// 재생 길이: 실제 길이를 아는 곡은 고정값. 나머지는 iTunes 결과 중 가수가 확인되고 inst/live/MR 등이 아닌 첫 곡의 길이,
// 없으면 LRCLIB에서 제목·가수가 모두 맞는 후보 길이의 최빈값. 마지막에 오답 검사(존재하지 않는 제목 + 실제 가수)를 한다.
import { createRequire } from 'node:module';
const L = createRequire(import.meta.url)('../now-playing/js/lyrics.js');

const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf('--' + n); return i >= 0 ? args[i + 1] : d; };
const GAP_L = Number(opt('lrclib-gap', 2500)), GAP_I = Number(opt('itunes-gap', 3200));
const ONLY = opt('only', '');
const WRONG_ONLY = args.includes('--wrong-only');
const FIXED = { 'LOV3': 236, '밤편지': 253, '좋은 날': 234, '비의 랩소디': 235, '벚꽃 엔딩': 261, '한숨': 289, '회전목마': 250, '바라만 본다': 212, '숲': 228, '취중진담': 321 };

const SONGS = `LOV3|식케이 (Sik-K) 및 Lil Moshpit
밤편지|아이유(IU)
좋은 날|아이유(IU)
Supernova|aespa
Hype Boy|NewJeans
사건의 지평선|윤하 (YOUNHA)
한 페이지가 될 수 있게|DAY6 (데이식스)
예뻤어|DAY6 (데이식스)
고민중독|QWER
첫 만남은 계획대로 되지 않아|TWS (투어스)
비의 랩소디|임재현
헤어지자 말해요|박재정
눈의 꽃|박효신
야생화|박효신
벚꽃 엔딩|버스커 버스커
취중진담|전람회
거리에서|성시경
위잉위잉|혁오 (HYUKOH)
TOMBOY|혁오 (HYUKOH)
주저하는 연인들을 위해|잔나비
시퍼런 봄|쏜애플
백야|짙은
오래된 노래|스탠딩 에그
회전목마|소코도모
VVS|미란이, 먼치맨, Khundi Panda 및 MUSHVENOM
맞지?|언에듀케이티드 키드
NO PAIN|실리카겔
Tik Tak Tok|실리카겔
한숨|이하이
숲|최유리
바라만 본다|MSG워너비
너의 모든 순간|성시경
Lemon|요네즈 켄시
アイドル|YOASOBI
Blinding Lights|The Weeknd
SICKO MODE|Travis Scott
Snooze|SZA
Bohemian Rhapsody|Queen
River Flows In You|이루마
0+0|한로로`.split('\n').map((l) => l.split('|'));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let lastL = 0, lastI = 0;
const net = { l: 0, i: 0 };                 // 곡마다 0으로 되돌린다(실제로 나간 요청 수)
const lcache = new Map(), icache = new Map();
let songCands = [];                         // 이 곡에서 받은 LRCLIB 후보(길이 추정용)

async function lrclibFetch(url, o) {
  const hit = lcache.get(url);
  if (hit) return hit;
  const gap = lastL + GAP_L - Date.now();
  if (gap > 0) await sleep(gap);
  lastL = Date.now();
  net.l++;
  const res = await fetch(url, o);
  if (res.status === 404 || res.ok) {
    const body = res.ok ? await res.json() : [];
    songCands.push(...body);
    const out = { ok: true, status: res.status === 404 ? 404 : 200, json: async () => body };
    lcache.set(url, out);
    return out;
  }
  return { ok: false, status: res.status, headers: res.headers, json: async () => [] };   // 429 등은 loader가 재시도한다
}

async function itunesLookup(params) {
  const key = new URLSearchParams(params).toString();
  if (icache.has(key)) return icache.get(key);
  const gap = lastI + GAP_I - Date.now();
  if (gap > 0) await sleep(gap);
  lastI = Date.now();
  net.i++;
  let out = [];
  try {
    const res = await fetch('https://itunes.apple.com/search?' + key);
    if (res.ok) out = (await res.json()).results || [];
  } catch { /* 조용히 건너뛴다 */ }
  icache.set(key, out);
  return out;
}

function runLoader(title, artist, duration, withLookup) {
  return new Promise((resolve) => {
    const loader = L.createLoader({
      fetch: lrclibFetch,
      lookup: withLookup ? itunesLookup : undefined,
      setTimeout: (f, ms) => setTimeout(f, ms === 800 ? 5 : ms === 300 ? 0 : ms >= 60000 ? 2 ** 31 - 1 : ms),
      clearTimeout, storage: null,
      onResult: (r) => { if (r.status !== 'loading' && r.status !== 'idle') { resolve(r); } },
    });
    loader.request({ title: L.cleanTitle(title), rawTitle: title, artist, duration });
  });
}

const fmt = (c) => c ? `${c.artistName}|${c.trackName}|${Math.round(c.duration)}s` : '-';
const kindOf = (r) => r.status === 'ready' ? (r.wordSync ? '단어' : r.kind === 'synced' ? '줄' : '싱크없음') : r.status === 'none' ? '없음' : r.status;

const tally = {};
const rows = [];
for (const [title, artist] of SONGS) {
  if (WRONG_ONLY || (ONLY && !title.includes(ONLY))) continue;
  net.l = 0; net.i = 0; songCands = [];
  // 1) 재생 길이
  let dur = 0, durSrc = '없음';
  if (FIXED[title]) { dur = FIXED[title]; durSrc = '고정'; }
  else {
    const q0 = { title: L.cleanTitle(title), rawTitle: title, artist };
    const al = L.makeAlias(await itunesLookup(L.artistParams(q0)), artist);
    const songs = await itunesLookup(L.itunesParams(q0));
    for (const x of songs) {
      if (!(x && x.trackTimeMillis > 0)) continue;
      if (L.pickItunes([x], { ...q0, duration: x.trackTimeMillis / 1000 }, al)) { dur = x.trackTimeMillis / 1000; durSrc = 'iTunes'; break; }
    }
    // 2) iTunes로 못 얻었으면 길이 0으로 후보만 모아 제목·가수가 모두 맞는 후보 길이의 최빈값(응답은 캐시되어 다시 요청하지 않는다)
    if (!dur) {
      await runLoader(title, artist, 0, false);
      const cnt = new Map();
      for (const x of songCands) {
        if (x && x.duration > 0 && L.titleMatch(x.trackName, L.cleanTitle(title)) && L.artistMatch(x.artistName, artist)) cnt.set(Math.round(x.duration), (cnt.get(Math.round(x.duration)) || 0) + 1);
      }
      const top = [...cnt.entries()].sort((a, b) => b[1] - a[1])[0];
      if (top) { dur = top[0]; durSrc = 'LRCLIB최빈'; }
    }
  }
  const r = await runLoader(title, artist, dur, true);
  const k = kindOf(r);
  tally[k] = (tally[k] || 0) + 1;
  let cand = '-';
  let via = '';
  if (r.info) { cand = `${r.info.artist}|${r.info.title}|${Math.round(r.info.duration)}s`; via = r.info.viaTitle ? '번역' : '원래'; }
  const line = `${k.padEnd(5)} ${via.padEnd(2)} ${title} / ${artist}  [재생길이 ${Math.round(dur)}s(${durSrc})]  후보 ${cand}  요청 LRCLIB ${net.l} + iTunes ${net.i}`;
  console.log(line);
  rows.push(line);
}
console.log('\n합계', JSON.stringify(tally), '곡 수', rows.length);

// 오답 검사: 존재하지 않는 제목 + 실제 가수. 길이는 그 가수의 실제 곡 길이(iTunes 가수명 검색 첫 곡)로 맞춰 가장 불리하게 한다. 가사가 하나도 뜨지 않아야 통과.
if (!ONLY || WRONG_ONLY) {
  const WRONG = [['없는노래제목하나', '아이유(IU)'], ['없는노래제목둘', '박효신'], ['존재하지않는곡', '잔나비'], ['없는노래제목셋', '혁오 (HYUKOH)'], ['없는노래제목넷', '성시경'],
    ['없는노래제목다섯', 'DAY6 (데이식스)'], ['없는노래제목여섯', '윤하 (YOUNHA)'], ['없는노래제목일곱', '이하이'], ['없는노래제목여덟', '최유리'], ['없는노래제목아홉', '버스커 버스커']];
  let bad = 0;
  console.log('\n[오답 검사]');
  for (const [t, a] of WRONG) {
    net.l = 0; net.i = 0; songCands = [];
    const songs = await itunesLookup({ term: L.firstArtist(a), country: 'US', media: 'music', entity: 'song', limit: '5', lang: 'en_us' });   // 그 가수의 실제 곡
    const first = songs.find((x) => x && x.trackTimeMillis > 0);
    const d = first ? first.trackTimeMillis / 1000 : 200;
    const r = await runLoader(t, a, d, true);
    const ok = r.status !== 'ready' && r.status !== 'instrumental';
    if (!ok) bad++;
    console.log(`${ok ? '통과' : '실패'}  ${t} / ${a}  [길이 ${Math.round(d)}s]  결과 ${kindOf(r)}${r.info ? ' 후보 ' + r.info.artist + '|' + r.info.title : ''}  요청 LRCLIB ${net.l} + iTunes ${net.i}`);
  }
  console.log('오답 검사', bad === 0 ? '전부 통과' : bad + '건 실패');
}
process.exit(0);
