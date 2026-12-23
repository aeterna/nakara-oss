// aeterna_firsthour NUI — the corner step tracker and the hint toast.
// The page never takes focus and writes text with textContent only (never innerHTML/outerHTML).

const tracker = document.getElementById('tracker');
const trackerEyebrow = document.getElementById('tracker-eyebrow');
const trackerCount = document.getElementById('tracker-count');
const trackerTitle = document.getElementById('tracker-title');
const trackerHint = document.getElementById('tracker-hint');
const trackerDistance = document.getElementById('tracker-distance');
const trackerProgressFill = document.getElementById('tracker-progress-fill');

const hintToast = document.getElementById('hint-toast');
const hintToastText = document.getElementById('hint-toast-text');

const THEME_PRESETS = ['asphalt', 'paper', 'night-market'];
const HINT_TOAST_MS = 6000;

let locale = {
    'firsthour.menu': 'First hour',
    'firsthour.finished': 'You finished your first hour. Welcome!',
    'firsthour.distance': '{m} m',
    'firsthour.reward.line': 'Reward: {reward}',
    'firsthour.reward.given': 'given',
    'firsthour.reward.unavailable': 'The reward is not available on this server.',
};

let state = {
    visible: false,
    done: false,
    index: 0,
    total: 0,
    title: '',
    hint: '',
    distance: null,
};

let hintTimer = null;

function toInt(value, fallback) {
    const number = Number(value);
    return Number.isFinite(number) ? Math.trunc(number) : fallback;
}

function text(value) {
    return typeof value === 'string' ? value : '';
}

function applyTheme(msg) {
    const href = msg.href;
    const hasHref = typeof href === 'string' && href.startsWith('nui://') && href.endsWith('.css');
    const existing = document.getElementById('aeterna-theme-override');
    if (hasHref) {
        document.documentElement.removeAttribute('data-preset');
        if (existing) {
            existing.setAttribute('href', href);
        } else {
            const link = document.createElement('link');
            link.id = 'aeterna-theme-override';
            link.rel = 'stylesheet';
            link.setAttribute('href', href);
            document.head.appendChild(link);
        }
    } else {
        const preset = THEME_PRESETS.includes(msg.preset) ? msg.preset : 'asphalt';
        document.documentElement.setAttribute('data-preset', preset);
        if (existing) {
            existing.remove();
        }
    }
}

function applyLocale(strings) {
    if (!strings || typeof strings !== 'object') return;
    for (const key of Object.keys(strings)) {
        if (typeof strings[key] === 'string') {
            locale[key] = strings[key];
        }
    }
    trackerEyebrow.textContent = locale['firsthour.menu'];
    if (state.visible) {
        renderTracker();
    }
}

function formatDistance(distance) {
    const numeric = typeof distance === 'number'
        ? distance
        : (typeof distance === 'string' && distance.trim() !== '' ? Number(distance) : NaN);
    if (Number.isFinite(numeric)) {
        const metres = Math.max(0, Math.round(numeric));
        const template = typeof locale['firsthour.distance'] === 'string'
            ? locale['firsthour.distance']
            : '{m} m';
        return template.includes('{m}') ? template.replace('{m}', String(metres)) : template + ' ' + metres;
    }
    return text(distance);
}

function rewardLine(reward) {
    if (reward === 'unavailable') {
        return locale['firsthour.reward.unavailable'] || '';
    }
    if (reward === 'given') {
        const template = locale['firsthour.reward.line'] || 'Reward: {reward}';
        const given = locale['firsthour.reward.given'] || 'given';
        return template.includes('{reward}') ? template.replace('{reward}', given) : template + ' ' + given;
    }
    return '';
}

function renderTracker() {
    if (!state.visible) {
        tracker.classList.add('hidden');
        return;
    }

    tracker.classList.remove('hidden');
    tracker.classList.toggle('is-done', state.done);
    trackerTitle.textContent = state.title;
    trackerHint.textContent = state.hint;
    trackerDistance.textContent = state.done ? '' : formatDistance(state.distance);

    const total = Math.max(0, state.total);
    const index = Math.max(0, Math.min(total > 0 ? total : state.index, state.index));
    if (state.done) {
        trackerCount.textContent = total > 0 ? total + ' / ' + total : '';
    } else if (total > 0) {
        trackerCount.textContent = index + ' / ' + total;
    } else {
        trackerCount.textContent = index > 0 ? String(index) : '';
    }

    const percent = state.done ? 100 : (total > 0 ? (index / total) * 100 : 0);
    trackerProgressFill.style.width = Math.max(0, Math.min(100, percent)) + '%';
}

function showTracker(msg) {
    state = {
        visible: true,
        done: false,
        index: toInt(msg.index, 0),
        total: toInt(msg.total, 0),
        title: text(msg.title),
        hint: text(msg.hint),
        distance: typeof msg.distance === 'number' || typeof msg.distance === 'string' ? msg.distance : null,
    };
    renderTracker();
}

function showDone(msg) {
    if (msg.finished !== true) {
        hideTracker();
        return;
    }
    // The tracker is off: the server must not turn it back on just for the done line.
    if (!state.visible) return;

    state.done = true;
    state.title = locale['firsthour.finished'] || 'Finished';
    state.hint = rewardLine(msg.reward);
    state.distance = null;
    renderTracker();
}

function hideTracker() {
    state.visible = false;
    tracker.classList.add('hidden');
}

function hideHint() {
    hintTimer = null;
    hintToast.classList.add('hidden');
    hintToastText.textContent = '';
}

function showHint(msg) {
    const hint = text(msg.text);
    if (hint === '') return;

    hintToastText.textContent = hint;
    hintToast.classList.remove('hidden');
    if (hintTimer) clearTimeout(hintTimer);
    hintTimer = setTimeout(hideHint, HINT_TOAST_MS);
}

window.addEventListener('message', (event) => {
    const msg = event.data;
    if (!msg || typeof msg !== 'object') return;

    if (msg.type === 'aeterna:theme') {
        applyTheme(msg);
    } else if (msg.type === 'locale') {
        applyLocale(msg.strings);
    } else if (msg.type === 'tracker:show') {
        showTracker(msg);
    } else if (msg.type === 'tracker:hide') {
        hideTracker();
    } else if (msg.type === 'tracker:done') {
        showDone(msg);
    } else if (msg.type === 'toast:hint') {
        showHint(msg);
    }
});

trackerEyebrow.textContent = locale['firsthour.menu'];
