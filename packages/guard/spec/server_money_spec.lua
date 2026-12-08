-- server_money_spec.lua -- aeterna_guard money caps and ledger (docs/specs/aeterna_guard.md § guard.money).
-- Uses the real core import, the guard library and the money server file under the devkit harness.

local natives = require('helpers.natives')

local CORE = 'packages/core/import.lua'
local CONFIG = 'packages/guard/config.lua'
local LIB = 'packages/guard/lib/server.lua'
local MONEY = 'packages/guard/server/money.lua'

local clock = 1000

local function boot(opts)
    opts = opts or {}
    natives.reset({
        resource = 'aeterna_guard',
        side = 'server',
        convars = opts.convars or {},
        players = opts.players or { [1] = 'Alice', [2] = 'Bob' },
    })
    -- Specs run in one Lua state: start every test with a fresh core, config and guard as well.
    AeternaCore = nil
    AeternaCoreLogic = nil
    Locales = nil
    AeternaGuard = nil
    GuardMoney = nil
    Config = nil

    assert(loadfile(CORE))()
    clock = opts.now or 1000
    AeternaCore.time.now = function() return clock end
    if opts.warn then
        AeternaCore.log.warn = function(message, fields)
            opts.warn(message, fields)
        end
    end

    assert(loadfile(CONFIG))()
    assert(loadfile(LIB))()

    local hooks = {}
    if opts.setMoneyCheck ~= false then
        AeternaCore.fw.setMoneyCheck = function(fn)
            hooks[#hooks + 1] = fn
            return true
        end
    end
    if opts.coreHook then
        natives.stub_export('aeterna_core', 'fw_set_money_check', opts.coreHook)
    end

    assert(loadfile(MONEY))()

    natives.track_global('AeternaCore')
    natives.track_global('AeternaCoreLogic')
    natives.track_global('Locales')
    natives.track_global('AeternaGuard')
    natives.track_global('GuardMoney')
    natives.track_global('Config')
    return GuardMoney, hooks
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

local function fireChanged(fields)
    natives.fire('aeterna_core:fw:moneyChanged', fields)
end

local function addCash(src, delta, reason)
    fireChanged({ src = src, account = 'cash', delta = delta, reason = reason or 'test', balance = 0 })
end

--------------------------------------------------------------------------------
-- Hook registration
--------------------------------------------------------------------------------

describe('GuardMoney hook registration', function()
    it('registers the pre-check once through AeternaCore.fw.setMoneyCheck', function()
        local guard, hooks = boot()

        assert.are.equal(1, #hooks)
        assert.is_true(guard.hookRegistered)
    end)

    it('registers through core export when the local hook setter is absent', function()
        local names = {}
        local guard = boot({
            setMoneyCheck = false,
            coreHook = function(name)
                names[#names + 1] = name
                return true
            end,
        })

        assert.are.same({ 'aeterna_guard' }, names)
        assert.is_true(guard.hookRegistered)
    end)
end)

--------------------------------------------------------------------------------
-- Pre-check caps
--------------------------------------------------------------------------------

describe('GuardMoney pre-check perCall', function()
    it('allows exactly perCall and records nothing', function()
        local _, hooks = boot()
        local check = hooks[1]

        assert.is_true(check(1, 'cash', 50000, 'reward'))
        assert.are.equal(0, #records())
    end)

    it('allows over perCall in observe and records cap_call', function()
        local _, hooks = boot()
        local check = hooks[1]

        local ok, err = check(1, 'cash', 50001, 'reward')

        assert.is_true(ok)
        assert.is_nil(err)
        local record = lastRecord()
        assert.are.equal('money', record.check)
        assert.are.equal('observe', record.mode)
        assert.are.equal('recorded', record.action)
        assert.are.equal('cap_call', record.detail)
        assert.are.equal('cash', record.subject)
        assert.are.equal(1, record.src)
    end)

    it('follows the money mode convar over the global mode', function()
        local _, hooks = boot({
            convars = { aeterna_guard_mode = 'enforce', aeterna_guard_mode_money = 'observe' },
        })

        local ok, err = hooks[1](1, 'cash', 50001, 'reward')

        assert.is_true(ok)
        assert.is_nil(err)
        assert.are.equal('observe', lastRecord().mode)
    end)

    it('refuses over perCall in enforce and records blocked', function()
        local _, hooks = boot({ convars = { aeterna_guard_mode_money = 'enforce' } })
        local check = hooks[1]

        local ok, err = check(1, 'cash', 50001, 'reward')

        assert.is_false(ok)
        assert.are.equal('cap_call', err)
        local record = lastRecord()
        assert.are.equal('money', record.check)
        assert.are.equal('enforce', record.mode)
        assert.are.equal('blocked', record.action)
        assert.are.equal('cap_call', record.detail)
        assert.are.equal('cash', record.subject)
    end)

    it('allows over perCall when bypassed in enforce and records bypassed', function()
        local _, hooks = boot({ convars = { aeterna_guard_mode_money = 'enforce' } })
        natives.stub('IsPlayerAceAllowed', function(_, perm)
            return perm == 'aeterna.guard.bypass.money'
        end)

        local ok, err = hooks[1](1, 'cash', 50001, 'reward')

        assert.is_true(ok)
        assert.is_nil(err)
        local record = lastRecord()
        assert.are.equal('money', record.check)
        assert.are.equal('bypassed', record.action)
        assert.are.equal('cap_call via ace', record.detail)
        assert.are.equal('cash', record.subject)
    end)
end)

describe('GuardMoney pre-check perWindow', function()
    it('allows up to the window cap and then records cap_window in observe', function()
        local _, hooks = boot()
        local check = hooks[1]

        for _ = 1, 3 do
            addCash(1, 50000, 'reward')
        end
        assert.is_true(check(1, 'cash', 50000, 'reward'))
        assert.are.equal(0, #records())

        addCash(1, 50000, 'reward')
        local ok, err = check(1, 'cash', 1, 'reward')

        assert.is_true(ok)
        assert.is_nil(err)
        local record = lastRecord()
        assert.are.equal('money', record.check)
        assert.are.equal('observe', record.mode)
        assert.are.equal('recorded', record.action)
        assert.are.equal('cap_window', record.detail)
        assert.are.equal('cash', record.subject)
    end)

    it('refuses over the window cap in enforce and records blocked', function()
        local _, hooks = boot({ convars = { aeterna_guard_mode_money = 'enforce' } })
        local check = hooks[1]

        for _ = 1, 4 do
            addCash(1, 50000, 'reward')
        end
        local ok, err = check(1, 'cash', 1, 'reward')

        assert.is_false(ok)
        assert.are.equal('cap_window', err)
        local record = lastRecord()
        assert.are.equal('money', record.check)
        assert.are.equal('enforce', record.mode)
        assert.are.equal('blocked', record.action)
        assert.are.equal('cap_window', record.detail)
        assert.are.equal('cash', record.subject)
    end)

    it('keeps cash and bank windows separate', function()
        local _, hooks = boot({ convars = { aeterna_guard_mode_money = 'enforce' } })
        local check = hooks[1]

        for _ = 1, 4 do
            fireChanged({ src = 1, account = 'bank', delta = 250000, reason = 'pay', balance = 0 })
        end
        assert.is_true(check(1, 'cash', 1, 'reward'))

        local ok, err = check(1, 'bank', 1, 'pay')
        assert.is_false(ok)
        assert.are.equal('cap_window', err)
    end)
end)

describe('GuardMoney pre-check removals', function()
    it('never caps a removal in enforce', function()
        local _, hooks = boot({ convars = { aeterna_guard_mode_money = 'enforce' } })
        local check = hooks[1]

        assert.is_true(check(1, 'cash', -500000, 'fee'))
        assert.are.equal(0, #records())
    end)

    it('accepts the table form and ignores a removal op', function()
        local _, hooks = boot({ convars = { aeterna_guard_mode_money = 'enforce' } })
        local check = hooks[1]

        assert.is_true(check({ src = 1, account = 'cash', amount = 500000, op = 'remove', reason = 'fee' }))
        assert.are.equal(0, #records())
    end)
end)

--------------------------------------------------------------------------------
-- Ledger
--------------------------------------------------------------------------------

describe('GuardMoney.ledger', function()
    it('appends moneyChanged and returns newest-first copies', function()
        local guard = boot()

        clock = 2000
        fireChanged({
            src = 1, account = 'cash', delta = 100, reason = 'a', balance = 100, resource = 'demo_resource',
        })
        clock = 2001
        fireChanged({ src = 1, account = 'bank', delta = -25, reason = 'b', balance = 75 })

        local list = guard.ledger(1)
        assert.are.equal(2, #list)
        assert.are.equal(-25, list[1].delta)
        assert.are.equal('b', list[1].reason)
        assert.are.equal('bank', list[1].account)
        assert.are.equal(2001, list[1].at)
        assert.are.equal('', list[1].resource)
        assert.are.equal(100, list[2].delta)
        assert.are.equal('a', list[2].reason)
        assert.are.equal('cash', list[2].account)
        assert.are.equal(2000, list[2].at)
        assert.are.equal('demo_resource', list[2].resource)

        list[1].delta = 999
        assert.are.equal(-25, guard.ledger(1)[1].delta)
    end)

    it('keeps at most 50 entries per player and honours the limit', function()
        local guard = boot()

        for i = 1, 55 do
            clock = 3000 + i
            addCash(1, i, 'reward')
        end

        local list = guard.ledger(1)
        assert.are.equal(50, #list)
        assert.are.equal(55, list[1].delta)
        assert.are.equal(6, list[50].delta)

        local five = guard.ledger(1, 5)
        assert.are.equal(5, #five)
        assert.are.equal(55, five[1].delta)
        assert.are.equal(51, five[5].delta)

        assert.are.equal(0, #guard.ledger(1, 0))
    end)

    it('drops entries older than the window when it appends', function()
        local guard = boot()

        clock = 1000
        addCash(1, 10, 'old')
        clock = 1701
        addCash(1, 1, 'new')

        local list = guard.ledger(1)
        assert.are.equal(1, #list)
        assert.are.equal(1, list[1].delta)
        assert.are.equal('new', list[1].reason)
    end)

    it('does not return entries older than the window', function()
        local guard = boot()

        clock = 1000
        addCash(1, 10, 'old')
        clock = 1701

        assert.are.equal(0, #guard.ledger(1))
    end)

    it('ignores entries older than the window in the window total', function()
        local _, hooks = boot()
        Config.money.perCall.cash = 1000
        Config.money.perWindow.cash = 1000

        clock = 1000
        addCash(1, 1000, 'old')
        clock = 1701

        local ok, err = hooks[1](1, 'cash', 1000, 'reward')
        assert.is_true(ok)
        assert.is_nil(err)
        assert.are.equal(0, #records())
    end)

    it('clears only the dropped player', function()
        local guard = boot()

        addCash(1, 10, 'a')
        addCash(2, 20, 'b')
        assert.are.equal(1, #guard.ledger(1))
        assert.are.equal(1, #guard.ledger(2))

        natives.fire('playerDropped', 1)

        assert.are.equal(0, #guard.ledger(1))
        assert.are.equal(1, #guard.ledger(2))
    end)
end)

--------------------------------------------------------------------------------
-- Change records
--------------------------------------------------------------------------------

describe('GuardMoney moneyChanged records', function()
    it('records every add over perCall in observe and in enforce', function()
        for _, mode in ipairs({ 'observe', 'enforce' }) do
            boot({ convars = { aeterna_guard_mode_money = mode } })

            addCash(1, 50001, 'big')

            local record = lastRecord()
            assert.are.equal('money', record.check)
            assert.are.equal(mode, record.mode)
            assert.are.equal('recorded', record.action)
            assert.are.equal('cap_call', record.detail)
            assert.are.equal('cash', record.subject)
            assert.are.equal(1, record.src)
        end
    end)

    it('does not record an add at or below perCall', function()
        boot()

        addCash(1, 50000, 'ok')

        assert.are.equal(0, #records())
    end)
end)

--------------------------------------------------------------------------------
-- Pure capCheck
--------------------------------------------------------------------------------

describe('GuardMoney.capCheck', function()
    it('returns cap_call over perCall without writing a record', function()
        local guard = boot()
        local before = #records()

        local ok, err = guard.capCheck('cash', {}, 50001)

        assert.is_false(ok)
        assert.are.equal('cap_call', err)
        assert.are.equal(before, #records())
    end)

    it('returns cap_window from a fake ledger without touching the real one', function()
        local guard = boot()
        clock = 5000
        local entries = {
            { at = 4900, account = 'cash', delta = 100000, reason = 'a', resource = '' },
            { at = 4950, account = 'cash', delta = 99999, reason = 'b', resource = '' },
        }
        local before = #records()

        local ok, err = guard.capCheck('cash', entries, 2)

        assert.is_false(ok)
        assert.are.equal('cap_window', err)
        assert.are.equal(before, #records())
        assert.are.equal(100000, entries[1].delta)
        assert.are.equal(0, #guard.ledger(1))
    end)

    it('allows a change that exactly meets the window cap', function()
        local guard = boot()
        clock = 5000

        local ok, err = guard.capCheck('cash', {
            { at = 5000, account = 'cash', delta = 150000, reason = 'a', resource = '' },
        }, 50000)

        assert.is_true(ok)
        assert.is_nil(err)
    end)

    it('takes the account from a fake key or from the fake entries', function()
        local guard = boot()
        clock = 5000
        local entries = {
            { at = 5000, account = 'cash', delta = 199999, reason = 'a', resource = '' },
        }

        local ok, err = guard.capCheck('test:a', entries, 2)
        assert.is_false(ok)
        assert.are.equal('cap_window', err)
    end)
end)

--------------------------------------------------------------------------------
-- Exports
--------------------------------------------------------------------------------

describe('GuardMoney exports', function()
    it('exposes moneyLedger and the core aeterna_money_check hook', function()
        boot({ convars = { aeterna_guard_mode_money = 'enforce' } })
        local bucket = natives.exports_of('aeterna_guard')

        assert.is_function(bucket.moneyLedger)
        assert.is_function(bucket.aeterna_money_check)

        addCash(1, 42, 'reward')
        assert.are.equal(1, #bucket.moneyLedger(1))

        local ok, err = bucket.aeterna_money_check(1, 'cash', 50001, 'reward')
        assert.is_false(ok)
        assert.are.equal('cap_call', err)
    end)
end)
