-- lib_helpers_spec.lua -- Nakara Guard library: literal mode convars, position and bucket helpers,
-- guard.channel and command tiers (docs/specs/aeterna_guard.md § Modes, § Position and bucket helpers,
-- § guard.channel, § Command tiers).

local natives = require('helpers.natives')

local CORE = 'packages/core/import.lua'
local LIB = 'packages/guard/lib/server.lua'

local function boot(opts)
    opts = opts or {}
    natives.reset({
        resource = 'demo_resource',
        side = 'server',
        convars = opts.convars or {},
        players = opts.players or { [1] = 'Alice', [2] = 'Bob', [3] = 'Carol' },
    })
    -- Specs run in one Lua state: start every test with a fresh core as well.
    AeternaCore = nil
    AeternaCoreLogic = nil
    Locales = nil
    AeternaGuard = nil
    if opts.getConvar then
        natives.stub('GetConvar', opts.getConvar)
    end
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

local function givePeds(map)
    natives.stub('GetPlayerPed', function(src) return tonumber(src) end)
    for src, coords in pairs(map) do
        natives.add_ped(tonumber(src), { coords = coords })
    end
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
    it('reads every per-check mode convar by its literal name', function()
        local calls = {}
        boot({
            players = { [1] = 'Alice' },
            getConvar = function(name, default)
                calls[name] = (calls[name] or 0) + 1
                return default
            end,
        })

        local file = assert(io.open(LIB, 'r'))
        local source = file:read('a')
        file:close()

        for _, name in ipairs({
            'aeterna_guard_mode_event',
            'aeterna_guard_mode_explosion',
            'aeterna_guard_mode_entity',
            'aeterna_guard_mode_money',
            'aeterna_guard_mode_command',
        }) do
            assert.are.equal(1, calls[name], name)
            assert.is_truthy(source:find("GetConvar('" .. name .. "'", 1, true), name)
        end
        assert.is_nil(source:find("'aeterna_guard_mode_' ..", 1, true))
    end)
end)

--------------------------------------------------------------------------------
-- Position and bucket helpers
--------------------------------------------------------------------------------

describe('AeternaGuard.near', function()
    it('reports true and the distance for a table within maxDist', function()
        local guard = boot()
        givePeds({ [1] = vector3(0.0, 0.0, 0.0) })

        local ok, distance = guard.near(1, { x = 3.0, y = 4.0, z = 0.0 }, 5.0)

        assert.is_true(ok)
        assert.are.equal(5.0, distance)
    end)

    it('reports false and the distance for a table outside maxDist', function()
        local guard = boot()
        givePeds({ [1] = vector3(0.0, 0.0, 0.0) })

        local ok, distance = guard.near(1, { x = 10.0, y = 0.0, z = 0.0 }, 5.0)

        assert.is_false(ok)
        assert.are.equal(10.0, distance)
    end)

    it('reports false and nil distance when the ped does not exist', function()
        local guard = boot()
        natives.stub('GetPlayerPed', function() return 0 end)

        local ok, distance = guard.near(1, { x = 0.0, y = 0.0, z = 0.0 }, 5.0)

        assert.is_false(ok)
        assert.is_nil(distance)
    end)

    it('accepts a vector3 coords value', function()
        local guard = boot()
        givePeds({ [1] = vector3(1.0, 2.0, 3.0) })
        local coords = vector3(1.0, 2.0, 3.0)

        local ok, distance = withVector3Type(coords, function()
            return guard.near(1, coords, 1.0)
        end)

        assert.is_true(ok)
        assert.are.equal(0.0, distance)
    end)

    it('reports false for a vector3 outside maxDist', function()
        local guard = boot()
        givePeds({ [1] = vector3(0.0, 0.0, 0.0) })
        local coords = vector3(10.0, 0.0, 0.0)

        local ok, distance = withVector3Type(coords, function()
            return guard.near(1, coords, 5.0)
        end)

        assert.is_false(ok)
        assert.are.equal(10.0, distance)
    end)
end)

describe('AeternaGuard.sameBucket', function()
    it('compares the routing buckets of two connected players', function()
        local guard = boot()
        natives.set_player_bucket(1, 2)
        natives.set_player_bucket(2, 2)

        assert.is_true(guard.sameBucket(1, 2))

        natives.set_player_bucket(2, 3)
        assert.is_false(guard.sameBucket(1, 2))
    end)

    it('treats a b that is not a connected player as an entity handle', function()
        local guard = boot()
        natives.set_player_bucket(1, 4)
        natives.set_entity_bucket(77, 4)

        assert.is_true(guard.sameBucket(1, 77))

        natives.set_entity_bucket(77, 5)
        assert.is_false(guard.sameBucket(1, 77))
    end)
end)

--------------------------------------------------------------------------------
-- guard.channel
--------------------------------------------------------------------------------

describe('AeternaGuard.channel.send', function()
    local function sent()
        return natives.emitted('client', 'demo:message')
    end

    it('sends one event to a single connected id', function()
        local guard = boot()

        local count = guard.channel.send('demo:message', 1, 'hello', 2)

        assert.are.equal(1, count)
        local list = sent()
        assert.are.equal(1, #list)
        assert.are.equal(1, list[1].target)
        assert.are.equal('hello', list[1].args[1])
        assert.are.equal(2, list[1].args[2])
    end)

    it('sends once per connected player in an array and skips disconnected ids', function()
        local guard = boot()

        local count = guard.channel.send('demo:message', { 1, 99, 2 }, 'x')

        assert.are.equal(2, count)
        local list = sent()
        assert.are.equal(2, #list)
        assert.are.equal(1, list[1].target)
        assert.are.equal(2, list[2].target)
    end)

    it('refuses -1 with one warn', function()
        local warns = {}
        local guard = boot({ warn = function(message) warns[#warns + 1] = message end })

        local count = guard.channel.send('demo:message', -1, 'x')

        assert.are.equal(0, count)
        assert.are.equal(1, #warns)
        assert.are.equal(0, #sent())
    end)

    it('refuses more than 256 targets', function()
        local warns = {}
        local guard = boot({ warn = function(message) warns[#warns + 1] = message end })
        local targets = {}
        for i = 1, 257 do
            targets[i] = i
        end

        local count = guard.channel.send('demo:message', targets, 'x')

        assert.are.equal(0, count)
        assert.are.equal(1, #warns)
        assert.are.equal(0, #sent())
    end)
end)

describe('AeternaGuard.channel.near', function()
    it('sends only to players whose ped is within the radius', function()
        local guard = boot()
        givePeds({
            [1] = vector3(0.0, 0.0, 0.0),
            [2] = vector3(5.0, 0.0, 0.0),
            [3] = vector3(100.0, 0.0, 0.0),
        })

        local count = guard.channel.near('demo:near', { x = 0.0, y = 0.0, z = 0.0 }, 10.0, 'payload')

        assert.are.equal(2, count)
        local list = natives.emitted('client', 'demo:near')
        assert.are.equal(2, #list)
        assert.are.equal(1, list[1].target)
        assert.are.equal(2, list[2].target)
        assert.are.equal('payload', list[1].args[1])
    end)

    it('sends to bucket 0 by default and to opts.bucket as well', function()
        local guard = boot()
        givePeds({
            [1] = vector3(0.0, 0.0, 0.0),
            [2] = vector3(0.0, 0.0, 0.0),
            [3] = vector3(100.0, 0.0, 0.0),
        })
        natives.set_player_bucket(1, 0)
        natives.set_player_bucket(2, 3)
        natives.set_player_bucket(3, 0)

        local defaultCount = guard.channel.near('demo:default', { x = 0.0, y = 0.0, z = 0.0 }, 10.0)
        assert.are.equal(1, defaultCount)
        assert.are.equal(1, #natives.emitted('client', 'demo:default'))

        local withBucket = guard.channel.near('demo:bucket', { x = 0.0, y = 0.0, z = 0.0 }, 10.0, { bucket = 3 })
        assert.are.equal(2, withBucket)
        local targets = {}
        for _, entry in ipairs(natives.emitted('client', 'demo:bucket')) do
            targets[#targets + 1] = entry.target
        end
        table.sort(targets)
        assert.are.same({ 1, 2 }, targets)
    end)
end)

--------------------------------------------------------------------------------
-- Command tiers
--------------------------------------------------------------------------------

describe('AeternaGuard.command', function()
    local function commandOn(guard, tier, opts, ace)
        natives.stub('IsPlayerAceAllowed', ace or function() return false end)
        local commands = {}
        natives.stub('RegisterCommand', function(name, fn, restricted)
            commands[name] = { fn = fn, restricted = restricted }
        end)
        local seen = {}
        local ok, err = guard.command('demo_cmd', tier, function(src, args)
            seen[#seen + 1] = { src = src, args = args }
        end, opts)
        return ok, err, commands.demo_cmd, seen
    end

    it('registers unrestricted and lets the console run every tier in both modes', function()
        for _, mode in ipairs({ 'observe', 'enforce' }) do
            for _, tier in ipairs({ 'console', 'admin', 'mod' }) do
                local guard = boot({ convars = { aeterna_guard_mode_command = mode } })
                local ok, err, entry, seen = commandOn(guard, tier)

                assert.is_true(ok)
                assert.is_nil(err)
                assert.is_false(entry.restricted)

                entry.fn(0, {})
                assert.are.equal(1, #seen)
                assert.are.equal(0, seen[1].src)
            end
        end
    end)

    it('refuses a player for the console tier even with the ACE in both modes', function()
        for _, mode in ipairs({ 'observe', 'enforce' }) do
            local guard = boot({ convars = { aeterna_guard_mode_command = mode } })
            local _, _, entry, seen = commandOn(guard, 'console', nil, function() return true end)

            entry.fn(1, {})

            assert.are.equal(0, #seen)
            local record = lastRecord()
            assert.are.equal('command', record.check)
            assert.are.equal('blocked', record.action)
            assert.are.equal(mode, record.mode)
        end
    end)

    it('allows admin and mod only with their own ACE in both modes', function()
        local tiers = { admin = 'aeterna.guard.admin', mod = 'aeterna.guard.mod' }
        for _, mode in ipairs({ 'observe', 'enforce' }) do
            for tier, ace in pairs(tiers) do
                local guard = boot({ convars = { aeterna_guard_mode_command = mode } })
                local _, _, entry, seen = commandOn(guard, tier, nil, function(src, action)
                    return src == 1 and action == ace
                end)

                entry.fn(1, {})
                assert.are.equal(1, #seen, tier .. ' should allow player 1')

                entry.fn(2, {})
                assert.are.equal(1, #seen, tier .. ' should refuse player 2')
                local record = lastRecord()
                assert.are.equal('command', record.check)
                assert.are.equal('blocked', record.action)
                assert.are.equal(mode, record.mode)
            end
        end
    end)

    it('records an over-rate call in observe and still runs the handler', function()
        local guard = boot()
        local _, _, entry, seen = commandOn(guard, 'admin', { rate = { max = 2, windowMs = 10000 } }, function(_, action)
            return action == 'aeterna.guard.admin'
        end)

        for _ = 1, 3 do
            entry.fn(1, {})
        end

        assert.are.equal(3, #seen)
        local list = records()
        assert.are.equal(1, #list)
        assert.are.equal('command', list[1].check)
        assert.are.equal('recorded', list[1].action)
        assert.are.equal('observe', list[1].mode)
        assert.are.equal('rate 2/10000', list[1].detail)
    end)

    it('refuses an over-rate call in enforce and tells the player', function()
        local guard = boot({ convars = { aeterna_guard_mode_command = 'enforce' } })
        local _, _, entry, seen = commandOn(guard, 'admin', { rate = { max = 2, windowMs = 10000 } }, function(_, action)
            return action == 'aeterna.guard.admin'
        end)

        for _ = 1, 3 do
            entry.fn(1, {})
        end

        assert.are.equal(2, #seen)
        local list = records()
        assert.are.equal(1, #list)
        assert.are.equal('command', list[1].check)
        assert.are.equal('blocked', list[1].action)
        assert.are.equal('enforce', list[1].mode)
        assert.are.equal('rate 2/10000', list[1].detail)
    end)

    it('lets a player with the command bypass ACE run an over-rate call in enforce', function()
        local guard = boot({ convars = { aeterna_guard_mode_command = 'enforce' } })
        local _, _, entry, seen = commandOn(guard, 'admin', { rate = { max = 2, windowMs = 10000 } }, function(_, action)
            return action == 'aeterna.guard.admin' or action == 'aeterna.guard.bypass.command'
        end)

        for _ = 1, 3 do
            entry.fn(1, {})
        end

        assert.are.equal(3, #seen)
        local list = records()
        assert.are.equal(1, #list)
        assert.are.equal('command', list[1].check)
        assert.are.equal('bypassed', list[1].action)
        assert.are.equal('enforce', list[1].mode)
        assert.are.equal('rate 2/10000 via ace', list[1].detail)
    end)
end)

describe('AeternaGuard._selftestCommand', function()
    it('returns a callback without registering a command', function()
        local guard = boot()
        local registered = 0
        natives.stub('RegisterCommand', function() registered = registered + 1 end)

        local fn = guard._selftestCommand('demo_selftest', 'admin', function() end)

        assert.is_function(fn)
        assert.are.equal(0, registered)
    end)

    it('refuses a source without the tier ACE and accepts the console', function()
        local guard = boot()
        natives.stub('IsPlayerAceAllowed', function() return false end)
        local seen = {}
        local fn = guard._selftestCommand('demo_selftest', 'admin', function(src, args)
            seen[#seen + 1] = { src = src, args = args }
        end)

        fn(2147483646, {})
        assert.are.equal(0, #seen)

        fn(0, {})
        assert.are.equal(1, #seen)
        assert.are.equal(0, seen[1].src)
    end)
end)
