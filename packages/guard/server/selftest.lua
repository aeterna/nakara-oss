-- server/selftest.lua -- registers the aeterna_guard self-tests with aeterna_core and answers the rows
-- (docs/specs/aeterna_guard.md § Self-tests). Slice 1 covers event_pipeline, modes_default, audit_record
-- and server_cfg; slice 2 adds money_caps, world_limits and command_tiers; slice 3 adds the client-owned
-- channel_targeted row.

local PREFIX = 'aeterna_guard.'
local MODE_CHECKS = { 'event', 'explosion', 'entity', 'entity_model', 'money', 'command' }
local FAKE_SRC = 2147483646
local AUDIT_CHECK = 'selftest_audit'
local CHANNEL_TEST = 'aeterna_guard.channel_targeted'
local CHANNEL_PING = 'aeterna_guard:cl:selftestPing'
local eventSeq = 0
local commandSeq = 0

local function localeText(key, fallback)
    if type(AeternaCore) == 'table' and type(AeternaCore.t) == 'function' then
        local ok, text = pcall(AeternaCore.t, key)
        if ok and type(text) == 'string' and text ~= '' and text ~= key then
            return text
        end
    end
    return fallback
end

-- Drive the wrapper that guard.event builds without touching live natives or modes: _selftestEvent takes
-- its source and mode directly and never registers a net event, so nothing is left behind on the server.
local function eventPipeline(runId)
    if type(AeternaGuard) ~= 'table'
        or type(AeternaGuard._selftestEvent) ~= 'function' then
        return false, 'AeternaGuard missing'
    end

    eventSeq = eventSeq + 1
    local eventName = ('aeterna_guard:st:%s:%d'):format(tostring(runId), eventSeq)
    local schema = {
        type = 'table',
        fields = { n = { type = 'number', integer = true } },
        extra = false,
    }
    local opts = { rate = { max = 10, windowMs = 10000 } }
    local seen = {}
    local realHandler = function(_, payload)
        seen[#seen + 1] = type(payload) == 'table' and payload.n or 'bad'
    end

    -- A synthetic id that is never a connected player. Event mode is forced to enforce so the rate check
    -- rejects the 11th call; AeternaGuard.mode('event') itself is left unchanged.
    local guarded = AeternaGuard._selftestEvent(eventName, schema, opts, realHandler, {
        src = FAKE_SRC,
        mode = 'enforce',
    })
    if type(guarded) ~= 'function' then
        return false, 'event registration failed'
    end

    local ranOk = pcall(function()
        guarded({ n = 'not-a-number' })
        for i = 1, 11 do
            guarded({ n = i })
        end
    end)

    if not ranOk then
        return false, 'event call failed'
    end
    if #seen ~= 10 then
        return false, ('handler ran %d times, expected 10'):format(#seen)
    end
    for i = 1, 10 do
        if seen[i] ~= i then
            return false, 'handler saw the wrong payload'
        end
    end
    return true, 'schema and rate rejected; handler ran 10 times'
end

local function modesDefault()
    if type(AeternaGuard) ~= 'table' or type(AeternaGuard.mode) ~= 'function' then
        return false, 'AeternaGuard.mode missing'
    end
    local enforce = {}
    for i = 1, #MODE_CHECKS do
        local check = MODE_CHECKS[i]
        local mode = AeternaGuard.mode(check)
        if mode ~= 'observe' and mode ~= 'enforce' then
            return false, 'invalid mode for ' .. check
        end
        if mode == 'enforce' then
            enforce[#enforce + 1] = check
        end
    end
    if #enforce == 0 then
        return true, 'all observe'
    end
    return true, 'enforce: ' .. table.concat(enforce, ', ')
end

local function auditRecord(runId)
    if type(AeternaGuard) ~= 'table' or type(AeternaGuard.audit) ~= 'function' then
        return false, 'AeternaGuard.audit missing'
    end
    if type(GuardAudit) ~= 'table' or type(GuardAudit.list) ~= 'function' then
        return false, 'GuardAudit.list missing'
    end

    local detailText = ('selftest audit %s'):format(tostring(runId):sub(1, 32))
    local wrote = pcall(AeternaGuard.audit, AUDIT_CHECK, 0, detailText, {
        action = 'recorded',
        subject = 'selftest',
    })
    if not wrote then
        return false, 'audit write failed'
    end

    local list = GuardAudit.list(1, AUDIT_CHECK)
    if type(list) ~= 'table' or #list < 1 then
        return false, 'audit record missing'
    end
    local record = list[1]
    local required = { 'id', 'at', 'check', 'mode', 'action', 'src', 'name', 'resource', 'subject', 'detail' }
    for i = 1, #required do
        if record[required[i]] == nil then
            return false, 'audit field missing: ' .. required[i]
        end
    end

    local limits = { id = 16, check = 32, name = 32, resource = 64, subject = 96, detail = 200, license = 64 }
    for key, limit in pairs(limits) do
        local value = record[key]
        if value ~= nil and (type(value) ~= 'string' or #value > limit) then
            return false, 'audit field too long: ' .. key
        end
    end
    if type(record.at) ~= 'number' or type(record.src) ~= 'number' then
        return false, 'audit numeric field invalid'
    end
    if record.mode ~= 'observe' and record.mode ~= 'enforce' then
        return false, 'audit mode invalid'
    end
    if record.check ~= AUDIT_CHECK then
        return false, 'audit check mismatch'
    end
    if type(record.detail) ~= 'string' or record.detail:find('table:', 1, true) then
        return false, 'audit detail is not text'
    end
    return true, 'audit record fields within limits'
end

local function serverCfg()
    local differing = {}

    local scriptHook = GetConvar('sv_scriptHookAllowed', '0')
    if type(scriptHook) ~= 'string' then
        scriptHook = ''
    end
    if scriptHook ~= '0' then
        differing[#differing + 1] = 'sv_scriptHookAllowed'
    end

    local entityLockdown = GetConvar('sv_entityLockdown', 'relaxed')
    if type(entityLockdown) ~= 'string' then
        entityLockdown = ''
    end
    if entityLockdown ~= 'relaxed' then
        differing[#differing + 1] = 'sv_entityLockdown'
    end

    if #differing == 0 then
        return true, localeText('guard.cfg.matches', 'Guard config matches the recommended block.')
    end
    local names = table.concat(differing, ', ')
    local prefix = localeText('guard.cfg.differs', 'Guard config differs:')
    return true, prefix .. ' ' .. names
end

local function moneyCaps()
    if type(GuardMoney) ~= 'table' or type(GuardMoney.capCheck) ~= 'function' then
        return false, 'GuardMoney missing'
    end
    if GuardMoney.hookRegistered ~= true then
        return false, 'money hook not registered'
    end
    if type(Config) ~= 'table' or type(Config.money) ~= 'table' then
        return false, 'Config.money missing'
    end

    local perCall = type(Config.money.perCall) == 'table' and Config.money.perCall or {}
    local perWindow = type(Config.money.perWindow) == 'table' and Config.money.perWindow or {}
    local callCap = tonumber(perCall.cash)
    local windowCap = tonumber(perWindow.cash)
    if not callCap or callCap <= 0 then
        return false, 'Config.money.perCall.cash missing'
    end
    if not windowCap or windowCap <= 0 then
        return false, 'Config.money.perWindow.cash missing'
    end

    local callAllowed = GuardMoney.capCheck('test:a', {}, callCap + 1)
    if callAllowed ~= false then
        return false, 'perCall cap not enforced'
    end

    -- A fake ledger already at the window cap: a small move must still be refused.
    local fullWindow = { { account = 'cash', delta = windowCap } }
    local windowAllowed = GuardMoney.capCheck('test:a', fullWindow, 1)
    if windowAllowed ~= false then
        return false, 'perWindow cap not enforced'
    end

    local smallAllowed = GuardMoney.capCheck('test:a', {}, 1)
    if smallAllowed ~= true then
        return false, 'small amount refused'
    end

    return true, 'caps enforced', { restored = (GuardMoney.hookRegistered == true) }
end

local function perPlayerMax(section)
    local config = type(Config) == 'table' and Config[section] or nil
    local window = type(config) == 'table' and config.perPlayer or nil
    local max = type(window) == 'table' and tonumber(window.max) or nil
    if not max or max < 1 then
        max = 1
    end
    return math.floor(max)
end

local function worldLimits()
    if type(GuardLimits) ~= 'table'
        or type(GuardLimits.feedExplosion) ~= 'function'
        or type(GuardLimits.feedEntity) ~= 'function' then
        return false, 'GuardLimits missing'
    end
    if type(AeternaGuard) ~= 'table' or type(AeternaGuard.mode) ~= 'function' then
        return false, 'AeternaGuard.mode missing'
    end

    -- 'test' is a fake sender, never a real player id, so no live player is counted or cancelled.
    local explosionResult
    for _ = 1, perPlayerMax('explosion') + 1 do
        explosionResult = GuardLimits.feedExplosion('test', {})
    end
    if type(explosionResult) ~= 'table' or explosionResult.recorded ~= true then
        return false, 'explosion over-limit not recorded'
    end
    local explosionMode = AeternaGuard.mode('explosion')
    if explosionResult.cancel ~= (explosionMode == 'enforce') then
        return false, 'explosion cancel does not match ' .. tostring(explosionMode)
    end

    local entityResult
    for _ = 1, perPlayerMax('entity') + 1 do
        entityResult = GuardLimits.feedEntity('test', 1)
    end
    if type(entityResult) ~= 'table' or entityResult.recorded ~= true then
        return false, 'entity over-limit not recorded'
    end
    local entityMode = AeternaGuard.mode('entity')
    if entityResult.cancel ~= (entityMode == 'enforce') then
        return false, 'entity cancel does not match ' .. tostring(entityMode)
    end

    return true, ('explosion=%s entity=%s'):format(explosionMode, entityMode)
end

local function commandTiers()
    if type(AeternaGuard) ~= 'table' or type(AeternaGuard._selftestCommand) ~= 'function' then
        return false, 'AeternaGuard._selftestCommand missing'
    end

    commandSeq = commandSeq + 1
    local name = ('aeterna_guard_st_%d'):format(commandSeq)
    local ran = 0
    local fn = AeternaGuard._selftestCommand(name, 'admin', function()
        ran = ran + 1
    end)
    if type(fn) ~= 'function' then
        return false, 'command build failed'
    end

    -- An unconnected fake source has no ACE, so the handler must not run.
    fn(FAKE_SRC, {})
    if ran ~= 0 then
        return false, 'handler ran without ace'
    end

    -- The console (source 0) is allowed to run every tier.
    fn(0, {})
    if ran ~= 1 then
        return false, 'console handler did not run'
    end

    return true, 'ace blocked; console ran'
end

local SERVER_TESTS = {
    event_pipeline = eventPipeline,
    modes_default = modesDefault,
    audit_record = auditRecord,
    server_cfg = serverCfg,
    money_caps = moneyCaps,
    world_limits = worldLimits,
    command_tiers = commandTiers,
}

local REGISTRATIONS = {
    { 'event_pipeline', 'headless' },
    { 'modes_default', 'headless' },
    { 'audit_record', 'headless' },
    { 'server_cfg', 'headless' },
    { 'money_caps', 'mock' },
    { 'world_limits', 'headless' },
    { 'command_tiers', 'headless' },
}
for i = 1, #REGISTRATIONS do
    local entry = REGISTRATIONS[i]
    exports.aeterna_core:addSelftest(entry[1], { kind = entry[2], players = 1, destructive = false })
end
-- The ped row is judged by the presser's client: the server only sends a ping and a result line.
exports.aeterna_core:addSelftest('channel_targeted', {
    kind = 'ped', players = 1, destructive = false, timeout = 15000,
})

AddEventHandler('aeterna_core:selftestStarted', function(runId, name, ctx)
    if GetInvokingResource() ~= 'aeterna_core' then return end -- only core starts a test
    if name ~= CHANNEL_TEST then return end
    if type(AeternaGuard) ~= 'table'
        or type(AeternaGuard.channel) ~= 'table'
        or type(AeternaGuard.channel.send) ~= 'function' then
        return
    end

    local src = type(ctx) == 'table' and tonumber(ctx.a) or nil
    local sent = AeternaGuard.channel.send(CHANNEL_PING, { src }, runId, 'ping')
    local refused = AeternaGuard.channel.send(CHANNEL_PING, -1, runId, 'ping') == 0
    AeternaGuard.channel.send(CHANNEL_PING, { src }, runId, 'result', {
        sent = sent,
        broadcastRefused = refused,
    })
end)

AddEventHandler('aeterna_core:selftest', function(runId, name)
    if GetInvokingResource() ~= 'aeterna_core' then return end -- only core runs tests
    if type(name) ~= 'string' or name:sub(1, #PREFIX) ~= PREFIX then return end
    local test = SERVER_TESTS[name:sub(#PREFIX + 1)]
    if not test then return end

    local called, ok, detail, extra = pcall(test, runId)
    if not called then
        ok, detail, extra = false, 'selftest error', nil
    end
    if type(detail) ~= 'string' then
        detail = ''
    end
    -- A mock row is accepted by aeterna_core only when it receives { restored = true } as the 5th argument.
    exports.aeterna_core:reportSelftest(runId, name, ok == true, detail, extra)
end)
