-- o5_records_spec.lua -- O5 audit record measure, append/get/record exports, and fallback.

local natives = require('helpers.natives')

local CORE = 'packages/core/import.lua'
local LOCALES = 'packages/guard/locales/en.lua'
local CONFIG = 'packages/guard/config.lua'
local LIB = 'packages/guard/lib/server.lua'
local AUDIT = 'packages/guard/server/audit.lua'
local LIMITS = 'packages/guard/server/limits.lua'
local MONEY = 'packages/guard/server/money.lua'
local COMMANDS = 'packages/guard/server/commands.lua'

local GLOBALS = {
    'AeternaCore',
    'AeternaCoreLogic',
    'Locales',
    'AeternaGuard',
    'Config',
    'GuardAudit',
    'GuardLimits',
    'GuardMoney',
}

local function clearGlobals()
    for i = 1, #GLOBALS do
        rawset(_G, GLOBALS[i], nil)
    end
end

local function trackGlobals()
    for i = 1, #GLOBALS do
        natives.track_global(GLOBALS[i])
    end
end

local function loadCore(opts)
    local core = assert(loadfile(CORE))()
    core.time.now = function() return opts.now or 1000 end
    core.log.debug = function() end
    core.log.info = function() end
    core.log.warn = function() end
    core.log.error = function() end
    return core
end

local function loadGuard(opts)
    opts = opts or {}
    natives.reset({
        resource = 'aeterna_guard',
        side = 'server',
        players = opts.players or { [1] = 'Alice' },
        convars = opts.convars or {},
        now = opts.now or 1000,
    })
    clearGlobals()
    loadCore(opts)
    assert(loadfile(LOCALES))()
    assert(loadfile(CONFIG))()
    local guard = assert(loadfile(LIB))()
    natives.stub('RegisterCommand', function() end)
    assert(loadfile(AUDIT))()
    assert(loadfile(LIMITS))()
    assert(loadfile(MONEY))()
    assert(loadfile(COMMANDS))()
    trackGlobals()
    return guard
end

local function loadLibOnly(opts)
    opts = opts or {}
    natives.reset({
        resource = 'caller_res',
        side = 'server',
        players = opts.players or { [1] = 'Alice' },
        convars = opts.convars or {},
        now = opts.now or 1000,
    })
    clearGlobals()
    loadCore(opts)
    local guard = assert(loadfile(LIB))()
    trackGlobals()
    return guard
end

describe('aeterna_guard O5 records', function()
    describe('audit append, get, record export and measure normalisation', function()
        before_each(function()
            loadGuard()
        end)

        it('stores finite measure numbers and drops non-numbers', function()
            local id = AeternaGuard.audit('custom_check', 1, 'over limit', {
                subject = 'test',
                measure = {
                    value = 12,
                    limit = 10,
                    windowMs = 5000,
                },
            })
            assert.is_string(id)
            assert.is_true(#id >= 2 and #id <= 16)

            local rec = GuardAudit.get(id)
            assert.is_table(rec)
            assert.are.equal(id, rec.id)
            assert.are.equal(12, rec.value)
            assert.are.equal(10, rec.limit)
            assert.are.equal(5000, rec.windowMs)

            local badId = exports.aeterna_guard:append({
                at = 10,
                check = 'custom_bad',
                mode = 'observe',
                action = 'recorded',
                src = 1,
                name = 'Alice',
                resource = 'aeterna_guard',
                subject = 's',
                detail = 'd',
                value = 0 / 0,
                limit = math.huge,
                windowMs = 'not-a-number',
            })
            assert.is_string(badId)
            local badRec = exports.aeterna_guard:record(badId)
            assert.is_table(badRec)
            assert.is_nil(badRec.value)
            assert.is_nil(badRec.limit)
            assert.is_nil(badRec.windowMs)
        end)

        it('returns nil for invalid append and folds identical records to the first id', function()
            assert.is_nil(GuardAudit.append(nil))
            assert.is_nil(GuardAudit.append({ check = 'bad check!', mode = 'observe', action = 'recorded', at = 1 }))
            assert.is_nil(exports.aeterna_guard:append({ check = 'ok', mode = 'nope', action = 'recorded', at = 1 }))

            local firstId = AeternaGuard.audit('fold_check', 1, 'same detail', { subject = 'sub' })
            local secondId = AeternaGuard.audit('fold_check', 1, 'same detail', { subject = 'sub' })
            assert.is_string(firstId)
            assert.are.equal(firstId, secondId)

            -- O12: identical audit repeats in the library flush to GuardAudit.bump after 1s.
            natives.advance(1000)

            local rec = exports.aeterna_guard:record(firstId)
            assert.is_table(rec)
            assert.are.equal(2, rec.count)
        end)

        it('returns a copy from get and record, and nil for unknown id', function()
            local id = AeternaGuard.audit('copy_check', 1, 'detail')
            local rec = GuardAudit.get(id)
            assert.is_table(rec)
            rec.detail = 'mutated'

            local again = exports.aeterna_guard:record(id)
            assert.are.equal('detail', again.detail)
            assert.is_nil(GuardAudit.get('g_does_not_exist'))
            assert.is_nil(exports.aeterna_guard:record('g_does_not_exist'))
            assert.is_nil(GuardAudit.get(nil))
        end)
    end)

    describe('library fallback when append export is missing', function()
        it('falls back to aeterna_guard:record event and returns nil id', function()
            loadLibOnly()
            local id = AeternaGuard.audit('fallback_check', 1, 'no export', {
                measure = { value = 7, limit = 5, windowMs = 2000 },
            })
            assert.is_nil(id)

            local ev = natives.last_emitted('local', 'aeterna_guard:record')
            assert.is_not_nil(ev)
            local payload = ev.args[1]
            assert.are.equal('fallback_check', payload.check)
            assert.are.equal(7, payload.value)
            assert.are.equal(5, payload.limit)
            assert.are.equal(2000, payload.windowMs)
        end)
    end)

    describe('callers measure fields', function()
        it('records measure on event and command rate limits, and omits it on schema/source/ace', function()
            local guard = loadGuard()

            local evCalled = 0
            local ok = guard.event('o5:test', { type = 'table', fields = { n = { type = 'number' } } }, {
                rate = { max = 2, windowMs = 5000 },
            }, function()
                evCalled = evCalled + 1
            end)
            assert.is_true(ok)

            -- Bad source: no measure.
            natives.fire_net('o5:test', 999, { n = 1 })
            local list = GuardAudit.list(1, 'event')
            assert.are.equal('bad source', list[1].detail)
            assert.is_nil(list[1].value)
            assert.is_nil(list[1].limit)

            -- Schema failure: no measure.
            natives.fire_net('o5:test', 1, { n = 'bad' })
            list = GuardAudit.list(1, 'event')
            assert.is_nil(list[1].value)
            assert.is_nil(list[1].limit)

            -- Rate limit: measure set (limit and windowMs only; rateLimit has no count).
            natives.fire_net('o5:test', 1, { n = 1 })
            natives.fire_net('o5:test', 1, { n = 2 })
            natives.fire_net('o5:test', 1, { n = 3 })
            assert.are.equal(3, evCalled)
            list = GuardAudit.list(1, 'event')
            assert.is_nil(list[1].value)
            assert.are.equal(2, list[1].limit)
            assert.are.equal(5000, list[1].windowMs)

            -- Command rate limit: measure set (limit and windowMs only).
            local origCan = AeternaCore.can
            AeternaCore.can = function() return true end
            local cmdFn = AeternaGuard._selftestCommand('o5_cmd', 'admin', function() end, {
                rate = { max = 1, windowMs = 4000 },
            })
            cmdFn(1, {})
            cmdFn(1, {})
            AeternaCore.can = origCan
            local cmdList = GuardAudit.list(1, 'command')
            assert.is_nil(cmdList[1].value)
            assert.are.equal(1, cmdList[1].limit)
            assert.are.equal(4000, cmdList[1].windowMs)
        end)

        it('keeps limit and windowMs on an enforced event rate drop with drop on', function()
            local guard = loadGuard({
                convars = {
                    aeterna_guard_mode_event = 'enforce',
                    aeterna_guard_drop = 'true',
                },
            })
            local dropped = {}
            natives.stub('DropPlayer', function(src, reason)
                dropped[#dropped + 1] = { src = src, reason = reason }
            end)

            local evCalled = 0
            local ok = guard.event('o5:drop_rate', false, {
                rate = { max = 1, windowMs = 5000 },
                drop = true,
            }, function()
                evCalled = evCalled + 1
            end)
            assert.is_true(ok)

            natives.fire_net('o5:drop_rate', 1)
            natives.fire_net('o5:drop_rate', 1)

            assert.are.equal(1, evCalled)
            assert.are.equal(1, #dropped)
            assert.are.equal(1, dropped[1].src)

            local list = GuardAudit.list(1, 'event')
            assert.are.equal('dropped', list[1].action)
            assert.are.equal('o5:drop_rate', list[1].subject)
            assert.are.equal('rate 1/5000', list[1].detail)
            assert.is_nil(list[1].value)
            assert.are.equal(1, list[1].limit)
            assert.are.equal(5000, list[1].windowMs)
        end)

        it('records measure on explosion, entity, entity_model windows and omits it on not allowed / unlisted', function()
            loadGuard()
            Config.explosion.perPlayer = { max = 1, windowMs = 5000 }
            Config.entity.perPlayer = { max = 1, windowMs = 6000 }
            Config.entity.models = {
                banned_model = false,
                limited_model = { max = 1, windowMs = 7000 },
            }
            Config.entity.unlisted = 'record'

            GuardLimits.feedExplosion(1, { explosionType = 1 })
            local res = GuardLimits.feedExplosion(1, { explosionType = 1 })
            assert.is_true(res.recorded)
            local exp = GuardAudit.list(1, 'explosion')[1]
            assert.are.equal(2, exp.value)
            assert.are.equal(1, exp.limit)
            assert.are.equal(5000, exp.windowMs)

            GuardLimits.feedEntity(1, 'limited_model')
            GuardLimits.feedEntity(1, 'limited_model')
            local ent = GuardAudit.list(1, 'entity')[1]
            assert.are.equal(2, ent.value)
            assert.are.equal(1, ent.limit)
            assert.are.equal(6000, ent.windowMs)

            local em = GuardAudit.list(1, 'entity_model')[1]
            assert.are.equal(2, em.value)
            assert.are.equal(1, em.limit)
            assert.are.equal(7000, em.windowMs)

            GuardLimits.feedEntity(1, 'banned_model')
            local banned = GuardAudit.list(1, 'entity_model')[1]
            assert.are.equal('not allowed', banned.detail)
            assert.is_nil(banned.value)
            assert.is_nil(banned.limit)

            GuardLimits.feedEntity(1, 'other_model')
            local unlisted = GuardAudit.list(1, 'entity_model')[1]
            assert.are.equal('unlisted', unlisted.detail)
            assert.is_nil(unlisted.value)
            assert.is_nil(unlisted.limit)
        end)

        it('records measure on money cap_call and cap_window', function()
            loadGuard()
            Config.money.perCall = { cash = 100, bank = 500 }
            Config.money.perWindow = { windowSec = 60, cash = 150, bank = 1000 }

            local allowed = exports.aeterna_guard:aeterna_money_check({
                src = 1, account = 'cash', amount = 120, op = 'add', reason = 'pay',
            })
            assert.is_true(allowed)
            local callRec = GuardAudit.list(1, 'money')[1]
            assert.are.equal('cap_call', callRec.detail)
            assert.are.equal(120, callRec.value)
            assert.are.equal(100, callRec.limit)
            assert.is_nil(callRec.windowMs)

            natives.fire('aeterna_core:fw:moneyChanged', {
                src = 1, account = 'cash', delta = 90, reason = 'pay', balance = 90,
            })
            exports.aeterna_guard:aeterna_money_check({
                src = 1, account = 'cash', amount = 80, op = 'add', reason = 'pay2',
            })
            local winRec = GuardAudit.list(1, 'money')[1]
            assert.are.equal('cap_window', winRec.detail)
            assert.are.equal(170, winRec.value)
            assert.are.equal(150, winRec.limit)
            assert.are.equal(60000, winRec.windowMs)
        end)
    end)
end)
