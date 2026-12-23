// 개발용: 글자를 숨기고 찍은 PNG에서 글자 자리 뒤 배경의 밝기를 재서 흰 글자와의 대비를 계산한다.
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

// [이름, x0, x1, y0, y1, 글자 흰색 불투명도] (화면 비율). 글자·카드를 숨기고 찍은 배경에서 잰다(카드 안은 배경보다 어두우니 보수적이다).
const ZONES = [
  ['현재 가사(흰색 100%)', 0.52, 0.94, 0.37, 0.43, 1.0],
  ['안 부른 단어(흰색 62%)', 0.52, 0.94, 0.37, 0.43, 0.62],
  ['카드 제목·가수(78%)', 0.27, 0.41, 0.34, 0.42, 0.78],
  ['카드 재생 시간·상태(65~72%)', 0.27, 0.41, 0.33, 0.35, 0.65],
  ['시계 시간(80%)', 0.42, 0.56, 0.11, 0.21, 0.8],
  ['시계 날짜(60%)', 0.44, 0.54, 0.08, 0.11, 0.6],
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
