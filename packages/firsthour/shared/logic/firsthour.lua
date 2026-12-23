-- Pure first-hour step logic for aeterna_firsthour 0.1 (docs/specs/aeterna_firsthour.md § Steps). No natives:
-- the server feeds the data (online seconds, distances, item counts, job names, records) and this module
-- decides. Schema checks run through the AeternaCore validate helper, never re-implemented here.

FirsthourLogic = {}
local M = FirsthourLogic

M.KINDS = { 'time', 'near', 'item', 'job', 'command', 'event' }
M.OWN_COMMAND = 'aeterna_firsthour_open'

local REWARD_FIELDS = {
    money = { type = 'table', optional = true, fields = {
        account = { type = 'string', enum = { 'cash', 'bank' } },
        amount = { type = 'number', integer = true, min = 1, max = 100000 },
    }, extra = false },
    items = { type = 'array', maxItems = 4, optional = true, items = { type = 'table', fields = {
        name = { type = 'string', maxLen = 48, pattern = '^[%w_%-]+$' },
        count = { type = 'number', integer = true, min = 1, max = 50 },
    }, extra = false } },
}

M.STEP_SCHEMA = { type = 'array', minItems = 1, maxItems = 12, items = { type = 'table', fields = {
    id = { type = 'string', maxLen = 32, pattern = '^[%w_%-]+$' },
    title = { type = 'string', maxLen = 64 },
    hint = { type = 'string', maxLen = 64, optional = true },
    kind = { type = 'string', enum = M.KINDS },
    args = { type = 'table', optional = true, extra = true },
    reward = { type = 'table', optional = true, extra = false, fields = REWARD_FIELDS },
}, extra = false } }

-- Per-kind args (§ Step kinds). Validated with the same helper so every error carries its path.
local KIND_ARG_SCHEMAS = {
    time = { type = 'table', fields = {
        seconds = { type = 'number', integer = true, min = 10, max = 3600 },
    }, extra = false },
    near = { type = 'table', fields = {
        x = { type = 'number' },
        y = { type = 'number' },
        z = { type = 'number' },
        radius = { type = 'number', min = 2, max = 200 },
    }, extra = false },
    item = { type = 'table', fields = {
        name = { type = 'string', maxLen = 48, pattern = '^[%w_%-]+$' },
        count = { type = 'number', integer = true, min = 1, max = 50 },
    }, extra = false },
    job = { type = 'table', fields = {
        names = { type = 'array', minItems = 1, maxItems = 8, items = { type = 'string', maxLen = 32 } },
    }, extra = false },
    command = { type = 'table', fields = {
        command = { type = 'string', enum = { M.OWN_COMMAND } },
    }, extra = false },
    event = { type = 'table', fields = {
        name = { type = 'string', minLen = 1, maxLen = 32 },
    }, extra = false },
}

local CONFIG_SCHEMA = { type = 'table', fields = {
    steps = M.STEP_SCHEMA,
    reward = { type = 'table', optional = true, extra = false, fields = REWARD_FIELDS },
}, extra = false }

-- The validate helper as import.lua (AeternaCore.validate) or the pure module (specs) provides it.
local function validator()
    if AeternaCoreLogic and type(AeternaCoreLogic.validate) == 'table' and AeternaCoreLogic.validate.validate then
        return AeternaCoreLogic.validate.validate
    end
    if AeternaCore and type(AeternaCore.validate) == 'function' then
        return AeternaCore.validate
    end
    return nil
end

-- 'reward.money.amount: max <cap>' when reward money goes over Config.maxRewardMoney; nil otherwise.
local function rewardLimit(reward, maxRewardMoney, path)
    local money = type(reward) == 'table' and reward.money or nil
    if type(money) == 'table' and type(money.amount) == 'number' and money.amount > maxRewardMoney then
        return path .. '.money.amount: max ' .. tostring(maxRewardMoney)
    end
    return nil
end

-- Validates { steps = …, reward = … } once at start (§ Configuration). Returns ok, err (the path of the
-- first problem, as in § Steps: "a bad step logs one error with its path") and the cleaned config.
function M.validateConfig(config, maxRewardMoney)
    local validate = validator()
    if not validate then
        return false, 'validate: unavailable'
    end
    if type(maxRewardMoney) ~= 'number' or maxRewardMoney < 0 then
        return false, 'maxRewardMoney: type'
    end
    local ok, err, clean = validate(config, CONFIG_SCHEMA)
    if not ok then
        return false, err
    end
    local seen = {}
    for i = 1, #clean.steps do
        local step = clean.steps[i]
        if seen[step.id] then
            return false, ('steps[%d].id: duplicate'):format(i)
        end
        seen[step.id] = true
        local argOk, argErr, cleanArgs = validate(step.args, KIND_ARG_SCHEMAS[step.kind])
        if not argOk then
            return false, ('steps[%d].args.%s'):format(i, argErr)
        end
        step.args = cleanArgs
        local overErr = rewardLimit(step.reward, maxRewardMoney, ('steps[%d].reward'):format(i))
        if overErr then
            return false, overErr
        end
    end
    local rewardErr = rewardLimit(clean.reward, maxRewardMoney, 'reward')
    if rewardErr then
        return false, rewardErr
    end
    return true, nil, clean
end

-- One completion check (§ Step kinds, "Done when (server)"). data carries what the server measured:
-- played = online seconds since the step began, distance = metres from the near point,
-- itemCount = fw.item.count(src, name), jobName = fw.player(src).job.name.
-- 'command' and 'event' complete through their own paths (the checklist and complete()), never here.
function M.evaluate(kind, args, data)
    data = type(data) == 'table' and data or {}
    if kind == 'time' then
        return type(data.played) == 'number' and data.played >= args.seconds or false
    elseif kind == 'near' then
        return type(data.distance) == 'number' and data.distance <= args.radius or false
    elseif kind == 'item' then
        return type(data.itemCount) == 'number' and data.itemCount >= args.count or false
    elseif kind == 'job' then
        if type(data.jobName) ~= 'string' then
            return false
        end
        for i = 1, #args.names do
            if args.names[i] == data.jobName then
                return true
            end
        end
        return false
    end
    return false
end

-- True when the kind needs a framework and the server runs standalone: the step is skipped with one
-- warn at start and shown as "not available on this server" (§ Step kinds, item and job rows).
function M.stepUnavailable(kind, fwName)
    return fwName == 'standalone' and (kind == 'item' or kind == 'job')
end

-- The complete() export and the aeterna_firsthour:complete handler check, in order: the record is on an
-- active path, stepId is the player's current step, and that step's kind is 'event'. Anything else is
-- dropped with err ('not_on_path', 'not_current', 'wrong_kind') (§ Exports, § Step kinds).
function M.checkComplete(record, steps, stepId)
    if type(record) ~= 'table' or record.state ~= 'active' then
        return false, 'not_on_path'
    end
    local current = type(steps) == 'table' and steps[record.step] or nil
    if type(current) ~= 'table' or current.id ~= stepId then
        return false, 'not_current'
    end
    if current.kind ~= 'event' then
        return false, 'wrong_kind'
    end
    return true
end

return M
