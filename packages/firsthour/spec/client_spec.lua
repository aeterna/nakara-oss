-- client_spec.lua -- aeterna_firsthour client under the devkit harness (docs/specs/aeterna_firsthour.md
-- § Events (network), § NUI messages, § Commands and keys). The client only shows what the server sends:
-- it never decides that a step is done.

local natives = require('helpers.natives')
local resource = require('helpers.resource')

local HERE = debug.getinfo(1, 'S').source:match('^@(.*)/[^/]*$') or '.'
local DIR = HERE .. '/..'

describe('aeterna_firsthour client', function()
    local nui, commands, keyMappings, confirmCalls, confirmAnswer, exportsOf, selftestReports

    local function boot()
        natives.reset({ resource = 'aeterna_firsthour', side = 'client', convars = { aeterna_core_log_level = 'error' } })
        nui, commands, keyMappings, confirmCalls, selftestReports = {}, {}, {}, {}, {}
        confirmAnswer = false
        natives.stub('SendNUIMessage', function(msg) nui[#nui + 1] = msg end)
        natives.stub('RegisterCommand', function(name, fn) commands[name] = fn end)
        natives.stub('RegisterKeyMapping', function(cmd, label, device, key)
            keyMappings[#keyMappings + 1] = { cmd = cmd, label = label, device = device, key = key }
        end)
        natives.stub_export('aeterna_uikit', 'confirm', function(opts)
            confirmCalls[#confirmCalls + 1] = opts
            return confirmAnswer
        end)
        natives.stub_export('aeterna_core', 'reportSelftest', function(runId, name, status, detail)
            selftestReports[#selftestReports + 1] = {
                runId = runId, name = name, status = status, detail = detail,
            }
            return true
        end)
        local res = resource.load_resource(DIR, 'client', {
            externals = { ['@aeterna_core/import.lua'] = DIR .. '/../core/import.lua' },
        })
        exportsOf = res.exports
    end

    local function nuiMessages(kind)
        local out = {}
        for i = 1, #nui do
            if nui[i].type == kind then out[#out + 1] = nui[i] end
        end
        return out
    end

    local function lastNui(kind)
        local list = nuiMessages(kind)
        return list[#list]
    end

    it('sends aeterna_firsthour:sv:hello once on start and once per spawn', function()
        boot()
        natives.advance(0)
        assert.are.equal(1, #natives.emitted('server', 'aeterna_firsthour:sv:hello'))

        natives.fire('onClientResourceStart', 'aeterna_firsthour')
        natives.fire('playerSpawned')
        natives.advance(5000)
        assert.are.equal(1, #natives.emitted('server', 'aeterna_firsthour:sv:hello'))
    end)

    it('renders the corner tracker, the near-step distance and the hint toast from cl:state', function()
        boot()
        natives.advance(0)
        natives.add_ped(1, { coords = vector3(0.0, 0.0, 0.0) })

        natives.fire_net('aeterna_firsthour:cl:state', 0, {
            state = 'active',
            index = 2,
            total = 5,
            step = 'phone',
            title = 'Find a phone',
            hint = 'Walk to the marker by the phone shop.',
            kind = 'near',
            target = { x = 3.0, y = 4.0, z = 0.0 },
            done = { 'arrive' },
            reward = 'Reward: given',
        })

        local show = lastNui('tracker:show')
        assert.is_truthy(show)
        assert.are.equal(2, show.index)
        assert.are.equal(5, show.total)
        assert.are.equal('Find a phone', show.title)
        assert.are.equal('Walk to the marker by the phone shop.', show.hint)
        assert.are.equal(5, show.distance)

        local toast = lastNui('toast:hint')
        assert.is_truthy(toast)
        assert.are.equal('Walk to the marker by the phone shop.', toast.text)

        local locale = lastNui('locale')
        assert.is_truthy(locale)
        assert.are.equal('{m} m', locale.strings['firsthour.distance'])
    end)

    it('shows the near-step distance when GetEntityCoords returns a vector3', function()
        boot()
        natives.advance(0)

        local coords = vector3(3.0, 4.0, 0.0)
        natives.stub('GetEntityCoords', function() return coords end)

        natives.fire_net('aeterna_firsthour:cl:state', 0, {
            state = 'active',
            index = 1,
            total = 5,
            step = 'marker',
            title = 'Walk to the marker',
            kind = 'near',
            target = { x = 0.0, y = 0.0, z = 0.0 },
        })

        local show = lastNui('tracker:show')
        assert.is_truthy(show)
        assert.are.equal(5, show.distance)
    end)

    it('omits the near-step distance when a coordinate is not a number', function()
        boot()
        natives.advance(0)
        natives.stub('GetEntityCoords', function() return { x = 'bad', y = 4.0, z = 0.0 } end)

        natives.fire_net('aeterna_firsthour:cl:state', 0, {
            state = 'active',
            index = 1,
            total = 5,
            title = 'Walk to the marker',
            kind = 'near',
            target = { x = 0.0, y = 0.0, z = 0.0 },
        })

        local show = lastNui('tracker:show')
        assert.is_truthy(show)
        assert.is_nil(show.distance)
    end)

    it('omits the near-step distance when GetEntityCoords returns nil', function()
        boot()
        natives.advance(0)
        natives.stub('GetEntityCoords', function() return nil end)

        natives.fire_net('aeterna_firsthour:cl:state', 0, {
            state = 'active',
            index = 1,
            total = 5,
            title = 'Walk to the marker',
            kind = 'near',
            target = { x = 0.0, y = 0.0, z = 0.0 },
        })

        local show = lastNui('tracker:show')
        assert.is_truthy(show)
        assert.is_nil(show.distance)
    end)

    it('hides the tracker when the server says the path is no longer active', function()
        boot()
        natives.advance(0)
        natives.fire_net('aeterna_firsthour:cl:state', 0, {
            state = 'active', index = 1, total = 5, title = 'Look around', kind = 'time',
        })
        assert.is_truthy(lastNui('tracker:show'))

        natives.fire_net('aeterna_firsthour:cl:state', 0, {
            state = 'done', index = 5, total = 5, title = 'Finished', kind = 'time',
        })
        assert.is_truthy(lastNui('tracker:hide'))
    end)

    it('registers the open command, the key mapping and asks for state when opened', function()
        boot()
        natives.advance(0)

        assert.is_function(commands['aeterna_firsthour_open'])
        assert.is_function(commands['+aeterna_firsthour_open'])
        assert.is_function(commands['-aeterna_firsthour_open'])

        assert.are.equal(1, #keyMappings)
        assert.are.equal('+aeterna_firsthour_open', keyMappings[1].cmd)
        assert.are.equal('First hour checklist', keyMappings[1].label)
        assert.are.equal('keyboard', keyMappings[1].device)
        assert.are.equal('', keyMappings[1].key)

        local before = #natives.emitted('server', 'aeterna_firsthour:sv:hello')
        commands['aeterna_firsthour_open']()
        commands['+aeterna_firsthour_open']()
        assert.are.equal(before + 2, #natives.emitted('server', 'aeterna_firsthour:sv:hello'))
    end)

    it('sends aeterna_firsthour:sv:skip only after the player confirms', function()
        boot()
        natives.advance(0)

        confirmAnswer = false
        assert.is_false(exportsOf.skip())
        assert.are.equal(0, #natives.emitted('server', 'aeterna_firsthour:sv:skip'))
        assert.are.equal(1, #confirmCalls)
        assert.are.equal('Skip the path', confirmCalls[1].title)
        assert.are.equal('Skip the whole first-hour path? You will not get the reward.', confirmCalls[1].body)

        confirmAnswer = true
        assert.is_true(exportsOf.skip())
        local skip = natives.last_emitted('server', 'aeterna_firsthour:sv:skip')
        assert.is_truthy(skip)
        assert.is_true(skip.args[1].confirm)
        assert.are.equal(1, #natives.emitted('server', 'aeterna_firsthour:sv:skip'))
    end)

    it('shows the finish line from cl:done', function()
        boot()
        natives.advance(0)

        natives.fire_net('aeterna_firsthour:cl:done', 0, { finished = true, reward = 'given' })
        local done = lastNui('tracker:done')
        assert.is_truthy(done)
        assert.is_true(done.finished)
        assert.are.equal('given', done.reward)
    end)

    it('drives the tracker eye self-test through both steps, done and ready', function()
        boot()
        natives.advance(0)
        natives.stub('GetInvokingResource', function() return 'aeterna_core' end)

        natives.fire('aeterna_core:selftest', 'r1-abcd', 'aeterna_firsthour.tracker')
        natives.advance(0)

        local show = lastNui('tracker:show')
        assert.is_truthy(show)
        assert.are.equal(1, show.index)
        assert.are.equal(2, show.total)
        assert.are.equal('Self-test step 1 of 2', show.title)
        assert.are.equal('Self-test hint', show.hint)

        natives.advance(2100)
        show = lastNui('tracker:show')
        assert.are.equal(2, show.index)
        assert.are.equal(2, show.total)
        assert.are.equal('Self-test step 2 of 2', show.title)
        assert.are.equal('Self-test hint', show.hint)
        assert.are.equal(0, #selftestReports)

        natives.advance(2100)
        local done = lastNui('tracker:done')
        assert.is_truthy(done)
        assert.is_true(done.finished)
        assert.are.equal(1, #selftestReports)
        assert.are.equal('ready', selftestReports[1].status)
        assert.are.equal('aeterna_firsthour.tracker', selftestReports[1].name)

        natives.fire('aeterna_core:selftestEnd', 'r1-abcd', 'aeterna_firsthour.tracker')
        assert.is_truthy(lastNui('tracker:hide'))
    end)

    it('reports skip with tracker off instead of showing the card', function()
        boot()
        natives.advance(0)
        Config.tracker = 'off'
        natives.stub('GetInvokingResource', function() return 'aeterna_core' end)

        natives.fire('aeterna_core:selftest', 'r2-abcd', 'aeterna_firsthour.tracker')
        natives.advance(0)

        assert.is_nil(lastNui('tracker:show'))
        assert.are.equal(1, #selftestReports)
        assert.are.equal('skip', selftestReports[1].status)
        assert.are.equal('tracker off', selftestReports[1].detail)
    end)

    it('reports the reward_give result exactly as it is sent', function()
        boot()
        natives.advance(0)

        natives.fire_net('aeterna_firsthour:cl:selftestReward', 0, 'r3-abcd',
            'aeterna_firsthour.reward_give', 'pass', 'add+remove cash=1')

        assert.are.equal(1, #selftestReports)
        assert.are.equal('r3-abcd', selftestReports[1].runId)
        assert.are.equal('aeterna_firsthour.reward_give', selftestReports[1].name)
        assert.are.equal('pass', selftestReports[1].status)
        assert.are.equal('add+remove cash=1', selftestReports[1].detail)
    end)

    it('ignores reward_give reports for another name or an unknown state', function()
        boot()
        natives.advance(0)

        natives.fire_net('aeterna_firsthour:cl:selftestReward', 0, 'r4-abcd',
            'aeterna_firsthour.reward_give', 'skip', 'valid baseline')
        assert.are.equal(1, #selftestReports)

        natives.fire_net('aeterna_firsthour:cl:selftestReward', 0, 'r4-abcd',
            'aeterna_firsthour.tracker', 'pass', 'wrong name')
        natives.fire_net('aeterna_firsthour:cl:selftestReward', 0, 'r4-abcd',
            'aeterna_firsthour.reward_give', 'ready', 'wrong state')

        assert.are.equal(1, #selftestReports)
        assert.are.equal('aeterna_firsthour.reward_give', selftestReports[1].name)
        assert.are.equal('skip', selftestReports[1].status)
    end)
end)
