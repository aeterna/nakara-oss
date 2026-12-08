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
    it('round-trips running modes and config without mutating runtime state', function()
        local env = boot({ convars = { aeterna_guard_mode_event = 'enforce', aeterna_guard_drop = 'true' } })
        env.config.drop.contact = 'discord.gg/aeterna'
        env.config.entity.unlisted = 'record'

        local exported = capturePrint(function() env.commands.aeterna_guard_export.fn(0, {}) end)
        assert.are.equal(1, #exported)
        assert.is_truthy(exported[1]:match('^aeterna%-guard:1:[A-Za-z0-9+/=]+$'))

        local env2 = boot()
        local text = table.concat(capturePrint(function() env2.commands.aeterna_guard_import.fn(0, { exported[1] }) end), '\n')
        assert.is_truthy(text:find('set aeterna_guard_mode_event "enforce"', 1, true))
        assert.is_truthy(text:find('set aeterna_guard_drop "true"', 1, true))
        assert.is_truthy(text:find('discord.gg/aeterna', 1, true))
        assert.is_truthy(text:find("unlisted = 'record'", 1, true))
        assert.are.equal('observe', env2.guard.mode('event'))
        assert.are.equal('', env2.config.drop.contact)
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
        payload.config.exempt.maxMs = 500; expectBad(enc(payload), 'config.exempt.maxMs')
    end)
end)
