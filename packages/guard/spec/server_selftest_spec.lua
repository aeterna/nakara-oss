-- server_selftest_spec.lua -- aeterna_guard's headless self-tests: registration with aeterna_core, the four
-- slice-1 rows, and the rule that server_cfg never reports convar values (docs/specs/aeterna_guard.md § Self-tests).

local natives = require('helpers.natives')

local CORE = 'packages/core/import.lua'
local GUARD = 'packages/guard/lib/server.lua'
local AUDIT = 'packages/guard/server/audit.lua'
local SELFTEST = 'packages/guard/server/selftest.lua'
local PREFIX = 'aeterna_guard.'

local function boot(opts)
    opts = opts or {}
    natives.reset({
        resource = 'aeterna_guard',
        side = 'server',
        convars = opts.convars or {},
        players = opts.players or {},
        kvp = {},
        now = opts.now or 1000,
    })
    -- Specs run in one Lua state: start every test with fresh core, guard, audit and selftest globals.
    -- busted gives each spec file its own environment table, so plain assignments stay local to it;
    -- the loadfile() scripts read the real _G, so write (and clear) the globals there.
    rawset(_G, 'AeternaCore', nil)
    rawset(_G, 'AeternaCoreLogic', nil)
    rawset(_G, 'Locales', nil)
    rawset(_G, 'AeternaGuard', nil)
    rawset(_G, 'GuardAudit', nil)
    rawset(_G, 'exports', nil)
    rawset(_G, 'GetConvar', function(name, default)
        local value = opts.convars[name]
        if value ~= nil then
            return value
        end
        if default ~= nil then
            return default
        end
        return ''
    end)
    assert(loadfile(CORE))()
    local clock = { seconds = opts.now or 1000 }
    AeternaCore.time.now = function() return clock.seconds end
    local logs = { debug = {}, info = {}, warn = {}, error = {} }
    AeternaCore.log.debug = function(message, fields) logs.debug[#logs.debug + 1] = { message = message, fields = fields } end
    AeternaCore.log.info = function(message, fields) logs.info[#logs.info + 1] = { message = message, fields = fields } end
    AeternaCore.log.warn = function(message, fields) logs.warn[#logs.warn + 1] = { message = message, fields = fields } end
    AeternaCore.log.error = function(message, fields) logs.error[#logs.error + 1] = { message = message, fields = fields } end
    assert(loadfile(GUARD))()
    assert(loadfile(AUDIT))()

    local registered = {}
    local reports = {}
    rawset(_G, 'exports', {
        aeterna_core = {
            addSelftest = function(_, name, meta)
                registered[#registered + 1] = { name = name, meta = meta }
            end,
            reportSelftest = function(_, runId, name, ok, detail)
                reports[#reports + 1] = { runId = runId, name = name, ok = ok, detail = detail }
            end,
        },
    })
    rawset(_G, 'GetInvokingResource', function() return 'aeterna_core' end)
    assert(loadfile(SELFTEST))()

    natives.track_global('AeternaCore')
    natives.track_global('AeternaCoreLogic')
    natives.track_global('Locales')
    natives.track_global('AeternaGuard')
    natives.track_global('GuardAudit')
    natives.track_global('exports')
    natives.track_global('GetInvokingResource')
    natives.track_global('GetConvar')
    return { registered = registered, reports = reports, audit = GuardAudit, clock = clock, logs = logs }
end

local function report(env, short)
    local name = PREFIX .. short
    natives.fire('aeterna_core:selftest', 'run-' .. short, name)
    for i = #env.reports, 1, -1 do
        if env.reports[i].name == name then
            return env.reports[i]
        end
    end
    return nil
end

describe('aeterna_guard self-test registration', function()
    it('registers the four slice-1 headless rows with core', function()
        local env = boot()

        assert.are.equal(4, #env.registered)
        local expected = { 'event_pipeline', 'modes_default', 'audit_record', 'server_cfg' }
        for i = 1, #expected do
            assert.are.equal(expected[i], env.registered[i].name)
            assert.are.equal('headless', env.registered[i].meta.kind)
            assert.are.equal(1, env.registered[i].meta.players)
            assert.are.equal(false, env.registered[i].meta.destructive)
        end
    end)
end)

describe('aeterna_guard headless rows', function()
    it('passes event_pipeline under the harness', function()
        local env = boot()

        local result = report(env, 'event_pipeline')
        assert.is_not_nil(result)
        assert.is_true(result.ok)
        assert.is_string(result.detail)
        assert.is_truthy(result.detail:find('10', 1, true))
    end)

    it('reports every check as observe when no Guard modes are set', function()
        local env = boot()

        local result = report(env, 'modes_default')
        assert.is_not_nil(result)
        assert.is_true(result.ok)
        assert.are.equal('all observe', result.detail)
    end)

    it('names exactly the checks that are in enforce', function()
        local env = boot({
            convars = {
                aeterna_guard_mode_event = 'enforce',
                aeterna_guard_mode_money = 'enforce',
            },
        })

        local result = report(env, 'modes_default')
        assert.is_not_nil(result)
        assert.is_true(result.ok)
        assert.is_truthy(result.detail:find('event', 1, true))
        assert.is_truthy(result.detail:find('money', 1, true))
        assert.is_nil(result.detail:find('explosion', 1, true))
        assert.is_nil(result.detail:find('entity', 1, true))
        assert.is_nil(result.detail:find('command', 1, true))
    end)

    it('passes audit_record and writes a bounded text record', function()
        local env = boot()

        local result = report(env, 'audit_record')
        assert.is_not_nil(result)
        assert.is_true(result.ok)

        local records = env.audit.list(1, 'selftest_audit')
        assert.are.equal(1, #records)
        assert.is_string(records[1].detail)
        assert.is_nil(records[1].detail:find('table:', 1, true))
    end)

    it('passes server_cfg and never leaks differing convar values', function()
        local env = boot({
            convars = {
                sv_scriptHookAllowed = 'value-that-must-not-leak',
                sv_entityLockdown = 'locked-down-value',
            },
        })

        local result = report(env, 'server_cfg')
        assert.is_not_nil(result)
        assert.is_true(result.ok)
        assert.is_truthy(result.detail:find('sv_scriptHookAllowed', 1, true))
        assert.is_truthy(result.detail:find('sv_entityLockdown', 1, true))
        assert.is_nil(result.detail:find('value-that-must-not-leak', 1, true))
        assert.is_nil(result.detail:find('locked-down-value', 1, true))
    end)

    it('passes server_cfg when the recommended values match', function()
        local env = boot({
            convars = {
                sv_scriptHookAllowed = '0',
                sv_entityLockdown = 'relaxed',
            },
        })

        local result = report(env, 'server_cfg')
        assert.is_not_nil(result)
        assert.is_true(result.ok)
        assert.is_string(result.detail)
        assert.is_nil(result.detail:find('sv_scriptHookAllowed', 1, true))
        assert.is_nil(result.detail:find('sv_entityLockdown', 1, true))
    end)

    it('ignores a runner that is not aeterna_core', function()
        local env = boot()
        rawset(_G, 'GetInvokingResource', function() return 'some_other_resource' end)

        natives.fire('aeterna_core:selftest', 'run-x', PREFIX .. 'server_cfg')
        assert.are.equal(0, #env.reports)
    end)
end)
