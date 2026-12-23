-- aeterna_firsthour server panel: builds the checklist spec and opens it through aeterna_uikit
-- (docs/specs/aeterna_firsthour.md § NUI messages, § Commands and keys; docs/specs/aeterna_uikit.md § Panels (server),
-- § Menu). The server owns the panel; the client only confirms a skip, which still goes through sv:skip.
--
-- server/*.lua load alphabetically, so FirsthourStore is nil while this file runs. It is only touched inside the
-- functions and handlers below, never at file top level.

FirsthourPanel = {}
local M = FirsthourPanel

-- panelId and session per player while this resource's checklist is the panel uikit has open.
local panels = {}

local function sessionOf(src)
    if type(AeternaCore) ~= 'table' or type(AeternaCore.session) ~= 'function' then
        return nil
    end
    local ok, value = pcall(AeternaCore.session, src)
    if ok and type(value) == 'string' and value ~= '' then
        return value
    end
    return nil
end

local function sessionValid(src, session)
    if type(AeternaCore) ~= 'table' or type(AeternaCore.session) ~= 'function' then
        return true
    end
    if type(AeternaCore.sessionValid) ~= 'function' then
        return false
    end
    local ok, valid = pcall(AeternaCore.sessionValid, src, session)
    return ok and valid == true
end

local function selfName()
    return type(GetCurrentResourceName) == 'function' and GetCurrentResourceName() or 'aeterna_firsthour'
end

local function translate(key, vars)
    if type(AeternaCore) == 'table' and type(AeternaCore.t) == 'function' then
        return AeternaCore.t(key, vars)
    end
    local text = (Locales and Locales.en and Locales.en[key]) or key
    if type(vars) == 'table' then
        text = text:gsub('{([%w_]+)}', function(k)
            local value = vars[k]
            return value ~= nil and tostring(value) or ('{' .. k .. '}')
        end)
    end
    return text
end

local function clean(value, maxLen)
    if type(value) ~= 'string' then
        return ''
    end
    if type(AeternaCore) == 'table' and type(AeternaCore.text) == 'table'
        and type(AeternaCore.text.clean) == 'function' then
        local ok, text = pcall(AeternaCore.text.clean, value, maxLen)
        if ok and type(text) == 'string' then
            return text
        end
    end
    local text = value:gsub('[%c]', ''):match('^%s*(.-)%s*$') or ''
    if maxLen and #text > maxLen then
        text = text:sub(1, maxLen)
    end
    return text
end

-- Validate Config once, as main.lua does: a bad config means there is no path to list.
local prepared = nil
local function config()
    if prepared ~= nil then
        return prepared or nil
    end
    local source = type(Config) == 'table' and Config or {}
    local ok, _, cleaned = FirsthourLogic.validateConfig({
        steps = source.steps,
        reward = source.reward,
    }, tonumber(source.maxRewardMoney) or 0)
    if not ok then
        prepared = false
        return nil
    end
    prepared = {
        steps = cleaned.steps,
        reward = cleaned.reward,
        allowSkip = source.allowSkip ~= false,
    }
    return prepared
end

local function recordFor(src)
    if type(FirsthourStore) ~= 'table' or type(FirsthourStore.who) ~= 'function' then
        return nil
    end
    local ok, who = pcall(FirsthourStore.who, src)
    if not ok or type(who) ~= 'string' then
        return nil
    end
    local loaded, record = pcall(FirsthourStore.load, who)
    if not loaded or type(record) ~= 'table' then
        return nil
    end
    return record
end

local function rewardText(reward)
    if type(reward) ~= 'table' then
        return nil
    end
    local parts = {}
    local money = reward.money
    if type(money) == 'table' and type(money.amount) == 'number' then
        parts[#parts + 1] = tostring(money.amount) .. ' ' .. tostring(money.account or 'cash')
    end
    if type(reward.items) == 'table' then
        for i = 1, #reward.items do
            local item = reward.items[i]
            if type(item) == 'table' and type(item.name) == 'string' then
                parts[#parts + 1] = tostring(item.count or 1) .. 'x ' .. item.name
            end
        end
    end
    if #parts == 0 then
        return nil
    end
    return table.concat(parts, ', ')
end

local META = {
    done = 'firsthour.step.done',
    current = 'firsthour.step.current',
    later = 'firsthour.step.later',
    unavailable = 'firsthour.step.unavailable',
}

local function fwName()
    local fw = type(AeternaCore) == 'table' and AeternaCore.fw or nil
    if type(fw) == 'table' and type(fw.name) == 'function' then
        local ok, name = pcall(fw.name)
        if ok and type(name) == 'string' then
            return name
        end
    end
    return 'standalone'
end

local function stepState(record, step, index)
    if FirsthourLogic.stepUnavailable(step.kind, fwName()) then
        return 'unavailable'
    end
    if type(record.done) == 'table' then
        for i = 1, #record.done do
            if record.done[i] == step.id then
                return 'done'
            end
        end
    end
    if record.state == 'active' and tonumber(record.step) == index then
        return 'current'
    end
    return 'later'
end

local function buildSpec(record, cfg)
    local items = {}
    for i = 1, #cfg.steps do
        local step = cfg.steps[i]
        if type(step) == 'table' and type(step.id) == 'string' then
            local state = stepState(record, step, i)
            items[#items + 1] = {
                id = 'step_' .. tostring(i),
                label = clean(translate(step.title), 60),
                meta = clean(translate(META[state]), 30),
                icon = state == 'done' and 'check' or nil,
            }
        end
    end

    local blocks = {
        { id = 'steps', type = 'list', items = items },
        { id = 'reward', type = 'text', label = clean(translate('firsthour.reward.line', {
            reward = rewardText(cfg.reward) or '-',
        }), 400) },
    }

    -- The skip button exists only for an active path with skipping enabled (§ Reward: a finished path is done).
    if record.state == 'active' and cfg.allowSkip ~= false then
        blocks[#blocks + 1] = { id = 'actions', type = 'buttons', items = {
            { id = 'skip', label = clean(translate('firsthour.skip'), 24), variant = 'danger' },
        } }
    end

    return {
        title = clean(translate('firsthour.panel.title'), 60),
        size = 'md',
        blocks = blocks,
    }
end

-- Build and open the checklist for one player. Returns the panelId uikit gave us, or nil.
function M.open(src)
    src = tonumber(src)
    if not src then
        return nil
    end
    local cfg = config()
    local record = recordFor(src)
    if not cfg or not record then
        panels[src] = nil
        return nil
    end

    local spec = buildSpec(record, cfg)
    local ok, panelId = pcall(function()
        return exports.aeterna_uikit:open(src, spec)
    end)
    if ok and type(panelId) == 'string' and panelId ~= '' then
        panels[src] = { id = panelId, session = sessionOf(src) }
        return panelId
    end
    return nil
end

-- Reopen an already open panel after the record changed (step completed, done, skip, reset).
function M.refresh(src)
    src = tonumber(src)
    if not src then
        return false
    end
    local panel = panels[src]
    if not panel then
        return false
    end
    if not sessionValid(src, panel.session) then
        panels[src] = nil
        return false
    end
    local panelId = panel.id

    local record = recordFor(src)
    if not record then
        pcall(function()
            exports.aeterna_uikit:close(src, panelId)
        end)
        panels[src] = nil
        return false
    end

    M.open(src)
    return true
end

local function registerMenu()
    pcall(function()
        exports.aeterna_uikit:addMenuEntry({
            id = 'firsthour',
            label = clean(translate('firsthour.menu'), 60),
            icon = 'check',
            order = 20,
        })
    end)
end

-- The player picked this package's menu entry: open the checklist only while they are on an active path.
AddEventHandler('aeterna_uikit:menu', function(src, data)
    if type(data) ~= 'table' or data.owner ~= selfName() or data.id ~= 'firsthour' then
        return
    end
    local target = tonumber(src)
    if not target or target <= 0 then
        return
    end
    local record = recordFor(target)
    if not record or record.state ~= 'active' then
        return
    end
    M.open(target)
    if FirsthourMain then FirsthourMain.checklistOpened(target) end
end)

-- uikit reports a button or a close. Only this resource's own open panel may act; a skip is confirmed by the client
-- first, so the server still owns the decision through sv:skip.
AddEventHandler('aeterna_uikit:action', function(src, data)
    if type(data) ~= 'table' or data.owner ~= selfName() then
        return
    end
    local target = tonumber(src)
    if not target or target <= 0 then
        return
    end
    local panel = panels[target]
    if not panel or data.panelId ~= panel.id then
        return
    end
    if data.action == 'skip' then
        TriggerClientEvent('aeterna_firsthour:cl:confirmSkip', target)
    elseif data.action == '__close' then
        panels[target] = nil
    end
end)

AddEventHandler('playerDropped', function()
    local src = tonumber(source)
    if src then
        panels[src] = nil
    end
end)

-- uikit may still be starting when this resource starts, so register again when it comes up.
AddEventHandler('onResourceStart', function(resName)
    if resName == 'aeterna_uikit' or resName == selfName() then
        registerMenu()
    end
end)

registerMenu()
