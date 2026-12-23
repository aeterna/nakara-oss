-- server_selftest_spec.lua -- aeterna_guard's group self-tests: registration with aeterna_core, the
-- headless and mock rows, and the rule that server_cfg never reports convar values (docs/specs/aeterna_guard.md § Self-tests).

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
    rawset(_G, 'GuardMoney', opts.money)
    rawset(_G, 'GuardLimits', opts.limits)
    rawset(_G, 'Config', opts.config)
    rawset(_G, 'exports', nil)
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
            reportSelftest = function(_, runId, name, ok, detail, extra)
                reports[#reports + 1] = { runId = runId, name = name, ok = ok, detail = detail, extra = extra }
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
    natives.track_global('GuardMoney')
    natives.track_global('GuardLimits')
    natives.track_global('Config')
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

local function guardConfig()
    return {
        money = {
            perCall = { cash = 100, bank = 100 },
            perWindow = { cash = 500, bank = 500, windowSec = 600 },
        },
        explosion = { perPlayer = { max = 2, windowMs = 10000 } },
        entity = { perPlayer = { max = 3, windowMs = 10000 } },
    }
end

local function moneyStub(opts)
    opts = opts or {}
    local calls = {}
    local stub = {
        hookRegistered = opts.hookRegistered ~= false,
        capCheck = function(key, entries, amount)
            calls[#calls + 1] = { key = key, entries = entries, amount = amount }
            if opts.allowAll then
                return true
            end
            if amount > 100 then
                return false, 'cap_call'
            end
            local total = 0
            if type(entries) == 'table' then
                for i = 1, #entries do
                    local entry = entries[i]
                    if type(entry) == 'table' and entry.account == 'cash' then
                        total = total + (tonumber(entry.delta) or 0)
                    end
                end
            end
            if total + amount > 500 then
                return false, 'cap_window'
            end
            return true
        end,
    }
    return stub, calls
end

local function limitsStub(config, opts)
    opts = opts or {}
    local counts = { explosion = 0, entity = 0 }
    local stub = {
        feedExplosion = function(sender)
            assert.are.equal('test', sender)
            counts.explosion = counts.explosion + 1
            local recorded = counts.explosion > config.explosion.perPlayer.max
            return {
                recorded = recorded and opts.record ~= false,
                cancel = recorded and opts.cancelExplosion == true,
            }
        end,
        feedEntity = function(owner)
            assert.are.equal('test', owner)
            counts.entity = counts.entity + 1
            local recorded = counts.entity > config.entity.perPlayer.max
            return {
                recorded = recorded and opts.record ~= false,
                cancel = recorded and opts.cancelEntity == true,
            }
        end,
    }
    return stub, counts
end

describe('aeterna_guard self-test registration', function()
    it('registers the headless and mock rows with core', function()
        local env = boot()

        local expected = {
            { 'event_pipeline', 'headless' },
            { 'modes_default', 'headless' },
            { 'audit_record', 'headless' },
            { 'server_cfg', 'headless' },
            { 'money_caps', 'mock' },
            { 'world_limits', 'headless' },
            { 'command_tiers', 'headless' },
            { 'channel_targeted', 'ped' },
        }
        assert.are.equal(#expected, #env.registered)
        for i = 1, #expected do
            assert.are.equal(expected[i][1], env.registered[i].name)
            assert.are.equal(expected[i][2], env.registered[i].meta.kind)
            assert.are.equal(1, env.registered[i].meta.players)
            assert.are.equal(false, env.registered[i].meta.destructive)
        end
        assert.are.equal(15000, env.registered[#env.registered].meta.timeout)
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
        assert.is_nil(result.detail:find('entity_model', 1, true))
        assert.is_nil(result.detail:find('command', 1, true))
    end)

    it('includes entity_model in modes_default when enforced', function()
        local env = boot({
            convars = { aeterna_guard_mode_entity_model = 'enforce' },
        })
        local result = report(env, 'modes_default')
        assert.is_not_nil(result)
        assert.is_true(result.ok)
        assert.are.equal('enforce: entity_model', result.detail)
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

describe('aeterna_guard money_caps row', function()
    it('passes when the cap hook is registered and each cap refuses', function()
        local money, calls = moneyStub()
        local env = boot({ config = guardConfig(), money = money })

        local result = report(env, 'money_caps')
        assert.is_not_nil(result)
        assert.is_true(result.ok)
        assert.are.equal('caps enforced', result.detail)
        assert.are.equal(3, #calls)
        assert.is_true(calls[1].amount > 100)
        assert.are.equal(1, calls[2].amount)
        assert.are.equal('test:a', calls[2].key)
    end)

    it('reports extra.restored so aeterna_core accepts the mock row', function()
        local money = moneyStub()
        local env = boot({ config = guardConfig(), money = money })

        local result = report(env, 'money_caps')
        assert.is_not_nil(result)
        assert.is_true(result.ok)
        assert.is_table(result.extra)
        assert.is_true(result.extra.restored)
        assert.is_nil(result.detail:find('restored=', 1, true))
    end)

    it('fails when the cap check lets an over-cap move through', function()
        local money = moneyStub({ allowAll = true })
        local env = boot({ config = guardConfig(), money = money })

        local result = report(env, 'money_caps')
        assert.is_not_nil(result)
        assert.is_false(result.ok)
        assert.is_truthy(result.detail:find('perCall', 1, true))
    end)

    it('fails when the money hook is not registered', function()
        local money = moneyStub({ hookRegistered = false })
        local env = boot({ config = guardConfig(), money = money })

        local result = report(env, 'money_caps')
        assert.is_not_nil(result)
        assert.is_false(result.ok)
        assert.is_truthy(result.detail:find('hook', 1, true))
    end)
end)

describe('aeterna_guard world_limits row', function()
    it('passes when the over-limit call is recorded and cancels follow observe', function()
        local config = guardConfig()
        local limits, counts = limitsStub(config)
        local env = boot({ config = config, limits = limits })

        local result = report(env, 'world_limits')
        assert.is_not_nil(result)
        assert.is_true(result.ok)
        assert.are.equal(config.explosion.perPlayer.max + 1, counts.explosion)
        assert.are.equal(config.entity.perPlayer.max + 1, counts.entity)
        assert.is_truthy(result.detail:find('explosion=observe', 1, true))
        assert.is_truthy(result.detail:find('entity=observe', 1, true))
    end)

    it('passes in enforce when both feeds cancel', function()
        local config = guardConfig()
        local limits = limitsStub(config, { cancelExplosion = true, cancelEntity = true })
        local env = boot({
            config = config,
            limits = limits,
            convars = {
                aeterna_guard_mode_explosion = 'enforce',
                aeterna_guard_mode_entity = 'enforce',
            },
        })

        local result = report(env, 'world_limits')
        assert.is_not_nil(result)
        assert.is_true(result.ok)
        assert.is_truthy(result.detail:find('explosion=enforce', 1, true))
        assert.is_truthy(result.detail:find('entity=enforce', 1, true))
    end)

    it('fails when an over-limit feed is not recorded', function()
        local config = guardConfig()
        local limits = limitsStub(config, { record = false })
        local env = boot({ config = config, limits = limits })

        local result = report(env, 'world_limits')
        assert.is_not_nil(result)
        assert.is_false(result.ok)
        assert.is_truthy(result.detail:find('explosion', 1, true))
    end)
end)

describe('aeterna_guard command_tiers row', function()
    it('passes when the fake source is blocked and the console runs', function()
        local env = boot()
        natives.stub('IsPlayerAceAllowed', function() return false end)

        local result = report(env, 'command_tiers')
        assert.is_not_nil(result)
        assert.is_true(result.ok)
        assert.are.equal('ace blocked; console ran', result.detail)
    end)

    it('fails when the built command does not check the tier', function()
        local env = boot()
        local original = AeternaGuard._selftestCommand
        AeternaGuard._selftestCommand = function(_, _, handler)
            return function(src, args) handler(tonumber(src) or 0, args) end
        end

        local result = report(env, 'command_tiers')
        AeternaGuard._selftestCommand = original
        assert.is_not_nil(result)
        assert.is_false(result.ok)
    end)
end)

describe('aeterna_guard channel_targeted row', function()
    it('sends the presser one ping and one result and leaves the server to judge', function()
        local env = boot({ players = { [5] = 'Presser', [6] = 'Bystander' } })

        natives.fire('aeterna_core:selftestStarted', 'run-channel', PREFIX .. 'channel_targeted', { a = 5 })

        local sent = natives.emitted('client', 'aeterna_guard:cl:selftestPing')
        assert.are.equal(2, #sent)
        for i = 1, #sent do
            assert.are.equal(5, sent[i].target)
        end

        assert.are.equal('run-channel', sent[1].args[1])
        assert.are.equal('ping', sent[1].args[2])
        assert.are.equal(2, sent[1].args.n)

        assert.are.equal('run-channel', sent[2].args[1])
        assert.are.equal('result', sent[2].args[2])
        assert.are.equal(3, sent[2].args.n)
        assert.are.equal(1, sent[2].args[3].sent)
        assert.is_true(sent[2].args[3].broadcastRefused)

        assert.are.equal(0, #env.reports)
    end)
end)
