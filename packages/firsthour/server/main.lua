-- aeterna_firsthour server main: start and resume a character's path on load, check the current step on a timer,
-- give step and final rewards, answer the client's state questions, and expose complete/state/reset
-- (docs/specs/aeterna_firsthour.md § Progress, § Step kinds, § Reward, § Exports (server), § Events).
--
-- server/*.lua load alphabetically, so FirsthourStore, FirsthourReward and FirsthourProgress are nil while this
-- file runs. They are only touched inside the functions and handlers below, never at file top level.

local online = {}
local prepared = nil

-- The install-time bridge and framework access all come through AeternaCore; these helpers tolerate a core
-- that is not loaded while the suite is being inspected.
local function log(level, msg, fields)
    local logMod = type(AeternaCore) == 'table' and AeternaCore.log or nil
    if type(logMod) == 'table' and type(logMod[level]) == 'function' then
        logMod[level](msg, fields)
    end
end

local function translate(key, vars)
    if type(AeternaCore) == 'table' and type(AeternaCore.t) == 'function' then
        return AeternaCore.t(key, vars)
    end
    if Locales and Locales.en then
        return Locales.en[key] or key
    end
    return key
end

local function now()
    if type(AeternaCore) == 'table' and type(AeternaCore.time) == 'table'
        and type(AeternaCore.time.now) == 'function' then
        return AeternaCore.time.now()
    end
    return os.time()
end

local function checkSeconds()
    local seconds = tonumber(Config and Config.checkSeconds) or 5
    if seconds < 2 then
        seconds = 2
    elseif seconds > 30 then
        seconds = 30
    end
    return seconds
end

local function hasSession()
    return type(AeternaCore) == 'table' and type(AeternaCore.session) == 'function'
end

local function sessionOf(src)
    if not hasSession() then
        return nil
    end
    local ok, value = pcall(AeternaCore.session, src)
    if ok and type(value) == 'string' and value ~= '' then
        return value
    end
    return nil
end

local function entryValid(src, entry)
    if not hasSession() then
        return true
    end
    if type(AeternaCore.sessionValid) ~= 'function' or type(entry) ~= 'table' then
        if online[src] == entry then online[src] = nil end
        return false
    end
    local ok, valid = pcall(AeternaCore.sessionValid, src, entry.session)
    if ok and valid == true then
        return true
    end
    if online[src] == entry then online[src] = nil end
    return false
end

-- True while this entry's player still holds the server id; asked right before every payment.
local function paying(src, entry)
    return function()
        return online[src] == entry and entryValid(src, entry)
    end
end

-- A payment can end after its player has rejoined: carry the result over to the entry loaded in the meantime.
local function saveReward(who, record)
    FirsthourStore.save(who, record)
    for _, other in pairs(online) do
        if other.who == who and other.record ~= record then
            other.record.rewarded, other.record.rewardRev = record.rewarded, record.rewardRev
            other.record.owed, other.repaired = record.owed, false
            FirsthourStore.save(who, other.record)
        end
    end
end

local function fwName()
    if type(AeternaCore) ~= 'table' or type(AeternaCore.fw) ~= 'table'
        or type(AeternaCore.fw.name) ~= 'function' then
        return 'standalone'
    end
    local ok, name = pcall(AeternaCore.fw.name)
    if ok and type(name) == 'string' then
        return name
    end
    return 'standalone'
end

local function missingText(key)
    return type(key) == 'string' and key ~= ''
        and not (Locales and ((Locales.en and Locales.en[key]) or (Locales.th and Locales.th[key])))
end

-- One warn per step at start: a step this server cannot run, or a title or hint with no text (§ Steps).
local function warnSteps(steps)
    local framework = fwName()
    for i = 1, #steps do
        local step = steps[i]
        if FirsthourLogic.stepUnavailable(step.kind, framework) then
            log('warn', 'aeterna_firsthour: step is not available on this server', { step = step.id, kind = step.kind })
        end
        for _, key in ipairs({ step.title, step.hint }) do
            if missingText(key) then
                log('warn', 'aeterna_firsthour: locale key is missing', { step = step.id, key = key })
            end
        end
    end
end

-- Validate Config once (§ Steps): a bad step logs one error with its path and the path does not start.
local function config()
    if prepared ~= nil then
        return prepared or nil
    end
    local source = type(Config) == 'table' and Config or {}
    local ok, err, clean = FirsthourLogic.validateConfig({
        steps = source.steps,
        reward = source.reward,
    }, tonumber(source.maxRewardMoney) or 0)
    if not ok then
        log('error', 'aeterna_firsthour: config refused', { err = err })
        prepared = false
        return nil
    end
    prepared = {
        steps = clean.steps,
        reward = clean.reward,
        startFor = source.startFor,
        existingGraceHours = source.existingGraceHours,
        expireDays = source.expireDays,
        allowSkip = source.allowSkip ~= false,
        checkSeconds = checkSeconds(),
    }
    warnSteps(prepared.steps)
    return prepared
end

local function itemCount(src, name)
    if type(AeternaCore) ~= 'table' or type(AeternaCore.fw) ~= 'table'
        or type(AeternaCore.fw.item) ~= 'table' or type(AeternaCore.fw.item.count) ~= 'function' then
        return nil
    end
    local ok, count = pcall(AeternaCore.fw.item.count, src, name)
    if ok then
        return tonumber(count)
    end
    return nil
end

local function playerJob(src)
    if type(AeternaCore) ~= 'table' or type(AeternaCore.fw) ~= 'table'
        or type(AeternaCore.fw.player) ~= 'function' then
        return nil
    end
    local ok, player = pcall(AeternaCore.fw.player, src)
    if ok and type(player) == 'table' and type(player.job) == 'table' then
        return player.job.name
    end
    return nil
end

-- The client only ever receives text, never step config (§ Events (network)).
local function stateOf(entry, cfg)
    local record = entry.record
    local step = cfg.steps[record.step]
    local payload = {
        state = tostring(record.state or 'none'),
        index = tonumber(record.step) or 0,
        total = #cfg.steps,
        done = type(record.done) == 'table' and record.done or {},
        allowSkip = cfg.allowSkip == true,
    }
    if type(step) == 'table' then
        payload.step = step.id
        payload.title = translate(step.title)
        payload.kind = step.kind
        if type(step.hint) == 'string' and step.hint ~= '' then
            payload.hint = translate(step.hint)
        end
        if step.kind == 'near' and type(step.args) == 'table' then
            payload.target = { x = step.args.x, y = step.args.y, z = step.args.z }
        end
    else
        payload.title = translate('firsthour.panel.title')
    end
    return payload
end

local function sendState(src)
    local entry = online[src]
    if not entry or type(entry.record) ~= 'table' or not entryValid(src, entry) then
        return
    end
    local cfg = config()
    if not cfg then
        return
    end
    TriggerClientEvent('aeterna_firsthour:cl:state', src, stateOf(entry, cfg))
end

local function rewardOutcome(status)
    if status == 'given' then
        return 'given'
    end
    if type(status) == 'string' and status:sub(1, 7) == 'failed:' then
        return 'unavailable'
    end
    return 'none'
end

-- Pass over current steps this server cannot run: no step reward and no stepDone (§ Step kinds).
-- Returns the last advance info, or nil when nothing was skipped.
local function skipUnavailable(entry, cfg)
    local last
    local framework = fwName()
    while entry.record.state == 'active' do
        local step = cfg.steps[entry.record.step]
        if type(step) ~= 'table' or not FirsthourLogic.stepUnavailable(step.kind, framework) then
            break
        end
        local record, info = FirsthourProgress.advance(entry.record, cfg.steps, now())
        if not record then
            break
        end
        entry.record = record
        last = info
    end
    if last then
        FirsthourStore.save(entry.who, entry.record)
    end
    return last
end

-- After the record moved: pay and announce a finished path, or send the new state.
local function settle(src, entry, cfg, finished, at)
    local record = entry.record
    if finished then
        local stillThere = paying(src, entry)
        local final = FirsthourReward.give(src, entry.who, record, nil, cfg.reward, saveReward, stillThere)
        if not stillThere() then
            return false
        end
        TriggerEvent('aeterna_firsthour:finished', {
            src = src,
            at = at,
            seconds = tonumber(record.played) or 0,
        })
        TriggerClientEvent('aeterna_firsthour:cl:done', src, {
            finished = true,
            reward = rewardOutcome(final),
        })
    else
        sendState(src)
    end
    if FirsthourPanel then FirsthourPanel.refresh(src) end
    return true
end

-- Complete the current step in order, announce it, pay its reward and finish the path when it was the last step.
local function completeStep(src, entry, step, cfg)
    if not entryValid(src, entry) then
        return false
    end
    local at = now()
    local record, info = FirsthourProgress.advance(entry.record, cfg.steps, at)
    if not record or type(info) ~= 'table' then
        return false
    end
    entry.record = record
    FirsthourStore.save(entry.who, record)
    TriggerEvent('aeterna_firsthour:stepDone', {
        src = src,
        step = info.step,
        index = info.index,
        total = info.total,
        at = info.at,
    })

    if type(step) == 'table' and type(step.reward) == 'table' then
        FirsthourReward.give(src, entry.who, record, step.id, step.reward, saveReward, paying(src, entry))
    end

    local skipped = skipUnavailable(entry, cfg)
    return settle(src, entry, cfg, (skipped or info).finished, at)
end

-- Only the current step is checked, and only for the four server-measured kinds (§ Step kinds).
local function stepDone(src, step, record)
    local args = step.args
    if step.kind == 'time' then
        return FirsthourLogic.evaluate('time', args, { played = record.stepPlayed })
    elseif step.kind == 'near' then
        local coords = GetEntityCoords(GetPlayerPed(src))
        local target = vector3(args.x, args.y, args.z)
        return FirsthourLogic.evaluate('near', args, { distance = #(coords - target) })
    elseif step.kind == 'item' then
        return FirsthourLogic.evaluate('item', args, { itemCount = itemCount(src, args.name) })
    elseif step.kind == 'job' then
        return FirsthourLogic.evaluate('job', args, { jobName = playerJob(src) })
    end
    return false
end

-- Repair a pre-fix framework failure once the player can be paid, for a record in any state. The `repaired` flag
-- lives on the online entry, not the record: an entry whose rewards need no more repair is not checked again, and
-- one that is not ready yet stays open so it can be paid on a later check.
local function repairEntry(src, entry, cfg)
    if not entryValid(src, entry) then return false end
    if entry.repaired then return true end
    if not FirsthourReward.ready(src) then return true end
    local stillThere = paying(src, entry)
    for i = 1, #cfg.steps do
        local step = cfg.steps[i]
        if type(step) == 'table' and type(step.reward) == 'table' then
            FirsthourReward.repair(src, entry.who, entry.record, step.id, step.reward, saveReward, stillThere)
        end
    end
    FirsthourReward.repair(src, entry.who, entry.record, nil, cfg.reward, saveReward, stillThere)
    entry.repaired = true
    return stillThere()
end

-- One player's work, wrapped in pcall below so one player's error never stops the others.
local function checkEntry(src, entry, cfg)
    if not repairEntry(src, entry, cfg) then return end
    if type(entry.record) ~= 'table' or entry.record.state ~= 'active' then
        return
    end
    local skipped = skipUnavailable(entry, cfg)
    if skipped then
        settle(src, entry, cfg, skipped.finished, skipped.at)
        return
    end
    FirsthourProgress.addPlayed(entry.record, cfg.checkSeconds)
    local step = cfg.steps[entry.record.step]
    if type(step) == 'table' and stepDone(src, step, entry.record) then
        completeStep(src, entry, step, cfg)
    end
end

local function checkPlayers()
    local cfg = config()
    if not cfg then
        return
    end
    local sources = {}
    for src in pairs(online) do
        sources[#sources + 1] = src
    end
    for i = 1, #sources do
        local src = sources[i]
        local entry = online[src]
        if entry and entryValid(src, entry) and type(entry.record) == 'table' then
            local ok, err = pcall(checkEntry, src, entry, cfg)
            if not ok then
                log('warn', 'aeterna_firsthour: player check failed', { src = src, err = tostring(err) })
            end
        end
    end
end

local function loadPlayer(src)
    src = tonumber(src)
    if not src then
        return
    end
    if Config and Config.enabled == false then
        return
    end
    local cfg = config()
    if not cfg then
        return
    end
    local who = FirsthourStore.who(src)
    if not who then
        return
    end
    local known = online[src]
    if known and known.who == who and entryValid(src, known) then
        return
    end
    local at = now()
    local installedAt = FirsthourStore.installedAt(at)
    local stored = FirsthourStore.load(who)
    if not stored then
        stored = FirsthourStore.adopt(src, who)
    end
    local action, record = FirsthourProgress.startDecision(stored, {
        startFor = cfg.startFor,
        installedAt = installedAt,
        now = at,
        existingGraceHours = cfg.existingGraceHours,
        expireDays = cfg.expireDays,
        steps = cfg.steps,
    })
    if type(record) ~= 'table' then
        online[src] = nil
        return
    end

    if action == 'resume' then
        local moved
        record, moved = FirsthourProgress.reindex(record, cfg.steps, at)
        log('info', 'aeterna_firsthour: progress reindexed', { who = who, moved = moved and 1 or 0 })
    end

    FirsthourStore.save(who, record)
    online[src] = { who = who, record = record, repaired = false, session = sessionOf(src) }
    -- Repair happens from the periodic check loop, not here: at esx:playerLoaded the player's ox_inventory does not
    -- exist yet, so paying (or storing failed:framework for a late item) would be wrong.
    sendState(src)
end

AddEventHandler('aeterna_core:fw:playerLoaded', loadPlayer)

-- A restart of this resource misses the load events of the players already online (next tick: store.lua is loaded).
SetTimeout(0, function()
    for _, id in ipairs(GetPlayers()) do
        local src = tonumber(id)
        local ok, player = pcall(function() return AeternaCore.fw.player(src) end)
        if ok and player then loadPlayer(src) end
    end
end)

AddEventHandler('onResourceStop', function(resource)
    if resource ~= GetCurrentResourceName() then return end
    for _, entry in pairs(online) do
        if type(entry.record) == 'table' then
            FirsthourStore.save(entry.who, entry.record)
        end
    end
end)

local function unload(src)
    local entry = online[src]
    if entry and type(entry.record) == 'table' then
        FirsthourStore.save(entry.who, entry.record)
    end
    online[src] = nil
end

-- Pause the path: online seconds stop, but save what was played so nothing is lost (§ Progress).
AddEventHandler('aeterna_core:fw:playerUnloaded', function(src)
    src = tonumber(src)
    if not src then
        return
    end
    unload(src)
end)

AddEventHandler('playerDropped', function()
    local src = tonumber(source)
    if src then
        unload(src)
    end
end)

Citizen.CreateThread(function()
    while true do
        local cfg = config()
        Wait((cfg and cfg.checkSeconds or checkSeconds()) * 1000)
        local ok, err = pcall(checkPlayers)
        if not ok then
            log('warn', 'aeterna_firsthour: step check failed', { err = tostring(err) })
        end
    end
end)

-- The export and the server-local event share the same checks; the rate is per calling resource.
local function completeFor(src, stepId, invoker)
    src = tonumber(src)
    if not src then
        return false, 'not_on_path'
    end
    local key = type(invoker) == 'string' and invoker ~= '' and invoker or 'local'
    local allowed = type(AeternaCore) == 'table' and type(AeternaCore.rateLimit) == 'function'
        and AeternaCore.rateLimit(key, 'firsthour_complete', 10, 10000)
    if not allowed then
        return false, 'rate'
    end
    local cfg = config()
    if not cfg then
        return false, 'not_on_path'
    end
    local entry = online[src]
    if not entry or type(entry.record) ~= 'table' or not entryValid(src, entry) then
        return false, 'not_on_path'
    end
    local ok, err = FirsthourLogic.checkComplete(entry.record, cfg.steps, stepId)
    if not ok then
        return false, err
    end
    local step = cfg.steps[entry.record.step]
    if not completeStep(src, entry, step, cfg) then
        return false, 'not_on_path'
    end
    return true
end

exports('complete', function(src, stepId)
    return completeFor(src, stepId, GetInvokingResource())
end)

exports('state', function(src)
    src = tonumber(src)
    if not src then
        return nil
    end
    local entry = online[src]
    local record = entry and entry.record or nil
    if type(record) ~= 'table' then
        local who = FirsthourStore.who(src)
        record = who and FirsthourStore.load(who) or nil
    end
    if type(record) ~= 'table' then
        return nil
    end
    local cfg = config()
    local step = cfg and cfg.steps[record.step] or nil
    return {
        state = record.state,
        step = record.step,
        total = cfg and #cfg.steps or 0,
        stepId = record.stepId or (type(step) == 'table' and step.id or nil),
    }
end)

exports('reset', function(src)
    src = tonumber(src)
    if not src then
        return false
    end
    local entry = online[src]
    if entry and not entryValid(src, entry) then
        return false
    end
    local who = entry and entry.who or FirsthourStore.who(src)
    if not who then
        return false
    end
    online[src] = nil
    local deleted = FirsthourStore.delete(who)
    if FirsthourPanel then FirsthourPanel.refresh(src) end
    return deleted
end)

AddEventHandler('aeterna_firsthour:complete', function(src, stepId)
    completeFor(src, stepId, GetInvokingResource() or GetCurrentResourceName())
end)

-- The player's own command, key or menu entry opened the checklist: that is what a `command` step waits for.
local function checklistOpened(src)
    local entry, cfg = online[src], config()
    if not cfg or not entry or type(entry.record) ~= 'table' or entry.record.state ~= 'active' then
        return
    end
    local step = cfg.steps[entry.record.step]
    if type(step) == 'table' and step.kind == 'command' then
        completeStep(src, entry, step, cfg)
    end
end

FirsthourMain = { checklistOpened = checklistOpened }

RegisterNetEvent('aeterna_firsthour:sv:hello')
AddEventHandler('aeterna_firsthour:sv:hello', function(payload)
    local src = source
    src = tonumber(src)
    if not src then
        return
    end
    if not AeternaCore.rateLimit(src, 'firsthour_hello', 2, 5000) then
        return
    end
    sendState(src)
    if type(payload) == 'table' and payload.open == true and FirsthourPanel then
        FirsthourPanel.open(src)
    end
    if type(payload) == 'table' and payload.open == true then
        checklistOpened(src)
    end
end)

RegisterNetEvent('aeterna_firsthour:sv:skip')
AddEventHandler('aeterna_firsthour:sv:skip', function(payload)
    local src = source
    src = tonumber(src)
    if not src then
        return
    end
    if not AeternaCore.rateLimit(src, 'firsthour_skip', 1, 5000) then
        return
    end
    if type(payload) ~= 'table' or payload.confirm ~= true then
        return
    end
    local cfg = config()
    if not cfg or cfg.allowSkip == false then
        return
    end
    local entry = online[src]
    if not entry or type(entry.record) ~= 'table' or entry.record.state ~= 'active'
        or not entryValid(src, entry) then
        return
    end
    entry.record.state = 'skipped'
    FirsthourStore.save(entry.who, entry.record)
    sendState(src)
    if FirsthourPanel then FirsthourPanel.refresh(src) end
end)

local function canAdmin(src)
    if type(AeternaCore) == 'table' and type(AeternaCore.can) == 'function' then
        return AeternaCore.can(src, 'aeterna.firsthour.admin') == true
    end
    if tonumber(src) == 0 then
        return true
    end
    if type(AeternaCore) == 'table' and type(AeternaCore.yes) == 'function' then
        return AeternaCore.yes(IsPlayerAceAllowed(src, 'aeterna.firsthour.admin'))
    end
    return IsPlayerAceAllowed(src, 'aeterna.firsthour.admin') == true
end

local function adminTarget(args)
    if type(args) ~= 'table' then
        return nil
    end
    return tonumber(args[1])
end

local function startFor(src)
    local cfg = config()
    if not cfg then
        return false
    end
    local entry = online[src]
    local who = entry and entry.who or FirsthourStore.who(src)
    if not who then
        return false
    end
    local record = FirsthourProgress.create(now(), cfg.steps)
    online[src] = { who = who, record = record, session = sessionOf(src) }
    FirsthourStore.save(who, record)
    sendState(src)
    return true
end

local function resetFor(src)
    local entry = online[src]
    if entry and not entryValid(src, entry) then
        return false
    end
    local who = entry and entry.who or FirsthourStore.who(src)
    if not who then
        return false
    end
    online[src] = nil
    local deleted = FirsthourStore.delete(who)
    if FirsthourPanel then FirsthourPanel.refresh(src) end
    return deleted
end

RegisterCommand('aeterna_firsthour_start', function(src, args)
    local commandSrc = tonumber(src) or 0
    if not canAdmin(commandSrc) then
        print(translate('firsthour.admin.usage', { command = 'aeterna_firsthour_start' }))
        return
    end
    local target = adminTarget(args)
    if not target or not startFor(target) then
        print(translate('firsthour.admin.usage', { command = 'aeterna_firsthour_start' }))
        return
    end
    print(translate('firsthour.admin.started', { src = target }))
end, false)

RegisterCommand('aeterna_firsthour_reset', function(src, args)
    local commandSrc = tonumber(src) or 0
    if not canAdmin(commandSrc) then
        print(translate('firsthour.admin.usage', { command = 'aeterna_firsthour_reset' }))
        return
    end
    local target = adminTarget(args)
    if not target or not resetFor(target) then
        print(translate('firsthour.admin.usage', { command = 'aeterna_firsthour_reset' }))
        return
    end
    print(translate('firsthour.admin.reset', { src = target }))
end, false)
