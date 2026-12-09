-- lib_event_spec.lua -- Nakara Guard library: modes, guard.event, guard.audit and guard.drop
-- (docs/specs/aeterna_guard.md § Modes, § guard.event, § guard.audit and guard.drop).

local natives = require('helpers.natives')

local CORE = 'packages/core/import.lua'
local LIB = 'packages/guard/lib/server.lua'

local function boot(opts)
    opts = opts or {}
    natives.reset({
        resource = 'demo_resource',
        side = 'server',
        convars = opts.convars or {},
        players = opts.players or { [1] = 'Alice' },
    })
    -- Specs run in one Lua state: start every test with a fresh core as well.
    AeternaCore = nil
    AeternaCoreLogic = nil
    Locales = nil
    AeternaGuard = nil
    assert(loadfile(CORE))()
    if opts.warn then
        AeternaCore.log.warn = function(message, fields)
            opts.warn(message, fields)
        end
    end
    assert(loadfile(LIB))()
    natives.track_global('AeternaCore')
    natives.track_global('AeternaCoreLogic')
    natives.track_global('Locales')
    natives.track_global('AeternaGuard')
    return AeternaGuard
end

local function modeConvar(mode)
    return { aeterna_guard_mode_event = mode }
end

local SCHEMA = {
    type = 'table',
    fields = {
        amount = { type = 'number', integer = true, min = 1 },
    },
    extra = false,
}

local function register(guard, opts)
    local seen = {}
    local ok, err = guard.event('demo:action', SCHEMA, opts or {}, function(src, clean)
        seen[#seen + 1] = { src = src, clean = clean }
    end)
    return ok, err, seen
end

local function records()
    local list = {}
    for _, entry in ipairs(natives.emitted('local', 'aeterna_guard:record')) do
        list[#list + 1] = entry.args[1]
    end
    return list
end

local function lastRecord()
    local list = records()
    return list[#list]
end

local function dropCalls()
    return natives.emitted('local', 'DropPlayer')
end

local function givePed(coords)
    natives.stub('GetPlayerPed', function() return 1 end)
    natives.add_ped(1, { coords = coords })
end

local REAL_TYPE = type

-- On a real server a vector3's type() is 'vector3', not 'table'; the busted helper returns a table.
-- Swap in a type() that reports this one value as a vector3 while `fn` runs, then restore it.
local function withVector3Type(value, fn)
    type = function(v)
        if v == value then
            return 'vector3'
        end
        return REAL_TYPE(v)
    end
    local ok, a, b, c = pcall(fn)
    type = REAL_TYPE
    if not ok then
        error(a, 0)
    end
    return a, b, c
end

--------------------------------------------------------------------------------
-- Modes
--------------------------------------------------------------------------------

describe('AeternaGuard modes', function()
    it('defaults every check to observe when no convar is set', function()
        local guard = boot()
        for _, check in ipairs({ 'event', 'explosion', 'entity', 'entity_model', 'money', 'command' }) do
            assert.are.equal('observe', guard.mode(check))
        end
        assert.are.equal('observe', guard.mode('unlisted_owner_check'))
    end)

    it('inherits a global enforce and lets one check override it', function()
        local guard = boot({
            convars = {
                aeterna_guard_mode = 'enforce',
                aeterna_guard_mode_money = 'observe',
            },
        })
        assert.are.equal('enforce', guard.mode('event'))
        assert.are.equal('enforce', guard.mode('explosion'))
        assert.are.equal('enforce', guard.mode('entity'))
        assert.are.equal('enforce', guard.mode('entity_model'))
        assert.are.equal('observe', guard.mode('money'))
        assert.are.equal('enforce', guard.mode('command'))
    end)

    it('falls back to observe and warns once for a bad global value', function()
        local warns = {}
        local guard = boot({
            convars = { aeterna_guard_mode = 'loud' },
            warn = function(message) warns[#warns + 1] = message end,
        })
        assert.are.equal('observe', guard.mode('event'))
        assert.are.equal(1, #warns)
    end)

    it('falls back to the global mode and warns once for a bad per-check value', function()
        local warns = {}
        local guard = boot({
            convars = {
                aeterna_guard_mode = 'enforce',
                aeterna_guard_mode_event = 'loud',
            },
            warn = function(message) warns[#warns + 1] = message end,
        })
        assert.are.equal('enforce', guard.mode('event'))
        assert.are.equal(1, #warns)
    end)

    it('re-reads the convars on reloadModes()', function()
        local guard = boot()
        assert.are.equal('observe', guard.mode('event'))

        natives.set_convar('aeterna_guard_mode_event', 'enforce')
        guard.reloadModes()
        assert.are.equal('enforce', guard.mode('event'))
        assert.are.equal('observe', guard.mode('money'))

        natives.set_convar('aeterna_guard_mode_event', 'observe')
        guard.reloadModes()
        assert.are.equal('observe', guard.mode('event'))
    end)
end)

--------------------------------------------------------------------------------
-- guard.event registration
--------------------------------------------------------------------------------

describe('AeternaGuard.event registration', function()
    it('refuses a missing name, a bad schema, bad opts and a missing handler', function()
        local guard = boot()
        local ok, err = guard.event('', SCHEMA, {}, function() end)
        assert.is_false(ok)
        assert.are.equal('name', err)

        ok, err = guard.event('demo:action', nil, {}, function() end)
        assert.is_false(ok)
        assert.are.equal('schema', err)

        ok, err = guard.event('demo:action', SCHEMA, { rate = { max = 0, windowMs = 10 } }, function() end)
        assert.is_false(ok)
        assert.are.equal('opts', err)

        ok, err = guard.event('demo:action', SCHEMA, {}, nil)
        assert.is_false(ok)
        assert.are.equal('opts', err)
        assert.is_false(natives.is_net_event('demo:action'))
    end)
end)

--------------------------------------------------------------------------------
-- guard.event in observe
--------------------------------------------------------------------------------

describe('AeternaGuard.event in observe', function()
    it('stops a fake source before the handler and records blocked', function()
        local guard = boot()
        local _, _, seen = register(guard)

        natives.fire_net('demo:action', 0, { amount = 1 })
        natives.fire_net('demo:action', 99, { amount = 1 })

        assert.are.equal(0, #seen)
        local list = records()
        assert.are.equal(2, #list)
        for _, record in ipairs(list) do
            assert.are.equal('event', record.check)
            assert.are.equal('observe', record.mode)
            assert.are.equal('blocked', record.action)
            assert.are.equal('bad source', record.detail)
        end
    end)

    it('stops a payload that fails its schema with the validator path', function()
        local guard = boot()
        local _, _, seen = register(guard)

        natives.fire_net('demo:action', 1, { amount = 'many' })

        assert.are.equal(0, #seen)
        local record = lastRecord()
        assert.are.equal('blocked', record.action)
        assert.are.equal('observe', record.mode)
        assert.is_truthy(record.detail:find('amount: type', 1, true))
    end)

    it('enforces a failed ACE check and records blocked', function()
        local guard = boot()
        natives.stub('IsPlayerAceAllowed', function() return false end)
        local _, _, seen = register(guard, { ace = 'aeterna.guard.test' })

        natives.fire_net('demo:action', 1, { amount = 5 })

        assert.are.equal(0, #seen)
        local record = lastRecord()
        assert.are.equal('blocked', record.action)
        assert.are.equal('observe', record.mode)
        assert.are.equal('ace aeterna.guard.test', record.detail)
    end)

    it('records a rate failure and still runs the handler', function()
        local guard = boot()
        local _, _, seen = register(guard)

        for _ = 1, 10 do
            natives.fire_net('demo:action', 1, { amount = 1 })
        end
        natives.fire_net('demo:action', 1, { amount = 1 })

        assert.are.equal(11, #seen)
        local list = records()
        assert.are.equal(1, #list)
        assert.are.equal('recorded', list[1].action)
        assert.are.equal('observe', list[1].mode)
        assert.are.equal('rate 10/10000', list[1].detail)
    end)

    it('uses opts.rate for the event rate window', function()
        local guard = boot()
        local _, _, seen = register(guard, { rate = { max = 1, windowMs = 5000 } })

        natives.fire_net('demo:action', 1, { amount = 1 })
        natives.fire_net('demo:action', 1, { amount = 1 })

        assert.are.equal(2, #seen)
        local list = records()
        assert.are.equal(1, #list)
        assert.are.equal('recorded', list[1].action)
        assert.are.equal('rate 1/5000', list[1].detail)
    end)

    it('records a far position and still runs the handler', function()
        local guard = boot()
        givePed(vector3(0.0, 0.0, 0.0))
        local _, _, seen = register(guard, {
            near = { coords = { x = 100.0, y = 0.0, z = 0.0 }, maxDist = 5.0 },
        })

        natives.fire_net('demo:action', 1, { amount = 1 })

        assert.are.equal(1, #seen)
        local record = lastRecord()
        assert.are.equal('recorded', record.action)
        assert.are.equal('observe', record.mode)
        assert.are.equal('far 100', record.detail)
    end)

    it('records a bucket mismatch and still runs the handler', function()
        local guard = boot()
        natives.set_player_bucket(1, 3)
        local _, _, seen = register(guard, { bucket = true })

        natives.fire_net('demo:action', 1, { amount = 1 })

        assert.are.equal(1, #seen)
        local record = lastRecord()
        assert.are.equal('recorded', record.action)
        assert.are.equal('observe', record.mode)
        assert.are.equal('bucket', record.detail)
    end)

    it('runs the handler with clean data and writes no record when every check passes', function()
        local guard = boot()
        natives.stub('IsPlayerAceAllowed', function() return true end)
        givePed(vector3(1.0, 2.0, 3.0))
        natives.set_player_bucket(1, 0)
        local _, _, seen = register(guard, {
            ace = 'aeterna.guard.test',
            near = { coords = { x = 1.0, y = 2.0, z = 3.0 }, maxDist = 1.0 },
            bucket = true,
        })

        local raw = { amount = 5 }
        natives.fire_net('demo:action', 1, raw)

        assert.are.equal(1, #seen)
        assert.are.equal(1, seen[1].src)
        assert.are.equal(5, seen[1].clean.amount)
        assert.is_false(raw == seen[1].clean)
        assert.are.equal(0, #records())
    end)

    it('accepts schema false as "no payload" and passes an empty clean table', function()
        local guard = boot()
        local seen = {}
        assert.is_true(guard.event('demo:noop', false, {}, function(src, clean)
            seen[#seen + 1] = { src = src, clean = clean }
        end))

        natives.fire_net('demo:noop', 1, { ignored = true })

        assert.are.equal(1, #seen)
        assert.are.equal(1, seen[1].src)
        assert.are.same({}, seen[1].clean)
        assert.are.equal(0, #records())
    end)

    it('never drops in observe even when drop is requested and enabled', function()
        local guard = boot({
            convars = { aeterna_guard_drop = 'true' },
        })
        local _, _, seen = register(guard, { drop = true })

        for _ = 1, 11 do
            natives.fire_net('demo:action', 1, { amount = 1 })
        end

        assert.are.equal(11, #seen)
        assert.are.equal(1, #records())
        assert.are.equal('recorded', lastRecord().action)
        assert.are.equal(0, #dropCalls())
    end)
end)

--------------------------------------------------------------------------------
-- guard.event in enforce
--------------------------------------------------------------------------------

describe('AeternaGuard.event in enforce', function()
    it('stops a fake source before the handler and records blocked', function()
        local guard = boot({ convars = modeConvar('enforce') })
        local _, _, seen = register(guard)

        natives.fire_net('demo:action', 0, { amount = 1 })
        natives.fire_net('demo:action', 99, { amount = 1 })

        assert.are.equal(0, #seen)
        local list = records()
        assert.are.equal(2, #list)
        for _, record in ipairs(list) do
            assert.are.equal('blocked', record.action)
            assert.are.equal('enforce', record.mode)
            assert.are.equal('bad source', record.detail)
        end
    end)

    it('stops a payload that fails its schema with the validator path', function()
        local guard = boot({ convars = modeConvar('enforce') })
        local _, _, seen = register(guard)

        natives.fire_net('demo:action', 1, { amount = 'many' })

        assert.are.equal(0, #seen)
        local record = lastRecord()
        assert.are.equal('blocked', record.action)
        assert.are.equal('enforce', record.mode)
        assert.is_truthy(record.detail:find('amount: type', 1, true))
    end)

    it('enforces a failed ACE check and records blocked', function()
        local guard = boot({ convars = modeConvar('enforce') })
        natives.stub('IsPlayerAceAllowed', function() return false end)
        local _, _, seen = register(guard, { ace = 'aeterna.guard.test' })

        natives.fire_net('demo:action', 1, { amount = 5 })

        assert.are.equal(0, #seen)
        local record = lastRecord()
        assert.are.equal('blocked', record.action)
        assert.are.equal('enforce', record.mode)
        assert.are.equal('ace aeterna.guard.test', record.detail)
    end)

    it('blocks a rate failure before the handler', function()
        local guard = boot({ convars = modeConvar('enforce') })
        local _, _, seen = register(guard)

        for _ = 1, 10 do
            natives.fire_net('demo:action', 1, { amount = 1 })
        end
        natives.fire_net('demo:action', 1, { amount = 1 })

        assert.are.equal(10, #seen)
        local list = records()
        assert.are.equal(1, #list)
        assert.are.equal('blocked', list[1].action)
        assert.are.equal('enforce', list[1].mode)
        assert.are.equal('rate 10/10000', list[1].detail)
    end)

    it('blocks a far position before the handler', function()
        local guard = boot({ convars = modeConvar('enforce') })
        givePed(vector3(0.0, 0.0, 0.0))
        local _, _, seen = register(guard, {
            near = { coords = { x = 100.0, y = 0.0, z = 0.0 }, maxDist = 5.0 },
        })

        natives.fire_net('demo:action', 1, { amount = 1 })

        assert.are.equal(0, #seen)
        local record = lastRecord()
        assert.are.equal('blocked', record.action)
        assert.are.equal('enforce', record.mode)
        assert.are.equal('far 100', record.detail)
    end)

    it('accepts opts.near.coords given as a vector3', function()
        local guard = boot({ convars = modeConvar('enforce') })
        givePed(vector3(1.0, 2.0, 3.0))
        local coords = vector3(1.0, 2.0, 3.0)
        local ok, err, seen = withVector3Type(coords, function()
            return register(guard, {
                near = { coords = coords, maxDist = 1.0 },
            })
        end)

        assert.is_true(ok)
        assert.is_nil(err)

        natives.fire_net('demo:action', 1, { amount = 1 })

        assert.are.equal(1, #seen)
        assert.are.equal(0, #records())
    end)

    it('runs the handler in enforce when GetEntityCoords returns a vector3 inside maxDist', function()
        local guard = boot({ convars = modeConvar('enforce') })
        givePed(vector3(0.0, 0.0, 0.0))
        local position = vector3(1.0, 2.0, 3.0)
        natives.stub('GetEntityCoords', function() return position end)
        local _, _, seen = register(guard, {
            near = { coords = { x = 1.0, y = 2.0, z = 3.0 }, maxDist = 1.0 },
        })

        withVector3Type(position, function()
            natives.fire_net('demo:action', 1, { amount = 1 })
        end)

        assert.are.equal(1, #seen)
        assert.are.equal(0, #records())
    end)

    it('blocks with far <m> in enforce when GetEntityCoords returns a vector3 outside maxDist', function()
        local guard = boot({ convars = modeConvar('enforce') })
        givePed(vector3(0.0, 0.0, 0.0))
        local position = vector3(10.0, 0.0, 0.0)
        natives.stub('GetEntityCoords', function() return position end)
        local _, _, seen = register(guard, {
            near = { coords = { x = 0.0, y = 0.0, z = 0.0 }, maxDist = 2.0 },
        })

        withVector3Type(position, function()
            natives.fire_net('demo:action', 1, { amount = 1 })
        end)

        assert.are.equal(0, #seen)
        local record = lastRecord()
        assert.are.equal('blocked', record.action)
        assert.are.equal('enforce', record.mode)
        assert.are.equal('far 10', record.detail)
    end)

    it('blocks a bucket mismatch before the handler', function()
        local guard = boot({ convars = modeConvar('enforce') })
        natives.set_player_bucket(1, 3)
        local _, _, seen = register(guard, { bucket = true })

        natives.fire_net('demo:action', 1, { amount = 1 })

        assert.are.equal(0, #seen)
        local record = lastRecord()
        assert.are.equal('blocked', record.action)
        assert.are.equal('enforce', record.mode)
        assert.are.equal('bucket', record.detail)
    end)

    it('runs the handler with clean data when every check passes', function()
        local guard = boot({ convars = modeConvar('enforce') })
        natives.stub('IsPlayerAceAllowed', function() return true end)
        givePed(vector3(0.0, 0.0, 0.0))
        natives.set_player_bucket(1, 0)
        local _, _, seen = register(guard, {
            ace = 'aeterna.guard.test',
            near = { coords = { x = 0.0, y = 0.0, z = 0.0 }, maxDist = 1.0 },
            bucket = true,
        })

        natives.fire_net('demo:action', 1, { amount = 7 })

        assert.are.equal(1, #seen)
        assert.are.equal(7, seen[1].clean.amount)
        assert.are.equal(0, #records())
    end)

    it('blocks but does not drop when aeterna_guard_drop is false', function()
        local guard = boot({ convars = modeConvar('enforce') })
        local _, _, seen = register(guard, { drop = true })

        for _ = 1, 11 do
            natives.fire_net('demo:action', 1, { amount = 1 })
        end

        assert.are.equal(10, #seen)
        assert.are.equal('blocked', lastRecord().action)
        assert.are.equal(0, #dropCalls())
    end)

    it('never drops for a schema or ACE failure even when drop is enabled', function()
        local guard = boot({
            convars = {
                aeterna_guard_mode_event = 'enforce',
                aeterna_guard_drop = 'true',
            },
        })
        natives.stub('IsPlayerAceAllowed', function() return false end)
        local _, _, seen = register(guard, { ace = 'aeterna.guard.test', drop = true })

        natives.fire_net('demo:action', 1, { amount = 'many' })
        natives.fire_net('demo:action', 1, { amount = 5 })

        assert.are.equal(0, #seen)
        local list = records()
        assert.are.equal(2, #list)
        assert.are.equal('blocked', list[1].action)
        assert.are.equal('blocked', list[2].action)
        assert.are.equal(0, #dropCalls())
    end)

    it('drops once for a rate offence when drop is enabled', function()
        local guard = boot({
            convars = {
                aeterna_guard_mode_event = 'enforce',
                aeterna_guard_drop = 'true',
            },
        })
        local _, _, seen = register(guard, { drop = true })

        for _ = 1, 11 do
            natives.fire_net('demo:action', 1, { amount = 1 })
        end

        assert.are.equal(10, #seen)
        local list = records()
        assert.are.equal(1, #list)
        assert.are.equal('event', list[1].check)
        assert.are.equal('dropped', list[1].action)
        assert.are.equal('enforce', list[1].mode)
        assert.are.equal('rate 10/10000', list[1].detail)

        local drops = dropCalls()
        assert.are.equal(1, #drops)
        assert.are.equal(1, drops[1].target)
    end)

    it('drops once for a distance offence and never calls the handler', function()
        local guard = boot({
            convars = {
                aeterna_guard_mode_event = 'enforce',
                aeterna_guard_drop = 'true',
            },
        })
        givePed(vector3(0.0, 0.0, 0.0))
        local _, _, seen = register(guard, {
            drop = true,
            near = { coords = { x = 50.0, y = 0.0, z = 0.0 }, maxDist = 5.0 },
        })

        natives.fire_net('demo:action', 1, { amount = 1 })

        assert.are.equal(0, #seen)
        local list = records()
        assert.are.equal(1, #list)
        assert.are.equal('event', list[1].check)
        assert.are.equal('dropped', list[1].action)
        assert.are.equal('far 50', list[1].detail)
        assert.are.equal(1, #dropCalls())
    end)
end)

--------------------------------------------------------------------------------
-- guard.audit and guard.drop
--------------------------------------------------------------------------------

describe('AeternaGuard.audit', function()
    it('writes the record shape with every field inside its limit', function()
        local guard = boot()

        assert.is_nil(guard.audit('owner_check', 1, 'hello'))

        local record = lastRecord()
        assert.are.equal('owner_check', record.check)
        assert.are.equal('observe', record.mode)
        assert.are.equal('recorded', record.action)
        assert.are.equal(1, record.src)
        assert.are.equal('Alice', record.name)
        assert.are.equal('demo_resource', record.resource)
        assert.are.equal('owner_check', record.subject)
        assert.are.equal('hello', record.detail)
        assert.is_number(record.at)
    end)

    it('accepts a console source and a custom action and subject', function()
        local guard = boot()

        guard.audit('watchdog', 0, 'stopped demo', { action = 'blocked', subject = 'demo' })

        local record = lastRecord()
        assert.are.equal(0, record.src)
        assert.are.equal('', record.name)
        assert.are.equal('blocked', record.action)
        assert.are.equal('demo', record.subject)
    end)

    it('cuts detail to 200 characters and subject to 96', function()
        local guard = boot()

        guard.audit('owner_check', 1, ('x'):rep(250), { subject = ('s'):rep(120) })

        local record = lastRecord()
        assert.are.equal(200, #record.detail)
        assert.are.equal(96, #record.subject)
    end)

    it('never stringifies a table into detail', function()
        local guard = boot()

        guard.audit('owner_check', 1, { amount = 5 })

        assert.are.equal('', lastRecord().detail)
    end)

    it('refuses an invalid check name and writes nothing', function()
        local guard = boot()

        assert.is_nil(guard.audit('bad check', 1, 'x'))
        assert.is_nil(guard.audit(('a'):rep(33), 1, 'x'))
        assert.are.equal(0, #records())
    end)
end)

describe('AeternaGuard.drop', function()
    it('always drops and records dropped, whatever the mode and drop convar', function()
        local guard = boot({
            convars = {
                aeterna_guard_mode = 'observe',
                aeterna_guard_drop = 'false',
            },
        })

        assert.is_true(guard.drop(1, 'bye'))

        local list = records()
        assert.are.equal(1, #list)
        assert.are.equal('drop', list[1].check)
        assert.are.equal('dropped', list[1].action)
        assert.are.equal('observe', list[1].mode)
        assert.are.equal('bye', list[1].detail)

        local drops = dropCalls()
        assert.are.equal(1, #drops)
        assert.are.equal(1, drops[1].target)
        assert.are.equal("You were disconnected by the server's protection.", drops[1].args[1])
        assert.is_nil(drops[1].args[1]:find('bye', 1, true))
    end)

    it('refuses a source that is not a connected player', function()
        local guard = boot()

        assert.is_false(guard.drop(0, 'nobody'))
        assert.is_false(guard.drop(99, 'nobody'))
        assert.are.equal(0, #records())
        assert.are.equal(0, #dropCalls())
    end)
end)

--------------------------------------------------------------------------------
-- guard._selftestEvent
--------------------------------------------------------------------------------

describe('AeternaGuard._selftestEvent', function()
    it('builds a wrapper without registering a net event or changing the live mode', function()
        local guard = boot()
        local name = 'demo:selftest'
        local seen = {}
        local wrapper = guard._selftestEvent(name, SCHEMA, {}, function(src, clean)
            seen[#seen + 1] = { src = src, clean = clean }
        end, { src = 2147483646, mode = 'enforce' })

        assert.is_function(wrapper)
        assert.is_false(natives.is_net_event(name))
        assert.are.equal(0, natives.handler_count(name))
        assert.are.equal('observe', guard.mode('event'))

        wrapper({ amount = 'many' })
        assert.are.equal(0, #seen)
        local bad = lastRecord()
        assert.are.equal('blocked', bad.action)
        assert.are.equal('enforce', bad.mode)
        assert.is_truthy(bad.detail:find('amount: type', 1, true))

        for i = 1, 11 do
            wrapper({ amount = i })
        end

        assert.are.equal(10, #seen)
        local list = records()
        assert.are.equal(2, #list)
        assert.are.equal('rate 10/10000', list[#list].detail)
        assert.are.equal('enforce', list[#list].mode)
        assert.are.equal('observe', guard.mode('event'))
    end)
end)
