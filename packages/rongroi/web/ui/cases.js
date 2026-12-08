// nakara_rongroi — Rongroi Server Kit
// SPDX-License-Identifier: MIT
(function (root, factory) {
    'use strict';
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else (root.Rongroi = root.Rongroi || {}).screens = Object.assign(root.Rongroi.screens || {}, { cases: factory() });
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    var CASE_STATE_KEYS = { opened: 'stateOpened', received: 'stateReceived', expired: 'stateExpired', declined: 'stateDeclined' };

    function isObject(value) { return value !== null && typeof value === 'object' && !Array.isArray(value); }
    function member(value, name) { return isObject(value) && Object.prototype.hasOwnProperty.call(value, name) ? value[name] : null; }
    function textOf(value) { return value === null || value === undefined ? '' : String(value); }
    function setText(node, value) { node.textContent = textOf(value); return node; }

    function el(tag, className, value) {
        var node = document.createElement(tag);
        if (className) node.className = className;
        if (value !== undefined) setText(node, value);
        return node;
    }

    function rowOf(entry) {
        var source = isObject(entry) ? entry : {};
        return {
            caseId: member(source, 'caseId'),
            openedBy: member(source, 'openedBy'),
            reason: member(source, 'reason'),
            openedAt: member(source, 'openedAt'),
            state: member(source, 'state'),
            receivedAt: member(source, 'receivedAt'),
            origin: member(source, 'origin'),
        };
    }

    function viewModel(data) {
        var source = isObject(data) ? data : {};
        var list = Array.isArray(data) ? data : (Array.isArray(source.cases) ? source.cases : []);
        return { screen: 'cases', built: true, cases: list.map(rowOf) };
    }

    function stateWord(state, strings) {
        var key = CASE_STATE_KEYS[state];
        return key && strings[key] ? strings[key] : (strings.stateUnknown || 'Unknown');
    }

    function timeText(value) {
        if (value === null || value === undefined || value === '') return '';
        if (typeof value === 'number' && isFinite(value)) {
            var date = new Date(value);
            if (!isNaN(date.getTime())) return date.toISOString();
        }
        return String(value);
    }

    function openedByText(value, strings) {
        var text = textOf(value);
        if (text.slice(0, 9) !== 'resource:') return text;
        return (strings.openedByResource || 'Resource') + ': ' + text.slice(9);
    }

    function reasonText(value) {
        if (typeof value !== 'string' || value.length === 0) return '';
        var points = Array.from(value);
        return points.length > 80 ? points.slice(0, 80).join('') + '\u2026' : value;
    }

    function metaText(row, strings) {
        var parts = [];
        if (row.openedBy !== null) {
            parts.push((strings.listOpenedBy || 'Opened by') + ': ' + openedByText(row.openedBy, strings));
        }
        var reason = reasonText(row.reason);
        if (reason) parts.push((strings.listReason || 'Reason') + ': ' + reason);
        if (row.openedAt !== null) parts.push((strings.listOpenedAt || 'Opened at') + ': ' + timeText(row.openedAt));
        if (row.receivedAt !== null) parts.push((strings.listReceivedAt || 'Received at') + ': ' + timeText(row.receivedAt));
        return parts.join(' · ');
    }

    function callShell(root, name, payload) {
        var doc = root && root.ownerDocument;
        var win = doc && doc.defaultView ? doc.defaultView : (typeof globalThis !== 'undefined' ? globalThis : null);
        var shell = win && win.Rongroi && win.Rongroi.shell;
        if (shell && typeof shell.call === 'function') shell.call(name, payload);
    }

    function openCaseForm(root, t) {
        var form = el('form', 'form case-open');
        form.setAttribute('novalidate', 'novalidate');
        var wrap = el('div', 'field');
        var id = 'rongroi-open-case-target';
        var label = el('label', 'field-label', t.openCaseLabel || 'Player server id');
        label.htmlFor = id;
        var input = el('input', 'control');
        input.type = 'number';
        input.id = id;
        input.name = 'target';
        input.min = '1';
        input.step = '1';
        wrap.appendChild(label);
        wrap.appendChild(input);
        form.appendChild(wrap);
        var actions = el('div', 'form-actions');
        var open = el('button', 'button primary', t.openCase || 'Open case');
        open.type = 'submit';
        actions.appendChild(open);
        form.appendChild(actions);
        form.addEventListener('submit', function (event) {
            event.preventDefault();
            var value = String(input.value).trim();
            if (!/^[0-9]+$/.test(value)) return;
            var target = Number(value);
            if (!isFinite(target) || target <= 0) return;
            callShell(root, 'openCase', { target: target });
        });
        root.appendChild(form);
    }

    function screenLinks(root, t) {
        var actions = el('div', 'form-actions');
        var settings = el('button', 'button secondary', t.settings || 'Settings');
        settings.type = 'button';
        settings.addEventListener('click', function () {
            callShell(root, 'openSettings', { screen: 'settings' });
        });
        actions.appendChild(settings);
        var policy = el('button', 'button secondary', t.policy || 'Policy');
        policy.type = 'button';
        policy.addEventListener('click', function () {
            callShell(root, 'openSettings', { screen: 'policy' });
        });
        actions.appendChild(policy);
        root.appendChild(actions);
    }

    function num(value) { return typeof value === 'number' && isFinite(value) ? value : 0; }

    // One banner above the list (shown even when no case is left) counts the reports the index lost.
    function warningBanner(root, data, t) {
        var warning = member(data, 'storageWarning');
        if (!isObject(warning)) return;
        var count = Math.max(num(warning.expected) - num(warning.found), 0);
        var box = el('div', 'banner storage-warning');
        box.appendChild(el('p', '', (t.storageWarningText || '{n} stored reports are missing.').replace('{n}', String(count))));
        var forget = el('button', 'button secondary', t.storageWarningButton || 'Remove the missing entries');
        forget.type = 'button';
        forget.addEventListener('click', function () { callShell(root, 'forgetMissing', {}); });
        box.appendChild(forget);
        root.appendChild(box);
    }

    function render(root, data, strings) {
        var model = viewModel(data);
        var t = strings || {};
        setText(root, '');
        root.appendChild(el('h1', '', t.listTitle || 'Cases'));
        openCaseForm(root, t);
        screenLinks(root, t);
        warningBanner(root, data, t);
        if (model.cases.length === 0) {
            root.appendChild(el('p', 'empty', t.listEmpty || 'No cases yet.'));
            return;
        }
        var list = el('ul', 'case-list');
        for (var i = 0; i < model.cases.length; i += 1) {
            var row = model.cases[i];
            var item = el('li', 'case-row');
            var button = el('button', 'case-row-open');
            button.type = 'button';
            var head = el('span', 'case-row-head');
            head.appendChild(el('span', 'case-row-id', textOf(row.caseId) || (t.caseUnknown || 'Unknown case')));
            head.appendChild(el('span', 'case-row-state', stateWord(row.state, t)));
            button.appendChild(head);
            button.appendChild(el('span', 'case-row-meta', metaText(row, t)));
            button.setAttribute('aria-label', (t.selectCase || 'Open case') + ' ' + textOf(row.caseId));
            button.addEventListener('click', function (row) {
                return function () { callShell(root, 'selectCase', { caseId: row.caseId }); };
            }(row));
            item.appendChild(button);
            list.appendChild(item);
        }
        root.appendChild(list);
    }

    return { viewModel: viewModel, render: render };
}));
