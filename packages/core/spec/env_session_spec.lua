-- env_session_spec.lua -- busted tests for aeterna_core 0.4 env and session APIs.

local natives = require('helpers.natives')
local resource = require('helpers.resource')

local HERE = debug.getinfo(1, 'S').source:match('^@(.*)/[^/]*$') or '.'
local DIR = HERE .. '/..'
local VOICE_NATIVES = {
    'CreateVoiceChannel', 'AddPlayerToVoiceChannel', 'RemovePlayerFromVoiceChannel',
    'SetPlayerMutedInVoiceChannel', 'DeleteVoiceChannel',
}

local function load_core(opts)
    opts = opts or {}
    natives.reset({ resource = 'aeterna_core', side = 'server', convars = opts.convars or {}, players = opts.players or {} })
    rawset(_G, 'AeternaCore', nil)
    natives.spy('RegisterCommand')
    local started = opts.started or {}
    natives.stub('GetResourceState', function(name) return started[name] and 'started' or 'missing' end)
    for _, fnName in ipairs(opts.voiceNatives or {}) do natives.stub(fnName, function() end) end
    for fname, fn in pairs(opts.qbx or {}) do natives.stub_export('qbx_core', fname, fn) end
    resource.load_resource(DIR, 'server')
end

local function capture_warns()
    local warns = {}
    AeternaCore.log.warn = function(msg, fields) warns[#warns + 1] = { msg = msg, fields = fields } end
    return warns
end

describe('aeterna_core env and session', function()
    describe('env', function()
        it('answers the edition from gamename and warns once when it is unknown', function()
            load_core({ convars = { gamename = 'gta5enhanced' } })
            local warns = capture_warns()
            assert.are.equal('enhanced', AeternaCore.env.edition())
            assert.are.equal('enhanced', exports.aeterna_core:env_edition())
            assert.are.equal('gta5enhanced', AeternaCore.env.gamename())
            assert.are.equal('gta5enhanced', exports.aeterna_core:env_gamename())
            assert.are.equal(0, #warns)

            load_core({ convars = { gamename = 'gta5' } })
            warns = capture_warns()
            assert.are.equal('legacy', AeternaCore.env.edition())
            assert.are.equal('legacy', exports.aeterna_core:env_edition())
            assert.are.equal('gta5', AeternaCore.env.gamename())
            assert.are.equal('gta5', exports.aeterna_core:env_gamename())
            assert.are.equal(0, #warns)

            load_core({ convars = { gamename = 'rdr3' } })
            warns = capture_warns()
            assert.are.equal('unknown', AeternaCore.env.edition())
            assert.are.equal('unknown', AeternaCore.env.edition())
            assert.are.equal('rdr3', AeternaCore.env.gamename())
            assert.are.equal(1, #warns)
        end)

        it('an unset gamename is FiveM Legacy', function()
            for _, convars in ipairs({ {}, { gamename = '' } }) do
                load_core({ convars = convars })
                local warns = capture_warns()
                assert.are.equal('gta5', AeternaCore.env.gamename())
                assert.are.equal('gta5', exports.aeterna_core:env_gamename())
                assert.are.equal('legacy', AeternaCore.env.edition())
                assert.are.equal('legacy', exports.aeterna_core:env_edition())
                assert.are.equal(0, #warns)
            end
            -- A convar that cannot be read says nothing about the edition.
            for _, read in ipairs({ function() error('no convar') end, function() return 5 end }) do
                load_core({})
                capture_warns() -- the real logger reads convars too
                natives.stub('GetConvar', read)
                assert.are.equal('', AeternaCore.env.gamename())
                assert.are.equal('unknown', AeternaCore.env.edition())
            end
        end)

        it('answers the voice capability for each edition, natives and pma-voice', function()
            load_core({ convars = { gamename = 'gta5enhanced' }, voiceNatives = VOICE_NATIVES, started = { ['pma-voice'] = true } })
            assert.are.equal('channels', AeternaCore.env.voice())
            assert.are.equal('channels', exports.aeterna_core:env_voice())

            -- Missing any one of the 5 voice channel natives yields none on enhanced, even with pma-voice
            for idx = 1, #VOICE_NATIVES do
                local partial = {}
                for j = 1, #VOICE_NATIVES do
                    if j ~= idx then partial[#partial + 1] = VOICE_NATIVES[j] end
                end
                load_core({ convars = { gamename = 'gta5enhanced' }, voiceNatives = partial, started = { ['pma-voice'] = true } })
                assert.are.equal('none', AeternaCore.env.voice())
                assert.are.equal('none', exports.aeterna_core:env_voice())
            end

            -- Legacy ignores channel natives and reads pma-voice at call time (including late start)
            local pmaStarted = false
            load_core({ convars = { gamename = 'gta5' }, voiceNatives = VOICE_NATIVES })
            natives.stub('GetResourceState', function(name) return (name == 'pma-voice' and pmaStarted) and 'started' or 'missing' end)
            assert.are.equal('none', AeternaCore.env.voice())
            pmaStarted = true
            assert.are.equal('pma', AeternaCore.env.voice())
            assert.are.equal('pma', exports.aeterna_core:env_voice())

            -- Unknown edition also uses pma-voice when started, else none
            load_core({ convars = { gamename = 'other' }, started = {} })
            assert.are.equal('none', AeternaCore.env.voice())
            load_core({ convars = { gamename = 'other' }, started = { ['pma-voice'] = true } })
            assert.are.equal('pma', AeternaCore.env.voice())
        end)
    end)

    describe('session', function()
        it('gives a new session when a server id is used again', function()
            load_core({ players = { [1] = 'Alice' } })
            local s1 = AeternaCore.session(1)
            assert.is_string(s1)
            assert.is_true(#s1 > 0)
            assert.are.equal(s1, AeternaCore.session(1))
            assert.are.equal(s1, AeternaCore.session('1'))
            assert.are.equal(s1, exports.aeterna_core:session(1))
            assert.is_true(AeternaCore.sessionValid(1, s1))
            assert.is_true(exports.aeterna_core:session_valid(1, s1))

            -- FiveM still names the player while playerDropped runs, and later handlers may ask.
            local during, duringValid
            AddEventHandler('playerDropped', function()
                during, duringValid = AeternaCore.session(1), AeternaCore.sessionValid(1, s1)
            end)
            rawset(_G, 'source', 1)
            natives.fire('playerDropped', 'quit')
            assert.are.equal(s1, during)
            assert.is_false(duringValid)
            assert.is_false(AeternaCore.sessionValid(1, s1))
            -- The next player takes the ID in the same tick.
            natives.remove_player(1)
            natives.add_player(1, 'Bob')
            natives.fire('playerJoining', '65535')
            rawset(_G, 'source', nil)
            assert.is_false(AeternaCore.sessionValid(1, s1))
            local s2 = AeternaCore.session(1)
            assert.is_string(s2)
            assert.are_not.equal(s1, s2)
            assert.is_false(AeternaCore.sessionValid(1, s1))
            assert.is_true(AeternaCore.sessionValid(1, s2))
        end)

        it('never hands the next player an id read during a drop', function()
            load_core({ players = { [1] = 'Alice' } })
            local during
            AddEventHandler('playerDropped', function() during = AeternaCore.session(1) end)
            rawset(_G, 'source', 1)
            natives.fire('playerDropped', 'quit') -- Alice never had a session before
            rawset(_G, 'source', nil)
            assert.is_false(AeternaCore.sessionValid(1, during))
            -- No playerJoining seen: the ID opens again on the next tick.
            natives.advance(0)
            natives.remove_player(1)
            natives.add_player(1, 'Bob')
            local s2 = AeternaCore.session(1)
            assert.is_string(s2)
            assert.are_not.equal(during, s2)
            assert.is_false(AeternaCore.sessionValid(1, during))
        end)

        it('forgets every session when core restarts', function()
            load_core({ players = { [1] = 'Alice' } })
            local s1 = AeternaCore.session(1)
            assert.is_string(s1)
            assert.is_true(AeternaCore.sessionValid(1, s1))

            -- Core restarts while player 1 stays connected
            load_core({ players = { [1] = 'Alice' } })
            assert.is_false(AeternaCore.sessionValid(1, s1))
            assert.is_false(exports.aeterna_core:session_valid(1, s1))
            local s2 = AeternaCore.session(1)
            assert.is_string(s2)
            assert.are_not.equal(s1, s2)
            assert.is_true(AeternaCore.sessionValid(1, s2))
            assert.is_false(AeternaCore.sessionValid(1, s1))
        end)

        it('gives a new id after a restart even when the random seed repeats', function()
            local random = math.random
            math.random = function(low) return low end
            load_core({ players = { [1] = 'Alice' } })
            local s1 = AeternaCore.session(1)
            load_core({ players = { [1] = 'Alice' } })
            natives.set_time(natives.now() + 1000)
            resource.load_resource(DIR, 'server')
            local s2 = AeternaCore.session(1)
            math.random = random
            assert.are_not.equal(s1, s2)
        end)

        it('never raises for a bad source or session', function()
            load_core({ players = { [1] = 'Alice' } })
            local s1 = AeternaCore.session(1)
            local badValues = { 0, -1, 1.5, 0 / 0, math.huge, '', 'abc', true, {}, function() end }

            assert.is_nil(AeternaCore.session(nil))
            assert.is_nil(exports.aeterna_core:session(nil))
            assert.is_false(AeternaCore.sessionValid(nil, s1))
            assert.is_false(exports.aeterna_core:session_valid(nil, s1))
            assert.is_false(AeternaCore.sessionValid(1, nil))
            assert.is_false(exports.aeterna_core:session_valid(1, nil))
            assert.is_false(AeternaCore.sessionValid(nil, nil))
            assert.is_false(exports.aeterna_core:session_valid(nil, nil))
            for _, v in ipairs(badValues) do
                assert.is_nil(AeternaCore.session(v))
                assert.is_nil(exports.aeterna_core:session(v))
                assert.is_false(AeternaCore.sessionValid(v, s1))
                assert.is_false(exports.aeterna_core:session_valid(v, s1))
                assert.is_false(AeternaCore.sessionValid(1, v))
                assert.is_false(exports.aeterna_core:session_valid(1, v))
            end

            assert.is_false(AeternaCore.sessionValid(1, 'wrong-session-id'))
            assert.is_false(exports.aeterna_core:session_valid(1, 'wrong-session-id'))
            assert.are.equal('legacy', exports.aeterna_core:env_edition('extra'))
            assert.are.equal('gta5', exports.aeterna_core:env_gamename('extra'))
            assert.are.equal('none', exports.aeterna_core:env_voice('extra'))

            -- Wrappers in import.lua work from another resource and are nil on client
            natives.set_resource('aeterna_other')
            rawset(_G, 'AeternaCore', nil)
            assert(loadfile(DIR .. '/import.lua'))()
            assert.are.equal(s1, AeternaCore.session(1))
            assert.is_true(AeternaCore.sessionValid(1, s1))
            assert.are.equal('legacy', AeternaCore.env.edition())
            assert.are.equal('gta5', AeternaCore.env.gamename())
            assert.are.equal('none', AeternaCore.env.voice())

            natives.reset({ resource = 'aeterna_other', side = 'client' })
            rawset(_G, 'AeternaCore', nil)
            assert(loadfile(DIR .. '/import.lua'))()
            assert.is_nil(AeternaCore.env)
            assert.is_nil(AeternaCore.session)
            assert.is_nil(AeternaCore.sessionValid)
        end)

        it('pays nobody when the player was replaced during a wait', function()
            local balances = { alice = 100, bob = 200, carol = 100 }
            local currentPlayers = {
                [1] = { PlayerData = { citizenid = 'ALICE', money = { cash = 100 } } },
                [2] = { PlayerData = { citizenid = 'CAROL', money = { cash = 100 } } },
            }
            local addCalls = {}
            load_core({
                started = { qbx_core = true },
                players = { [1] = 'Alice', [2] = 'Carol' },
                qbx = {
                    GetPlayer = function(src) return currentPlayers[tonumber(src)] end,
                    AddMoney = function(src, account, amount, reason)
                        local p = currentPlayers[tonumber(src)]
                        if not p then return false end
                        local cid = p.PlayerData.citizenid:lower()
                        balances[cid] = balances[cid] + amount
                        p.PlayerData.money[account] = balances[cid]
                        addCalls[#addCalls + 1] = { src = src, cid = cid, amount = amount, reason = reason }
                        return true
                    end,
                },
            })

            local function payAfterWait(src, amount)
                local sess = AeternaCore.session(src)
                Wait(500)
                if not AeternaCore.sessionValid(src, sess) then return end
                AeternaCore.fw.money.add(src, 'cash', amount, 'refund')
            end
            CreateThread(function() payAfterWait(1, 50) end)
            CreateThread(function() payAfterWait(2, 50) end)

            natives.advance(100)
            natives.remove_player(1)
            rawset(_G, 'source', 1)
            natives.fire('playerDropped', 'quit')
            rawset(_G, 'source', nil)
            natives.add_player(1, 'Bob')
            currentPlayers[1] = { PlayerData = { citizenid = 'BOB', money = { cash = 200 } } }

            natives.advance(500)
            assert.are.equal(100, balances.alice)
            assert.are.equal(200, balances.bob)
            assert.are.equal(150, balances.carol)
            assert.are.equal(1, #addCalls)
            assert.are.equal('carol', addCalls[1].cid)
        end)
    end)
end)
