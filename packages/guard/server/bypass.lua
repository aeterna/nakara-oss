-- @aeterna_guard/server/bypass.lua -- framework group bypass check (O1)
-- (docs/specs/aeterna_guard.md § Bypass (O1)).

local VALID_CHECKS = {
    event = true,
    explosion = true,
    entity = true,
    entity_model = true,
    money = true,
    command = true,
}

local function groupHasCheck(groups, group, check)
    local list = groups[group]
    if type(list) ~= 'table' then
        return false
    end
    for i = 1, #list do
        if list[i] == '*' or list[i] == check then
            return true
        end
    end
    return false
end

exports('groupBypass', function(src, check)
    if not VALID_CHECKS[check] then
        return false
    end
    local numeric = tonumber(src)
    if not numeric or numeric <= 0 then
        return false
    end
    numeric = math.floor(numeric)

    local groups = type(Config) == 'table' and type(Config.bypass) == 'table' and Config.bypass.groups
    if type(groups) ~= 'table' or next(groups) == nil or exports == nil then
        return false
    end

    local ok, group = pcall(function()
        return exports.aeterna_core:fw_group(numeric)
    end)
    if not ok or type(group) ~= 'string' or group == '' then
        return false
    end
    return groupHasCheck(groups, group, check)
end)
