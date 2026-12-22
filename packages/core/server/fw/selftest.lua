-- aeterna_core fw self-tests: fw_player and fw_money_roundtrip (server only).
-- Both are ped rows: core fires selftestStarted before the ped test goes to the presser, and only the
-- presser's client report counts, so the result is sent to that client.

local PLAYER = 'aeterna_core.fw_player'
local MONEY = 'aeterna_core.fw_money_roundtrip'
local REASON = 'aeterna_core:selftest'

exports.aeterna_core:addSelftest('fw_player', { kind = 'ped', players = 1, timeout = 15000 })
exports.aeterna_core:addSelftest('fw_money_roundtrip', { kind = 'ped', players = 1, destructive = true, timeout = 15000 })

local function testPlayer(src)
    local p = AeternaCore.fw.player(src)
    if type(p) ~= 'table' then return 'fail', 'fw.player returned nothing' end
    local missing = {}
    local function need(ok, field)
        if not ok then missing[#missing + 1] = field end
    end
    need(type(p.src) == 'number', 'src')
    need(type(p.citizenid) == 'string' and p.citizenid ~= '', 'citizenid')
    need(type(p.name) == 'string', 'name')
    if AeternaCore.fw.name() ~= 'standalone' then
        local job = type(p.job) == 'table' and p.job or {}
        need(type(job.name) == 'string', 'job.name')
        need(type(job.label) == 'string', 'job.label')
        need(type(job.grade) == 'number', 'job.grade')
        need(type(job.gradeLabel) == 'string', 'job.gradeLabel')
        need(type(job.onDuty) == 'boolean', 'job.onDuty')
    end
    if #missing > 0 then return 'fail', 'fw.player is missing: ' .. table.concat(missing, ', ') end
    return 'pass', 'fw.player ok'
end

local function testMoney(src, runId)
    local fw = AeternaCore.fw
    if fw.name() == 'standalone' then return 'skip', 'unsupported' end
    if not AeternaCore.selftest.mayWrite(runId, MONEY) then return 'skip', 'writes not allowed' end

    local start, errStart = fw.money.get(src, 'cash')
    if type(start) ~= 'number' then return 'fail', 'get failed: ' .. tostring(errStart) end
    local added, errAdd = fw.money.add(src, 'cash', 1, REASON)
    if not added then return 'fail', 'add failed: ' .. tostring(errAdd) end

    local after, errAfter = fw.money.get(src, 'cash')
    -- An unchanged balance means nothing was paid, so removing would take the player's own cash.
    if after == start then
        return 'fail', ('add: balance %s, expected %s'):format(after, start + 1)
    end
    local removed, errRemove = fw.money.remove(src, 'cash', 1, REASON)
    if not removed then return 'fail', 'remove failed: ' .. tostring(errRemove) .. '; 1 cash was left' end
    if type(after) ~= 'number' then return 'fail', 'get after add failed: ' .. tostring(errAfter) end
    if after ~= start + 1 then return 'fail', ('add: balance %s, expected %s'):format(after, start + 1) end

    local final, errFinal = fw.money.get(src, 'cash')
    if type(final) ~= 'number' then return 'fail', 'get after remove failed: ' .. tostring(errFinal) end
    if final ~= start then return 'fail', ('remove: balance %s, expected %s'):format(final, start) end
    return 'pass', 'add+remove cash=1'
end

AddEventHandler('aeterna_core:selftestStarted', function(runId, name, ctx)
    local invoker = GetInvokingResource()
    if invoker ~= nil and invoker ~= 'aeterna_core' then return end -- only core runs tests
    if name ~= PLAYER and name ~= MONEY then return end
    local src = tonumber(ctx and ctx.a)
    if not src then return end
    local session = AeternaCore.session(src)
    -- Core sends the test to the client after this handler returns; a result sent now would be dropped.
    SetTimeout(0, function()
        if not AeternaCore.sessionValid(src, session) then return end
        local state, detail
        if name == PLAYER then
            state, detail = testPlayer(src)
        else
            state, detail = testMoney(src, runId)
        end
        TriggerClientEvent('aeterna_core:cl:selftestServer', src, runId, name, state, detail)
    end)
end)
