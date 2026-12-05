-- pulse_logic_spec.lua -- pure event, session, queue and backoff logic for aeterna_pulse
-- (docs/specs/aeterna_pulse.md § Events recorded, § Batching and sending, § Tests 3, 4, 5, 7).
-- Loads shared/logic/pulse.lua on a stock Lua interpreter; no natives, KVP or exports are involved.

local natives = require('helpers.natives')

local HERE = debug.getinfo(1, 'S').source:match('^@(.*)/[^/]*$') or '.'
local LOGIC = HERE .. '/../shared/logic/pulse.lua'

local PLAYER = ('a'):rep(64)

local P

before_each(function()
    natives.reset()
    PulseLogic = nil
    P = assert(loadfile(LOGIC))()
end)

local function fill(queue, count, build)
    local dropped = 0
    for i = 1, count do
        dropped = dropped + queue.push((build or P.join)(PLAYER, i))
    end
    return dropped
end

describe('aeterna_pulse logic', function()
    describe('event builders and envelope (§ Events recorded, § Tests 7)', function()
        it('builds a per-player envelope with the type, the hash and an integer at', function()
            local event = P.join(PLAYER, 100, { fw = 'qbx' })
            assert.are.equal('join', event.type)
            assert.are.equal(PLAYER, event.player)
            assert.are.equal(100, event.at)
            assert.are.same({ fw = 'qbx' }, event.data)

            local bare = P.gate_approved(PLAYER, 200)
            assert.are.equal('gate_approved', bare.type)
            assert.are.equal(PLAYER, bare.player)
            assert.are.equal(200, bare.at)
            assert.is_nil(bare.data)
        end)

        it('builds guard_count as an aggregate with no player field', function()
            local event = P.guard_count(300, { check = 'explosion', n = 4 })
            assert.are.equal('guard_count', event.type)
            assert.are.equal(300, event.at)
            assert.are.same({ check = 'explosion', n = 4 }, event.data)
            assert.is_nil(event.player)
        end)

        it('accepts a valid per-player event and a valid aggregate event', function()
            assert.is_true(P.validate(P.join(PLAYER, 100, { fw = 'standalone' }), json.encode))
            assert.is_true(P.validate(P.leave(PLAYER, 100, { seconds = 30 }), json.encode))
            assert.is_true(P.validate(P.firsthour_step(PLAYER, 100, { step = 's1', index = 1, total = 3 }),
                json.encode))
            assert.is_true(P.validate(P.firsthour_done(PLAYER, 100, { seconds = 600 }), json.encode))
            assert.is_true(P.validate(P.gate_approved(PLAYER, 100), json.encode))
            assert.is_true(P.validate(P.guard_count(100, { check = 'money', n = 1 }), json.encode))
        end)

        it('refuses a bad type, a missing or malformed player, and a non-integer at', function()
            local ok, field = P.validate({ type = 'other', player = PLAYER, at = 1 }, json.encode)
            assert.is_false(ok)
            assert.are.equal('type', field)

            ok, field = P.validate({ type = 'join', at = 1 }, json.encode)
            assert.is_false(ok)
            assert.are.equal('player', field)

            ok, field = P.validate({ type = 'join', player = ('A'):rep(64), at = 1 }, json.encode)
            assert.is_false(ok)
            assert.are.equal('player', field)

            ok, field = P.validate({ type = 'join', player = ('a'):rep(63), at = 1 }, json.encode)
            assert.is_false(ok)
            assert.are.equal('player', field)

            ok, field = P.validate({ type = 'leave', player = PLAYER, at = 1.5 }, json.encode)
            assert.is_false(ok)
            assert.are.equal('at', field)

            ok, field = P.validate({ type = 'leave', player = PLAYER, at = '1' }, json.encode)
            assert.is_false(ok)
            assert.are.equal('at', field)
        end)

        it('refuses a player on guard_count and a missing guard_count data table', function()
            local ok, field = P.validate({ type = 'guard_count', player = PLAYER, at = 1,
                data = { check = 'money', n = 1 } }, json.encode)
            assert.is_false(ok)
            assert.are.equal('player', field)

            ok, field = P.validate(P.guard_count(1), json.encode)
            assert.is_false(ok)
            assert.are.equal('data', field)
        end)

        it('refuses data whose JSON is over 1024 bytes and accepts one at the limit', function()
            -- {"blob":"…"} adds 11 bytes around the string
            local atLimit = { blob = ('x'):rep(1013) }
            assert.are.equal(1024, #json.encode(atLimit))
            assert.is_true(P.validate(P.join(PLAYER, 1, atLimit), json.encode))

            local over = { blob = ('x'):rep(1014) }
            local ok, field = P.validate(P.join(PLAYER, 1, over), json.encode)
            assert.is_false(ok)
            assert.are.equal('data', field)
        end)
    end)

    describe('sessions (§ Events recorded, § Tests 3)', function()
        it('turns a join and leave of the same source into seconds', function()
            local sessions = P.newSessions()
            sessions.join(1, 100)
            assert.are.same({ seconds = 30 }, sessions.leave(1, 130))
        end)

        it('sends no leave data for a source that never joined', function()
            local sessions = P.newSessions()
            assert.is_nil(sessions.leave(1, 100))
            sessions.join(2, 50)
            assert.is_nil(sessions.leave(1, 100))
        end)

        it('forgets a closed session so a second leave returns nothing', function()
            local sessions = P.newSessions()
            sessions.join(1, 100)
            assert.are.same({ seconds = 10 }, sessions.leave(1, 110))
            assert.is_nil(sessions.leave(1, 120))
        end)

        it('starts a fresh session after logout then load', function()
            local sessions = P.newSessions()
            sessions.join(1, 100)
            assert.are.same({ seconds = 60 }, sessions.leave(1, 160))

            sessions.join(1, 200)
            assert.are.same({ seconds = 60 }, sessions.leave(1, 260))
        end)
    end)

    describe('queue and batching (§ Batching and sending, § Tests 4, 5)', function()
        it('takes 450 events as batches of 200, 200 and 50', function()
            local queue = P.newQueue(2000)
            fill(queue, 450)

            local first = queue.takeBatch(200, 60000, json.encode)
            assert.are.equal(200, #first)
            assert.are.equal(250, queue.size())

            local second = queue.takeBatch(200, 60000, json.encode)
            assert.are.equal(200, #second)
            assert.are.equal(50, queue.size())

            local third = queue.takeBatch(200, 60000, json.encode)
            assert.are.equal(50, #third)
            assert.are.equal(0, queue.size())
            assert.are.equal(1, first[1].at)
            assert.are.equal(450, third[50].at)

            assert.are.equal(0, #queue.takeBatch(200, 60000, json.encode))
        end)

        it('cuts a batch before its encoded JSON passes batchBytes', function()
            local queue = P.newQueue(2000)
            local events = {}
            for i = 1, 50 do
                events[i] = P.join(PLAYER, i, { fw = 'qbx' })
                queue.push(events[i])
            end

            local batch = queue.takeBatch(200, 800, json.encode)
            assert.is_true(#batch > 1)
            assert.is_true(#batch < 50)
            assert.is_true(#json.encode(batch) <= 800)

            local withNext = {}
            for i = 1, #batch do
                withNext[i] = batch[i]
            end
            withNext[#withNext + 1] = events[#batch + 1]
            assert.is_true(#json.encode(withNext) > 800)
        end)

        it('drops the oldest events past queueMax and reports how many', function()
            local queue = P.newQueue(5)
            local dropped = fill(queue, 8)
            assert.are.equal(3, dropped)
            assert.are.equal(5, queue.size())

            local batch = queue.takeBatch(5, 60000, json.encode)
            assert.are.equal(5, #batch)
            assert.are.equal(4, batch[1].at)
            assert.are.equal(8, batch[5].at)

            assert.are.equal(0, P.newQueue(5).push(P.join(PLAYER, 1)))
        end)

        it('puts a taken batch back at the front in its original order', function()
            local queue = P.newQueue(2000)
            fill(queue, 5)
            local batch = queue.takeBatch(2, 60000, json.encode)
            assert.are.equal(2, #batch)
            assert.are.equal(3, queue.size())

            queue.putBack(batch)
            assert.are.equal(5, queue.size())
            local again = queue.takeBatch(5, 60000, json.encode)
            assert.are.equal(1, again[1].at)
            assert.are.equal(5, again[5].at)
        end)

        it('drops a taken batch instead of returning it to the queue', function()
            local queue = P.newQueue(2000)
            fill(queue, 3)
            local batch = queue.takeBatch(2, 60000, json.encode)
            assert.are.equal(2, queue.dropBatch(batch))
            assert.are.equal(1, queue.size())

            local rest = queue.takeBatch(2000, 60000, json.encode)
            assert.are.equal(1, #rest)
            assert.are.equal(3, rest[1].at)
        end)
    end)

    describe('backoff (§ Batching and sending, § Tests 5)', function()
        it('doubles the wait on failure, caps at 600 and reports only the state change', function()
            local backoff = P.newBackoff(60)
            assert.are.equal(60, backoff.wait())

            local wait, changed = backoff.fail()
            assert.are.equal(120, wait)
            assert.is_true(changed)

            wait, changed = backoff.fail()
            assert.are.equal(240, wait)
            assert.is_false(changed)

            wait, changed = backoff.fail()
            assert.are.equal(480, wait)
            assert.is_false(changed)

            wait, changed = backoff.fail()
            assert.are.equal(600, wait)
            assert.is_false(changed)

            wait, changed = backoff.fail()
            assert.are.equal(600, wait)
            assert.is_false(changed)
            assert.are.equal(600, backoff.wait())
        end)

        it('resets to flushSeconds on success and notices the recovery once', function()
            local backoff = P.newBackoff(60)
            backoff.fail()
            backoff.fail()

            local wait, changed = backoff.success()
            assert.are.equal(60, wait)
            assert.is_true(changed)

            wait, changed = backoff.success()
            assert.are.equal(60, wait)
            assert.is_false(changed)

            wait, changed = backoff.fail()
            assert.are.equal(120, wait)
            assert.is_true(changed)
        end)

        it('caps a flushSeconds above 600 at the maximum wait', function()
            local backoff = P.newBackoff(900)
            assert.are.equal(600, backoff.wait())
            local wait, changed = backoff.fail()
            assert.are.equal(600, wait)
            assert.is_true(changed)
        end)
    end)
end)
