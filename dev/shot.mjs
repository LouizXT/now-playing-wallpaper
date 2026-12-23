// 개발용: 설치된 Chrome을 headless로 띄우고 CDP로 장면별 스크린샷을 찍는다.
// 콘솔 오류·예외가 하나라도 있으면 종료 코드 1.
//   node dev/shot.mjs [--only 이름,이름] [--wait ms] [--out 폴더] [--query "scene=..&.." --name 이름 --size 1920x1080 [--eval "js"]]
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startServer } from './serve.mjs';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
// 스크린샷·임시 프로필을 둘 곳. 환경 변수 NP_SCRATCH로 바꿀 수 있고, 없으면 시스템 임시 폴더 아래 now-playing-shots를 쓴다.
const SCRATCH = process.env.NP_SCRATCH || path.join(os.tmpdir(), 'now-playing-shots');
fs.mkdirSync(SCRATCH, { recursive: true });

const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf('--' + n); return i >= 0 ? args[i + 1] : d; };
const OUT = opt('out', path.join(SCRATCH, 'shots'));
const WAIT = Number(opt('wait', 3500));
const ONLY = opt('only', '') ? opt('only').split(',') : null;

// [이름, 쿼리, 가로, 세로]
let JOBS;
if (opt('query')) {
  const [w, h] = opt('size', '1920x1080').split('x').map(Number);
  JOBS = [[opt('name', 'custom'), opt('query'), w, h]];
} else {
  const S = (name, qs, w = 1920, h = 1080) => [name, qs, w, h];
  JOBS = [
    S('word-intro', 'scene=word&t=2'),
    S('word-mid', 'scene=word&t=65.6'),
    S('word-late', 'scene=word&t=151'),
    S('line', 'scene=line&t=100'),
    S('unsynced', 'scene=unsynced&t=100'),
    S('nolyrics', 'scene=nolyrics&t=60'),
    S('paused', 'scene=paused'),
    S('idle', 'scene=idle'),
    S('nocover', 'scene=nocover&t=66'),
    S('bwcover', 'scene=bwcover&t=65.6'),
    S('colorcover', 'scene=colorcover&t=65.6'),
    S('whitecover', 'scene=whitecover&t=65.6'),
    S('long', 'scene=long&t=20'),
    S('long2', 'scene=long&t=54'),
    S('gap', 'scene=gap&t=15'),
    S('notimeline', 'scene=notimeline&t=66'),
    S('offline', 'scene=offline&t=66'),
    ['mouse', 'scene=bwcover&t=65.6', 1920, 1080, [1350, 900]],
    S('bwcover-2560x1080', 'scene=bwcover&t=65.6', 2560, 1080),
    S('bwcover-1280x720', 'scene=bwcover&t=65.6', 1280, 720),
    S('photo', 'scene=word&t=65.6&bg=photo'),
    S('photo-white', 'scene=word&t=65.6&bg=photo&photo=white'),
    S('photo-blur', 'scene=word&t=65.6&bg=photo&blur=20'),
    S('folder', 'scene=word&t=65.6&bg=folder'),
    S('photo-idle', 'scene=idle&bg=photo'),
    S('photo-21x9', 'scene=word&t=65.6&bg=photo&ratio=wide', 2560, 1080),
  ];
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
fs.mkdirSync(OUT, { recursive: true });
const profile = fs.mkdtempSync(path.join(SCRATCH, 'chrome-profile-'));
const { server, port } = await startServer(0);

const chrome = spawn(CHROME, [
  '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`,
  '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--hide-scrollbars',
  '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--ignore-gpu-blocklist',
  '--window-size=1920,1080', '--force-device-scale-factor=1', 'about:blank',
], { stdio: 'ignore' });

let failed = false;
const cleanup = async () => {
  try { chrome.kill('SIGTERM'); } catch {}
  await sleep(300);
  try { chrome.kill('SIGKILL'); } catch {}
  server.close();
  fs.rmSync(profile, { recursive: true, force: true });
};

try {
  // DevToolsActivePort가 생길 때까지 기다린다
  let dtPort = 0;
  for (let i = 0; i < 100 && !dtPort; i++) {
    try { dtPort = Number(fs.readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0]); } catch { await sleep(100); }
  }
  if (!dtPort) throw new Error('Chrome의 DevTools 포트를 찾지 못했어요');
  const targets = await (await fetch(`http://127.0.0.1:${dtPort}/json/list`)).json();
  const page = targets.find((t) => t.type === 'page');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });

  let id = 0;
  const pending = new Map();
  const problems = [];
  let loadResolve = null;
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result); return; }
    if (m.method === 'Runtime.exceptionThrown') problems.push('예외: ' + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text));
    else if (m.method === 'Runtime.consoleAPICalled' && (m.params.type === 'error' || m.params.type === 'assert')) problems.push('console.' + m.params.type + ': ' + m.params.args.map((a) => a.value ?? a.description).join(' '));
    else if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') problems.push('로그 오류: ' + m.params.entry.text + ' ' + (m.params.entry.url || ''));
    else if (m.method === 'Page.loadEventFired' && loadResolve) { loadResolve(); loadResolve = null; }
  };
  const send = (method, params = {}) => new Promise((res, rej) => { const i = ++id; pending.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params })); });

  await send('Runtime.enable'); await send('Log.enable'); await send('Page.enable');

  for (const [name, qs, w, h, mouse] of JOBS) {
    if (ONLY && !ONLY.some((o) => name.startsWith(o))) continue;
    problems.length = 0;
    await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false });
    const loaded = new Promise((r) => { loadResolve = r; });
    await send('Page.navigate', { url: `http://127.0.0.1:${port}/now-playing/index.html?${qs}` });
    await loaded;
    await sleep(WAIT);
    if (mouse) {
      for (let i = 1; i <= 6; i++) await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: mouse[0] - 40 + i * 6, y: mouse[1] });
      await sleep(1500);
    }
    if (opt('pre')) await send('Runtime.evaluate', { expression: opt('pre') });
    const burst = opt('burst') ? opt('burst').split(':').map(Number) : null;   // 개수:간격(ms)
    const count = burst ? burst[0] : 1;
    let file = '';
    for (let k = 0; k < count; k++) {
      if (k) await sleep(burst[1]);
      const shot = await send('Page.captureScreenshot', { format: 'png' });
      file = path.join(OUT, burst ? `${name}-${String(k).padStart(2, '0')}.png` : `${name}.png`);
      fs.writeFileSync(file, Buffer.from(shot.data, 'base64'));
    }
    let extra = '';
    if (opt('eval')) {
      const r = await send('Runtime.evaluate', { expression: opt('eval'), returnByValue: true });
      extra = ' eval=' + JSON.stringify(r.result.value);
    }
    console.log(`${problems.length ? '실패' : '저장'} ${file} (${w}x${h})${extra}`);
    if (problems.length) { failed = true; problems.forEach((p) => console.log('  - ' + p)); }
  }
  ws.close();
} catch (e) {
  console.error(e);
  failed = true;
} finally {
  await cleanup();
}
process.exit(failed ? 1 : 0);
