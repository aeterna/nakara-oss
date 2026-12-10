-- o12_repeats_spec.lua -- O12 repeat counter in the library and GuardAudit.bump.

local natives = require('helpers.natives')

local CORE = 'packages/core/import.lua'
local LOCALES = 'packages/guard/locales/en.lua'
local CONFIG = 'packages/guard/config.lua'
local LIB = 'packages/guard/lib/server.lua'
local AUDIT = 'packages/guard/server/audit.lua'

local GLOBALS = {
    'AeternaCore',
    'AeternaCoreLogic',
    'Locales',
    'AeternaGuard',
    'Config',
    'GuardAudit',
}

local function clearGlobals()
    for i = 1, #GLOBALS do
        rawset(_G, GLOBALS[i], nil)
    end
end

local function trackGlobals()
    for i = 1, #GLOBALS do
        natives.track_global(GLOBALS[i])
    end
end

local function loadCore(clock, opts)
    local core = assert(loadfile(CORE))()
    core.time.now = function() return clock.now end
    core.log.debug = function() end
    core.log.info = opts and opts.onInfo or function() end
    core.log.warn = opts and opts.onWarn or function() end
    core.log.error = function() end
    return core
end

local function loadGuard(opts)
    opts = opts or {}
    local clock = { now = opts.now or 1000 }
    natives.reset({
        resource = 'aeterna_guard',
        side = 'server',
        players = opts.players or { [1] = 'Alice' },
        convars = opts.convars or {},
        now = clock.now,
    })
    clearGlobals()
    loadCore(clock, opts)
    assert(loadfile(LOCALES))()
    assert(loadfile(CONFIG))()
    local guard = assert(loadfile(LIB))()
    assert(loadfile(AUDIT))()
    trackGlobals()
    return guard, clock
end

local function loadLibOnly(opts)
    opts = opts or {}
    local clock = { now = opts.now or 1000 }
    natives.reset({
        resource = 'caller_res',
        side = 'server',
        players = opts.players or { [1] = 'Alice' },
        convars = opts.convars or {},
        now = clock.now,
    })
    clearGlobals()
    loadCore(clock, opts)
    local guard = assert(loadfile(LIB))()
    trackGlobals()
    return guard, clock
end

describe('aeterna_guard O12 repeat counter', function()
    describe('library repeat cache (test 23)', function()
        it('caches identical audit calls within 10s, reads no player natives on repeat, and flushes via bump after 1s', function()
            local guard, clock = loadGuard()

            local origAppend = natives.exports_of('aeterna_guard').append
            local appendCalls = 0
            natives.stub_export('aeterna_guard', 'append', function(rec)
                appendCalls = appendCalls + 1
                return origAppend(rec)
            end)

            local origBump = natives.exports_of('aeterna_guard').bump
            local bumpCalls = {}
            natives.stub_export('aeterna_guard', 'bump', function(id, n)
                bumpCalls[#bumpCalls + 1] = { id = id, n = n }
                return origBump(id, n)
            end)

            local origGetPlayerName = GetPlayerName
            local nameCalls = 0
            natives.stub('GetPlayerName', function(src)
                nameCalls = nameCalls + 1
                return origGetPlayerName(src)
            end)

            local idTypeCalls = 0
            natives.stub('GetPlayerIdentifierByType', function(_src, kind)
                idTypeCalls = idTypeCalls + 1
                if kind == 'license' then
                    return 'license:alice123'
                end
                return nil
            end)

            local idsCalls = 0
            natives.stub('GetPlayerIdentifiers', function()
                idsCalls = idsCalls + 1
                return {}
            end)

            local id1 = guard.audit('rate_check', 1, 'rate 10/10000', { subject = 'ev:test' })
            assert.is_string(id1)
            assert.are.equal(1, appendCalls)
            assert.are.equal(1, nameCalls)
            assert.are.equal(1, idTypeCalls)

            nameCalls = 0
            idTypeCalls = 0
            idsCalls = 0

            local id2 = guard.audit('rate_check', 1, 'rate 10/10000', { subject = 'ev:test' })
            local id3 = guard.audit('rate_check', 1, 'rate 10/10000', { subject = 'ev:test' })
            local id4 = guard.audit('rate_check', 1, 'rate 10/10000', { subject = 'ev:test' })
            assert.are.equal(id1, id2)
            assert.are.equal(id1, id3)
            assert.are.equal(id1, id4)
            assert.are.equal(1, appendCalls)
            assert.are.equal(0, nameCalls)
            assert.are.equal(0, idTypeCalls)
            assert.are.equal(0, idsCalls)
            assert.are.equal(0, #bumpCalls)

            -- Advancing 1s flushes all 3 pending repeats in a single bump call.
            natives.advance(1000)
            assert.are.equal(1, #bumpCalls)
            assert.are.equal(id1, bumpCalls[1].id)
            assert.are.equal(3, bumpCalls[1].n)

            local rec = GuardAudit.get(id1)
            assert.are.equal(4, rec.count)

            -- Second burst within 10s schedules a new flush.
            clock.now = clock.now + 2
            local id5 = guard.audit('rate_check', 1, 'rate 10/10000', { subject = 'ev:test' })
            local id6 = guard.audit('rate_check', 1, 'rate 10/10000', { subject = 'ev:test' })
            assert.are.equal(id1, id5)
            assert.are.equal(id1, id6)
            assert.are.equal(1, appendCalls)
            assert.are.equal(1, #bumpCalls)

            natives.advance(1000)
            assert.are.equal(2, #bumpCalls)
            assert.are.equal(id1, bumpCalls[2].id)
            assert.are.equal(2, bumpCalls[2].n)
            assert.are.equal(6, GuardAudit.get(id1).count)

            -- After clock passes 10s from the stored record time, next call calls append again.
            clock.now = 1011
            local idAfter = guard.audit('rate_check', 1, 'rate 10/10000', { subject = 'ev:test' })
            assert.is_string(idAfter)
            assert.are_not.equal(id1, idAfter)
            assert.are.equal(2, appendCalls)
        end)

        it('treats different detail, action, or mode as separate keys', function()
            local guard = loadGuard()

            local origAppend = natives.exports_of('aeterna_guard').append
            local appendCalls = 0
            natives.stub_export('aeterna_guard', 'append', function(rec)
                appendCalls = appendCalls + 1
                return origAppend(rec)
            end)

            local idBase = guard.audit('k_check', 1, 'detail a', { subject = 'sub', action = 'recorded' })
            local idDetail = guard.audit('k_check', 1, 'detail b', { subject = 'sub', action = 'recorded' })
            local idAction = guard.audit('k_check', 1, 'detail a', { subject = 'sub', action = 'blocked' })

            natives.set_convar('aeterna_guard_mode_k_check', 'observe')
            natives.set_convar('aeterna_guard_mode', 'enforce')
            guard.reloadModes()
            local idMode = guard.audit('k_check', 1, 'detail a', { subject = 'sub', action = 'recorded' })

            assert.are.equal(4, appendCalls)
            assert.are_not.equal(idBase, idDetail)
            -- The guard resource folds on check/src/subject/detail, so differing action or mode returns idBase.
            assert.are.equal(idBase, idAction)
            assert.are.equal(idBase, idMode)

            natives.set_convar('aeterna_guard_mode', 'observe')
            guard.reloadModes()
            local idActionRepeat = guard.audit('k_check', 1, 'detail a', { subject = 'sub', action = 'blocked' })
            assert.are.equal(idAction, idActionRepeat)
            assert.are.equal(4, appendCalls)
        end)

        it('never caches dropped records and never caches on event fallback', function()
            local guard = loadGuard()
            natives.stub('DropPlayer', function() end)

            local origAppend = natives.exports_of('aeterna_guard').append
            local appendCalls = 0
            natives.stub_export('aeterna_guard', 'append', function(rec)
                appendCalls = appendCalls + 1
                return origAppend(rec)
            end)

            assert.is_true(guard.drop(1, 'same reason', 'event', 'ev:drop', 'enforce'))
            natives.add_player(1, 'Alice')
            assert.is_true(guard.drop(1, 'same reason', 'event', 'ev:drop', 'enforce'))
            assert.are.equal(2, appendCalls)

            -- Event fallback when append export is missing: nothing is cached.
            local libGuard = loadLibOnly()
            local r1 = libGuard.audit('fb_check', 1, 'detail')
            local r2 = libGuard.audit('fb_check', 1, 'detail')
            assert.is_nil(r1)
            assert.is_nil(r2)
            assert.are.equal(2, #natives.emitted('local', 'aeterna_guard:record'))
        end)

        it('flushes immediately when SetTimeout is not a function', function()
            local guard = loadGuard()
            natives.stub('SetTimeout', nil)

            local origBump = natives.exports_of('aeterna_guard').bump
            local bumpCalls = {}
            natives.stub_export('aeterna_guard', 'bump', function(id, n)
                bumpCalls[#bumpCalls + 1] = { id = id, n = n }
                return origBump(id, n)
            end)

            local id = guard.audit('no_timer', 1, 'd')
            local id2 = guard.audit('no_timer', 1, 'd')
            assert.are.equal(id, id2)
            assert.are.equal(1, #bumpCalls)
            assert.are.equal(1, bumpCalls[1].n)
            assert.are.equal(2, GuardAudit.get(id).count)
        end)

        it('enforces the 512-key cap and prunes expired idle entries before inserting', function()
            local guard, clock = loadGuard({ now = 1000 })

            local seq = 0
            local appendCalls = 0
            natives.stub_export('aeterna_guard', 'append', function()
                appendCalls = appendCalls + 1
                seq = seq + 1
                return 'g' .. tostring(seq)
            end)
            natives.stub_export('aeterna_guard', 'bump', function()
                return true
            end)

            -- Fill 512 distinct keys.
            for i = 1, 512 do
                guard.audit('cap_check', 1, 'd' .. tostring(i))
            end
            assert.are.equal(512, appendCalls)

            -- Key 1 is cached.
            guard.audit('cap_check', 1, 'd1')
            assert.are.equal(512, appendCalls)

            -- 513th key while all 512 are fresh: written normally, not cached.
            guard.audit('cap_check', 1, 'd513')
            assert.are.equal(513, appendCalls)
            guard.audit('cap_check', 1, 'd513')
            assert.are.equal(514, appendCalls)

            -- Advance past 10s so idle entries (pending == 0, timer == false) expire.
            -- First flush key 1's pending timer so all 512 entries are idle.
            natives.advance(1000)
            clock.now = 1012
            guard.audit('cap_check', 1, 'd514')
            assert.are.equal(515, appendCalls)
            -- d514 was cached after pruning expired idle entries.
            guard.audit('cap_check', 1, 'd514')
            assert.are.equal(515, appendCalls)
        end)

        it('re-appends a fresh record and bumps by pending - 1 when bump returns false', function()
            local guard, clock = loadGuard({ now = 1000 })

            local origAppend = natives.exports_of('aeterna_guard').append
            local appendCalls = 0
            natives.stub_export('aeterna_guard', 'append', function(rec)
                appendCalls = appendCalls + 1
                return origAppend(rec)
            end)

            local origBump = natives.exports_of('aeterna_guard').bump
            local bumpCalls = {}
            natives.stub_export('aeterna_guard', 'bump', function(id, n)
                bumpCalls[#bumpCalls + 1] = { id = id, n = n }
                return origBump(id, n)
            end)

            local id1 = guard.audit('reappend_check', 1, 'd', { subject = 's' })
            assert.are.equal(id1, guard.audit('reappend_check', 1, 'd', { subject = 's' }))
            assert.are.equal(id1, guard.audit('reappend_check', 1, 'd', { subject = 's' }))
            assert.are.equal(id1, guard.audit('reappend_check', 1, 'd', { subject = 's' }))
            assert.are.equal(1, appendCalls)

            -- Move past the 10s fold window so GuardAudit.bump(id1, 3) returns false.
            clock.now = 1015
            natives.advance(1000)

            assert.are.equal(2, appendCalls)
            assert.are.equal(2, #bumpCalls)
            assert.are.equal(id1, bumpCalls[1].id)
            assert.are.equal(3, bumpCalls[1].n)

            local list = GuardAudit.list(1, 'reappend_check')
            local id2 = list[1].id
            assert.are_not.equal(id1, id2)
            assert.are.equal(id2, bumpCalls[2].id)
            assert.are.equal(2, bumpCalls[2].n)
            assert.are.equal(1, GuardAudit.get(id1).count or 1)
            assert.are.equal(3, GuardAudit.get(id2).count)

            -- When pending == 1 and bump fails, append counts 1 and no second bump is called.
            assert.are.equal(id2, guard.audit('reappend_check', 1, 'd', { subject = 's' }))
            clock.now = 1030
            natives.advance(1000)
            assert.are.equal(3, appendCalls)
            assert.are.equal(3, #bumpCalls)
            local id3 = GuardAudit.list(1, 'reappend_check')[1].id
            assert.are_not.equal(id2, id3)
            assert.are.equal(1, GuardAudit.get(id3).count or 1)
        end)

        it('drops the cached entry on a second failure or missing append id so the next call appends', function()
            local guard, clock = loadGuard({ now = 1000 })

            local origAppend = natives.exports_of('aeterna_guard').append
            local origBump = natives.exports_of('aeterna_guard').bump
            local appendCalls = 0
            local failAppend = false
            local forceBumpFalse = false

            natives.stub_export('aeterna_guard', 'append', function(rec)
                appendCalls = appendCalls + 1
                if failAppend then
                    return nil
                end
                return origAppend(rec)
            end)
            natives.stub_export('aeterna_guard', 'bump', function(id, n)
                if forceBumpFalse then
                    return false
                end
                return origBump(id, n)
            end)

            -- Case 1: bump fails and re-append returns nil -> entry is dropped.
            local id1 = guard.audit('drop_entry', 1, 'd')
            assert.are.equal(id1, guard.audit('drop_entry', 1, 'd'))
            assert.are.equal(1, appendCalls)

            forceBumpFalse = true
            failAppend = true
            natives.advance(1000)
            assert.are.equal(2, appendCalls)

            forceBumpFalse = false
            failAppend = false
            clock.now = 1001
            local id2 = guard.audit('drop_entry', 1, 'd')
            assert.are.equal(3, appendCalls)
            -- The guard folds on check/src/subject/detail so the id may repeat; the appendCalls assertion proves the entry was dropped.

            -- Case 2: bump fails, re-append succeeds, second bump fails -> entry is dropped.
            assert.are.equal(id2, guard.audit('drop_entry', 1, 'd'))
            assert.are.equal(id2, guard.audit('drop_entry', 1, 'd'))
            forceBumpFalse = true
            natives.advance(1000)
            assert.are.equal(4, appendCalls)

            forceBumpFalse = false
            clock.now = 1002
            local id3 = guard.audit('drop_entry', 1, 'd')
            assert.are.equal(5, appendCalls)
            -- The guard folds on check/src/subject/detail so the id may repeat; the appendCalls assertion proves the entry was dropped.
        end)

        it('shares an entry when detail differs only past 200 characters', function()
            local guard = loadGuard({ now = 1000 })

            local origAppend = natives.exports_of('aeterna_guard').append
            local appendCalls = 0
            natives.stub_export('aeterna_guard', 'append', function(rec)
                appendCalls = appendCalls + 1
                return origAppend(rec)
            end)

            local prefix = string.rep('a', 200)
            local id1 = guard.audit('long_detail', 1, prefix .. 'first_suffix', { subject = 's' })
            local id2 = guard.audit('long_detail', 1, prefix .. 'second_suffix', { subject = 's' })
            assert.are.equal(id1, id2)
            assert.are.equal(1, appendCalls)
        end)

        it('scans to prune at most once per distinct second when the table is full', function()
            local guard, clock = loadGuard({ now = 1000 })

            local seq = 0
            natives.stub_export('aeterna_guard', 'append', function()
                seq = seq + 1
                return 'g' .. tostring(seq)
            end)

            for i = 1, 512 do
                guard.audit('prune_rate', 1, 'd' .. tostring(i))
            end

            local origPairs = _G.pairs
            local pairsCalls = 0
            _G.pairs = function(t)
                pairsCalls = pairsCalls + 1
                return origPairs(t)
            end

            local ok, err = pcall(function()
                for i = 513, 532 do
                    guard.audit('prune_rate', 1, 'd' .. tostring(i))
                end
                assert.are.equal(1, pairsCalls)

                clock.now = 1001
                guard.audit('prune_rate', 1, 'd533')
                guard.audit('prune_rate', 1, 'd534')
                assert.are.equal(2, pairsCalls)
            end)

            _G.pairs = origPairs
            assert.is_true(ok, err)
        end)
    end)

    describe('GuardAudit.bump (test 24)', function()
        it('adds n to count without logging or firing violation, and validates arguments', function()
            local infoCount = 0
            local warnCount = 0
            loadGuard({
                convars = { aeterna_guard_audit_keep = '50' },
                onInfo = function() infoCount = infoCount + 1 end,
                onWarn = function() warnCount = warnCount + 1 end,
            })

            local id = GuardAudit.append({
                at = 1000,
                check = 'bump_test',
                mode = 'observe',
                action = 'recorded',
                src = 1,
                name = 'Alice',
                resource = 'aeterna_guard',
                subject = 's',
                detail = 'd',
            })
            assert.is_string(id)

            local infoBefore = infoCount
            local warnBefore = warnCount
            local violBefore = #natives.emitted('local', 'aeterna_guard:violation')

            assert.is_true(GuardAudit.bump(id, 4))
            assert.are.equal(5, GuardAudit.get(id).count)
            assert.is_true(exports.aeterna_guard:bump(id, 1000000))
            assert.are.equal(1000005, GuardAudit.get(id).count)

            assert.are.equal(infoBefore, infoCount)
            assert.are.equal(warnBefore, warnCount)
            assert.are.equal(violBefore, #natives.emitted('local', 'aeterna_guard:violation'))

            -- Invalid ids and counts are refused and leave count unchanged.
            assert.is_false(GuardAudit.bump('g_unknown', 1))
            assert.is_false(GuardAudit.bump(nil, 1))
            assert.is_false(GuardAudit.bump('', 1))
            assert.is_false(GuardAudit.bump(id, 0))
            assert.is_false(GuardAudit.bump(id, -1))
            assert.is_false(GuardAudit.bump(id, 1.5))
            assert.is_false(GuardAudit.bump(id, '2'))
            assert.is_false(GuardAudit.bump(id, nil))
            assert.is_false(GuardAudit.bump(id, {}))
            assert.is_false(GuardAudit.bump(id, 0 / 0))
            assert.is_false(GuardAudit.bump(id, math.huge))
            assert.is_false(GuardAudit.bump(id, 1000001))
            assert.are.equal(1000005, GuardAudit.get(id).count)

            -- Evict the record from the 50-entry ring buffer; bump must then refuse it.
            for i = 1, 50 do
                GuardAudit.append({
                    at = 1000 + i,
                    check = 'evict_' .. tostring(i),
                    mode = 'observe',
                    action = 'recorded',
                    src = 1,
                    name = 'Alice',
                    resource = 'aeterna_guard',
                    subject = 's',
                    detail = 'd',
                })
            end
            assert.is_nil(GuardAudit.get(id))
            assert.is_false(GuardAudit.bump(id, 1))
        end)

        it('refuses a record outside the 10s fold window without changing count', function()
            local _, clock = loadGuard({ now = 1000 })

            local id = GuardAudit.append({
                at = 1000,
                check = 'bump_window',
                mode = 'observe',
                action = 'recorded',
                src = 1,
                name = 'Alice',
                resource = 'aeterna_guard',
                subject = 's',
                detail = 'd',
            })
            assert.is_string(id)

            clock.now = 1010
            assert.is_true(GuardAudit.bump(id, 1))
            assert.are.equal(2, GuardAudit.get(id).count)

            clock.now = 1011
            assert.is_false(GuardAudit.bump(id, 1))
            assert.are.equal(2, GuardAudit.get(id).count)

            clock.now = 999
            assert.is_false(GuardAudit.bump(id, 1))
            assert.are.equal(2, GuardAudit.get(id).count)
        end)
    end)
end)
