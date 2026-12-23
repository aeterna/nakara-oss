-- fw_money_hooks_spec.lua -- the 0.3 money hooks of the aeterna_core fw bridge: the post-move event,
-- the one pre-check hook (core function and cross-resource export), fail-open, stop clearing, and fw_detect.

local natives = require('helpers.natives')
local resource = require('helpers.resource')

local HERE = debug.getinfo(1, 'S').source:match('^@(.*)/[^/]*$') or '.'
local DIR = HERE .. '/..'

local function load_fw(convars, started)
    natives.reset({ resource = 'aeterna_core', side = 'server', convars = convars or {} })
    rawset(_G, 'AeternaCore', nil)
    natives.spy('RegisterCommand')
    natives.stub('GetResourceState', function(name) return (started or {})[name] and 'started' or 'missing' end)
    resource.load_resource(DIR, 'server')
    return AeternaCore
end

local function fake_adapter(balance)
    local adapter = { balance = balance or 0 }
    function adapter.player(src)
        return { src = src, citizenid = 'fake', name = 'Fake', job = { name = 'unemployed', label = 'Unemployed', grade = 0, gradeLabel = '', onDuty = false } }
    end
    function adapter.moneyGet() return adapter.balance end
    function adapter.moneyAdd(_src, _account, amount)
        adapter.balance = adapter.balance + amount
        return true
    end
    function adapter.moneyRemove(_src, _account, amount)
        if adapter.balance < amount then return false, 'insufficient' end
        adapter.balance = adapter.balance - amount
        return true
    end
    function adapter.itemCount() return 0 end
    function adapter.itemAdd() return true end
    function adapter.itemRemove() return true end
    return adapter
end

local function use_fake(core, balance)
    local adapter = fake_adapter(balance)
    core._fwAdapters.standalone = adapter
    return adapter
end

local function capture_warns(core)
    local warns = {}
    core.log.warn = function(msg, fields) warns[#warns + 1] = { msg = msg, fields = fields } end
    return warns
end

-- Simulate the resource FiveM reports as calling the export.
local function as(who)
    natives.stub('GetInvokingResource', function() return who end)
end

describe('aeterna_core fw money hooks', function()
    it('fires moneyChanged after an add and a remove with the balance after the move', function()
        local core = load_fw()
        local adapter = use_fake(core, 100)
        local events = {}
        AddEventHandler('aeterna_core:fw:moneyChanged', function(p) events[#events + 1] = p end)

        assert.is_true(core.fw.money.add(1, 'cash', 25, 'reward'))
        assert.are.same({ src = 1, account = 'cash', delta = 25, reason = 'reward', balance = 125 }, events[1])

        assert.is_true(core.fw.money.remove(1, 'bank', 5, 'fee'))
        assert.are.same({ src = 1, account = 'bank', delta = -5, reason = 'fee', balance = 120 }, events[2])

        assert.are.equal(2, #events)
        assert.are.equal(120, adapter.balance)
    end)

    it('refuses a move when the core pre-check returns false and fires no event', function()
        local core = load_fw()
        local adapter = use_fake(core, 10)
        local seen
        assert.is_true(core.fw.setMoneyCheck(function(src, account, delta, reason)
            seen = { src, account, delta, reason }
            return false, 'cap'
        end))
        local events = 0
        AddEventHandler('aeterna_core:fw:moneyChanged', function() events = events + 1 end)

        local ok, err = core.fw.money.add(7, 'cash', 5, 'test')
        assert.is_false(ok)
        assert.are.equal('refused', err)
        assert.are.same({ 7, 'cash', 5, 'test' }, seen)
        assert.are.equal(10, adapter.balance)
        assert.are.equal(0, events)
    end)

    it('keeps one hook and refuses a second registration with one warn', function()
        local core = load_fw()
        use_fake(core, 10)
        local warns = capture_warns(core)
        assert.is_true(core.fw.setMoneyCheck(function() return true end))
        local ok, err = core.fw.setMoneyCheck(function() return true end)
        assert.is_false(ok)
        assert.are.equal('taken', err)
        assert.are.equal(1, #warns)
    end)

    it('lets a move through when the hook raises, with one warn per resource', function()
        local core = load_fw()
        local adapter = use_fake(core, 10)
        local warns = capture_warns(core)
        assert.is_true(core.fw.setMoneyCheck(function() error('hook broke') end))

        assert.is_true(core.fw.money.add(1, 'cash', 5, 'one'))
        assert.is_true(core.fw.money.add(1, 'cash', 5, 'two'))
        assert.are.equal(20, adapter.balance)
        assert.are.equal(1, #warns)
    end)

    it('calls the cross-resource check export and clears it when that resource stops', function()
        local core = load_fw()
        local adapter = use_fake(core, 10)
        local calls = 0
        natives.stub_export('aeterna_guard', 'aeterna_money_check', function()
            calls = calls + 1
            return false, 'cap'
        end)
        as('aeterna_guard')
        assert.is_true(exports.aeterna_core:fw_set_money_check('aeterna_guard'))

        local ok, err = core.fw.money.add(1, 'cash', 5, 'test')
        assert.is_false(ok)
        assert.are.equal('refused', err)
        assert.are.equal(1, calls)
        assert.are.equal(10, adapter.balance)

        natives.fire('onResourceStop', 'aeterna_guard')
        assert.is_true(core.fw.money.add(1, 'cash', 5, 'test'))
        assert.are.equal(1, calls)
        assert.are.equal(15, adapter.balance)
        assert.is_true(exports.aeterna_core:fw_set_money_check(nil))
    end)

    it('refuses a hook name that is not the invoking resource and installs nothing', function()
        local core = load_fw()
        local adapter = use_fake(core, 10)
        local warns = capture_warns(core)
        local calls = 0
        natives.stub_export('aeterna_guard', 'aeterna_money_check', function()
            calls = calls + 1
            return false, 'cap'
        end)
        as('aeterna_evil')

        local ok, err = exports.aeterna_core:fw_set_money_check('aeterna_guard')
        assert.is_false(ok)
        assert.are.equal('not_owner', err)
        assert.are.equal(1, #warns)

        assert.is_true(core.fw.money.add(1, 'cash', 5, 'test'))
        assert.are.equal(15, adapter.balance)
        assert.are.equal(0, calls)
    end)

    it('refuses another resource taking over the hook by registering its own name', function()
        local core = load_fw()
        use_fake(core, 10)
        local warns = capture_warns(core)
        local calls = 0
        natives.stub_export('aeterna_guard', 'aeterna_money_check', function()
            calls = calls + 1
            return false, 'cap'
        end)
        as('aeterna_guard')
        assert.is_true(exports.aeterna_core:fw_set_money_check('aeterna_guard'))

        as('aeterna_evil')
        local ok, err = exports.aeterna_core:fw_set_money_check('aeterna_evil')
        assert.is_false(ok)
        assert.are.equal('taken', err)
        assert.are.equal(1, #warns)

        local moved, reason = core.fw.money.add(1, 'cash', 5, 'test')
        assert.is_false(moved)
        assert.are.equal('refused', reason)
        assert.are.equal(1, calls)
    end)

    it('refuses another resource clearing the hook and keeps it active', function()
        local core = load_fw()
        local adapter = use_fake(core, 10)
        local calls = 0
        natives.stub_export('aeterna_guard', 'aeterna_money_check', function()
            calls = calls + 1
            return false, 'cap'
        end)
        as('aeterna_guard')
        assert.is_true(exports.aeterna_core:fw_set_money_check('aeterna_guard'))

        as('aeterna_evil')
        local ok, err = exports.aeterna_core:fw_set_money_check(nil)
        assert.is_false(ok)
        assert.are.equal('not_owner', err)

        local moved, reason = core.fw.money.add(1, 'cash', 5, 'test')
        assert.is_false(moved)
        assert.are.equal('refused', reason)
        assert.are.equal(10, adapter.balance)
        assert.are.equal(1, calls)
    end)

    it('lets the owning resource clear its hook', function()
        local core = load_fw()
        local adapter = use_fake(core, 10)
        local calls = 0
        natives.stub_export('aeterna_guard', 'aeterna_money_check', function()
            calls = calls + 1
            return false, 'cap'
        end)
        as('aeterna_guard')
        assert.is_true(exports.aeterna_core:fw_set_money_check('aeterna_guard'))

        assert.is_true(exports.aeterna_core:fw_set_money_check(nil))
        assert.is_true(core.fw.money.add(1, 'cash', 5, 'test'))
        assert.are.equal(15, adapter.balance)
        assert.are.equal(0, calls)
    end)

    it('treats a nil invoker as aeterna_core, which can own its own hook but not another name', function()
        local core = load_fw()
        use_fake(core, 10)
        local warns = capture_warns(core)
        natives.stub('GetInvokingResource', function() return nil end)

        local ok, err = exports.aeterna_core:fw_set_money_check('aeterna_guard')
        assert.is_false(ok)
        assert.are.equal('not_owner', err)
        assert.are.equal(1, #warns)

        assert.is_true(exports.aeterna_core:fw_set_money_check('aeterna_core'))
        assert.is_true(exports.aeterna_core:fw_set_money_check(nil))
    end)

    it('fires playerLoaded once for players online when core starts', function()
        natives.reset({ resource = 'aeterna_core', side = 'server', convars = { aeterna_framework = 'esx' },
            players = { [1] = 'Alice', [2] = 'Bob' } })
        rawset(_G, 'AeternaCore', nil)
        natives.spy('RegisterCommand')
        natives.stub('GetResourceState', function() return 'started' end)
        natives.stub_export('es_extended', 'getSharedObject', function()
            -- Player 2 is still choosing a character.
            return { GetPlayerFromId = function(src) return src == 1 and { identifier = 'char1:abc' } or nil end }
        end)
        resource.load_resource(DIR, 'server')
        local seen = {}
        AddEventHandler('aeterna_core:fw:playerLoaded', function(src) seen[#seen + 1] = src end)
        assert.are.same({}, seen)
        natives.advance(0)
        assert.are.same({ 1 }, seen)
        natives.fire('esx:playerLoaded', 1, {})
        natives.advance(100)
        assert.are.same({ 1 }, seen)
    end)

    it('registers the fw_detect self-test and reports the detected framework', function()
        load_fw()
        local row
        for _, r in ipairs(exports.aeterna_core:listSelftests()) do
            if r.name == 'aeterna_core.fw_detect' then row = r end
        end
        assert.is_not_nil(row)
        assert.are.equal('headless', row.kind)
        assert.are.equal(1, row.players)
        assert.is_false(row.destructive)

        local judged
        for _, r in ipairs(exports.aeterna_core:runSelftests()) do
            if r.name == 'aeterna_core.fw_detect' then judged = r end
        end
        assert.are.same({ 'PASS', 'standalone' }, { judged.state, judged.detail })
    end)
end)
