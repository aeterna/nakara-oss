// aeterna_testkit NUI: the eye-check card, the review card and the now-testing strip. Text is set with textContent only.

const card = document.getElementById('eye');
const header = document.getElementById('eye-header');
const ask = document.getElementById('eye-ask');
const normally = document.getElementById('eye-normally');
const expectText = document.getElementById('eye-expect-text');
const watchLine = document.getElementById('eye-watch');
const buttons = {
    pass: document.getElementById('eye-pass'),
    next: document.getElementById('eye-next'),
    mismatch: document.getElementById('eye-mismatch'),
    skip: document.getElementById('eye-skip'),
};

const review = document.getElementById('review');
const reviewTitle = document.getElementById('review-title');
const reviewBody = document.getElementById('review-body');
const reviewList = document.getElementById('review-list');
const reviewPass = document.getElementById('review-pass');

const strip = document.getElementById('now');
const stripName = document.getElementById('now-name');
const stripLabel = document.getElementById('now-label');
const stripExpect = document.getElementById('now-expect');

let locale = {
    'testkit.eye.normally': 'Normally you will see:',
    'testkit.eye.pass': 'Pass',
    'testkit.eye.mismatch': "Doesn't match",
    'testkit.eye.skip': 'Skip',
    'testkit.eye.next': 'Next',
    'testkit.eye.watch': 'Next in {seconds} s',
    'testkit.review.title': 'Check what you saw',
    'testkit.review.body': 'Every look is Pass unless you change it.',
    'testkit.review.pass': 'Pass',
};
const PRESETS = ['asphalt', 'paper', 'night-market'];
const REVIEW_STATES = ['pass', 'mismatch', 'skip'];

let watchTimer = null;
let watchLeft = 0;
let reviewItems = [];

function post(name, payload) {
    fetch('https://aeterna_testkit/' + name, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json; charset=UTF-8' },
        body: JSON.stringify(payload || {}),
    }).catch(() => {});
}

function format(template, vars) {
    return String(template).replace(/\{(\w+)\}/g, (whole, key) => (
        vars && Object.prototype.hasOwnProperty.call(vars, key) ? String(vars[key]) : whole
    ));
}

function stateLabel(state) {
    if (state === 'mismatch') return locale['testkit.eye.mismatch'];
    if (state === 'skip') return locale['testkit.eye.skip'];
    return locale['testkit.eye.pass'];
}

function applyTheme(msg) {
    const preset = PRESETS.includes(msg.preset) ? msg.preset : 'asphalt';
    document.documentElement.setAttribute('data-preset', preset);
    const existing = document.getElementById('aeterna-theme-override');
    const href = msg.href;
    if (typeof href === 'string' && href.startsWith('nui://') && href.endsWith('.css')) {
        if (existing) {
            existing.setAttribute('href', href);
        } else {
            const link = document.createElement('link');
            link.id = 'aeterna-theme-override';
            link.rel = 'stylesheet';
            link.setAttribute('href', href);
            document.head.appendChild(link);
        }
    } else if (existing) {
        existing.remove();
    }
}

function applyLocale() {
    normally.textContent = locale['testkit.eye.normally'];
    buttons.pass.textContent = locale['testkit.eye.pass'];
    buttons.next.textContent = locale['testkit.eye.next'];
    buttons.mismatch.textContent = locale['testkit.eye.mismatch'];
    buttons.skip.textContent = locale['testkit.eye.skip'];
    reviewPass.textContent = locale['testkit.review.pass'];
    reviewItems.forEach((row) => {
        row.button.textContent = stateLabel(row.state);
        if (row.normally) row.normally.textContent = locale['testkit.eye.normally'] + ' ';
    });
    if (!watchLine.classList.contains('hidden')) {
        watchLine.textContent = format(locale['testkit.eye.watch'], { seconds: watchLeft });
    }
}

function clearWatch() {
    if (watchTimer !== null) {
        clearInterval(watchTimer);
        watchTimer = null;
    }
    watchLeft = 0;
    watchLine.textContent = '';
    watchLine.classList.add('hidden');
}

function startWatch(seconds) {
    clearWatch();
    watchLeft = Math.max(0, Math.floor(seconds));
    watchLine.textContent = format(locale['testkit.eye.watch'], { seconds: watchLeft });
    watchLine.classList.remove('hidden');
    watchTimer = setInterval(() => {
        watchLeft = Math.max(0, watchLeft - 1);
        watchLine.textContent = format(locale['testkit.eye.watch'], { seconds: watchLeft });
        if (watchLeft <= 0) {
            clearInterval(watchTimer);
            watchTimer = null;
        }
    }, 1000);
}

function show(msg) {
    header.textContent = typeof msg.header === 'string' ? msg.header : '';
    ask.textContent = typeof msg.ask === 'string' ? msg.ask : '';
    expectText.textContent = typeof msg.expect === 'string' ? msg.expect : '';
    const watching = msg.role === 'A' && typeof msg.watch === 'number' && Number.isFinite(msg.watch);
    buttons.pass.classList.toggle('hidden', watching);
    buttons.next.classList.toggle('hidden', !watching);
    applyLocale();
    card.classList.remove('hidden');
    if (watching) {
        startWatch(msg.watch);
        buttons.next.focus();
    } else {
        clearWatch();
        buttons.pass.focus();
    }
}

function hide() {
    clearWatch();
    card.classList.add('hidden');
}

function cycleReview(row) {
    const index = REVIEW_STATES.indexOf(row.state);
    row.state = REVIEW_STATES[(index + 1) % REVIEW_STATES.length];
    row.button.textContent = stateLabel(row.state);
}

function showReview(msg) {
    reviewTitle.textContent = typeof msg.title === 'string' ? msg.title : '';
    reviewBody.textContent = typeof msg.body === 'string' ? msg.body : '';
    reviewList.textContent = '';
    reviewItems = [];
    const items = Array.isArray(msg.items) ? msg.items : [];
    items.forEach((item) => {
        const row = document.createElement('li');
        row.className = 'review-row';
        const text = document.createElement('div');
        text.className = 'review-text';
        const head = document.createElement('p');
        head.className = 'review-head';
        const suite = document.createElement('span');
        suite.className = 'review-suite';
        suite.textContent = typeof item.suite === 'string' ? item.suite : '';
        const askText = document.createElement('span');
        askText.className = 'review-ask';
        askText.textContent = typeof item.ask === 'string' ? item.ask : '';
        head.appendChild(suite);
        head.appendChild(askText);
        const expect = document.createElement('p');
        expect.className = 'review-expect';
        const normallyText = document.createElement('span');
        normallyText.className = 'eye-normally';
        normallyText.textContent = locale['testkit.eye.normally'] + ' ';
        const expectValue = document.createElement('span');
        expectValue.textContent = typeof item.expect === 'string' ? item.expect : '';
        expect.appendChild(normallyText);
        expect.appendChild(expectValue);
        text.appendChild(head);
        text.appendChild(expect);
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'btn btn-secondary review-state';
        const entry = { name: typeof item.name === 'string' ? item.name : '', state: 'pass', button,
            normally: normallyText };
        button.textContent = stateLabel(entry.state);
        button.addEventListener('click', () => cycleReview(entry));
        row.appendChild(text);
        row.appendChild(button);
        reviewList.appendChild(row);
        reviewItems.push(entry);
    });
    applyLocale();
    review.classList.remove('hidden');
    reviewPass.focus();
}

function hideReview() {
    review.classList.add('hidden');
    reviewItems = [];
    reviewList.textContent = '';
}

function submitReview() {
    if (review.classList.contains('hidden')) return;
    const answers = {};
    reviewItems.forEach((row) => {
        if (row.name !== '') answers[row.name] = row.state;
    });
    post('reviewAnswer', { answers });
}

Object.keys(buttons).forEach((key) => {
    buttons[key].addEventListener('click', () => {
        const answer = buttons[key].dataset.answer || key;
        if (!card.classList.contains('hidden') && !buttons[key].classList.contains('hidden')) {
            post('eyeAnswer', { answer });
        }
    });
});

reviewPass.addEventListener('click', submitReview);

window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
        if (!review.classList.contains('hidden')) {
            e.preventDefault();
            post('escape', {});
        } else if (!card.classList.contains('hidden')) {
            e.preventDefault();
            post('escape', {});
        }
    } else if (e.key === 'Enter' && !review.classList.contains('hidden')) {
        e.preventDefault();
        submitReview();
    }
});

window.addEventListener('message', (event) => {
    const msg = event.data;
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'aeterna:theme') {
        applyTheme(msg);
    } else if (msg.type === 'locale') {
        if (msg.strings && typeof msg.strings === 'object') {
            Object.keys(locale).forEach((k) => {
                if (typeof msg.strings[k] === 'string') locale[k] = msg.strings[k];
            });
        }
        applyLocale();
    } else if (msg.type === 'eye:show') {
        show(msg);
    } else if (msg.type === 'eye:hide') {
        hide();
    } else if (msg.type === 'review:show') {
        showReview(msg);
    } else if (msg.type === 'review:hide') {
        hideReview();
    } else if (msg.type === 'now:show') {
        // display only: the strip never takes focus or the cursor
        stripName.textContent = typeof msg.name === 'string' ? msg.name : '';
        stripLabel.textContent = typeof msg.label === 'string' ? msg.label : '';
        stripExpect.textContent = typeof msg.expect === 'string' ? msg.expect : '';
        strip.classList.remove('hidden');
    } else if (msg.type === 'now:hide') {
        strip.classList.add('hidden');
    }
});

applyLocale();
