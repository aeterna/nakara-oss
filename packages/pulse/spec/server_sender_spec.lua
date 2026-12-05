-- server_sender_spec.lua -- aeterna_pulse server sender under the devkit harness
-- (docs/specs/aeterna_pulse.md § Batching and sending, § Exports (server), § Tests 4, 5).

local natives = require('helpers.natives')
local resource = require('helpers.resource')

local HERE = debug.getinfo(1, 'S').source:match('^@(.*)/[^/]*$') or '.'
local DIR = HERE .. '/..'
local PLAYER = ('a'):rep(64)

local function setup(opts)
    opts = opts or {}
    natives.reset({ resource = 'aeterna_pulse', side = 'server', now = opts.now or 1000 * 1000 })

    local logs = { debug = {}, info = {}, warn = {}, error = {} }
    local function logger(level)
        return function(msg, fields)
            logs[level][#logs[level] + 1] = { msg = msg, fields = fields }
        end
    end
    local core = {
        log = {
            debug = logger('debug'),
            info = logger('info'),
            warn = logger('warn'),
            error = logger('error'),
        },
        time = { now = function() return math.floor(natives.now() / 1000) end },
    }

    _G.AeternaCore = core
    natives.track_global('AeternaCore')

    local started = opts.started or { nakara_tickets = true }
    natives.stub('GetResourceState', function(name)
        return started[name] and 'started' or 'missing'
    end)

    local delivery = { respond = opts.respond or function() return { ok = true } end }
    local sent = {}
    natives.stub_export('nakara_tickets', 'sendEvents', function(kind, batch)
        sent[#sent + 1] = { kind = kind, batch = batch }
        return delivery.respond(kind, batch, #sent)
    end)

    -- The loader's skip list matches manifest entries, not files expanded from a glob, so skip the whole
    -- server glob and run only sender.lua. main.lua registers commands and identity.lua is its own lane.
    local res = resource.load_resource(DIR, 'server', {
        skip = {
            ['@aeterna_core/import.lua'] = true,
            ['server/*.lua'] = true,
            ['server/identity.lua'] = true,
            ['server/main.lua'] = true,
            ['server/sender.lua'] = true,
        },
    })
    assert(loadfile(DIR .. '/server/sender.lua'))()
    res.exports = natives.exports_of('aeterna_pulse')
    return { core = core, logs = logs, res = res, sent = sent, delivery = delivery, started = started }
end

local function push(at)
    assert.is_true(PulseSender.push(PulseLogic.join(PLAYER, at or 1, { fw = 'qbx' })))
end

describe('aeterna_pulse server sender', function()
    describe('push (§ Batching and sending)', function()
        it('validates an event before it enters the queue', function()
            local h = setup()

            local ok, field = PulseSender.push({ type = 'join', at = 1 })

            assert.is_false(ok)
            assert.are.equal('player', field)
            assert.are.equal(0, h.res.exports.queued())
            assert.are.equal(0, #h.sent)
        end)

        it('flushes on the next tick when the queue reaches batchMax', function()
            local h = setup()
            Config.batchMax = 3

            push(1)
            push(2)
            push(3)
            assert.are.equal(3, h.res.exports.queued())
            assert.are.equal(0, #h.sent)

            natives.advance(0)

            assert.are.equal(1, #h.sent)
            assert.are.equal(3, #h.sent[1].batch)
            assert.are.equal(0, h.res.exports.queued())
        end)
    end)

    describe('success (§ Batching and sending, § Exports (server))', function()
        it('sends the oldest events and empties the queue', function()
            local h = setup()
            push(1)
            push(2)
            push(3)

            PulseSender.flush()

            assert.are.equal(0, h.res.exports.queued())
            assert.are.equal(1, #h.sent)
            assert.are.equal('pulse', h.sent[1].kind)
            assert.are.equal(3, #h.sent[1].batch)
            assert.are.equal(1, h.sent[1].batch[1].at)
            assert.are.equal(2, h.sent[1].batch[2].at)
            assert.are.equal(3, h.sent[1].batch[3].at)
            assert.are.equal(0, #h.logs.warn)
            assert.are.equal(0, #h.logs.error)
        end)

        it('reports lastSend as at, ok and code only, never a hash or salt', function()
            local h = setup()
            assert.is_nil(h.res.exports.lastSend())

            push(1)
            PulseSender.flush()

            local last = h.res.exports.lastSend()
            assert.is_table(last)
            assert.are.equal(1000, last.at)
            assert.is_true(last.ok)
            assert.are.equal('ok', last.code)
            assert.is_nil(last.player)
            assert.is_nil(last.salt)

            local keys = {}
            for key in pairs(last) do
                keys[#keys + 1] = key
            end
            table.sort(keys)
            assert.are.same({ 'at', 'code', 'ok' }, keys)
        end)

        it('resets the backoff to flushSeconds after a success', function()
            local h = setup()
            Config.flushSeconds = 60
            local fail = true
            h.delivery.respond = function()
                if fail then
                    return { ok = false, error = 'network_error' }
                end
                return { ok = true }
            end

            push(1)
            natives.advance(60000)
            assert.are.equal(1, #h.sent)
            assert.are.equal(1, h.res.exports.queued())

            fail = false
            natives.advance(120000)
            assert.are.equal(2, #h.sent)
            assert.are.equal(0, h.res.exports.queued())

            push(2)
            natives.advance(59999)
            assert.are.equal(2, #h.sent)
            natives.advance(1)
            assert.are.equal(3, #h.sent)
            assert.are.equal(0, h.res.exports.queued())
        end)
    end)

    describe('failure (§ Batching and sending, § Tests 5)', function()
        it('keeps the events at the front in order and warns once per failure state', function()
            local h = setup({
                respond = function() return { ok = false, error = 'network_error' } end,
            })
            push(1)
            push(2)
            push(3)

            PulseSender.flush()
            assert.are.equal(3, h.res.exports.queued())
            assert.are.equal(1, #h.sent)
            assert.are.equal(1, h.sent[1].batch[1].at)
            assert.are.equal(2, h.sent[1].batch[2].at)
            assert.are.equal(3, h.sent[1].batch[3].at)
            assert.are.equal(1, #h.logs.warn)

            PulseSender.flush()
            assert.are.equal(3, h.res.exports.queued())
            assert.are.equal(2, #h.sent)
            assert.are.equal(1, h.sent[2].batch[1].at)
            assert.are.equal(1, #h.logs.warn)

            local last = h.res.exports.lastSend()
            assert.is_false(last.ok)
            assert.are.equal('network_error', last.code)
        end)

        it('treats a stopped Tickets as not_started and keeps the queue', function()
            local h = setup({ started = {} })
            push(1)

            PulseSender.flush()

            assert.are.equal(1, h.res.exports.queued())
            assert.are.equal(0, #h.sent)
            assert.are.equal(1, #h.logs.warn)
            assert.are.equal('not_started', h.res.exports.lastSend().code)
        end)

        it('doubles the wait from flushSeconds up to 600 seconds', function()
            local h = setup({
                respond = function() return { ok = false, error = 'network_error' } end,
            })
            Config.flushSeconds = 60
            push(1)

            -- 60, then 120, 240, 480 and finally 600 seconds between attempts.
            natives.advance(60000)
            assert.are.equal(1, #h.sent)
            natives.advance(120000)
            assert.are.equal(2, #h.sent)
            natives.advance(240000)
            assert.are.equal(3, #h.sent)
            natives.advance(480000)
            assert.are.equal(4, #h.sent)

            natives.advance(599000)
            assert.are.equal(4, #h.sent)
            natives.advance(1000)
            assert.are.equal(5, #h.sent)

            natives.advance(599000)
            assert.are.equal(5, #h.sent)
            natives.advance(1000)
            assert.are.equal(6, #h.sent)

            -- One warn for entering the failure state, not one per attempt.
            assert.are.equal(1, #h.logs.warn)
        end)
    end)

    describe('invalid batches (§ Batching and sending)', function()
        it('drops a 400 batch with one error naming the first failing field', function()
            local h = setup({
                respond = function()
                    return { ok = false, status = 400, error = 'invalid', field = 'player' }
                end,
            })
            push(1)
            push(2)
            push(3)

            PulseSender.flush()

            assert.are.equal(0, h.res.exports.queued())
            assert.are.equal(1, #h.sent)
            assert.are.equal(3, #h.sent[1].batch)
            assert.are.equal(1, #h.logs.error)
            assert.are.equal('player', h.logs.error[1].fields.field)
            assert.are.equal(0, #h.logs.warn)

            local last = h.res.exports.lastSend()
            assert.is_false(last.ok)
            assert.are.equal('invalid', last.code)
        end)
    end)

    describe('batch and queue bounds (§ Tests 4, 5)', function()
        it('takes at most Config.batchMax events per send', function()
            local h = setup()
            Config.batchMax = 2
            push(1)
            push(2)
            push(3)
            push(4)
            push(5)

            PulseSender.flush()
            assert.are.equal(2, #h.sent[1].batch)
            assert.are.equal(3, h.res.exports.queued())

            PulseSender.flush()
            assert.are.equal(2, #h.sent[2].batch)
            assert.are.equal(1, h.res.exports.queued())

            PulseSender.flush()
            assert.are.equal(1, #h.sent[3].batch)
            assert.are.equal(0, h.res.exports.queued())
        end)

        it('cuts a batch before its encoded JSON passes Config.batchBytes', function()
            local h = setup()
            Config.batchMax = 200
            Config.batchBytes = 800
            for i = 1, 50 do
                push(i)
            end

            PulseSender.flush()

            local batch = h.sent[1].batch
            assert.is_true(#batch > 1)
            assert.is_true(#batch < 50)
            assert.is_true(#json.encode(batch) <= 800)
        end)

        it('drops the oldest events when the queue passes Config.queueMax', function()
            local h = setup()
            Config.queueMax = 3
            Config.batchMax = 200
            for i = 1, 5 do
                push(i)
            end

            assert.are.equal(3, h.res.exports.queued())

            PulseSender.flush()

            assert.are.equal(3, #h.sent[1].batch)
            assert.are.equal(3, h.sent[1].batch[1].at)
            assert.are.equal(4, h.sent[1].batch[2].at)
            assert.are.equal(5, h.sent[1].batch[3].at)
            assert.are.equal(1, #h.logs.warn)
            assert.are.equal(2, h.logs.warn[1].fields.dropped)
        end)
    end)

    describe('resource stop (§ Batching and sending)', function()
        it('tries one last send only for this resource', function()
            local h = setup()
            push(1)
            push(2)

            natives.fire('onResourceStop', 'another_resource')
            assert.are.equal(0, #h.sent)
            assert.are.equal(2, h.res.exports.queued())

            natives.fire('onResourceStop', 'aeterna_pulse')
            assert.are.equal(1, #h.sent)
            assert.are.equal(2, #h.sent[1].batch)
            assert.are.equal(0, h.res.exports.queued())
        end)
    end)
end)
