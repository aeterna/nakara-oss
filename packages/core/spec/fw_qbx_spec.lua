-- fw_qbx_spec.lua -- the qbx adapter against fake qbx_core 1.23.x and ox_inventory exports.

local natives = require('helpers.natives')
local resource = require('helpers.resource')

local HERE = debug.getinfo(1, 'S').source:match('^@(.*)/[^/]*$') or '.'
local DIR = HERE .. '/..'

-- Load aeterna_core's server scripts with fake framework exports. opts.started defaults to qbx only.
local function setup(opts)
    opts = opts or {}
    natives.reset({ resource = 'aeterna_core', side = 'server', convars = opts.convars or {} })
    rawset(_G, 'AeternaCore', nil)
    natives.spy('RegisterCommand')
    local started = opts.started or { qbx_core = true }
    natives.stub('GetResourceState', function(name)
        if started[name] then return 'started' end
        return 'missing'
    end)
    if opts.GetPlayer then natives.stub_export('qbx_core', 'GetPlayer', opts.GetPlayer) end
    for name, fn in pairs(opts.ox or {}) do natives.stub_export('ox_inventory', name, fn) end
    resource.load_resource(DIR, 'server')
    return AeternaCore.fw
end

local function makePlayer(opts)
    opts = opts or {}
    local money = { cash = opts.cash or 0, bank = opts.bank or 0 }
    local calls = {}
    local player = {
        PlayerData = {
            citizenid = opts.citizenid or 'QBC123',
            charinfo = opts.charinfo or { firstname = 'Jane', lastname = 'Doe' },
            job = opts.job or {
                name = 'police',
                label = 'Police',
                grade = { level = 3, name = 'Sergeant' },
                onduty = true,
            },
            money = money,
        },
        Functions = {
            GetMoney = function(account) return money[account] end,
            AddMoney = function(account, amount, reason)
                money[account] = (money[account] or 0) + amount
                calls[#calls + 1] = { op = 'add', account = account, amount = amount, reason = reason }
                return true
            end,
            RemoveMoney = function(account, amount, reason)
                money[account] = (money[account] or 0) - amount
                calls[#calls + 1] = { op = 'remove', account = account, amount = amount, reason = reason }
                return true
            end,
        },
    }
    return player, money, calls
end

local function makeInventory(counts, canCarry)
    local state = {
        counts = counts or {},
        canCarry = canCarry ~= false,
        adds = {},
        removes = {},
    }
    local ox = {
        Search = function(src, kind, name)
            state.lastSearch = { src = src, kind = kind, name = name }
            return state.counts[name] or 0
        end,
        CanCarryItem = function(src, name, count)
            state.lastCarry = { src = src, name = name, count = count }
            return state.canCarry
        end,
        AddItem = function(src, name, count, metadata)
            state.adds[#state.adds + 1] = { src = src, name = name, count = count, metadata = metadata }
            if not state.canCarry then return false end
            state.counts[name] = (state.counts[name] or 0) + count
            return true
        end,
        RemoveItem = function(src, name, count)
            state.removes[#state.removes + 1] = { src = src, name = name, count = count }
            if (state.counts[name] or 0) < count then return false end
            state.counts[name] = state.counts[name] - count
            return true
        end,
    }
    return ox, state
end

describe('aeterna_core fw qbx adapter', function()
    describe('player', function()
        it('maps PlayerData to the bridge shape and always returns a numeric grade', function()
            local player = makePlayer()
            local fw = setup({ GetPlayer = function(src) return tonumber(src) == 1 and player or nil end })
            local info = fw.player(1)
            assert.are.same({
                src = 1,
                citizenid = 'QBC123',
                name = 'Jane Doe',
                job = { name = 'police', label = 'Police', grade = 3, gradeLabel = 'Sergeant', onDuty = true },
            }, info)
            assert.are.equal('number', type(info.job.grade))
            local missing = fw.player(2)
            assert.is_nil(missing)
        end)

        it('turns a string grade level into a number', function()
            local player = makePlayer({ job = { name = 'taxi', label = 'Taxi', grade = '2', onduty = false } })
            local fw = setup({ GetPlayer = function() return player end })
            local info = fw.player(1)
            assert.are.equal(2, info.job.grade)
            assert.are.equal('number', type(info.job.grade))
            assert.are.equal('', info.job.gradeLabel)
            assert.is_false(info.job.onDuty)
        end)
    end)

    describe('group', function()
        it('returns nil for loaded and unloaded players', function()
            local player = makePlayer()
            local fw = setup({ GetPlayer = function(src) return tonumber(src) == 1 and player or nil end })
            assert.is_nil(fw.group(1))
            assert.is_nil(fw.group(2))
        end)
    end)

    describe('money', function()
        it('reads cash and bank and reports no_player for an unknown source', function()
            local player = makePlayer({ cash = 250, bank = 1000 })
            local fw = setup({ GetPlayer = function(src) return tonumber(src) == 1 and player or nil end })
            local cash = fw.money.get(1, 'cash')
            local bank = fw.money.get(1, 'bank')
            assert.are.equal(250, cash)
            assert.are.equal(1000, bank)
            local value, err = fw.money.get(2, 'cash')
            assert.is_nil(value)
            assert.are.equal('no_player', err)
        end)

        it('adds money, passes the reason, and rejects an unknown source', function()
            local player, money, calls = makePlayer({ cash = 250 })
            local fw = setup({ GetPlayer = function(src) return tonumber(src) == 1 and player or nil end })
            local ok, err = fw.money.add(1, 'cash', 50, 'test')
            assert.is_true(ok)
            assert.is_nil(err)
            assert.are.equal(300, money.cash)
            assert.are.same({ op = 'add', account = 'cash', amount = 50, reason = 'test' }, calls[1])

            ok, err = fw.money.add(2, 'cash', 50, 'test')
            assert.is_false(ok)
            assert.are.equal('no_player', err)
        end)

        it('removes money and refuses to overdraw', function()
            local player, money, calls = makePlayer({ cash = 300 })
            local fw = setup({ GetPlayer = function(src) return tonumber(src) == 1 and player or nil end })
            local ok, err = fw.money.remove(1, 'cash', 100, 'buy')
            assert.is_true(ok)
            assert.is_nil(err)
            assert.are.equal(200, money.cash)
            assert.are.same({ op = 'remove', account = 'cash', amount = 100, reason = 'buy' }, calls[1])

            ok, err = fw.money.remove(1, 'cash', 100000, 'buy')
            assert.is_false(ok)
            assert.are.equal('insufficient', err)
            assert.are.equal(200, money.cash)
        end)
    end)

    describe('items', function()
        it('counts, adds and removes through ox_inventory', function()
            local player = makePlayer()
            local ox, state = makeInventory({ water = 3 })
            local fw = setup({
                GetPlayer = function() return player end,
                ox = ox,
                started = { qbx_core = true, ox_inventory = true },
            })

            local count = fw.item.count(1, 'water')
            assert.are.equal(3, count)
            assert.are.same({ src = 1, kind = 'count', name = 'water' }, state.lastSearch)

            local ok, err = fw.item.add(1, 'water', 2)
            assert.is_true(ok)
            assert.is_nil(err)
            assert.are.equal(5, state.counts.water)
            assert.are.same({ src = 1, name = 'water', count = 2 }, state.lastCarry)
            assert.are.equal(2, state.adds[1].count)

            ok, err = fw.item.remove(1, 'water', 3)
            assert.is_true(ok)
            assert.is_nil(err)
            assert.are.equal(2, state.counts.water)
            assert.are.equal(3, state.removes[1].count)
        end)

        it('returns full when the inventory cannot carry the item', function()
            local player = makePlayer()
            local ox, state = makeInventory({ water = 1 }, false)
            local fw = setup({
                GetPlayer = function() return player end,
                ox = ox,
                started = { qbx_core = true, ox_inventory = true },
            })
            local ok, err = fw.item.add(1, 'water', 5)
            assert.is_false(ok)
            assert.are.equal('full', err)
            assert.are.equal(0, #state.adds)
            assert.are.equal(1, state.counts.water)
        end)

        it('returns insufficient and leaves the item when the player has fewer', function()
            local player = makePlayer()
            local ox, state = makeInventory({ water = 1 })
            local fw = setup({
                GetPlayer = function() return player end,
                ox = ox,
                started = { qbx_core = true, ox_inventory = true },
            })
            local ok, err = fw.item.remove(1, 'water', 2)
            assert.is_false(ok)
            assert.are.equal('insufficient', err)
            assert.are.equal(0, #state.removes)
            assert.are.equal(1, state.counts.water)
        end)

        it('rejects bad item names on count, add and remove', function()
            local player = makePlayer()
            local ox = makeInventory({ water = 1 })
            local fw = setup({
                GetPlayer = function() return player end,
                ox = ox,
                started = { qbx_core = true, ox_inventory = true },
            })
            for _, name in ipairs({ '', ('a'):rep(65), 'bad name', 'bad/name' }) do
                local count, countErr = fw.item.count(1, name)
                assert.are.equal(0, count)
                assert.are.equal('bad_item', countErr)
                local ok, err = fw.item.add(1, name, 1)
                assert.is_false(ok)
                assert.are.equal('bad_item', err)
                ok, err = fw.item.remove(1, name, 1)
                assert.is_false(ok)
                assert.are.equal('bad_item', err)
            end
        end)

        it('reports unsupported when ox_inventory is not started', function()
            local player = makePlayer()
            local fw = setup({
                GetPlayer = function() return player end,
                started = { qbx_core = true },
            })
            local count, countErr = fw.item.count(1, 'water')
            assert.are.equal(0, count)
            assert.are.equal('unsupported', countErr)
            -- Name validation still runs when ox_inventory is absent.
            local badCount, badErr = fw.item.count(1, 'bad name')
            assert.are.equal(0, badCount)
            assert.are.equal('bad_item', badErr)
            local ok, err = fw.item.add(1, 'water', 1)
            assert.is_false(ok)
            assert.are.equal('unsupported', err)
            ok, err = fw.item.remove(1, 'water', 1)
            assert.is_false(ok)
            assert.are.equal('unsupported', err)
        end)
    end)
end)
