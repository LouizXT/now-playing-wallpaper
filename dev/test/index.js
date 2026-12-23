// `node --test dev/test/`처럼 폴더를 지정해도 돌아가도록 모든 *.test.mjs를 불러온다.
// (최신 node는 폴더를 직접 받으면 그 안의 index 파일을 찾는다.)
const fs = require('node:fs');
const path = require('node:path');
for (const f of fs.readdirSync(__dirname).sort()) {
  if (f.endsWith('.test.mjs')) import('./' + f);
}
