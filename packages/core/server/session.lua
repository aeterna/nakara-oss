-- aeterna_core session: opaque per-connection ids that never repeat across drops or restarts (server only).

AeternaCore = AeternaCore or {}

local ID_CHARS = '0123456789abcdefghijklmnopqrstuvwxyz'
local sessions = {}
local leaving = {} -- id of a dropping player, per server ID, until the tick ends or the next one joins
local seq = 0

local function randomPart()
    local chars = {}
    for i = 1, 8 do
        local idx = math.random(1, #ID_CHARS)
        chars[i] = ID_CHARS:sub(idx, idx)
    end
    return table.concat(chars)
end

local function encodeBase36(n)
    local out, v = '', n
    repeat
        local rem = v % 36
        out = ID_CHARS:sub(rem + 1, rem + 1) .. out
        v = math.floor(v / 36)
    until v == 0
    return out
end

-- Clock and uptime keep two starts apart even when the random seed repeats.
local bootPrefix = 's' .. encodeBase36(os.time()) .. '.' .. encodeBase36(GetGameTimer()) .. '.' .. randomPart()

local function normalizeSrc(src)
    if type(src) ~= 'number' and type(src) ~= 'string' then return nil end
    local id = tonumber(src)
    if type(id) ~= 'number' or id ~= id or id == math.huge or id == -math.huge then return nil end
    if math.floor(id) ~= id or id <= 0 then return nil end
    return id
end

local function isConnected(id)
    if not id or type(GetPlayerName) ~= 'function' then return false end
    local ok, name = pcall(GetPlayerName, id)
    return ok and type(name) == 'string' and name ~= ''
end

local function newId()
    seq = seq + 1
    return bootPrefix .. '-' .. encodeBase36(seq)
end

local function session(src)
    local id = normalizeSrc(src)
    if id and leaving[id] then return leaving[id] end
    if not id or not isConnected(id) then
        if id then sessions[id] = nil end
        return nil
    end
    if sessions[id] == nil then sessions[id] = newId() end
    return sessions[id]
end
AeternaCore.session = session

local function sessionValid(src, sessionId)
    if type(sessionId) ~= 'string' or sessionId == '' then return false end
    local id = normalizeSrc(src)
    if not id or not isConnected(id) then
        if id then sessions[id] = nil end
        return false
    end
    return sessions[id] ~= nil and sessions[id] == sessionId
end
AeternaCore.sessionValid = sessionValid

AddEventHandler('playerDropped', function()
    local id = normalizeSrc(source)
    if not id then return end
    -- GetPlayerName still answers here, so a later handler's session(src) must not open a new id that the next
    -- player would inherit. It gets the leaving player's own id, which sessionValid never accepts again.
    local old = sessions[id] or newId()
    leaving[id], sessions[id] = old, nil
    SetTimeout(0, function()
        if leaving[id] == old then leaving[id] = nil end
    end)
end)

AddEventHandler('playerJoining', function()
    local id = normalizeSrc(source)
    if id then leaving[id] = nil end
end)

exports('session', function(src)
    local ok, value = pcall(session, src)
    return (ok and type(value) == 'string') and value or nil
end)

exports('session_valid', function(src, sessionId)
    local ok, value = pcall(sessionValid, src, sessionId)
    return ok and value == true
end)
