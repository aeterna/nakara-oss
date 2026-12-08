-- server_exempt_spec.lua -- aeterna_guard temporary exemptions (O2)
-- (docs/specs/aeterna_guard.md § Exemptions (O2)).

local natives = require('helpers.natives')

local CORE = 'packages/core/import.lua'
local LOCALES = 'packages/guard/locales/en.lua'
local LIB = 'packages/guard/lib/server.lua'
local AUDIT = 'packages/guard/server/audit.lua'
local EXEMPT = 'packages/guard/server/exempt.lua'

local function boot(opts)
    opts = opts or {}
    natives.reset({
        resource = 'aeterna_guard',
        side = 'server',
        convars = opts.convars or {},
        players = opts.players or { [1] = 'Alice', [2] = 'Bob' },
        kvp = opts.kvp or {},
        now = opts.now or 1000,
    })
    local globals = { 'AeternaCore', 'AeternaCoreLogic', 'Locales', 'AeternaGuard', 'GuardAudit', 'Config' }
    for i = 1, #globals do
        rawset(_G, globals[i], nil)
    end
    if opts.config then
        rawset(_G, 'Config', opts.config)
    end

    local core = assert(loadfile(CORE))()
    local clock = { seconds = opts.now or 1000 }
    core.time.now = function() return clock.seconds end
    core.log.debug = function() end
    core.log.info = function() end
    core.log.warn = function() end
    core.log.error = function() end

    assert(loadfile(LOCALES))()
    local guard = assert(loadfile(LIB))()
    local audit = assert(loadfile(AUDIT))()

    local commands = {}
    natives.stub('RegisterCommand', function(name, fn, restricted)
        commands[name] = { fn = fn, restricted = restricted }
    end)
    local invoker = opts.invoker
    natives.stub('GetInvokingResource', function()
        return invoker
    end)

    assert(loadfile(EXEMPT))()

    natives.track_global('AeternaCore')
    natives.track_global('AeternaCoreLogic')
    natives.track_global('Locales')
    natives.track_global('AeternaGuard')
    natives.track_global('GuardAudit')
    natives.track_global('Config')
    return {
        guard = guard,
        audit = audit,
        commands = commands,
        clock = clock,
        exp = rawget(_G, 'exports').aeterna_guard,
        setInvoker = function(name) invoker = name end,
    }
end

local function exemptRecords(env)
    return env.audit.list(50, 'exempt')
end

describe('aeterna_guard exemptions (O2)', function()
    it('validates every err code on exempt and allows configured caller resources', function()
        local env = boot({
            config = { exempt = { maxMs = 60000, resources = { 'allowed_res' } } },
        })

        local ok, err = env.exp:exempt(1, 'event', 5000, 'testing')
        assert.is_false(ok)
        assert.are.equal('caller', err)

        local uok, uerr = env.exp:unexempt(1, 'event')
        assert.is_false(uok)
        assert.are.equal('caller', uerr)

        env.setInvoker('')
        ok, err = env.exp:exempt(1, 'event', 5000, 'testing')
        assert.is_false(ok)
        assert.are.equal('caller', err)

        uok, uerr = env.exp:unexempt(1, 'event')
        assert.is_false(uok)
        assert.are.equal('caller', uerr)

        env.setInvoker('rogue_res')
        ok, err = env.exp:exempt(1, 'event', 5000, 'testing')
        assert.is_false(ok)
        assert.are.equal('caller', err)

        uok, uerr = env.exp:unexempt(1, 'event')
        assert.is_false(uok)
        assert.are.equal('caller', uerr)

        env.setInvoker('allowed_res')
        ok, err = env.exp:exempt(99, 'event', 5000, 'testing')
        assert.is_false(ok)
        assert.are.equal('src', err)

        ok, err = env.exp:exempt(1, 'unknown_check', 5000, 'testing')
        assert.is_false(ok)
        assert.are.equal('check', err)

        ok, err = env.exp:exempt(1, 'event', 999, 'testing')
        assert.is_false(ok)
        assert.are.equal('ms', err)

        ok, err = env.exp:exempt(1, 'event', 60001, 'testing')
        assert.is_false(ok)
        assert.are.equal('ms', err)

        ok, err = env.exp:exempt(1, 'event', 1500.5, 'testing')
        assert.is_false(ok)
        assert.are.equal('ms', err)

        ok, err = env.exp:exempt(1, 'event', 5000, '   ')
        assert.is_false(ok)
        assert.are.equal('reason', err)

        ok, err = env.exp:exempt(1, 'event', 5000, string.rep('a', 121))
        assert.is_false(ok)
        assert.are.equal('reason', err)

        ok, err = env.exp:exempt(1, 'event', 5000, string.rep('ก', 121))
        assert.is_false(ok)
        assert.are.equal('reason', err)

        local thai120 = string.rep('ก', 120)
        local thaiOk, thaiExp = env.exp:exempt(2, 'event', 10000, thai120)
        assert.is_true(thaiOk)
        assert.is_number(thaiExp)
        assert.are.equal(thai120, env.exp:exemptions(2)[1].reason)

        local granted, expiresAt = env.exp:exempt(1, 'event', 10000, 'staff test')
        assert.is_true(granted)
        assert.are.equal(1010000, expiresAt)
        assert.is_true(env.exp:isExempt(1, 'event'))

        local list = env.exp:exemptions(1)
        assert.are.equal(1, #list)
        assert.are.equal('allowed_res', list[1].by)
        assert.are.equal('staff test', list[1].reason)
    end)

    it('replaces an existing grant and records expiry once via fake clock', function()
        local env = boot({ now = 1000, invoker = 'aeterna_guard' })

        local ok1, exp1 = env.exp:exempt(1, 'money', 10000, 'first')
        assert.is_true(ok1)
        local ok2, exp2 = env.exp:exempt(1, 'money', 30000, 'second')
        assert.is_true(ok2)
        assert.is_true(exp2 > exp1)

        local list = env.exp:exemptions(1)
        assert.are.equal(1, #list)
        assert.are.equal('second', list[1].reason)

        env.clock.seconds = 1030
        assert.is_false(env.exp:isExempt(1, 'money'))
        assert.is_false(env.exp:isExempt(1, 'money'))

        local recs = exemptRecords(env)
        local expiredCount = 0
        for i = 1, #recs do
            if recs[i].detail == 'expired' then
                expiredCount = expiredCount + 1
            end
        end
        assert.are.equal(1, expiredCount)
    end)

    it('clears grants on playerDropped and supports unexempt', function()
        local env = boot({ invoker = 'aeterna_guard' })
        assert.is_true(env.exp:exempt(1, 'entity', 10000, 'build'))
        assert.is_true(env.exp:exempt(2, 'explosion', 10000, 'event'))

        assert.is_true(env.exp:unexempt(2, 'explosion'))
        assert.is_false(env.exp:isExempt(2, 'explosion'))
        assert.is_false(env.exp:unexempt(2, 'explosion'))

        rawset(_G, 'source', 1)
        natives.fire('playerDropped', 'bye')
        rawset(_G, 'source', nil)
        assert.is_false(env.exp:isExempt(1, 'entity'))
        assert.are.equal(0, #env.exp:exemptions())
    end)

    it('registers aeterna_guard_exempt admin command for grant, list and off', function()
        local env = boot({ now = 1000 })
        local cmd = env.commands.aeterna_guard_exempt
        assert.is_table(cmd)
        assert.is_false(cmd.restricted)

        cmd.fn(0, { '1', 'entity_model', '2', 'event', 'setup' })
        assert.is_true(env.exp:isExempt(1, 'entity_model'))

        local list = env.exp:exemptions(1)
        assert.are.equal('console', list[1].by)
        assert.are.equal('event setup', list[1].reason)

        cmd.fn(0, { '1' })
        cmd.fn(0, { '1', 'entity_model', 'off' })
        assert.is_false(env.exp:isExempt(1, 'entity_model'))

        natives.stub('IsPlayerAceAllowed', function() return false end)
        cmd.fn(1, { '2', 'event', '1', 'denied' })
        assert.is_false(env.exp:isExempt(2, 'event'))
    end)
end)
