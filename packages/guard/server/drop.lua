-- @aeterna_guard/server/drop.lua -- disconnect message builder (O6)
-- (docs/specs/aeterna_guard.md § Disconnect message (O6)).

local MAX_BYTES = 250
local MAX_CONTACT_CHARS = 120

local function configError(message)
    if type(AeternaCore) == 'table' and type(AeternaCore.log) == 'table'
        and type(AeternaCore.log.error) == 'function' then
        AeternaCore.log.error(message)
    else
        print(message)
    end
end

local function validateDropConfig()
    if type(Config) ~= 'table' then
        Config = {}
    end
    if type(Config.drop) ~= 'table' then
        if Config.drop ~= nil then
            configError('invalid Config.drop; using default')
        end
        Config.drop = { contact = '' }
        return
    end
    if type(Config.drop.contact) ~= 'string' then
        if Config.drop.contact ~= nil then
            configError('invalid Config.drop.contact; using default')
        end
        Config.drop.contact = ''
        return
    end
    Config.drop.contact = AeternaCore.text.clean(Config.drop.contact, MAX_CONTACT_CHARS)
end

local function fitBytes(text, limit)
    if #text <= limit then
        return text
    end
    local lo, hi = 0, AeternaCore.text.len(text)
    local best = ''
    while lo <= hi do
        local mid = math.floor((lo + hi) / 2)
        local candidate = AeternaCore.text.cut(text, mid)
        if #candidate <= limit then
            best = candidate
            lo = mid + 1
        else
            hi = mid - 1
        end
    end
    return best
end

local function buildDropText(id)
    local head
    if type(id) == 'string' and id ~= '' then
        head = AeternaCore.t('guard.drop.message', { code = id })
    else
        head = AeternaCore.t('guard.drop.nocode')
    end
    head = fitBytes(head, MAX_BYTES)

    local contact = type(Config) == 'table' and type(Config.drop) == 'table' and Config.drop.contact or ''
    if type(contact) ~= 'string' or contact == '' then
        return head
    end

    local fullTail = AeternaCore.t('guard.drop.contact', { contact = contact })
    if #head + #fullTail <= MAX_BYTES then
        return head .. fullTail
    end

    -- Cut the contact part first on UTF-8 boundaries so the code sentence stays intact.
    local lo, hi = 1, AeternaCore.text.len(contact)
    local bestTail = ''
    while lo <= hi do
        local mid = math.floor((lo + hi) / 2)
        local part = AeternaCore.text.cut(contact, mid)
        if part ~= '' then
            local tail = AeternaCore.t('guard.drop.contact', { contact = part })
            if #head + #tail <= MAX_BYTES then
                bestTail = tail
                lo = mid + 1
            else
                hi = mid - 1
            end
        else
            lo = mid + 1
        end
    end

    return head .. bestTail
end

validateDropConfig()

if exports ~= nil then
    exports('dropText', buildDropText)
end
