-- aeterna_pulse identity: the per-server salt and the salted license hash
-- (docs/specs/aeterna_pulse.md § Identity and hashing). The salt never leaves this resource:
-- it is not logged, sent or returned by any export.

PulseIdentity = {}

local SALT_KEY = 'aeterna_pulse:salt:v1'
local RESOURCE = GetCurrentResourceName()

local cachedSalt
local missingLogged = {}

local function isHex64(value)
    return type(value) == 'string' and #value == 64 and value:match('^[0-9a-fA-F]+$') ~= nil
end

-- Call this resource's own JS helper without letting an export error escape the server lane.
local function crypto(name, ...)
    local ok, value = pcall(function(...)
        return exports[RESOURCE][name](exports[RESOURCE], ...)
    end, ...)
    return ok and value or nil
end

-- 32 random bytes as hex, created on the first use and cached for the life of the resource.
function PulseIdentity.salt()
    if cachedSalt ~= nil then
        return cachedSalt
    end

    local stored = GetResourceKvpString(SALT_KEY)
    if isHex64(stored) then
        cachedSalt = stored
        return stored
    end

    local created = crypto('pulseRandomHex', 32)
    if type(created) ~= 'string' or created == '' then
        return nil
    end
    SetResourceKvp(SALT_KEY, created)
    cachedSalt = created
    return created
end

-- Lowercase hex SHA-256 of salt .. ':' .. value; nil for a non-string or an empty value.
function PulseIdentity.hash(value)
    if type(value) ~= 'string' or value == '' then
        return nil
    end
    local salt = PulseIdentity.salt()
    if not salt then
        return nil
    end
    local digest = crypto('pulseSha256', salt .. ':' .. value)
    if type(digest) ~= 'string' then
        return nil
    end
    return digest:lower()
end

-- The full 'license:<hex>' identifier for an online source, or nil. A missing license is
-- logged once per source, not on every lookup.
function PulseIdentity.player(src)
    local ok, license = pcall(GetPlayerIdentifierByType, src, 'license')
    if ok and type(license) == 'string' and license ~= '' then
        return license
    end

    local key = tostring(src)
    if not missingLogged[key] then
        missingLogged[key] = true
        if AeternaCore and AeternaCore.log and type(AeternaCore.log.debug) == 'function' then
            AeternaCore.log.debug('pulse: player has no license identifier; not recorded', { src = src })
        end
    end
    return nil
end

-- Input for the aeterna_pulse_hash command: an online server id (number or its string form)
-- hashes that player's license; a 'license:' string hashes the identifier itself.
function PulseIdentity.forLookup(arg)
    local src
    if type(arg) == 'number' then
        src = arg
    elseif type(arg) == 'string' then
        if arg:sub(1, 8) == 'license:' then
            return PulseIdentity.hash(arg)
        end
        src = tonumber(arg)
    else
        return nil
    end

    if not src or src ~= src or src < 1 or src % 1 ~= 0 then
        return nil
    end
    local license = PulseIdentity.player(src)
    return license and PulseIdentity.hash(license) or nil
end
