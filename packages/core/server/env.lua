-- aeterna_core env: server edition, gamename and voice capability (server only).

AeternaCore = AeternaCore or {}

local warnedUnknown = false

local function warn(msg, fields)
    if AeternaCore.log and type(AeternaCore.log.warn) == 'function' then
        AeternaCore.log.warn(msg, fields)
    end
end

local function readGamename()
    local ok, value = pcall(function() return GetConvar('gamename', '') end)
    if not ok or type(value) ~= 'string' then return '' end
    -- FiveM Legacy leaves gamename unset (measured on FXServer 38435); Enhanced answers gta5enhanced.
    if value == '' then return 'gta5' end
    return value
end

local function resourceStarted(name)
    if type(GetResourceState) ~= 'function' then return false end
    local ok, state = pcall(GetResourceState, name)
    return ok and state == 'started'
end

-- Check the five FiveM Enhanced voice channel natives without _G[computed].
local function hasVoiceChannels()
    return type(CreateVoiceChannel) == 'function'
        and type(AddPlayerToVoiceChannel) == 'function'
        and type(RemovePlayerFromVoiceChannel) == 'function'
        and type(SetPlayerMutedInVoiceChannel) == 'function'
        and type(DeleteVoiceChannel) == 'function'
end

AeternaCore.env = {}

local function gamename()
    return readGamename()
end
AeternaCore.env.gamename = gamename

local function edition()
    local raw = readGamename()
    if raw == 'gta5enhanced' then return 'enhanced' end
    if raw == 'gta5' then return 'legacy' end
    if not warnedUnknown then
        warnedUnknown = true
        warn('unknown gamename; expected gta5enhanced or gta5', { gamename = raw })
    end
    return 'unknown'
end
AeternaCore.env.edition = edition

local function voice()
    if edition() == 'enhanced' then
        return hasVoiceChannels() and 'channels' or 'none'
    end
    return resourceStarted('pma-voice') and 'pma' or 'none'
end
AeternaCore.env.voice = voice

exports('env_edition', function()
    local ok, value = pcall(edition)
    return (ok and type(value) == 'string') and value or 'unknown'
end)

exports('env_gamename', function()
    local ok, value = pcall(gamename)
    return (ok and type(value) == 'string') and value or ''
end)

exports('env_voice', function()
    local ok, value = pcall(voice)
    return (ok and type(value) == 'string') and value or 'none'
end)
