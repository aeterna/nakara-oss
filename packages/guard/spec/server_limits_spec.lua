-- server_limits_spec.lua -- aeterna_guard world limits and integrity watchdog
-- (docs/specs/aeterna_guard.md § Explosion and entity limits, § Integrity watchdog).

local natives = require('helpers.natives')

local CORE = 'packages/core/import.lua'
local CONFIG = 'packages/guard/config.lua'
local LIB = 'packages/guard/lib/server.lua'
local LIMITS = 'packages/guard/server/limits.lua'
local WATCHDOG = 'packages/guard/server/watchdog.lua'

local function boot(opts)
    opts = opts or {}
    natives.reset({
        resource = 'aeterna_guard',
        side = 'server',
        convars = opts.convars or {},
        players = opts.players or { [1] = 'Alice', [2] = 'Bob', [3] = 'Carol' },
        kvp = opts.kvp,
    })
    -- Specs run in one Lua state: start every test with the package's globals cleared.
    AeternaCore = nil
    AeternaCoreLogic = nil
    Locales = nil
    AeternaGuard = nil
    Config = nil
    GuardLimits = nil
    GuardWatchdog = nil
    if opts.getConvar then
        natives.stub('GetConvar', opts.getConvar)
    end
    assert(loadfile(CORE))()
    if opts.warn then
        AeternaCore.log.warn = function(message, fields)
            opts.warn(message, fields)
        end
    end
    assert(loadfile(CONFIG))()
    assert(loadfile(LIB))()
    assert(loadfile(LIMITS))()
    assert(loadfile(WATCHDOG))()
    natives.track_global('AeternaCore')
    natives.track_global('AeternaCoreLogic')
    natives.track_global('Locales')
    natives.track_global('AeternaGuard')
    natives.track_global('Config')
    natives.track_global('GuardLimits')
    natives.track_global('GuardWatchdog')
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

local function trackCancel()
    local calls = 0
    natives.stub('CancelEvent', function()
        calls = calls + 1
    end)
    return function()
        return calls
    end
end

local function fireDrop(src)
    natives.stub('source', src)
    natives.fire('playerDropped')
    natives.stub('source', nil)
end

local function stubEntityOwner(owner)
    natives.stub('NetworkGetEntityOwner', function()
        return owner
    end)
    natives.stub('GetEntityModel', function()
        return 1234
    end)
end

local function stubMetadata(map)
    natives.stub('GetNumResourceMetadata', function(name, key)
        local entry = map[name] and map[name][key]
        return entry and #entry or 0
    end)
    natives.stub('GetResourceMetadata', function(name, key, index)
        local entry = map[name] and map[name][key]
        return entry and entry[index + 1] or nil
    end)
end

local function stubState(map)
    natives.stub('GetResourceState', function(name)
        return map[name] or 'stopped'
    end)
end

--------------------------------------------------------------------------------
-- Explosion limits
--------------------------------------------------------------------------------

describe('GuardLimits explosions', function()
    it('records the 6th explosion in the window in observe and never cancels', function()
        boot()
        local cancels = trackCancel()

        for _ = 1, 6 do
            natives.fire('explosionEvent', 1, { explosionType = 0 })
        end

        local list = records()
        assert.are.equal(1, #list)
        assert.are.equal('explosion', list[1].check)
        assert.are.equal('recorded', list[1].action)
        assert.are.equal('observe', list[1].mode)
        assert.are.equal(1, list[1].src)
        assert.are.equal('0', list[1].subject)
        assert.is_truthy(list[1].detail:find('count 6', 1, true))
        assert.are.equal(0, cancels())
    end)

    it('records and cancels the 6th explosion in enforce', function()
        boot({ convars = { aeterna_guard_mode_explosion = 'enforce' } })
        local cancels = trackCancel()

        for _ = 1, 6 do
            natives.fire('explosionEvent', 2, { explosionType = 0 })
        end

        local list = records()
        assert.are.equal(1, #list)
        assert.are.equal('explosion', list[1].check)
        assert.are.equal('blocked', list[1].action)
        assert.are.equal('enforce', list[1].mode)
        assert.are.equal(2, list[1].src)
        assert.are.equal('0', list[1].subject)
        assert.is_truthy(list[1].detail:find('count 6', 1, true))
        assert.are.equal(1, cancels())
    end)

    it('records a blocked explosion type in observe without cancelling', function()
        boot()
        Config.explosion.perPlayer = { max = 100, windowMs = 10000 }
        Config.explosion.blockTypes = { 7 }
        local cancels = trackCancel()

        natives.fire('explosionEvent', 1, { explosionType = 7 })

        local record = lastRecord()
        assert.are.equal('explosion', record.check)
        assert.are.equal('recorded', record.action)
        assert.are.equal('observe', record.mode)
        assert.are.equal('7', record.subject)
        assert.is_truthy(record.detail:find('count 1', 1, true))
        assert.are.equal(0, cancels())
    end)

    it('records and cancels a blocked explosion type in enforce', function()
        boot({ convars = { aeterna_guard_mode_explosion = 'enforce' } })
        Config.explosion.perPlayer = { max = 100, windowMs = 10000 }
        Config.explosion.blockTypes = { 7 }
        local cancels = trackCancel()

        natives.fire('explosionEvent', 1, { explosionType = 7 })

        local record = lastRecord()
        assert.are.equal('explosion', record.check)
        assert.are.equal('blocked', record.action)
        assert.are.equal('enforce', record.mode)
        assert.are.equal('7', record.subject)
        assert.are.equal(1, cancels())
    end)

    it('reports recorded/cancel for fake senders through feedExplosion', function()
        boot({ convars = { aeterna_guard_mode_explosion = 'enforce' } })
        Config.explosion.perPlayer = { max = 1, windowMs = 10000 }

        local first = GuardLimits.feedExplosion('test', { explosionType = 0 })
        local second = GuardLimits.feedExplosion('test', { explosionType = 0 })

        assert.is_false(first.recorded)
        assert.is_false(first.cancel)
        assert.is_true(second.recorded)
        assert.is_true(second.cancel)
        assert.are.equal('explosion', lastRecord().check)
    end)

    it('never counts server-side explosions', function()
        boot()
        Config.explosion.blockTypes = { 9 }
        local cancels = trackCancel()

        for _ = 1, 10 do
            natives.fire('explosionEvent', 0, { explosionType = 9 })
        end
        natives.fire('explosionEvent', -1, { explosionType = 9 })

        assert.are.equal(0, #records())
        assert.are.equal(0, cancels())
    end)
end)

--------------------------------------------------------------------------------
-- Entity limits
--------------------------------------------------------------------------------

describe('GuardLimits entities', function()
    it('never counts an entity with no player owner', function()
        boot()
        Config.entity.perPlayer = { max = 1, windowMs = 10000 }
        local cancels = trackCancel()

        stubEntityOwner(0)
        for _ = 1, 5 do
            natives.fire('entityCreating', 77)
        end
        stubEntityOwner(-1)
        for _ = 1, 5 do
            natives.fire('entityCreating', 78)
        end

        assert.is_false(GuardLimits.feedEntity(0, 1234).recorded)
        assert.is_false(GuardLimits.feedEntity(-1, 1234).recorded)
        assert.is_false(GuardLimits.feedEntity(nil, 1234).recorded)
        assert.are.equal(0, #records())
        assert.are.equal(0, cancels())
    end)

    it('records the entity over the cap in observe without cancelling', function()
        boot()
        Config.entity.perPlayer = { max = 2, windowMs = 10000 }
        local cancels = trackCancel()
        stubEntityOwner(1)

        for _ = 1, 3 do
            natives.fire('entityCreating', 500)
        end

        local list = records()
        assert.are.equal(1, #list)
        assert.are.equal('entity', list[1].check)
        assert.are.equal('recorded', list[1].action)
        assert.are.equal('observe', list[1].mode)
        assert.are.equal(1, list[1].src)
        assert.are.equal('1234', list[1].subject)
        assert.is_truthy(list[1].detail:find('count 3', 1, true))
        assert.are.equal(0, cancels())
    end)

    it('records and cancels the entity over the cap in enforce', function()
        boot({ convars = { aeterna_guard_mode_entity = 'enforce' } })
        Config.entity.perPlayer = { max = 2, windowMs = 10000 }
        local cancels = trackCancel()
        stubEntityOwner(1)

        for _ = 1, 3 do
            natives.fire('entityCreating', 500)
        end

        local list = records()
        assert.are.equal(1, #list)
        assert.are.equal('entity', list[1].check)
        assert.are.equal('blocked', list[1].action)
        assert.are.equal('enforce', list[1].mode)
        assert.are.equal(1, list[1].src)
        assert.are.equal('1234', list[1].subject)
        assert.are.equal(1, cancels())
    end)

    it('clears the explosion and entity counters on playerDropped', function()
        boot()
        Config.explosion.perPlayer = { max = 2, windowMs = 10000 }
        Config.entity.perPlayer = { max = 2, windowMs = 10000 }

        for _ = 1, 2 do
            GuardLimits.feedExplosion(1, { explosionType = 0 })
            GuardLimits.feedEntity(1, 1234)
        end

        fireDrop(1)

        for _ = 1, 2 do
            assert.is_false(GuardLimits.feedExplosion(1, { explosionType = 0 }).recorded)
            assert.is_false(GuardLimits.feedEntity(1, 1234).recorded)
        end
        assert.are.equal(0, #records())
    end)
end)

--------------------------------------------------------------------------------
-- Entity model allowlist (O4) and bypass
--------------------------------------------------------------------------------

local function stubBypass(fn)
    AeternaGuard.bypassed = fn
end

local function spyAudit()
    local calls = {}
    local orig = AeternaGuard.audit
    AeternaGuard.audit = function(check, src, detail, opts)
        calls[#calls + 1] = { check = check, src = src, detail = detail, opts = opts }
        return orig(check, src, detail, opts)
    end
    return calls
end

describe('GuardLimits entity models', function()
    it('records nothing when models is empty and unlisted is count', function()
        boot({ convars = { aeterna_guard_mode_entity_model = 'enforce' } })
        Config.entity.perPlayer = { max = 10, windowMs = 10000 }
        Config.entity.models = {}
        Config.entity.unlisted = 'count'
        local cancels = trackCancel()
        stubEntityOwner(1)

        for _ = 1, 3 do
            natives.fire('entityCreating', 500)
        end

        assert.are.equal(0, #records())
        assert.are.equal(0, cancels())
    end)

    it('enforces per-model sliding windows and hashes model names once', function()
        boot({ convars = { aeterna_guard_mode_entity_model = 'enforce' } })
        local hashCalls = 0
        natives.stub('GetHashKey', function(name)
            hashCalls = hashCalls + 1
            return 'hash:' .. tostring(name)
        end)
        Config.entity.perPlayer = { max = 100, windowMs = 10000 }
        Config.entity.models = {
            adder = { max = 2, windowMs = 5000 },
            [5678] = { max = 1, windowMs = 5000 },
        }
        local cancels = trackCancel()

        local adderHash = 'hash:adder'
        assert.is_false(GuardLimits.feedEntity(1, adderHash).recorded)
        assert.is_false(GuardLimits.feedEntity(1, adderHash).recorded)
        local over = GuardLimits.feedEntity(1, adderHash)
        assert.is_true(over.recorded)
        assert.is_true(over.cancel)
        assert.are.equal(1, hashCalls)

        -- Other player has an independent window.
        assert.is_false(GuardLimits.feedEntity(2, adderHash).recorded)

        -- Numeric hash key works as well.
        assert.is_false(GuardLimits.feedEntity(1, 5678).recorded)
        local numOver = GuardLimits.feedEntity(1, 5678)
        assert.is_true(numOver.recorded)
        assert.is_true(numOver.cancel)

        local list = records()
        assert.are.equal(2, #list)
        assert.are.equal('entity_model', list[1].check)
        assert.are.equal(adderHash, list[1].subject)
        assert.are.equal('count 3/2', list[1].detail)
        assert.are.equal('blocked', list[1].action)
        assert.are.equal('5678', list[2].subject)
        assert.are.equal('count 2/1', list[2].detail)

        -- Advancing past windowMs expires old entries.
        natives.advance(5001)
        assert.is_false(GuardLimits.feedEntity(1, adderHash).recorded)
        assert.are.equal(0, cancels())
    end)

    it('records and cancels false models according to entity_model mode', function()
        boot()
        Config.entity.perPlayer = { max = 100, windowMs = 10000 }
        Config.entity.models = { rhino = false }
        local cancels = trackCancel()

        natives.stub('NetworkGetEntityOwner', function() return 1 end)
        natives.stub('GetEntityModel', function() return GetHashKey('rhino') end)

        natives.fire('entityCreating', 100)
        local rec = lastRecord()
        assert.are.equal('entity_model', rec.check)
        assert.are.equal('recorded', rec.action)
        assert.are.equal('not allowed', rec.detail)
        assert.are.equal(tostring(GetHashKey('rhino')), rec.subject)
        assert.are.equal(0, cancels())

        boot({ convars = { aeterna_guard_mode_entity_model = 'enforce' } })
        Config.entity.perPlayer = { max = 100, windowMs = 10000 }
        Config.entity.models = { rhino = false }
        cancels = trackCancel()
        natives.stub('NetworkGetEntityOwner', function() return 1 end)
        natives.stub('GetEntityModel', function() return GetHashKey('rhino') end)

        natives.fire('entityCreating', 100)
        rec = lastRecord()
        assert.are.equal('entity_model', rec.check)
        assert.are.equal('blocked', rec.action)
        assert.are.equal('not allowed', rec.detail)
        assert.are.equal(1, cancels())
    end)

    it('records unlisted models when Config.entity.unlisted is record', function()
        boot({ convars = { aeterna_guard_mode_entity_model = 'enforce' } })
        Config.entity.perPlayer = { max = 100, windowMs = 10000 }
        Config.entity.models = { adder = { max = 2, windowMs = 10000 } }
        Config.entity.unlisted = 'record'

        assert.is_false(GuardLimits.feedEntity(1, GetHashKey('adder')).recorded)
        local res = GuardLimits.feedEntity(1, 9999)
        assert.is_true(res.recorded)
        assert.is_true(res.cancel)
        local rec = lastRecord()
        assert.are.equal('entity_model', rec.check)
        assert.are.equal('9999', rec.subject)
        assert.are.equal('unlisted', rec.detail)
    end)

    it('ignores server-owned entities and clears model windows on playerDropped', function()
        boot({ convars = { aeterna_guard_mode_entity_model = 'enforce' } })
        Config.entity.perPlayer = { max = 100, windowMs = 10000 }
        Config.entity.models = { rhino = false, adder = { max = 1, windowMs = 10000 } }
        Config.entity.unlisted = 'record'

        assert.is_false(GuardLimits.feedEntity(0, GetHashKey('rhino')).recorded)
        assert.is_false(GuardLimits.feedEntity(-1, 9999).recorded)
        assert.is_false(GuardLimits.feedEntity(nil, 9999).recorded)

        assert.is_false(GuardLimits.feedEntity(1, GetHashKey('adder')).recorded)
        fireDrop(1)
        assert.is_false(GuardLimits.feedEntity(1, GetHashKey('adder')).recorded)
        assert.are.equal(0, #records())
    end)

    it('runs per-player entity limit first and independently of entity_model', function()
        boot({
            convars = {
                aeterna_guard_mode_entity = 'observe',
                aeterna_guard_mode_entity_model = 'enforce',
            },
        })
        Config.entity.perPlayer = { max = 1, windowMs = 10000 }
        Config.entity.models = { rhino = false }

        local first = GuardLimits.feedEntity(1, GetHashKey('rhino'))
        assert.is_true(first.recorded)
        assert.is_true(first.cancel)

        local second = GuardLimits.feedEntity(1, GetHashKey('rhino'))
        assert.is_true(second.recorded)
        assert.is_true(second.cancel)

        local list = records()
        assert.are.equal(3, #list)
        assert.are.equal('entity_model', list[1].check)
        assert.are.equal('entity', list[2].check)
        assert.are.equal('count 2/1', list[2].detail)
        assert.are.equal('entity_model', list[3].check)
        assert.are.equal('not allowed', list[3].detail)
    end)

    it('bypasses failed explosion, entity and entity_model checks without looking up on pass', function()
        boot({
            convars = {
                aeterna_guard_mode_explosion = 'enforce',
                aeterna_guard_mode_entity = 'enforce',
                aeterna_guard_mode_entity_model = 'enforce',
            },
        })
        Config.explosion.perPlayer = { max = 1, windowMs = 10000 }
        Config.entity.perPlayer = { max = 1, windowMs = 10000 }
        Config.entity.models = { rhino = false }

        local bypassCalls = {}
        stubBypass(function(src, check)
            bypassCalls[#bypassCalls + 1] = { src = src, check = check }
            if check == 'explosion' then return true, 'ace' end
            if check == 'entity' then return true, 'group' end
            if check == 'entity_model' then return true, 'exempt' end
            return false
        end)
        local auditCalls = spyAudit()

        -- Passing calls must not invoke AeternaGuard.bypassed.
        assert.is_false(GuardLimits.feedExplosion(1, { explosionType = 0 }).recorded)
        assert.is_false(GuardLimits.feedEntity(1, 1234).recorded)
        assert.are.equal(0, #bypassCalls)

        -- Failing calls invoke bypass, record action 'bypassed' with 'via <via>', and do not cancel.
        local exp = GuardLimits.feedExplosion(1, { explosionType = 0 })
        assert.is_true(exp.recorded)
        assert.is_false(exp.cancel)

        local ent = GuardLimits.feedEntity(1, GetHashKey('rhino'))
        assert.is_true(ent.recorded)
        assert.is_false(ent.cancel)

        assert.are.equal(3, #bypassCalls)
        assert.are.equal('explosion', auditCalls[1].check)
        assert.are.equal('bypassed', auditCalls[1].opts.action)
        assert.are.equal('count 2/1 via ace', auditCalls[1].detail)

        assert.are.equal('entity', auditCalls[2].check)
        assert.are.equal('bypassed', auditCalls[2].opts.action)
        assert.are.equal('count 2/1 via group', auditCalls[2].detail)

        assert.are.equal('entity_model', auditCalls[3].check)
        assert.are.equal('bypassed', auditCalls[3].opts.action)
        assert.are.equal('not allowed via exempt', auditCalls[3].detail)
    end)

    it('matches unsigned hex keys against signed 32-bit entity models', function()
        boot({ convars = { aeterna_guard_mode_entity_model = 'enforce' } })
        Config.entity.perPlayer = { max = 100, windowMs = 10000 }
        Config.entity.models = {
            [0xB7074463] = false,
            [0x80000001] = { max = 1, windowMs = 10000 },
        }

        local blocked = GuardLimits.feedEntity(1, -1224260509)
        assert.is_true(blocked.recorded)
        assert.is_true(blocked.cancel)
        assert.are.equal('not allowed', lastRecord().detail)

        assert.is_false(GuardLimits.feedEntity(1, -2147483647).recorded)
        local over = GuardLimits.feedEntity(1, -2147483647)
        assert.is_true(over.recorded)
        assert.is_true(over.cancel)
        assert.are.equal('count 2/1', lastRecord().detail)
    end)
end)

--------------------------------------------------------------------------------
-- Integrity watchdog
--------------------------------------------------------------------------------

describe('GuardWatchdog', function()
    it('warns and records a stopped resource once, again after a restart and stop', function()
        local warns = {}
        boot({
            warn = function(message)
                warns[#warns + 1] = message
            end,
        })
        Config.watchdog.resources = { 'demo_resource' }
        local state = { demo_resource = 'stopped' }
        stubState(state)
        stubMetadata({ demo_resource = {} })

        natives.fire('onResourceStart', 'other_resource')
        assert.are.equal(1, #warns)
        assert.are.equal(1, #records())
        assert.are.equal('watchdog', records()[1].check)
        assert.are.equal(0, records()[1].src)
        assert.are.equal('stopped demo_resource', records()[1].detail)

        natives.fire('onResourceStart', 'other_resource')
        assert.are.equal(1, #warns)
        assert.are.equal(1, #records())

        state.demo_resource = 'started'
        natives.fire('onResourceStart', 'demo_resource')
        assert.are.equal(1, #warns)
        assert.are.equal(1, #records())

        state.demo_resource = 'stopped'
        natives.fire('onResourceStop', 'demo_resource')
        assert.are.equal(2, #warns)
        assert.are.equal(2, #records())
        assert.are.equal('stopped demo_resource', records()[2].detail)
    end)

    it('records a manifest change once and stores the signature in KVP', function()
        boot()
        Config.watchdog.resources = { 'demo_resource' }
        local state = { demo_resource = 'started' }
        stubState(state)
        local files = {
            demo_resource = {
                client_script = { 'client/a.lua' },
                server_script = { 'server/a.lua' },
                shared_script = { 'shared/a.lua' },
                file = { 'data/a.json' },
                ui_page = { 'html/index.html' },
            },
        }
        stubMetadata(files)

        natives.fire('onResourceStart', 'demo_resource')
        assert.are.equal(0, #records())
        local stored = natives.get_kvp('aeterna_guard:watchdog:v1')
        assert.is_string(stored)
        assert.is_truthy(stored:find('demo_resource', 1, true))
        assert.is_truthy(stored:find('client_script:client/a.lua', 1, true))

        files.demo_resource.file = { 'data/a.json', 'data/b.json' }
        natives.fire('onResourceStart', 'demo_resource')
        local list = records()
        assert.are.equal(1, #list)
        assert.are.equal('watchdog', list[1].check)
        assert.are.equal(0, list[1].src)
        assert.are.equal('manifest changed demo_resource', list[1].detail)

        local updated = natives.get_kvp('aeterna_guard:watchdog:v1')
        assert.is_truthy(updated:find('data/b.json', 1, true))

        natives.fire('onResourceStart', 'demo_resource')
        assert.are.equal(1, #records())
    end)

    it('checks on the configured interval', function()
        local warns = {}
        boot({
            warn = function(message)
                warns[#warns + 1] = message
            end,
        })
        Config.watchdog.resources = { 'demo_resource' }
        Config.watchdog.intervalSec = 1
        local state = { demo_resource = 'stopped' }
        stubState(state)
        stubMetadata({ demo_resource = {} })

        natives.advance(1000)

        assert.are.equal(1, #warns)
        assert.are.equal(1, #records())
        assert.are.equal('stopped demo_resource', records()[1].detail)
    end)

    it('never calls ExecuteCommand and never starts or stops a resource', function()
        for _, path in ipairs({ LIMITS, WATCHDOG }) do
            local file = assert(io.open(path, 'r'))
            local source = file:read('a')
            file:close()
            assert.is_nil(source:find('ExecuteCommand', 1, true), path)
            assert.is_nil(source:find('StartResource', 1, true), path)
            assert.is_nil(source:find('StopResource', 1, true), path)
        end
    end)
end)
