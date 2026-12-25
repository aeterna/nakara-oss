-- upstream_spec.lua -- the aeterna_core bridge against the real ESX and Qbox sources pinned in pins.json.
-- The GPL source is downloaded to tools/fw-upstream/.cache/ and read only here; it is never committed.

local natives = require('helpers.natives')
local resource = require('helpers.resource')

local HERE = debug.getinfo(1, 'S').source:match('^@(.*)/[^/]*$') or '.'
local CACHE = HERE .. '/../.cache'
local CORE = HERE .. '/../../../packages/core'
local FETCH = 'run node tools/fw-upstream/fetch.mjs'

-- `args` names the CreateExtendedPlayer signature of the tag; `split` lists the 1.16.4 class files.
local OLD = '[esx]/es_extended/server/classes/'
local NEW = '[core]/es_extended/server/classes/'
local SPLIT = { 'base', 'accounts', 'inventory', 'job', 'metadata', 'notifications', 'weapons' }
local ESX = {
    { tag = '1.3.0-final', dir = OLD, args = 'plain' },
    { tag = '1.4.2', dir = OLD, args = 'plain' },
    { tag = '1.9.4', dir = NEW, args = 'metadata' },
    { tag = '1.13.5', dir = NEW, args = 'ssn' },
    { tag = '1.15.2', dir = NEW, args = 'ssn' },
    { tag = '1.16.4', dir = NEW, args = 'ssn', split = SPLIT },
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

-- CfxLua has compound assignment; plain Lua does not. Rewrites whole-statement lines in memory only.
local function plain_lua(text)
    return (('\n' .. text):gsub('(\n[ \t]*)([%a_][%w_%.%[%]]*)[ \t]*([%+%-%*/])=[ \t]*([^\r\n]+)', '%1%2 = %2 %3 (%4)'))
        :sub(2)
end

local function load_upstream(path)
    local chunk = assert(load(plain_lua(read_file(require_cache(path))), '@' .. path))
    chunk()
end

local function noop() end

-- Only the globals the ESX player files read. No ESX player method is stubbed.
local function framework_env()
    natives.reset({ resource = 'aeterna_core', side = 'server', players = { [1] = 'Alice Doe' } })
    natives.stub('GetPlayerIdentifiers', function() return { 'license:abc' } end)
    natives.stub('ExecuteCommand', noop)
    natives.stub('GetPlayerPed', function() return 1 end)
    natives.stub('Player', function() return { state = { set = noop } } end)
    rawset(_G, 'AeternaCore', nil)
    rawset(_G, 'CreateExtendedPlayer', nil)
    rawset(_G, 'Config', {
        MaxWeight = 100000,
        Multichar = true,
        Identifier = 'license',
        DefaultJobDuty = true,
        Accounts = { money = { label = 'Cash', round = true }, bank = { label = 'Bank', round = true } },
        StartingAccountMoney = {},
    })
    rawset(_G, 'Core', {
        IsPlayerAdmin = function() return false end,
        PlayerFunctionOverrides = {},
        PlayerClass = {},
    })
    rawset(_G, 'ESX', {
        Items = { water = { label = 'Water', weight = 1, canRemove = true } },
        Jobs = {},
        Players = {},
        Math = { Round = function(value) return math.floor(value + 0.5) end },
    })
end

local function build_player(args)
    local accounts = {
        { name = 'money', money = 100, label = 'Cash', round = true, index = 1 },
        { name = 'bank', money = 500, label = 'Bank', round = true, index = 2 },
    }
    local inventory = {
        { name = 'water', count = 1, label = 'Water', weight = 1, usable = false, rare = false, canRemove = true },
    }
    local job = {
        name = 'police', label = 'Police', grade = 2, grade_name = 'sergeant', grade_label = 'Sergeant',
        grade_salary = 0, skin_male = {}, skin_female = {},
    }
    local coords = { x = 0.0, y = 0.0, z = 0.0, heading = 0.0 }
    local new = assert(rawget(_G, 'CreateExtendedPlayer'), 'player.lua did not define CreateExtendedPlayer')
    if args == 'ssn' then
        return new(1, 'char1:abc', '000-00-0000', 'user', accounts, inventory, 1, job, {}, 'Alice Doe', coords, {})
    end
    local metadata = args == 'metadata' and {} or nil
    return new(1, 'char1:abc', 'user', accounts, inventory, 1, job, {}, 'Alice Doe', coords, metadata)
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

local function new_player(version)
    framework_env()
    local root = cache_path('esx', version.tag, version.dir)
    for _, name in ipairs(version.split or {}) do
        load_upstream(root .. 'player/' .. name .. '.lua')
    end
    load_upstream(root .. 'player.lua')
    local player = build_player(version.args)
    local complete, missing = own_methods(player)
    assert(complete, ('player has no own %s method; a FiveM export drops metatable methods'):format(tostring(missing)))
    return player
end

local function setup(version)
    local player = new_player(version)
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
    assert.is_truthy(list[1] == 'source' or list[1] == 'identifier', ('%s parameter 1 is %s'):format(name, list[1]))
    assert.is_truthy(list[2] == 'moneyType' or list[2] == 'type', ('%s second parameter is %s'):format(name, list[2]))
    assert.are.equal('amount', list[3])
    assert.are.equal('reason', list[4])
end

describe('aeterna_core bridge against real upstream source', function()
    for _, version in ipairs(ESX) do
        it(('ESX %s: reads, adds and removes money through the export'):format(version.tag), function()
            local fw = setup(version)
            local info = fw.player(1)
            assert.are.equal('char1:abc', info.citizenid)
            assert.are.equal('Alice Doe', info.name)
            assert.are.equal('police', info.job.name)
            assert.are.equal(2, info.job.grade)

            assert.are.equal(100, fw.money.get(1, 'cash'))
            assert.are.same({ true }, { fw.money.add(1, 'cash', 50, 'test') })
            assert.are.equal(150, fw.money.get(1, 'cash'))
            assert.are.same({ true }, { fw.money.remove(1, 'cash', 30, 'test') })
            assert.are.equal(120, fw.money.get(1, 'cash'))
            assert.are.same({ false, 'insufficient' }, { fw.money.remove(1, 'cash', 9999) })
            assert.are.equal(120, fw.money.get(1, 'cash'))
            assert.are.equal(500, fw.money.get(1, 'bank'))

            assert.are.equal(1, fw.item.count(1, 'water'))
            assert.are.same({ true }, { fw.item.add(1, 'water', 2) })
            assert.are.equal(3, fw.item.count(1, 'water'))
            assert.are.same({ true }, { fw.item.remove(1, 'water', 1) })
            assert.are.equal(2, fw.item.count(1, 'water'))
        end)

        it(('ESX %s: refuses writes for a dropped player and keeps the player untouched'):format(version.tag), function()
            local fw, player = setup(version)
            natives.remove_player(1)
            natives.stub('GetPlayerIdentifiers', function() return {} end)
            local bank = player.getAccount('bank').money
            local water = player.getInventoryItem('water').count
            assert.are.same({ false, 'no_player' }, { fw.money.add(1, 'bank', 50, 'test') })
            assert.are.same({ false, 'no_player' }, { fw.money.remove(1, 'bank', 30, 'test') })
            assert.are.same({ false, 'no_player' }, { fw.item.add(1, 'water', 1) })
            assert.are.same({ false, 'no_player' }, { fw.item.remove(1, 'water', 1) })
            assert.are.equal(bank, player.getAccount('bank').money)
            assert.are.equal(water, player.getInventoryItem('water').count)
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
