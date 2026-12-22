-- server_main_spec.lua -- aeterna_firsthour server main under the devkit harness
-- (docs/specs/aeterna_firsthour.md § Progress, § Step kinds, § Reward, § Exports (server), § Events,
-- § Events (network), § Commands and keys, § New characters).

local natives = require('helpers.natives')
local resource = require('helpers.resource')

local HERE = debug.getinfo(1, 'S').source:match('^@(.*)/[^/]*$') or '.'
local DIR = HERE .. '/..'
local CORE_VALIDATE = DIR .. '/../core/shared/logic/validate.lua'

local function translate(key, vars)
    local text = (Locales and Locales.en and Locales.en[key]) or key
    if type(vars) == 'table' then
        text = text:gsub('{([%w_]+)}', function(k)
            local value = vars[k]
            return value ~= nil and tostring(value) or ('{' .. k .. '}')
        end)
    end
    return text
end

local function setup(opts)
    opts = opts or {}
    natives.reset({ resource = 'aeterna_firsthour', side = 'server', now = opts.now or 0, invoker = opts.invoker })

    local logs = { debug = {}, info = {}, warn = {}, error = {} }
    local commands = {}
    local ace = opts.ace or {}
    local fwName = opts.fwName or 'qbx'
    local fwPlayer = opts.fwPlayer or function(src)
        return { citizenid = 'c' .. tostring(src), job = { name = 'unemployed' } }
    end
    local buckets = {}

    local core = {
        log = {
            debug = function(msg, fields) logs.debug[#logs.debug + 1] = { msg = msg, fields = fields } end,
            info = function(msg, fields) logs.info[#logs.info + 1] = { msg = msg, fields = fields } end,
            warn = function(msg, fields) logs.warn[#logs.warn + 1] = { msg = msg, fields = fields } end,
            error = function(msg, fields) logs.error[#logs.error + 1] = { msg = msg, fields = fields } end,
        },
        t = translate,
        time = { now = function() return math.floor(natives.now() / 1000) end },
        rateLimit = function(src, key, max, windowMs)
            local bucket = tostring(src) .. ':' .. tostring(key)
            local list, nowMs, kept = buckets[bucket] or {}, natives.now(), {}
            for i = 1, #list do
                if list[i] > nowMs - windowMs then
                    kept[#kept + 1] = list[i]
                end
            end
            if #kept >= max then
                buckets[bucket] = kept
                return false
            end
            kept[#kept + 1] = nowMs
            buckets[bucket] = kept
            return true
        end,
        can = function(src, action)
            if tonumber(src) == 0 then return true end
            return ace[tonumber(src)] == true
        end,
        yes = function(value) return value == true or value == 1 end,
        fw = {
            ready = function() return true end,
            name = function() return fwName end,
            player = function(src)
                local ok, player = pcall(fwPlayer, src)
                if ok then return player end
                return nil
            end,
            item = {
                count = function(src, name)
                    local fn = opts.itemCount or function() return 0 end
                    local ok, count = pcall(fn, src, name)
                    if ok then return count end
                    return nil
                end,
                add = function() return true end,
            },
            money = {
                add = function(src, account, amount, reason)
                    local fn = opts.moneyAdd or function() return true end
                    return fn(src, account, amount, reason)
                end,
            },
        },
    }

    local sessions = opts.sessions
    if sessions then
        core.session = function(src)
            return sessions[tonumber(src)]
        end
        core.sessionValid = function(src, session)
            return session ~= nil and sessions[tonumber(src)] == session
        end
    end

    _G.AeternaCore = core
    natives.track_global('AeternaCore')
    assert(loadfile(CORE_VALIDATE))()

    natives.stub('RegisterCommand', function(name, fn) commands[name] = fn end)
    natives.stub('GetPlayerPed', function(src) return tonumber(src) end)
    natives.stub('GetPlayerIdentifierByType', function() return nil end)
    natives.stub('IsPlayerAceAllowed', function(src, action) return ace[tonumber(src)] == true end)
    natives.stub_export('aeterna_core', 'addSelftest', function(name) return name end)
    natives.stub_export('aeterna_core', 'reportSelftest', function() return true end)

    local res = resource.load_resource(DIR, 'server', {
        skip = { ['@aeterna_core/import.lua'] = true },
    })
    return { core = core, logs = logs, commands = commands, res = res, ace = ace, sessions = sessions }
end

local function who(src) return 'cid:c' .. tostring(src) end

local function timeStep(id, seconds, title)
    return {
        id = id,
        title = title or 'firsthour.sample.arrive.title',
        kind = 'time',
        args = { seconds = seconds or 10 },
    }
end

local function eventStep(id)
    return {
        id = id,
        title = 'firsthour.sample.checklist.title',
        kind = 'event',
        args = { name = id },
    }
end

local function commandStep(id)
    return {
        id = id,
        title = 'firsthour.sample.checklist.title',
        kind = 'command',
        args = { command = 'aeterna_firsthour_open' },
    }
end

local function lastClient(name)
    local entries = natives.emitted('client', name)
    return entries[#entries]
end

local function lastLocal(name)
    local entries = natives.emitted('local', name)
    return entries[#entries]
end

describe('aeterna_firsthour server main', function()
    describe('start, resume and existing on load (§ New characters)', function()
        it('starts a new character, saves it and sends translated cl:state', function()
            local h = setup({ now = 1000 * 1000 })
            Config.existingGraceHours = 0
            natives.set_kvp(FirsthourStore.INSTALLED, '0')

            natives.fire('aeterna_core:fw:playerLoaded', 1)

            local record = FirsthourStore.load(who(1))
            assert.are.equal('active', record.state)
            assert.are.equal(1, record.step)
            assert.are.equal('arrive', record.stepId)

            local sent = lastClient('aeterna_firsthour:cl:state')
            assert.is_truthy(sent)
            assert.are.equal(1, sent.target)
            assert.are.equal('active', sent.args[1].state)
            assert.are.equal(1, sent.args[1].index)
            assert.are.equal(5, sent.args[1].total)
            assert.are.equal('Look around', sent.args[1].title)
            assert.are.equal('Walk around and get used to the city.', sent.args[1].hint)
            assert.is_true(sent.args[1].allowSkip)
        end)

        it('resumes an active record and logs one reindex line with the moved count', function()
            local h = setup({ now = 1000 * 1000 })
            Config.existingGraceHours = 0
            Config.steps = { timeStep('first'), timeStep('second', 10, 'firsthour.sample.phone.title') }
            local record = FirsthourProgress.create(0, Config.steps)
            record.step = 2
            record.stepId = 'second'
            record.done = { 'first' }
            FirsthourStore.save(who(1), record)

            natives.fire('aeterna_core:fw:playerLoaded', 1)

            local loaded = FirsthourStore.load(who(1))
            assert.are.equal('active', loaded.state)
            assert.are.equal(2, loaded.step)
            assert.are.same({ 'first' }, loaded.done)
            assert.are.equal(1, #h.logs.info)
            assert.are.equal(who(1), h.logs.info[1].fields.who)
            assert.are.equal(0, h.logs.info[1].fields.moved)
        end)

        it('marks an unrecorded character inside the grace window existing', function()
            setup({ now = 1001 * 1000 })
            Config.existingGraceHours = 72
            natives.set_kvp(FirsthourStore.INSTALLED, '1000')

            natives.fire('aeterna_core:fw:playerLoaded', 1)

            local record = FirsthourStore.load(who(1))
            assert.are.equal('existing', record.state)
            assert.are.equal('existing', lastClient('aeterna_firsthour:cl:state').args[1].state)
        end)

        it('moves a resumed record to the first not-done step and logs moved = 1', function()
            local h = setup({ now = 1000 * 1000 })
            Config.existingGraceHours = 0
            local before = {
                timeStep('first'),
                timeStep('second', 10, 'firsthour.sample.phone.title'),
                timeStep('third', 10, 'firsthour.sample.checklist.title'),
            }
            local record = FirsthourProgress.create(0, before)
            record.step = 3
            record.stepId = 'third'
            record.done = { 'first' }
            FirsthourStore.save(who(1), record)
            Config.steps = {
                timeStep('first'),
                timeStep('second', 10, 'firsthour.sample.phone.title'),
            }

            natives.fire('aeterna_core:fw:playerLoaded', 1)

            local loaded = FirsthourStore.load(who(1))
            assert.are.equal(2, loaded.step)
            assert.are.equal('second', loaded.stepId)
            assert.are.equal(1, h.logs.info[1].fields.moved)
        end)

        it('pauses on playerUnloaded and saves the online seconds played so far', function()
            setup({ now = 1000 * 1000 })
            Config.existingGraceHours = 0
            Config.checkSeconds = 5
            Config.steps = { timeStep('wait', 3600) }
            natives.set_kvp(FirsthourStore.INSTALLED, '0')
            natives.fire('aeterna_core:fw:playerLoaded', 1)
            natives.advance(5000)

            natives.fire('aeterna_core:fw:playerUnloaded', 1)

            local record = FirsthourStore.load(who(1))
            assert.are.equal('active', record.state)
            assert.are.equal(5, record.played)

            natives.advance(5000)
            assert.are.equal(5, FirsthourStore.load(who(1)).played)
        end)
    end)

    describe('step checks (§ Step kinds)', function()
        it('completes a time step after the configured online seconds', function()
            setup({ now = 1000 * 1000 })
            Config.existingGraceHours = 0
            Config.checkSeconds = 5
            Config.steps = { timeStep('wait', 10), timeStep('next', 10) }
            natives.set_kvp(FirsthourStore.INSTALLED, '0')
            natives.fire('aeterna_core:fw:playerLoaded', 1)

            natives.advance(5000)
            assert.are.equal(1, FirsthourStore.load(who(1)).step)
            assert.are.equal(0, #natives.emitted('local', 'aeterna_firsthour:stepDone'))

            natives.advance(5000)
            assert.are.equal(2, FirsthourStore.load(who(1)).step)
            local done = lastLocal('aeterna_firsthour:stepDone')
            assert.are.equal('wait', done.args[1].step)
            assert.are.equal(1, done.args[1].index)
            assert.are.equal(2, done.args[1].total)
        end)

        it('completes a near step only inside the radius', function()
            setup({ now = 1000 * 1000 })
            Config.existingGraceHours = 0
            Config.checkSeconds = 5
            Config.steps = {
                { id = 'walk', title = 'firsthour.sample.phone.title', kind = 'near',
                    args = { x = 10.0, y = 0.0, z = 0.0, radius = 5.0 } },
                timeStep('after', 10),
            }
            natives.set_kvp(FirsthourStore.INSTALLED, '0')
            natives.add_ped(1, { coords = vector3(0.0, 0.0, 0.0) })
            natives.fire('aeterna_core:fw:playerLoaded', 1)

            natives.advance(5000)
            assert.are.equal(1, FirsthourStore.load(who(1)).step)
            assert.are.equal(0, #natives.emitted('local', 'aeterna_firsthour:stepDone'))

            natives.set_entity_coords(1, vector3(11.0, 0.0, 0.0))
            natives.advance(5000)
            assert.are.equal(2, FirsthourStore.load(who(1)).step)
            assert.are.equal('walk', lastLocal('aeterna_firsthour:stepDone').args[1].step)
        end)

        for _, loopKind in ipairs({ 'item', 'job' }) do
            local kind = loopKind
            it('skips a ' .. kind .. ' step with one warn in standalone', function()
                local h = setup({ now = 1000 * 1000, fwName = 'standalone' })
                Config.existingGraceHours = 0
                Config.checkSeconds = 5
                Config.steps = {
                    { id = kind, title = 'firsthour.sample.arrive.title', kind = kind,
                        args = kind == 'item' and { name = 'water', count = 1 } or { names = { 'police' } } },
                }
                natives.set_kvp(FirsthourStore.INSTALLED, '0')
                natives.fire('aeterna_core:fw:playerLoaded', 1)

                natives.advance(5000)
                natives.advance(5000)

                assert.are.equal('done', FirsthourStore.load(who(1)).state)
                assert.are.equal(1, #h.logs.warn)
                assert.are.equal(kind, h.logs.warn[1].fields.kind)
            end)
        end

        it('opening the checklist completes the command step', function()
            local h = setup({ now = 1000 * 1000 })
            local shown = {}
            natives.stub_export('aeterna_uikit', 'open', function(_, spec)
                shown[#shown + 1] = spec.blocks[1].items[1].meta
                return 'p' .. #shown
            end)
            Config.existingGraceHours = 0
            Config.steps = { commandStep('look'), timeStep('after', 100) }
            natives.set_kvp(FirsthourStore.INSTALLED, '0')
            natives.fire('aeterna_core:fw:playerLoaded', 1)

            natives.fire_net('aeterna_firsthour:sv:hello', 1, { open = true })

            assert.are.equal(2, FirsthourStore.load(who(1)).step)
            assert.are.equal('look', lastLocal('aeterna_firsthour:stepDone').args[1].step)
            assert.are.equal('Done', shown[#shown])
        end)

        it('opening the checklist from the uikit menu completes the command step', function()
            setup({ now = 1000 * 1000 })
            natives.stub_export('aeterna_uikit', 'open', function() return 'p1' end)
            Config.existingGraceHours = 0
            Config.steps = { commandStep('look'), timeStep('after', 100) }
            natives.set_kvp(FirsthourStore.INSTALLED, '0')
            natives.fire('aeterna_core:fw:playerLoaded', 1)

            natives.fire('aeterna_uikit:menu', 1, { owner = 'aeterna_firsthour', id = 'firsthour' })

            assert.are.equal(2, FirsthourStore.load(who(1)).step)
        end)

        it('an automatic hello does not complete the command step', function()
            setup({ now = 1000 * 1000 })
            Config.existingGraceHours = 0
            Config.steps = { commandStep('look'), timeStep('after', 100) }
            natives.set_kvp(FirsthourStore.INSTALLED, '0')
            natives.fire('aeterna_core:fw:playerLoaded', 1)

            natives.fire_net('aeterna_firsthour:sv:hello', 1)
            natives.fire_net('aeterna_firsthour:sv:hello', 1, { open = false })
            natives.advance(5000)

            assert.are.equal(1, FirsthourStore.load(who(1)).step)
        end)

        it('the shipped sample path can be finished and pays the reward once', function()
            local h = setup({ now = 1000 * 1000 })
            local paid = {}
            h.core.fw.money.add = function(_, _, amount)
                paid[#paid + 1] = amount
                return true
            end
            Config.existingGraceHours = 0
            natives.set_kvp(FirsthourStore.INSTALLED, '0')
            natives.add_ped(1, { coords = vector3(0.0, 0.0, 0.0) })
            natives.fire('aeterna_core:fw:playerLoaded', 1)

            for i = 1, #Config.steps do
                local step = Config.steps[i]
                assert.are.equal(i, FirsthourStore.load(who(1)).step)
                if step.kind == 'near' then
                    natives.set_entity_coords(1, vector3(step.args.x, step.args.y, step.args.z))
                    natives.advance(5000)
                elseif step.kind == 'command' then
                    natives.fire_net('aeterna_firsthour:sv:hello', 1, { open = true })
                else
                    for _ = 1, step.args.seconds / 5 do natives.advance(5000) end
                end
            end
            natives.advance(5000)

            assert.are.equal('done', FirsthourStore.load(who(1)).state)
            assert.are.same({ 500 }, paid)
        end)

        it('a standalone server skips item and job steps and goes on', function()
            local h = setup({ now = 1000 * 1000, fwName = 'standalone' })
            local metas
            natives.stub_export('aeterna_uikit', 'open', function(_, spec)
                metas = spec.blocks[1].items
                return 'p1'
            end)
            local paid = {}
            h.core.fw.money.add = function(_, _, amount)
                paid[#paid + 1] = amount
                return false, 'unsupported'
            end
            local money = { money = { account = 'cash', amount = 50 } }
            Config.existingGraceHours = 0
            Config.steps = {
                timeStep('one', 10),
                { id = 'water', title = 'firsthour.sample.arrive.title', kind = 'item',
                    args = { name = 'water', count = 1 }, reward = money },
                { id = 'cop', title = 'firsthour.sample.arrive.title', kind = 'job',
                    args = { names = { 'police' } }, reward = money },
                timeStep('two', 100),
            }
            natives.set_kvp(FirsthourStore.INSTALLED, '0')
            natives.fire('aeterna_core:fw:playerLoaded', 1)

            natives.advance(5000)
            natives.advance(5000)
            natives.fire_net('aeterna_firsthour:sv:hello', 1, { open = true })

            local record = FirsthourStore.load(who(1))
            assert.are.equal('active', record.state)
            assert.are.equal(4, record.step)
            assert.are.same({}, paid)
            assert.are.equal(1, #natives.emitted('local', 'aeterna_firsthour:stepDone'))
            assert.are.equal(2, #h.logs.warn)
            assert.are.equal('Not available on this server', metas[2].meta)
            assert.are.equal('Not available on this server', metas[3].meta)
        end)

        it('logs one warn at start for a locale key missing in both languages', function()
            local h = setup({ now = 1000 * 1000 })
            local step = timeStep('wait', 100, 'no.such.title')
            step.hint = 'no.such.hint'
            Config.steps = { step }

            natives.advance(5000)
            natives.advance(5000)

            assert.are.equal(2, #h.logs.warn)
            assert.are.equal('no.such.title', h.logs.warn[1].fields.key)
            assert.are.equal('no.such.hint', h.logs.warn[2].fields.key)
        end)
    end)

    describe('a server id reused while a payment waits (§ Reward)', function()
        -- Player c1 is on the path; the first bridge call swaps server id 1 to another player before it returns.
        local function swapping(money)
            local cid, sessions, paid, items = 'c1', { [1] = 's1' }, {}, {}
            local h = setup({ now = 1000 * 1000, sessions = sessions,
                fwPlayer = function() return { citizenid = cid } end })
            h.core.fw.money.add = function(_, _, amount)
                paid[#paid + 1] = amount
                if #paid == 1 then cid, sessions[1] = 'c2', 's2' end
                return true
            end
            h.core.fw.item.add = function(_, name)
                items[#items + 1] = name
                return true
            end
            Config.existingGraceHours = 0
            Config.steps = { timeStep('one', 10) }
            Config.steps[1].reward = money
            Config.reward = { money = { account = 'cash', amount = 500 }, items = { { name = 'water', count = 2 } } }
            natives.set_kvp(FirsthourStore.INSTALLED, '0')
            local function rejoin()
                cid, sessions[1] = 'c1', 's3'
                natives.fire('aeterna_core:fw:playerLoaded', 1)
                natives.advance(5000)
                natives.advance(5000)
            end
            return paid, items, rejoin
        end

        local function finish()
            natives.fire('aeterna_core:fw:playerLoaded', 1)
            natives.advance(5000)
            natives.advance(5000)
        end

        it('does not pay the final reward to the new player, and pays the right one later', function()
            local paid, items, rejoin = swapping({ money = { account = 'cash', amount = 50 } })
            finish()
            assert.are.same({ 50 }, paid)
            assert.are.same({}, items)
            assert.are_not.equal('given', FirsthourStore.load(who(1)).rewarded._final)

            rejoin()
            assert.are.same({ 50, 500 }, paid)
            assert.are.same({ 'water' }, items)
            assert.are.equal('given', FirsthourStore.load(who(1)).rewarded._final)
        end)

        it('gives no items after the id changed during the money payment', function()
            local paid, items, rejoin = swapping(nil)
            finish()
            assert.are.same({ 500 }, paid)
            assert.are.same({}, items)
            assert.are_not.equal('given', FirsthourStore.load(who(1)).rewarded._final)

            rejoin()
            assert.are.same({ 500 }, paid)
            assert.are.same({ 'water' }, items)
        end)

        it('stops repairing when the id changes between two payments', function()
            local paid, _, rejoin = swapping({ money = { account = 'cash', amount = 50 } })
            local record = FirsthourProgress.create(0, Config.steps)
            record.state = 'done'
            record.rewarded = { one = 'failed:framework', _final = 'failed:framework' }
            FirsthourStore.save(who(1), record)

            finish()
            assert.are.same({ 50 }, paid)
            assert.are.equal('failed:framework', FirsthourStore.load(who(1)).rewarded._final)

            rejoin()
            assert.are.same({ 50, 500 }, paid)
        end)
    end)

    describe('restarting the resource', function()
        it('loads a player already online once', function()
            local h = setup({ now = 1000 * 1000 })
            natives.add_player(1)
            Config.existingGraceHours = 0
            natives.set_kvp(FirsthourStore.INSTALLED, '0')

            natives.advance(0)
            assert.are.equal('active', FirsthourStore.load(who(1)).state)
            natives.fire('aeterna_core:fw:playerLoaded', 1) -- core may announce the player too

            assert.are.equal(0, #h.logs.info)
        end)

        it('saves the played time when the resource stops', function()
            setup({ now = 1000 * 1000 })
            Config.existingGraceHours = 0
            Config.checkSeconds = 5
            Config.steps = { timeStep('wait', 3600) }
            natives.set_kvp(FirsthourStore.INSTALLED, '0')
            natives.fire('aeterna_core:fw:playerLoaded', 1)
            natives.advance(5000)

            natives.fire('onResourceStop', 'aeterna_firsthour')

            assert.are.equal(5, FirsthourStore.load(who(1)).stepPlayed)
        end)
    end)

    describe('complete (§ Exports (server), § Step kinds)', function()
        it('returns not_on_path when the player has no active online record', function()
            local h = setup({ invoker = 'other_resource' })
            Config.steps = { eventStep('go') }

            local ok, err = h.res.exports.complete(1, 'go')

            assert.is_false(ok)
            assert.are.equal('not_on_path', err)
        end)

        it('returns not_current for a later step', function()
            local h = setup({ now = 1000 * 1000, invoker = 'other_resource' })
            Config.existingGraceHours = 0
            Config.steps = { eventStep('go'), eventStep('later') }
            natives.set_kvp(FirsthourStore.INSTALLED, '0')
            natives.fire('aeterna_core:fw:playerLoaded', 1)

            local ok, err = h.res.exports.complete(1, 'later')

            assert.is_false(ok)
            assert.are.equal('not_current', err)
        end)

        it('returns wrong_kind for a non-event current step', function()
            local h = setup({ now = 1000 * 1000, invoker = 'other_resource' })
            Config.existingGraceHours = 0
            Config.steps = { timeStep('walk', 100) }
            natives.set_kvp(FirsthourStore.INSTALLED, '0')
            natives.fire('aeterna_core:fw:playerLoaded', 1)

            local ok, err = h.res.exports.complete(1, 'walk')

            assert.is_false(ok)
            assert.are.equal('wrong_kind', err)
        end)

        it('completes the current event step and rate-limits the caller at 10 / 10 s', function()
            local h = setup({ now = 1000 * 1000, invoker = 'other_resource' })
            Config.existingGraceHours = 0
            Config.checkSeconds = 5
            Config.steps = { eventStep('go'), timeStep('after', 100) }
            natives.set_kvp(FirsthourStore.INSTALLED, '0')
            natives.fire('aeterna_core:fw:playerLoaded', 1)

            local ok, err = h.res.exports.complete(1, 'go')
            assert.is_true(ok)
            assert.is_nil(err)
            assert.are.equal('go', lastLocal('aeterna_firsthour:stepDone').args[1].step)

            local lastOk, lastErr
            for _ = 1, 10 do
                lastOk, lastErr = h.res.exports.complete(1, 'go')
            end
            assert.is_false(lastOk)
            assert.are.equal('rate', lastErr)
        end)

        it('accepts the same completion through the server-local event', function()
            setup({ now = 1000 * 1000 })
            Config.existingGraceHours = 0
            Config.steps = { eventStep('go') }
            natives.set_kvp(FirsthourStore.INSTALLED, '0')
            natives.fire('aeterna_core:fw:playerLoaded', 1)

            natives.fire('aeterna_firsthour:complete', 1, 'go')

            assert.are.equal('done', FirsthourStore.load(who(1)).state)
            assert.are.equal('go', lastLocal('aeterna_firsthour:stepDone').args[1].step)
        end)
    end)

    describe('network events (§ Events (network))', function()
        it('needs payload.confirm == true before saving skipped', function()
            setup({ now = 1000 * 1000 })
            Config.existingGraceHours = 0
            Config.checkSeconds = 5
            Config.steps = { timeStep('wait', 3600) }
            natives.set_kvp(FirsthourStore.INSTALLED, '0')
            natives.fire('aeterna_core:fw:playerLoaded', 1)

            natives.fire_net('aeterna_firsthour:sv:skip', 1, { confirm = false })
            assert.are.equal('active', FirsthourStore.load(who(1)).state)

            natives.advance(5000)
            natives.fire_net('aeterna_firsthour:sv:skip', 1, { confirm = true })

            assert.are.equal('skipped', FirsthourStore.load(who(1)).state)
            assert.are.equal('skipped', lastClient('aeterna_firsthour:cl:state').args[1].state)
        end)

        it('answers sv:hello with cl:state', function()
            setup({ now = 1000 * 1000 })
            Config.existingGraceHours = 0
            natives.set_kvp(FirsthourStore.INSTALLED, '0')
            natives.fire('aeterna_core:fw:playerLoaded', 1)
            local before = #natives.emitted('client', 'aeterna_firsthour:cl:state')

            natives.fire_net('aeterna_firsthour:sv:hello', 1)

            assert.are.equal(before + 1, #natives.emitted('client', 'aeterna_firsthour:cl:state'))
        end)
    end)

    describe('events and reward (§ Events, § Reward)', function()
        it('announces stepDone and finished, and pays the final reward once', function()
            local h = setup({ now = 1000 * 1000 })
            local paid = {}
            h.core.fw.money.add = function(src, account, amount, reason)
                paid[#paid + 1] = { src, account, amount, reason }
                return true
            end
            Config.existingGraceHours = 0
            Config.checkSeconds = 5
            Config.steps = { timeStep('one', 10), timeStep('two', 10) }
            Config.reward = { money = { account = 'cash', amount = 500 }, items = {} }
            natives.set_kvp(FirsthourStore.INSTALLED, '0')
            natives.fire('aeterna_core:fw:playerLoaded', 1)

            natives.advance(5000)
            natives.advance(5000)
            assert.is_nil(lastLocal('aeterna_firsthour:finished'))

            natives.advance(5000)
            natives.advance(5000)
            local done = lastLocal('aeterna_firsthour:stepDone')
            assert.are.equal('two', done.args[1].step)
            assert.are.equal(2, done.args[1].index)
            assert.are.equal(2, done.args[1].total)

            local finished = lastLocal('aeterna_firsthour:finished')
            assert.are.equal(1, finished.args[1].src)
            assert.are.equal(20, finished.args[1].seconds)
            assert.are.equal('number', type(finished.args[1].at))

            assert.are.equal(1, #paid)
            assert.are.same({ 1, 'cash', 500, 'aeterna_firsthour:_final' }, paid[1])
            local doneClient = lastClient('aeterna_firsthour:cl:done')
            assert.is_true(doneClient.args[1].finished)
            assert.are.equal('given', doneClient.args[1].reward)

            local record = FirsthourStore.load(who(1))
            assert.are.equal('done', record.state)
            assert.are.equal('given', record.rewarded._final)

            natives.fire('aeterna_core:fw:playerUnloaded', 1)
            natives.fire('aeterna_core:fw:playerLoaded', 1)
            assert.are.equal(1, #paid)
        end)

        it('reports the reward as unavailable and still finishes the path', function()
            local h = setup({ now = 1000 * 1000 })
            h.core.fw.money.add = function() return false, 'unsupported' end
            Config.existingGraceHours = 0
            Config.checkSeconds = 5
            Config.steps = { timeStep('one', 10) }
            Config.reward = { money = { account = 'cash', amount = 500 }, items = {} }
            natives.set_kvp(FirsthourStore.INSTALLED, '0')
            natives.fire('aeterna_core:fw:playerLoaded', 1)

            natives.advance(5000)
            natives.advance(5000)

            local record = FirsthourStore.load(who(1))
            assert.are.equal('done', record.state)
            assert.are.equal('failed:unsupported', record.rewarded._final)
            assert.are.equal('unavailable', lastClient('aeterna_firsthour:cl:done').args[1].reward)
            assert.is_truthy(lastLocal('aeterna_firsthour:finished'))
        end)

        it('repairs a finished record on a check after the character loads', function()
            local h = setup({ now = 1000 * 1000 })
            local paid = {}
            h.core.fw.money.add = function(src, account, amount, reason)
                paid[#paid + 1] = { src, account, amount, reason }
                return true
            end
            Config.existingGraceHours = 0
            Config.steps = {
                { id = 'one', title = 'firsthour.sample.arrive.title', kind = 'time',
                    args = { seconds = 10 }, reward = { money = { account = 'cash', amount = 50 } } },
            }
            Config.reward = { money = { account = 'cash', amount = 500 }, items = {} }
            local record = FirsthourProgress.create(0, Config.steps)
            record.state = 'done'
            record.done = { 'one' }
            record.rewarded.one = 'failed:framework'
            record.rewarded._final = 'failed:framework'
            record.rewardRev = nil
            FirsthourStore.save(who(1), record)

            natives.fire('aeterna_core:fw:playerLoaded', 1)
            assert.are.equal(0, #paid) -- the load event pays nothing
            natives.advance(5000) -- the periodic check repairs it

            local loaded = FirsthourStore.load(who(1))
            assert.are.equal('done', loaded.state)
            assert.are.equal('given', loaded.rewarded.one)
            assert.are.equal('given', loaded.rewarded._final)
            assert.are.equal(2, loaded.rewardRev.one)
            assert.are.equal(2, loaded.rewardRev._final)
            assert.are.equal(2, #paid)
            assert.are.same({ 1, 'cash', 50, 'aeterna_firsthour:one' }, paid[1])
            assert.are.same({ 1, 'cash', 500, 'aeterna_firsthour:_final' }, paid[2])
            assert.are.equal(2, #h.logs.info)

            natives.fire('aeterna_core:fw:playerUnloaded', 1)
            natives.fire('aeterna_core:fw:playerLoaded', 1)
            assert.are.equal(2, #paid)
        end)

        it('waits to repair until the player is ready, then pays once', function()
            local h = setup({ now = 1000 * 1000 })
            local paid = 0
            local ready = false
            h.core.fw.ready = function() return ready end
            h.core.fw.money.add = function() paid = paid + 1 return true end
            Config.existingGraceHours = 0
            Config.checkSeconds = 5
            Config.steps = {
                { id = 'one', title = 'firsthour.sample.arrive.title', kind = 'time',
                    args = { seconds = 10 }, reward = { money = { account = 'cash', amount = 50 } } },
            }
            Config.reward = { money = { account = 'cash', amount = 500 }, items = {} }
            local record = FirsthourProgress.create(0, Config.steps)
            record.state = 'done'
            record.done = { 'one' }
            record.rewarded.one = 'failed:framework'
            record.rewarded._final = 'failed:framework'
            record.rewardRev = nil
            FirsthourStore.save(who(1), record)

            natives.fire('aeterna_core:fw:playerLoaded', 1)
            assert.are.equal(0, paid) -- load pays nothing

            -- not ready: checks pay nothing and leave the record as it was
            natives.advance(5000)
            natives.advance(5000)
            assert.are.equal(0, paid)
            local stored = FirsthourStore.load(who(1))
            assert.are.equal('failed:framework', stored.rewarded.one)
            assert.are.equal('failed:framework', stored.rewarded._final)

            ready = true
            natives.advance(5000) -- first check after ready pays once
            assert.are.equal(2, paid)

            natives.advance(5000) -- later checks pay nothing
            natives.advance(5000)
            assert.are.equal(2, paid)
        end)
    end)

    describe('exports and commands (§ Exports, § Commands and keys)', function()
        it('state() reads a stored record and reset() deletes it', function()
            local h = setup({ now = 1000 * 1000 })
            Config.existingGraceHours = 0
            natives.set_kvp(FirsthourStore.INSTALLED, '0')
            natives.fire('aeterna_core:fw:playerLoaded', 1)

            local state = h.res.exports.state(1)
            assert.are.equal('active', state.state)
            assert.are.equal(1, state.step)
            assert.are.equal(5, state.total)
            assert.are.equal('arrive', state.stepId)

            assert.is_true(h.res.exports.reset(1))
            assert.is_nil(h.res.exports.state(1))
            assert.is_nil(FirsthourStore.load(who(1)))
        end)

        it('refuses the admin start without the ACE and accepts the console', function()
            local h = setup({ now = 1000 * 1000 })
            Config.startFor = 'none'
            Config.existingGraceHours = 0
            natives.set_kvp(FirsthourStore.INSTALLED, '0')
            natives.fire('aeterna_core:fw:playerLoaded', 1)
            assert.is_nil(FirsthourStore.load(who(1)))

            h.commands['aeterna_firsthour_start'](1, { '1' })
            assert.is_nil(FirsthourStore.load(who(1)))

            h.commands['aeterna_firsthour_start'](0, { '1' })
            assert.are.equal('active', FirsthourStore.load(who(1)).state)
        end)
    end)

    describe('session (0.4)', function()
        it('pays nobody when the server id belongs to a new player', function()
            local h = setup({ now = 1000 * 1000, sessions = { [1] = 's1' } })
            local paid = {}
            h.core.fw.money.add = function(src, account, amount, reason)
                paid[#paid + 1] = { src, account, amount, reason }
                return true
            end
            Config.existingGraceHours = 0
            Config.checkSeconds = 5
            Config.steps = { timeStep('wait', 10) }
            Config.reward = { money = { account = 'cash', amount = 500 }, items = {} }
            natives.set_kvp(FirsthourStore.INSTALLED, '0')
            natives.fire('aeterna_core:fw:playerLoaded', 1)

            h.sessions[1] = 's2' -- the server id now belongs to a new connection
            natives.advance(5000)
            natives.advance(5000)

            assert.are.equal(0, #paid)
            assert.are.equal(0, #natives.emitted('local', 'aeterna_firsthour:stepDone'))
            assert.are.equal(0, #natives.emitted('local', 'aeterna_firsthour:finished'))
            local stored = FirsthourStore.load(who(1))
            assert.are.equal('active', stored.state)
            assert.are.equal(1, stored.step)
            assert.are.equal(0, stored.played)
        end)

        it('drops a path started by an admin when its player leaves', function()
            local h = setup({ now = 1000 * 1000, sessions = { [1] = 's1' } })
            Config.startFor = 'none'
            Config.existingGraceHours = 0
            Config.checkSeconds = 5
            Config.steps = { timeStep('wait', 10), timeStep('next', 10) }
            natives.set_kvp(FirsthourStore.INSTALLED, '0')
            natives.fire('aeterna_core:fw:playerLoaded', 1)
            assert.is_nil(FirsthourStore.load(who(1)))

            h.commands['aeterna_firsthour_start'](0, { '1' })
            natives.advance(5000)

            h.sessions[1] = nil
            rawset(_G, 'source', 1)
            natives.fire('playerDropped', 'quit')
            rawset(_G, 'source', nil)
            local stored = FirsthourStore.load(who(1))
            assert.are.equal(5, stored.played)
            assert.are.equal(1, stored.step)
            assert.are.equal(0, #natives.emitted('local', 'aeterna_firsthour:stepDone'))

            h.sessions[1] = 's2'
            natives.advance(5000)
            stored = FirsthourStore.load(who(1))
            assert.are.equal(5, stored.played)
            assert.are.equal(1, stored.step)
            assert.are.equal(0, #natives.emitted('local', 'aeterna_firsthour:stepDone'))
        end)

        it('works as before when core has no session', function()
            local h = setup({ now = 1000 * 1000, invoker = 'other_resource' })
            assert.is_nil(h.core.session)
            local paid = {}
            h.core.fw.money.add = function(src, account, amount, reason)
                paid[#paid + 1] = { src, account, amount, reason }
                return true
            end
            Config.existingGraceHours = 0
            Config.steps = { eventStep('go') }
            Config.reward = { money = { account = 'cash', amount = 500 }, items = {} }
            natives.set_kvp(FirsthourStore.INSTALLED, '0')
            natives.fire('aeterna_core:fw:playerLoaded', 1)

            local ok, err = h.res.exports.complete(1, 'go')
            assert.is_true(ok)
            assert.is_nil(err)
            assert.are.equal('done', FirsthourStore.load(who(1)).state)
            assert.are.equal(1, #paid)
            assert.are.same({ 1, 'cash', 500, 'aeterna_firsthour:_final' }, paid[1])
        end)
    end)
end)
