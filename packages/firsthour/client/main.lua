-- aeterna_firsthour client: asks the server for the path state, draws the corner tracker, the hint toast and the
-- finish line, opens the checklist command and key mapping, and confirms a skip before the server applies it. The
-- client never decides that a step is done: cl:state and cl:done are the server's answers
-- (docs/specs/aeterna_firsthour.md § Events (network), § NUI messages, § Commands and keys).

local KINDS = type(FirsthourLogic) == 'table' and FirsthourLogic.KINDS
    or { 'time', 'near', 'item', 'job', 'command', 'event' }

local DISTANCE_MS = 1000

local LOCALE_KEYS = {
    'firsthour.distance',
    'firsthour.finished',
    'firsthour.reward.given',
    'firsthour.reward.unavailable',
    'firsthour.step.done',
    'firsthour.step.current',
    'firsthour.step.later',
}

-- The server sends text, never step config (spec § Events (network)). The optional done/reward/allowSkip fields
-- carry what the checklist and tracker need; a state that is not 'active' only asks the tracker to hide.
local STATE_SCHEMA = { type = 'table', extra = false, fields = {
    state = { type = 'string', maxLen = 16 },
    index = { type = 'number', integer = true, min = 0, max = 12 },
    total = { type = 'number', integer = true, min = 0, max = 12 },
    step = { type = 'string', maxLen = 32, optional = true },
    title = { type = 'string', maxLen = 64 },
    hint = { type = 'string', maxLen = 120, optional = true },
    kind = { type = 'string', optional = true, enum = KINDS },
    target = { type = 'table', optional = true, extra = false, fields = {
        x = { type = 'number' },
        y = { type = 'number' },
        z = { type = 'number' },
    } },
    done = { type = 'array', optional = true, maxItems = 12, items = { type = 'string', maxLen = 64 } },
    reward = { type = 'string', maxLen = 200, optional = true },
    allowSkip = { type = 'boolean', optional = true },
} }

local DONE_SCHEMA = { type = 'table', extra = false, fields = {
    finished = { type = 'boolean' },
    reward = { type = 'string', enum = { 'given', 'unavailable', 'none' } },
} }

local localeReady = false
local helloSent = false
local lastState = nil
local trackerSession = 0

local function translate(key, vars)
    if AeternaCore and type(AeternaCore.t) == 'function' then
        return AeternaCore.t(key, vars)
    end
    if Locales and Locales.en and Locales.en[key] then
        return Locales.en[key]
    end
    return key
end

local function logDebug(msg, fields)
    if AeternaCore and AeternaCore.log and type(AeternaCore.log.debug) == 'function' then
        AeternaCore.log.debug(msg, fields)
    end
end

local function sendUi(msg)
    if type(SendNUIMessage) == 'function' then
        SendNUIMessage(msg)
    end
end

local function syncThemeAndLocale()
    if localeReady then return end
    if AeternaCore and type(AeternaCore.themeMessage) == 'function' then
        sendUi(AeternaCore.themeMessage())
    end
    local strings = {}
    for i = 1, #LOCALE_KEYS do
        local key = LOCALE_KEYS[i]
        strings[key] = translate(key)
    end
    sendUi({ type = 'locale', strings = strings })
    localeReady = true
end

-- Distance in metres to a near step's target, or nil when there is no usable target.
local function targetDistance(target)
    if type(target) ~= 'table' then return nil end
    local tx, ty, tz = tonumber(target.x), tonumber(target.y), tonumber(target.z)
    if not tx or not ty or not tz then return nil end
    if type(PlayerPedId) ~= 'function' or type(GetEntityCoords) ~= 'function' then return nil end
    local coords = GetEntityCoords(PlayerPedId())
    -- GetEntityCoords returns a vector3 on FiveM (type 'vector3', not 'table'), so read its fields behind
    -- pcall: a table, a vector3 or any other indexable value works, and an error or non-number is nil.
    local ok, dx, dy, dz = pcall(function()
        local cx, cy, cz = coords.x, coords.y, coords.z
        if type(cx) ~= 'number' or type(cy) ~= 'number' or type(cz) ~= 'number' then return nil end
        return cx - tx, cy - ty, cz - tz
    end)
    if not ok or type(dx) ~= 'number' or type(dy) ~= 'number' or type(dz) ~= 'number' then return nil end
    return math.sqrt(dx * dx + dy * dy + dz * dz)
end

local function trackerShow(state, distance)
    local msg = {
        type = 'tracker:show',
        index = state.index,
        total = state.total,
        title = state.title,
    }
    if type(state.hint) == 'string' and state.hint ~= '' then msg.hint = state.hint end
    if type(distance) == 'number' then msg.distance = distance end
    return msg
end

local function stopDistance()
    trackerSession = trackerSession + 1
end

local function startDistance(state)
    stopDistance()
    local session = trackerSession
    if not state or state.kind ~= 'near' or type(state.target) ~= 'table' then return end

    CreateThread(function()
        while lastState == state and trackerSession == session do
            local distance = targetDistance(state.target)
            if not distance then return end
            sendUi(trackerShow(state, math.floor(distance + 0.5)))
            Wait(DISTANCE_MS)
        end
    end)
end

local function showTracker(state)
    syncThemeAndLocale()
    local distance = nil
    if state.kind == 'near' then
        local metres = targetDistance(state.target)
        if metres then distance = math.floor(metres + 0.5) end
    end
    sendUi(trackerShow(state, distance))
    startDistance(state)
end

local function hideTracker()
    stopDistance()
    sendUi({ type = 'tracker:hide' })
end

-- A hint is drawn by this package's own page as a toast (spec § Events, firsthour:hint); the tracker line stays.
local function showHint(payload)
    if type(payload) ~= 'table' or type(payload.text) ~= 'string' then return end
    local text = payload.text
    if AeternaCore and AeternaCore.text and type(AeternaCore.text.clean) == 'function' then
        text = AeternaCore.text.clean(text, 120)
    else
        text = text:match('^%s*(.-)%s*$') or ''
        if #text > 120 then text = text:sub(1, 120) end
    end
    if text == '' then return end
    syncThemeAndLocale()
    sendUi({ type = 'toast:hint', text = text })
end

AddEventHandler('aeterna_firsthour:hint', showHint)

RegisterNetEvent('aeterna_firsthour:cl:state', function(payload)
    local ok, err, state = AeternaCore.validate(payload, STATE_SCHEMA)
    if not ok then
        logDebug('aeterna_firsthour:cl:state dropped', { err = err })
        return
    end
    lastState = state

    if state.state ~= 'active' then
        hideTracker()
        return
    end

    if type(state.hint) == 'string' and state.hint ~= '' then
        TriggerEvent('aeterna_firsthour:hint', { text = state.hint, step = state.step or state.title })
    end

    if Config and Config.tracker == 'off' then
        hideTracker()
        return
    end
    showTracker(state)
end)

RegisterNetEvent('aeterna_firsthour:cl:done', function(payload)
    local ok, err, done = AeternaCore.validate(payload, DONE_SCHEMA)
    if not ok then
        logDebug('aeterna_firsthour:cl:done dropped', { err = err })
        return
    end
    stopDistance()
    lastState = nil
    syncThemeAndLocale()
    sendUi({ type = 'tracker:done', finished = done.finished, reward = done.reward })
end)

-- One hello per session, on resource start or the first spawn (spec § Events (network): sv:hello asks for
-- cl:state after the client starts). The server rate-limits it at 2 / 5000 ms.
local function sendHelloOnce()
    if helloSent then return end
    helloSent = true
    TriggerServerEvent('aeterna_firsthour:sv:hello')
end

CreateThread(function()
    sendHelloOnce()
end)

AddEventHandler('onClientResourceStart', function(resName)
    if resName == GetCurrentResourceName() then
        sendHelloOnce()
    end
end)

AddEventHandler('playerSpawned', sendHelloOnce)

-- The checklist is a uikit panel: the server builds it and opens it with exports.aeterna_uikit:open(src, spec)
-- (spec § NUI messages). sv:hello is the resource's one declared client -> server request, so opening refreshes
-- the state and lets the server show the panel; the client never builds or completes a step itself.
local function openChecklist()
    TriggerServerEvent('aeterna_firsthour:sv:hello', { open = true })
    local state = lastState
    if type(state) == 'table' and type(state.hint) == 'string' and state.hint ~= '' then
        TriggerEvent('aeterna_firsthour:hint', { text = state.hint, step = state.step or state.title })
    end
end

RegisterCommand('aeterna_firsthour_open', openChecklist, false)
RegisterCommand('+aeterna_firsthour_open', openChecklist, false)
RegisterCommand('-aeterna_firsthour_open', function() end, false)

if AeternaCore and type(AeternaCore.key) == 'function' then
    AeternaCore.key('+aeterna_firsthour_open', 'firsthour.key.open')
elseif type(RegisterKeyMapping) == 'function' then
    RegisterKeyMapping('+aeterna_firsthour_open', translate('firsthour.key.open'), 'keyboard', '')
end

-- The checklist's skip button asks with uikit's own confirm (client export) and only then sends sv:skip, so the
-- server still owns the decision and the record (spec § NUI messages, § Events (network)).
local function requestSkip()
    if Config and Config.allowSkip == false then return false end
    if lastState and lastState.allowSkip == false then return false end
    local ok, accepted = pcall(function()
        return exports.aeterna_uikit:confirm({
            title = translate('firsthour.skip'),
            body = translate('firsthour.skip.confirm'),
            confirm = translate('firsthour.skip'),
        })
    end)
    if not ok or accepted ~= true then return false end
    TriggerServerEvent('aeterna_firsthour:sv:skip', { confirm = true })
    return true
end

exports('skip', requestSkip)

-- The panel's skip button is server-owned: uikit asks this client to confirm, and requestSkip sends sv:skip only
-- after the player accepts (spec § NUI messages, § Events (network)).
RegisterNetEvent('aeterna_firsthour:cl:confirmSkip', function()
    requestSkip()
end)
