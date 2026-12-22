-- upstream_spec.lua -- the aeterna_core bridge against the real ESX and Qbox sources pinned in pins.json.
-- The GPL source is downloaded to tools/fw-upstream/.cache/ and read only here; it is never committed.

local natives = require('helpers.natives')
local resource = require('helpers.resource')

local unpack = table.unpack or unpack -- luacheck: ignore 143
local HERE = debug.getinfo(1, 'S').source:match('^@(.*)/[^/]*$') or '.'
local CACHE = HERE .. '/../.cache'
local CORE = HERE .. '/../../../packages/core'
local FETCH = 'run node tools/fw-upstream/fetch.mjs'

local ESX = {
    { tag = '1.3.0-final', files = { '[esx]/es_extended/server/classes/player.lua' } },
    { tag = '1.4.2', files = { '[esx]/es_extended/server/classes/player.lua' } },
    { tag = '1.9.4', files = { '[core]/es_extended/server/classes/player.lua' } },
    { tag = '1.13.5', files = { '[core]/es_extended/server/classes/player.lua' } },
    { tag = '1.15.2', files = { '[core]/es_extended/server/classes/player.lua' } },
    {
        tag = '1.16.4',
        files = {
            '[core]/es_extended/server/classes/player.lua',
            '[core]/es_extended/server/classes/player/base.lua',
        },
    },
}

local QBX = {
    { tag = 'v1.23.0', path = 'server/player.lua' },
    { tag = 'v1.24.1', path = 'server/player.lua' },
}

local METHODS = {
    'getAccount', 'addAccountMoney', 'removeAccountMoney',
    'getInventoryItem', 'addInventoryItem', 'removeInventoryItem',
    'getName', 'getJob',
}

local function cache_path(framework, tag, path)
    return CACHE .. '/' .. framework .. '/' .. tag .. '/' .. path
end

local function require_cache(path)
    local file = io.open(path, 'rb')
    if not file then
        error(('missing upstream cache: %s\n%s'):format(path, FETCH), 0)
    end
    file:close()
    return path
end

local function read_file(path)
    local file = assert(io.open(path, 'rb'))
    local body = file:read('*a')
    file:close()
    return body
end

-- Deep-copies a value the way a FiveM export does: functions become callable funcref tables whose __index
-- raises, and results are exported again. This is the same wrapper packages/core/spec/fw_esx_spec.lua uses.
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

-- The ESX player class is not a module in the resource: loadfile it with a require shim that resolves its
-- sibling files from the same cached tag.
local function load_class(path)
    local root = path:match('^(.*)/server/classes/') or path:match('^(.*)/[^/]*$') or '.'
    local saved = rawget(_G, 'require')
    local loaded = {}
    rawset(_G, 'require', function(name)
        local key = tostring(name)
        if loaded[key] ~= nil then return loaded[key] end
        local rel = key:gsub('^@', ''):gsub('%.', '/'):gsub('^[^/]+/', '')
        for _, candidate in ipairs({ root .. '/' .. rel .. '.lua', root .. '/' .. key:gsub('%.', '/') .. '.lua' }) do
            local chunk = loadfile(candidate)
            if chunk then
                local value = chunk()
                loaded[key] = value
                return value
            end
        end
        if saved then return saved(name) end
        error('module not found: ' .. key, 2)
    end)
    local chunk, err = loadfile(path)
    if not chunk then
        rawset(_G, 'require', saved)
        error(('cannot load %s: %s'):format(path, err), 0)
    end
    local ok, value = pcall(chunk)
    rawset(_G, 'require', saved)
    if not ok then error(('cannot run %s: %s'):format(path, value), 0) end
    if type(value) == 'table' then return value end
    if type(value) == 'function' then return { new = value } end
    local global = rawget(_G, 'xPlayer')
    if type(global) == 'table' then return global end
    local esx = rawget(_G, 'ESX')
    if type(esx) == 'table' and type(esx.Player) == 'table' then return esx.Player end
    error(('no player class returned by %s'):format(path), 0)
end

local function framework_env()
    natives.reset({ resource = 'aeterna_core', side = 'server', players = { [1] = 'Alice Doe' } })
    rawset(_G, 'AeternaCore', nil)
    rawset(_G, 'xPlayer', nil)
    rawset(_G, 'Config', { MaxWeight = 100000 })
    rawset(_G, 'ESX', {
        Items = {
            water = { label = 'Water', weight = 0, limit = 10, canRemove = true },
        },
        Jobs = {
            unemployed = {
                name = 'unemployed', label = 'Unemployed', grade = 0,
                grade_name = 'recruit', grade_label = 'Unemployed',
            },
        },
        Players = {},
    })
    _G.ESX.GetJobs = function() return _G.ESX.Jobs end
end

local function build_player(Player, money, inventory)
    local new = Player.new
    if type(new) ~= 'function' and type(Player) == 'function' then new = Player end
    if type(new) ~= 'function' then error('player class has no new()', 0) end

    local args = {
        1,
        'char1:abc',
        'user',
        {
            money = { name = 'money', label = 'Cash', money = money.cash },
            bank = { name = 'bank', label = 'Bank', money = money.bank },
        },
        inventory,
        0,
        'Alice Doe',
        {
            name = 'police', label = 'Police', grade = 2,
            grade_name = 'Sergeant', grade_label = 'Sergeant',
            onDuty = true, onduty = true,
        },
    }

    local errors = {}
    for _, colon in ipairs({ true, false }) do
        local called, player
        if colon then
            called, player = pcall(new, Player, unpack(args))
        else
            called, player = pcall(new, unpack(args))
        end
        if called and type(player) == 'table' then
            local ok, account = pcall(player.getAccount, 'money')
            if ok and type(account) == 'table' and account.money == money.cash then return player end
            errors[#errors + 1] = 'constructor returned a player with no readable cash account'
        else
            errors[#errors + 1] = tostring(player)
        end
    end
    error('player constructor failed: ' .. table.concat(errors, ' | '), 0)
end

local function own_methods(player)
    for _, name in ipairs(METHODS) do
        local value = rawget(player, name)
        local callable = type(value) == 'function'
            or (type(value) == 'table' and getmetatable(value) and getmetatable(value).__call)
        if not callable then return false, name end
    end
    return true
end

local function new_player(tag, files)
    local errors, present = {}, {}
    for _, path in ipairs(files) do
        local file = io.open(cache_path('esx', tag, path), 'rb')
        if file then
            file:close()
            present[#present + 1] = path
        end
    end
    if #present == 0 then require_cache(cache_path('esx', tag, files[1])) end
    for _, path in ipairs(present) do
        framework_env()
        local ok, player = pcall(function()
            local Player = load_class(require_cache(cache_path('esx', tag, path)))
            local built = build_player(Player, { cash = 100, bank = 500 }, {
                water = { count = 1, name = 'water', label = 'Water', weight = 0, limit = 10, canRemove = true },
            })
            local complete, missing = own_methods(built)
            if not complete then error(('player has no own %s method; a FiveM export drops metatable methods'):format(missing), 0) end
            return built
        end)
        if ok then return player end
        errors[#errors + 1] = path .. ': ' .. tostring(player)
    end
    error('cannot build a real ESX player:\n  ' .. table.concat(errors, '\n  '), 0)
end

local function setup(version)
    local player = new_player(version.tag, version.files)
    local players = { [1] = player }
    local shared = as_export({
        GetPlayerFromId = function(src) return players[tonumber(src) or src] end,
    })
    natives.spy('RegisterCommand')
    natives.stub('GetResourceState', function(name) return name == 'es_extended' and 'started' or 'missing' end)
    natives.stub_export('es_extended', 'getSharedObject', function() return shared end)
    resource.load_resource(CORE, 'server')
    return AeternaCore.fw, player
end

local function export_params(source, name)
    local init = source:find("exports%s*%(%s*['\"]" .. name .. "['\"]")
    assert(init, ('%s export not found in the qbx_core source'):format(name))
    local tail = source:sub(init, math.min(#source, init + 800))
    local inline = tail:match("exports%s*%(%s*['\"]" .. name .. "['\"]%s*,%s*function%s*%(([^)]*)%)")
    if inline then return inline end
    local ref = tail:match("exports%s*%(%s*['\"]" .. name .. "['\"]%s*,%s*([%w_%.]+)%s*%)")
    assert(ref, ('%s export has no function to inspect'):format(name))
    local escaped = ref:gsub('([%^%$%(%)%%%.%[%]%*%+%-%?])', '%%%1')
    local params = source:match('function%s+' .. escaped .. '%s*%(([^)]*)%)')
    assert(params, ('%s function definition not found for %s'):format(name, ref))
    return params
end

local function assert_export_params(name, params)
    local list = {}
    for item in params:gmatch('[^,]+') do
        list[#list + 1] = item:match('^%s*(.-)%s*$')
    end
    assert.are.equal(4, #list, ('%s must take source, type, amount and reason (got %s)'):format(name, params))
    assert.are.equal('source', list[1])
    assert.is_truthy(list[2] == 'moneyType' or list[2] == 'type', ('%s second parameter is %s'):format(name, list[2]))
    assert.are.equal('amount', list[3])
    assert.are.equal('reason', list[4])
end

describe('aeterna_core bridge against real upstream source', function()
    for _, version in ipairs(ESX) do
        it(('ESX %s: reads, adds and removes money through the export'):format(version.tag), function()
            local fw = setup(version)
            assert.are.equal(100, fw.money.get(1, 'cash'))
            assert.are.equal(500, fw.money.get(1, 'bank'))

            assert.are.same({ true }, { fw.money.add(1, 'cash', 25, 'test') })
            assert.are.equal(125, fw.money.get(1, 'cash'))
            assert.are.same({ true }, { fw.money.remove(1, 'bank', 100, 'test') })
            assert.are.equal(400, fw.money.get(1, 'bank'))

            assert.are.same({ false, 'insufficient' }, { fw.money.remove(1, 'cash', 1000) })
            assert.are.equal(125, fw.money.get(1, 'cash'))

            local info = fw.player(1)
            assert.are.equal(1, info.src)
            assert.are.equal('char1:abc', info.citizenid)
            assert.are.equal('Alice Doe', info.name)
            assert.are.equal('police', info.job.name)
            assert.are.equal(2, info.job.grade)

            assert.are.equal(1, fw.item.count(1, 'water'))
            assert.are.same({ true }, { fw.item.add(1, 'water', 2) })
            assert.are.equal(3, fw.item.count(1, 'water'))
            assert.are.same({ false, 'insufficient' }, { fw.item.remove(1, 'water', 4) })
            assert.are.same({ true }, { fw.item.remove(1, 'water', 3) })
            assert.are.equal(0, fw.item.count(1, 'water'))
        end)
    end

    for _, version in ipairs(QBX) do
        it(('qbx_core %s: exports AddMoney and RemoveMoney with source, type, amount, reason'):format(version.tag), function()
            local source = read_file(require_cache(cache_path('qbx', version.tag, version.path)))
            for _, name in ipairs({ 'AddMoney', 'RemoveMoney' }) do
                assert_export_params(name, export_params(source, name))
            end
        end)
    end

    it('a missing cache fails and says how to fetch it', function()
        local ok, err = pcall(require_cache, cache_path('esx', '0.0.0-missing', 'player.lua'))
        assert.is_false(ok)
        assert.is_truthy(tostring(err):find(FETCH, 1, true))
    end)
end)
