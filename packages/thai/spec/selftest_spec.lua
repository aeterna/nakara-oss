-- spec/selftest_spec.lua -- aeterna_thai 0.3 server self-tests (docs/specs/aeterna_thai.md
-- § Self-tests (0.3)). This lane adds only the `files` row; the fonts_load, breaker and render rows
-- are not registered here. aeterna_core is an optional edge, so the package registers and reports
-- through its local events (the aeterna_loading/aeterna_gate pattern).

local natives = require('helpers.natives')

local HERE = debug.getinfo(1, 'S').source:match('^@(.*)/[^/]*$') or '.'
local DIR = HERE .. '/..'

local ALL = {
    'html/thai.css',
    'html/fonts/OFL.txt',
    'html/thai/words.js',
    'html/thai/break.js',
}

local function allFiles()
    local files = {}
    for _, path in ipairs(ALL) do files[path] = 'body of ' .. path end
    return files
end

local function boot(opts)
    opts = opts or {}
    local coreState = opts.coreState or 'started'
    natives.reset({ resource = 'aeterna_thai', side = 'server', invoker = 'aeterna_core' })
    natives.stub('GetResourceState', function(name)
        if name == 'aeterna_core' then return coreState end
        return 'missing'
    end)

    local files = opts.files or {}
    local reads = {}
    natives.stub('LoadResourceFile', function(res, path)
        reads[#reads + 1] = { res = res, path = path }
        return files[path]
    end)

    if opts.addHandlerFails then
        AddEventHandler('aeterna_core:selftest:add', function() error('core add failed') end)
    end
    if opts.reportHandlerFails then
        AddEventHandler('aeterna_core:selftest:report', function() error('core report failed') end)
    end

    assert(loadfile(DIR .. '/server/selftest.lua'))()
    return {
        reads = reads,
        setCoreState = function(value) coreState = value end,
    }
end

local function adds()
    return natives.emitted('local', 'aeterna_core:selftest:add')
end

local function reports()
    return natives.emitted('local', 'aeterna_core:selftest:report')
end

local function fire(runId)
    natives.fire('aeterna_core:selftest', runId or 'r1-abcd', 'aeterna_thai.files', { kind = 'headless' })
end

describe('aeterna_thai server self-tests', function()
    it('registers the files row with the spec meta when core is started', function()
        boot({ files = allFiles() })
        local list = adds()
        assert.are.equal(1, #list)
        assert.are.equal('aeterna_thai', list[1].args[1])
        assert.are.equal('aeterna_thai.files', list[1].args[2])
        assert.are.same({ kind = 'headless', players = 1, destructive = false }, list[1].args[3])
    end)

    it('registers again on every aeterna_core:hello after starting without core', function()
        local env = boot({ coreState = 'stopped', files = allFiles() })
        assert.are.equal(0, #adds())
        env.setCoreState('started')
        natives.fire('aeterna_core:hello')
        assert.are.equal(1, #adds())
        natives.fire('aeterna_core:hello')
        assert.are.equal(2, #adds())
    end)

    it('ignores a hello that aeterna_core did not fire', function()
        local env = boot({ coreState = 'stopped', files = allFiles() })
        env.setCoreState('started')
        natives.stub('GetInvokingResource', function() return 'someone_else' end)
        natives.fire('aeterna_core:hello')
        assert.are.equal(0, #adds())
    end)

    it('reads all four files from this resource and reports pass', function()
        local env = boot({ files = allFiles() })
        fire()
        local list = reports()
        assert.are.equal(1, #list)
        assert.are.equal('aeterna_thai', list[1].args[1])
        assert.are.equal('r1-abcd', list[1].args[2])
        assert.are.equal('aeterna_thai.files', list[1].args[3])
        assert.is_true(list[1].args[4])
        assert.are.equal('files=4', list[1].args[5])
        assert.are.equal(4, #env.reads)
        for i, path in ipairs(ALL) do
            assert.are.equal('aeterna_thai', env.reads[i].res)
            assert.are.equal(path, env.reads[i].path)
        end
    end)

    it('fails and names the first missing file', function()
        local files = allFiles()
        files['html/thai/words.js'] = nil
        boot({ files = files })
        fire()
        local list = reports()
        assert.are.equal(1, #list)
        assert.is_false(list[1].args[4])
        assert.are.equal('missing: html/thai/words.js', list[1].args[5])
    end)

    it('treats an empty file as missing and names it first', function()
        local files = allFiles()
        files['html/thai.css'] = ''
        boot({ files = files })
        fire()
        local list = reports()
        assert.are.equal(1, #list)
        assert.is_false(list[1].args[4])
        assert.are.equal('missing: html/thai.css', list[1].args[5])
    end)

    it('ignores other test names and events not fired by aeterna_core', function()
        boot({ files = allFiles() })
        natives.fire('aeterna_core:selftest', 'r2-abcd', 'aeterna_thai.fonts_load', {})
        natives.stub('GetInvokingResource', function() return 'other_resource' end)
        fire('r3-abcd')
        assert.are.equal(0, #reports())
    end)

    it('does not read or report while core is not started', function()
        local env = boot({ files = allFiles() })
        env.setCoreState('stopped')
        fire()
        assert.are.equal(0, #env.reads)
        assert.are.equal(0, #reports())
    end)

    it('swallows an error from either core local-event handler', function()
        boot({ files = allFiles(), addHandlerFails = true, reportHandlerFails = true })
        fire()
        -- Reaching this line means neither core error escaped; the report was still emitted.
        assert.are.equal(1, #reports())
    end)
end)
