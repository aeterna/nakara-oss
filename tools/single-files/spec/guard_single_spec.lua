-- guard_single_spec.lua -- verifies the generated site/tools/files/guard-single.lua standalone bundle.

local natives = require('helpers.natives')

local GENERATED = 'site/tools/files/guard-single.lua'
local LICENSE = 'license:deadbeef00001111222233334444555566667777'
local REAL_PRINT = rawget(_G, 'print')
local SCHEMA = { type = 'table', fields = { amount = { type = 'number', integer = true, min = 1 } }, extra = false }

local function boot(opts)
    local fh = io.open(GENERATED, 'r')
    if not fh then pending('site/tools/files/guard-single.lua is missing; run node tools/single-files/build.mjs') end
    fh:close()
    opts = opts or {}
    local players = opts.players or { [1] = 'Alice' }
    local aces = opts.aces or {}

    natives.reset({ resource = opts.resource or 'demo_resource', side = 'server', convars = opts.convars or {}, players = players })
    for _, name in ipairs({ 'AeternaGuard', 'AeternaCore', 'AeternaCoreLogic', 'Locales' }) do
        rawset(_G, name, nil)
    end

    -- Real FXServer natives throw for an unconnected player id and return 1 for allowed ACEs.
    natives.stub('IsPlayerAceAllowed', function(src, action)
        local id = tonumber(src)
        if not id or not players[id] then error('Expected an numeric client id as a argument.', 0) end
        return (aces[id] and aces[id][action]) and 1 or false
    end)
    natives.stub('GetPlayerIdentifierByType', function(src, kind)
        local id = tonumber(src)
        if not id or not players[id] then error('Expected an numeric client id as a argument.', 0) end
        return kind == 'license' and LICENSE or nil
    end)
    natives.stub('GetCloudTimeAsInt', function() return 1700000000 end)

    local printed = {}
    rawset(_G, 'print', function(...)
        local parts = {}
        for i = 1, select('#', ...) do parts[i] = tostring(select(i, ...)) end
        printed[#printed + 1] = table.concat(parts, '\t')
    end)

    local before = {}
    for k in pairs(_G) do before[k] = true end
    assert(loadfile(GENERATED))()
    natives.track_global('AeternaGuard')

    local added = {}
    for k in pairs(_G) do if not before[k] then added[#added + 1] = k end end
    table.sort(added)
    return rawget(_G, 'AeternaGuard'), printed, added
end

local function register(guard, opts)
    local seen = {}
    local ok, err = guard.event('demo:buy', SCHEMA, opts or {}, function(src, clean)
        seen[#seen + 1] = { src = src, clean = clean }
    end)
    assert.is_true(ok, err)
    return seen
end

describe('guard-single.lua', function()
    after_each(function()
        rawset(_G, 'print', REAL_PRINT)
        rawset(_G, 'source', nil)
    end)

    it('exposes only AeternaGuard as a new global', function()
        local guard, _, added = boot()
        assert.is_table(guard)
        assert.are.same({ 'AeternaGuard' }, added)
        assert.is_nil(AeternaCore)
        assert.is_nil(AeternaCoreLogic)
    end)

    it('delivers a valid event to the handler without printing', function()
        local guard, printed = boot()
        local seen = register(guard)
        natives.fire_net('demo:buy', 1, { amount = 5 })
        assert.are.equal(1, #seen)
        assert.are.equal(1, seen[1].src)
        assert.are.equal(5, seen[1].clean.amount)
        assert.are.equal(0, #printed)
    end)

    it('blocks a wrong payload and prints one line with no licence or player name', function()
        local guard, printed = boot()
        local seen = register(guard)
        natives.fire_net('demo:buy', 1, { amount = 'many' })
        assert.are.equal(0, #seen)
        assert.are.equal(1, #printed)
        assert.are.equal('[guard] event blocked (observe) player 1 demo:buy: amount: type', printed[1])
        assert.is_nil(printed[1]:find('license:', 1, true))
        assert.is_nil(printed[1]:find('deadbeef', 1, true))
        assert.is_nil(printed[1]:find('Alice', 1, true))
        assert.are.equal(LICENSE, natives.last_emitted('local', 'aeterna_guard:record').args[1].license)
    end)

    it('blocks a source that is not connected', function()
        local guard, printed = boot()
        local seen = register(guard)
        natives.fire_net('demo:buy', 99, { amount = 1 })
        natives.fire_net('demo:buy', 0, { amount = 1 })
        assert.are.equal(0, #seen)
        assert.are.equal(2, #printed)
        assert.are.equal('[guard] event blocked (observe) player 99 demo:buy: bad source', printed[1])
        assert.are.equal('[guard] event blocked (observe) player 0 demo:buy: bad source', printed[2])
    end)

    it('stops rate-limited calls after max in enforce mode and drops state on playerDropped', function()
        local guard, printed = boot({ convars = { aeterna_guard_mode_event = 'enforce' } })
        local seen = register(guard, { rate = { max = 2, windowMs = 5000 } })
        local handlersBefore = natives.handler_count('demo:buy')
        for i = 1, 3 do natives.fire_net('demo:buy', 1, { amount = i }) end
        assert.are.equal(2, #seen)
        assert.are.equal(handlersBefore, natives.handler_count('demo:buy'))
        assert.are.equal(1, #printed)
        assert.are.equal('[guard] event blocked (enforce) player 1 demo:buy: rate 2/5000', printed[1])

        rawset(_G, 'source', 1)
        natives.fire('playerDropped')
        rawset(_G, 'source', nil)
        natives.fire_net('demo:buy', 1, { amount = 4 })
        assert.are.equal(3, #seen)
    end)

    it('only prints on rate limit in observe mode', function()
        local guard, printed = boot()
        local seen = register(guard, { rate = { max = 2, windowMs = 5000 } })
        for i = 1, 3 do natives.fire_net('demo:buy', 1, { amount = i }) end
        assert.are.equal(3, #seen)
        assert.are.equal(1, #printed)
        assert.are.equal('[guard] event recorded (observe) player 1 demo:buy: rate 2/5000', printed[1])
    end)

    it('enforces ACE checks, accepts 1 from FXServer, and handles throwing ACE native', function()
        local guard, printed = boot()
        local seen = register(guard, { ace = 'aeterna.shop.use' })
        natives.fire_net('demo:buy', 1, { amount = 1 })
        assert.are.equal(0, #seen)
        assert.are.equal(1, #printed)
        assert.are.equal('[guard] event blocked (observe) player 1 demo:buy: ace aeterna.shop.use', printed[1])

        local cmdSeen = 0
        local cmd = guard._selftestCommand('demo_cmd', 'mod', function() cmdSeen = cmdSeen + 1 end)
        cmd(99, {})
        assert.are.equal(0, cmdSeen)
        assert.are.equal('[guard] command blocked (observe) player 99 demo_cmd: ace aeterna.guard.mod', printed[2])
        cmd(0, {})
        assert.are.equal(1, cmdSeen)

        local guard2, printed2 = boot({ aces = { [1] = { ['aeterna.shop.use'] = true } } })
        local seen2 = register(guard2, { ace = 'aeterna.shop.use' })
        natives.fire_net('demo:buy', 1, { amount = 7 })
        assert.are.equal(1, #seen2)
        assert.are.equal(7, seen2[1].clean.amount)
        assert.are.equal(0, #printed2)
    end)

    it('ignores records from other resources', function()
        local _, printed = boot({ resource = 'demo_resource' })
        local rec = { resource = 'other_resource', check = 'event', action = 'blocked', mode = 'enforce', src = 1, subject = 'ev', detail = 'bad source' }
        natives.fire('aeterna_guard:record', rec)
        assert.are.equal(0, #printed)
        rec.resource = 'demo_resource'
        natives.fire('aeterna_guard:record', rec)
        assert.are.equal(1, #printed)
        assert.are.equal('[guard] event blocked (enforce) player 1 ev: bad source', printed[1])
    end)
end)
