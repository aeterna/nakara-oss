-- lib_bypass_spec.lua -- O1 bypass and exemption wrapper in @aeterna_guard/lib/server.lua
-- (docs/specs/aeterna_guard.md § Check catalogue (O1), § Bypass (O1), § Tests 0.2 item 13).

local natives = require('helpers.natives')

local CORE = 'packages/core/import.lua'
local LIB = 'packages/guard/lib/server.lua'

local SCHEMA = {
    type = 'table',
    fields = { amount = { type = 'number', integer = true, min = 1 } },
    extra = false,
}

local function boot(opts)
    opts = opts or {}
    natives.reset({
        resource = 'demo_resource',
        side = 'server',
        convars = opts.convars or {},
        players = opts.players or { [1] = 'Alice', [2] = 'Bob' },
    })
    rawset(_G, 'AeternaCore', nil)
    rawset(_G, 'AeternaCoreLogic', nil)
    rawset(_G, 'Locales', nil)
    rawset(_G, 'AeternaGuard', nil)
    rawset(_G, 'Config', opts.config)
    assert(loadfile(CORE))()
    assert(loadfile(LIB))()
    natives.track_global('AeternaCore')
    natives.track_global('AeternaCoreLogic')
    natives.track_global('Locales')
    natives.track_global('AeternaGuard')
    natives.track_global('Config')
    return AeternaGuard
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

describe('AeternaGuard.bypassed and exempt', function()
    it('returns false for an unknown check or non-positive source', function()
        local guard = boot()
        natives.stub('IsPlayerAceAllowed', function() return true end)

        assert.is_false(guard.bypassed(1, 'unknown_check'))
        assert.is_false(guard.bypassed(0, 'event'))
        assert.is_false(guard.bypassed(-1, 'event'))

        local ok, err = guard.exempt(1, 'unknown_check', 5000, 'test')
        assert.is_false(ok)
        assert.are.equal('check', err)
    end)

    it('checks ace, then group, then exempt in order', function()
        local calls = {}
        local guard = boot()
        natives.stub('IsPlayerAceAllowed', function(_, perm)
            calls[#calls + 1] = 'ace:' .. perm
            return perm == 'aeterna.guard.bypass.event'
        end)
        natives.stub_export('aeterna_guard', 'groupBypass', function(src, check)
            calls[#calls + 1] = 'group:' .. tostring(src) .. ':' .. check
            return check == 'command'
        end)
        natives.stub_export('aeterna_guard', 'isExempt', function(src, check)
            calls[#calls + 1] = 'exempt:' .. tostring(src) .. ':' .. check
            return check == 'money'
        end)

        local ok1, via1 = guard.bypassed(1, 'event')
        assert.is_true(ok1)
        assert.are.equal('ace', via1)
        assert.are.same({ 'ace:aeterna.guard.bypass.event' }, calls)

        calls = {}
        local ok2, via2 = guard.bypassed(1, 'money')
        assert.is_true(ok2)
        assert.are.equal('exempt', via2)
        assert.are.same({
            'ace:aeterna.guard.bypass.money',
            'group:1:money',
            'exempt:1:money',
        }, calls)

        calls = {}
        local ok3, via3 = guard.bypassed(1, 'command')
        assert.is_true(ok3)
        assert.are.equal('group', via3)
        assert.are.same({ 'ace:aeterna.guard.bypass.command', 'group:1:command' }, calls)
    end)

    it('treats missing O2 export or failing groupBypass as not bypassed', function()
        local guard = boot()
        natives.stub('IsPlayerAceAllowed', function() return false end)
        natives.stub_export('aeterna_guard', 'groupBypass', function()
            error('group boom')
        end)

        assert.is_false(guard.bypassed(1, 'event'))

        local ok, err = guard.exempt(1, 'event', 5000, 'testing')
        assert.is_false(ok)
        assert.are.equal('unavailable', err)

        natives.stub_export('aeterna_guard', 'exempt', function(src, check, ms, reason)
            return true, 9999
        end)
        local ok2, exp = guard.exempt(1, 'event', 5000, 'testing')
        assert.is_true(ok2)
        assert.are.equal(9999, exp)
    end)

    it('ignores the caller resource Config.bypass.groups', function()
        local guard = boot({
            config = { bypass = { groups = { admin = { '*' }, mod = { 'event' } } } },
        })
        natives.stub('IsPlayerAceAllowed', function() return false end)
        natives.stub_export('aeterna_core', 'fw_group', function() return 'admin' end)

        assert.is_false(guard.bypassed(1, 'event'))
    end)
end)

describe('guard.event bypass', function()
    it('does not look up bypass when checks 4-5 pass', function()
        local lookups = 0
        local guard = boot({ convars = { aeterna_guard_mode_event = 'enforce' } })
        natives.stub('IsPlayerAceAllowed', function(_, perm)
            if perm:sub(1, 21) == 'aeterna.guard.bypass.' then
                lookups = lookups + 1
            end
            return false
        end)

        local ran = 0
        guard.event('demo:pass', SCHEMA, { rate = { max = 2, windowMs = 10000 } }, function()
            ran = ran + 1
        end)
        natives.fire_net('demo:pass', 1, { amount = 5 })

        assert.are.equal(1, ran)
        assert.are.equal(0, lookups)
    end)

    it('skips rate limit on enforce and records bypassed via <x> without dropping', function()
        local guard = boot({
            convars = { aeterna_guard_mode_event = 'enforce', aeterna_guard_drop = 'true' },
        })
        natives.stub('IsPlayerAceAllowed', function() return false end)
        natives.stub_export('aeterna_guard', 'groupBypass', function(_, check) return check == 'event' end)

        local ran = 0
        guard.event('demo:rate', SCHEMA, { rate = { max = 1, windowMs = 10000 }, drop = true }, function()
            ran = ran + 1
        end)
        natives.fire_net('demo:rate', 1, { amount = 1 })
        natives.fire_net('demo:rate', 1, { amount = 2 })

        assert.are.equal(2, ran)
        assert.are.equal(0, #natives.emitted('local', 'DropPlayer'))
        local record = lastRecord()
        assert.are.equal('bypassed', record.action)
        assert.are.equal('rate 1/10000 via group', record.detail)
    end)

    it('never bypasses bad source, schema failure or opts.ace', function()
        local guard = boot({
            convars = { aeterna_guard_mode_event = 'enforce' },
        })
        natives.stub('IsPlayerAceAllowed', function(_, perm)
            return perm:sub(1, 21) == 'aeterna.guard.bypass.'
        end)
        natives.stub_export('aeterna_guard', 'groupBypass', function() return true end)
        natives.stub_export('aeterna_guard', 'isExempt', function() return true end)

        local ran = 0
        guard.event('demo:strict', SCHEMA, { ace = 'aeterna.demo.use' }, function()
            ran = ran + 1
        end)

        natives.fire_net('demo:strict', 999, { amount = 1 })
        assert.are.equal('blocked', lastRecord().action)

        natives.fire_net('demo:strict', 1, { amount = 'bad' })
        assert.are.equal('blocked', lastRecord().action)

        natives.fire_net('demo:strict', 1, { amount = 1 })
        assert.are.equal('blocked', lastRecord().action)
        assert.are.equal('ace aeterna.demo.use', lastRecord().detail)
        assert.are.equal(0, ran)
    end)
end)

describe('guard.command bypass', function()
    it('bypasses command rate limit but never command tier', function()
        local guard = boot({ convars = { aeterna_guard_mode_command = 'enforce' } })
        local commands = {}
        natives.stub('RegisterCommand', function(name, fn) commands[name] = fn end)
        natives.stub_export('aeterna_guard', 'isExempt', function(_, check) return check == 'command' end)

        local ran = 0
        guard.command('demo_cmd', 'admin', function() ran = ran + 1 end, { rate = { max = 1, windowMs = 10000 } })

        natives.stub('IsPlayerAceAllowed', function() return false end)
        commands.demo_cmd(1, {})
        assert.are.equal(0, ran)
        assert.are.equal('blocked', lastRecord().action)

        natives.stub('IsPlayerAceAllowed', function(_, perm)
            return perm == 'aeterna.guard.admin'
        end)
        commands.demo_cmd(1, {})
        commands.demo_cmd(1, {})
        assert.are.equal(2, ran)
        assert.are.equal('bypassed', lastRecord().action)
        assert.are.equal('rate 1/10000 via exempt', lastRecord().detail)
    end)
end)
