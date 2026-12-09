-- fw_esx_spec.lua -- the aeterna_core ESX adapter against fakes of es_extended and ox_inventory exports.

local natives = require('helpers.natives')
local resource = require('helpers.resource')

local HERE = debug.getinfo(1, 'S').source:match('^@(.*)/[^/]*$') or '.'
local DIR = HERE .. '/..'

local function load_fw(opts)
    opts = opts or {}
    local started = { es_extended = true }
    for _, name in ipairs(opts.started or {}) do started[name] = true end
    natives.reset({ resource = 'aeterna_core', side = 'server' })
    rawset(_G, 'AeternaCore', nil)
    natives.spy('RegisterCommand')
    natives.stub('GetResourceState', function(name) return started[name] and 'started' or 'missing' end)
    if opts.getSharedObject then
        natives.stub_export('es_extended', 'getSharedObject', opts.getSharedObject)
    elseif opts.esx then
        natives.stub_export('es_extended', 'getSharedObject', function() return opts.esx end)
    end
    for fname, fn in pairs(opts.ox or {}) do
        natives.stub_export('ox_inventory', fname, fn)
    end
    resource.load_resource(DIR, 'server')
    return AeternaCore.fw
end

local function fake_player(src, inventory)
    local player = {
        source = src,
        identifier = 'char1:abc',
        name = 'Alice Doe',
        job = { name = 'police', label = 'Police', grade = 2, grade_label = 'Sergeant', onDuty = true },
        money = { money = 100, bank = 500 },
        inventory = inventory or {},
        group = 'user',
    }
    function player:getName() return self.name end
    function player:getJob() return self.job end
    function player:getGroup() return self.group end
    function player:getAccount(account) return { money = self.money[account] or 0 } end
    function player:addAccountMoney(account, amount) self.money[account] = (self.money[account] or 0) + amount end
    function player:removeAccountMoney(account, amount) self.money[account] = (self.money[account] or 0) - amount end
    function player:getInventoryItem(name) return { count = self.inventory[name] or 0 } end
    function player:canCarryItem(name, count) return (self.inventory[name] or 0) + count <= 10 end
    function player:addInventoryItem(name, count)
        self.inventory[name] = (self.inventory[name] or 0) + count
        return true
    end
    function player:removeInventoryItem(name, count)
        local have = self.inventory[name] or 0
        if have < count then return false end
        self.inventory[name] = have - count
        return true
    end
    return player
end

local function fake_esx(players)
    return {
        GetPlayerFromId = function(src) return players[tonumber(src) or src] end,
    }
end

local function fake_ox(items)
    return {
        Search = function(_, search, name)
            if search ~= 'count' then return 0 end
            return items[name] or 0
        end,
        CanCarryItem = function(_, name, count) return (items[name] or 0) + count <= 10 end,
        AddItem = function(_, name, count, metadata)
            items[name] = (items[name] or 0) + count
            items.lastMetadata = metadata
            return true
        end,
        RemoveItem = function(_, name, count)
            local have = items[name] or 0
            if have < count then return false end
            items[name] = have - count
            return true
        end,
    }
end

describe('aeterna_core fw esx adapter', function()
    it('maps a loaded player with a numeric grade and onDuty defaulting to true', function()
        local player = fake_player(1)
        player.job.grade = '2' -- ESX can carry the grade as a string
        player.job.onDuty = nil
        local fw = load_fw({ esx = fake_esx({ [1] = player }) })
        assert.are.same({
            src = 1,
            citizenid = 'char1:abc',
            name = 'Alice Doe',
            job = { name = 'police', label = 'Police', grade = 2, gradeLabel = 'Sergeant', onDuty = true },
        }, fw.player(1))
        assert.is_nil(fw.player(2))
    end)

    it('keeps onDuty false from the ESX job table', function()
        local player = fake_player(1)
        player.job.onDuty = false
        local fw = load_fw({ esx = fake_esx({ [1] = player }) })
        assert.is_false(fw.player(1).job.onDuty)
    end)

    it('reads cash as ESX money and bank as bank', function()
        local fw = load_fw({ esx = fake_esx({ [1] = fake_player(1) }) })
        assert.are.equal(100, fw.money.get(1, 'cash'))
        assert.are.equal(500, fw.money.get(1, 'bank'))
    end)

    it('returns no_player when ESX has no loaded player', function()
        local fw = load_fw({ esx = fake_esx({}) })
        local value, err = fw.money.get(9, 'cash')
        assert.is_nil(value)
        assert.are.equal('no_player', err)
        assert.are.same({ false, 'no_player' }, { fw.money.add(9, 'cash', 1) })
        assert.are.same({ false, 'no_player' }, { fw.money.remove(9, 'cash', 1) })
    end)

    it('adds and removes money through the ESX accounts', function()
        local player = fake_player(1)
        local fw = load_fw({ esx = fake_esx({ [1] = player }) })
        assert.are.same({ true }, { fw.money.add(1, 'cash', 25, 'test') })
        assert.are.equal(125, player.money.money)
        assert.are.same({ true }, { fw.money.remove(1, 'bank', 100, 'test') })
        assert.are.equal(400, player.money.bank)
    end)

    it('refuses a removal larger than the balance and leaves it unchanged', function()
        local player = fake_player(1)
        local fw = load_fw({ esx = fake_esx({ [1] = player }) })
        assert.are.same({ false, 'insufficient' }, { fw.money.remove(1, 'cash', 101) })
        assert.are.equal(100, player.money.money)
        assert.are.same({ true }, { fw.money.remove(1, 'cash', 100) })
        assert.are.equal(0, player.money.money)
    end)

    it('returns framework when an ESX call raises, without letting the error escape', function()
        local player = fake_player(1)
        function player:addAccountMoney() error('boom') end
        local fw = load_fw({ esx = fake_esx({ [1] = player }) })
        assert.are.same({ false, 'framework' }, { fw.money.add(1, 'cash', 1) })
    end)

    it('returns framework when getSharedObject raises but unsupported when there is no ESX export', function()
        local raising = load_fw({ getSharedObject = function() error('boom') end })
        assert.are.same({ false, 'framework' }, { raising.money.add(1, 'cash', 1) })
        local missing = load_fw({})
        assert.are.same({ false, 'unsupported' }, { missing.money.add(1, 'cash', 1) })
        assert.are.same({ false, 'unsupported' }, { missing.item.add(1, 'water', 1) })
    end)

    it('uses ox_inventory when started for count, add, full and remove', function()
        local items = {}
        local fw = load_fw({ started = { 'ox_inventory' }, ox = fake_ox(items) })
        assert.are.equal(0, fw.item.count(1, 'water'))
        assert.are.same({ true }, { fw.item.add(1, 'water', 2, { quality = 100 }) })
        assert.are.equal(2, fw.item.count(1, 'water'))
        assert.are.same({ false, 'full' }, { fw.item.add(1, 'water', 9) })
        assert.are.same({ false, 'insufficient' }, { fw.item.remove(1, 'water', 3) })
        assert.are.same({ true }, { fw.item.remove(1, 'water', 2) })
        assert.are.equal(0, fw.item.count(1, 'water'))
        assert.are.same({ quality = 100 }, items.lastMetadata)
    end)

    it('falls back to the ESX inventory when ox_inventory is not started', function()
        local player = fake_player(1, { water = 1 })
        local fw = load_fw({ esx = fake_esx({ [1] = player }) })
        assert.are.equal(1, fw.item.count(1, 'water'))
        assert.are.same({ true }, { fw.item.add(1, 'water', 2) })
        assert.are.equal(3, player.inventory.water)
        assert.are.same({ false, 'full' }, { fw.item.add(1, 'water', 8) })
        assert.are.same({ false, 'insufficient' }, { fw.item.remove(1, 'water', 4) })
        assert.are.same({ true }, { fw.item.remove(1, 'water', 3) })
        assert.are.equal(0, player.inventory.water)
    end)

    it('rejects item names outside 1-64 [%w_%-%.] characters', function()
        local fw = load_fw({ esx = fake_esx({ [1] = fake_player(1) }) })
        local long = string.rep('a', 65)
        for _, name in ipairs({ '', long, 'bad name' }) do
            assert.are.same({ 0, 'bad_item' }, { fw.item.count(1, name) })
            assert.are.same({ false, 'bad_item' }, { fw.item.add(1, name, 1) })
            assert.are.same({ false, 'bad_item' }, { fw.item.remove(1, name, 1) })
        end
    end)

    it('reads the player group via xPlayer.getGroup() and returns nil when not loaded', function()
        local player = fake_player(1)
        player.group = 'admin'
        local fw = load_fw({ esx = fake_esx({ [1] = player }) })
        assert.are.equal('admin', fw.group(1))
        assert.are.equal('admin', exports.aeterna_core:fw_group(1))
        assert.is_nil(fw.group(2))
    end)

    it('returns nil when xPlayer.getGroup raises or returns an empty string', function()
        local player = fake_player(1)
        function player:getGroup() error('boom') end
        local fw = load_fw({ esx = fake_esx({ [1] = player }) })
        assert.is_nil(fw.group(1))

        local emptyPlayer = fake_player(2)
        emptyPlayer.group = ''
        local fw2 = load_fw({ esx = fake_esx({ [2] = emptyPlayer }) })
        assert.is_nil(fw2.group(2))
    end)
end)
