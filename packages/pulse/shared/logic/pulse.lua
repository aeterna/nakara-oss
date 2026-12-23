-- Pure event, session, queue and backoff logic for aeterna_pulse 0.1
-- (docs/specs/aeterna_pulse.md § Events recorded, § Batching and sending, § Tests 3, 4, 5, 7).
-- No natives, no KVP and no exports: the server lane hashes identifiers, reads config, wires the
-- Tickets export and logs; this module only shapes events, tracks open sessions, bounds the queue
-- and decides the next wait.
--
-- Main calls:
--   join / leave / firsthour_step / firsthour_done / gate_approved / guard_count  event builders
--   validate(event, encode)                     contract check, returns false + the first bad field
--   newSessions()                                join(src, at) / leave(src, at) -> { seconds }
--   newQueue(queueMax)                           push / takeBatch / putBack / dropBatch / size
--   newBackoff(flushSeconds, maxSeconds)         wait / fail / success, with a changed flag

PulseLogic = {}
local M = PulseLogic

M.MAX_DATA_BYTES = 1024
M.MAX_BACKOFF = 600

M.TYPES = { 'join', 'leave', 'firsthour_step', 'firsthour_done', 'gate_approved', 'guard_count' }

M.PER_PLAYER = {
    join = true,
    leave = true,
    firsthour_step = true,
    firsthour_done = true,
    gate_approved = true,
}

local KNOWN = {}
for i = 1, #M.TYPES do
    KNOWN[M.TYPES[i]] = true
end

local function isHex64(value)
    if type(value) ~= 'string' or #value ~= 64 then
        return false
    end
    return value:match('^[0-9a-f]+$') ~= nil
end

local function isInteger(value)
    return type(value) == 'number' and value == value and value % 1 == 0
end

local function perPlayer(kind, player, at, data)
    local event = { type = kind, player = player, at = at }
    if data ~= nil then
        event.data = data
    end
    return event
end

-- Builders write the envelope from docs/contracts/events.md § Pulse event types. They do not
-- validate: validate() is the gate the server lane runs before an event enters the queue.
function M.join(player, at, data)
    return perPlayer('join', player, at, data)
end

function M.leave(player, at, data)
    return perPlayer('leave', player, at, data)
end

function M.firsthour_step(player, at, data)
    return perPlayer('firsthour_step', player, at, data)
end

function M.firsthour_done(player, at, data)
    return perPlayer('firsthour_done', player, at, data)
end

function M.gate_approved(player, at)
    return perPlayer('gate_approved', player, at)
end

function M.guard_count(at, data)
    return { type = 'guard_count', at = at, data = data }
end

M.builders = {
    join = M.join,
    leave = M.leave,
    firsthour_step = M.firsthour_step,
    firsthour_done = M.firsthour_done,
    gate_approved = M.gate_approved,
    guard_count = M.guard_count,
}

-- Check an event against the contract: type enum, a 64-character lowercase hex player on
-- per-player types (and absent on guard_count), an integer at, and data whose JSON stays within
-- 1 KB. encode is the caller's encoder (json.encode), so this module never touches a native.
-- Returns true, or false and the name of the first field that failed (the 400 log line).
function M.validate(event, encode)
    if type(event) ~= 'table' then
        return false, 'event'
    end

    local kind = event.type
    if type(kind) ~= 'string' or not KNOWN[kind] then
        return false, 'type'
    end

    if M.PER_PLAYER[kind] then
        if not isHex64(event.player) then
            return false, 'player'
        end
    elseif event.player ~= nil then
        return false, 'player'
    end

    if not isInteger(event.at) then
        return false, 'at'
    end

    local data = event.data
    if kind == 'guard_count' then
        if type(data) ~= 'table' then
            return false, 'data'
        end
        if type(data.check) ~= 'string' or data.check == '' then
            return false, 'data'
        end
        if not isInteger(data.n) then
            return false, 'data'
        end
    elseif data ~= nil and type(data) ~= 'table' then
        return false, 'data'
    end

    if data ~= nil then
        if type(encode) ~= 'function' then
            return false, 'data'
        end
        local ok, encoded = pcall(encode, data)
        if not ok or type(encoded) ~= 'string' or #encoded > M.MAX_DATA_BYTES then
            return false, 'data'
        end
    end

    return true
end

-- Open sessions keyed by the player's source. leave() returns the data for a leave event only
-- when the same source had a join, so an unmatched drop never makes a negative session.
function M.newSessions()
    local open = {}
    local S = {}

    function S.join(src, at)
        open[src] = at
        return at
    end

    function S.leave(src, at)
        local started = open[src]
        if started == nil then
            return nil
        end
        open[src] = nil
        return { seconds = at - started }
    end

    function S.active(src)
        return open[src] ~= nil
    end

    return S
end

local function encodedSize(value, encode)
    if type(encode) ~= 'function' then
        return nil
    end
    local ok, encoded = pcall(encode, value)
    if not ok or type(encoded) ~= 'string' then
        return nil
    end
    return #encoded
end

-- In-memory queue. push() drops the oldest events past queueMax and returns how many went, so the
-- caller can log a single warn per flush. takeBatch() removes and returns the oldest events up to
-- the count and the encoded JSON size; one event is always taken so a too-large event cannot jam
-- the queue. putBack() restores a taken batch at the front; dropBatch() discards one (a 400).
function M.newQueue(queueMax)
    local items = {}
    local inFlight = nil
    local Q = {}

    function Q.push(event)
        items[#items + 1] = event
        local dropped = 0
        if type(queueMax) == 'number' and queueMax >= 0 then
            while #items > queueMax do
                table.remove(items, 1)
                dropped = dropped + 1
            end
        end
        return dropped
    end

    function Q.size()
        return #items
    end

    function Q.takeBatch(batchMax, batchBytes, encode)
        local count = #items
        if count == 0 then
            return {}
        end

        local limit = count
        if type(batchMax) == 'number' and batchMax >= 1 and batchMax < limit then
            limit = math.floor(batchMax)
        end

        local batch = {}
        for i = 1, count do
            if #batch >= limit then
                break
            end
            local candidate = {}
            for j = 1, #batch do
                candidate[j] = batch[j]
            end
            candidate[#candidate + 1] = items[i]
            if #batch > 0 and type(batchBytes) == 'number' then
                local size = encodedSize(candidate, encode)
                if size ~= nil and size > batchBytes then
                    break
                end
            end
            batch = candidate
        end

        for _ = 1, #batch do
            table.remove(items, 1)
        end
        inFlight = batch
        return batch
    end

    function Q.putBack(batch)
        batch = batch or inFlight
        if type(batch) ~= 'table' or #batch == 0 then
            return 0
        end
        for i = #batch, 1, -1 do
            table.insert(items, 1, batch[i])
        end
        if inFlight == batch then
            inFlight = nil
        end
        return #batch
    end

    function Q.dropBatch(batch)
        batch = batch or inFlight
        local count = type(batch) == 'table' and #batch or 0
        if inFlight == batch then
            inFlight = nil
        end
        return count
    end

    return Q
end

-- Wait between flushes. fail() doubles the current wait from flushSeconds up to maxSeconds
-- (600) and success() resets it. The second return, changed, is true only when the failure state
-- flips, so the caller warns once per failure and once per recovery rather than per attempt.
function M.newBackoff(flushSeconds, maxSeconds)
    local base = tonumber(flushSeconds) or 60
    local cap = tonumber(maxSeconds) or M.MAX_BACKOFF
    if cap > M.MAX_BACKOFF then
        cap = M.MAX_BACKOFF
    end
    if base < 0 then
        base = 0
    end
    if base > cap then
        base = cap
    end

    local current = base
    local failing = false
    local B = {}

    function B.wait()
        return current
    end

    function B.failing()
        return failing
    end

    function B.fail()
        local changed = not failing
        failing = true
        current = current * 2
        if current > cap then
            current = cap
        end
        return current, changed
    end

    function B.success()
        local changed = failing
        failing = false
        current = base
        return current, changed
    end

    return B
end

return M
