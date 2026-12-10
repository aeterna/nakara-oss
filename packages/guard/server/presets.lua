-- @aeterna_guard/server/presets.lua -- mode-only presets and aeterna_guard_preset (O7).

local CHECKS = { 'event', 'explosion', 'entity', 'entity_model', 'money', 'command' }

local PRESETS = {
    watch = {
        drop = false,
        modes = { event = 'observe', explosion = 'observe', entity = 'observe', entity_model = 'observe', money = 'observe', command = 'observe' },
    },
    standard = {
        drop = false,
        modes = { event = 'enforce', explosion = 'observe', entity = 'observe', entity_model = 'observe', money = 'observe', command = 'enforce' },
    },
    strict = {
        drop = true,
        modes = { event = 'enforce', explosion = 'enforce', entity = 'observe', entity_model = 'observe', money = 'enforce', command = 'enforce' },
    },
}

GuardPresets = PRESETS

local function tell(src, message)
    local numeric = tonumber(src) or 0
    if numeric <= 0 then print(message) return end
    TriggerClientEvent('chat:addMessage', numeric, { args = { message } })
end

local function presetCommand(src, args)
    local name = type(args) == 'table' and type(args[1]) == 'string' and args[1]:match('^%s*(.-)%s*$'):lower() or ''
    local preset = PRESETS[name]
    if not preset then tell(src, AeternaCore.t('guard.preset.usage')) return end

    tell(src, AeternaCore.t('guard.preset.header', { name = name }))
    for i = 1, #CHECKS do
        local check = CHECKS[i]
        tell(src, 'set aeterna_guard_mode_' .. check .. ' "' .. preset.modes[check] .. '"')
    end
    tell(src, 'set aeterna_guard_drop "' .. tostring(preset.drop) .. '"')
end

AeternaGuard.command('aeterna_guard_preset', 'admin', presetCommand)
