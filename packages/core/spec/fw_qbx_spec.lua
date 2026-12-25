-- fw_qbx_spec.lua -- the qbx adapter against fake qbx_core 1.23.x and ox_inventory exports.

local natives = require('helpers.natives')
local resource = require('helpers.resource')

local HERE = debug.getinfo(1, 'S').source:match('^@(.*)/[^/]*$') or '.'
local DIR = HERE .. '/..'

-- A function that crossed a FiveM export arrives as a callable table, not a Lua function.
local function as_export(value)
    return setmetatable({ __cfx_functionReference = true }, {
        __call = function(_, ...) return value(...) end,
        __index = function(_, key) error('export reference has no field ' .. tostring(key), 2) end,
    })
end

-- Load aeterna_core's server scripts with fake framework exports. opts.started defaults to qbx only.
local function setup(opts)
    opts = opts or {}
    natives.reset({ resource = 'aeterna_core', side = 'server', convars = opts.convars or {},
        players = { [1] = 'Jane Doe' } })
    rawset(_G, 'AeternaCore', nil)
    natives.spy('RegisterCommand')
    local started = opts.started or { qbx_core = true }
    natives.stub('GetResourceState', function(name)
        if started[name] then return 'started' end
        return 'missing'
    end)
    for _, name in ipairs({ 'GetPlayer', 'AddMoney', 'RemoveMoney' }) do
        if opts[name] then natives.stub_export('qbx_core', name, opts[name]) end
    end
    for name, fn in pairs(opts.ox or {}) do natives.stub_export('ox_inventory', name, fn) end
    resource.load_resource(DIR, 'server')
    return AeternaCore.fw
end

local function makePlayer(opts)
    opts = opts or {}
    local money = { cash = opts.cash or 0, bank = opts.bank or 0 }
    local calls = {}
    local function addMoney(src, account, amount, reason)
        money[account] = (money[account] or 0) + amount
        calls[#calls + 1] = { op = 'add', src = src, account = account, amount = amount, reason = reason }
        return true
    end
    local function removeMoney(src, account, amount, reason)
        money[account] = (money[account] or 0) - amount
        calls[#calls + 1] = { op = 'remove', src = src, account = account, amount = amount, reason = reason }
        return true
    end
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
            GetMoney = as_export(function(account) return money[account] end),
            AddMoney = as_export(function(account, amount, reason)
                return addMoney(nil, account, amount, reason)
            end),
            RemoveMoney = as_export(function(account, amount, reason)
                return removeMoney(nil, account, amount, reason)
            end),
        },
    }
    return player, money, calls, { AddMoney = addMoney, RemoveMoney = removeMoney }
end

local function capture_warns()
    local warns = {}
    AeternaCore.log.warn = function(msg, fields) warns[#warns + 1] = { msg = msg, fields = fields } end
    return warns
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
            local player, money, calls, qbx = makePlayer({ cash = 250 })
            local fw = setup({
                GetPlayer = function(src) return tonumber(src) == 1 and player or nil end,
                AddMoney = qbx.AddMoney,
            })
            local ok, err = fw.money.add(1, 'cash', 50, 'test')
            assert.is_true(ok)
            assert.is_nil(err)
            assert.are.equal(300, money.cash)
            assert.are.same({ op = 'add', src = 1, account = 'cash', amount = 50, reason = 'test' }, calls[1])

            ok, err = fw.money.add(2, 'cash', 50, 'test')
            assert.is_false(ok)
            assert.are.equal('no_player', err)
        end)

        it('removes money and refuses to overdraw', function()
            local player, money, calls, qbx = makePlayer({ cash = 300 })
            local fw = setup({
                GetPlayer = function(src) return tonumber(src) == 1 and player or nil end,
                RemoveMoney = qbx.RemoveMoney,
            })
            local ok, err = fw.money.remove(1, 'cash', 100, 'buy')
            assert.is_true(ok)
            assert.is_nil(err)
            assert.are.equal(200, money.cash)
            assert.are.same({ op = 'remove', src = 1, account = 'cash', amount = 100, reason = 'buy' }, calls[1])

            ok, err = fw.money.remove(1, 'cash', 100000, 'buy')
            assert.is_false(ok)
            assert.are.equal('insufficient', err)
            assert.are.equal(200, money.cash)
        end)

        it('adds and removes money through the qbx_core exports when the player crossed an export', function()
            local player, money, calls, qbx = makePlayer({ cash = 250, bank = 1000 })
            assert.are.equal('table', type(player.Functions.AddMoney))
            assert.is_truthy(rawget(player.Functions.AddMoney, '__cfx_functionReference'))
            local fw = setup({
                GetPlayer = function(src) return tonumber(src) == 1 and player or nil end,
                AddMoney = qbx.AddMoney,
                RemoveMoney = qbx.RemoveMoney,
            })
            local ok, err = fw.money.add(1, 'cash', 50, 'test')
            assert.is_true(ok)
            assert.is_nil(err)
            assert.are.equal(300, money.cash)
            assert.are.same({ op = 'add', src = 1, account = 'cash', amount = 50, reason = 'test' }, calls[1])

            ok, err = fw.money.remove('1', 'bank', 100, 'buy')
            assert.is_true(ok)
            assert.is_nil(err)
            assert.are.equal(900, money.bank)
            assert.are.same({ op = 'remove', src = 1, account = 'bank', amount = 100, reason = 'buy' }, calls[2])
            assert.are.equal('number', type(calls[2].src))
        end)

        it('returns framework when the qbx_core money export answers false or nil', function()
            local player, money = makePlayer({ cash = 100 })
            local addCalls, removeCalls = 0, 0
            local fw = setup({
                GetPlayer = function() return player end,
                AddMoney = function()
                    addCalls = addCalls + 1
                    if addCalls == 1 then return false end
                end,
                RemoveMoney = function()
                    removeCalls = removeCalls + 1
                    if removeCalls == 1 then return false end
                end,
            })
            local warns = capture_warns()
            for _ = 1, 2 do
                local ok, err = fw.money.add(1, 'cash', 10, 'test')
                assert.is_false(ok)
                assert.are.equal('framework', err)
            end
            for _ = 1, 2 do
                local ok, err = fw.money.remove(1, 'cash', 10, 'test')
                assert.is_false(ok)
                assert.are.equal('framework', err)
            end
            assert.are.equal(2, addCalls)
            assert.are.equal(2, removeCalls)
            assert.are.equal(100, money.cash)
            assert.are.equal(0, #warns)
        end)

        it('returns framework with one warn when the qbx_core money export raises', function()
            local player = makePlayer({ cash = 100 })
            local addCalls, removeCalls = 0, 0
            local fw = setup({
                GetPlayer = function() return player end,
                AddMoney = function()
                    addCalls = addCalls + 1
                    error('qbx add boom')
                end,
                RemoveMoney = function()
                    removeCalls = removeCalls + 1
                    error('qbx remove boom')
                end,
            })
            local warns = capture_warns()

            local ok, err = fw.money.add(1, 'cash', 10, 'test')
            assert.is_false(ok)
            assert.are.equal('framework', err)
            assert.are.equal(1, addCalls)
            assert.are.equal(1, #warns)
            assert.are.equal('qbx_core AddMoney failed', warns[1].msg)
            assert.are.equal('1', warns[1].fields.src)
            assert.is_truthy(warns[1].fields.err:find('qbx add boom', 1, true))

            warns = capture_warns()
            ok, err = fw.money.remove(1, 'cash', 10, 'test')
            assert.is_false(ok)
            assert.are.equal('framework', err)
            assert.are.equal(1, removeCalls)
            assert.are.equal(1, #warns)
            assert.are.equal('qbx_core RemoveMoney failed', warns[1].msg)
            assert.are.equal('1', warns[1].fields.src)
            assert.is_truthy(warns[1].fields.err:find('qbx remove boom', 1, true))
        end)

        it('does not call RemoveMoney when the balance is too low', function()
            local player, money, _, qbx = makePlayer({ cash = 30 })
            local removeCalls = 0
            local fw = setup({
                GetPlayer = function() return player end,
                RemoveMoney = function(src, account, amount, reason)
                    removeCalls = removeCalls + 1
                    return qbx.RemoveMoney(src, account, amount, reason)
                end,
            })
            local ok, err = fw.money.remove(1, 'cash', 31, 'buy')
            assert.is_false(ok)
            assert.are.equal('insufficient', err)
            assert.are.equal(0, removeCalls)
            assert.are.equal(30, money.cash)

            ok, err = fw.money.remove(1, 'cash', 30, 'buy')
            assert.is_true(ok)
            assert.is_nil(err)
            assert.are.equal(1, removeCalls)
            assert.are.equal(0, money.cash)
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

    describe('ready', function()
        it('answers ready for a loaded Qbox player and never raises', function()
            local player = makePlayer()
            local fw = setup({
                GetPlayer = function(src) return tonumber(src) == 1 and player or nil end,
                started = { qbx_core = true, ox_inventory = true },
                ox = { GetInventory = function(src) return tonumber(src) == 1 and {} or nil end },
            })
            assert.is_true(fw.ready(1))
            assert.is_false(fw.ready(2)) -- no player
            assert.is_false(fw.ready('abc')) -- no numeric player, still no raise

            local fwNoOx = setup({
                GetPlayer = function(src) return tonumber(src) == 1 and player or nil end,
                started = { qbx_core = true },
            })
            assert.is_true(fwNoOx.ready(1))
        end)
    end)
end)

describe('aeterna_core fw qbx adapter: a player who left', function()
    local function load_left()
        local player, money, calls, qbx = makePlayer({ cash = 100, bank = 500 })
        local ox, state = makeInventory({ water = 1 })
        local counters = { add = 0, remove = 0 }
        local fw = setup({
            GetPlayer = function() return player end,
            AddMoney = function(...) counters.add = counters.add + 1 return qbx.AddMoney(...) end,
            RemoveMoney = function(...) counters.remove = counters.remove + 1 return qbx.RemoveMoney(...) end,
            ox = ox,
            started = { qbx_core = true, ox_inventory = true },
        })
        return fw, money, calls, state, counters
    end

    it('refuses writes after the drop and calls no framework or ox_inventory write', function()
        local fw, money, calls, state, counters = load_left()
        natives.remove_player(1)
        assert.is_false(fw.ready(1))
        assert.are.same({ false, 'no_player' }, { fw.money.add(1, 'cash', 5, 'test') })
        assert.are.same({ false, 'no_player' }, { fw.money.remove(1, 'cash', 5, 'test') })
        assert.are.same({ false, 'no_player' }, { fw.money.add(1, 'bank', 5, 'test') })
        assert.are.same({ false, 'no_player' }, { fw.money.remove(1, 'bank', 5, 'test') })
        assert.are.same({ false, 'no_player' }, { fw.item.add(1, 'water', 1) })
        assert.are.same({ false, 'no_player' }, { fw.item.remove(1, 'water', 1) })
        assert.are.same({ 100, 500 }, { money.cash, money.bank })
        assert.are.equal(0, #calls)
        assert.are.same({ 0, 0 }, { counters.add, counters.remove })
        assert.are.equal(1, state.counts.water)
        assert.are.equal(0, #state.adds)
        assert.are.equal(0, #state.removes)
    end)

    it('still allows writes inside playerDropped, then refuses them after remove_player', function()
        local fw, money, calls, state, counters = load_left()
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
        assert.are.same({ 105, 490, 1 }, { money.cash, money.bank, state.counts.water })
        local moneyCalls, adds, removes = #calls, #state.adds, #state.removes
        assert.are.same({ 2, 1, 1 }, { moneyCalls, adds, removes })
        natives.remove_player(1)
        assert.are.same({ false, 'no_player' }, { fw.money.add(1, 'cash', 5, 'quit') })
        assert.are.same({ false, 'no_player' }, { fw.money.remove(1, 'bank', 10, 'quit') })
        assert.are.same({ false, 'no_player' }, { fw.item.add(1, 'water', 1) })
        assert.are.same({ false, 'no_player' }, { fw.item.remove(1, 'water', 1) })
        assert.are.same({ moneyCalls, adds, removes }, { #calls, #state.adds, #state.removes })
        assert.are.same({ 105, 490, 1 }, { money.cash, money.bank, state.counts.water })
        assert.are.same({ 1, 1 }, { counters.add, counters.remove })
    end)

    it('still answers reads after the drop', function()
        local fw, money = load_left()
        natives.remove_player(1)
        local info = fw.player(1)
        assert.is_not_nil(info)
        assert.are.equal('QBC123', info.citizenid)
        assert.are.equal(100, fw.money.get(1, 'cash'))
        assert.are.equal(500, fw.money.get(1, 'bank'))
    end)

    it('treats a numeric string source as connected while the player is connected', function()
        local fw = load_left()
        assert.are.same({ true }, { fw.money.add('1', 'cash', 5) })
    end)
end)
