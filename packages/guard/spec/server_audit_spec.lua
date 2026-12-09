-- server_audit_spec.lua -- the Guard audit ring buffer, folding, logging, violation event and KVP
-- (docs/specs/aeterna_guard.md § Audit → § Record format, § Reading the audit, § Storage).

local natives = require('helpers.natives')

local CORE = 'packages/core/import.lua'
local AUDIT = 'packages/guard/server/audit.lua'
local KVP_KEY = 'aeterna_guard:audit:v1'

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
    -- Specs run in one Lua state: start every test with a fresh core and audit.
    -- busted gives each spec file its own environment table, so plain assignments stay local to it;
    -- the loadfile() scripts read the real _G, so write (and clear) the globals there.
    rawset(_G, 'AeternaCore', nil)
    rawset(_G, 'AeternaCoreLogic', nil)
    rawset(_G, 'Locales', nil)
    rawset(_G, 'AeternaGuard', opts.guard)
    rawset(_G, 'GuardAudit', nil)
    assert(loadfile(CORE))()
    local clock = { seconds = opts.now or 0 }
    AeternaCore.time.now = function() return clock.seconds end
    local logs = { debug = {}, info = {}, warn = {}, error = {} }
    AeternaCore.log.debug = function(message, fields) logs.debug[#logs.debug + 1] = { message = message, fields = fields } end
    AeternaCore.log.info = function(message, fields) logs.info[#logs.info + 1] = { message = message, fields = fields } end
    AeternaCore.log.warn = function(message, fields) logs.warn[#logs.warn + 1] = { message = message, fields = fields } end
    AeternaCore.log.error = function(message, fields) logs.error[#logs.error + 1] = { message = message, fields = fields } end
    assert(loadfile(AUDIT))()
    natives.track_global('AeternaCore')
    natives.track_global('AeternaCoreLogic')
    natives.track_global('Locales')
    natives.track_global('AeternaGuard')
    natives.track_global('GuardAudit')
    return { audit = GuardAudit, logs = logs, clock = clock }
end

local function fire(overrides)
    local record = {
        at = 1000,
        check = 'event',
        mode = 'observe',
        action = 'recorded',
        src = 1,
        name = 'Alice',
        resource = 'demo_resource',
        subject = 'demo:action',
        detail = 'rate 10/10000',
    }
    for key, value in pairs(overrides or {}) do
        record[key] = value
    end
    natives.fire('aeterna_guard:record', record)
    return record
end

local function violations()
    return natives.emitted('local', 'aeterna_guard:violation')
end

describe('GuardAudit record ids', function()
    it('gives every new record a unique g+base36 id no longer than 16 chars', function()
        local env = boot()
        fire({ at = 1000, detail = 'one' })
        fire({ at = 1001, detail = 'two' })

        local list = env.audit.list(10)

        assert.are.equal(2, #list)
        for _, record in ipairs(list) do
            assert.is_truthy(record.id:match('^g[0-9a-z]+$'))
            assert.is_true(#record.id <= 16)
        end
        assert.is_true(list[1].id ~= list[2].id)
    end)
end)

describe('GuardAudit ring buffer', function()
    it('clamps aeterna_guard_audit_keep to 50..5000', function()
        local low = boot({ convars = { aeterna_guard_audit_keep = '10' }, now = 2000 })
        for i = 1, 60 do
            fire({ at = 1000 + i, detail = 'low' .. i })
        end
        assert.are.equal(50, low.audit.summary().event.lastHour)

        local high = boot({ convars = { aeterna_guard_audit_keep = '99999' }, now = 2000 })
        for i = 1, 5001 do
            fire({ at = 1000, detail = 'high' .. i })
        end
        assert.are.equal(5000, high.audit.summary().event.lastHour)
    end)
end)

describe('GuardAudit folding', function()
    it('folds an identical record within 10 s and starts a new one after 10 s', function()
        local env = boot()

        fire({ at = 1000, detail = 'same' })
        fire({ at = 1005, detail = 'same' })
        local list = env.audit.list(10)
        assert.are.equal(1, #list)
        assert.are.equal(2, list[1].count)
        assert.are.equal(1, #violations())

        fire({ at = 1010, detail = 'same' })
        fire({ at = 1011, detail = 'same' })

        list = env.audit.list(10)
        assert.are.equal(2, #list)
        assert.are.equal(3, list[2].count)
        assert.is_nil(list[1].count)
        assert.are.equal(2, #violations())
    end)

    it('does not fold a record with a different src, subject or detail', function()
        local env = boot()

        fire({ at = 1000, detail = 'same' })
        fire({ at = 1001, src = 2, detail = 'same' })
        fire({ at = 1002, subject = 'demo:other', detail = 'same' })
        fire({ at = 1003, detail = 'other' })

        assert.are.equal(4, #env.audit.list(10))
    end)
end)

describe('GuardAudit logging and violation', function()
    it('logs blocked and dropped at warn and recorded and bypassed at info', function()
        local env = boot()

        fire({ at = 1000, action = 'recorded', detail = 'recorded' })
        fire({ at = 1001, action = 'bypassed', detail = 'rate 10/10000 via ace' })
        fire({ at = 1002, action = 'blocked', detail = 'blocked' })
        fire({ at = 1003, action = 'dropped', detail = 'dropped' })

        assert.are.equal(2, #env.logs.info)
        assert.are.equal(2, #env.logs.warn)
        assert.are.equal(0, #env.logs.error)
    end)

    it('fires aeterna_guard:violation with the contract fields and no payload', function()
        local env = boot()
        fire({
            at = 1000,
            check = 'event',
            mode = 'enforce',
            action = 'blocked',
            detail = 'rate 10/10000',
            subject = 'demo:action',
            name = 'Alice',
            license = 'license:abc',
            resource = 'demo_resource',
            payload = { amount = 5 },
            coords = { x = 1.0, y = 2.0, z = 3.0 },
        })

        local emitted = violations()
        assert.are.equal(1, #emitted)
        local payload = emitted[1].args[1]
        assert.are.equal(1, payload.src)
        assert.are.equal('event', payload.check)
        assert.are.equal('enforce', payload.mode)
        assert.are.equal('blocked', payload.action)
        assert.are.equal('rate 10/10000', payload.detail)
        assert.are.equal(1000, payload.at)

        local keys = {}
        for key in pairs(payload) do
            keys[#keys + 1] = key
        end
        table.sort(keys)
        assert.are.same({ 'action', 'at', 'check', 'detail', 'mode', 'src' }, keys)
        assert.is_nil(payload.payload)
        assert.is_nil(payload.coords)
        assert.is_nil(payload.subject)
        assert.is_nil(payload.license)
        assert.is_nil(payload.name)
        assert.is_nil(payload.resource)
        assert.are.equal(1, #env.audit.list(10))
    end)
end)

describe('GuardAudit persistence', function()
    it('writes the newest 200 records on resource stop and loads them back', function()
        local env = boot({ now = 2000 })
        for i = 1, 205 do
            fire({ at = 1000 + i, detail = 'd' .. i })
        end
        local newest = env.audit.list(1)[1]

        natives.fire('onResourceStop', 'aeterna_guard')
        local raw = natives.get_kvp(KVP_KEY)
        assert.is_string(raw)

        local restored = boot({ now = 2000, kvp = { [KVP_KEY] = raw } })
        assert.are.equal(200, restored.audit.summary().event.lastHour)
        local list = restored.audit.list(1)
        assert.are.equal(newest.id, list[1].id)
        assert.are.equal(newest.detail, list[1].detail)
    end)

    it('saves every 60 seconds', function()
        local env = boot({ now = 2000 })
        fire({ at = 2000, detail = 'tick' })
        assert.is_nil(natives.get_kvp(KVP_KEY))

        natives.advance(60000)

        local raw = natives.get_kvp(KVP_KEY)
        assert.is_string(raw)
        assert.are.equal(1, #env.audit.list(10))
    end)
end)

describe('GuardAudit.list and GuardAudit.summary', function()
    it('lists newest first, filters by check, caps n and returns copies', function()
        local env = boot()
        fire({ at = 1000, check = 'event', detail = 'a' })
        fire({ at = 1001, check = 'money', detail = 'b' })
        fire({ at = 1002, check = 'event', detail = 'c' })

        local all = env.audit.list()
        assert.are.equal(3, #all)
        assert.are.same({ 'c', 'b', 'a' }, { all[1].detail, all[2].detail, all[3].detail })

        local events = env.audit.list(10, 'event')
        assert.are.equal(2, #events)
        assert.are.same({ 'c', 'a' }, { events[1].detail, events[2].detail })

        all[1].detail = 'changed'
        assert.are.equal('c', env.audit.list(1)[1].detail)

        local many = boot()
        for i = 1, 60 do
            fire({ at = 1000 + i, detail = 'x' .. i })
        end
        assert.are.equal(20, #many.audit.list())
        assert.are.equal(50, #many.audit.list(100))
    end)

    it('summarizes per check with the current mode, last hour and last time', function()
        local guard = {
            mode = function(check)
                if check == 'event' then
                    return 'enforce'
                end
                return 'observe'
            end,
        }
        local env = boot({ now = 5000, guard = guard })

        fire({ at = 4990, check = 'event', detail = 'fresh' })
        fire({ at = 1000, check = 'event', detail = 'old' })
        fire({ at = 4995, check = 'money', detail = 'money' })

        local summary = env.audit.summary()
        assert.are.equal('enforce', summary.event.mode)
        assert.are.equal(1, summary.event.lastHour)
        assert.are.equal(4990, summary.event.lastAt)
        assert.are.equal('observe', summary.money.mode)
        assert.are.equal(1, summary.money.lastHour)
        assert.are.equal(4995, summary.money.lastAt)
        assert.is_nil(summary.watchdog)
    end)
end)

describe('GuardAudit record intake', function()
    it('drops an intake payload that is not a valid record', function()
        local env = boot()

        natives.fire('aeterna_guard:record', nil)
        natives.fire('aeterna_guard:record', 'not a record')
        natives.fire('aeterna_guard:record', { check = 'event', mode = 'nope', action = 'recorded', at = 1000 })

        fire({ at = 1000, detail = 'valid' })

        local list = env.audit.list(10)
        assert.are.equal(1, #list)
        assert.are.equal('valid', list[1].detail)
        assert.are.equal(1, #violations())
    end)
end)
