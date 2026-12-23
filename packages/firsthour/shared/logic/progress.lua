-- Pure progress, reward and lifecycle logic for aeterna_firsthour 0.1
-- (docs/specs/aeterna_firsthour.md § Progress, § Reward, § New characters). No natives, no KVP and
-- no exports: the server lane feeds records, config and a clock in and stores/acts on what is returned.
--
-- Main calls:
--   create(now, steps) / createExisting(now, steps)  a fresh record
--   advance(record, steps, now)                      complete the current step, keep the done list
--   reindex(record, steps, now)                      follow an edited Config.steps
--   expire(record, now, expireDays)                  close an unfinished path
--   installedAt(stored, now)                         write the install time once
--   startDecision(record, opts)                      start/existing/resume/expired/none on a load
--   beginReward(record, id) / endReward(...)         the giving -> given/failed:<err> machine
--                                                    (the server persists between the two calls)
--   beginRepair(record, id)                          one-time repair of a pre-fix failed:framework reward

FirsthourProgress = {}
local M = FirsthourProgress

M.VERSION = 1
M.FINAL = '_final'
M.DEFAULT_GRACE_HOURS = 72
M.DEFAULT_EXPIRE_DAYS = 7

local SECONDS_PER_HOUR = 3600
local SECONDS_PER_DAY = 86400

local function numberOr(value, fallback)
    if type(value) == 'number' and value == value then
        return value
    end
    return fallback
end

local function trimmed(value)
    if type(value) ~= 'string' then
        return nil
    end
    local text = value:match('^%s*(.-)%s*$')
    return text ~= '' and text or nil
end

local function contains(list, value)
    if type(list) ~= 'table' then
        return false
    end
    for i = 1, #list do
        if list[i] == value then
            return true
        end
    end
    return false
end

-- A fresh active record at step 1 (§ Progress). steps is optional; when given, stepId names the
-- current step so a later reindex can tell whether the id at that index is unchanged.
function M.create(now, steps)
    now = numberOr(now, 0)
    local first = type(steps) == 'table' and steps[1] or nil
    return {
        v = M.VERSION,
        state = 'active',
        step = 1,
        stepId = type(first) == 'table' and first.id or nil,
        startedAt = now,
        stepAt = now,
        played = 0,
        stepPlayed = 0,
        done = {},
        rewarded = {},
        rewardRev = {},
    }
end

-- A record for a character seen inside the grace window: it never starts on its own (§ New characters).
function M.createExisting(now, steps)
    local record = M.create(now, steps)
    record.state = 'existing'
    return record
end

-- Resolve the install time: keep a stored value forever, otherwise use now and tell the caller to
-- write it (§ New characters, "writes the install time ... and never changes it afterwards").
function M.installedAt(stored, now)
    if type(stored) == 'number' then
        return stored, false
    end
    return numberOr(now, 0), true
end

-- Config.existingGraceHours with its 72-hour default (§ Configuration, 0-336).
function M.graceHours(config)
    local value = type(config) == 'table' and config.existingGraceHours or nil
    value = numberOr(value, M.DEFAULT_GRACE_HOURS)
    if value < 0 then
        value = 0
    elseif value > 336 then
        value = 336
    end
    return value
end

-- Config.expireDays with its 7-day default (§ Configuration, 1-30).
function M.expireDays(config)
    local value = type(config) == 'table' and config.expireDays or nil
    value = numberOr(value, M.DEFAULT_EXPIRE_DAYS)
    if value < 1 then
        value = 1
    elseif value > 30 then
        value = 30
    end
    return value
end

-- True when an unrecorded character first loads after installedAt + graceHours (§ New characters).
function M.isNewCharacter(installedAt, now, graceHours)
    if type(installedAt) ~= 'number' or type(now) ~= 'number' then
        return false
    end
    graceHours = numberOr(graceHours, M.DEFAULT_GRACE_HOURS)
    if graceHours < 0 then
        graceHours = 0
    end
    return now > installedAt + graceHours * SECONDS_PER_HOUR
end

-- Decide what a load does (§ New characters). record is the stored record or nil; opts carries
-- startFor ('new' | 'none'), installedAt, now, existingGraceHours, expireDays and optionally steps.
-- An active record past expireDays is closed here; otherwise it resumes. Returns action
-- ('start' | 'existing' | 'resume' | 'expired' | 'none') and the record the server should store.
function M.startDecision(record, opts)
    opts = type(opts) == 'table' and opts or {}
    if type(record) == 'table' then
        if record.state == 'active' then
            local _, expired = M.expire(record, numberOr(opts.now, 0),
                numberOr(opts.expireDays, M.DEFAULT_EXPIRE_DAYS))
            if expired then
                return 'expired', record
            end
            return 'resume', record
        end
        return 'none', record
    end
    if opts.startFor ~= 'new' then
        return 'none', nil
    end
    if type(opts.installedAt) ~= 'number' then
        return 'none', nil
    end
    local now = numberOr(opts.now, 0)
    local grace = M.graceHours(opts)
    if M.isNewCharacter(opts.installedAt, now, grace) then
        return 'start', M.create(now, opts.steps)
    end
    return 'existing', M.createExisting(now, opts.steps)
end

-- Close an active record that has run longer than expireDays with no reward (§ Progress).
-- Returns the record and true only when this call changed its state.
function M.expire(record, now, expireDays)
    if type(record) ~= 'table' or record.state ~= 'active' then
        return record, false
    end
    local startedAt = numberOr(record.startedAt, 0)
    local days = numberOr(expireDays, M.DEFAULT_EXPIRE_DAYS)
    if days < 0 then
        days = 0
    end
    if numberOr(now, 0) - startedAt >= days * SECONDS_PER_DAY then
        record.state = 'expired'
        return record, true
    end
    return record, false
end

-- The reset export deletes the record; this pure module signals that by returning nil (§ Exports).
function M.reset()
    return nil
end

-- Add online seconds to the path and the current step (§ Progress). Offline time is never passed
-- here, so a paused path loses nothing.
function M.addPlayed(record, seconds)
    if type(record) ~= 'table' or record.state ~= 'active' then
        return record
    end
    seconds = numberOr(seconds, 0)
    if seconds < 0 then
        seconds = 0
    end
    record.played = numberOr(record.played, 0) + seconds
    record.stepPlayed = numberOr(record.stepPlayed, 0) + seconds
    return record
end

-- Complete the current step, in order, once (§ Progress, § Step kinds). Returns the record and an
-- event-shaped info table (step, 1-based index, total, at, finished), or nil and an error when the
-- record is not on an active path or the current step is missing.
function M.advance(record, steps, now)
    if type(record) ~= 'table' or record.state ~= 'active' then
        return nil, 'not_active'
    end
    if type(steps) ~= 'table' or #steps == 0 then
        return nil, 'no_steps'
    end
    local index = tonumber(record.step)
    local step = index and steps[index] or nil
    if type(step) ~= 'table' or type(step.id) ~= 'string' then
        return nil, 'not_current'
    end

    now = numberOr(now, 0)
    record.done = type(record.done) == 'table' and record.done or {}
    if not contains(record.done, step.id) then
        record.done[#record.done + 1] = step.id
    end

    local total = #steps
    local finished = index >= total
    local info = {
        step = step.id,
        index = index,
        total = total,
        at = now,
        finished = finished,
    }

    record.stepAt = now
    record.stepPlayed = 0
    if finished then
        record.state = 'done'
        record.step = total
    else
        record.step = index + 1
    end
    local nextStep = steps[record.step]
    record.stepId = type(nextStep) == 'table' and nextStep.id or nil
    return record, info
end

-- Reconcile a stored record with an edited Config.steps (§ Progress). Done ids that no longer exist
-- are dropped. The current index is kept when steps[record.step].id is still the recorded current
-- id; otherwise the player moves to the first step whose id is not in done.
-- Returns the record and true only when the step index moved.
function M.reindex(record, steps, now)
    if type(record) ~= 'table' then
        return nil, false
    end
    steps = type(steps) == 'table' and steps or {}

    local valid = {}
    for i = 1, #steps do
        local step = steps[i]
        if type(step) == 'table' and type(step.id) == 'string' then
            valid[step.id] = true
        end
    end

    local done, seen = {}, {}
    if type(record.done) == 'table' then
        for i = 1, #record.done do
            local id = record.done[i]
            if type(id) == 'string' and valid[id] and not seen[id] then
                seen[id] = true
                done[#done + 1] = id
            end
        end
    end
    record.done = done

    if record.state ~= 'active' or #steps == 0 then
        return record, false
    end

    local index = tonumber(record.step)
    local keep = false
    if index and index >= 1 and index <= #steps then
        local step = steps[index]
        keep = type(step) == 'table' and type(record.stepId) == 'string' and step.id == record.stepId
    end

    if not keep then
        local target = #steps
        for i = 1, #steps do
            local step = steps[i]
            if type(step) == 'table' and type(step.id) == 'string' and not seen[step.id] then
                target = i
                break
            end
        end
        index = target
    end

    local moved = index ~= tonumber(record.step)
    record.step = index
    if moved then
        record.stepAt = numberOr(now, numberOr(record.stepAt, 0))
        record.stepPlayed = 0
    end
    local step = steps[index]
    record.stepId = type(step) == 'table' and step.id or nil
    return record, moved
end

-- A step reward is keyed by its step id; the path reward uses '_final' (§ Reward).
function M.rewardKey(id)
    if type(id) == 'string' and id ~= '' then
        return id
    end
    return M.FINAL
end

-- The status stored for a reward id, or nil when it was never started.
function M.rewardStatus(record, id)
    if type(record) ~= 'table' or type(record.rewarded) ~= 'table' then
        return nil
    end
    return record.rewarded[M.rewardKey(id)]
end

-- Start a reward exactly once (§ Reward): stores 'giving' before the bridge call.
-- Returns allowed, status, recovered. recovered is true when a stored 'giving' (a crash in between)
-- or an unrecognised marker was turned into 'failed:unknown' so the server can log the one warning.
-- Marks revision 2 only when the server bridge is fixed, so an old core's failure stays repairable.
function M.beginReward(record, id, fixed)
    if type(record) ~= 'table' then
        return false, 'no_record', false
    end
    record.rewarded = type(record.rewarded) == 'table' and record.rewarded or {}
    local key = M.rewardKey(id)
    local status = record.rewarded[key]
    if status == 'giving' then
        record.rewarded[key] = 'failed:unknown'
        return false, 'failed:unknown', true
    end
    if status ~= nil then
        if status == 'given' or (type(status) == 'string' and status:sub(1, 7) == 'failed:') then
            return false, status, false
        end
        -- Any other stored marker is unusable: never risk paying twice.
        record.rewarded[key] = 'failed:unknown'
        return false, 'failed:unknown', true
    end
    if fixed == true then
        record.rewardRev = type(record.rewardRev) == 'table' and record.rewardRev or {}
        record.rewardRev[key] = 2
    end
    record.rewarded[key] = 'giving'
    return true, 'giving', false
end

-- Repair a reward that failed only because the framework bridge was broken before the fix (§ Reward).
-- Returns true only for a stored 'failed:framework' with no revision yet; it then marks revision 2 and
-- moves the status to 'giving', so a repair happens at most once and a crash during it never pays again.
function M.beginRepair(record, id)
    if type(record) ~= 'table' or type(record.rewarded) ~= 'table' then
        return false
    end
    local key = M.rewardKey(id)
    if record.rewarded[key] ~= 'failed:framework' then
        return false
    end
    if type(record.rewardRev) == 'table' and record.rewardRev[key] ~= nil then
        return false
    end
    record.rewardRev = type(record.rewardRev) == 'table' and record.rewardRev or {}
    record.rewardRev[key] = 2
    record.rewarded[key] = 'giving'
    return true
end

-- Finish a started reward as 'given' or 'failed:<err>' (§ Reward). Only a record still in 'giving'
-- changes, so a late or unknown result can never overwrite a terminal status or pay twice.
function M.endReward(record, id, ok, err)
    if type(record) ~= 'table' then
        return 'failed:unknown'
    end
    record.rewarded = type(record.rewarded) == 'table' and record.rewarded or {}
    local key = M.rewardKey(id)
    if record.rewarded[key] ~= 'giving' then
        return record.rewarded[key]
    end
    local status
    if ok == true then
        status = 'given'
    else
        status = 'failed:' .. (trimmed(err) or 'unknown')
    end
    record.rewarded[key] = status
    return status
end

return M
