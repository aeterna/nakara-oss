local natives = require('helpers.natives')
local resource = require('helpers.resource')

local HERE = debug.getinfo(1, 'S').source:match('^@(.*)/[^/]*$') or '.'
local DIR = HERE .. '/..'
local OLD = 'aeterna_stash:c:abc123'
local FIRST = 'aeterna_stash:c:char1_abc123'
local SECOND = 'aeterna_stash:c:char2_abc123'
local CLAIM = 'aeterna_invkit:stashclaim:v1:' .. OLD

describe('aeterna_invkit ESX stash', function()
    local ids, ox, opened, api

    local function load()
        api = resource.load_resource(DIR, 'server').exports
    end

    local function open(src)
        opened[src] = nil
        api.openStash(src)
        return opened[src]
    end

    before_each(function()
        natives.reset({ resource = 'aeterna_invkit', side = 'server', invoker = 'house_res' })
        ids, ox, opened = { 'char1:abc123', 'char2:abc123' }, 'started', {}
        natives.stub('GetResourceState', function() return ox end)
        natives.stub('GetPlayerIdentifierByType', function() return 'license:abc123' end)
        natives.stub('AeternaCore', {
            t = function(k) return k end,
            fw = {
                name = function() return 'esx' end,
                player = function(src) return ids[src] and { citizenid = ids[src] } end,
            },
        })
        natives.spy('RegisterCommand')
        natives.stub_export('aeterna_core', 'addSelftest', function() return true end)
        natives.stub_export('ox_inventory', 'RegisterStash', function() end)
        natives.stub_export('ox_inventory', 'forceOpenInventory', function(src, _, id)
            opened[src] = id
            return id
        end)
        load()
    end)

    it('gives each ESX character its own stash', function()
        open(1)
        assert.are.equal(SECOND, open(2))
        assert.are.equal(SECOND, api.stashId(2))
    end)

    it('keeps the old stash with the first character that opens it', function()
        assert.are.equal(OLD, open(2)) -- the second character opens first after the update
        assert.are.equal(FIRST, open(1)) -- both online at once
        load() -- server restart: only KVP survives
        assert.are.equal(FIRST, open(1))
        assert.are.equal(OLD, open(2))
        assert.are.equal('char2:abc123', GetResourceKvpString('aeterna_invkit:stashclaim:v1:' .. OLD))
    end)

    it('does not name a stash before the claim exists, and asking claims nothing', function()
        assert.is_nil((api.stashId(2)))
        assert.are.equal(OLD, open(1))
        assert.are.equal(OLD, api.stashId(1))
    end)

    it('gives nobody a stash while the claim write fails, then keeps both ids across a restart', function()
        local set = SetResourceKvp
        natives.stub('SetResourceKvp', function() error('disk full') end)
        assert.is_nil(open(1))
        assert.is_nil(open(2))
        natives.stub('SetResourceKvp', set)
        assert.are.equal(OLD, open(2))
        assert.are.equal(FIRST, open(1))
        load()
        assert.are.equal(OLD, open(2))
        assert.are.equal(FIRST, open(1))
    end)

    it('does not open a claimed stash for a player with no character', function()
        open(1)
        ids[2] = nil
        assert.is_nil(open(2))
    end)

    it('does not change Qbox stash ids', function()
        ids = { 'QBX12345' }
        assert.are.equal('aeterna_stash:c:QBX12345', open(1))
        assert.are.equal('aeterna_stash:c:QBX12345', api.stashId(1))
        assert.is_nil(GetResourceKvpString('aeterna_invkit:stashclaim:v1:' .. OLD))
    end)

    it('tells the player once when ox_inventory is missing', function()
        ox = 'missing'
        local session = 's1'
        AeternaCore.session = function() return session end
        local function told()
            natives.fire_net('aeterna_invkit:sv:open', 1)
            api.openStash(1)
            local n = 0
            for _, e in ipairs(natives.emitted('client', 'aeterna_invkit:cl:refused')) do
                if e.args[1].reason == 'invkit.stash.unavailable' then n = n + 1 end
            end
            return n
        end
        assert.are.equal(1, told())
        assert.are.equal(1, told())
        session = 's2' -- the same server id, a new connection
        assert.are.equal(2, told())
    end)

    it('keeps a registration made before ox_inventory starts and hooks it then', function()
        ox = 'missing'
        local hook
        natives.stub_export('ox_inventory', 'registerHook', function(_, fn) hook = fn return 1 end)
        assert.is_true(api.registerUsable('water', { label = 'W', duration = 500 }))
        assert.is_nil(hook)
        ox = 'started'
        natives.fire('onResourceStart', 'ox_inventory')
        assert.is_false(hook({ source = 1, item = { name = 'water', slot = 1 } }))
    end)

    it('gives the bare licence and standalone their stash, and tells a player with no character', function()
        open(1)
        ids[2] = 'abc123' -- ESX with multicharacter off
        assert.are.equal(OLD, open(2))
        AeternaCore.fw.name = function() return 'standalone' end
        assert.are.equal(OLD, open(1))
        AeternaCore.fw.name = function() return 'esx' end
        ids[3] = nil
        assert.is_nil(open(3))
        local told = natives.last_emitted('client', 'aeterna_invkit:cl:refused')
        assert.are.same({ 3, 'invkit.stash.locked' }, { told.target, told.args[1].reason })
    end)

    it('undoes a claim when that open fails, and no older claim', function()
        local answer = false
        natives.stub_export('ox_inventory', 'forceOpenInventory', function() return answer end)
        assert.is_false(api.openStash(1))
        assert.is_nil(GetResourceKvpString(CLAIM))
        answer = true
        assert.is_true(api.openStash(2))
        answer = false
        assert.is_false(api.openStash(2))
        assert.are.equal('char2:abc123', GetResourceKvpString(CLAIM))
    end)

    it('opens the licence stash for an unusable character id only with the claim', function()
        ids[2] = 'char2:' .. string.rep('a', 70)
        ids[3] = 'char3:' .. string.rep('a', 70)
        assert.are.equal(OLD, open(2))
        assert.is_nil(open(3))
        assert.are.equal(FIRST, open(1))
        assert.are.equal(OLD, open(2))
    end)
end)
