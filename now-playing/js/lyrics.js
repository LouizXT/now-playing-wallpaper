/* 가사: LRC·단어 싱크(lyricsfile) 해석, 후보 고르기, LRCLIB 단계 검색·캐시·재시도 */
(function () {
  'use strict';
  var NP = (typeof window !== 'undefined') ? (window.NP = window.NP || {}) : {};
  var L = {};

  var API = 'https://lrclib.net/api/search';
  var CACHE_KEY = 'nowplaying.lyrics.v2';
  var OLD_CACHE_KEY = 'nowplaying.lyrics.v1';   // 형식이 바뀌어 올린 버전: 옛 키는 지운다
  var WORD_BONUS = 40;               // 길이가 같은 후보끼리는 단어 싱크 쪽에 가산점(가수 불일치를 뒤집을 만큼은 아니다)
  var CACHE_MAX = 50;

  /* ---------- 문자열 정리·비교 ---------- */

  function norm(s) {
    return String(s == null ? '' : s).toLowerCase().replace(/[\s\u200b\p{P}\p{S}]+/gu, '');
  }

  // 유튜브식 꼬리표만 지운다. 일반 괄호 "(밤편지)"나 "- Live"는 남긴다.
  function cleanTitle(title) {
    var t = String(title == null ? '' : title);
    t = t.replace(/\s*[\(\[（【]\s*(?:feat|ft|featuring)\.?\s[^\)\]）】]*[\)\]）】]/gi, '');
    t = t.replace(/\s*[\(\[（【]\s*official[^\)\]）】]*[\)\]）】]/gi, '');
    t = t.replace(/\s*[\(\[（【]\s*(?:lyrics?|lyric video|audio|mv|m\/v|video|music video|hd|4k)\s*[\)\]）】]/gi, '');
    t = t.replace(/\s+-\s+(?:\d{4}\s+)?(?:digital\s+)?remaster(?:ed)?(?:\s+\d{4})?(?:\s+version)?\s*$/i, '');
    // 스포티파이식 꼬리표: " - feat. X", ' - From "..."', " (with X)". " - Radio Edit"·" - Live ..."는 다른 녹음이라 남긴다.
    t = t.replace(/\s+-\s+(?:feat|ft|featuring)\.?\s.*$/i, '');
    t = t.replace(/\s+-\s+from\s+["\u201c\u201d'\u2018\u2019\u300c\u300e].*$/i, '');
    t = t.replace(/\s*[\(\[（【]\s*with\s[^\)\]）】]*[\)\]）】]/gi, '');
    return t.trim();
  }

  /* ---------- 플레이어별 표기 정리 ---------- */

  // 카드 표시에도 쓰는 정리: 애플 뮤직 "가수 — 앨범"(앨범 부분 제거), 유튜브 자동 채널 "가수 - Topic"/"- 주제"
  function displayArtist(artist, album) {
    var a = String(artist == null ? '' : artist).trim();
    a = a.replace(/\s+-\s+(?:topic|주제)\s*$/i, '').trim();
    var i = a.indexOf(' \u2014 ');
    if (i > 0) {
      var head = a.slice(0, i).trim(), tail = a.slice(i + 3).trim();
      var na = norm(album), nt = norm(tail);
      if (head && (!na || (nt && (nt === na || na.indexOf(nt) >= 0 || nt.indexOf(na) >= 0)))) a = head;
    }
    return a;
  }

  // 검색용 정리: 표시용 정리 + 유튜브 채널명 꼬리(VEVO, " Official", " 공식")
  function searchArtist(artist, album) {
    var a = displayArtist(artist, album);
    a = a.replace(/^(.*\S)\s*vevo$/i, '$1').replace(/\s+(?:official|공식)$/i, '').trim();
    return a;
  }

  // 유튜브 영상 제목에서 가수·제목을 나눈다. strong = 가수와 제목을 가르는 표기가 분명한 형식(_ , 따옴표, 「」).
  function splitVideoTitle(raw) {
    var t = String(raw == null ? '' : raw).trim();
    t = t.replace(/^[\[\(（【]\s*(?:mv|m\/v|official[^\]\)）】]*|music video|lyrics?|audio|4k|hd)\s*[\]\)）】]\s*/i, '');
    t = t.replace(/\s*[\[\(（【]\s*(?:official|lyrics?|audio|music video|mv|m\/v)[^\]\)）】]*[\]\)）】]\s*$/i, '');
    t = t.replace(/\s+(?:mv|m\/v)\s*$/i, '').trim();
    var i = t.indexOf(' _ ');
    if (i > 0) return fin(t.slice(0, i), t.slice(i + 3), true);
    var m = /^(.+?)\s*[\u300c\u300e]\s*(.+?)\s*[\u300d\u300f]/.exec(t);
    if (m) return fin(m[1], m[2], true);
    m = /^(.+?)\s+['\u2018"\u201c]\s*(.+?)\s*['\u2019"\u201d]\s*$/.exec(t);
    if (m) return fin(m[1], m[2], true);
    var seps = [' - ', ' \u2013 ', ' \u2014 '];
    for (var k = 0; k < seps.length; k++) {
      i = t.indexOf(seps[k]);
      if (i > 0) return fin(t.slice(0, i), t.slice(i + seps[k].length), false);
    }
    return null;
    function fin(a, b, strong) {
      a = a.trim(); b = b.trim();
      return a && b ? { artist: a, title: b, strong: strong } : null;
    }
  }

  // 플레이어가 주는 {title, artist, album}을 가사 검색용 {title, rawTitle, artist}로 바꾼다(순수 함수).
  function normalizeTrack(track) {
    track = track || {};
    var raw = String(track.title == null ? '' : track.title);
    var artist = searchArtist(track.artist, track.album);
    var title = cleanTitle(raw);
    var sp = splitVideoTitle(raw);
    if (sp) {
      var same = !!artist && artistMatch(sp.artist, artist);
      if (sp.strong) {
        title = cleanTitle(sp.title);
        if (!same) artist = sp.artist;                   // 가수 칸이 채널명이거나 비어 있으면 제목의 가수를 쓴다
      } else if (!artist || same) {
        title = cleanTitle(sp.title);
        if (!artist) artist = sp.artist;
      }
    }
    return { title: title, rawTitle: raw, artist: artist };
  }

  function titleParts(t) {
    t = String(t == null ? '' : t);
    var whole = norm(t);
    var out = [whole];
    var outside = norm(t.replace(/[\(\[（【][^\)\]）】]*[\)\]）】]/g, ' '));
    if (outside && outside !== whole) out.push(outside);
    var re = /[\(\[（【]([^\)\]）】]*)[\)\]）】]/g, m;
    while ((m = re.exec(t))) {
      var inner = norm(m[1]);
      if (inner) out.push(inner);
    }
    return out;
  }

  function isLatin(x) { return /^[a-z0-9]+$/.test(x); }

  // 포함 관계. 라틴 문자 4글자 미만은 우연히 들어 있을 수 있어서 완전히 같을 때만 인정한다.
  function contains(x, y) {
    if (!x || !y) return false;
    if (x === y) return true;
    var s = x.length < y.length ? x : y;
    var l = x.length < y.length ? y : x;
    if (s.length < 2 || (isLatin(s) && s.length < 4)) return false;
    return l.indexOf(s) >= 0;
  }

  // 2 = 정확히 같음(괄호 안팎 중 하나라도), 1 = 부분 포함만, 0 = 불일치
  function titleLevel(a, b) {
    var pa = titleParts(a), pb = titleParts(b), partial = false;
    for (var i = 0; i < pa.length; i++) {
      for (var j = 0; j < pb.length; j++) {
        if (!pa[i] || !pb[j]) continue;
        if (pa[i] === pb[j]) return 2;
        var s = pa[i].length < pb[j].length ? pa[i] : pb[j];
        var l = pa[i].length < pb[j].length ? pb[j] : pa[i];
        if (s.length >= 2 && l.indexOf(s) >= 0) partial = true;
      }
    }
    return partial ? 1 : 0;
  }

  function titleMatch(a, b) { return titleLevel(a, b) > 0; }

  function artistTokens(s) {
    return String(s == null ? '' : s)
      .replace(/\s및\s/g, ',')          // YouTube Music 한국어판: "A (B) 및 C"
      .split(/\s*(?:,|&|;|\/|×|·|\(|\)|（|）|\bfeat\.?(?=\s)|\bft\.?(?=\s)|\bfeaturing\b|\band\b|\bwith\b)\s*/i)
      .map(norm)
      .filter(function (x) { return x.length > 0; });
  }

  function artistMatch(a, b) {
    var na = norm(a), nb = norm(b);
    if (!na || !nb) return false;
    if (contains(na, nb)) return true;
    var ta = artistTokens(a), tb = artistTokens(b);
    for (var i = 0; i < ta.length; i++) {
      for (var j = 0; j < tb.length; j++) {
        if (contains(ta[i], tb[j])) return true;
      }
    }
    return false;
  }

  var CJK = /[\u3131-\u318E\uAC00-\uD7A3\u3040-\u30FF\u4E00-\u9FFF]/;
  var LATIN = /[a-z]/i;

  // 한쪽에만 한글·가나·한자가 있고 다른 쪽은 라틴 문자뿐이면 표기 차이일 수 있다(아이유/IU)
  function scriptsDiffer(a, b) {
    a = String(a || ''); b = String(b || '');
    return (CJK.test(a) && !CJK.test(b) && LATIN.test(b)) || (CJK.test(b) && !CJK.test(a) && LATIN.test(a));
  }

  // 후보 가수 이름이 재생 중인 곡 제목 안에 있으면(유튜브 채널명 대신 제목에 가수가 적힌 경우) 일치로 본다
  function artistInTitle(artistName, rawTitle) {
    var nt = norm(rawTitle);
    if (!nt) return false;
    // 가수 이름이 제목 전체(괄호 안팎 포함, 또는 괄호 밖 전체)와 같으면 제목 속 가수가 아니라 제목 그 자체다
    var nA = norm(artistName);
    if (nA && (nA === nt || nA === norm(String(rawTitle).replace(/[\(\[（【][^\)\]）】]*[\)\]）】]/g, ' ')))) return false;
    var words = String(rawTitle).toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
    var toks = artistTokens(artistName);
    for (var i = 0; i < toks.length; i++) {
      var t = toks[i];
      if (t.length < 2 && !CJK.test(t)) continue;
      if (isLatin(t) && t.length < 4) { if (words.indexOf(t) >= 0) return true; }
      else if (nt.indexOf(t) >= 0) return true;
    }
    return false;
  }

  /* ---------- LRC / 일반 가사 ---------- */

  function parseLrc(text) {
    var offset = 0;
    var items = [];
    var rows = String(text == null ? '' : text).split(/\r?\n/);
    var tsRe = /\[(\d+):(\d+)(?:[.:](\d+))?\]/g;
    for (var r = 0; r < rows.length; r++) {
      var line = rows[r];
      var om = /^\s*\[offset:\s*([+-]?\d+)\s*\]/i.exec(line);
      if (om) { offset = parseInt(om[1], 10) || 0; continue; }
      var m = /^\s*((?:\[\d+:\d+(?:[.:]\d+)?\]\s*)+)(.*)$/.exec(line);
      if (!m) continue;
      var txt = m[2].replace(/<\d+:\d+(?:[.:]\d+)?>/g, '').replace(/\s+/g, ' ').trim();
      tsRe.lastIndex = 0;
      var t;
      while ((t = tsRe.exec(m[1]))) {
        var time = parseInt(t[1], 10) * 60 + parseInt(t[2], 10) + (t[3] ? parseFloat('0.' + t[3]) : 0);
        items.push({ time: time, text: txt, i: items.length });
      }
    }
    var shift = offset / 1000; // 양수면 가사를 앞당긴다
    for (var k = 0; k < items.length; k++) items[k].time = Math.max(0, items[k].time - shift);
    items.sort(function (a, b) { return a.time - b.time || a.i - b.i; });
    var out = [];
    for (var n = 0; n < items.length; n++) {
      var it = items[n];
      if (it.text === '' && (out.length === 0 || out[out.length - 1].text === '')) continue;
      out.push({ time: it.time, text: it.text });
    }
    return out;
  }

  function parsePlain(text) {
    var out = [];
    String(text == null ? '' : text).split(/\r?\n/).forEach(function (l) {
      l = l.replace(/\[\d+:\d+(?:[.:]\d+)?\]/g, '').replace(/\s+/g, ' ').trim();
      if (l) out.push(l);
    });
    return out;
  }

  /* ---------- 단어 싱크(lyricsfile, YAML) ---------- */

  // 따옴표 3종: 없음 / '..'(''→') / "..."(이스케이프). 여러 줄·블록 스칼라는 지원하지 않는다(null).
  function yamlScalar(v) {
    v = v.trim();
    if (v === '' || v === '~' || v === 'null') return '';
    var q = v.charAt(0);
    if (q === "'") {
      if (v.length < 2 || v.charAt(v.length - 1) !== "'") return null;
      var inner = v.slice(1, -1);
      if (/'(?!')/.test(inner.replace(/''/g, ''))) return null;
      return inner.replace(/''/g, "'");
    }
    if (q === '"') {
      if (v.length < 2 || v.charAt(v.length - 1) !== '"') return null;
      try { return JSON.parse(v); } catch (e) { return null; }
    }
    if (q === '|' || q === '>' || q === '&' || q === '*' || q === '[' || q === '{') return null;
    return v;
  }

  function wordEndEstimate(text) {
    return Math.min(1.2, 0.25 + 0.08 * String(text).trim().length);
  }

  // 반환: [{time, text, words:[{s, e, text}]}] (초). 모양이 예상과 다르거나 단어가 하나도 없으면 null.
  function parseLyricsfile(yaml) {
    if (typeof yaml !== 'string' || yaml === '') return null;
    var rows = yaml.split(/\r?\n/);
    var i = 0;
    while (i < rows.length && !/^lines:\s*$/.test(rows[i])) i++;
    if (i >= rows.length) return null;
    var lines = [], cur = null, word = null, lineDash = -1, anyWords = false;
    var itemRe = /^(\s*)-\s+([A-Za-z_]+):(?:\s+(.*))?\s*$/;
    var propRe = /^(\s*)([A-Za-z_]+):(?:\s+(.*))?\s*$/;
    for (i++; i < rows.length; i++) {
      var row = rows[i];
      if (row.trim() === '') continue;
      if (/^[A-Za-z_]+:/.test(row)) break;                // 들여쓰기 없는 키(plain: 등)에서 끝
      var key, val, indent, isItem = false, m = itemRe.exec(row);
      if (m) { isItem = true; }
      else m = propRe.exec(row);
      if (!m) return null;
      indent = m[1].length; key = m[2]; val = m[3] === undefined ? '' : m[3];
      if (isItem) {
        if (lineDash < 0) lineDash = indent;
        if (indent === lineDash) { cur = { start: NaN, end: NaN, text: '', words: [], hasWordsKey: false }; lines.push(cur); word = null; }
        else if (indent > lineDash && cur && cur.hasWordsKey) { word = { start: NaN, text: '' }; cur.words.push(word); }
        else return null;
      } else if (!cur) return null;
      var target;
      if (isItem) target = (indent === lineDash) ? cur : word;
      else if (indent <= lineDash + 3 && indent > lineDash) target = cur;      // "  start_ms:"
      else if (indent > lineDash + 3 && word) target = word;                 // "    start_ms:"
      else return null;
      if (target === cur && key === 'words') { cur.hasWordsKey = true; word = null; continue; }
      if (key === 'text') {
        var tx = yamlScalar(val);
        if (tx === null) return null;
        target.text = tx;
      } else if (key === 'start_ms' || key === 'end_ms') {
        var n = Number(val);
        if (val.trim() === '' || !isFinite(n)) return null;
        target[key === 'start_ms' ? 'start' : 'end'] = n / 1000;
      }
    }
    if (!lines.length) return null;
    var out = [];
    for (var a = 0; a < lines.length; a++) {
      var L0 = lines[a];
      if (!isFinite(L0.start)) return null;
      var nextStart = a + 1 < lines.length && isFinite(lines[a + 1].start) ? lines[a + 1].start : Infinity;
      var words = [];
      for (var b = 0; b < L0.words.length; b++) {
        var w = L0.words[b];
        if (!isFinite(w.start)) return null;
        words.push({ s: w.start, e: 0, text: w.text });
      }
      for (b = 0; b < words.length; b++) {
        var cw = words[b];
        if (b + 1 < words.length) {
          cw.e = Math.min(Math.max(words[b + 1].s, cw.s), cw.s + 1.5);
        } else {
          var est = wordEndEstimate(cw.text);
          var e = (isFinite(L0.end) && L0.end > cw.s) ? Math.min(L0.end, cw.s + 1.5) : cw.s + est;
          cw.e = Math.max(cw.s, Math.min(e, nextStart));
        }
      }
      if (words.length) anyWords = true;
      var item = { time: L0.start, text: words.length ? words.map(function (x) { return x.text; }).join('').replace(/\s+/g, ' ').trim() : L0.text.replace(/\s+/g, ' ').trim() };
      if (words.length) item.words = words;
      out.push(item);
    }
    if (!anyWords) return null;
    out.sort(function (x, y) { return x.time - y.time; });
    return out;
  }

  var parsedCache = (typeof WeakMap !== 'undefined') ? new WeakMap() : null;
  function wordLinesOf(c) {
    if (!c || !c.hasWordSync || typeof c.lyricsfile !== 'string') return null;
    if (parsedCache && parsedCache.has(c)) return parsedCache.get(c);
    var r = parseLyricsfile(c.lyricsfile);
    if (parsedCache) parsedCache.set(c, r);
    return r;
  }

  // 캐시에는 해석한 줄·단어만 넣는다(원문 YAML은 크다). [시작, 텍스트, [[시작, 끝, 텍스트], ...]]
  function packWordLines(lines) {
    return lines.map(function (l) {
      var r = [Math.round(l.time * 100) / 100, l.text];
      if (l.words) r.push(l.words.map(function (w) { return [Math.round(w.s * 100) / 100, Math.round(w.e * 100) / 100, w.text]; }));
      return r;
    });
  }

  function unpackWordLines(packed) {
    if (!Array.isArray(packed)) return null;
    var out = [];
    for (var i = 0; i < packed.length; i++) {
      var p = packed[i];
      if (!Array.isArray(p) || typeof p[0] !== 'number' || typeof p[1] !== 'string') return null;
      var item = { time: p[0], text: p[1] };
      if (Array.isArray(p[2])) {
        item.words = [];
        for (var j = 0; j < p[2].length; j++) {
          var w = p[2][j];
          if (!Array.isArray(w) || typeof w[0] !== 'number' || typeof w[1] !== 'number' || typeof w[2] !== 'string') return null;
          item.words.push({ s: w[0], e: w[1], text: w[2] });
        }
      }
      out.push(item);
    }
    return out.length ? out : null;
  }

  /* ---------- 후보 고르기 ---------- */

  function evaluate(c, q) {
    if (!c) return null;
    var level = titleLevel(c.trackName, q.title);
    if (!level) return null;
    var qd = q.duration > 0 ? q.duration : 0;
    var cd = c.duration > 0 ? c.duration : 0;
    var diff = (qd && cd) ? Math.abs(cd - qd) : null;
    if (level === 1 && diff !== null && diff > 7) return null;   // 부분 포함만 맞았는데 길이도 다르면 다른 노래
    // q.strict(번역 후보): 번역 가수·alias와 artistMatch인 경우만 통과한다(제목 속 가수·표기 차이 허용 없음)
    var artistOk = artistMatch(c.artistName, q.artist) || (!q.strict && artistInTitle(c.artistName, q.rawTitle || q.title));
    if (!artistOk && q.aliasNames) {
      for (var ai = 0; ai < q.aliasNames.length && !artistOk; ai++) artistOk = artistMatch(c.artistName, q.aliasNames[ai]);
    }
    // 틀린 가사보다 안 띄우는 게 낫다: 이름이 다른데 길이만 맞는 경우는 표기 차이일 때만 통과.
    // alias(iTunes 가수 검색)를 알면 이 예외는 쓰지 않고 alias와 일치해야 한다. 모르면 기존 규칙.
    var scriptOnly = false;
    if (!artistOk) {
      if (q.strict || q.hasAlias || !(diff !== null && diff <= 2 && scriptsDiffer(c.artistName, q.artist))) return null;
      scriptOnly = true;
    }

    var hasSynced = typeof c.syncedLyrics === 'string' && c.syncedLyrics.trim() !== '';
    var hasPlain = typeof c.plainLyrics === 'string' && c.plainLyrics.trim() !== '';
    var kind, text;
    if (hasSynced && (diff === null || diff <= 7)) {
      kind = 'synced'; text = c.syncedLyrics;
    } else if (hasSynced || hasPlain) {
      kind = 'plain'; text = hasPlain ? c.plainLyrics : c.syncedLyrics;
    } else if (c.instrumental) {
      if (diff !== null && diff > 3) return null;   // 길이가 다른 연주곡 항목은 같은 곡이 아니다
      kind = 'instrumental'; text = '';
    } else {
      return null;
    }
    var base = kind === 'synced' ? 1000 : kind === 'plain' ? 500 : 100;
    var score = base - (diff !== null ? Math.min(diff, 60) * 10 : 30) + (artistOk ? 100 : 0) - (level === 1 ? 150 : 0);
    var good = kind === 'synced' && (diff === null || diff <= 3);
    var wordLines = null;
    if (kind === 'synced' && (diff === null || diff <= 3)) {
      wordLines = wordLinesOf(c);
      if (wordLines) score += WORD_BONUS;
    }
    return { kind: kind, text: text, score: score, good: good, candidate: c, duration: cd, diff: diff, wordLines: wordLines, scriptOnly: scriptOnly };
  }

  function pickBest(candidates, q) {
    var best = null;
    (candidates || []).forEach(function (c) {
      var e = evaluate(c, q);
      if (e && (!best || e.score > best.score)) best = e;
    });
    return best;
  }

  function hasGood(candidates, q) {
    for (var i = 0; i < (candidates || []).length; i++) {
      var e = evaluate(candidates[i], q);
      if (e && e.good) return true;
    }
    return false;
  }

  /* ---------- 캐시 ---------- */

  function cacheKey(title, artist) { return norm(title) + '|' + norm(artist); }

  function cacheRead(storage) {
    try {
      var v = JSON.parse(storage.getItem(CACHE_KEY));
      return Array.isArray(v) ? v : [];
    } catch (e) { return []; }
  }

  function cacheGet(storage, key, duration) {
    if (!storage) return null;
    var list = cacheRead(storage);
    for (var i = list.length - 1; i >= 0; i--) {
      var it = list[i];
      if (it && it.k === key) {
        if (duration > 0 && it.dur > 0 && Math.abs(it.dur - duration) > 3) return null;
        return it;
      }
    }
    return null;
  }

  function cachePut(storage, entry) {
    if (!storage) return;
    var list = cacheRead(storage).filter(function (it) { return it && it.k !== entry.k; });
    list.push(entry);
    while (list.length > CACHE_MAX) list.shift();
    for (var tries = 0; tries < 3; tries++) {
      try { storage.setItem(CACHE_KEY, JSON.stringify(list)); return; }
      catch (e) { list = list.slice(Math.ceil(list.length / 2)); } // 용량 초과: 오래된 절반을 버린다
    }
  }

  /* ---------- 단계 검색 ---------- */

  // 가수가 여러 명일 때 첫 가수(괄호 앞까지): "식케이 (Sik-K) 및 Lil Moshpit" → "식케이"
  function firstArtist(A) {
    return String(A || '').replace(/\s및\s/g, ',').split(/\s*(?:,|&|;|\/|×|·|\(|（|\bfeat\.?(?=\s)|\bft\.?(?=\s))\s*/i)[0].trim();
  }

  function isLatinName(x) { return LATIN.test(x) && !CJK.test(x); }

  // 가수 표기 후보: 전체 표기 → 라틴 표기 → 한글 표기(괄호 안·밖, 첫 가수). 같은 표기는 한 번만.
  function artistVariants(A) {
    A = String(A || '').trim();
    if (!A) return [];
    var extra = [], m = /[\(（]([^\)）]*)[\)）]/.exec(A);
    if (m && m[1].trim()) extra.push(m[1].trim());
    var first = firstArtist(A);
    if (first) extra.push(first);
    var latin = extra.filter(isLatinName), other = extra.filter(function (x) { return !isLatinName(x); });
    var out = [A], seenN = {};
    seenN[norm(A)] = true;
    latin.concat(other).forEach(function (v) {
      var k = norm(v);
      if (k && !seenN[k]) { seenN[k] = true; out.push(v); }
    });
    return out;
  }

  // 순서: 전체 표기 → 라틴 표기 → 한글 표기 → 제목만 → "가수 - 제목" 쪼개기 → 자유 검색. 같은 요청은 한 번만.
  function stagesFor(q) {
    var T = q.title, A = q.artist, s = [], seenK = {};
    function add(p) { var k = JSON.stringify(p); if (!seenK[k]) { seenK[k] = true; s.push(p); } }
    var vars = artistVariants(A);
    if (vars.length) add({ track_name: T, artist_name: vars[0] });
    var idx = T.indexOf(' - ');                       // "가수 - 제목" 꼴이면 가수·제목을 나눈 검색을 일찍 한다
    if (idx > 0) {
      var a = T.slice(0, idx).trim(), b = T.slice(idx + 3).trim();
      if (a && b) add({ track_name: b, artist_name: a });
    }
    vars.slice(1).forEach(function (v) { add({ track_name: T, artist_name: v }); });
    add({ track_name: T });
    add({ q: A ? T + ' ' + A : T });
    return s;
  }

  /* ---------- 제목 번역(iTunes) ---------- */

  var ITUNES_BAD = /\b(?:inst|instrumental|mr|karaoke|live|cover|remix)\b/gi;

  // 제목만으로 검색한다(가수를 넣으면 제목이 틀려도 그 가수의 곡이 나와 엉뚱한 곡을 고를 수 있다).
  // 같은 제목의 다른 곡이 많아 25개까지 받고, 가수는 pickItunes가 가수 검색(alias)으로 확인한다.
  function itunesParams(q) {
    return { term: q.title, country: 'US', media: 'music', entity: 'song', limit: '25', lang: 'en_us' };
  }

  // 가수 확인: 이름이 맞거나, 곡의 artistId가 가수 검색 상위 결과의 artistId이거나, 가수 검색 첫 결과 이름과 맞을 때.
  // alias(가수 검색 결과)가 없으면(실패·0건) 이름 비교만 인정한다. 표기 차이(scriptsDiffer)만으로는 통과시키지 않는다.
  function itunesArtistOk(r, q, alias) {
    if (artistMatch(r.artistName, q.artist)) return true;
    if (!alias) return false;
    if (r.artistId != null && alias.ids.indexOf(String(r.artistId)) >= 0) return true;
    return !!alias.first && artistMatch(r.artistName, alias.first);
  }

  function artistParams(q) {
    return { term: firstArtist(q.artist), country: 'US', media: 'music', entity: 'musicArtist', limit: '3', lang: 'en_us' };
  }

  // 가수 검색 결과 → alias {ids, first, names}. 0건이면 null.
  function makeAlias(results, artist) {
    if (!Array.isArray(results)) return null;
    var rs = results.filter(function (r) { return r && typeof r.artistName === 'string' && r.artistName; }).slice(0, 3);
    if (!rs.length) return null;
    var names = [rs[0].artistName];
    artistVariants(artist).forEach(function (v) { if (isLatinName(v) && names.indexOf(v) < 0) names.push(v); });   // 가수 표기에 이미 있는 라틴 표기
    return { ids: rs.map(function (r) { return String(r.artistId); }), first: rs[0].artistName, names: names };
  }

  // iTunes 결과에서 같은 곡으로 보이는 첫 항목. 길이를 모르면 고르지 않는다(엉뚱한 곡 방지).
  function pickItunes(results, q, alias) {
    if (!Array.isArray(results) || !(q.duration > 0)) return null;
    var orig = ((q.rawTitle || '') + ' ' + (q.title || '')).toLowerCase();
    for (var i = 0; i < results.length; i++) {
      var r = results[i];
      if (!r || typeof r.trackName !== 'string' || typeof r.artistName !== 'string') continue;
      var sec = Number(r.trackTimeMillis) / 1000;
      if (!(sec > 0) || Math.abs(sec - q.duration) > 2) continue;
      var bad = r.trackName.match(ITUNES_BAD) || [];
      var allowed = true;
      for (var k = 0; k < bad.length; k++) {
        if (!new RegExp('\\b' + bad[k] + '\\b', 'i').test(orig)) { allowed = false; break; }
      }
      if (!allowed) continue;
      if (!itunesArtistOk(r, q, alias)) continue;
      var t = cleanTitle(r.trackName);
      if (!t) continue;
      return { title: t, rawTitle: r.trackName, artist: r.artistName, duration: sec };
    }
    return null;
  }

  function transStages(p) {
    return [{ track_name: p.title, artist_name: p.artist }, { track_name: p.title }];
  }

  function resultFrom(kind, text, duration, wordLines) {
    if (kind === 'synced' && wordLines && wordLines.length) {
      return { status: 'ready', kind: 'synced', wordSync: true, lines: wordLines, duration: duration || 0 };
    }
    if (kind === 'synced') {
      var lines = parseLrc(text);
      if (lines.length) return { status: 'ready', kind: 'synced', lines: lines, duration: duration || 0 };
      kind = 'plain';
    }
    var plain = parsePlain(text);
    if (!plain.length) return { status: 'none' };
    return { status: 'ready', kind: 'plain', lines: plain, duration: duration || 0 };
  }

  var SPACING = 300;                 // 요청 사이 간격(ms)
  var LRCLIB_MAX = 7;                // 곡당 LRCLIB 요청 최대
  var TRANS_RESERVE = 3;             // 번역 단계가 쓸 몫: alias 가수 검색 1번 + 번역 제목 검색 2번
  var ARTIST_CACHE_MAX = 100;         // 가수 검색 결과를 기억하는 최대 가수 수
  var SILENT_RETRY = [4000, 12000];  // 조용한 재시도 간격(ms)

  /*
   * env: { fetch, setTimeout, clearTimeout, storage, onResult, lookup }
   *   lookup(params) → Promise<iTunes results[]> (없으면 번역 단계는 하지 않는다. 반드시 끝나야 한다: 시간 제한은 lookup이 가진다)
   * 결과: {status:'idle'|'loading'|'ready'|'none'|'instrumental'|'offline', kind, lines, duration, info}
   */
  function createLoader(env) {
    var fetchFn = env.fetch, setT = env.setTimeout, clearT = env.clearTimeout;
    var lookupFn = typeof env.lookup === 'function' ? env.lookup : null;
    var storage = env.storage || null;
    var onResult = env.onResult || function () {};
    var enabled = true, paused = false, titleLookup = true;
    var gen = 0, cur = null, runningGen = -1;
    var alias, artistCache = {}, artistCacheKeys = [];
    var cands = [], tcands = [], trans = null, stage = 0, seen = {}, issued = false, lookupFailed = false, started = false, redo = false;
    var ctrl = null, debounce = null, retryTimer = null, waiter = null, retries = 0;
    var needsBegin = false, needsResume = false;
    var lastSig = '', noneKeys = {};

    if (storage && typeof storage.removeItem === 'function') {
      try { storage.removeItem(OLD_CACHE_KEY); } catch (e) { /* 무시 */ }
    }

    function emit(r) { onResult(r); }

    function resetSearch() {
      cands = []; tcands = []; trans = null; stage = 0; seen = {}; alias = undefined;
      issued = false; lookupFailed = false; started = false; redo = false;
    }

    function clearTimers() {
      if (debounce) { clearT(debounce); debounce = null; }
      if (retryTimer) { clearT(retryTimer); retryTimer = null; }
    }

    function abortFetch() {
      if (ctrl) { try { ctrl.abort(); } catch (e) { /* 무시 */ } ctrl = null; }
    }

    function wait(ms) {
      return new Promise(function (resolve, reject) {
        var w = { reject: reject, t: 0 };
        w.t = setT(function () { if (waiter === w) waiter = null; resolve(); }, ms);
        waiter = w;
      });
    }

    function cancelWait() {
      if (!waiter) return;
      var w = waiter;
      waiter = null;
      clearT(w.t);
      w.reject(new Error('cancelled'));
    }

    async function search(params) {
      var c = new AbortController();
      ctrl = c;
      var timer = setT(function () { c.abort(); }, 10000);
      try {
        var res = await fetchFn(API + '?' + new URLSearchParams(params).toString(), { signal: c.signal });
        if (res.status === 404) return [];
        if (!res.ok) {
          var err = new Error('http ' + res.status);
          err.retryable = res.status === 429 || res.status >= 500;
          if (res.status === 429 && res.headers && typeof res.headers.get === 'function') {
            var ra = Number(res.headers.get('Retry-After'));
            if (isFinite(ra) && ra > 0) err.retryAfter = Math.min(ra * 1000, 60000);
          }
          throw err;
        }
        var arr = await res.json();
        return Array.isArray(arr) ? arr : [];
      } finally {
        clearT(timer);
        if (ctrl === c) ctrl = null;
      }
    }

    // 네트워크 오류·429·5xx는 같은 요청을 4초, 12초 뒤 조용히 다시 보낸다
    async function withRetry(fn, myGen) {
      for (var k = 0; ; k++) {
        try { return await fn(); }
        catch (e) {
          if (myGen !== gen || paused || (e && e.retryable === false) || k >= SILENT_RETRY.length) throw e;
          await wait(e && e.retryAfter > 0 ? e.retryAfter : SILENT_RETRY[k]);
        }
      }
    }

    async function searchStep(params, myGen) {
      var key = JSON.stringify(params);
      if (seen[key]) return null;
      if (issued) await wait(SPACING);
      if (myGen !== gen) return null;
      issued = true;
      var list = await withRetry(function () { return search(params); }, myGen);
      seen[key] = true;
      return list;
    }

    function addCands(into, list) {
      list.forEach(function (c) {
        if (!c) return;
        for (var i = 0; i < into.length; i++) if (into[i].id === c.id && c.id != null) return;
        into.push(c);
      });
    }

    // 번역 후보는 번역된 제목·가수와 비교하고, 재생 중인 곡과 길이 차 3초 이내를 필수로 한다(점수 -20)
    function evalAll() {
      var out = [];
      var qo = alias ? Object.assign({}, cur, { aliasNames: alias.names, hasAlias: true }) : cur;
      cands.forEach(function (c) { var e = evaluate(c, qo); if (e) out.push(e); });
      if (trans && trans.picked) {
        var tq = { title: trans.picked.title, rawTitle: trans.picked.rawTitle, artist: trans.picked.artist, aliasNames: alias ? alias.names : null, strict: true, duration: cur.duration };
        tcands.forEach(function (c) {
          var e = evaluate(c, tq);
          if (!e || e.kind === 'instrumental' || e.diff === null || e.diff > 3) return;
          e.score -= 20; e.viaTitle = true;
          out.push(e);
        });
      }
      return out;
    }

    // 가수 검색(iTunes musicArtist). 결과는 메모리에 캐시(최대 100명). 실패·0건이면 alias는 null(기존 규칙).
    async function ensureAlias(myGen) {
      if (alias !== undefined) return;
      var F = firstArtist(cur.artist);
      if (!F || !(titleLookup && lookupFn)) { alias = null; return; }
      var key = norm(F), results = artistCache.hasOwnProperty(key) ? artistCache[key] : undefined;
      if (results === undefined) {
        if (issued) await wait(SPACING);
        if (myGen !== gen) return;
        issued = true;
        try { results = await lookupFn(artistParams(cur)); } catch (e) { results = null; lookupFailed = true; }
        if (myGen !== gen) return;
        if (Array.isArray(results)) {
          artistCache[key] = results; artistCacheKeys.push(key);
          while (artistCacheKeys.length > ARTIST_CACHE_MAX) delete artistCache[artistCacheKeys.shift()];
        }
      }
      alias = makeAlias(results, cur.artist);
    }

    // 표기 차이(scriptsDiffer)로만 통과한 후보가 있으면 alias로 확인한 뒤에 쓴다
    function needAlias() {
      return alias === undefined && titleLookup && !!lookupFn && !!firstArtist(cur.artist) && evalAll().some(function (e) { return e.scriptOnly; });
    }

    function pickAll() {
      var best = null;
      evalAll().forEach(function (e) { if (!best || e.score > best.score) best = e; });
      return best;
    }

    function hasGoodAll() {
      return evalAll().some(function (e) { return e.good; });
    }

    function canTranslate() {
      return titleLookup && !!lookupFn && !trans && cur && cur.duration > 0;
    }

    function origStages() {
      return stagesFor(cur).slice(0, (titleLookup && lookupFn) ? LRCLIB_MAX - TRANS_RESERVE : LRCLIB_MAX);
    }

    function finalize() {
      var best = pickAll();
      var sig = best ? best.kind + ':' + best.candidate.id + (best.wordLines ? ':w' : '') + (best.viaTitle ? ':t' : '') : 'none';
      if (sig === lastSig) return;
      lastSig = sig;
      if (!best) {
        if (cur.duration > 0 && !lookupFailed) noneKeys[cacheKey(cur.title, cur.artist)] = true;
        emit({ status: 'none' });
      } else if (best.kind === 'instrumental') {
        emit({ status: 'instrumental' });
      } else {
        var r = resultFrom(best.kind, best.text, best.duration, best.wordLines);
        if (r.status === 'ready') {
          if (r.wordSync) cachePut(storage, { k: cacheKey(cur.title, cur.artist), kind: 'word', lines: packWordLines(r.lines), dur: best.duration });
          else cachePut(storage, { k: cacheKey(cur.title, cur.artist), kind: best.kind, text: best.text, dur: best.duration });
          r.info = { artist: best.candidate.artistName, title: best.candidate.trackName, duration: best.duration, viaTitle: !!best.viaTitle };
        }
        emit(r);
      }
    }

    function scheduleRetry(myGen) {
      if (retries >= 2) { emit({ status: 'offline' }); return; }
      var delay = retries === 0 ? 60000 : 300000;
      if (retries === 0) emit({ status: 'offline' });
      retries++;
      retryTimer = setT(function () {
        retryTimer = null;
        if (myGen === gen && !paused) run(myGen);
      }, delay);
    }

    function usableBest() {
      var b = pickAll();
      return !!b && (b.kind === 'synced' || b.kind === 'plain');
    }

    async function run(myGen) {
      if (runningGen === myGen) return;
      runningGen = myGen;
      started = true;
      var again = false;
      try {
        var stages = origStages();
        if (needAlias()) { await ensureAlias(myGen); if (myGen !== gen) return; }
        while (stage < stages.length) {
          if (hasGoodAll()) break;
          if (paused) { needsResume = true; return; }
          var list = await searchStep(stages[stage], myGen);
          if (myGen !== gen) return;
          if (list) addCands(cands, list);
          stage++;
          if (needAlias()) { await ensureAlias(myGen); if (myGen !== gen) return; }
        }
        if (!hasGoodAll() && titleLookup && lookupFn && cur.duration > 0) {
          // alias(가수 검색의 이름)로도 원래 제목을 한 번 찾아본다
          await ensureAlias(myGen);
          if (myGen !== gen) return;
          if (alias && !hasGoodAll()) {
            var as = { track_name: cur.title, artist_name: alias.first };
            if (!seen[JSON.stringify(as)] && norm(alias.first) !== norm(cur.artist) && !stagesFor(cur).some(function (x) { return x.artist_name && norm(x.artist_name) === norm(alias.first); })) {
              if (paused) { needsResume = true; return; }
              var al = await searchStep(as, myGen);
              if (myGen !== gen) return;
              if (al) addCands(cands, al);
            }
          }
        }
        if (!hasGoodAll() && canTranslate()) {
          trans = { picked: null, stage: 0 };
          if (issued) await wait(SPACING);
          if (myGen !== gen) return;
          issued = true;
          var results = null;
          try { results = await lookupFn(itunesParams(cur)); } catch (e) { lookupFailed = true; }
          if (myGen !== gen) return;
          trans.picked = pickItunes(results, cur, alias);
        }
        if (trans && trans.picked) {
          var tst = transStages(trans.picked);
          while (trans.stage < tst.length) {
            if (hasGoodAll()) break;
            if (paused) { needsResume = true; return; }
            var tl = await searchStep(tst[trans.stage], myGen);
            if (myGen !== gen) return;
            if (tl) addCands(tcands, tl);
            trans.stage++;
          }
        }
        finalize();
        again = redo; redo = false;
      } catch (e) {
        if (myGen !== gen) return;
        if (paused) { needsResume = true; return; }
        if (usableBest()) { finalize(); return; }     // 한 단계가 끝내 실패해도 모은 후보가 쓸 만하면 그것을 쓴다
        scheduleRetry(myGen);
      } finally {
        if (runningGen === myGen) runningGen = -1;
      }
      if (again && myGen === gen) followUp();
    }

    // 길이를 알게 됐을 때: 이미 받은 후보에서 다시 고르고, 좋은 후보가 없으면 남은 단계(번역 포함)를 이어간다
    function followUp() {
      if (needAlias()) run(gen);
      else if (hasGoodAll()) finalize();
      else if (stage < origStages().length || canTranslate()) run(gen);
      else if (cands.length || tcands.length) finalize();
    }

    function begin() {
      debounce = null;
      if (!cur || !enabled) return;
      if (paused) { needsBegin = true; return; }
      var key = cacheKey(cur.title, cur.artist);
      var hit = cacheGet(storage, key, cur.duration);
      if (hit) {
        var r;
        if (hit.kind === 'word') {
          var wl = unpackWordLines(hit.lines);
          r = wl ? { status: 'ready', kind: 'synced', wordSync: true, lines: wl, duration: hit.dur || 0 } : { status: 'none' };
        } else r = resultFrom(hit.kind, hit.text, hit.dur);
        if (r.status === 'ready') { lastSig = 'cache'; cur.cacheDur = hit.dur || 0; emit(r); return; }
      }
      if (noneKeys[key]) { emit({ status: 'none' }); return; }
      run(gen);
    }

    function request(track) {
      gen++;
      abortFetch(); cancelWait();
      clearTimers();
      runningGen = -1;
      needsBegin = needsResume = false;
      retries = 0; resetSearch(); lastSig = '';
      cur = { title: String(track.title || ''), rawTitle: String(track.rawTitle || track.title || ''), cacheDur: 0, artist: String(track.artist || ''), duration: track.duration > 0 ? track.duration : 0 };
      if (!enabled) { emit({ status: 'idle' }); return; }
      emit({ status: 'loading' });
      debounce = setT(begin, 800);
    }

    function cancel() {
      gen++;
      abortFetch(); cancelWait();
      clearTimers();
      runningGen = -1;
      needsBegin = needsResume = false;
      cur = null; resetSearch();
      emit({ status: 'idle' });
    }

    function setDuration(d) {
      if (!cur || !(d > 0)) return;
      var prev = cur.duration;
      cur.duration = d;
      if (lastSig === 'cache' && cur.cacheDur > 0 && Math.abs(cur.cacheDur - d) > 3 && runningGen !== gen && !paused) {
        // 캐시된 가사의 길이가 실제 곡과 3초 넘게 다르면 다시 검색한다
        lastSig = ''; resetSearch(); retries = 0; cur.cacheDur = 0;
        run(gen);
        return;
      }
      if (prev === d || debounce || retryTimer || paused || !started) return;
      if (runningGen === gen) { redo = true; return; }
      followUp();
    }

    function setEnabled(v) {
      v = !!v;
      if (v === enabled) return;
      enabled = v;
      if (!v) {
        gen++; abortFetch(); cancelWait(); clearTimers(); runningGen = -1;
        needsBegin = needsResume = false;
        emit({ status: 'idle' });
      } else if (cur) {
        request(cur);
      }
    }

    function setTitleLookup(v) {
      v = !!v;
      if (v === titleLookup) return;
      titleLookup = v;
      noneKeys = {};
      if (cur && enabled) request(cur);
    }

    function setPaused(p) {
      p = !!p;
      if (p === paused) return;
      paused = p;
      if (p) {
        if (debounce) { clearT(debounce); debounce = null; needsBegin = true; }
        if (retryTimer) { clearT(retryTimer); retryTimer = null; needsResume = true; }
        if (waiter) { needsResume = true; cancelWait(); }
        if (ctrl) { needsResume = true; abortFetch(); }
      } else if (cur && enabled) {
        if (needsBegin) { needsBegin = false; begin(); }
        else if (needsResume) { needsResume = false; run(gen); }
      }
    }

    return { request: request, cancel: cancel, setDuration: setDuration, setEnabled: setEnabled, setTitleLookup: setTitleLookup, setPaused: setPaused };
  }

  L.norm = norm;
  L.cleanTitle = cleanTitle;
  L.displayArtist = displayArtist;
  L.searchArtist = searchArtist;
  L.splitVideoTitle = splitVideoTitle;
  L.normalizeTrack = normalizeTrack;
  L.titleMatch = titleMatch;
  L.titleLevel = titleLevel;
  L.artistInTitle = artistInTitle;
  L.scriptsDiffer = scriptsDiffer;
  L.artistMatch = artistMatch;
  L.parseLrc = parseLrc;
  L.parsePlain = parsePlain;
  L.parseLyricsfile = parseLyricsfile;
  L.packWordLines = packWordLines;
  L.unpackWordLines = unpackWordLines;
  L.pickBest = pickBest;
  L.hasGood = hasGood;
  L.stagesFor = stagesFor;
  L.itunesParams = itunesParams;
  L.pickItunes = pickItunes;
  L.artistParams = artistParams;
  L.makeAlias = makeAlias;
  L.firstArtist = firstArtist;
  L.createLoader = createLoader;
  L.CACHE_KEY = CACHE_KEY;
  L.OLD_CACHE_KEY = OLD_CACHE_KEY;

  NP.lyrics = L;
  if (typeof module !== 'undefined' && module.exports) module.exports = L;
})();
