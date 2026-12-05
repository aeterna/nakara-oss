-- server/selftest.lua -- registers the aeterna_guard headless self-tests with aeterna_core and answers the
-- headless rows (docs/specs/aeterna_guard.md § Self-tests). Slice 1 covers event_pipeline, modes_default,
-- audit_record and server_cfg; later slices extend SERVER_TESTS.

local PREFIX = 'aeterna_guard.'
local MODE_CHECKS = { 'event', 'explosion', 'entity', 'money', 'command' }
local FAKE_SRC = 2147483646
local AUDIT_CHECK = 'selftest_audit'
local eventSeq = 0

local function localeText(key, fallback)
    if type(AeternaCore) == 'table' and type(AeternaCore.t) == 'function' then
        local ok, text = pcall(AeternaCore.t, key)
        if ok and type(text) == 'string' and text ~= '' and text ~= key then
            return text
        end
    end
    return fallback
end

-- Drive the wrapper that guard.event builds without leaving a throwaway net event behind: capture the
-- handler from RegisterNetEvent and do not forward that one registration.
local function eventPipeline(runId)
    if type(AeternaGuard) ~= 'table'
        or type(AeternaGuard.event) ~= 'function'
        or type(AeternaGuard.reloadModes) ~= 'function' then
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

    local realRegister = RegisterNetEvent
    local guarded
    RegisterNetEvent = function(name, handler)
        if name == eventName then
            guarded = handler
            return
        end
        return realRegister(name, handler)
    end
    local registeredOk, registered = pcall(AeternaGuard.event, eventName, schema, opts, realHandler)
    RegisterNetEvent = realRegister
    if not registeredOk or registered ~= true or type(guarded) ~= 'function' then
        return false, 'event registration failed'
    end

    -- The wrapper reads the event source from the source global and the name from GetPlayerName. Use a
    -- synthetic id that is never a connected player and make that synthetic id look connected only for the
    -- duration of the test. Event mode is forced to enforce so the rate check rejects the 11th call.
    local previousSource = source
    local realGetPlayerName = GetPlayerName
    local realGetConvar = GetConvar
    source = FAKE_SRC
    GetPlayerName = function(id)
        if id == FAKE_SRC then
            return 'selftest'
        end
        return realGetPlayerName(id)
    end
    GetConvar = function(name, default)
        if name == 'aeterna_guard_mode_event' then
            return 'enforce'
        end
        return realGetConvar(name, default)
    end
    pcall(AeternaGuard.reloadModes)

    local ranOk = pcall(function()
        guarded({ n = 'not-a-number' })
        for i = 1, 11 do
            guarded({ n = i })
        end
    end)

    GetConvar = realGetConvar
    GetPlayerName = realGetPlayerName
    source = previousSource
    pcall(AeternaGuard.reloadModes)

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

local SERVER_TESTS = {
    event_pipeline = eventPipeline,
    modes_default = modesDefault,
    audit_record = auditRecord,
    server_cfg = serverCfg,
}

local HEADLESS = { 'event_pipeline', 'modes_default', 'audit_record', 'server_cfg' }
for i = 1, #HEADLESS do
    exports.aeterna_core:addSelftest(HEADLESS[i], { kind = 'headless', players = 1, destructive = false })
end

AddEventHandler('aeterna_core:selftest', function(runId, name)
    if GetInvokingResource() ~= 'aeterna_core' then return end -- only core runs tests
    if type(name) ~= 'string' or name:sub(1, #PREFIX) ~= PREFIX then return end
    local test = SERVER_TESTS[name:sub(#PREFIX + 1)]
    if not test then return end

    local called, ok, detail = pcall(test, runId)
    if not called then
        ok, detail = false, 'selftest error'
    end
    if type(detail) ~= 'string' then
        detail = ''
    end
    exports.aeterna_core:reportSelftest(runId, name, ok == true, detail)
end)
