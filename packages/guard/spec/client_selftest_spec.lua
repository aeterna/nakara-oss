-- client_selftest_spec.lua -- aeterna_guard's channel_targeted client under the devkit harness: it buffers
-- the server's ping and result lines per runId and reports pass only for one ping and a matching result.

local natives = require('helpers.natives')

local CLIENT = 'packages/guard/client/selftest.lua'
local PING = 'aeterna_guard:cl:selftestPing'
local TEST_NAME = 'aeterna_guard.channel_targeted'

local function boot()
    natives.reset({ resource = 'aeterna_guard', side = 'client' })
    local reports = {}
    natives.stub_export('aeterna_core', 'reportSelftest', function(runId, name, status, detail)
        reports[#reports + 1] = {
            runId = runId, name = name, status = status, detail = detail,
        }
        return true
    end)
    natives.stub('GetInvokingResource', function() return 'aeterna_core' end)
    assert(loadfile(CLIENT))()
    return reports
end

local function goodResult()
    return { sent = 1, broadcastRefused = true }
end

describe('aeterna_guard channel_targeted client', function()
    it('passes with exactly one ping and a matching result', function()
        local reports = boot()

        natives.fire_net(PING, 0, 'run-1', 'ping')
        natives.fire_net(PING, 0, 'run-1', 'result', goodResult())
        natives.fire('aeterna_core:selftest', 'run-1', TEST_NAME)
        natives.advance(0)

        assert.are.equal(1, #reports)
        assert.are.equal('run-1', reports[1].runId)
        assert.are.equal(TEST_NAME, reports[1].name)
        assert.are.equal('pass', reports[1].status)
        assert.is_string(reports[1].detail)
    end)

    it('fails when two pings arrived', function()
        local reports = boot()

        natives.fire_net(PING, 0, 'run-2', 'ping')
        natives.fire_net(PING, 0, 'run-2', 'ping')
        natives.fire_net(PING, 0, 'run-2', 'result', goodResult())
        natives.fire('aeterna_core:selftest', 'run-2', TEST_NAME)
        natives.advance(0)

        assert.are.equal(1, #reports)
        assert.are.equal('fail', reports[1].status)
        assert.is_truthy(reports[1].detail:find('2', 1, true))
    end)

    it('fails after the wait when no result arrived', function()
        local reports = boot()

        natives.fire_net(PING, 0, 'run-3', 'ping')
        natives.fire('aeterna_core:selftest', 'run-3', TEST_NAME)
        natives.advance(0)
        assert.are.equal(0, #reports)

        natives.advance(5000)
        assert.are.equal(1, #reports)
        assert.are.equal('fail', reports[1].status)
        assert.is_truthy(reports[1].detail:find('no result', 1, true))
    end)
end)
