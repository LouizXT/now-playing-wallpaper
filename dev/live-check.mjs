// 개발용: 실제 LRCLIB에서 가사를 찾는 경로를 점검한다. 가사 본문은 출력하지 않는다.
//   node dev/live-check.mjs [제목] [가수] [길이(초)]   (WANT_WORD=1이면 단어 싱크가 아닐 때도 실패)
import { createRequire } from 'node:module';
const L = createRequire(import.meta.url)('../now-playing/js/lyrics.js');

const [title = '밤편지', artist = '아이유', dur = '253'] = process.argv.slice(2);
const requests = [];
const done = new Promise((resolve) => {
  const loader = L.createLoader({
    fetch: (url, o) => { requests.push(decodeURIComponent(url.replace('https://lrclib.net/api/search?', '')).replace(/\+/g, ' ')); return fetch(url, o); },
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimeout: (id) => clearTimeout(id),
    storage: null,
    onResult: (r) => { if (r.status !== 'loading') resolve(r); },
  });
  loader.request({ title: L.cleanTitle(title), artist, duration: Number(dur) });
});
const r = await done;
console.log('요청:', requests);
const wordLines = r.kind === 'synced' && r.wordSync ? r.lines.filter((l) => l.words) : [];
console.log('결과:', JSON.stringify({
  status: r.status, kind: r.kind, 단어싱크: !!r.wordSync, 후보길이: r.duration, 줄수: r.lines?.length,
  단어가_있는_줄: wordLines.length, 단어수: wordLines.reduce((n, l) => n + l.words.length, 0),
  첫줄시간: r.kind === 'synced' ? r.lines[0].time : undefined,
  끝줄시간: r.kind === 'synced' ? r.lines[r.lines.length - 1].time : undefined,
}));
const wantWord = process.env.WANT_WORD === '1';
process.exit(r.status === 'ready' && r.kind === 'synced' && Math.abs(r.duration - Number(dur)) <= 3 && (!wantWord || r.wordSync) ? 0 : 1);
