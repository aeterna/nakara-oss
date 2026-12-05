-- server_selftest_spec.lua -- aeterna_firsthour 0.3 server self-tests
-- (docs/specs/aeterna_firsthour.md § Self-tests).

local natives = require('helpers.natives')

local HERE = debug.getinfo(1, 'S').source:match('^@(.*)/[^/]*$') or '.'
local DIR = HERE .. '/..'
local CORE_VALIDATE = DIR .. '/../core/shared/logic/validate.lua'

local function copy(value)
    if type(value) ~= 'table' then return value end
    local out = {}
    for k, v in pairs(value) do out[k] = copy(v) end
    return out
end

-- The store only needs a string in and the same record out; this fake keeps that contract without
-- depending on dkjson being installed in the busted environment.
local function jsonFake()
    local blobs, seq = {}, 0
    return {
        encode = function(value)
            seq = seq + 1
            local key = 'blob:' .. seq
            blobs[key] = copy(value)
            return key
        end,
        decode = function(text)
            return copy(blobs[text])
        end,
    }
end

local function boot(opts)
    opts = opts or {}
    local fwName = opts.fwName or 'qbx'
    natives.reset({
        resource = 'aeterna_firsthour',
        side = 'server',
        invoker = 'aeterna_core',
        json = jsonFake(),
    })

    local validate = assert(loadfile(CORE_VALIDATE))()
    local core = { validate = validate }
    if not opts.fwMissing then
        core.fw = { name = function() return fwName end }
    end
    rawset(_G, 'AeternaCore', core)
    natives.track_global('AeternaCore')

    rawset(_G, 'Config', nil)
    assert(loadfile(DIR .. '/config.lua'))()
    assert(loadfile(DIR .. '/shared/logic/firsthour.lua'))()
    assert(loadfile(DIR .. '/shared/logic/progress.lua'))()
    assert(loadfile(DIR .. '/server/store.lua'))()

    local added, reports = {}, {}
    natives.stub_export('aeterna_core', 'addSelftest', function(name, meta)
        added[#added + 1] = { name = name, meta = meta }
        return name
    end)
    natives.stub_export('aeterna_core', 'reportSelftest', function(runId, name, ok, detail)
        reports[#reports + 1] = { runId = runId, name = name, ok = ok, detail = detail }
        return true
    end)

    assert(loadfile(DIR .. '/server/selftest.lua'))()
    return { added = added, reports = reports }
end

local function fire(short)
    natives.fire('aeterna_core:selftest', 'r1-abcd', 'aeterna_firsthour.' .. short, { kind = 'headless' })
end

describe('aeterna_firsthour server self-tests', function()
    it('registers the server rows with the spec names and kinds', function()
        local env = boot()
        local want = {
            { 'config', 'headless' },
            { 'step_logic', 'headless' },
            { 'progress_store', 'mock' },
            { 'fw_reachable', 'headless' },
            { 'tracker', 'eye' },
        }
        assert.are.equal(5, #env.added)
        for i, row in ipairs(want) do
            assert.are.equal(row[1], env.added[i].name)
            assert.are.equal(row[2], env.added[i].meta.kind)
            assert.are.equal(1, env.added[i].meta.players)
            assert.is_false(env.added[i].meta.destructive)
        end
    end)

    it('registers tracker as an eye row and does not answer it on the server', function()
        local env = boot()
        local tracker
        for _, row in ipairs(env.added) do
            if row.name == 'tracker' then tracker = row end
        end
        assert.is_truthy(tracker)
        assert.are.equal('eye', tracker.meta.kind)
        assert.are.equal(1, tracker.meta.players)
        assert.is_false(tracker.meta.destructive)
        assert.are.equal(60000, tracker.meta.timeout)
        assert.are.equal(
            'A small card in the corner shows "Self-test step 1 of 2" with a hint line; '
                .. 'after 2 s it changes to "2 of 2", then shows "Finished"',
            tracker.meta.expect
        )

        fire('tracker')
        assert.are.equal(0, #env.reports)
    end)

    it('answers each row with a pass under the stubs', function()
        local env = boot()
        local names = { 'config', 'step_logic', 'progress_store', 'fw_reachable' }
        for _, short in ipairs(names) do fire(short) end
        assert.are.equal(4, #env.reports)
        for i, short in ipairs(names) do
            assert.are.equal('aeterna_firsthour.' .. short, env.reports[i].name)
            assert.is_true(env.reports[i].ok, short)
            assert.is_string(env.reports[i].detail, short)
        end
        assert.truthy(env.reports[1].detail:find('steps=' .. tostring(#Config.steps), 1, true))
        assert.truthy(env.reports[3].detail:find('restored=true', 1, true))
    end)

    it('progress_store deletes the fake test:a record before reporting', function()
        local env = boot()
        fire('progress_store')
        assert.are.equal(1, #env.reports)
        assert.is_true(env.reports[1].ok)
        assert.truthy(env.reports[1].detail:find('restored=true', 1, true))
        assert.is_nil(FirsthourStore.load('test:a'))
        assert.is_nil(natives.get_kvp(FirsthourStore.PROGRESS .. 'test:a'))
    end)

    it('fw_reachable passes with standalone in the detail', function()
        local env = boot({ fwName = 'standalone' })
        fire('fw_reachable')
        assert.are.equal(1, #env.reports)
        assert.is_true(env.reports[1].ok)
        assert.truthy(env.reports[1].detail:find('standalone', 1, true))
    end)

    it('fw_reachable fails when the framework bridge is missing', function()
        local env = boot({ fwMissing = true })
        fire('fw_reachable')
        assert.are.equal(1, #env.reports)
        assert.is_false(env.reports[1].ok)
    end)

    it('ignores a self-test event from another resource', function()
        local env = boot()
        natives.stub('GetInvokingResource', function() return 'other_resource' end)
        natives.fire('aeterna_core:selftest', 'r2-abcd', 'aeterna_firsthour.config', { kind = 'headless' })
        assert.are.equal(0, #env.reports)
    end)
end)
