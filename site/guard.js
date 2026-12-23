(function () {
  'use strict';

  function decide(kind, mode, countInWindow) {
    var enforce = mode === 'enforce';
    switch (kind) {
      case 'normal':
        return { gate: 0, action: 'pass', detail: '' };
      case 'fake':
        return { gate: 1, action: 'blocked', detail: 'bad source' };
      case 'amount':
        return { gate: 2, action: 'blocked', detail: 'amount: max 10' };
      case 'ace':
        return { gate: 3, action: 'blocked', detail: 'ace aeterna.shop.staff' };
      case 'flood':
        if ((countInWindow || 0) <= 10) {
          return { gate: 0, action: 'pass', detail: '' };
        }
        return {
          gate: 4,
          action: enforce ? 'blocked' : 'recorded',
          detail: 'rate 10/10000'
        };
      case 'far':
        return {
          gate: 5,
          action: enforce ? 'blocked' : 'recorded',
          detail: 'far 123'
        };
      default:
        return { gate: 0, action: 'pass', detail: '' };
    }
  }

  if (typeof module !== 'undefined') module.exports = { decide };
  if (typeof document === 'undefined') return;

  var COPY = {
    en: {
      kinds: {
        normal: 'Normal buy',
        fake: 'Fake source',
        amount: 'Amount 9999',
        ace: 'No permission',
        flood: 'Flood',
        far: 'Too far'
      },
      observe: 'Observe',
      enforce: 'Enforce',
      pause: 'Pause',
      play: 'Play',
      empty: 'No records yet',
      caption: 'Simulation of guard.event. The order, the modes and the record text follow the package.',
      labels: { client: 'Client', handler: 'Your handler' }
    },
    th: {
      kinds: {
        normal: 'ซื้อของปกติ',
        fake: 'ปลอมผู้ส่ง',
        amount: 'แก้จำนวนเป็น 9999',
        ace: 'ไม่มีสิทธิ์',
        flood: 'ยิงรัว',
        far: 'อยู่ไกลเกิน'
      },
      observe: 'Observe',
      enforce: 'Enforce',
      pause: 'หยุด',
      play: 'เล่น',
      empty: 'ยังไม่มีบันทึก',
      caption: 'ภาพจำลองของ guard.event ลำดับด่าน โหมด และข้อความบันทึกตรงกับ package จริง',
      labels: { client: 'Client', handler: 'handler ของคุณ' }
    }
  };

  var KINDS = ['normal', 'amount', 'normal', 'fake', 'flood', 'far'];
  var FLOOD_TOTAL = 14;
  var FLOOD_GAP = 110;
  var AUTO_GAP = 2600;
  var IDLE_GAP = 20000;
  var WINDOW_MS = 10000;

  function element(tag, className) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    return node;
  }

  function makeStage(root, copy) {
    var reduced = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

    var stage = element('div', 'gs');
    var panel = element('div', 'gs-panel');
    var canvas = element('canvas', 'gs-canvas');
    canvas.setAttribute('aria-hidden', 'true');
    panel.appendChild(canvas);
    stage.appendChild(panel);

    var row = element('div', 'gs-row');

    var controls = element('div', 'gs-controls');
    var actions = element('div', 'gs-actions');
    var buttons = {};
    Object.keys(copy.kinds).forEach(function (kind) {
      var button = element('button', 'gs-btn gs-action-btn');
      button.type = 'button';
      button.dataset.kind = kind;
      button.textContent = copy.kinds[kind];
      buttons[kind] = button;
      actions.appendChild(button);
    });
    controls.appendChild(actions);

    var footer = element('div', 'gs-control-footer');
    var modes = element('div', 'gs-modes');
    modes.setAttribute('role', 'group');
    var observeBtn = element('button', 'gs-btn gs-mode-btn');
    observeBtn.type = 'button';
    observeBtn.textContent = copy.observe;
    observeBtn.dataset.mode = 'observe';
    var enforceBtn = element('button', 'gs-btn gs-mode-btn');
    enforceBtn.type = 'button';
    enforceBtn.textContent = copy.enforce;
    enforceBtn.dataset.mode = 'enforce';
    modes.appendChild(observeBtn);
    modes.appendChild(enforceBtn);

    var pauseBtn = element('button', 'gs-btn gs-pause-btn');
    pauseBtn.type = 'button';
    pauseBtn.textContent = copy.pause;
    if (reduced) pauseBtn.hidden = true;

    footer.appendChild(modes);
    footer.appendChild(pauseBtn);
    controls.appendChild(footer);

    var recordPanel = element('div', 'gs-record-panel');
    var recordsEl = element('div', 'gs-records');
    recordsEl.setAttribute('aria-live', 'off');
    recordPanel.appendChild(recordsEl);

    row.appendChild(controls);
    row.appendChild(recordPanel);
    stage.appendChild(row);

    var caption = element('p', 'gs-caption');
    caption.textContent = copy.caption;
    stage.appendChild(caption);
    root.appendChild(stage);

    var mode = 'observe';
    var paused = false;
    var visible = true;
    var interacted = false;
    var autoRunning = false;
    var autoMode = 'observe';
    var autoIndex = 0;
    var autoTimer = null;
    var idleTimer = null;
    var records = [];
    var recordSeq = 0;
    var floodTimes = [];
    var pendingFloods = [];
    var scene = null;
    var active = false;

    function setPressed() {
      observeBtn.setAttribute('aria-pressed', mode === 'observe' ? 'true' : 'false');
      enforceBtn.setAttribute('aria-pressed', mode === 'enforce' ? 'true' : 'false');
    }

    function setMode(next) {
      mode = next === 'enforce' ? 'enforce' : 'observe';
      setPressed();
    }

    function nextCode() {
      var n = recordSeq;
      recordSeq += 1;
      return 'g' + (Math.floor(n / 26) + 1) + String.fromCharCode(97 + (n % 26));
    }

    function renderRecords() {
      recordsEl.textContent = '';
      if (records.length === 0) {
        var empty = element('p', 'gs-empty');
        empty.textContent = copy.empty;
        recordsEl.appendChild(empty);
        return;
      }
      records.slice(-5).forEach(function (record) {
        var line = element('div', 'gs-record');
        line.dataset.action = record.action;

        var code = element('span', 'gs-code');
        code.textContent = record.code;
        line.appendChild(code);
        line.appendChild(document.createTextNode(' '));

        var event = element('span', 'gs-event');
        event.textContent = 'event';
        if (record.repeat > 1) {
          event.appendChild(document.createTextNode(' '));
          var repeat = element('span', 'gs-repeat');
          repeat.textContent = 'x' + record.repeat;
          event.appendChild(repeat);
        }
        line.appendChild(event);
        line.appendChild(document.createTextNode(' '));

        var detail = element('span', 'gs-detail');
        detail.textContent = record.detail;
        line.appendChild(detail);
        line.appendChild(document.createTextNode(' '));

        var action = element('span', 'gs-action');
        action.textContent = record.action;
        line.appendChild(action);

        recordsEl.appendChild(line);
      });
    }

    function addRecord(detail, action, batch) {
      if (batch && batch.record && records.indexOf(batch.record) !== -1) {
        batch.record.repeat += 1;
        renderRecords();
        return;
      }
      var record = {
        code: nextCode(),
        detail: detail,
        action: action,
        repeat: 1
      };
      records.push(record);
      if (records.length > 5) records.shift();
      if (batch) batch.record = record;
      renderRecords();
    }

    function nextFloodCount() {
      var now = Date.now();
      while (floodTimes.length && now - floodTimes[0] > WINDOW_MS) floodTimes.shift();
      floodTimes.push(now);
      return floodTimes.length;
    }

    function fireCrate(kind, small, batch) {
      var count = kind === 'flood' ? nextFloodCount() : 0;
      var result = decide(kind, mode, count);
      var finished = false;
      var crate = {
        kind: kind,
        gate: result.gate,
        action: result.action,
        small: small,
        onDone: function () {
          if (finished) return;
          finished = true;
          if (result.action !== 'pass') addRecord(result.detail, result.action, batch);
        }
      };
      if (reduced || !scene) {
        crate.onDone();
      } else {
        scene.fire(crate);
      }
    }

    function floodTick(batch) {
      batch.timer = null;
      if (!isActive()) return;
      fireCrate('flood', true, batch);
      batch.fired += 1;
      if (batch.fired < FLOOD_TOTAL) {
        batch.timer = setTimeout(function () { floodTick(batch); }, FLOOD_GAP);
      } else {
        var at = pendingFloods.indexOf(batch);
        if (at !== -1) pendingFloods.splice(at, 1);
      }
    }

    function startFlood() {
      var batch = { fired: 0, timer: null, record: null };
      if (reduced) {
        for (var i = 0; i < FLOOD_TOTAL; i += 1) fireCrate('flood', true, batch);
        return;
      }
      pendingFloods.push(batch);
      floodTick(batch);
    }

    function triggerKind(kind) {
      if (kind === 'flood') {
        startFlood();
      } else {
        fireCrate(kind, false, null);
      }
    }

    function isActive() {
      return !paused && visible && !document.hidden;
    }

    function clearAuto() {
      if (autoTimer !== null) {
        clearTimeout(autoTimer);
        autoTimer = null;
      }
    }

    function scheduleAuto(delay) {
      if (reduced || !autoRunning || !isActive() || autoTimer !== null) return;
      autoTimer = setTimeout(autoStep, delay);
    }

    function autoStep() {
      autoTimer = null;
      if (!autoRunning || !isActive() || reduced) return;
      setMode(autoMode);
      triggerKind(KINDS[autoIndex]);
      autoIndex += 1;
      if (autoIndex >= KINDS.length) {
        autoIndex = 0;
        autoMode = autoMode === 'observe' ? 'enforce' : 'observe';
      }
      scheduleAuto(AUTO_GAP);
    }

    function startAuto() {
      if (reduced || autoRunning) return;
      autoRunning = true;
      recordsEl.setAttribute('aria-live', 'off');
      autoStep();
    }

    function stopAuto() {
      autoRunning = false;
      clearAuto();
    }

    function scheduleIdle() {
      if (idleTimer !== null) clearTimeout(idleTimer);
      idleTimer = null;
      if (reduced || !interacted) return;
      idleTimer = setTimeout(function () {
        idleTimer = null;
        if (!isActive() || reduced) return;
        startAuto();
      }, IDLE_GAP);
    }

    function noteInteraction() {
      interacted = true;
      recordsEl.setAttribute('aria-live', 'polite');
      stopAuto();
      scheduleIdle();
    }

    function stopFloods() {
      pendingFloods.forEach(function (batch) {
        if (batch.timer !== null) {
          clearTimeout(batch.timer);
          batch.timer = null;
        }
      });
    }

    function resumeFloods() {
      pendingFloods.slice().forEach(function (batch) {
        if (batch.timer === null && batch.fired < FLOOD_TOTAL) {
          batch.timer = setTimeout(function () { floodTick(batch); }, FLOOD_GAP);
        }
      });
    }

    function stopEverything() {
      clearAuto();
      if (idleTimer !== null) {
        clearTimeout(idleTimer);
        idleTimer = null;
      }
      stopFloods();
      if (scene && !reduced) scene.stop();
    }

    function resumeEverything() {
      if (!isActive()) return;
      if (scene && !reduced) scene.start();
      resumeFloods();
      if (autoRunning) scheduleAuto(AUTO_GAP);
      if (interacted && !autoRunning) scheduleIdle();
    }

    function syncActive() {
      var now = isActive();
      if (now === active) return;
      active = now;
      if (now) {
        resumeEverything();
      } else {
        stopEverything();
      }
    }

    function updatePauseLabel() {
      pauseBtn.textContent = paused ? copy.play : copy.pause;
    }

    function setModeFromControl(next) {
      if (mode === next) return;
      setMode(next);
    }

    observeBtn.addEventListener('click', function () {
      noteInteraction();
      setModeFromControl('observe');
    });

    enforceBtn.addEventListener('click', function () {
      noteInteraction();
      setModeFromControl('enforce');
    });

    Object.keys(buttons).forEach(function (kind) {
      buttons[kind].addEventListener('click', function () {
        noteInteraction();
        triggerKind(kind);
      });
    });

    pauseBtn.addEventListener('click', function () {
      noteInteraction();
      paused = !paused;
      updatePauseLabel();
      syncActive();
    });

    function updateVisibility(entry) {
      visible = entry.isIntersecting;
      syncActive();
    }

    document.addEventListener('visibilitychange', syncActive);

    if (typeof ResizeObserver !== 'undefined') {
      var resizeObserver = new ResizeObserver(function (entries) {
        if (!scene) return;
        var rect = canvas.getBoundingClientRect();
        var observed = entries && entries[0] ? entries[0].contentRect : null;
        var width = rect.width || (observed && observed.width) || 0;
        var height = rect.height || (observed && observed.height) || 0;
        scene.resize(width, height);
        if (reduced) scene.drawStatic();
      });
      resizeObserver.observe(panel);
    }

    if (typeof IntersectionObserver !== 'undefined') {
      var intersectionObserver = new IntersectionObserver(function (entries) {
        if (entries.length) updateVisibility(entries[0]);
      }, { threshold: 0.05 });
      intersectionObserver.observe(stage);
    }

    active = isActive();
    setMode('observe');
    renderRecords();

    if (window.GuardScene && typeof window.GuardScene.create === 'function') {
      scene = window.GuardScene.create(canvas, {
        labels: copy.labels,
        reduced: reduced
      });
      var rect = canvas.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) scene.resize(rect.width, rect.height);
      if (reduced) {
        scene.drawStatic();
      } else if (active) {
        scene.start();
      }
    }

    if (!reduced) startAuto();
  }

  function init() {
    var language = (document.documentElement.lang || '').toLowerCase().indexOf('th') === 0 ? 'th' : 'en';
    var copy = COPY[language];
    var roots = document.querySelectorAll('[data-guard-stage]');
    for (var i = 0; i < roots.length; i += 1) makeStage(roots[i], copy);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
