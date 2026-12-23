(function (global) {
  'use strict';

  var TAU = Math.PI * 2;
  var GATE_NAMES = ['Source', 'Schema', 'ACE', 'Rate', 'Distance'];
  var GATE_X = [-0.66, -0.33, 0, 0.33, 0.66];
  var GATE_Z = 0.34, GATE_Y0 = 0.02, GATE_Y1 = 0.84, GATE_THICK = 0.026;
  var LANE_START = -0.98, LANE_END = 1.0;
  var CRATE_BASE = 0.22, TRAVEL_SECONDS = 2.6;
  var PARTICLE_CAP = 400, MAX_DT = 0.05, CRACK_GROW_MS = 420;
  var CRACK_HOLD_MS = 700, CRACK_FADE_MS = 900;
  var COL = {
    bg: '#121110', panel: '#1a1714', text: '#f2ede5', amber: '#e9a66b', ok: '#86c493', bad: '#e48471',
    textRgb: '242,237,229', amberRgb: '233,166,107', okRgb: '134,196,147',
    badRgb: '228,132,113', greyRgb: '170,164,154'
  };
  var KIND_AMBER = { normal: true, flood: true };
  var KINDS = ['normal', 'fake', 'amount', 'ace', 'flood', 'far'];
  var TAG_TEXT = { fake: 'source ?', amount: 'amount 9999', ace: 'no ACE', far: '123 m' };
  var FONT_GATE_NARROW = '600 12px "IBM Plex Sans Thai","Anuphan",system-ui,sans-serif';
  var FONT_GATE_WIDE = '600 13px "IBM Plex Sans Thai","Anuphan",system-ui,sans-serif';
  var FONT_TAG = '600 10px "IBM Plex Sans Thai","Anuphan",system-ui,sans-serif';
  var FONT_END = '600 12px "IBM Plex Sans Thai","Anuphan",system-ui,sans-serif';

  var CAM = { x: -2.2, y: 1.4, z: 3.4 }, TARGET = { x: 0.08, y: 0.3, z: 0 };
  function sub(a, b) { return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z }; }
  function cross(a, b) {
    return { x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x };
  }
  function dot(a, b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
  function norm(v) {
    var l = Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z) || 1;
    return { x: v.x / l, y: v.y / l, z: v.z / l };
  }
  var FWD = norm(sub(TARGET, CAM));
  var RIGHT = norm(cross(FWD, { x: 0, y: 1, z: 0 }));
  var CAM_UP = cross(RIGHT, FWD);
  var LIGHT = norm({ x: -0.35, y: 0.85, z: 0.5 });
  var FACES = [
    { idx: [1, 3, 7, 5], n: { x: 0, y: 0, z: 1 } }, { idx: [0, 2, 6, 4], n: { x: 0, y: 0, z: -1 } },
    { idx: [4, 5, 7, 6], n: { x: 1, y: 0, z: 0 } }, { idx: [0, 1, 3, 2], n: { x: -1, y: 0, z: 0 } },
    { idx: [2, 3, 7, 6], n: { x: 0, y: 1, z: 0 } }, { idx: [0, 1, 5, 4], n: { x: 0, y: -1, z: 0 } }
  ];

  function rawProject(x, y, z) {
    var rx = x - CAM.x, ry = y - CAM.y, rz = z - CAM.z;
    var depth = Math.max(0.05, rx * FWD.x + ry * FWD.y + rz * FWD.z);
    var u = (rx * RIGHT.x + ry * RIGHT.y + rz * RIGHT.z) / depth;
    var v = (rx * CAM_UP.x + ry * CAM_UP.y + rz * CAM_UP.z) / depth;
    return { u: u, v: -v, depth: depth };
  }
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function easeInOutCubic(t) { return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; }
  function easeOutQuad(t) { return 1 - (1 - t) * (1 - t); }
  function makeRng(seed) {
    var s = seed >>> 0;
    return function () { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  }
  function rotateLocal(x, y, z, cx, sx, cy, sy, cz, sz) {
    var y1 = y * cx - z * sx, z1 = y * sx + z * cx;
    var x2 = x * cy + z1 * sy, z2 = -x * sy + z1 * cy;
    return { x: x2 * cz - y1 * sz, y: x2 * sz + y1 * cz, z: z2 };
  }
  function roundRect(c, x, y, w, h, r) {
    var rr = Math.min(r, w / 2, h / 2);
    c.beginPath();
    c.moveTo(x + rr, y); c.lineTo(x + w - rr, y); c.quadraticCurveTo(x + w, y, x + w, y + rr);
    c.lineTo(x + w, y + h - rr); c.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
    c.lineTo(x + rr, y + h); c.quadraticCurveTo(x, y + h, x, y + h - rr);
    c.lineTo(x, y + rr); c.quadraticCurveTo(x, y, x + rr, y); c.closePath();
  }

  function create(canvas, options) {
    var ctx = canvas.getContext('2d');
    var opts = options || {};
    var labels = {
      client: (opts.labels && opts.labels.client) || 'Client',
      handler: (opts.labels && opts.labels.handler) || 'Handler'
    };
    var reduced = !!opts.reduced;
    var W = 640, H = 360, dpr = 1, layout = null, grads = {}, gateGrads = [];
    var gateOrder = [0, 1, 2, 3, 4], labelLayout = [], tagWidths = {}, gates = [];
    var crates = [], flashes = [], pendingCallbacks = [];
    var particles = new Array(PARTICLE_CAP), pCursor = 0;
    var handlerPulse = { start: 0, dur: 600, active: false };
    var shake = { start: 0, dur: 160, amp: 3, active: false };
    var simTime = 0, running = false, rafId = 0, lastTs = 0, crackSeed = 1, fireCount = 0;

    for (var pi = 0; pi < PARTICLE_CAP; pi++) {
      particles[pi] = {
        active: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0,
        rot: 0, vr: 0, size: 0.04, rgb: COL.textRgb, life: 0, maxLife: 1, bounced: false
      };
    }
    function newGates() {
      gates = [];
      for (var k = 0; k < GATE_NAMES.length; k++) {
        gates.push({
          index: k, x: GATE_X[k], name: GATE_NAMES[k], tintType: null,
          tintStart: 0, tintDur: 1, rings: [], crackSets: []
        });
      }
    }
    newGates();

    function nowMs() {
      return (global.performance && typeof global.performance.now === 'function')
        ? global.performance.now() : Date.now();
    }
    var rafFn = typeof global.requestAnimationFrame === 'function'
      ? function (cb) { return global.requestAnimationFrame(cb); }
      : function (cb) { return setTimeout(function () { cb(nowMs()); }, 16); };
    var cafFn = typeof global.cancelAnimationFrame === 'function'
      ? function (id) { global.cancelAnimationFrame(id); }
      : function (id) { clearTimeout(id); };

    function project(x, y, z) {
      var r = rawProject(x, y, z);
      return {
        x: layout.offX + r.u * layout.scaleX,
        y: layout.offY + r.v * layout.scaleY,
        depth: r.depth,
        s: (layout.scaleX + layout.scaleY) * 0.5 / r.depth
      };
    }

    function calculateLayout() {
      var uMin = Infinity, uMax = -Infinity, yMin = Infinity, yMax = -Infinity;
      function add(x, y, z) {
        var r = rawProject(x, y, z);
        uMin = Math.min(uMin, r.u); uMax = Math.max(uMax, r.u);
        yMin = Math.min(yMin, r.v); yMax = Math.max(yMax, r.v);
      }
      add(-1.34, 0.70, -0.18); add(-1.04, 0.70, -0.18); add(-1.34, 0.22, -0.10);
      add(-1.04, 0.22, -0.10); add(-1.19, 0.0, -0.12);
      add(1.02, 0.84, 0.12); add(1.29, 0.84, 0.12); add(1.02, 0.0, 0.12);
      add(1.29, 0.0, 0.12); add(1.29, 0.84, -0.08);
      for (var g = 0; g < GATE_X.length; g++) {
        add(GATE_X[g], GATE_Y1, -GATE_Z); add(GATE_X[g], GATE_Y1, GATE_Z);
        add(GATE_X[g], GATE_Y0, -GATE_Z); add(GATE_X[g], GATE_Y0, GATE_Z);
      }
      add(LANE_START, 0, 0.46); add(LANE_END, 0, 0.46); add(-0.75, 0, -0.46); add(0.9, 0, -0.46);
      var narrow = W < 640, padX = narrow ? 12 : 28, topBand = narrow ? 64 : 46, bottomBand = 30;
      var availW = Math.max(40, W - padX * 2), availH = Math.max(40, H - topBand - bottomBand);
      var spanU = Math.max(0.001, uMax - uMin), spanY = Math.max(0.001, yMax - yMin);
      var fitK = 0.92;
      var fitX = availW * fitK / spanU, fitY = availH * fitK / spanY;
      var scaleX = fitX, scaleY = fitY;
      layout = {
        narrow: narrow, scaleX: scaleX, scaleY: scaleY, topBand: topBand,
        offX: (W - spanU * scaleX) * 0.5 - uMin * scaleX,
        offY: topBand + (availH - spanY * scaleY) * 0.5 - yMin * scaleY
      };
      gateOrder = [0, 1, 2, 3, 4].slice().sort(function (a, b) {
        return rawProject(GATE_X[b], 0.4, 0).depth - rawProject(GATE_X[a], 0.4, 0).depth;
      });
    }

    function buildGradients() {
      var g = ctx.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, '#181512'); g.addColorStop(0.5, COL.bg); g.addColorStop(1, '#0d0c0b');
      grads.bg = g;
      var fc = project(0.05, 0, 0.05), rad = Math.max(W, H) * 0.62;
      g = ctx.createRadialGradient(fc.x, fc.y, 0, fc.x, fc.y, rad);
      g.addColorStop(0, 'rgba(233,166,107,0.17)');
      g.addColorStop(0.42, 'rgba(233,166,107,0.055)');
      g.addColorStop(1, 'rgba(233,166,107,0)');
      grads.floorGlow = g;
      g = ctx.createRadialGradient(W * 0.5, H * 0.47, Math.min(W, H) * 0.2, W * 0.5, H * 0.5, Math.max(W, H) * 0.78);
      g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(0.62, 'rgba(0,0,0,0.10)');
      g.addColorStop(1, 'rgba(0,0,0,0.48)');
      grads.vignette = g;
      var m1 = project(-1.30, 0.64, -0.10), m2 = project(-1.08, 0.30, -0.10);
      g = ctx.createLinearGradient(m1.x, m1.y, m2.x, m2.y);
      g.addColorStop(0, '#24322d'); g.addColorStop(0.55, '#18211e'); g.addColorStop(1, '#0f1513');
      grads.monitor = g;
      var r1 = project(1.04, 0.80, 0.12), r2 = project(1.27, 0.03, 0.12);
      g = ctx.createLinearGradient(r1.x, r1.y, r2.x, r2.y);
      g.addColorStop(0, '#27221d'); g.addColorStop(0.5, '#1b1815'); g.addColorStop(1, '#12100e');
      grads.rack = g;
      gateGrads = [];
      for (var k = 0; k < GATE_X.length; k++) {
        var gx = GATE_X[k] - GATE_THICK * 0.5;
        var p1 = project(gx, GATE_Y1, -GATE_Z), p2 = project(gx, GATE_Y0, GATE_Z);
        var gg = ctx.createLinearGradient(p1.x, p1.y, p2.x, p2.y);
        gg.addColorStop(0, 'rgba(214,222,219,0.20)');
        gg.addColorStop(0.42, 'rgba(142,151,149,0.045)');
        gg.addColorStop(0.75, 'rgba(205,213,209,0.09)');
        gg.addColorStop(1, 'rgba(220,227,222,0.14)');
        gateGrads.push(gg);
      }
    }

    function buildLabelLayout() {
      var narrow = layout.narrow, font = narrow ? FONT_GATE_NARROW : FONT_GATE_WIDE;
      ctx.font = font;
      var entries = [];
      for (var g = 0; g < GATE_NAMES.length; g++) {
        var xN = GATE_X[g] - GATE_THICK * 0.5;
        var pBack = project(xN, GATE_Y1, -GATE_Z);
        var pFront = project(xN, GATE_Y1, GATE_Z);
        var top = project(xN, GATE_Y1, 0);
        var topEdgeY = Math.min(pBack.y, pFront.y);
        var numText = String(g + 1), nameText = GATE_NAMES[g];
        var numW = ctx.measureText(numText).width, nameW = ctx.measureText(nameText).width;
        var contentW = narrow ? Math.max(numW, nameW) : numW + 4 + nameW;
        var boxW = contentW + 12;
        var boxH = narrow ? 30 : 18;
        var boxTop = Math.max(2, topEdgeY - 10 - boxH);
        entries.push({
          top: top, topEdgeY: topEdgeY, numText: numText, nameText: nameText, numW: numW, nameW: nameW,
          boxW: boxW, boxH: boxH, x: top.x, y: boxTop, left: 0
        });
      }
      var pad = 8, gap = narrow ? 4 : 8, n = entries.length, k;
      for (k = 0; k < n; k++) {
        var hw = entries[k].boxW * 0.5;
        entries[k].x = clamp(entries[k].x, pad + hw, Math.max(pad + hw, W - pad - hw));
      }
      for (k = 1; k < n; k++) {
        var minX = entries[k - 1].x + entries[k - 1].boxW * 0.5 + gap + entries[k].boxW * 0.5;
        if (entries[k].x < minX) entries[k].x = minX;
      }
      var over = entries[n - 1].x + entries[n - 1].boxW * 0.5 - (W - pad);
      if (over > 0) {
        for (k = 0; k < n; k++) entries[k].x -= over;
        entries[0].x = Math.max(entries[0].x, pad + entries[0].boxW * 0.5);
        for (k = 1; k < n; k++) {
          var again = entries[k - 1].x + entries[k - 1].boxW * 0.5 + gap + entries[k].boxW * 0.5;
          if (entries[k].x < again) entries[k].x = again;
        }
      }
      for (k = 0; k < n; k++) {
        entries[k].left = entries[k].x - (narrow ? 0 : (entries[k].numW + 4 + entries[k].nameW) * 0.5);
      }
      labelLayout = entries;
    }

    function measureTags() {
      tagWidths = {};
      ctx.font = FONT_TAG;
      for (var kind in TAG_TEXT) {
        if (Object.prototype.hasOwnProperty.call(TAG_TEXT, kind)) {
          tagWidths[kind] = ctx.measureText(TAG_TEXT[kind]).width;
        }
      }
    }

    function resize(cssWidth, cssHeight) {
      var w = Number(cssWidth), h = Number(cssHeight);
      if (!isFinite(w) || w <= 0) w = canvas.clientWidth > 0 ? canvas.clientWidth : W;
      if (!isFinite(h) || h <= 0) h = canvas.clientHeight > 0 ? canvas.clientHeight : H;
      W = Math.max(1, w); H = Math.max(1, h);
      var ratio = Number(global.devicePixelRatio) || 1;
      dpr = Math.min(2, ratio > 0 ? ratio : 1);
      canvas.width = Math.max(1, Math.round(W * dpr));
      canvas.height = Math.max(1, Math.round(H * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      calculateLayout();
      buildGradients();
      buildLabelLayout();
      measureTags();
      renderScene(liveFrame());
    }

    function poly(pts, fill, stroke, lw) {
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (var k = 1; k < pts.length; k++) ctx.lineTo(pts[k].x, pts[k].y);
      ctx.closePath();
      if (fill) { ctx.fillStyle = fill; ctx.fill(); }
      if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw || 1; ctx.stroke(); }
    }
    function seg(a, b, color, lw) {
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y);
      ctx.strokeStyle = color; ctx.lineWidth = lw; ctx.stroke();
    }

    function drawFloorGrid(now, flow) {
      ctx.save();
      ctx.lineWidth = 1;
      var z, x, a, b, alpha;
      for (z = -0.52; z <= 0.521; z += 0.13) {
        alpha = Math.abs(z) <= 0.36 ? 0.095 : 0.05;
        seg(project(-1.42, 0, z), project(1.42, 0, z), 'rgba(242,237,229,' + alpha + ')', 1);
      }
      var shift = ((now * 0.000045 * flow) % 0.24 + 0.24) % 0.24;
      for (x = -1.66 + shift; x < 1.56; x += 0.24) {
        seg(project(x, 0, -0.54), project(x, 0, 0.54), 'rgba(242,237,229,0.052)', 1);
      }
      for (var side = -1; side <= 1; side += 2) {
        seg(project(-1.32, 0, side * 0.44), project(1.34, 0, side * 0.44), 'rgba(233,166,107,0.11)', 1.3);
      }
      ctx.restore();
    }

    function drawMonitor(now) {
      var zF = -0.10, zB = -0.18, x1 = -1.32, x2 = -1.06, y0 = 0.30, y1 = 0.67;
      ctx.save();
      var base = project((x1 + x2) * 0.5, 0.015, -0.14), edge = project(x2, 0.015, -0.14);
      var br = Math.abs(edge.x - base.x) * 0.85;
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.beginPath(); ctx.ellipse(base.x, base.y, br, Math.max(2, br * 0.28), 0, 0, TAU); ctx.fill();
      poly([project(-1.22, 0.02, -0.15), project(-1.17, 0.02, -0.15),
        project(-1.17, 0.30, -0.15), project(-1.22, 0.30, -0.15)], '#241f1b', 'rgba(242,237,229,0.10)', 1);
      poly([project(x1, y1, zB), project(x2, y1, zB), project(x2, y1, zF), project(x1, y1, zF)],
        '#211d19', 'rgba(242,237,229,0.12)', 1);
      poly([project(x1, y0, zB), project(x1, y1, zB), project(x1, y1, zF), project(x1, y0, zF)],
        '#15120f', 'rgba(242,237,229,0.10)', 1);
      poly([project(x1, y0, zF), project(x2, y0, zF), project(x2, y1, zF), project(x1, y1, zF)],
        '#2b2621', 'rgba(242,237,229,0.22)', 1.2);
      var sx1 = x1 + 0.045, sx2 = x2 - 0.045, sy0 = y0 + 0.04, sy1 = y1 - 0.05;
      poly([project(sx1, sy0, zF), project(sx2, sy0, zF), project(sx2, sy1, zF), project(sx1, sy1, zF)],
        grads.monitor, 'rgba(242,237,229,0.15)', 1);
      var code = [
        [0.12, 0.62, 0.24, '134,196,147', 0.58], [0.20, 0.82, 0.39, '242,237,229', 0.28],
        [0.12, 0.55, 0.54, '233,166,107', 0.50], [0.26, 0.76, 0.69, '134,196,147', 0.38],
        [0.12, 0.42, 0.84, '242,237,229', 0.22]
      ];
      function mp(u, v) { return project(sx1 + (sx2 - sx1) * u, sy1 - (sy1 - sy0) * v, zF); }
      for (var k = 0; k < code.length; k++) {
        var row = code[k];
        seg(mp(row[0], row[2]), mp(row[1], row[2]), 'rgba(' + row[3] + ',' + row[4] + ')', 1.25);
      }
      var blink = reduced ? 0.72 : 0.45 + 0.5 * (0.5 + 0.5 * Math.sin(now * 0.0042));
      seg(mp(0.67, 0.24), mp(0.73, 0.24), 'rgba(233,166,107,' + (0.85 * blink) + ')', 1.6);
      seg(mp(0.40, 0.24), mp(0.52, 0.24), 'rgba(233,166,107,' + (0.35 * blink) + ')', 1.2);
      var chin = mp(0.5, 0.95);
      ctx.beginPath(); ctx.arc(chin.x, chin.y, Math.max(1, 0.008 * chin.s), 0, TAU);
      ctx.fillStyle = 'rgba(233,166,107,0.55)'; ctx.fill();
      ctx.restore();
    }

    function drawRack(now, pulse, still) {
      var x1 = 1.04, x2 = 1.27, zF = 0.12, zB = -0.08, y0 = 0.03, y1 = 0.80;
      ctx.save();
      var base = project((x1 + x2) * 0.5, 0.01, zF), edge = project(x2, 0.01, zF);
      var br = Math.abs(edge.x - base.x) * 0.72;
      ctx.fillStyle = 'rgba(0,0,0,0.30)';
      ctx.beginPath(); ctx.ellipse(base.x, base.y, br, Math.max(2, br * 0.26), 0, 0, TAU); ctx.fill();
      poly([project(x1, y1, zB), project(x2, y1, zB), project(x2, y1, zF), project(x1, y1, zF)],
        '#28231e', 'rgba(242,237,229,0.14)', 1);
      poly([project(x1, y0, zB), project(x1, y1, zB), project(x1, y1, zF), project(x1, y0, zF)],
        '#13110f', 'rgba(242,237,229,0.09)', 1);
      poly([project(x1, y0, zF), project(x2, y0, zF), project(x2, y1, zF), project(x1, y1, zF)],
        grads.rack, 'rgba(242,237,229,0.18)', 1.2);
      function rp(u, v) { return project(x1 + (x2 - x1) * u, y1 - (y1 - y0) * v, zF); }
      poly([rp(0.08, 0.04), rp(0.92, 0.04), rp(0.92, 0.80), rp(0.08, 0.80)],
        'rgba(14,12,11,0.38)', 'rgba(242,237,229,0.08)', 1);
      for (var v = 0.83; v <= 0.94; v += 0.055) {
        seg(rp(0.15, v), rp(0.85, v), 'rgba(0,0,0,0.42)', 1.3);
        seg(rp(0.15, v + 0.012), rp(0.85, v + 0.012), 'rgba(242,237,229,0.07)', 1);
      }
      var cols = 4, rows = 6, total = cols * rows;
      var cascadeOn = !!(pulse && pulse.active && now >= pulse.start && now - pulse.start <= pulse.dur);
      var ce = cascadeOn ? now - pulse.start : 0;
      for (var r = 0; r < rows; r++) {
        for (var c = 0; c < cols; c++) {
          var idx = r * cols + c, p = rp(0.22 + c * 0.185, 0.105 + r * 0.105);
          var rad = Math.max(1.25, 0.011 * p.s), rgb = COL.okRgb, alpha;
          if (idx % 7 === 3) { rgb = '112,106,96'; alpha = 0.28; }
          else if (idx % 5 === 2) {
            rgb = COL.amberRgb;
            alpha = (still || reduced) ? 0.78 : 0.45 + 0.42 * (0.5 + 0.5 * Math.sin(now * 0.0024 + idx * 1.3));
          } else {
            alpha = (still || reduced) ? 0.78 : 0.42 + 0.46 * (0.5 + 0.5 * Math.sin(now * 0.0021 + idx * 1.73));
          }
          if (cascadeOn && ce >= (idx / (total - 1)) * pulse.dur * 0.55) {
            var fade = clamp((pulse.dur - ce) / (pulse.dur * 0.30), 0, 1);
            rgb = COL.amberRgb; alpha = 0.96 * fade;
            ctx.beginPath(); ctx.arc(p.x, p.y, rad * 2.5, 0, TAU);
            ctx.fillStyle = 'rgba(233,166,107,' + (0.15 * fade) + ')'; ctx.fill();
          }
          ctx.beginPath(); ctx.arc(p.x, p.y, rad, 0, TAU);
          ctx.fillStyle = 'rgba(' + rgb + ',' + alpha + ')'; ctx.fill();
          if (alpha > 0.3) {
            ctx.beginPath();
            ctx.arc(p.x - rad * 0.25, p.y - rad * 0.28, Math.max(0.5, rad * 0.32), 0, TAU);
            ctx.fillStyle = 'rgba(255,248,236,' + (alpha * 0.35) + ')'; ctx.fill();
          }
        }
      }
      seg(rp(0.38, 0.77), rp(0.62, 0.77), 'rgba(233,166,107,0.36)', 1.3);
      ctx.restore();
    }

    function tintRgb(type) {
      return type === 'ok' ? COL.okRgb : type === 'amber' ? COL.amberRgb : type === 'bad' ? COL.badRgb : null;
    }
    function scanAmount(gate, list) {
      var best = 0;
      if (!list) return 0;
      for (var k = 0; k < list.length; k++) {
        best = Math.max(best, clamp(1 - Math.abs(list[k].x - gate.x) / 0.42, 0, 1));
      }
      return best;
    }

    function drawCracks(gate, now) {
      var px = gate.x - GATE_THICK * 0.5;
      for (var s = 0; s < gate.crackSets.length; s++) {
        var set = gate.crackSets[s], age = now - set.start;
        var progress = clamp(age / CRACK_GROW_MS, 0, 1);
        if (progress <= 0) continue;
        var fadeStart = CRACK_GROW_MS + CRACK_HOLD_MS;
        var alpha = age <= fadeStart ? 1 : clamp(1 - (age - fadeStart) / CRACK_FADE_MS, 0, 1);
        if (alpha <= 0) continue;
        for (var c = 0; c < set.paths.length; c++) {
          var path = set.paths[c], segs = path.length - 1, upto = progress * segs;
          if (upto <= 0) continue;
          ctx.beginPath();
          for (var k = 0; k < segs && k < upto; k++) {
            var a = path[k], b = path[k + 1], f = Math.min(1, upto - k);
            if (k === 0) { var p0 = project(px, a.y, a.z); ctx.moveTo(p0.x, p0.y); }
            var p1 = project(px, a.y + (b.y - a.y) * f, a.z + (b.z - a.z) * f);
            ctx.lineTo(p1.x, p1.y);
          }
          ctx.lineJoin = 'miter'; ctx.lineCap = 'butt';
          ctx.strokeStyle = 'rgba(' + COL.badRgb + ',' + (0.9 * alpha) + ')'; ctx.lineWidth = 2.1; ctx.stroke();
          ctx.strokeStyle = 'rgba(255,244,236,' + (0.52 * alpha) + ')'; ctx.lineWidth = 0.8; ctx.stroke();
        }
      }
    }

    function drawGateRings(gate, now) {
      var px = gate.x - GATE_THICK * 0.5;
      for (var k = 0; k < gate.rings.length; k++) {
        var r = gate.rings[k], t = (now - r.start - r.delay) / r.dur;
        if (t < 0 || t > 1) continue;
        var radius = 0.05 + 0.24 * easeOutQuad(t), alpha = (1 - t) * 0.9;
        var rgb = r.type === 'amber' ? COL.amberRgb : COL.okRgb;
        ctx.save();
        ctx.beginPath();
        for (var j = 0; j <= 28; j++) {
          var ang = (j / 28) * TAU;
          var p = project(px, r.cy + Math.sin(ang) * radius, r.cz + Math.cos(ang) * radius);
          if (j === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y);
        }
        ctx.closePath();
        ctx.strokeStyle = 'rgba(' + rgb + ',' + alpha + ')';
        ctx.lineWidth = Math.max(1, 2.4 - t * 1.2);
        ctx.stroke();
        ctx.restore();
      }
    }

    function drawBracket(px, yCorner, zCorner, tz, ty) {
      var c = project(px, yCorner, zCorner);
      var a = project(px, yCorner, zCorner + tz * GATE_Z * 0.24);
      var b = project(px, yCorner + ty * (GATE_Y1 - GATE_Y0) * 0.11, zCorner);
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(c.x, c.y); ctx.lineTo(b.x, b.y);
      ctx.strokeStyle = 'rgba(242,237,229,0.74)'; ctx.lineWidth = 1.6; ctx.lineJoin = 'miter'; ctx.stroke();
    }

    function drawGate(gate, frame, now) {
      var xN = gate.x - GATE_THICK * 0.5, xF = gate.x + GATE_THICK * 0.5;
      poly([project(xF, GATE_Y0, -GATE_Z), project(xF, GATE_Y0, GATE_Z),
        project(xF, GATE_Y1, GATE_Z), project(xF, GATE_Y1, -GATE_Z)],
        'rgba(170,180,178,0.045)', 'rgba(212,220,218,0.10)', 1);
      poly([project(xF, GATE_Y0, GATE_Z), project(xN, GATE_Y0, GATE_Z),
        project(xN, GATE_Y1, GATE_Z), project(xF, GATE_Y1, GATE_Z)],
        'rgba(210,220,218,0.12)', 'rgba(230,235,232,0.20)', 1);
      var glass = [project(xN, GATE_Y0, -GATE_Z), project(xN, GATE_Y0, GATE_Z),
        project(xN, GATE_Y1, GATE_Z), project(xN, GATE_Y1, -GATE_Z)];
      poly(glass, gateGrads[gate.index], 'rgba(212,220,218,0.26)', 1);
      var rgb = tintRgb(gate.tintType);
      if (rgb) {
        var age = now - gate.tintStart;
        if (age >= 0 && age < gate.tintDur) {
          poly(glass, 'rgba(' + rgb + ',' + ((1 - age / gate.tintDur) * 0.42) + ')', null, 0);
        }
      }
      drawCracks(gate, now);
      drawGateRings(gate, now);
      var scan = scanAmount(gate, frame.crates);
      if (scan > 0.01) {
        var phase = ((now * 0.00042 + gate.index * 0.19) % 1 + 1) % 1;
        var sy = GATE_Y0 + (GATE_Y1 - GATE_Y0) * (0.06 + 0.88 * phase);
        var sa = project(xN, sy, -GATE_Z), sb = project(xN, sy, GATE_Z);
        ctx.save(); ctx.globalCompositeOperation = 'lighter';
        seg(sa, sb, 'rgba(242,237,229,' + (0.16 * scan) + ')', 6);
        seg(sa, sb, 'rgba(255,245,232,' + (0.64 * scan) + ')', 1.5);
        ctx.restore();
      }
      var t0 = project(xN, GATE_Y1, -GATE_Z), t1 = project(xN, GATE_Y1, GATE_Z);
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      seg(t0, t1, 'rgba(242,237,229,0.17)', 5);
      seg(t0, t1, 'rgba(242,237,229,0.84)', 1.8);
      ctx.restore();
      drawBracket(xN, GATE_Y0, -GATE_Z, 1, 1);
      drawBracket(xN, GATE_Y0, GATE_Z, -1, 1);
      drawBracket(xN, GATE_Y1, -GATE_Z, 1, -1);
      drawBracket(xN, GATE_Y1, GATE_Z, -1, -1);
    }

    function drawFlashes(list, now) {
      if (!list || !list.length) return;
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      for (var k = 0; k < list.length; k++) {
        var f = list[k], age = now - f.start;
        if (age < 0 || age > f.dur) continue;
        var t = age / f.dur, p = project(f.x, f.y, f.z);
        var radius = 0.16 * p.s * (0.72 + 0.95 * easeOutQuad(t));
        var alpha = (1 - t) * 0.64 * (f.strength || 1);
        if (radius < 1 || alpha <= 0) continue;
        var g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, radius);
        g.addColorStop(0, 'rgba(255,236,214,' + alpha + ')');
        g.addColorStop(0.34, 'rgba(233,166,107,' + (alpha * 0.58) + ')');
        g.addColorStop(1, 'rgba(233,166,107,0)');
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(p.x, p.y, radius, 0, TAU); ctx.fill();
      }
      ctx.restore();
    }

    function crateSize(c) { return CRATE_BASE * (c.small ? 0.55 : 1); }
    function crateHalf(c) { return crateSize(c) * 0.5; }
    function crateCenterY(c) { return 0.18 + crateHalf(c) + (c.bob || 0); }

    function drawCrateShadow(c) {
      var p = project(c.x, 0, c.z), rx = Math.max(3, crateSize(c) * 0.72 * p.s);
      var ry = Math.max(1.5, rx * 0.36);
      ctx.save();
      ctx.fillStyle = 'rgba(0,0,0,0.08)';
      ctx.beginPath(); ctx.ellipse(p.x, p.y, rx * 1.35, ry * 1.35, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = 'rgba(0,0,0,0.13)';
      ctx.beginPath(); ctx.ellipse(p.x, p.y, rx, ry, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = 'rgba(0,0,0,0.18)';
      ctx.beginPath(); ctx.ellipse(p.x, p.y, rx * 0.62, ry * 0.62, 0, 0, TAU); ctx.fill();
      ctx.restore();
    }

    function drawCrateTrail(c) {
      if (!c.trail || !c.trail.length) return;
      var pts = c.trail.slice();
      pts.push({ x: c.x, y: crateCenterY(c), z: c.z });
      var rgb = KIND_AMBER[c.kind] ? COL.amberRgb : COL.greyRgb;
      var scale = c.small ? 0.62 : 1;
      ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = 'round';
      for (var k = 1; k < pts.length; k++) {
        var a = project(pts[k - 1].x, pts[k - 1].y, pts[k - 1].z);
        var b = project(pts[k].x, pts[k].y, pts[k].z);
        var ratio = k / (pts.length - 1), w = (0.7 + ratio * 4.4) * scale;
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y);
        ctx.strokeStyle = 'rgba(' + rgb + ',' + (0.018 + ratio * 0.038) + ')';
        ctx.lineWidth = w * 2.5; ctx.stroke();
        ctx.strokeStyle = 'rgba(' + rgb + ',' + (0.03 + ratio * 0.125) + ')';
        ctx.lineWidth = w; ctx.stroke();
      }
      ctx.restore();
    }

    function drawCrate(c, now) {
      var half = crateHalf(c), size = half * 2, cy = crateCenterY(c);
      var csx = Math.cos(c.rotX || 0), ssx = Math.sin(c.rotX || 0);
      var csy = Math.cos(c.rotY || 0), ssy = Math.sin(c.rotY || 0);
      var csz = Math.cos(c.rotZ || 0), ssz = Math.sin(c.rotZ || 0);
      var corners = [], signs = [-1, 1];
      for (var xi = 0; xi < 2; xi++) {
        for (var yi = 0; yi < 2; yi++) {
          for (var zi = 0; zi < 2; zi++) {
            var rp = rotateLocal(signs[xi] * half, signs[yi] * half, signs[zi] * half,
              csx, ssx, csy, ssy, csz, ssz);
            corners.push({ x: c.x + rp.x, y: cy + rp.y, z: c.z + rp.z });
          }
        }
      }
      var base = KIND_AMBER[c.kind] ? [233, 166, 107] : [126, 121, 113], faces = [];
      for (var fi = 0; fi < FACES.length; fi++) {
        var def = FACES[fi], wx = 0, wy = 0, wz = 0;
        for (var k = 0; k < def.idx.length; k++) {
          var corner = corners[def.idx[k]];
          wx += corner.x; wy += corner.y; wz += corner.z;
        }
        wx /= def.idx.length; wy /= def.idx.length; wz /= def.idx.length;
        var rn = rotateLocal(def.n.x, def.n.y, def.n.z, csx, ssx, csy, ssy, csz, ssz);
        if (dot(rn, { x: wx - CAM.x, y: wy - CAM.y, z: wz - CAM.z }) >= 0) continue;
        var pj = [];
        for (k = 0; k < def.idx.length; k++) {
          var cc = corners[def.idx[k]];
          pj.push(project(cc.x, cc.y, cc.z));
        }
        var cp = project(wx, wy, wz);
        var factor = Math.min(1.14, 0.5 + 0.64 * Math.max(0, dot(rn, LIGHT)));
        faces.push({ pts: pj, depth: cp.depth, factor: factor, n: def.n });
      }
      faces.sort(function (a, b) { return b.depth - a.depth; });
      for (var f = 0; f < faces.length; f++) {
        var face = faces[f], rr = Math.min(255, Math.round(base[0] * face.factor));
        var gg = Math.min(255, Math.round(base[1] * face.factor));
        var bb = Math.min(255, Math.round(base[2] * face.factor));
        poly(face.pts, 'rgb(' + rr + ',' + gg + ',' + bb + ')', 'rgba(18,15,12,0.45)', 0.9);
        var n = face.n, cl = { x: n.x * half, y: n.y * half, z: n.z * half }, uA, vA;
        if (Math.abs(n.x) > 0.5) { uA = { x: 0, y: 1, z: 0 }; vA = { x: 0, y: 0, z: 1 }; }
        else if (Math.abs(n.y) > 0.5) { uA = { x: 0, y: 0, z: 1 }; vA = { x: 1, y: 0, z: 0 }; }
        else { uA = { x: 0, y: 1, z: 0 }; vA = { x: 1, y: 0, z: 0 }; }
        var len = half * 1.018, bw = half * 0.17;
        var local = [
          [cl.x + uA.x * len + vA.x * bw, cl.y + uA.y * len + vA.y * bw, cl.z + uA.z * len + vA.z * bw],
          [cl.x - uA.x * len + vA.x * bw, cl.y - uA.y * len + vA.y * bw, cl.z - uA.z * len + vA.z * bw],
          [cl.x - uA.x * len - vA.x * bw, cl.y - uA.y * len - vA.y * bw, cl.z - uA.z * len - vA.z * bw],
          [cl.x + uA.x * len - vA.x * bw, cl.y + uA.y * len - vA.y * bw, cl.z + uA.z * len - vA.z * bw]
        ];
        var band = [];
        for (var b = 0; b < 4; b++) {
          var bl = local[b], brp = rotateLocal(bl[0], bl[1], bl[2], csx, ssx, csy, ssy, csz, ssz);
          band.push(project(c.x + brp.x, cy + brp.y, c.z + brp.z));
        }
        poly(band, 'rgba(34,24,16,0.72)', 'rgba(255,230,202,0.16)', 0.8);
      }
      if (c.ringed) {
        var cp2 = project(c.x, cy, c.z), rx = Math.max(6, size * 0.96 * cp2.s), ry = rx * 0.73;
        var pop = 1;
        if (c.ringStart !== undefined && now - c.ringStart < 320) {
          pop = 1 + (1 - clamp((now - c.ringStart) / 320, 0, 1)) * 0.22;
        }
        ctx.save(); ctx.translate(cp2.x, cp2.y); ctx.rotate(-0.24);
        ctx.strokeStyle = 'rgba(233,166,107,0.24)';
        ctx.lineWidth = Math.max(2.5, rx * 0.17);
        ctx.beginPath(); ctx.ellipse(0, 0, rx * 1.07 * pop, ry * 1.07 * pop, 0, 0, TAU); ctx.stroke();
        ctx.strokeStyle = 'rgba(233,166,107,0.95)';
        ctx.lineWidth = Math.max(1.4, rx * 0.065);
        ctx.beginPath(); ctx.ellipse(0, 0, rx * pop, ry * pop, 0, 0, TAU); ctx.stroke();
        ctx.restore();
      }
    }

    function drawParticles(list) {
      if (!list) return;
      ctx.save();
      var shape = [[1, 0], [-0.62, 0.78], [-0.46, -0.8]];
      for (var k = 0; k < list.length; k++) {
        var p = list[k];
        if (!p || !p.active) continue;
        var t = clamp(p.life / p.maxLife, 0, 1);
        var alpha = clamp((1 - t) * (1 + 0.35 * t), 0, 1);
        if (alpha <= 0) continue;
        var pr = project(p.x, p.y, p.z), rad = p.size * pr.s;
        if (rad < 0.5) continue;
        var ca = Math.cos(p.rot || 0), sa = Math.sin(p.rot || 0);
        ctx.beginPath();
        for (var j = 0; j < 3; j++) {
          var lx = shape[j][0] * rad, ly = shape[j][1] * rad;
          var sx = pr.x + lx * ca - ly * sa, sy = pr.y + lx * sa + ly * ca;
          if (j === 0) ctx.moveTo(sx, sy); else ctx.lineTo(sx, sy);
        }
        ctx.closePath();
        ctx.fillStyle = 'rgba(' + p.rgb + ',' + alpha + ')'; ctx.fill();
        ctx.strokeStyle = 'rgba(255,240,220,' + (alpha * 0.28) + ')';
        ctx.lineWidth = 0.7; ctx.stroke();
      }
      ctx.restore();
    }

    function drawTags(frame) {
      if (!frame.crates) return;
      var top, c, text, w, boxW, x, y;
      ctx.save(); ctx.font = FONT_TAG; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      for (var k = 0; k < frame.crates.length; k++) {
        c = frame.crates[k]; text = TAG_TEXT[c.kind];
        if (!text) continue;
        w = tagWidths[c.kind] || 40; boxW = w + 12;
        top = project(c.x, crateCenterY(c) + crateHalf(c) * 1.7, c.z);
        x = clamp(top.x - boxW * 0.5, 4, Math.max(4, W - boxW - 4));
        y = Math.max(4, top.y - 23);
        ctx.strokeStyle = 'rgba(242,237,229,0.20)'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(top.x, top.y - 1);
        ctx.lineTo(clamp(top.x, x + 6, x + boxW - 6), y + 18); ctx.stroke();
        roundRect(ctx, x, y, boxW, 18, 5);
        ctx.fillStyle = 'rgba(26,23,20,0.92)'; ctx.fill();
        ctx.strokeStyle = 'rgba(242,237,229,0.20)'; ctx.stroke();
        ctx.fillStyle = COL.text; ctx.fillText(text, x + boxW * 0.5, y + 9.5);
      }
      ctx.restore();
    }

    function drawEndLabel(text, anchor, lower) {
      var label = String(text);
      ctx.font = FONT_END; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      var half = ctx.measureText(label).width * 0.5;
      var x = clamp(anchor.x, half + 8, Math.max(half + 8, W - half - 8));
      var y = Math.min(H - 12, anchor.y + 17 + (lower || 0));
      ctx.fillStyle = 'rgba(242,237,229,0.70)'; ctx.fillText(label, x, y);
      ctx.fillStyle = 'rgba(233,166,107,0.65)';
      ctx.beginPath(); ctx.arc(x, y - 10, 1.3, 0, TAU); ctx.fill();
    }

    function drawLabels() {
      ctx.save();
      var narrow = layout.narrow;
      for (var k = 0; k < labelLayout.length; k++) {
        var e = labelLayout[k];
        roundRect(ctx, e.x - e.boxW * 0.5, e.y, e.boxW, e.boxH, 5);
        ctx.fillStyle = 'rgba(18,17,16,.82)'; ctx.fill();
        if (narrow) {
          ctx.font = FONT_GATE_NARROW; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.fillStyle = COL.amber; ctx.fillText(e.numText, e.x, e.y + 10);
          ctx.fillStyle = COL.text; ctx.fillText(e.nameText, e.x, e.y + 22);
        } else {
          ctx.font = FONT_GATE_WIDE; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
          ctx.fillStyle = COL.amber; ctx.fillText(e.numText, e.left, e.y + 9);
          ctx.fillStyle = COL.text; ctx.fillText(e.nameText, e.left + e.numW + 4, e.y + 9);
        }
      }
      drawEndLabel(labels.client, project(-1.19, 0.01, -0.04), 0);
      drawEndLabel(labels.handler, project(1.155, 0.01, 0.14), narrow ? 24 : 0);
      ctx.restore();
    }

    function renderScene(frame) {
      if (!layout) return;
      var now = frame.now;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = grads.bg; ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = grads.floorGlow; ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = grads.vignette; ctx.fillRect(0, 0, W, H);
      var shakeX = 0, shakeY = 0;
      if (!reduced && frame.shake && frame.shake.active) {
        var age = now - frame.shake.start;
        if (age >= 0 && age < frame.shake.dur) {
          var f = 1 - age / frame.shake.dur;
          shakeX = Math.sin(age * 0.38 + 0.7) * frame.shake.amp * f;
          shakeY = Math.cos(age * 0.47) * frame.shake.amp * 0.75 * f;
        }
      }
      ctx.save();
      if (shakeX || shakeY) ctx.translate(shakeX, shakeY);
      drawFloorGrid(now, (frame.still || reduced) ? 0 : 1);
      drawMonitor(now);
      drawRack(now, frame.handlerPulse, frame.still);
      for (var gi = 0; gi < gateOrder.length; gi++) {
        var idx = gateOrder[gi];
        drawGate(frame.gates && frame.gates[idx] ? frame.gates[idx] : gates[idx], frame, now);
      }
      drawFlashes(frame.flashes, now);
      var list = frame.crates ? frame.crates.slice() : [];
      list.sort(function (a, b) {
        return rawProject(b.x, 0.15, b.z).depth - rawProject(a.x, 0.15, a.z).depth;
      });
      for (var ci = 0; ci < list.length; ci++) {
        drawCrateShadow(list[ci]); drawCrateTrail(list[ci]); drawCrate(list[ci], now);
      }
      drawParticles(frame.particles);
      drawTags(frame);
      drawLabels();
      ctx.restore();
    }

    function liveFrame() {
      return {
        now: simTime, crates: crates, particles: particles, flashes: flashes,
        gates: gates, handlerPulse: handlerPulse, shake: shake, still: false
      };
    }

    function makeCrackSet(gx, cy, cz, start, seed) {
      var rng = makeRng(seed), paths = [], k;
      var zMin = -GATE_Z + 0.03, zMax = GATE_Z - 0.03, yMin = 0.055, yMax = GATE_Y1 - 0.035;
      for (k = 0; k < 7; k++) {
        var angle = (k / 7) * TAU + (rng() - 0.5) * 0.7;
        var steps = 4 + Math.floor(rng() * 3), total = 0.15 + rng() * 0.28, step = total / steps;
        var z = cz, y = cy, path = [{ z: z, y: y }];
        for (var s = 0; s < steps; s++) {
          angle += (rng() - 0.5) * 0.85;
          var nz = clamp(z + Math.cos(angle) * step, zMin, zMax);
          var ny = clamp(y + Math.sin(angle) * step, yMin, yMax);
          if (Math.abs(nz - z) < 0.004 && Math.abs(ny - y) < 0.004) break;
          z = nz; y = ny; path.push({ z: z, y: y });
        }
        paths.push(path);
      }
      return { start: start, centerY: cy, centerZ: cz, paths: paths };
    }

    function acquireParticle() {
      for (var k = 0; k < PARTICLE_CAP; k++) {
        var idx = (pCursor + k) % PARTICLE_CAP;
        if (!particles[idx].active) { pCursor = (idx + 1) % PARTICLE_CAP; return particles[idx]; }
      }
      var over = pCursor; pCursor = (pCursor + 1) % PARTICLE_CAP;
      return particles[over];
    }

    function spawnShards(c, gate) {
      var count = c.small ? 12 : 40, cy = crateCenterY(c);
      for (var k = 0; k < count; k++) {
        var p = acquireParticle();
        p.active = true;
        p.x = gate.x + (Math.random() - 0.5) * 0.05;
        p.y = clamp(cy + (Math.random() - 0.5) * 0.16, 0.04, GATE_Y1 - 0.04);
        p.z = clamp(c.z + (Math.random() - 0.5) * 0.24, -GATE_Z + 0.04, GATE_Z - 0.04);
        var ang = Math.random() * TAU, sp = 0.18 + Math.random() * 0.55;
        p.vx = Math.cos(ang) * sp + 0.22;
        p.vy = 0.25 + Math.random() * 1.35;
        p.vz = Math.sin(ang) * sp * 0.8;
        p.rot = Math.random() * TAU; p.vr = (Math.random() - 0.5) * 10;
        p.size = (c.small ? 0.008 : 0.012) + Math.random() * (c.small ? 0.01 : 0.022);
        var pick = Math.random();
        p.rgb = pick < 0.42 ? COL.textRgb : pick < 0.68 ? COL.amberRgb
          : pick < 0.86 ? COL.badRgb : '150,144,134';
        p.life = 0; p.maxLife = 0.7 + Math.random() * 0.5; p.bounced = false;
      }
    }

    function spawnFlash(x, y, z, now) {
      flashes.push({ x: x, y: y, z: z, start: now, dur: 520, strength: 1 });
    }

    function updateParticles(dt) {
      for (var k = 0; k < PARTICLE_CAP; k++) {
        var p = particles[k];
        if (!p.active) continue;
        p.life += dt;
        if (p.life >= p.maxLife) { p.active = false; continue; }
        p.vy -= 3.4 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.rot += p.vr * dt;
        if (p.y < 0.012) {
          if (!p.bounced) {
            p.y = 0.012; p.vy = -p.vy * 0.36; p.vx *= 0.72; p.vz *= 0.72; p.vr *= 0.6; p.bounced = true;
          } else {
            p.y = 0.012; p.vy = 0; p.vx *= 0.8; p.vz *= 0.8; p.vr *= 0.85;
          }
        }
      }
    }

    function updateEffects(now) {
      for (var k = 0; k < gates.length; k++) {
        var g = gates[k];
        if (g.rings.length) {
          g.rings = g.rings.filter(function (r) { return now - r.start <= r.delay + r.dur + 30; });
        }
        if (g.crackSets.length) {
          g.crackSets = g.crackSets.filter(function (set) {
            return now - set.start <= CRACK_GROW_MS + CRACK_HOLD_MS + CRACK_FADE_MS;
          });
        }
        if (g.tintType && now - g.tintStart > g.tintDur) g.tintType = null;
      }
      if (flashes.length) {
        flashes = flashes.filter(function (f) { return now - f.start <= f.dur; });
      }
      if (handlerPulse.active && now - handlerPulse.start > handlerPulse.dur) handlerPulse.active = false;
      if (shake.active && now - shake.start > shake.dur) shake.active = false;
    }

    function completeCrate(c) {
      if (c.done) return;
      c.done = true;
      if (typeof c.onDone === 'function') pendingCallbacks.push(c.onDone);
    }

    function handleGate(c, gi, now) {
      var gate = gates[gi], isTarget = (c.gate === gi + 1) && c.action !== 'pass';
      if (isTarget && c.action === 'blocked') {
        var cy = crateCenterY(c);
        gate.tintType = 'bad'; gate.tintStart = now; gate.tintDur = 700;
        gate.crackSets.push(makeCrackSet(gate.x, cy, c.z, now, crackSeed++));
        spawnShards(c, gate);
        spawnFlash(gate.x, cy, c.z, now);
        shake.start = now; shake.dur = 160; shake.amp = 3; shake.active = true;
        c.dead = true;
        completeCrate(c);
        return;
      }
      if (isTarget && c.action === 'recorded') {
        gate.tintType = 'amber'; gate.tintStart = now; gate.tintDur = 520;
        c.ringed = true; c.ringStart = now;
        gate.rings.push({ start: now, delay: 0, dur: 480, cy: crateCenterY(c), cz: c.z, type: 'amber' });
        completeCrate(c);
        return;
      }
      gate.tintType = 'ok'; gate.tintStart = now; gate.tintDur = 350;
      gate.rings.push({ start: now, delay: 0, dur: 520, cy: crateCenterY(c), cz: c.z, type: 'pass' });
      gate.rings.push({ start: now, delay: 110, dur: 520, cy: crateCenterY(c), cz: c.z, type: 'pass' });
    }

    function updateCrates(dt, now) {
      var list = crates.slice();
      for (var k = 0; k < list.length; k++) {
        var c = list[k];
        if (c.dead) continue;
        c.t += dt;
        c.x = LANE_START + (LANE_END - LANE_START) * easeInOutCubic(Math.min(1, c.t / c.duration));
        c.rotY += dt * 0.36;
        c.rotX = Math.sin(c.t * 1.1 + c.phase) * 0.14;
        c.rotZ = Math.cos(c.t * 0.85 + c.phase * 1.3) * 0.08;
        c.bob = Math.sin(c.t * 2.3 + c.phase) * (c.small ? 0.008 : 0.012);
        c.trailAcc += dt;
        if (c.trailAcc >= 0.032) {
          c.trailAcc = 0;
          c.trail.push({ x: c.x, y: crateCenterY(c), z: c.z });
          if (c.trail.length > 18) c.trail.shift();
        }
        for (var gi = 0; gi < GATE_X.length; gi++) {
          if (!c.hit[gi] && c.x >= GATE_X[gi]) {
            c.hit[gi] = true;
            handleGate(c, gi, now);
            if (c.dead) break;
          }
        }
        if (!c.dead && c.x >= LANE_END) {
          handlerPulse.start = now; handlerPulse.dur = 600; handlerPulse.active = true;
          completeCrate(c); c.dead = true;
        }
      }
      crates = crates.filter(function (c) { return !c.dead; });
      if (pendingCallbacks.length) {
        var cbs = pendingCallbacks;
        pendingCallbacks = [];
        for (var cb = 0; cb < cbs.length; cb++) {
          try { cbs[cb](); } catch (err) {
            if (typeof console !== 'undefined' && console.error) console.error(err);
          }
        }
      }
    }

    function fire(crate) {
      if (!crate || typeof crate !== 'object') return;
      var gateNum = Number(crate.gate);
      if (!isFinite(gateNum)) gateNum = 0;
      gateNum = clamp(Math.round(gateNum), 0, 5);
      var kind = KINDS.indexOf(crate.kind) >= 0 ? crate.kind : 'normal';
      var action = (crate.action === 'blocked' || crate.action === 'recorded') ? crate.action : 'pass';
      fireCount++;
      crates.push({
        kind: kind, gate: gateNum, action: action, small: !!crate.small,
        onDone: typeof crate.onDone === 'function' ? crate.onDone : null,
        t: 0, duration: TRAVEL_SECONDS, x: LANE_START, z: 0,
        rotX: ((fireCount % 5) - 2) * 0.06, rotY: 0.28 + (fireCount % 7) * 0.23,
        rotZ: ((fireCount % 3) - 1) * 0.04,
        bob: 0, phase: (fireCount % 11) * 0.7, trail: [], trailAcc: 0,
        hit: [false, false, false, false, false], ringed: false, ringStart: 0,
        done: false, dead: false
      });
      if (!running) renderScene(liveFrame());
    }

    function tick(ts) {
      if (!running) return;
      var t = typeof ts === 'number' ? ts : nowMs();
      var dt = (t - lastTs) / 1000;
      if (!isFinite(dt) || dt < 0) dt = 0;
      if (dt > MAX_DT) dt = MAX_DT;
      lastTs = t;
      simTime += dt * 1000;
      update(dt);
      renderScene(liveFrame());
      if (running) rafId = rafFn(tick);
    }
    function update(dt) {
      var now = simTime;
      updateCrates(dt, now);
      updateParticles(dt);
      updateEffects(now);
    }
    function start() {
      if (running) return;
      running = true; lastTs = nowMs(); rafId = rafFn(tick);
    }
    function stop() {
      running = false;
      if (rafId) { cafFn(rafId); rafId = 0; }
    }
    function reset() {
      crates = []; flashes = []; pendingCallbacks = [];
      for (var k = 0; k < PARTICLE_CAP; k++) particles[k].active = false;
      pCursor = 0; newGates();
      handlerPulse.active = false; shake.active = false;
      simTime = 0; crackSeed = 1;
      if (!running) renderScene(liveFrame());
    }

    function makeStaticShards(count, gx, cy) {
      var rng = makeRng(90210), out = [];
      for (var k = 0; k < count; k++) {
        var low = k % 4 === 0, pick = rng();
        out.push({
          active: true,
          x: gx + (rng() - 0.5) * 0.24,
          y: low ? 0.025 + rng() * 0.05 : clamp(cy + (rng() - 0.5) * 0.52, 0.06, GATE_Y1 - 0.05),
          z: clamp((rng() - 0.5) * 0.68, -GATE_Z + 0.03, GATE_Z - 0.03),
          rot: rng() * TAU, size: 0.012 + rng() * 0.022,
          rgb: pick < 0.42 ? COL.textRgb : pick < 0.68 ? COL.amberRgb
            : pick < 0.86 ? COL.badRgb : '150,144,134',
          life: low ? rng() * 0.2 : rng() * 0.22, maxLife: 0.7 + rng() * 0.5
        });
      }
      return out;
    }

    function makeStaticFrame() {
      var now = 1200, sg = [], k;
      for (k = 0; k < GATE_NAMES.length; k++) {
        sg.push({
          index: k, x: GATE_X[k], name: GATE_NAMES[k],
          tintType: null, tintStart: 0, tintDur: 1, rings: [], crackSets: []
        });
      }
      var broken = sg[1];
      broken.tintType = 'bad'; broken.tintStart = now - 260; broken.tintDur = 700;
      broken.crackSets.push(makeCrackSet(GATE_X[1], 0.31, 0, now - 800, 4242));
      var rc = {
        kind: 'normal', small: false, x: 0.88, z: 0,
        rotX: 0.16, rotY: 1.95, rotZ: 0.08, bob: 0, ringed: false, ringStart: 0, trail: []
      };
      var hy = 0.18 + crateHalf(rc);
      for (k = 0; k < 9; k++) {
        rc.trail.push({ x: 0.50 + k * 0.044, y: hy + Math.sin(k * 0.8) * 0.008, z: 0 });
      }
      return {
        now: now, crates: [rc], particles: makeStaticShards(40, GATE_X[1], 0.31),
        flashes: [{ x: GATE_X[1], y: 0.31, z: 0, start: now - 180, dur: 520, strength: 1 }],
        gates: sg, handlerPulse: { start: now - 300, dur: 600, active: true },
        shake: null, still: true
      };
    }

    function drawStatic() { renderScene(makeStaticFrame()); }

    var initialW = canvas.clientWidth > 0 ? canvas.clientWidth : (canvas.width || 640);
    var initialH = canvas.clientHeight > 0 ? canvas.clientHeight : (canvas.height || 360);
    resize(initialW, initialH);

    return {
      fire: fire, resize: resize, start: start, stop: stop, reset: reset, drawStatic: drawStatic
    };
  }

  global.GuardScene = { create: create };
})(window);
