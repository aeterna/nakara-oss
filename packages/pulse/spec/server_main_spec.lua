-- server_main_spec.lua -- aeterna_pulse server main under the devkit harness
-- (docs/specs/aeterna_pulse.md § Events recorded, § Sources, § Exports (server), § Commands).

local natives = require('helpers.natives')
local resource = require('helpers.resource')

local HERE = debug.getinfo(1, 'S').source:match('^@(.*)/[^/]*$') or '.'
local DIR = HERE .. '/..'

local function translate(key, vars)
    local text = (Locales and Locales.en and Locales.en[key]) or key
    if type(vars) == 'table' then
        text = text:gsub('{([%w_]+)}', function(k)
            local value = vars[k]
            return value ~= nil and tostring(value) or ('{' .. k .. '}')
        end)
    end
    return text
end

-- Deterministic 64-character lowercase hex for a seed, so a test can name the expected hash.
local function hex64(seed)
    local out = seed:gsub('.', function(c)
        return string.format('%02x', c:byte())
    end)
    if #out >= 64 then return out:sub(1, 64) end
    return out .. ('0'):rep(64 - #out)
end

local function make_identity(opts)
    local licenses = opts.licenses or { [1] = 'license:one', [2] = 'license:two' }
    local identity = {}
    function identity.salt() return opts.salt or 'SALT-SHOULD-NEVER-PRINT' end
    function identity.player(src) return licenses[tonumber(src)] end
    function identity.hash(value)
        if type(value) ~= 'string' or value == '' then return nil end
        return hex64(value)
    end
    function identity.forLookup(arg)
        if arg == '1' or arg == 'license:one' then return hex64('license:one') end
        if arg == 'license:two' then return hex64('license:two') end
        return nil
    end
    if opts.forLookup then identity.forLookup = opts.forLookup end
    return identity
end

local function make_sender(opts)
    local sender = { events = {}, queued_value = opts.queued or 0, last = opts.lastSend }
    function sender.push(event) sender.events[#sender.events + 1] = event end
    function sender.queued() return sender.queued_value end
    function sender.lastSend() return sender.last end
    return sender
end

local function setup(opts)
    opts = opts or {}
    natives.reset({ resource = 'aeterna_pulse', side = 'server', now = opts.now or 1000 * 1000 })

    local logs = { debug = {}, info = {}, warn = {}, error = {} }
    local commands = {}
    local outputs = {}
    local ace = opts.ace or {}
    local fwName = opts.fwName or 'qbx'

    local core = {
        log = {
            debug = function(msg, fields) logs.debug[#logs.debug + 1] = { msg = msg, fields = fields } end,
            info = function(msg, fields) logs.info[#logs.info + 1] = { msg = msg, fields = fields } end,
            warn = function(msg, fields) logs.warn[#logs.warn + 1] = { msg = msg, fields = fields } end,
            error = function(msg, fields) logs.error[#logs.error + 1] = { msg = msg, fields = fields } end,
        },
        t = translate,
        time = { now = function() return math.floor(natives.now() / 1000) end },
        can = function(src, action)
            if tonumber(src) == 0 then return true end
            return ace[tonumber(src)] == true
        end,
        fw = {
            name = function() return fwName end,
        },
    }

    _G.AeternaCore = core
    natives.track_global('AeternaCore')

    local identity = make_identity(opts)
    _G.PulseIdentity = identity
    natives.track_global('PulseIdentity')

    local sender = make_sender(opts)
    _G.PulseSender = sender
    natives.track_global('PulseSender')

    natives.stub('print', function(...)
        local parts = {}
        for i = 1, select('#', ...) do parts[i] = tostring(select(i, ...)) end
        outputs[#outputs + 1] = table.concat(parts, ' ')
    end)
    natives.stub('RegisterCommand', function(name, fn) commands[name] = fn end)
    natives.stub('IsPlayerAceAllowed', function(src, action) return ace[tonumber(src)] == true end)

    -- The loader's skip list matches manifest entries, not files expanded from a glob, so skip the whole
    -- server glob and run only main.lua. The identity and sender lanes are stubbed above.
    local res = resource.load_resource(DIR, 'server', {
        skip = {
            ['@aeterna_core/import.lua'] = true,
            ['server/*.lua'] = true,
            ['server/identity.lua'] = true,
            ['server/main.lua'] = true,
            ['server/sender.lua'] = true,
        },
    })
    assert(loadfile(DIR .. '/server/main.lua'))()
    res.exports = natives.exports_of('aeterna_pulse')
    return {
        core = core, logs = logs, commands = commands, outputs = outputs,
        res = res, sender = sender, identity = identity,
    }
end

local function enable()
    natives.set_convar('aeterna_pulse_enabled', 'true')
end

local function of_type(events, kind)
    local found = {}
    for _, event in ipairs(events) do
        if event.type == kind then found[#found + 1] = event end
    end
    return found
end

-- The print stub keeps the table it captured, so tests clear it in place instead of replacing it.
local function clear(h)
    for i = #h.outputs, 1, -1 do h.outputs[i] = nil end
end

local function assert_no_secret(h, secret)
    for _, line in ipairs(h.outputs) do
        assert.is_nil(line:find(secret, 1, true))
    end
end

describe('aeterna_pulse server main', function()
    describe('sessions (§ Events recorded, § Sources)', function()
        it('records a join and a leave with the session length and the minimum', function()
            local h = setup()
            enable()

            natives.fire('aeterna_core:fw:playerLoaded', 1)
            assert.are.equal(1, #h.sender.events)
            local join = h.sender.events[1]
            assert.are.equal('join', join.type)
            assert.are.equal(hex64('license:one'), join.player)
            assert.are.equal(1000, join.at)
            assert.are.same({ fw = 'qbx' }, join.data)

            natives.advance(125000)
            natives.fire('aeterna_core:fw:playerUnloaded', 1)
            assert.are.equal(2, #h.sender.events)
            local leave = h.sender.events[2]
            assert.are.equal('leave', leave.type)
            assert.are.equal(join.player, leave.player)
            assert.are.equal(1125, leave.at)
            assert.are.same({ seconds = 125, minSessionSeconds = 30 }, leave.data)
        end)

        it('uses the framework name in the join data', function()
            local h = setup({ fwName = 'esx' })
            enable()

            natives.fire('aeterna_core:fw:playerLoaded', 1)

            assert.are.same({ fw = 'esx' }, h.sender.events[1].data)
        end)

        it('sends nothing for a leave without a join of the same source', function()
            local h = setup()
            enable()

            natives.fire('aeterna_core:fw:playerUnloaded', 1)

            assert.are.equal(0, #h.sender.events)
        end)

        it('records nothing for a player without a license', function()
            local h = setup({ licenses = {} })
            enable()

            natives.fire('aeterna_core:fw:playerLoaded', 1)

            assert.are.equal(0, #h.sender.events)
            assert.are.equal(1, #h.logs.debug)
        end)
    end)

    describe('first hour, Gate and Guard (§ Events recorded, § Sources)', function()
        it('records a first-hour step and finish with only the contract data', function()
            local h = setup()
            enable()

            natives.fire('aeterna_firsthour:stepDone',
                { src = 1, step = 'arrive', index = 1, total = 5, at = 900 })
            natives.fire('aeterna_firsthour:finished', { src = 1, at = 900, seconds = 600 })

            assert.are.equal(2, #h.sender.events)
            local step = h.sender.events[1]
            assert.are.equal('firsthour_step', step.type)
            assert.are.equal(hex64('license:one'), step.player)
            assert.are.equal(1000, step.at)
            assert.are.same({ step = 'arrive', index = 1, total = 5 }, step.data)
            assert.is_nil(step.data.src)

            local done = h.sender.events[2]
            assert.are.equal('firsthour_done', done.type)
            assert.are.equal(hex64('license:one'), done.player)
            assert.are.equal(1000, done.at)
            assert.are.same({ seconds = 600 }, done.data)
        end)

        it('records a Gate approval as the hash of the approved identifier, with no data', function()
            local h = setup()
            enable()

            natives.fire('aeterna_gate:approved', { identifier = 'discord:123', by = 'tickets', at = 7 })

            assert.are.equal(1, #h.sender.events)
            local event = h.sender.events[1]
            assert.are.equal('gate_approved', event.type)
            assert.are.equal(hex64('discord:123'), event.player)
            assert.are.equal(1000, event.at)
            assert.is_nil(event.data)
        end)

        it('counts Guard records per check on each flush and forwards no record content', function()
            local h = setup()
            enable()
            Config.flushSeconds = 10
            Config.guardCounts = true

            natives.fire('aeterna_guard:violation',
                { src = 1, check = 'event', mode = 'enforce', action = 'blocked', detail = 'rate 10/10000', at = 1000 })
            natives.fire('aeterna_guard:violation',
                { src = 2, check = 'event', mode = 'observe', action = 'recorded', detail = 'far 40', at = 1001 })
            natives.fire('aeterna_guard:violation',
                { src = 1, check = 'money', mode = 'enforce', action = 'blocked', detail = 'cap_call', at = 1002 })
            assert.are.equal(0, #h.sender.events)

            natives.advance(10000)
            local counts = of_type(h.sender.events, 'guard_count')
            assert.are.equal(2, #counts)
            local byCheck = {}
            for _, event in ipairs(counts) do byCheck[event.data.check] = event end
            assert.are.equal(2, byCheck.event.data.n)
            assert.are.equal(1, byCheck.money.data.n)
            for _, event in ipairs(counts) do
                assert.are.equal(1010, event.at)
                assert.is_nil(event.player)
                assert.is_nil(event.data.src)
                assert.is_nil(event.data.detail)
                assert.is_nil(event.data.mode)
            end

            natives.fire('aeterna_guard:violation',
                { src = 1, check = 'event', mode = 'observe', action = 'recorded', detail = 'rate', at = 1011 })
            natives.advance(10000)
            counts = of_type(h.sender.events, 'guard_count')
            assert.are.equal(3, #counts)
            assert.are.equal(1, counts[3].data.n)
            assert.are.equal(1020, counts[3].at)
        end)

        it('does not count Guard records when Config.guardCounts is false', function()
            local h = setup()
            enable()
            Config.flushSeconds = 10
            Config.guardCounts = false

            natives.fire('aeterna_guard:violation',
                { src = 1, check = 'event', mode = 'observe', action = 'recorded', detail = 'rate', at = 1000 })
            natives.advance(10000)

            assert.are.equal(0, #h.sender.events)
        end)

        it('records nothing while Pulse is disabled', function()
            local h = setup()

            natives.fire('aeterna_core:fw:playerLoaded', 1)
            natives.fire('aeterna_firsthour:stepDone', { src = 1, step = 'arrive', index = 1, total = 5 })
            natives.fire('aeterna_firsthour:finished', { src = 1, seconds = 600 })
            natives.fire('aeterna_gate:approved', { identifier = 'discord:123', by = 'tickets', at = 7 })
            natives.fire('aeterna_guard:violation',
                { src = 1, check = 'event', mode = 'observe', action = 'recorded', detail = 'rate', at = 1000 })
            natives.advance(60000)

            assert.are.equal(0, #h.sender.events)
        end)
    end)

    describe('exports (§ Exports (server))', function()
        it('delegates queued() and lastSend() to the sender', function()
            local h = setup({ queued = 7, lastSend = { at = 42, ok = true, code = 200 } })

            assert.are.equal(7, h.res.exports.queued())
            assert.are.same({ at = 42, ok = true, code = 200 }, h.res.exports.lastSend())
        end)
    end)

    describe('commands (§ Commands)', function()
        it('shows enabled state, queue and last send to console and ACE holders only', function()
            local h = setup({
                queued = 3,
                lastSend = { at = 1234, ok = false, code = 500 },
                ace = { [7] = true },
            })
            enable()

            h.commands['aeterna_pulse_status'](0, {})
            assert.are.equal(1, #h.outputs)
            assert.is_truthy(h.outputs[1]:find('enabled', 1, true))
            assert.is_truthy(h.outputs[1]:find('3 queued', 1, true))
            assert.is_truthy(h.outputs[1]:find('1234', 1, true))
            assert.is_truthy(h.outputs[1]:find('fail/500', 1, true))

            clear(h)
            h.commands['aeterna_pulse_status'](7, {})
            assert.are.equal(1, #h.outputs)
            assert.is_truthy(h.outputs[1]:find('enabled', 1, true))

            clear(h)
            h.commands['aeterna_pulse_status'](8, {})
            assert.are.equal(0, #h.outputs)
        end)

        it('prints the off line to the console when Pulse is disabled', function()
            local h = setup()

            h.commands['aeterna_pulse_status'](0, {})

            assert.are.same({ translate('pulse.status.off') }, h.outputs)
        end)

        it('prints the lookup hash on the console, never the salt, and refuses players', function()
            local h = setup()
            local secret = h.identity.salt()

            h.commands['aeterna_pulse_hash'](0, { 'license:one' })
            assert.are.same({ hex64('license:one') }, h.outputs)
            assert_no_secret(h, secret)

            clear(h)
            h.commands['aeterna_pulse_hash'](0, { '1' })
            assert.are.same({ hex64('license:one') }, h.outputs)
            assert_no_secret(h, secret)

            clear(h)
            h.commands['aeterna_pulse_hash'](1, { 'license:one' })
            assert.are.equal(0, #h.outputs)

            clear(h)
            h.commands['aeterna_pulse_hash'](0, {})
            assert.are.same({ translate('pulse.admin.usage') }, h.outputs)
            assert_no_secret(h, secret)

            clear(h)
            h.commands['aeterna_pulse_hash'](0, { 'not-a-player' })
            assert.are.same({ translate('pulse.admin.usage') }, h.outputs)
            assert_no_secret(h, secret)
        end)

        it('never prints the salt from the status command', function()
            local h = setup({ queued = 1, lastSend = { at = 5, ok = true, code = 200 } })
            enable()
            local secret = h.identity.salt()

            h.commands['aeterna_pulse_status'](0, {})

            assert.are.equal(1, #h.outputs)
            assert.is_nil(h.outputs[1]:find(secret, 1, true))
        end)
    end)
end)
