-- aeterna_pulse server sender: validate events into one bounded in-memory queue, send the oldest
-- events through nakara_tickets in batches, and back off while Tickets is unavailable
-- (docs/specs/aeterna_pulse.md § Batching and sending, § Exports (server)).
--
-- server/*.lua load alphabetically, so PulseLogic and Config are read only inside the functions and
-- handlers below, never at file top level. Queued events are never written to disk or KVP.

PulseSender = {}

local queue = nil
local backoff = nil
local dropped = 0
local last = nil
local flushSoon = false

local INVALID_CODES = {
    invalid = true,
    invalid_event = true,
    invalid_kind = true,
    unknown_kind = true,
    too_many_events = true,
    body_too_large = true,
}

local function log(level, msg, fields)
    local core = type(AeternaCore) == 'table' and AeternaCore or nil
    local logs = core and core.log or nil
    if type(logs) == 'table' and type(logs[level]) == 'function' then
        logs[level](msg, fields)
    end
end

local function now()
    local core = type(AeternaCore) == 'table' and AeternaCore or nil
    if core and type(core.time) == 'table' and type(core.time.now) == 'function' then
        return core.time.now()
    end
    return os.time()
end

local function configNumber(key, fallback)
    local source = type(Config) == 'table' and Config or {}
    local value = tonumber(source[key])
    if value == nil then
        return fallback
    end
    return value
end

local function queueMax()
    local value = configNumber('queueMax', 2000)
    if value < 0 then
        value = 0
    end
    return math.floor(value)
end

local function batchMax()
    local value = configNumber('batchMax', 200)
    if value < 1 then
        value = 1
    end
    return math.floor(value)
end

local function batchBytes()
    local value = configNumber('batchBytes', 60000)
    if value < 0 then
        value = 0
    end
    return math.floor(value)
end

local function encode()
    local jsonModule = type(json) == 'table' and json or nil
    return jsonModule and jsonModule.encode or nil
end

local function ensureQueue()
    if queue == nil then
        queue = PulseLogic.newQueue(queueMax())
    end
    return queue
end

local function ensureBackoff()
    if backoff == nil then
        backoff = PulseLogic.newBackoff(configNumber('flushSeconds', 60), 600)
    end
    return backoff
end

local function ticketsStarted()
    if type(GetResourceState) ~= 'function' then
        return false
    end
    local ok, state = pcall(GetResourceState, 'nakara_tickets')
    return ok and state == 'started'
end

-- Match the nakara_tickets sendEvents answer: a table with ok/data or ok/status/error, or a bare
-- (ok, code, field) tuple. A 400 or an invalid code drops the batch as bad data.
local function verdict(code, status, field)
    code = type(code) == 'string' and code or nil
    field = type(field) == 'string' and field or nil
    if status == 400 or (code ~= nil and INVALID_CODES[code]) then
        return { kind = 'invalid', code = code or 'invalid', field = field }
    end
    return { kind = 'failed', code = code or 'failed', field = field }
end

local function tableVerdict(result)
    if result.ok == true then
        return { kind = 'ok', code = 'ok' }
    end
    local field = result.field
    if field == nil and type(result.data) == 'table' then
        field = result.data.field
    end
    return verdict(result.error or result.code, result.status, field)
end

local function send(batch)
    if not ticketsStarted() then
        return { kind = 'failed', code = 'not_started' }
    end
    local ok, first, second, third = pcall(function()
        return exports.nakara_tickets:sendEvents('pulse', batch)
    end)
    if not ok then
        return { kind = 'failed', code = 'call_failed' }
    end
    if type(first) == 'table' then
        return tableVerdict(first)
    end
    if first == true then
        return { kind = 'ok', code = 'ok' }
    end
    if first == false then
        return verdict(second, nil, third)
    end
    return { kind = 'failed', code = 'bad_response' }
end

local function scheduleFlush()
    if flushSoon then
        return
    end
    flushSoon = true
    local function run()
        flushSoon = false
        PulseSender.flush()
    end
    if type(Citizen) == 'table' and type(Citizen.SetTimeout) == 'function' then
        Citizen.SetTimeout(0, run)
    else
        Citizen.CreateThread(function()
            Wait(0)
            run()
        end)
    end
end

function PulseSender.push(event)
    local ok, field = PulseLogic.validate(event, encode())
    if not ok then
        return false, field
    end
    local items = ensureQueue()
    dropped = dropped + items.push(event)
    if items.size() >= batchMax() then
        scheduleFlush()
    end
    return true
end

function PulseSender.queued()
    if queue == nil then
        return 0
    end
    return queue.size()
end

function PulseSender.lastSend()
    if last == nil then
        return nil
    end
    return { at = last.at, ok = last.ok, code = last.code }
end

function PulseSender.flush()
    local items = ensureQueue()
    local waits = ensureBackoff()

    if dropped > 0 then
        local count = dropped
        dropped = 0
        log('warn', 'aeterna_pulse: queue full, oldest events dropped', { dropped = count })
    end

    local batch = items.takeBatch(batchMax(), batchBytes(), encode())
    if #batch == 0 then
        return false
    end

    local result = send(batch)
    local at = now()

    if result.kind == 'ok' then
        items.dropBatch(batch)
        local _, changed = waits.success()
        last = { at = at, ok = true, code = 'ok' }
        if changed then
            log('info', 'aeterna_pulse: event send recovered', { queued = items.size() })
        end
        return true
    end

    if result.kind == 'invalid' then
        items.dropBatch(batch)
        log('error', 'aeterna_pulse: event batch refused as invalid', {
            field = result.field or result.code,
            code = result.code,
            count = #batch,
        })
        last = { at = at, ok = false, code = result.code }
        return false
    end

    items.putBack(batch)
    local wait, changed = waits.fail()
    if changed then
        log('warn', 'aeterna_pulse: event send failed, retrying later', {
            code = result.code,
            wait = wait,
            queued = items.size(),
        })
    end
    last = { at = at, ok = false, code = result.code }
    return false
end

exports('queued', function()
    return PulseSender.queued()
end)

exports('lastSend', function()
    return PulseSender.lastSend()
end)

AddEventHandler('onResourceStop', function(name)
    if name ~= GetCurrentResourceName() then
        return
    end
    PulseSender.flush()
end)

Citizen.CreateThread(function()
    while true do
        local wait = ensureBackoff().wait() * 1000
        Wait(wait)
        local ok, err = pcall(PulseSender.flush)
        if not ok then
            log('warn', 'aeterna_pulse: flush failed', { err = tostring(err) })
        end
    end
end)
