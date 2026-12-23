import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const text = fs.readFileSync(path.join(ROOT, '설정-속성.txt'), 'utf8');
const doc = JSON.parse(`{ "properties": { ${text} "schemecolor": {} } }`);
const props = doc.properties;

test('설정-속성.txt: project.json의 "properties" 바로 뒤에 붙여 넣으면 JSON으로 파싱된다', () => {
  assert.ok(props.showlyrics);
  assert.ok(props.schemecolor);
  assert.match(text.trimEnd(), /,$/, '마지막 항목 뒤에 쉼표가 있어야 schemecolor가 이어진다');
});

test('설정-속성.txt: 예약된 키를 쓰지 않고, 키 규칙(소문자·숫자·밑줄)을 지킨다', () => {
  const reserved = ['volume', 'rate', 'alignment', 'alignmentposition', 'alignmentx', 'alignmenty', 'alignmentz', 'cameraparallax', 'audioprocessing', 'alignmentfliph'];
  for (const k of Object.keys(props)) {
    if (k === 'schemecolor') continue;
    assert.match(k, /^[a-z0-9_]+$/);
    assert.ok(!reserved.includes(k) && !k.startsWith('wec_') && !k.startsWith('wcc_'), k);
  }
});

test('설정-속성.txt: 슬라이더 형식(소수는 fraction/precision/step, 정수는 fraction:false만)', () => {
  for (const [k, p] of Object.entries(props)) {
    if (p.type !== 'slider') continue;
    if (p.fraction === true) {
      assert.equal(p.precision, 2, k);
      assert.equal(p.step, 0.1, k);
    } else {
      assert.equal(p.fraction, false, k);
      assert.ok(!('precision' in p) && !('step' in p), k + ': 정수 슬라이더에는 precision·step을 쓰지 않아요');
      assert.ok(Number.isInteger(p.min) && Number.isInteger(p.max) && Number.isInteger(p.value), k);
    }
    assert.ok(p.value >= p.min && p.value <= p.max, k);
  }
  assert.deepEqual([props.lyricsize.min, props.lyricsize.max], [0.7, 1.4]);
  assert.deepEqual([props.lyricoffset.min, props.lyricoffset.max], [-5, 5]);
  assert.deepEqual([props.sensitivity.min, props.sensitivity.max], [0.3, 2]);
  assert.deepEqual([props.bgbrightness.min, props.bgbrightness.max], [0.5, 1.5]);
  assert.deepEqual([props.bgdim.min, props.bgdim.max, props.bgdim.fraction], [0, 0.9, true]);
  assert.deepEqual([props.bginterval.min, props.bginterval.max, props.bginterval.fraction], [1, 120, false]);
  assert.deepEqual([props.bgblur.min, props.bgblur.max, props.bgblur.fraction], [0, 40, false]);
});

test('설정-속성.txt: 배경 종류(bgmode)와 사진·폴더 속성', () => {
  const m = props.bgmode;
  assert.equal(m.type, 'combo');
  assert.deepEqual(m.options.map((o) => o.value), ['cover', 'photo', 'folder']);
  assert.ok(m.options.every((o) => typeof o.value === 'string' && o.label));
  assert.equal(m.value, 'cover', '기본은 지금과 같은 앨범 커버 배경');
  assert.equal(props.bgphoto.type, 'file');
  assert.equal(props.bgphoto.fileType, 'image');
  assert.equal(props.bgphoto.value, '');
  assert.equal(props.bgfolder.type, 'directory');
  assert.equal(props.bgfolder.fileType, 'image');
  assert.equal(props.bgfolder.mode, 'ondemand');
  assert.equal(props.bgfolder.value, '');
  assert.equal(props.bgphoto.condition, "bgmode.value == 'photo'");
  assert.equal(props.bgfolder.condition, "bgmode.value == 'folder'");
  assert.equal(props.bginterval.condition, "bgmode.value == 'folder'");
  assert.equal(props.bgdim.condition, "bgmode.value != 'cover'");
  assert.equal(props.bgblur.condition, "bgmode.value != 'cover'");
  assert.equal(props.bgbrightness.condition, "bgmode.value == 'cover'");
  assert.equal(props.covercolors.condition, "bgmode.value == 'cover'");
  assert.equal(props.customcolor.condition, "bgmode.value == 'cover' && covercolors.value == false");
});

test('설정-속성.txt: 속성 기본값 = main.js의 코드 기본값', () => {
  const src = fs.readFileSync(path.join(ROOT, 'now-playing', 'js', 'main.js'), 'utf8');
  const m = /var settings = NP\.settings = (\{[\s\S]*?\n  \});/.exec(src);
  assert.ok(m, 'main.js에서 settings 기본값을 찾지 못했어요');
  const code = new Function('return ' + m[1])();
  for (const k of ['showlyrics', 'titlelookup', 'karaoke', 'lyricsize', 'lyricoffset', 'showclock', 'clock24h', 'audioreactive', 'sensitivity', 'mousereactive', 'vinylspin', 'bgbrightness', 'covercolors', 'bgmode', 'bgphoto', 'bgfolder', 'bginterval', 'bgdim', 'bgblur']) {
    assert.equal(props[k].value, code[k], k);
  }
  assert.equal(props.customcolor.value, code.customcolor.join(' ').replace(/(^| )0(\.)/g, '$10$2'));
  assert.deepEqual(props.customcolor.value.split(' ').map(Number), code.customcolor);
});

test('설정-속성.txt: titlelookup(영어 제목으로도 가사 찾기)은 기본 켜짐, 가사 표시가 켜져 있을 때만 보인다', () => {
  assert.equal(props.titlelookup.type, 'bool');
  assert.equal(props.titlelookup.value, true);
  assert.equal(props.titlelookup.condition, 'showlyrics.value == true');
  const orders = Object.values(props).map((p) => p.order).filter((o) => o !== undefined);
  assert.equal(new Set(orders).size, orders.length, 'order가 겹치지 않아야 해요');
});

test('설정-속성.txt: 조건식이 가리키는 키가 실제로 있다', () => {
  for (const [k, p] of Object.entries(props)) {
    if (!p.condition) continue;
    const refs = [...p.condition.matchAll(/(\w+)\.value/g)].map((m) => m[1]);
    assert.ok(refs.length > 0, k);
    for (const ref of refs) assert.ok(props[ref], `${k} → ${ref}`);
  }
});
