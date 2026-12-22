local natives = require('helpers.natives')
local resource = require('helpers.resource')
local DIR, CORE = 'packages/gate', 'packages/core/import.lua'
local function boot(opts)
    opts = opts or {}
    natives.reset({ resource = 'aeterna_gate', side = 'server', convars = opts.convars or {} })
    natives.stub('GetResourceState', function(name)
        if name == 'aeterna_core' then return 'started' end
        if name == 'nakara_tickets' then return opts.tickets and 'started' or 'missing' end
        return 'missing'
    end)
    local kvp = natives.state().kvp
    natives.stub('StartFindKvp', function(pattern)
        local prefix = pattern:gsub('%*$', '')
        local keys = {}
        for key in pairs(kvp) do
            if key:sub(1, #prefix) == prefix then keys[#keys + 1] = key end
        end
        table.sort(keys)
        return { keys = keys, i = 0 }
    end)
    natives.stub('FindKvp', function(handle) handle.i = handle.i + 1; return handle.keys[handle.i] end)
    natives.stub('EndFindKvp', function() end)
    natives.spy('RegisterCommand')
    natives.stub('IsPlayerAceAllowed', function() return false end)
    local registered = {}
    if opts.tickets then
        natives.stub_export('nakara_tickets', 'registerAction', function(name, schema, fn) registered[name] = { schema = schema, fn = fn } end)
    end
    resource.load_resource(DIR, 'server', { externals = { ['@aeterna_core/import.lua'] = CORE } })
    natives.stub_export('aeterna_gate', 'gateRandomHex', function() return ('a'):rep(64) end)
    natives.stub_export('aeterna_gate', 'gateSha256', function() return ('b'):rep(64) end)
    natives.stub_export('aeterna_gate', 'gateRandomCode', function(length) return ('ABCD2345'):sub(1, length) end)
    return registered
end
local function connect(ids, src)
    src = src or 1
    natives.stub('GetPlayerIdentifiers', function(id) return tonumber(id) == src and ids or {} end)
    natives.stub('source', src)
    local d = { calls = {} }
    function d.defer() d.calls[#d.calls + 1] = { 'defer' } end
    function d.update(text) d.calls[#d.calls + 1] = { 'update', text } end
    function d.done(text) d.text = text; d.n = (d.n or 0) + 1 end
    natives.fire('playerConnecting', 'Alice', function() end, d)
    return d
end
describe('aeterna_gate resource', function()
    it('lets an approved discord identifier connect, and refuses an unapproved one with the URL', function()
        boot({ convars = { aeterna_gate_enabled = 'true', aeterna_gate_apply_url = 'https://apply.test/g1' } })
        natives.set_kvp('aeterna_gate:allow:v1:discord:123', json.encode({ by = 'console', at = 1 }))
        local ok = connect({ 'discord:123', 'license:abc' })
        assert.are.equal(1, ok.n)
        assert.is_nil(ok.text)
        local denied = connect({ 'discord:456', 'license:abc' })
        assert.is_truthy(denied.text:find('https://apply.test/g1', 1, true))
    end)
    it('keeps the connecting source across Wait(0), so an approved discord identifier still connects', function()
        boot({ convars = { aeterna_gate_enabled = 'true' } })
        natives.set_kvp('aeterna_gate:allow:v1:discord:123', json.encode({ by = 'console', at = 1 }))
        natives.stub('Wait', function() natives.stub('source', nil) end)
        local ok = connect({ 'discord:123', 'license:abc' }, 7)
        assert.are.equal(1, ok.n)
        assert.is_nil(ok.text)
    end)
    it('issues and sends one link code for a player without a discord identifier', function()
        local sent = {}
        boot({ convars = { aeterna_gate_enabled = 'true' } })
        natives.stub_export('nakara_tickets', 'sendEvents', function(kind, events) sent[#sent + 1] = { kind, events }; return { ok = true } end)
        local d = connect({ 'license:abc' })
        assert.is_truthy(d.text:find('ABCD-2345', 1, true))
        assert.are.equal('ABCD2345', natives.get_kvp('aeterna_gate:linkof:v1:license:abc'))
        assert.are.equal('link_code', sent[1][2][1].type)
    end)
    it('sweeps expired link codes every ten minutes and keeps live ones', function()
        boot()
        natives.set_kvp('aeterna_gate:link:v1:OLD23456', json.encode({ license = 'license:old', exp = os.time() - 1 }))
        natives.set_kvp('aeterna_gate:linkof:v1:license:old', 'OLD23456')
        natives.set_kvp('aeterna_gate:link:v1:NEW23456', json.encode({ license = 'license:new', exp = os.time() + 3600 }))
        natives.set_kvp('aeterna_gate:linkof:v1:license:new', 'NEW23456')
        natives.advance(599999)
        assert.is_not_nil(natives.get_kvp('aeterna_gate:link:v1:OLD23456'))
        natives.advance(1)
        assert.is_nil(natives.get_kvp('aeterna_gate:link:v1:OLD23456'))
        assert.is_nil(natives.get_kvp('aeterna_gate:linkof:v1:license:old'))
        assert.is_not_nil(natives.get_kvp('aeterna_gate:link:v1:NEW23456'))
        assert.is_not_nil(natives.get_kvp('aeterna_gate:linkof:v1:license:new'))
    end)
    it('approves, resolves links and revokes through the tickets actions', function()
        local registered = boot({ tickets = true })
        assert.is_true(registered['gate.approve'].fn({ identifier = 'discord:123' }).ok)
        natives.set_kvp('aeterna_gate:link:v1:ABCD2345', json.encode({ license = 'license:abc', exp = os.time() + 3600 }))
        assert.are.equal('license:abc', registered['gate.approve'].fn({ identifier = 'link:ABCD2345' }).data.identifier)
        assert.is_nil(natives.get_kvp('aeterna_gate:link:v1:ABCD2345'))
        assert.is_true(registered['gate.revoke'].fn({ identifier = 'discord:123' }).data.removed)
        assert.is_nil(natives.get_kvp('aeterna_gate:allow:v1:discord:123'))
    end)
    it('approves a link code typed with the dash the screen shows', function()
        local registered = boot({ tickets = true })
        natives.set_kvp('aeterna_gate:link:v1:ABCD2345', json.encode({ license = 'license:abc', exp = os.time() + 3600 }))
        assert.are.equal('license:abc', registered['gate.approve'].fn({ identifier = 'link:abcd-2345' }).data.identifier)
    end)
    it('refuses expired links, bad identifiers and registers five self-tests', function()
        local registered = boot({ tickets = true })
        natives.set_kvp('aeterna_gate:link:v1:ABCD2345', json.encode({ license = 'license:abc', exp = os.time() - 1 }))
        assert.are.equal('link_expired', registered['gate.approve'].fn({ identifier = 'link:ABCD2345' }).code)
        assert.are.equal('bad_identifier', registered['gate.approve'].fn({ identifier = 'discord:has space' }).code)
        local adds = natives.emitted('local', 'aeterna_core:selftest:add')
        assert.are.equal(5, #adds)
        assert.are.equal('aeterna_gate.actions_registered', adds[5].args[2])
    end)
end)
