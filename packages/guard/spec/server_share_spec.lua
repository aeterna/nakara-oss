-- server_share_spec.lua -- aeterna_guard presets, export and import (O7)
-- (docs/specs/aeterna_guard.md § Presets, export and import (O7), Tests 21-22).

local natives = require('helpers.natives')
local CORE = 'packages/core/import.lua'
local LOCALES = 'packages/guard/locales/en.lua'
local CONFIG = 'packages/guard/config.lua'
local LIB = 'packages/guard/lib/server.lua'
local B64 = 'packages/guard/shared/logic/b64.lua'
local AUDIT = 'packages/guard/server/audit.lua'
local PRESETS = 'packages/guard/server/presets.lua'
local SHARE = 'packages/guard/server/share.lua'

local function boot(opts)
    opts = opts or {}
    natives.reset({ resource = 'aeterna_guard', side = 'server', convars = opts.convars or {}, players = { [1] = 'Alice' }, kvp = {}, now = 1000 })
    local globals = { 'AeternaCore', 'AeternaCoreLogic', 'Locales', 'Config', 'AeternaGuard', 'GuardAudit', 'GuardB64', 'GuardPresets' }
    for i = 1, #globals do rawset(_G, globals[i], nil) end
    local core = assert(loadfile(CORE))()
    core.time.now = function() return 1000 end
    core.log.debug, core.log.info, core.log.warn, core.log.error = function() end, function() end, function() end, function() end
    assert(loadfile(LOCALES))()
    assert(loadfile(CONFIG))()
    local guard = assert(loadfile(LIB))()
    local b64 = assert(loadfile(B64))()
    assert(loadfile(AUDIT))()
    local commands = {}
    natives.stub('RegisterCommand', function(name, fn, restricted) commands[name] = { fn = fn, restricted = restricted } end)
    assert(loadfile(PRESETS))()
    assert(loadfile(SHARE))()
    for i = 1, #globals do natives.track_global(globals[i]) end
    return { guard = guard, b64 = b64, commands = commands, config = rawget(_G, 'Config') }
end

local function capturePrint(fn)
    local previous, prints = rawget(_G, 'print'), {}
    rawset(_G, 'print', function(...)
        local parts = {}
        for i = 1, select('#', ...) do parts[#parts + 1] = tostring(select(i, ...)) end
        prints[#prints + 1] = table.concat(parts, ' ')
    end)
    local ok, err = pcall(fn)
    rawset(_G, 'print', previous)
    if not ok then error(err, 0) end
    return prints
end

describe('aeterna_guard b64', function()
    it('encodes and decodes standard base64 and refuses invalid input', function()
        local b64 = assert(loadfile(B64))()
        for _, s in ipairs({ '', 'f', 'fo', 'foo', 'foob', 'fooba', 'foobar', '{"a":1,"b":true}' }) do
            assert.are.equal(s, b64.decode(b64.encode(s)))
        end
        for _, bad in ipairs({ 'abc', 'ab!d', 'ab-d', 'a=cd', 123 }) do
            assert.is_nil(b64.decode(bad))
        end
    end)
end)

describe('aeterna_guard presets', function()
    it('prints expected convars for each preset and keeps entity/entity_model in observe', function()
        local env = boot()
        local expected = {
            watch = { 'observe', 'observe', 'observe', 'observe', 'observe', 'observe', 'false' },
            standard = { 'enforce', 'observe', 'observe', 'observe', 'observe', 'enforce', 'false' },
            strict = { 'enforce', 'enforce', 'observe', 'observe', 'enforce', 'enforce', 'true' },
        }
        local checks = { 'event', 'explosion', 'entity', 'entity_model', 'money', 'command' }
        for name, vals in pairs(expected) do
            local text = table.concat(capturePrint(function() env.commands.aeterna_guard_preset.fn(0, { name }) end), '\n')
            for i = 1, #checks do
                assert.is_truthy(text:find('set aeterna_guard_mode_' .. checks[i] .. ' "' .. vals[i] .. '"', 1, true))
            end
            assert.is_truthy(text:find('set aeterna_guard_drop "' .. vals[7] .. '"', 1, true))
            assert.is_truthy(text:find('set aeterna_guard_mode_entity "observe"', 1, true))
            assert.is_truthy(text:find('set aeterna_guard_mode_entity_model "observe"', 1, true))
            assert.are.equal('observe', env.guard.mode('event'))
        end
        local bad = capturePrint(function() env.commands.aeterna_guard_preset.fn(0, { 'unknown' }) end)
        assert.is_truthy(bad[1]:find('watch', 1, true) and bad[1]:find('standard', 1, true) and bad[1]:find('strict', 1, true))
    end)
end)

describe('aeterna_guard export and import', function()
    it('round-trips running modes and config without mutating runtime state or calling convars', function()
        local env = boot({ convars = { aeterna_guard_mode_event = 'enforce', aeterna_guard_drop = 'true' } })
        env.config.drop.contact = 'discord.gg/aeterna'
        env.config.entity.unlisted = 'record'
        env.config.entity.models = { [3144040678] = { max = 1, windowMs = 1000 }, [-1234567] = { max = 2, windowMs = 0.5 }, adder = false }
        env.config.bypass.groups = { admin = { '*' }, mod = { 'event', 'command' } }
        env.config.money.perCall = { cash = 75000, bank = 300000 }
        env.config.money.perWindow = { windowSec = 900, cash = 250000, bank = 1500000 }

        local exported = capturePrint(function() env.commands.aeterna_guard_export.fn(0, {}) end)
        assert.are.equal(1, #exported)
        assert.is_truthy(exported[1]:match('^aeterna%-guard:1:[A-Za-z0-9+/=]+$'))

        local decoded = json.decode(env.b64.decode(exported[1]:sub(17)))
        assert.are.same({
            event = 'enforce', explosion = 'observe', entity = 'observe',
            entity_model = 'observe', money = 'observe', command = 'observe',
        }, decoded.modes)
        assert.is_true(decoded.aeterna_guard_drop)
        assert.are.same(env.config.bypass.groups, decoded.config.bypass.groups)
        assert.are.same(env.config.money.perCall, decoded.config.money.perCall)
        assert.are.same(env.config.money.perWindow, decoded.config.money.perWindow)
        assert.are.equal('record', decoded.config.entity.unlisted)
        assert.are.equal('discord.gg/aeterna', decoded.config.drop.contact)
        assert.are.same({
            ['3144040678'] = { max = 1, windowMs = 1000 },
            ['-1234567'] = { max = 2, windowMs = 0.5 },
            adder = false,
        }, decoded.config.entity.models)

        local env2 = boot()
        local convarCalls = 0
        natives.stub('SetConvar', function() convarCalls = convarCalls + 1 end)
        natives.stub('ExecuteCommand', function() convarCalls = convarCalls + 1 end)
        local text = table.concat(capturePrint(function() env2.commands.aeterna_guard_import.fn(0, { exported[1] }) end), '\n')
        assert.are.equal(0, convarCalls)
        assert.is_truthy(text:find('set aeterna_guard_mode_event "enforce"', 1, true))
        assert.is_truthy(text:find('set aeterna_guard_drop "true"', 1, true))
        assert.is_truthy(text:find('discord.gg/aeterna', 1, true))
        assert.is_truthy(text:find("unlisted = 'record'", 1, true))
        assert.is_truthy(text:find('[3144040678] = { max = 1, windowMs = 1000 }', 1, true))
        assert.is_truthy(text:find('[-1234567] = { max = 2, windowMs = 0.5 }', 1, true))
        assert.is_truthy(text:find('adder = false', 1, true))
        assert.are.equal('observe', env2.guard.mode('event'))
        assert.are.equal('', env2.config.drop.contact)

        -- Integral floats in JSON/Lua print as integers in the config block.
        decoded.config.event.defaultRate = { max = 10.0, windowMs = 10000.0 }
        local floatCode = 'aeterna-guard:1:' .. env2.b64.encode(json.encode(decoded))
        local floatText = table.concat(capturePrint(function() env2.commands.aeterna_guard_import.fn(0, { floatCode }) end), '\n')
        assert.is_truthy(floatText:find('Config.event.defaultRate = { max = 10, windowMs = 10000 }', 1, true))
    end)

    it('accepts a Thai contact of 120 visible characters with combining marks and refuses control chars', function()
        local env = boot()
        local thaiContact = ('กั'):rep(120)
        assert.are.equal(120, AeternaCore.text.len(thaiContact))
        env.config.drop.contact = thaiContact

        local exported = capturePrint(function() env.commands.aeterna_guard_export.fn(0, {}) end)
        local prints = capturePrint(function() env.commands.aeterna_guard_import.fn(0, { exported[1] }) end)
        local text = table.concat(prints, '\n')
        assert.is_truthy(text:find("Config.drop.contact = '" .. thaiContact .. "'", 1, true))

        local payload = json.decode(env.b64.decode(exported[1]:sub(17)))
        payload.config.drop.contact = 'discord.gg/aeterna\n'
        local badCode = 'aeterna-guard:1:' .. env.b64.encode(json.encode(payload))
        local badPrints = capturePrint(function() env.commands.aeterna_guard_import.fn(0, { badCode }) end)
        assert.are.equal(1, #badPrints)
        assert.is_truthy(badPrints[1]:find('config.drop.contact', 1, true))
    end)

    it('prints guard.export.toolong when the exported code exceeds 8192 characters', function()
        local env = boot()
        for i = 1, 400 do
            env.config.entity.models['very_long_model_name_' .. i] = { max = 1, windowMs = 1000 }
        end
        local prints = capturePrint(function() env.commands.aeterna_guard_export.fn(0, {}) end)
        assert.are.equal(1, #prints)
        assert.are.equal(AeternaCore.t('guard.export.toolong'), prints[1])
        assert.is_nil(prints[1]:find('aeterna-guard:1:', 1, true))
    end)

    it('restricts import to console and refuses every invalid input with the failing key', function()
        local env = boot()
        natives.stub('IsPlayerAceAllowed', function() return true end)
        capturePrint(function() env.commands.aeterna_guard_import.fn(1, { 'aeterna-guard:1:e30=' }) end)
        local chat = natives.emitted('client', 'chat:addMessage')
        assert.are.equal(1, #chat)
        assert.are.equal('You do not have permission to use this command.', chat[1].args[1].args[1])

        local exported = capturePrint(function() env.commands.aeterna_guard_export.fn(0, {}) end)[1]
        local payload = json.decode(env.b64.decode(exported:sub(17)))
        local function enc(tbl) return 'aeterna-guard:1:' .. env.b64.encode(json.encode(tbl)) end
        local function expectBad(code, key)
            local prints = capturePrint(function() env.commands.aeterna_guard_import.fn(0, { code }) end)
            assert.are.equal(1, #prints)
            assert.is_truthy(prints[1]:find(key, 1, true), 'expected ' .. key .. ' in ' .. prints[1])
        end

        expectBad('wrong:1:e30=', 'prefix')
        expectBad('aeterna-guard:1:bad!b64', 'base64')
        expectBad('aeterna-guard:1:' .. env.b64.encode('{bad'), 'json')
        expectBad('aeterna-guard:1:' .. string.rep('A', 8192), 'code')
        payload.extraKey = true; expectBad(enc(payload), 'extraKey'); payload.extraKey = nil
        payload.aeterna_guard_drop = 'yes'; expectBad(enc(payload), 'aeterna_guard_drop'); payload.aeterna_guard_drop = false
        payload.config.exempt.maxMs = 500; expectBad(enc(payload), 'config.exempt.maxMs'); payload.config.exempt.maxMs = 3600000
        payload.config.drop.contact = 123; expectBad(enc(payload), 'config.drop.contact'); payload.config.drop.contact = ''
        payload.config.entity.unlisted = 123; expectBad(enc(payload), 'config.entity.unlisted'); payload.config.entity.unlisted = 'count'
        payload.config.explosion.blockTypes = { -1 }; expectBad(enc(payload), 'config.explosion.blockTypes.1'); payload.config.explosion.blockTypes = {}
        payload.config.money.perCall.cash = -5; expectBad(enc(payload), 'config.money.perCall.cash'); payload.config.money.perCall.cash = 50000
        payload.config.money.perWindow.windowSec = 0; expectBad(enc(payload), 'config.money.perWindow.windowSec'); payload.config.money.perWindow.windowSec = 600
        payload.config.money.perWindow.bank = 'bad'; expectBad(enc(payload), 'config.money.perWindow.bank'); payload.config.money.perWindow.bank = 1000000

        local dirtyKey = 'bad\n\r\t' .. string.rep('x', 80)
        payload[dirtyKey] = true
        local dirtyPrints = capturePrint(function() env.commands.aeterna_guard_import.fn(0, { enc(payload) }) end)
        assert.are.equal(1, #dirtyPrints)
        assert.is_nil(dirtyPrints[1]:find('%c'))
        assert.is_truthy(dirtyPrints[1]:find('bad???' .. string.rep('x', 58), 1, true))
        payload[dirtyKey] = nil
    end)
end)
