-- aeterna_firsthour server storage (docs/specs/aeterna_firsthour.md § Storage, § Progress).
-- Server-side resource KVP only: one JSON progress record per character key and the install time.

FirsthourStore = {}
local M = FirsthourStore

M.PROGRESS = 'aeterna_firsthour:progress:v1:'
M.INSTALLED = 'aeterna_firsthour:installedAt:v1'

local function nativeKvp()
    return {
        get = function(key) return GetResourceKvpString(key) end,
        set = function(key, value) SetResourceKvp(key, value) end,
        del = function(key) DeleteResourceKvp(key) end,
    }
end

M.kv = nativeKvp()

-- Tests pass a { get, set, del } table here; nil restores the natives.
function M.useKv(kvp)
    M.kv = kvp or nativeKvp()
    return M.kv
end

local function warn(msg, fields)
    if type(AeternaCore) == 'table' and type(AeternaCore.log) == 'table'
        and type(AeternaCore.log.warn) == 'function' then
        AeternaCore.log.warn(msg, fields)
    end
end

local function playerOf(src)
    if type(AeternaCore) ~= 'table' or type(AeternaCore.fw) ~= 'table'
        or type(AeternaCore.fw.player) ~= 'function' then
        return nil
    end
    local ok, player = pcall(AeternaCore.fw.player, src)
    return ok and player or nil
end

-- The spec's character key: the framework citizen id when loaded, else the license identifier.
function M.who(src)
    local player = playerOf(src)
    if type(player) == 'table' and type(player.citizenid) == 'string' and player.citizenid ~= '' then
        return 'cid:' .. player.citizenid
    end
    local ok, license = pcall(GetPlayerIdentifierByType, src, 'license')
    if ok and type(license) == 'string' and license ~= '' then
        return 'lic:' .. license
    end
    return nil
end

function M.load(who)
    if type(who) ~= 'string' or who == '' then return nil end
    local raw = M.kv.get(M.PROGRESS .. who)
    if type(raw) ~= 'string' or raw == '' then return nil end
    local ok, record = pcall(json.decode, raw)
    if not ok or type(record) ~= 'table' then
        warn('aeterna_firsthour: progress record is not valid JSON', { who = who })
        return nil
    end
    return record
end

function M.save(who, record)
    if type(who) ~= 'string' or who == '' or type(record) ~= 'table' then return false end
    local ok, encoded = pcall(json.encode, record)
    if not ok or type(encoded) ~= 'string' then return false end
    M.kv.set(M.PROGRESS .. who, encoded)
    return true
end

function M.delete(who)
    if type(who) ~= 'string' or who == '' then return false end
    M.kv.del(M.PROGRESS .. who)
    return true
end

-- Write the install time the first time only, then keep it forever (§ New characters).
function M.installedAt(now)
    local stored = tonumber(M.kv.get(M.INSTALLED))
    local value, write = FirsthourProgress.installedAt(stored, now)
    if write then
        M.kv.set(M.INSTALLED, tostring(value))
    end
    return value, write
end

return M
