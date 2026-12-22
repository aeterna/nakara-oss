-- server_store_spec.lua -- aeterna_firsthour server storage and reward helpers
-- (docs/specs/aeterna_firsthour.md § Progress, § Reward, § Storage).

local natives = require('helpers.natives')

local HERE = debug.getinfo(1, 'S').source:match('^@(.*)/[^/]*$') or '.'
local DIR = HERE .. '/..'

-- Small nested JSON codec for the specs; CI's busted may not ship dkjson. Values here are simple
-- records, arrays and names, so this covers the shapes store.lua writes and reads.
local function encodeValue(value)
    local kind = type(value)
    if kind == 'nil' then return 'null' end
    if kind == 'boolean' then return tostring(value) end
    if kind == 'number' then
        if value ~= value or value == math.huge or value == -math.huge then return 'null' end
        if value == math.floor(value) then return ('%d'):format(value) end
        return ('%.14g'):format(value)
    end
    if kind == 'string' then
        local escaped = value:gsub('[%c"\\]', function(c)
            local map = { ['"'] = '\\"', ['\\'] = '\\\\', ['\n'] = '\\n', ['\r'] = '\\r', ['\t'] = '\\t' }
            return map[c] or ('\\u%04x'):format(c:byte())
        end)
        return '"' .. escaped .. '"'
    end
    assert(kind == 'table', 'json: cannot encode ' .. kind)
    local n = #value
    local array = true
    for k in pairs(value) do
        if type(k) ~= 'number' or k < 1 or k > n or k ~= math.floor(k) then
            array = false
            break
        end
    end
    local parts = {}
    if array then
        for i = 1, n do parts[i] = encodeValue(value[i]) end
        return '[' .. table.concat(parts, ',') .. ']'
    end
    local keys = {}
    for k in pairs(value) do keys[#keys + 1] = k end
    table.sort(keys, function(a, b) return tostring(a) < tostring(b) end)
    for _, k in ipairs(keys) do
        parts[#parts + 1] = encodeValue(tostring(k)) .. ':' .. encodeValue(value[k])
    end
    return '{' .. table.concat(parts, ',') .. '}'
end

local function decodeValue(text)
    local pos = 1
    local function ws() pos = text:find('[^%s]', pos) or #text + 1 end
    local function str()
        local out = {}
        if text:sub(pos, pos) ~= '"' then error('json: string expected at ' .. pos) end
        pos = pos + 1
        while true do
            local c = text:sub(pos, pos)
            if c == '' then error('json: unterminated string') end
            if c == '"' then pos = pos + 1 return table.concat(out) end
            if c == '\\' then
                local e = text:sub(pos + 1, pos + 1)
                if e == 'u' then
                    out[#out + 1] = utf8.char(tonumber(text:sub(pos + 2, pos + 5), 16))
                    pos = pos + 6
                else
                    out[#out + 1] = ({ n = '\n', t = '\t', r = '\r', b = '\b', f = '\f' })[e] or e
                    pos = pos + 2
                end
            else
                out[#out + 1] = c
                pos = pos + 1
            end
        end
    end
    local value
    function value()
        ws()
        local c = text:sub(pos, pos)
        if c == '{' then
            local t = {}
            pos = pos + 1
            ws()
            if text:sub(pos, pos) == '}' then pos = pos + 1 return t end
            while true do
                ws()
                local k = str()
                ws()
                pos = pos + 1 -- ':'
                t[k] = value()
                ws()
                local sep = text:sub(pos, pos)
                pos = pos + 1
                if sep == '}' then return t end
            end
        elseif c == '[' then
            local t, i = {}, 0
            pos = pos + 1
            ws()
            if text:sub(pos, pos) == ']' then pos = pos + 1 return t end
            while true do
                i = i + 1
                t[i] = value()
                ws()
                local sep = text:sub(pos, pos)
                pos = pos + 1
                if sep == ']' then return t end
            end
        elseif c == '"' then
            return str()
        elseif text:sub(pos, pos + 3) == 'true' then pos = pos + 4 return true
        elseif text:sub(pos, pos + 4) == 'false' then pos = pos + 5 return false
        elseif text:sub(pos, pos + 3) == 'null' then pos = pos + 4 return nil
        end
        local num = text:match('^-?%d+%.?%d*[eE]?[-+]?%d*', pos)
        if not num then error('json: bad value at ' .. pos) end
        pos = pos + #num
        return math.tointeger(tonumber(num)) or tonumber(num)
    end
    return value()
end

local jsonFake = {
    encode = function(value) return encodeValue(value) end,
    decode = function(text)
        if type(text) ~= 'string' then error('json: string expected') end
        return decodeValue(text)
    end,
}

local function fakeKv()
    local data, gets, sets, dels = {}, {}, {}, {}
    return {
        data = data,
        gets = gets,
        sets = sets,
        dels = dels,
        get = function(key)
            gets[#gets + 1] = key
            return data[key]
        end,
        set = function(key, value)
            sets[#sets + 1] = { key, value }
            data[key] = tostring(value)
        end,
        del = function(key)
            dels[#dels + 1] = key
            data[key] = nil
        end,
    }
end

describe('aeterna_firsthour server storage', function()
    local warns, infos, kv

    local function stubCore(player)
        -- server/store.lua and server/reward.lua read the real _G, so the stub must live there too.
        _G.AeternaCore = {
            fw = {
                ready = function() return true end,
                player = player or function() return nil end,
                money = { add = function() return true end },
                item = { add = function() return true end },
            },
            log = {
                warn = function(msg, fields) warns[#warns + 1] = { msg = msg, fields = fields } end,
                info = function(msg, fields) infos[#infos + 1] = { msg = msg, fields = fields } end,
            },
        }
        natives.track_global('AeternaCore')
        return _G.AeternaCore
    end

    before_each(function()
        natives.reset({ resource = 'aeterna_firsthour', side = 'server', json = jsonFake })
        warns, infos, kv = {}, {}, fakeKv()
        natives.stub('GetPlayerIdentifierByType', function() return nil end)
        stubCore()
        assert(loadfile(DIR .. '/shared/logic/progress.lua'))()
        assert(loadfile(DIR .. '/server/store.lua'))()
        assert(loadfile(DIR .. '/server/reward.lua'))()
        FirsthourStore.useKv(kv)
    end)

    describe('who()', function()
        it('uses the citizen id, then the license, then nil', function()
            _G.AeternaCore.fw.player = function() return { citizenid = 'ABC123' } end
            natives.stub('GetPlayerIdentifierByType', function() return 'license:xyz' end)
            assert.are.equal('cid:ABC123', FirsthourStore.who(1))

            _G.AeternaCore.fw.player = function() return nil end
            assert.are.equal('lic:license:xyz', FirsthourStore.who(1))

            _G.AeternaCore.fw.player = function() error('framework down') end
            assert.are.equal('lic:license:xyz', FirsthourStore.who(1))

            _G.AeternaCore.fw.player = function() return { citizenid = '' } end
            natives.stub('GetPlayerIdentifierByType', function() return nil end)
            assert.is_nil(FirsthourStore.who(1))
        end)
    end)

    describe('adopt()', function()
        it('adopts the license record for the first character only', function()
            natives.stub('GetPlayerIdentifierByType', function() return 'license:xyz' end)
            _G.AeternaCore.fw.player = function() return { citizenid = 'ABC123' } end
            local record = FirsthourProgress.create(100, { { id = 's1' } })
            record.state = 'existing'
            assert.is_true(FirsthourStore.save('lic:license:xyz', record))
            local licKey = FirsthourStore.PROGRESS .. 'lic:license:xyz'
            local cidKey = FirsthourStore.PROGRESS .. 'cid:ABC123'

            local adopted = FirsthourStore.adopt(1, 'cid:ABC123')
            assert.are.same(record, adopted)
            assert.are.same(record, FirsthourStore.load('cid:ABC123'))
            assert.are.equal('existing', FirsthourStore.load('cid:ABC123').state)
            assert.is_string(kv.data[cidKey])
            assert.is_nil(kv.data[licKey])

            local setsBefore, delsBefore = #kv.sets, #kv.dels
            assert.is_nil(FirsthourStore.adopt(2, 'cid:OTHER'))
            assert.is_nil(FirsthourStore.load('cid:OTHER'))
            assert.are.equal(setsBefore, #kv.sets)
            assert.are.equal(delsBefore, #kv.dels)
        end)
    end)

    describe('progress records', function()
        it('saves, loads and deletes a record under the character key', function()
            local record = FirsthourProgress.create(100, { { id = 's1' } })
            record.state = 'done'
            record.done = { 's1' }
            record.rewarded.s1 = 'given'

            assert.is_true(FirsthourStore.save('cid:ABC123', record))
            local key = FirsthourStore.PROGRESS .. 'cid:ABC123'
            assert.is_string(kv.data[key])
            assert.are.same(record, FirsthourStore.load('cid:ABC123'))

            assert.is_true(FirsthourStore.delete('cid:ABC123'))
            assert.is_nil(kv.data[key])
            assert.is_nil(FirsthourStore.load('cid:ABC123'))
        end)

        it('returns nil with one warn for bad JSON', function()
            local key = FirsthourStore.PROGRESS .. 'cid:ABC123'
            kv.data[key] = '{ not json '
            assert.is_nil(FirsthourStore.load('cid:ABC123'))
            assert.are.equal(1, #warns)
        end)

        it('writes the install time once and keeps it', function()
            local first, wrote = FirsthourStore.installedAt(500)
            assert.are.equal(500, first)
            assert.is_true(wrote)

            local second, wroteAgain = FirsthourStore.installedAt(900)
            assert.are.equal(500, second)
            assert.is_false(wroteAgain)
            assert.are.equal('500', kv.data[FirsthourStore.INSTALLED])

            local writes = 0
            for _, entry in ipairs(kv.sets) do
                if entry[1] == FirsthourStore.INSTALLED then writes = writes + 1 end
            end
            assert.are.equal(1, writes)
        end)
    end)

    describe('rewards', function()
        local function freshRecord()
            return FirsthourProgress.create(100, { { id = 's1' } })
        end

        it('gives once and saves giving before the bridge call', function()
            local record = freshRecord()
            local order, during = {}, nil
            local saveCalls = 0
            local function save(who, stored)
                saveCalls = saveCalls + 1
                order[#order + 1] = 'save'
                kv.data[FirsthourStore.PROGRESS .. who] = jsonFake.encode(stored)
            end

            local moneyCalls, itemCalls = {}, {}
            _G.AeternaCore.fw.money.add = function(src, account, amount, reason)
                order[#order + 1] = 'money'
                during = record.rewarded.s1
                moneyCalls[#moneyCalls + 1] = { src, account, amount, reason }
                return true
            end
            _G.AeternaCore.fw.item.add = function(src, name, count)
                order[#order + 1] = 'item'
                itemCalls[#itemCalls + 1] = { src, name, count }
                return true
            end

            local reward = {
                money = { account = 'cash', amount = 500 },
                items = { { name = 'water', count = 2 }, { name = 'bread', count = 1 } },
            }
            local status = FirsthourReward.give(7, 'cid:ABC123', record, 's1', reward, save)
            assert.are.equal('given', status)
            assert.are.same({ 'save', 'money', 'item', 'item', 'save' }, order)
            assert.are.equal('giving', during)
            assert.are.equal(2, saveCalls)
            assert.are.same({ 7, 'cash', 500, 'aeterna_firsthour:s1' }, moneyCalls[1])
            assert.are.same({ 7, 'water', 2 }, itemCalls[1])
            assert.are.same({ 7, 'bread', 1 }, itemCalls[2])
            assert.are.equal('given', record.rewarded.s1)

            status = FirsthourReward.give(7, 'cid:ABC123', record, 's1', reward, save)
            assert.are.equal('given', status)
            assert.are.equal(1, #moneyCalls)
            assert.are.equal(2, #itemCalls)
            assert.are.equal(2, saveCalls)
        end)

        it('recovers a stored giving as failed:unknown with one warn and no bridge call', function()
            local record = freshRecord()
            record.rewarded.s1 = 'giving'
            local bridgeCalls = 0
            _G.AeternaCore.fw.money.add = function() bridgeCalls = bridgeCalls + 1 return true end
            _G.AeternaCore.fw.item.add = function() bridgeCalls = bridgeCalls + 1 return true end

            local status = FirsthourReward.give(7, 'cid:ABC123', record, 's1',
                { money = { account = 'cash', amount = 1 } }, function() end)
            assert.are.equal('failed:unknown', status)
            assert.are.equal(0, bridgeCalls)
            assert.are.equal(1, #warns)
            assert.are.equal('failed:unknown', record.rewarded.s1)
        end)

        it('stores the first bridge error as failed:<err> and tries every bridge call', function()
            local record = freshRecord()
            local itemCalls, moneyCalls = 0, 0
            _G.AeternaCore.fw.money.add = function()
                moneyCalls = moneyCalls + 1
                return false, 'unsupported'
            end
            _G.AeternaCore.fw.item.add = function()
                itemCalls = itemCalls + 1
                error('item boom')
            end

            local reward = { money = { account = 'cash', amount = 5 }, items = { { name = 'water', count = 1 } } }
            local status = FirsthourReward.give(7, 'cid:ABC123', record, 's1', reward, function() end)
            assert.are.equal('failed:unsupported', status)
            assert.are.equal(1, moneyCalls)
            assert.are.equal(1, itemCalls)
            assert.are.equal('failed:unsupported', record.rewarded.s1)
        end)

        it('does nothing for a nil or empty reward', function()
            local record = freshRecord()
            local saveCalls, bridgeCalls = 0, 0
            local function save() saveCalls = saveCalls + 1 end
            _G.AeternaCore.fw.money.add = function() bridgeCalls = bridgeCalls + 1 return true end
            _G.AeternaCore.fw.item.add = function() bridgeCalls = bridgeCalls + 1 return true end

            assert.is_nil(FirsthourReward.give(7, 'cid:ABC123', record, 's1', nil, save))
            assert.is_nil(FirsthourReward.give(7, 'cid:ABC123', record, 's1', { items = {} }, save))
            assert.are.equal(0, saveCalls)
            assert.are.equal(0, bridgeCalls)
            assert.are.same({}, record.rewarded)
        end)

        it('does not repair on a running core without fw_ready', function()
            local record = freshRecord()
            record.rewardRev = nil
            record.rewarded.s1 = 'failed:framework'
            local saveCalls, moneyCalls = 0, 0
            local function save() saveCalls = saveCalls + 1 end
            _G.AeternaCore.fw.money.add = function() moneyCalls = moneyCalls + 1 return true end
            _G.AeternaCore.fw.ready = function() error('no fw_ready export') end

            assert.is_nil(FirsthourReward.repair(7, 'cid:ABC123', record, 's1',
                { money = { account = 'cash', amount = 500 } }, save))
            assert.are.equal(0, saveCalls)
            assert.are.equal(0, moneyCalls)
            assert.are.equal('failed:framework', record.rewarded.s1)
            assert.is_nil(record.rewardRev)

            _G.AeternaCore.fw.ready = function() return true end
            local status = FirsthourReward.repair(7, 'cid:ABC123', record, 's1',
                { money = { account = 'cash', amount = 500 } }, save)
            assert.are.equal('given', status)
            assert.are.equal(1, moneyCalls)
            assert.are.equal(2, record.rewardRev.s1)
            assert.are.equal('given', record.rewarded.s1)
        end)

        it('repairs a reward that failed on an old core after core is updated', function()
            local record = freshRecord()
            _G.AeternaCore.fw.ready = function() error('no fw_ready export') end
            local moneyCalls = 0
            _G.AeternaCore.fw.money.add = function()
                moneyCalls = moneyCalls + 1
                return false, 'framework'
            end
            local reward = { money = { account = 'cash', amount = 500 } }
            local status = FirsthourReward.give(7, 'cid:ABC123', record, 's1', reward, function() end)
            assert.are.equal('failed:framework', status)
            assert.is_nil(record.rewardRev.s1)
            assert.are.equal(1, moneyCalls)

            _G.AeternaCore.fw.ready = function() return true end
            _G.AeternaCore.fw.money.add = function()
                moneyCalls = moneyCalls + 1
                return true
            end
            local repaired = FirsthourReward.repair(7, 'cid:ABC123', record, 's1', reward, function() end)
            assert.are.equal('given', repaired)
            assert.are.equal(2, moneyCalls)
            assert.are.equal(2, record.rewardRev.s1)
            assert.are.equal('given', record.rewarded.s1)
        end)

        it('never pays twice when a reward was given while the player was not ready', function()
            local record = freshRecord()
            local moneyCalls = 0
            -- A fixed core that is not ready yet still reports readiness, so the reward keeps revision 2.
            _G.AeternaCore.fw.ready = function() return false end
            _G.AeternaCore.fw.money.add = function()
                moneyCalls = moneyCalls + 1
                return true
            end
            _G.AeternaCore.fw.item.add = function() return false, 'framework' end
            local reward = {
                money = { account = 'bank', amount = 500 },
                items = { { name = 'water', count = 1 } },
            }

            local status = FirsthourReward.give(7, 'cid:ABC123', record, 's1', reward, function() end)
            assert.are.equal('failed:framework', status)
            assert.are.equal(2, record.rewardRev.s1)
            assert.are.equal(1, moneyCalls)

            -- The money was already paid; a later repair on the ready core must leave it alone.
            _G.AeternaCore.fw.ready = function() return true end
            assert.is_nil(FirsthourReward.repair(7, 'cid:ABC123', record, 's1', reward, function() end))
            assert.are.equal(1, moneyCalls)
            assert.are.equal('failed:framework', record.rewarded.s1)
        end)

        it('pays only the money part when it repairs and never the items', function()
            local record = freshRecord()
            record.rewardRev = nil
            record.rewarded.s1 = 'failed:framework'
            local order, moneyCalls, itemCalls = {}, {}, {}
            local function save(who, stored)
                order[#order + 1] = 'save'
                kv.data[FirsthourStore.PROGRESS .. who] = jsonFake.encode(stored)
            end
            _G.AeternaCore.fw.money.add = function(src, account, amount, reason)
                order[#order + 1] = 'money'
                moneyCalls[#moneyCalls + 1] = { src, account, amount, reason }
                return true
            end
            _G.AeternaCore.fw.item.add = function(...)
                order[#order + 1] = 'item'
                itemCalls[#itemCalls + 1] = { ... }
                return true
            end
            local reward = {
                money = { account = 'cash', amount = 500 },
                items = { { name = 'water', count = 2 } },
            }

            local status = FirsthourReward.repair(7, 'cid:ABC123', record, 's1', reward, save)
            assert.are.equal('given', status)
            assert.are.same({ 'save', 'money', 'save' }, order)
            assert.are.equal(1, #moneyCalls)
            assert.are.same({ 7, 'cash', 500, 'aeterna_firsthour:s1' }, moneyCalls[1])
            assert.are.equal(0, #itemCalls)
            assert.are.equal('given', record.rewarded.s1)
            assert.are.equal(2, record.rewardRev.s1)
            assert.are.equal(1, #infos)
            assert.are.equal('cid:ABC123', infos[1].fields.who)

            assert.is_nil(FirsthourReward.repair(7, 'cid:ABC123', record, 's1', reward, save))
            assert.are.equal(1, #moneyCalls)
            assert.are.equal(0, #itemCalls)
            assert.are.equal(1, #infos)

            local noMoney = freshRecord()
            noMoney.rewarded.s1 = 'failed:framework'
            assert.is_nil(FirsthourReward.repair(7, 'cid:ABC123', noMoney, 's1',
                { items = { { name = 'water', count = 1 } } }, save))
            assert.are.equal('failed:framework', noMoney.rewarded.s1)
            assert.are.equal(0, #itemCalls)
        end)

        it('leaves a crash during repair unpaid on the next load', function()
            local record = freshRecord()
            record.rewarded.s1 = 'failed:framework'
            assert.is_true(FirsthourProgress.beginRepair(record, 's1'))
            assert.is_true(FirsthourStore.save('cid:ABC123', record))

            -- The process stops here, before endReward and the second save.
            local loaded = FirsthourStore.load('cid:ABC123')
            local moneyCalls = 0
            _G.AeternaCore.fw.money.add = function()
                moneyCalls = moneyCalls + 1
                return true
            end
            local status = FirsthourReward.repair(7, 'cid:ABC123', loaded, 's1',
                { money = { account = 'cash', amount = 500 } }, function() end)
            assert.is_nil(status)
            assert.are.equal(0, moneyCalls)
            assert.are.equal('giving', loaded.rewarded.s1)
            assert.are.equal(2, loaded.rewardRev.s1)
        end)
    end)
end)
