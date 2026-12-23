-- server_unconnected_spec.lua -- on a real FXServer b177/b180 the player-id natives throw for an id that is
-- not a connected player. An audit record must still be written for the console, the self-test fake source
-- 2147483646 and the fake sender 'test' (docs/specs/aeterna_guard.md § Audit).

local natives = require('helpers.natives')

local CORE = 'packages/core/import.lua'
local CONFIG = 'packages/guard/config.lua'
local LIB = 'packages/guard/lib/server.lua'
local LIMITS = 'packages/guard/server/limits.lua'

local CONNECTED = { [1] = 'Alice' }

local function connected(id)
    local numeric = tonumber(id)
    return numeric ~= nil and CONNECTED[numeric] ~= nil
end

local function boot(opts)
    opts = opts or {}
    natives.reset({
        resource = 'aeterna_guard',
        side = 'server',
        convars = opts.convars or {},
        players = CONNECTED,
        kvp = {},
        now = 0,
    })
    -- Specs run in one Lua state: start every test with fresh package globals.
    rawset(_G, 'AeternaCore', nil)
    rawset(_G, 'AeternaCoreLogic', nil)
    rawset(_G, 'Locales', nil)
    rawset(_G, 'AeternaGuard', nil)
    rawset(_G, 'GuardAudit', nil)
    rawset(_G, 'GuardLimits', nil)
    rawset(_G, 'Config', nil)
    assert(loadfile(CORE))()
    assert(loadfile(CONFIG))()
    assert(loadfile(LIB))()
    assert(loadfile(LIMITS))()

    -- The measured b177/b180 behaviour: these natives raise for an id that is not a connected player.
    -- They answer only for the one connected player, so a lookup Guard treats as safe without a pcall
    -- makes the spec fail exactly as the live server did.
    natives.stub('GetPlayerName', function(id)
        if not connected(id) then
            error('Expected an numeric client id as a argument.')
        end
        return CONNECTED[tonumber(id)]
    end)
    natives.stub('IsPlayerAceAllowed', function(id)
        if not connected(id) then
            error('Expected an numeric client id as a argument.')
        end
        return true
    end)

    natives.track_global('AeternaCore')
    natives.track_global('AeternaCoreLogic')
    natives.track_global('Locales')
    natives.track_global('AeternaGuard')
    natives.track_global('GuardAudit')
    natives.track_global('GuardLimits')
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

local SCHEMA = {
    type = 'table',
    fields = { amount = { type = 'number', integer = true } },
    extra = false,
}

describe('AeternaGuard audit with unconnected sources', function()
    it('writes a console record without a name and without throwing', function()
        local guard = boot()

        assert.has_no.errors(function()
            guard.audit('owner_check', 0, 'console')
        end)

        local record = lastRecord()
        assert.are.equal(0, record.src)
        assert.are.equal('', record.name)
        assert.are.equal('console', record.detail)
    end)

    it('writes a record for an unconnected numeric source without a name', function()
        local guard = boot()

        assert.has_no.errors(function()
            guard.audit('owner_check', 2147483646, 'fake')
        end)

        local record = lastRecord()
        assert.are.equal(2147483646, record.src)
        assert.are.equal('', record.name)
        assert.are.equal('fake', record.detail)
    end)

    it('writes a non-numeric source as source 0 without throwing', function()
        local guard = boot()

        assert.has_no.errors(function()
            guard.audit('owner_check', 'test', 'fake')
        end)

        local record = lastRecord()
        assert.are.equal(0, record.src)
        assert.are.equal('', record.name)
    end)
end)

describe('guarded event with an unconnected self-test source', function()
    it('records a schema failure without throwing', function()
        local guard = boot()
        local seen = {}
        local wrapper = guard._selftestEvent('aeterna_guard:st:unconnected', SCHEMA, {}, function(_, payload)
            seen[#seen + 1] = payload
        end, { src = 2147483646, mode = 'enforce' })

        assert.has_no.errors(function()
            wrapper({ amount = 'many' })
        end)

        assert.are.equal(0, #seen)
        local record = lastRecord()
        assert.are.equal('event', record.check)
        assert.are.equal('blocked', record.action)
        assert.are.equal(2147483646, record.src)
        assert.are.equal('', record.name)
        assert.is_truthy(record.detail:find('amount: type', 1, true))
    end)
end)

describe('GuardLimits with the self-test fake sender', function()
    it('records an over-limit explosion from "test" without throwing', function()
        boot()
        Config.explosion.perPlayer = { max = 1, windowMs = 10000 }

        assert.has_no.errors(function()
            GuardLimits.feedExplosion('test', { explosionType = 0 })
            GuardLimits.feedExplosion('test', { explosionType = 0 })
        end)

        local record = lastRecord()
        assert.are.equal('explosion', record.check)
        assert.are.equal(0, record.src)
        assert.are.equal('', record.name)
    end)
end)
