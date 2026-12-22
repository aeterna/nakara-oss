-- fw_selftest_spec.lua -- busted tests for the fw_player and fw_money_roundtrip self-tests.

local natives = require('helpers.natives')
local resource = require('helpers.resource')

local HERE = debug.getinfo(1, 'S').source:match('^@(.*)/[^/]*$') or '.'
local PLAYER, MONEY = 'aeterna_core.fw_player', 'aeterna_core.fw_money_roundtrip'

local function load_core(framework)
    natives.reset({ resource = 'aeterna_core', side = 'server', players = { [1] = 'Alice' },
        convars = { aeterna_framework = framework, aeterna_core_allow_destructive = 'true', sv_master1 = '' } })
    rawset(_G, 'AeternaCore', nil)
    natives.spy('RegisterCommand')
    natives.stub('GetResourceState', function() return 'started' end)
    resource.load_resource(HERE .. '/..', 'server')
end

-- A qbx adapter whose money answers can be overridden.
local function fake_qbx(overrides)
    local a = { balance = 100 }
    function a.player(src)
        return { src = src, citizenid = 'ABC', name = 'Alice',
            job = { name = 'police', label = 'Police', grade = 2, gradeLabel = 'Officer', onDuty = false } }
    end
    function a.moneyGet() return a.balance end
    function a.moneyAdd(_, _, n) a.balance = a.balance + n return true end
    function a.moneyRemove(_, _, n) a.balance = a.balance - n return true end
    for k, v in pairs(overrides or {}) do a[k] = v end
    AeternaCore._fwAdapters.qbx = a
    return a
end

-- Starts a run for player 1 and returns the state and detail the server sent for that row.
local function result(name)
    assert(exports.aeterna_core:startRun({ by = 1, only = { name } }))
    natives.advance(100)
    local sent = natives.emitted('client', 'aeterna_core:cl:selftestServer')
    assert.are.equal(1, #sent)
    assert.are.equal(name, sent[1].args[2])
    return sent[1].args[3], sent[1].args[4]
end

describe('aeterna_core fw self-tests', function()
    it('registers fw_player and a destructive fw_money_roundtrip', function()
        load_core('qbx')
        local rows = {}
        for _, r in ipairs(exports.aeterna_core:listSelftests()) do rows[r.name] = r end
        assert.are.same({ 'ped', 1, false }, { rows[PLAYER].kind, rows[PLAYER].players, rows[PLAYER].destructive })
        assert.are.same({ 'ped', 1, true }, { rows[MONEY].kind, rows[MONEY].players, rows[MONEY].destructive })
        local judged = {}
        for _, r in ipairs(exports.aeterna_core:runSelftests()) do judged[r.name] = r.state end
        assert.are.same({ 'GAP', 'GAP' }, { judged[PLAYER], judged[MONEY] })
    end)

    it('passes fw_player only with every field, and without a job in standalone', function()
        load_core('qbx')
        fake_qbx()
        assert.are.equal('pass', (result(PLAYER)))
        load_core('qbx')
        fake_qbx({ player = function(src) return { src = src, citizenid = 'ABC', name = 'Alice' } end })
        assert.are.equal('fail', (result(PLAYER)))
        load_core('standalone')
        AeternaCore._fwAdapters.standalone.player = function(src) return { src = src, citizenid = 'x', name = 'Alice' } end
        assert.are.equal('pass', (result(PLAYER)))
    end)

    it('passes the money round trip and leaves the balance as it was', function()
        load_core('qbx')
        local a = fake_qbx()
        assert.are.equal('pass', (result(MONEY)))
        assert.are.equal(100, a.balance)
    end)

    it('fails the money round trip when add answers framework', function()
        load_core('qbx')
        fake_qbx({ moneyAdd = function() return false, 'framework' end })
        assert.are.same({ 'fail', 'add failed: framework' }, { result(MONEY) })
    end)

    it('fails when the balance did not change after a successful answer', function()
        load_core('qbx')
        local removed = 0
        fake_qbx({ moneyAdd = function() return true end,
            moneyRemove = function() removed = removed + 1 return true end })
        assert.are.same({ 'fail', 'add: balance 100, expected 101' }, { result(MONEY) })
        assert.are.equal(0, removed)
    end)

    it('says 1 cash was left when remove fails or is refused by the money check', function()
        load_core('qbx')
        fake_qbx({ moneyRemove = function() return false, 'framework' end })
        assert.are.same({ 'fail', 'remove failed: framework; 1 cash was left' }, { result(MONEY) })
        load_core('qbx')
        fake_qbx()
        AeternaCore.fw.setMoneyCheck(function(_, _, delta) return delta > 0 end)
        assert.are.same({ 'fail', 'remove failed: refused; 1 cash was left' }, { result(MONEY) })
    end)

    it("the presser's client gets the test before its result", function()
        load_core('qbx')
        fake_qbx()
        result(MONEY)
        local order = {}
        for _, e in ipairs(natives.emitted('client')) do
            if e.name == 'aeterna_core:cl:selftest' or e.name == 'aeterna_core:cl:selftestServer' then
                order[#order + 1] = e.name
            end
        end
        assert.are.same({ 'aeterna_core:cl:selftest', 'aeterna_core:cl:selftestServer' }, order)
    end)

    it('writes nothing when the presser is replaced before the next tick', function()
        load_core('qbx')
        local a = fake_qbx({ moneyAdd = function() error('wrote') end })
        local reads = 0
        a.moneyGet = function() reads = reads + 1 return a.balance end
        AddEventHandler('aeterna_core:selftestStarted', function() natives.remove_player(1) end)
        assert(exports.aeterna_core:startRun({ by = 1, only = { MONEY } }))
        natives.advance(100)
        assert.are.equal(0, reads)
        assert.are.equal(0, #natives.emitted('client', 'aeterna_core:cl:selftestServer'))
    end)

    it('skips money in standalone', function()
        load_core('standalone')
        assert.are.same({ 'skip', 'unsupported' }, { result(MONEY) })
    end)
end)
