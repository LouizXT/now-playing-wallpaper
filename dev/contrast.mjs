// 개발용: 글자를 숨기고 찍은 PNG에서 글자 자리 뒤 배경의 밝기를 재서 흰 글자와의 대비를 계산한다(PNG는 --pre로 글자를 숨기고 찍는다).
//   node dev/contrast.mjs 파일.png ...
import fs from 'node:fs';
import zlib from 'node:zlib';

function decode(file) {
  const b = fs.readFileSync(file);
  let p = 8, w, h, ct; const idat = [];
  while (p < b.length) {
    const len = b.readUInt32BE(p), type = b.toString('ascii', p + 4, p + 8);
    if (type === 'IHDR') { w = b.readUInt32BE(p + 8); h = b.readUInt32BE(p + 12); ct = b[p + 17]; }
    if (type === 'IDAT') idat.push(b.subarray(p + 8, p + 8 + len));
    p += 12 + len;
  }
  const bpp = ct === 6 ? 4 : 3;
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const px = Buffer.alloc(w * h * bpp);
  const stride = w * bpp;
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)];
    for (let x = 0; x < stride; x++) {
      const v = raw[y * (stride + 1) + 1 + x];
      const a = x >= bpp ? px[y * stride + x - bpp] : 0;
      const up = y ? px[(y - 1) * stride + x] : 0;
      const c = (x >= bpp && y) ? px[(y - 1) * stride + x - bpp] : 0;
      let r;
      if (f === 0) r = v; else if (f === 1) r = v + a; else if (f === 2) r = v + up; else if (f === 3) r = v + ((a + up) >> 1);
      else { const pp = a + up - c, pa = Math.abs(pp - a), pb = Math.abs(pp - up), pc = Math.abs(pp - c); r = v + (pa <= pb && pa <= pc ? a : pb <= pc ? up : c); }
      px[y * stride + x] = r & 255;
    }
  }
  return { w, h, bpp, px };
}
const lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };

// [이름, x0, x1, y0, y1, 글자 흰색 불투명도] (화면 비율, 1920x1080 기준 배치). 글자를 숨기고 찍은 배경에서 잰다(예: --pre로 `#stage, #stage *`를 visibility:hidden !important).
//   현재 가사 줄은 (150..1150, 363..574), 오른쪽 열은 x 1290..1770.
const ZONES = [
  ['현재 가사(흰색 100%)', 0.078, 0.60, 0.34, 0.53, 1.0],
  ['안 부른 단어(흰색 50%)', 0.078, 0.60, 0.34, 0.53, 0.5],
  ['안 부른 단어(사진 위 62%)', 0.078, 0.60, 0.34, 0.53, 0.62],
  ['제목(100%)', 0.672, 0.922, 0.639, 0.68, 1.0],
  ['가수(70%)', 0.672, 0.922, 0.69, 0.72, 0.7],
  ['재생 시간(70%)', 0.672, 0.922, 0.767, 0.787, 0.7],
  ['시계 시간(100%)', 0.078, 0.126, 0.085, 0.119, 1.0],
  ['시계 날짜(60%)', 0.133, 0.225, 0.085, 0.119, 0.6],
  ['막대 스펙트럼(75%)', 0.672, 0.922, 0.807, 0.86, 0.75],
];
const sRGB = (y) => 255 * (y <= 0.0031308 ? 12.92 * y : 1.055 * y ** (1 / 2.4) - 0.055);
for (const file of process.argv.slice(2)) {
  const { w, h, bpp, px } = decode(file);
  console.log(file.split('/').pop());
  for (const [name, x0, x1, y0, y1, alpha] of ZONES) {
    const ys = [];
    for (let y = Math.floor(h * y0); y < Math.floor(h * y1); y += 2) for (let x = Math.floor(w * x0); x < Math.floor(w * x1); x += 2) {
      const i = (y * w + x) * bpp;
      ys.push(0.2126 * lin(px[i]) + 0.7152 * lin(px[i + 1]) + 0.0722 * lin(px[i + 2]));
    }
    ys.sort((a, b) => a - b);
    const p99 = ys[Math.floor(ys.length * 0.99)], max = ys[ys.length - 1];
    // 글자색 = 흰색을 배경 위에 alpha로 얹은 색(sRGB 값 기준 혼합)
    const ratio = (bg) => { const fg = lin(alpha * 255 + (1 - alpha) * sRGB(bg)); return (fg + 0.05) / (bg + 0.05); };
    console.log(`  ${name}: 가장 밝은 1% 배경 → 대비 ${ratio(p99).toFixed(2)}:1, 최대 배경 ${ratio(max).toFixed(2)}:1`);
  }
}
