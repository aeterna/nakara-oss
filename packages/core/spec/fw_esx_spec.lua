-- fw_esx_spec.lua -- the aeterna_core ESX adapter against fakes of es_extended and ox_inventory exports.

local natives = require('helpers.natives')
local resource = require('helpers.resource')

local HERE = debug.getinfo(1, 'S').source:match('^@(.*)/[^/]*$') or '.'
local DIR = HERE .. '/..'

local function load_fw(opts)
    opts = opts or {}
    local started = { es_extended = true }
    for _, name in ipairs(opts.started or {}) do started[name] = true end
    natives.reset({ resource = 'aeterna_core', side = 'server', players = { [1] = 'Alice Doe', [2] = 'Alice Doe' } })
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
    player.getName = function() return player.name end
    player.getJob = function() return player.job end
    player.getGroup = function() return player.group end
    player.getAccount = function(account)
        if type(account) ~= 'string' then return nil end
        return { money = player.money[account] or 0 }
    end
    player.addAccountMoney = function(account, amount)
        if type(account) ~= 'string' then error('account must be a string') end
        player.money[account] = (player.money[account] or 0) + amount
    end
    player.removeAccountMoney = function(account, amount)
        if type(account) ~= 'string' then error('account must be a string') end
        player.money[account] = (player.money[account] or 0) - amount
    end
    player.getInventoryItem = function(name)
        if type(name) ~= 'string' then return nil end
        return { count = player.inventory[name] or 0 }
    end
    player.canCarryItem = function(name, count)
        if type(name) ~= 'string' then return nil end
        return (player.inventory[name] or 0) + count <= 10
    end
    player.addInventoryItem = function(name, count)
        if type(name) ~= 'string' then error('item name must be a string') end
        player.inventory[name] = (player.inventory[name] or 0) + count
        return true
    end
    player.removeInventoryItem = function(name, count)
        if type(name) ~= 'string' then error('item name must be a string') end
        local have = player.inventory[name] or 0
        if have < count then return false end
        player.inventory[name] = have - count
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

-- Deep-copies a value the way a FiveM export does: functions become callable funcref tables whose __index raises,
-- and results are exported again.
local function as_export(value)
    local function wrap(fn)
        local ref = { __cfx_functionReference = true }
        return setmetatable(ref, {
            __call = function(_, ...)
                return as_export(fn(...))
            end,
            __index = function(_, key)
                error('Cannot index a funcref: ' .. tostring(key), 2)
            end,
        })
    end
    if type(value) == 'function' then return wrap(value) end
    if type(value) ~= 'table' then return value end
    local copy = {}
    for k, v in pairs(value) do
        copy[k] = as_export(v)
    end
    return copy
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
        local fw = load_fw({ esx = fake_esx({ fake_player(1) }), started = { 'ox_inventory' }, ox = fake_ox(items) })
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

    it('reads and changes money when the ESX object crossed an export', function()
        local player = fake_player(1)
        local fw = load_fw({ esx = as_export(fake_esx({ [1] = player })) })
        assert.are.equal(100, fw.money.get(1, 'cash'))
        assert.are.equal(500, fw.money.get(1, 'bank'))
        assert.are.same({ true }, { fw.money.add(1, 'cash', 25, 'test') })
        assert.are.equal(125, player.money.money)
        assert.are.same({ true }, { fw.money.remove(1, 'bank', 100, 'test') })
        assert.are.equal(400, player.money.bank)
    end)

    it('counts, adds and removes ESX inventory items when the object crossed an export', function()
        local player = fake_player(1, { water = 1 })
        local fw = load_fw({ esx = as_export(fake_esx({ [1] = player })) })
        assert.are.equal(1, fw.item.count(1, 'water'))
        assert.are.same({ true }, { fw.item.add(1, 'water', 2) })
        assert.are.equal(3, player.inventory.water)
        assert.are.same({ false, 'full' }, { fw.item.add(1, 'water', 8) })
        assert.are.same({ false, 'insufficient' }, { fw.item.remove(1, 'water', 4) })
        assert.are.same({ true }, { fw.item.remove(1, 'water', 3) })
        assert.are.equal(0, player.inventory.water)
    end)

    it('maps a player when the ESX object crossed an export', function()
        local player = fake_player(1)
        local fw = load_fw({ esx = as_export(fake_esx({ [1] = player })) })
        assert.are.same({
            src = 1,
            citizenid = 'char1:abc',
            name = 'Alice Doe',
            job = { name = 'police', label = 'Police', grade = 2, gradeLabel = 'Sergeant', onDuty = true },
        }, fw.player(1))
    end)

    it('reads the group when the ESX object crossed an export', function()
        local player = fake_player(1)
        player.group = 'admin'
        local fw = load_fw({ esx = as_export(fake_esx({ [1] = player })) })
        assert.are.equal('admin', fw.group(1))
    end)

    it('treats nil from addAccountMoney as success and false as a framework failure', function()
        local player = fake_player(1)
        local fw = load_fw({ esx = fake_esx({ [1] = player }) })
        assert.are.same({ true }, { fw.money.add(1, 'cash', 25) })
        assert.are.equal(125, player.money.money)
        player.addAccountMoney = function(account, amount)
            if type(account) ~= 'string' then error('account must be a string') end
            return false
        end
        local fwFalse = load_fw({ esx = fake_esx({ [1] = player }) })
        assert.are.same({ false, 'framework' }, { fwFalse.money.add(1, 'cash', 25) })
        player.removeAccountMoney = function(account, amount)
            if type(account) ~= 'string' then error('account must be a string') end
            return false
        end
        local fwRemoveFalse = load_fw({ esx = fake_esx({ [1] = player }) })
        assert.are.same({ false, 'framework' }, { fwRemoveFalse.money.remove(1, 'bank', 100) })
        local player2 = fake_player(2)
        local fw2 = load_fw({ esx = fake_esx({ [2] = player2 }) })
        assert.are.same({ true }, { fw2.money.remove(2, 'cash', 25) })
        assert.are.equal(75, player2.money.money)
    end)

    it('passes the reason to addAccountMoney and removeAccountMoney', function()
        local player = fake_player(1)
        local seen = {}
        player.addAccountMoney = function(account, amount, reason)
            if type(account) ~= 'string' then error('account must be a string') end
            seen.add = { account = account, amount = amount, reason = reason }
        end
        player.removeAccountMoney = function(account, amount, reason)
            if type(account) ~= 'string' then error('account must be a string') end
            seen.remove = { account = account, amount = amount, reason = reason }
        end
        local fw = load_fw({ esx = fake_esx({ [1] = player }) })
        assert.are.same({ true }, { fw.money.add(1, 'cash', 25, 'salary') })
        assert.are.same({ true }, { fw.money.remove(1, 'bank', 100, 'rent') })
        assert.are.same({ account = 'money', amount = 25, reason = 'salary' }, seen.add)
        assert.are.same({ account = 'bank', amount = 100, reason = 'rent' }, seen.remove)
    end)

    it('does not accept a plain table as a method', function()
        local player = fake_player(1)
        local fw = load_fw({ esx = fake_esx({ [1] = player }) })
        assert.are.equal(100, fw.money.get(1, 'cash'))
        player.getGroup = {}
        player.getAccount = { __cfx_functionReference = true }
        player.addAccountMoney = {}
        assert.is_nil(fw.group(1))
        local balance, berr = fw.money.get(1, 'cash')
        assert.is_nil(balance)
        assert.are.equal('framework', berr)
        assert.are.same({ false, 'framework' }, { fw.money.add(1, 'cash', 25) })
    end)

    it('is ready only after ox_inventory has the player inventory', function()
        local hasInv = false
        local fw = load_fw({
            esx = fake_esx({ [1] = fake_player(1) }),
            started = { 'ox_inventory' },
            ox = { GetInventory = function() return hasInv and {} or nil end },
        })
        assert.is_false(fw.ready(9)) -- no player found
        assert.is_false(fw.ready(1)) -- player found, but the ox inventory is not created yet
        hasInv = true
        assert.is_true(fw.ready(1))

        local fwNoOx = load_fw({ esx = fake_esx({ [1] = fake_player(1) }) })
        assert.is_true(fwNoOx.ready(1))
    end)

    it('accepts a numeric string source with ox_inventory', function()
        -- ox_inventory keys inventories by number, so the adapter must hand it a number.
        local fw = load_fw({
            esx = fake_esx({ [1] = fake_player(1) }),
            started = { 'ox_inventory' },
            ox = { GetInventory = function(src) return type(src) == 'number' and {} or nil end },
        })
        assert.is_true(fw.ready('1'))
        assert.are.same({ true }, { fw.money.add('1', 'cash', 5) })
        assert.is_false(fw.ready('abc')) -- not a number: not ready, no raise
    end)

    it('does not touch cash while the ox inventory is missing', function()
        local player = fake_player(1)
        local esxCalls = 0
        player.addAccountMoney = function() esxCalls = esxCalls + 1 end
        player.removeAccountMoney = function() esxCalls = esxCalls + 1 end
        local fw = load_fw({
            esx = fake_esx({ [1] = player }),
            started = { 'ox_inventory' },
            ox = { GetInventory = function() return nil end },
        })
        assert.are.same({ false, 'no_player' }, { fw.money.add(1, 'cash', 25) })
        assert.are.same({ false, 'no_player' }, { fw.money.remove(1, 'cash', 25) })
        assert.are.equal(0, esxCalls)
        -- bank is unaffected by the missing inventory
        assert.are.same({ true }, { fw.money.add(1, 'bank', 100) })
        assert.are.same({ true }, { fw.money.remove(1, 'bank', 100) })
        assert.are.equal(2, esxCalls)
    end)

    it('fetches ESX again after es_extended restarts', function()
        local fw = load_fw({ esx = fake_esx({ [1] = fake_player(1) }) })
        assert.are.equal(100, fw.money.get(1, 'cash'))

        natives.fire('onResourceStop', 'es_extended')
        local restarted = fake_player(1)
        restarted.money.money = 250
        natives.stub_export('es_extended', 'getSharedObject', function() return fake_esx({ [1] = restarted }) end)
        assert.are.equal(250, fw.money.get(1, 'cash'))
    end)
end)

describe('aeterna_core esx adapter: whose player object is it', function()
    local function setup(identifier, connected)
        local player = fake_player(1)
        player.identifier = identifier
        local fw = load_fw({ esx = fake_esx({ player }) })
        natives.stub('GetPlayerIdentifiers', function() return connected end)
        return fw, player
    end

    it('does not hand out the previous player while ESX still saves them', function()
        local fw, player = setup('char1:aaa', { 'license:bbb', 'discord:123', 'ip:10.0.0.1' })
        assert.is_nil(fw.player(1))
        assert.is_false(fw.ready(1))
        assert.are.same({ false, 'no_player' }, { fw.money.add(1, 'cash', 5, 'test') })
        assert.are.same({ false, 'no_player' }, { fw.item.add(1, 'water', 1) })
        assert.are.equal(100, player.money.money)
        assert.is_nil(player.inventory.water)
    end)

    it('accepts char1:<license> and license:<license> identifiers of the connected player', function()
        local mine = { 'fivem:77', 'license2:fff', 'license:AbC', 'steam:110000a', 'ip:2001:db8::1' }
        for _, identifier in ipairs({ 'char1:abc', 'license:abc', 'ABC', 'fff', 'steam:110000A',
            'char2:110000a', '77', 'ip:2001:db8::1', 'char1:2001:db8::1' }) do
            assert.is_not_nil((setup(identifier, mine)).player(1), identifier)
        end
        -- Nothing to compare: accepted as before.
        assert.is_not_nil((setup('char1:abc', {})).player(1))
        assert.is_not_nil((setup('char1:abc', nil)).player(1))
        assert.is_not_nil((setup('', mine)).player(1))
        assert.is_not_nil((setup(42, mine)).player(1))
        -- A shared tail is not a match.
        assert.is_nil((setup('char1:xabc', mine)).player(1))
    end)

    it('does not reach ox_inventory for the previous player', function()
        local player, touched = fake_player(1), 0
        player.identifier = 'char1:aaa'
        local function touch() touched = touched + 1 return 5 end
        local fw = load_fw({ esx = fake_esx({ player }), started = { 'ox_inventory' },
            ox = { Search = touch, CanCarryItem = touch, AddItem = touch, RemoveItem = touch } })
        natives.stub('GetPlayerIdentifiers', function() return { 'license:bbb' } end)
        assert.are.equal(0, fw.item.count(1, 'water'))
        assert.are.same({ false, 'no_player' }, { fw.item.add(1, 'water', 1) })
        assert.are.same({ false, 'no_player' }, { fw.item.remove(1, 'water', 1) })
        assert.are.equal(0, touched)
    end)

    it('warns when item metadata is dropped without ox_inventory', function()
        local fw, player = setup('char1:abc', { 'license:abc' })
        local warns = {}
        AeternaCore.log.warn = function(_, fields) warns[#warns + 1] = fields end
        assert.is_true(fw.item.add(1, 'water', 1))
        assert.are.equal(0, #warns)
        assert.is_true(fw.item.add(1, 'water', 1, { quality = 1 }))
        assert.is_true(fw.item.add(1, 'water', 1, { quality = 2 }))
        assert.are.equal(1, #warns)
        assert.are.equal('addInventoryItem.metadata', warns[1].call)
        assert.are.equal(3, player.inventory.water)
    end)
end)

describe('aeterna_core esx adapter: a player who left', function()
    local function setup_left(opts)
        opts = opts or {}
        local player = fake_player(1, opts.inventory)
        local fw = load_fw({ esx = fake_esx({ [1] = player }), started = opts.started, ox = opts.ox })
        natives.stub('GetPlayerIdentifiers', function(src)
            local name = GetPlayerName(src)
            if type(name) == 'string' and name ~= '' then return { 'license:abc' } end
            return {}
        end)
        return fw, player
    end

    it('refuses writes after the drop and leaves the ESX player untouched', function()
        local fw, player = setup_left({ inventory = { water = 1 } })
        local changed = 0
        AddEventHandler('aeterna_core:fw:moneyChanged', function() changed = changed + 1 end)
        natives.remove_player(1)
        assert.is_false(fw.ready(1))
        assert.are.same({ false, 'no_player' }, { fw.money.add(1, 'cash', 5, 'test') })
        assert.are.same({ false, 'no_player' }, { fw.money.remove(1, 'cash', 5, 'test') })
        assert.are.same({ false, 'no_player' }, { fw.money.add(1, 'bank', 5, 'test') })
        assert.are.same({ false, 'no_player' }, { fw.money.remove(1, 'bank', 5, 'test') })
        assert.are.same({ false, 'no_player' }, { fw.item.add(1, 'water', 1) })
        assert.are.same({ false, 'no_player' }, { fw.item.remove(1, 'water', 1) })
        assert.are.same({ false, 'no_player' }, { exports.aeterna_core:fw_money_add(1, 'bank', 5, 'test') })
        assert.are.same({ 100, 500, 1 }, { player.money.money, player.money.bank, player.inventory.water })
        assert.are.equal(0, changed)
    end)

    it('never calls ox_inventory writes for a dropped player', function()
        local added, removed = 0, 0
        local fw = setup_left({
            started = { 'ox_inventory' },
            ox = {
                GetInventory = function(src) return tonumber(src) == 1 and {} or nil end,
                Search = function() return 5 end,
                CanCarryItem = function() return true end,
                AddItem = function() added = added + 1; return true end,
                RemoveItem = function() removed = removed + 1; return true end,
            },
        })
        assert.is_true(fw.ready(1))
        natives.remove_player(1)
        assert.is_false(fw.ready(1))
        assert.are.same({ false, 'no_player' }, { fw.item.add(1, 'water', 1) })
        assert.are.same({ false, 'no_player' }, { fw.item.remove(1, 'water', 1) })
        assert.are.same({ false, 'no_player' }, { fw.money.add(1, 'cash', 5) })
        assert.are.same({ false, 'no_player' }, { fw.money.remove(1, 'cash', 5) })
        assert.are.same({ 0, 0 }, { added, removed })
    end)

    it('still allows writes inside playerDropped, then refuses them after remove_player', function()
        local fw, player = setup_left({ inventory = { water = 1 } })
        local results
        AddEventHandler('playerDropped', function()
            local src = tonumber(source)
            results = {
                { fw.money.add(src, 'cash', 5, 'quit') },
                { fw.money.remove(src, 'bank', 10, 'quit') },
                { fw.item.add(src, 'water', 1) },
                { fw.item.remove(src, 'water', 1) },
            }
        end)
        rawset(_G, 'source', 1)
        natives.fire('playerDropped', 'quit')
        rawset(_G, 'source', nil)
        assert.are.same({ { true }, { true }, { true }, { true } }, results)
        assert.are.same({ 105, 490, 1 }, { player.money.money, player.money.bank, player.inventory.water })
        natives.remove_player(1)
        assert.are.same({ false, 'no_player' }, { fw.money.add(1, 'cash', 5, 'quit') })
        assert.are.same({ false, 'no_player' }, { fw.money.remove(1, 'bank', 10, 'quit') })
        assert.are.same({ false, 'no_player' }, { fw.item.add(1, 'water', 1) })
        assert.are.same({ false, 'no_player' }, { fw.item.remove(1, 'water', 1) })
        assert.are.same({ 105, 490, 1 }, { player.money.money, player.money.bank, player.inventory.water })
    end)

    it('still answers reads after the drop', function()
        local fw = setup_left()
        natives.remove_player(1)
        local info = fw.player(1)
        assert.is_not_nil(info)
        assert.are.equal('char1:abc', info.citizenid)
        assert.are.equal(100, fw.money.get(1, 'cash'))
        assert.are.equal(500, fw.money.get(1, 'bank'))
    end)

    it('treats a numeric string source as connected while the player is connected', function()
        local fw = setup_left()
        assert.are.same({ true }, { fw.money.add('1', 'cash', 5) })
    end)
end)
