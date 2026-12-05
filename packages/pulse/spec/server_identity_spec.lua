-- server_identity_spec.lua -- aeterna_pulse salt and salted license hash under the devkit harness
-- (docs/specs/aeterna_pulse.md § Identity and hashing, § Tests 1 and 2).

local natives = require('helpers.natives')

local HERE = debug.getinfo(1, 'S').source:match('^@(.*)/[^/]*$') or '.'
local DIR = HERE .. '/..'
local IDENTITY = DIR .. '/server/identity.lua'

local SALT_KEY = 'aeterna_pulse:salt:v1'
local NEW_SALT = ('b'):rep(64)

local function boot(opts)
    opts = opts or {}
    natives.reset({ resource = 'aeterna_pulse', side = 'server', kvp = opts.kvp or {} })

    local logs = { debug = {}, info = {}, warn = {}, error = {} }
    _G.AeternaCore = {
        log = {
            debug = function(msg, fields) logs.debug[#logs.debug + 1] = { msg = msg, fields = fields } end,
            info = function(msg, fields) logs.info[#logs.info + 1] = { msg = msg, fields = fields } end,
            warn = function(msg, fields) logs.warn[#logs.warn + 1] = { msg = msg, fields = fields } end,
            error = function(msg, fields) logs.error[#logs.error + 1] = { msg = msg, fields = fields } end,
        },
    }
    natives.track_global('AeternaCore')

    local sets = {}
    natives.stub('SetResourceKvp', function(key, value)
        sets[#sets + 1] = { key = key, value = value }
        natives.set_kvp(key, value)
    end)

    local random = { calls = 0, bytes = nil }
    natives.stub_export('aeterna_pulse', 'pulseRandomHex', function(bytes)
        random.calls = random.calls + 1
        random.bytes = bytes
        return opts.randomHex or NEW_SALT
    end)

    local sha = { inputs = {} }
    local function digest(value)
        sha.inputs[#sha.inputs + 1] = value
        if value == '' then return ('0'):rep(64) end
        local out = {}
        for i = 1, 64 do
            local byte = value:byte(((i - 1) % #value) + 1) or 0
            out[i] = string.format('%x', (byte + i) % 16)
        end
        return table.concat(out)
    end
    natives.stub_export('aeterna_pulse', 'pulseSha256', digest)

    local licenseOf = opts.license or function(src) return 'license:p' .. tostring(src) end
    natives.stub('GetPlayerIdentifierByType', function(src, kind)
        if kind ~= 'license' then return nil end
        return licenseOf(src)
    end)

    local function loadIdentity()
        PulseIdentity = nil
        assert(loadfile(IDENTITY))()
        natives.track_global('PulseIdentity')
    end
    loadIdentity()

    local h = { logs = logs, sets = sets, random = random, sha = sha, digest = digest }
    function h.reload()
        loadIdentity()
    end
    return h
end

local function scanLogs(logs, salt)
    for _, entries in pairs(logs) do
        for _, entry in ipairs(entries) do
            assert.is_nil((entry.msg or ''):find(salt, 1, true), 'the salt appeared in a log message')
            local fields = entry.fields
            if type(fields) == 'table' then
                for _, value in pairs(fields) do
                    assert.is_nil(tostring(value):find(salt, 1, true), 'the salt appeared in a log field')
                end
            elseif fields ~= nil then
                assert.is_nil(tostring(fields):find(salt, 1, true), 'the salt appeared in a log field')
            end
        end
    end
end

describe('aeterna_pulse identity', function()
    describe('salt (§ Identity and hashing, § Tests 2)', function()
        it('creates 32 bytes once, stores the hex and caches it across calls', function()
            local h = boot()

            local first = PulseIdentity.salt()
            assert.are.equal(NEW_SALT, first)
            assert.are.equal(1, h.random.calls)
            assert.are.equal(32, h.random.bytes)
            assert.are.equal(1, #h.sets)
            assert.are.equal(SALT_KEY, h.sets[1].key)
            assert.are.equal(NEW_SALT, natives.get_kvp(SALT_KEY))

            assert.are.equal(first, PulseIdentity.salt())
            assert.are.equal(1, h.random.calls)
            assert.are.equal(1, #h.sets)
        end)

        it('reuses the stored salt after a restart instead of drawing a new one', function()
            local h = boot()
            local first = PulseIdentity.salt()

            h.reload()

            assert.are.equal(first, PulseIdentity.salt())
            assert.are.equal(1, h.random.calls)
            assert.are.equal(1, #h.sets)
        end)

        it('replaces a stored value that is not 64 hex characters', function()
            local bad = { ('a'):rep(63), ('a'):rep(65), ('z'):rep(64), 'nope' }
            for _, value in ipairs(bad) do
                local h = boot({ kvp = { [SALT_KEY] = value } })

                assert.are.equal(NEW_SALT, PulseIdentity.salt())
                assert.are.equal(1, h.random.calls)
                assert.are.equal(NEW_SALT, natives.get_kvp(SALT_KEY))
                assert.are.equal(1, #h.sets)
            end
        end)
    end)

    describe('hash (§ Identity and hashing, § Tests 1)', function()
        it('hashes salt .. ":" .. license deterministically as 64 lowercase hex', function()
            local h = boot()
            local salt = PulseIdentity.salt()
            local license = 'license:abc123'
            local expected = h.digest(salt .. ':' .. license)

            local first = PulseIdentity.hash(license)
            local second = PulseIdentity.hash(license)

            assert.are.equal(expected, first)
            assert.are.equal(first, second)
            assert.are.equal(salt .. ':' .. license, h.sha.inputs[#h.sha.inputs])
            assert.are.equal(64, #first)
            assert.is_truthy(first:match('^[0-9a-f]+$'))
        end)

        it('refuses a non-string or an empty value without hashing or creating a salt', function()
            local h = boot()

            assert.is_nil(PulseIdentity.hash(nil))
            assert.is_nil(PulseIdentity.hash(1))
            assert.is_nil(PulseIdentity.hash({}))
            assert.is_nil(PulseIdentity.hash(''))
            assert.are.equal(0, h.random.calls)
            assert.are.equal(0, #h.sha.inputs)
        end)
    end)

    describe('player and forLookup (§ Identity and hashing, § Commands)', function()
        it('returns the full license identifier for an online player', function()
            local h = boot({ license = function() return 'license:full' end })

            assert.are.equal('license:full', PulseIdentity.player(1))
            assert.are.equal(0, #h.logs.debug)
        end)

        it('returns nil for an online player with no license and logs once per source', function()
            local h = boot({ license = function() return nil end })

            assert.is_nil(PulseIdentity.player(3))
            assert.is_nil(PulseIdentity.player(3))
            assert.are.equal(1, #h.logs.debug)
            assert.are.equal(3, h.logs.debug[1].fields.src)
        end)

        it('resolves an online server id and a license identifier, and refuses anything else', function()
            local h = boot({
                license = function(src)
                    return tonumber(src) == 7 and 'license:seven' or nil
                end,
            })
            local seven = PulseIdentity.hash('license:seven')

            assert.are.equal(seven, PulseIdentity.forLookup(7))
            assert.are.equal(seven, PulseIdentity.forLookup('7'))
            assert.are.equal(PulseIdentity.hash('license:direct'), PulseIdentity.forLookup('license:direct'))
            assert.is_nil(PulseIdentity.forLookup(99))
            assert.is_nil(PulseIdentity.forLookup(0))
            assert.is_nil(PulseIdentity.forLookup('not-a-server'))
            assert.is_nil(PulseIdentity.forLookup('discord:123'))
            assert.is_nil(PulseIdentity.forLookup(nil))
            assert.is_nil(PulseIdentity.forLookup({}))
        end)
    end)

    it('never writes the salt to any log call', function()
        local h = boot({
            license = function(src)
                if tonumber(src) == 42 then return nil end
                return 'license:p' .. tostring(src)
            end,
        })
        local salt = PulseIdentity.salt()

        PulseIdentity.hash('license:any')
        PulseIdentity.player(1)
        PulseIdentity.player(42)
        PulseIdentity.forLookup(1)
        PulseIdentity.forLookup('license:any')
        PulseIdentity.forLookup('nope')

        assert.are.equal(1, #h.logs.debug)
        scanLogs(h.logs, salt)
    end)
end)
