/* 배경: 앨범 커버를 강하게 흐려 텍스처로 올리고, 큰 규모의 느린 도메인 워프로 색이 부드럽게 번지게 그린다(WebGL2) */
(function () {
  'use strict';
  var NP = window.NP = window.NP || {};

  var RENDER_SCALE = 0.5;
  var TEX = 64;                      // 커버를 줄이는 크기
  var FADE_SEC = 1.5;                // 곡이 바뀔 때 교차하는 시간
  var NEUTRAL = [0.5, 0.5, 0.52];

  var VERT = '#version 300 es\n' +
    'void main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(p*2.0-1.0,0.0,1.0);}';

  var FRAG = '#version 300 es\n' +
    'precision highp float;\n' +
    'uniform vec2 res; uniform float t, fade, bass, bright, mact; uniform vec2 mouse; uniform vec3 avgA, avgB; uniform sampler2D tA, tB;\n' +
    'out vec4 outc;\n' +
    'float hash(vec2 p){ vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }\n' +
    // 노랑·주황은 어두워지면 탁한 갈색·올리브가 되니 붉은 쪽으로 옮긴다
    'vec3 warm(vec3 c){ float w = smoothstep(0.1, 0.35, (min(c.r, c.g) - c.b) / max(c.r, 0.02)); c.g *= 1.0 - 0.5 * w; return c; }\n' +
    'float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);\n' +
    '  return mix(mix(hash(i), hash(i+vec2(1.,0.)), f.x), mix(hash(i+vec2(0.,1.)), hash(i+vec2(1.,1.)), f.x), f.y); }\n' +
    'void main(){\n' +
    '  vec2 frag = gl_FragCoord.xy;\n' +
    '  vec2 uv = frag / res;\n' +
    '  float asp = res.x / res.y;\n' +
    '  vec2 p = vec2(uv.x * asp, 1.0 - uv.y);\n' +
    '  vec2 md = (uv - mouse) * vec2(asp, 1.0);\n' +
    '  float mg = exp(-dot(md, md) * 3.0) * mact;\n' +
    // 크고 느린 도메인 워프: 낮은 주파수 노이즈로 한 번, 그 결과로 또 한 번 흔든다
    '  vec2 a = p * 0.85 + vec2(t * 0.011, t * 0.007);\n' +
    '  vec2 w1 = vec2(noise(a), noise(a + vec2(5.2, 1.3)));\n' +
    '  vec2 b = p * 1.35 + w1 * 1.6 + vec2(-t * 0.009, t * 0.013);\n' +
    '  vec2 w2 = vec2(noise(b + vec2(1.7, 9.2)), noise(b + vec2(8.3, 2.8)));\n' +
    '  vec2 q = vec2(uv.x, 1.0 - uv.y);\n' +
    '  q = vec2(0.5, 0.4) + (q - 0.5) * 0.85 + (w1 - 0.5) * 0.36 + (w2 - 0.5) * 0.2 - md * 0.05 * mg;\n' +
    '  vec3 c = mix(texture(tA, q).rgb, texture(tB, q).rgb, fade);\n' +
    '  c = warm(c);\n' +
    '  float l = dot(c, vec3(0.299, 0.587, 0.114));\n' +
    '  c = max(mix(vec3(l), c, 1.2), 0.0);\n' +                         // 채도 1.2배
    '  float gain = (1.0 + 0.08 * bass) * bright;\n' +
    // 바탕: 커버의 어두운 쪽 평균색. 번짐: 워프된 커버 색을 큰 덩어리 마스크로 얹는다(가사 자리는 약하게)
    '  vec3 base = warm(mix(avgA, avgB, fade));\n' +
    '  float sat = (max(max(base.r, base.g), base.b) - min(min(base.r, base.g), base.b)) / max(max(base.r, base.g), max(base.b, 0.05));\n' +
    '  base = mix(base, vec3(0.30, 0.27, 0.62) * dot(base, vec3(0.333)) * 2.2, 0.5 * clamp(sat * 2.0, 0.0, 1.0));\n' +
    '  float bl = dot(base, vec3(0.299, 0.587, 0.114));\n' +
    '  float lb = (0.075 + 0.1 * pow(bl, 0.8)) * gain;\n' +
    '  base = base * lb / max(bl, 0.04);\n' +
    '  float lt = (0.065 + 0.15 * pow(l, 0.8)) * gain;\n' +
    '  lt = lt / pow(1.0 + pow(lt / 0.27, 4.0), 0.25);\n' +             // 밝기 상한: 흰 커버·밝은 설정에서도 가사가 읽힌다
    '  vec3 blob = c * lt * 1.35 / max(l, 0.04);\n' +
    '  float m = smoothstep(0.40, 0.62, w1.x * 0.55 + w2.y * 0.45);\n' +
    '  float rw = mix(0.15, 1.0, smoothstep(0.18, 0.6, length((uv - vec2(0.3, 0.5)) * vec2(1.0, 1.6))));\n' +
    '  vec3 col = mix(base, blob, m * rw);\n' +
    '  col *= min(1.0, 0.5 / max(max(col.r, max(col.g, col.b)), 0.001));\n' +   // 한 채널만 튀는 것 방지
    '  col *= 1.0 - 0.18 * smoothstep(0.45, 1.15, length((uv - 0.5) * vec2(1.0, 1.25)));\n' +
    '  col += vec3(0.03) * mg;\n' +
    '  col += (hash(frag) + hash(frag + 17.31) - 1.0) / 255.0;\n' +
    '  outc = vec4(col, 1.0);\n' +
    '}\n';

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

  var S = NP.scene = { active: false, NEUTRAL: NEUTRAL };

  var bg, gl, prog = null, loc = {};
  var texA = null, texB = null;
  var avgA = NEUTRAL, avgB = NEUTRAL;   // 바탕색(어두운 쪽에 무게를 둔 평균)
  var canA = null, canB = null;        // 컨텍스트가 복구될 때 다시 올릴 원본(64x64)
  var fade = 1;
  var srcKey = null, loadToken = 0;

  function compile(type, src) {
    var sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(sh));
    return sh;
  }

  function newTex() {
    var t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.MIRRORED_REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.MIRRORED_REPEAT);
    return t;
  }

  function upload(tex, canvas) {
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
  }

  function flat(rgb) {
    var c = document.createElement('canvas');
    c.width = c.height = 8;
    var x = c.getContext('2d');
    var g = x.createLinearGradient(0, 0, 8, 8);     // 아주 약한 기울기로 단조로움을 줄인다
    var r = rgb[0] * 255, gr = rgb[1] * 255, b = rgb[2] * 255;
    g.addColorStop(0, 'rgb(' + Math.round(clamp(r * 1.08, 0, 255)) + ',' + Math.round(clamp(gr * 1.08, 0, 255)) + ',' + Math.round(clamp(b * 1.08, 0, 255)) + ')');
    g.addColorStop(1, 'rgb(' + Math.round(r * 0.9) + ',' + Math.round(gr * 0.9) + ',' + Math.round(b * 0.9) + ')');
    x.fillStyle = g; x.fillRect(0, 0, 8, 8);
    return c;
  }

  // 커버를 한 번 강하게 흐린다(가장자리가 비지 않게 크게 그린 뒤 필터)
  function blurred(img) {
    var c = document.createElement('canvas');
    c.width = c.height = TEX;
    var x = c.getContext('2d');
    var w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
    var side = Math.min(w, h), sx = (w - side) / 2, sy = (h - side) / 2;
    if ('filter' in x) {
      x.filter = 'blur(6px)';
      x.drawImage(img, sx, sy, side, side, -12, -12, TEX + 24, TEX + 24);
      x.filter = 'none';
    } else {
      var s = document.createElement('canvas');
      s.width = s.height = 8;
      s.getContext('2d').drawImage(img, sx, sy, side, side, 0, 0, 8, 8);
      x.imageSmoothingQuality = 'high';
      x.drawImage(s, 0, 0, TEX, TEX);
    }
    return c;
  }

  function setup() {
    prog = gl.createProgram();
    gl.attachShader(prog, compile(gl.VERTEX_SHADER, VERT));
    gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) console.error(gl.getProgramInfoLog(prog));
    gl.useProgram(prog);
    ['res', 't', 'fade', 'bass', 'bright', 'mact', 'mouse', 'tA', 'tB', 'avgA', 'avgB'].forEach(function (n) { loc[n] = gl.getUniformLocation(prog, n); });
    gl.uniform1i(loc.tA, 0);
    gl.uniform1i(loc.tB, 1);
    texA = newTex(); texB = newTex();
    if (!canA) { canA = flat(NEUTRAL); canB = canA; }
    gl.activeTexture(gl.TEXTURE0); upload(texA, canA);
    gl.activeTexture(gl.TEXTURE1); upload(texB, canB);
  }

  S.init = function (canvas) {
    bg = canvas;
    gl = bg.getContext('webgl2', { antialias: false, alpha: false, depth: false, stencil: false });
    if (gl) {
      bg.addEventListener('webglcontextlost', function (e) { e.preventDefault(); });
      bg.addEventListener('webglcontextrestored', setup);
      setup();
    }
    window.addEventListener('resize', S.resize);
    S.resize();
  };

  S.resize = function () {
    bg.width = Math.max(1, Math.round(window.innerWidth * RENDER_SCALE));
    bg.height = Math.max(1, Math.round(window.innerHeight * RENDER_SCALE));
  };

  // 흐린 커버의 평균색: 밝은 해 같은 작은 하이라이트가 바탕을 물들이지 않게 어두운 픽셀에 무게를 둔다
  function averageOf(canvas) {
    try {
      var d = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
      var r = 0, g = 0, b = 0, w = 0;
      for (var i = 0; i < d.length; i += 4) {
        var lum = (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) / 255, k = Math.exp(-lum * 6);
        r += d[i] * k; g += d[i + 1] * k; b += d[i + 2] * k; w += k;
      }
      return w > 0 ? [r / w / 255, g / w / 255, b / w / 255] : NEUTRAL;
    } catch (e) { return NEUTRAL; }
  }

  function swapIn(canvas, avg) {
    canA = canB; canB = canvas; fade = 0;
    avgA = avgB; avgB = avg;
    if (gl && !gl.isContextLost()) {
      gl.activeTexture(gl.TEXTURE0); upload(texA, canA);
      gl.activeTexture(gl.TEXTURE1); upload(texB, canB);
    }
    S.active = true;
  }

  /* 배경에 쓸 색의 출처: url이 있으면 커버, 없으면 rgb 한 색(커버 없음·커버 색 끔) */
  S.setSource = function (url, rgb) {
    var key = url ? 'u:' + url : 'c:' + (rgb || NEUTRAL).join(',');
    if (key === srcKey) return;
    srcKey = key;
    var token = ++loadToken;
    if (!url) { swapIn(flat(rgb || NEUTRAL), rgb || NEUTRAL); return; }
    var img = new Image();
    img.onload = function () {
      if (token !== loadToken) return;
      var bc = blurred(img);
      swapIn(bc, averageOf(bc));
      img.onload = null; img.onerror = null; img.src = '';
    };
    img.onerror = function () { if (token === loadToken) swapIn(flat(rgb || NEUTRAL), rgb || NEUTRAL); };
    img.src = url;
  };

  /* input: {now(초), elapsed, bass, bright, mouseActive, mouseX, mouseY(0..1, 위가 0)} */
  var mact = 0;
  S.frame = function (input) {
    if (fade < 1) {
      fade = Math.min(1, fade + input.elapsed / FADE_SEC);
      if (fade >= 1) S.active = false;
    }
    mact += ((input.mouseActive ? 1 : 0) - mact) * (1 - Math.exp(-3.0 * input.elapsed));
    if (!gl || gl.isContextLost()) return;
    gl.viewport(0, 0, bg.width, bg.height);
    gl.uniform2f(loc.res, bg.width, bg.height);
    gl.uniform1f(loc.t, input.now % 3600);
    gl.uniform1f(loc.fade, fade * fade * (3 - 2 * fade));
    gl.uniform1f(loc.bass, input.bass);
    gl.uniform1f(loc.bright, input.bright);
    gl.uniform1f(loc.mact, mact);
    gl.uniform3f(loc.avgA, avgA[0], avgA[1], avgA[2]);
    gl.uniform3f(loc.avgB, avgB[0], avgB[1], avgB[2]);
    gl.uniform2f(loc.mouse, input.mouseX, 1 - input.mouseY);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
})();
