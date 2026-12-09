-- server_commands_spec.lua -- aeterna_guard admin and console commands plus the server exports
-- (docs/specs/aeterna_guard.md § Reading the audit, § Exports (server)).

local natives = require('helpers.natives')

local CORE = 'packages/core/import.lua'
local LOCALES = 'packages/guard/locales/en.lua'
local LIB = 'packages/guard/lib/server.lua'
local AUDIT = 'packages/guard/server/audit.lua'
local COMMANDS = 'packages/guard/server/commands.lua'

local function boot(opts)
    opts = opts or {}
    natives.reset({
        resource = 'aeterna_guard',
        side = 'server',
        convars = opts.convars or {},
        players = opts.players or { [1] = 'Alice', [2] = 'Bob' },
        kvp = opts.kvp or {},
        now = opts.now or 0,
    })
    -- Specs run in one Lua state: start every test with the package's globals cleared.
    local globals = { 'AeternaCore', 'AeternaCoreLogic', 'Locales', 'AeternaGuard', 'GuardAudit' }
    for i = 1, #globals do
        rawset(_G, globals[i], nil)
    end

    local core = assert(loadfile(CORE))()
    local clock = { seconds = opts.now or 0 }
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
    assert(loadfile(COMMANDS))()

    natives.track_global('AeternaCore')
    natives.track_global('AeternaCoreLogic')
    natives.track_global('Locales')
    natives.track_global('AeternaGuard')
    natives.track_global('GuardAudit')
    return { guard = guard, audit = audit, commands = commands, clock = clock }
end

local function capturePrint(fn)
    local previous = rawget(_G, 'print')
    local prints = {}
    rawset(_G, 'print', function(...)
        local parts = {}
        for i = 1, select('#', ...) do
            parts[#parts + 1] = tostring(select(i, ...))
        end
        prints[#prints + 1] = table.concat(parts, ' ')
    end)
    local ok, err = pcall(fn)
    rawset(_G, 'print', previous)
    if not ok then
        error(err, 0)
    end
    return prints
end

local function fire(overrides)
    local record = {
        at = 1000,
        check = 'event',
        mode = 'observe',
        action = 'recorded',
        src = 1,
        name = 'Alice',
        resource = 'aeterna_guard',
        subject = 'demo:action',
        detail = 'rate 10/10000',
    }
    for key, value in pairs(overrides or {}) do
        record[key] = value
    end
    natives.fire('aeterna_guard:record', record)
    return record
end

local function commandRecords()
    local audit = rawget(_G, 'GuardAudit')
    if type(audit) == 'table' and type(audit.list) == 'function' then
        local listed = audit.list(50)
        local out = {}
        for i = #listed, 1, -1 do
            out[#out + 1] = listed[i]
        end
        return out
    end
    local out = {}
    for _, entry in ipairs(natives.emitted('local', 'aeterna_guard:record')) do
        out[#out + 1] = entry.args[1]
    end
    return out
end

describe('aeterna_guard commands', function()
    it('registers exactly the four commands and reloads modes from the console', function()
        local env = boot({ convars = { aeterna_guard_mode_event = 'observe' } })

        local names = {}
        for name in pairs(env.commands) do
            names[#names + 1] = name
        end
        table.sort(names)
        assert.are.same({ 'aeterna_guard_audit', 'aeterna_guard_reload', 'aeterna_guard_status', 'aeterna_guard_why' }, names)
        for _, entry in pairs(env.commands) do
            assert.is_false(entry.restricted)
        end

        assert.are.equal('observe', env.guard.mode('event'))
        natives.set_convar('aeterna_guard_mode_event', 'enforce')
        local prints = capturePrint(function()
            env.commands.aeterna_guard_reload.fn(0, {})
        end)

        assert.are.equal('enforce', env.guard.mode('event'))
        assert.are.same({ 'Guard reloaded.' }, prints)
    end)

    it('refuses a player without ACE for all three and records command', function()
        local env = boot()
        natives.stub('IsPlayerAceAllowed', function() return false end)

        local names = { 'aeterna_guard_status', 'aeterna_guard_audit', 'aeterna_guard_reload' }
        local prints = capturePrint(function()
            for i = 1, #names do
                env.commands[names[i]].fn(1, {})
            end
        end)

        assert.are.equal(0, #prints)
        local records = commandRecords()
        assert.are.equal(3, #records)
        for i = 1, #names do
            assert.are.equal('command', records[i].check)
            assert.are.equal('blocked', records[i].action)
            assert.are.equal('observe', records[i].mode)
            assert.are.equal(1, records[i].src)
            assert.are.equal(names[i], records[i].subject)
        end

        local chat = natives.emitted('client', 'chat:addMessage')
        assert.are.equal(3, #chat)
        for i = 1, #names do
            assert.are.equal(1, chat[i].target)
            assert.are.equal('You do not have permission to use this command.', chat[i].args[1].args[1])
        end
    end)

    it('lists all seven checks in observe on a clean start', function()
        local env = boot()
        local prints = capturePrint(function()
            env.commands.aeterna_guard_status.fn(0, {})
        end)
        assert.are.same({
            'command: observe, 0 in the last hour, last at -',
            'entity: observe, 0 in the last hour, last at -',
            'entity_model: observe, 0 in the last hour, last at -',
            'event: observe, 0 in the last hour, last at -',
            'explosion: observe, 0 in the last hour, last at -',
            'money: observe, 0 in the last hour, last at -',
            'watchdog: observe, 0 in the last hour, last at -',
        }, prints)
    end)

    it('shows the record count and last time for a check with records', function()
        local env = boot({ now = 5000 })
        fire({ at = 4990, check = 'event', detail = 'fresh' })

        local prints = capturePrint(function()
            env.commands.aeterna_guard_status.fn(0, {})
        end)
        assert.are.equal(7, #prints)
        assert.are.equal('event: observe, 1 in the last hour, last at 4990', prints[4])
        assert.are.equal('money: observe, 0 in the last hour, last at -', prints[6])
    end)

    it('shows enforce for the six mode checks under aeterna_guard_mode enforce', function()
        local env = boot({ convars = { aeterna_guard_mode = 'enforce' } })
        local prints = capturePrint(function()
            env.commands.aeterna_guard_status.fn(0, {})
        end)
        assert.are.same({
            'command: enforce, 0 in the last hour, last at -',
            'entity: enforce, 0 in the last hour, last at -',
            'entity_model: enforce, 0 in the last hour, last at -',
            'event: enforce, 0 in the last hour, last at -',
            'explosion: enforce, 0 in the last hour, last at -',
            'money: enforce, 0 in the last hour, last at -',
            'watchdog: observe, 0 in the last hour, last at -',
        }, prints)
    end)

    it('prints guard.audit.empty once when there are no records', function()
        local env = boot()
        local prints = capturePrint(function()
            env.commands.aeterna_guard_audit.fn(0, {})
        end)
        assert.are.same({ 'No audit records.' }, prints)
    end)

    it('prints one guard.audit.line per record, filters by check and never prints license', function()
        local env = boot()
        fire({
            at = 1000,
            check = 'event',
            action = 'blocked',
            subject = 'demo:action',
            detail = 'rate 10/10000',
            license = 'license:abc123',
        })
        fire({ at = 1001, check = 'money', action = 'recorded', subject = 'cash', detail = 'over cap' })

        local prints = capturePrint(function()
            env.commands.aeterna_guard_audit.fn(0, { '20', 'event' })
        end)
        assert.are.equal(1, #prints)
        assert.are.equal('g1 1000 event blocked 1 demo:action rate 10/10000', prints[1])
        assert.is_nil(prints[1]:find('license:abc123', 1, true))
    end)

    it('caps audit at 50 records and defaults to 20', function()
        local env = boot({ now = 5000 })
        for i = 1, 60 do
            fire({ at = 1000 + i, detail = 'd' .. i })
        end

        local prints = capturePrint(function()
            env.commands.aeterna_guard_audit.fn(0, { '999' })
        end)
        assert.are.equal(50, #prints)

        local defaults = capturePrint(function()
            env.commands.aeterna_guard_audit.fn(0, {})
        end)
        assert.are.equal(20, #defaults)
        assert.is_truthy(defaults[1]:find(' d60', 1, true))
    end)

    it('exports mode and recent', function()
        local env = boot({ convars = { aeterna_guard_mode_money = 'enforce' } })
        fire({ at = 1000, check = 'money', action = 'recorded', subject = 'cash', detail = 'over cap' })

        local exp = rawget(_G, 'exports')
        assert.are.equal('enforce', exp.aeterna_guard:mode('money'))

        local recent = exp.aeterna_guard:recent(5, 'money')
        assert.are.equal(1, #recent)
        assert.are.equal('money', recent[1].check)
        assert.are.equal('over cap', recent[1].detail)
        assert.are.equal('enforce', env.guard.mode('money'))
    end)
end)
