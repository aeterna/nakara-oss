-- eye_review_spec.lua -- aeterna_testkit: the watch card and the review card of docs/specs/aeterna_testkit.md
-- "Tests" items 9 and 10, plus Config.eye.watchSeconds. Pure rules only (shared/logic/menu.lua), fake clock.

local DIR = (debug.getinfo(1, 'S').source:match('^@(.*)/[^/]*$') or '.') .. '/..'

local function loadLogic(name)
    return assert(loadfile(DIR .. '/shared/logic/' .. name .. '.lua'))()
end

describe('aeterna_testkit watch card (Tests 9)', function()
    local M, card, clock, requests, releases, answers, shown, hidden

    local function build(watchSeconds)
        return M.createEyeCard({
            watchSeconds = watchSeconds,
            now = function() return clock end,
            request = function(opts)
                requests[#requests + 1] = opts
                return 'tok' .. #requests
            end,
            release = function(token) releases[#releases + 1] = token end,
            answer = function(runId, name, a) answers[#answers + 1] = { runId, name, a } end,
            show = function(msg) shown[#shown + 1] = msg end,
            hide = function() hidden = hidden + 1 end,
        })
    end

    before_each(function()
        M = loadLogic('menu')
        clock = 1000
        requests, releases, answers, shown, hidden = {}, {}, {}, {}, 0
        card = build(6)
    end)

    local function ask(role)
        return card:ask('r1-abcd', 'aeterna_phonekit.home',
            { ask = 'Is the phone open?', expect = 'A phone', role = role or 'A' })
    end

    it('requests overlay focus, starts the countdown and shows it to a role-A card', function()
        assert.is_true(ask('A'))
        assert.are.same({ overlay = true, cursor = true, keyboard = true }, requests[1])
        assert.are.equal('A', shown[1].role)
        assert.are.equal(6, shown[1].watch)
        assert.is_true(card:isOpen())
    end)

    it('the countdown ending sends seen once (fake clock)', function()
        ask('A')
        clock = 1000 + 5999
        assert.is_false(card:tick(clock))
        assert.are.equal(0, #answers)
        clock = 1000 + 6000
        assert.is_true(card:tick(clock))
        assert.are.same({ { 'r1-abcd', 'aeterna_phonekit.home', 'seen' } }, answers)
        assert.is_false(card:tick(clock + 1000))
        assert.are.equal(1, #answers)
        assert.are.same({ 'tok1' }, releases)
        assert.is_false(card:isOpen())
    end)

    it('Next (and the seen NUI answer) sends seen early on a watch card only', function()
        ask('A')
        assert.is_true(card:answer('next'))
        assert.are.same({ { 'r1-abcd', 'aeterna_phonekit.home', 'seen' } }, answers)
        assert.are.same({ 'tok1' }, releases)

        ask('A')
        assert.is_true(card:answer('seen'))
        assert.are.equal(2, #answers)
        assert.are.equal('seen', answers[2][3])
    end)

    it('a role-B card never sends seen and keeps pass, mismatch and skip', function()
        ask('B')
        assert.is_false(card:answer('seen'))
        assert.is_false(card:answer('next'))
        assert.is_false(card:tick(clock + 60000))
        assert.are.equal(0, #answers)
        assert.is_true(card:isOpen())
        assert.is_true(card:answer('pass'))
        assert.are.same({ { 'r1-abcd', 'aeterna_phonekit.home', 'pass' } }, answers)

        ask('B')
        assert.is_true(card:answer('mismatch'))
        assert.are.same({ { 'r1-abcd', 'aeterna_phonekit.home', 'mismatch' } }, answers[2])
        ask('B')
        assert.is_true(card:answer('skip'))
        assert.are.same({ { 'r1-abcd', 'aeterna_phonekit.home', 'skip' } }, answers[3])
    end)

    it('mismatch and skip are final; the countdown does not fire after them', function()
        ask('A')
        assert.is_true(card:answer('mismatch'))
        clock = clock + 60000
        assert.is_false(card:tick(clock))
        assert.is_false(card:answer('skip'))
        assert.are.same({ { 'r1-abcd', 'aeterna_phonekit.home', 'mismatch' } }, answers)

        ask('A')
        assert.is_true(card:answer('skip'))
        assert.are.same({ { 'r1-abcd', 'aeterna_phonekit.home', 'skip' } }, answers[2])
        assert.is_false(card:tick(clock + 60000))
    end)

    it('ESC sends skip', function()
        ask('A')
        assert.is_true(card:escape())
        assert.are.same({ { 'r1-abcd', 'aeterna_phonekit.home', 'skip' } }, answers)
        assert.are.same({ 'tok1' }, releases)
    end)

    it('clamps watchSeconds: 1 -> 2, 99 -> 30, nil -> 6', function()
        assert.are.equal(2, M.clampWatch(1))
        assert.are.equal(30, M.clampWatch(99))
        assert.are.equal(6, M.clampWatch(nil))
        assert.are.equal(6, M.clampWatch(6))
        assert.are.equal(2, M.clampWatch(2))
        assert.are.equal(30, M.clampWatch(30))
        local clamped = build(99)
        assert.is_true(clamped:ask('r2-abcd', 'aeterna_x.a', { role = 'A' }))
        assert.are.equal(30, shown[1].watch)
    end)

    it('shows nothing when focus is refused', function()
        card = M.createEyeCard({
            watchSeconds = 6,
            now = function() return clock end,
            request = function() return nil end,
            release = function(token) releases[#releases + 1] = token end,
            answer = function() end,
            show = function(msg) shown[#shown + 1] = msg end,
            hide = function() hidden = hidden + 1 end,
        })
        assert.is_false(ask('A'))
        assert.is_false(card:isOpen())
        assert.are.equal(0, #shown)
        assert.are.equal(0, #releases)
    end)
end)

describe('aeterna_testkit review card (Tests 10)', function()
    local M, card, requests, releases, submitted, shown, hidden

    local ITEMS = {
        { name = 'aeterna_phonekit.home', ask = 'Open the phone', expect = 'The home screen' },
        { name = 'aeterna_hudkit.voice', ask = 'Speak in voice', expect = 'A voice indicator' },
    }

    local function show()
        return card:show('r1-abcd', ITEMS)
    end

    before_each(function()
        M = loadLogic('menu')
        requests, releases, submitted, shown, hidden = {}, {}, {}, {}, 0
        card = M.createReviewCard({
            request = function(opts)
                requests[#requests + 1] = opts
                return 'tok' .. #requests
            end,
            release = function(token) releases[#releases + 1] = token end,
            answerReview = function(runId, answers) submitted[#submitted + 1] = { runId, answers } end,
            show = function(msg) shown[#shown + 1] = msg end,
            hide = function() hidden = hidden + 1 end,
        })
    end)

    it('requests overlay focus and starts every row as pass', function()
        assert.is_true(show())
        assert.are.same({ overlay = true, cursor = true, keyboard = true }, requests[1])
        assert.is_true(card:isOpen())
        assert.are.equal(2, #shown[1].items)
        assert.is_true(card:submit())
        assert.are.same({ ['aeterna_phonekit.home'] = 'pass', ['aeterna_hudkit.voice'] = 'pass' },
            submitted[1][2])
        assert.are.same({ 'tok1' }, releases)
    end)

    it('the state button cycles pass -> mismatch -> skip -> pass', function()
        show()
        assert.are.equal('mismatch', card:cycle('aeterna_phonekit.home'))
        assert.are.equal('skip', card:cycle('aeterna_phonekit.home'))
        assert.are.equal('pass', card:cycle('aeterna_phonekit.home'))
        assert.are.equal('mismatch', card:cycle('aeterna_hudkit.voice'))
        assert.is_false(card:cycle('aeterna_other.nope'))
    end)

    it('submit sends one answerReview with every shown name and releases once', function()
        show()
        card:cycle('aeterna_phonekit.home')
        assert.is_true(card:submit())
        assert.are.equal(1, #submitted)
        assert.are.same({ ['aeterna_phonekit.home'] = 'mismatch', ['aeterna_hudkit.voice'] = 'pass' },
            submitted[1][2])
        assert.are.same({ 'tok1' }, releases)
        assert.are.equal(1, hidden)
        assert.is_false(card:submit())
        assert.are.equal(1, #submitted)
        assert.are.same({ 'tok1' }, releases)
    end)

    it('setAnswers accepts a full map of shown names and states and refuses the whole answer otherwise', function()
        show()
        assert.is_false(card:setAnswers({ ['aeterna_other.nope'] = 'pass' }))
        assert.is_false(card:setAnswers({ ['aeterna_phonekit.home'] = 'PASS' }))
        assert.is_false(card:setAnswers({ ['aeterna_phonekit.home'] = 'pass', ['aeterna_other.nope'] = 'skip' }))
        assert.is_true(card:setAnswers({
            ['aeterna_phonekit.home'] = 'skip',
            ['aeterna_hudkit.voice'] = 'mismatch',
        }))
        assert.is_true(card:submit())
        assert.are.same({ ['aeterna_phonekit.home'] = 'skip', ['aeterna_hudkit.voice'] = 'mismatch' },
            submitted[1][2])
    end)

    it('ESC sends nothing and releases once', function()
        show()
        assert.is_true(card:escape())
        assert.are.equal(0, #submitted)
        assert.are.same({ 'tok1' }, releases)
        assert.is_false(card:escape())
        assert.are.same({ 'tok1' }, releases)
        assert.is_false(card:isOpen())
    end)

    it('focusLost for its own token sends nothing and releases once; another token does not close it', function()
        show()
        assert.is_false(card:lost('other'))
        assert.is_true(card:isOpen())
        assert.is_true(card:lost('tok1'))
        assert.are.equal(0, #submitted)
        assert.are.same({ 'tok1' }, releases)
        assert.is_false(card:lost('tok1'))
        assert.are.same({ 'tok1' }, releases)
        assert.is_false(card:isOpen())
    end)

    it('shows nothing when focus is refused and releases nothing', function()
        card = M.createReviewCard({
            request = function() return nil end,
            release = function(token) releases[#releases + 1] = token end,
            answerReview = function() end,
            show = function(msg) shown[#shown + 1] = msg end,
            hide = function() hidden = hidden + 1 end,
        })
        assert.is_false(show())
        assert.is_false(card:isOpen())
        assert.are.equal(0, #shown)
        assert.are.equal(0, #releases)
    end)
end)
