-- progress_spec.lua -- aeterna_firsthour progress, reward and lifecycle logic
-- (docs/specs/aeterna_firsthour.md § Progress, § Reward, § New characters, § Tests 4-6).
-- Loads shared/logic/progress.lua on a stock Lua interpreter; no natives, KVP or exports are involved.

local HERE = debug.getinfo(1, 'S').source:match('^@(.*)/[^/]*$') or '.'
local LOGIC = HERE .. '/../shared/logic/progress.lua'

local P

before_each(function()
    FirsthourProgress = nil
    P = assert(loadfile(LOGIC))()
end)

local function steps(ids)
    local list = {}
    for i = 1, #ids do
        list[i] = { id = ids[i], title = 'firsthour.sample.' .. ids[i] .. '.title', kind = 'time',
            args = { seconds = 10 } }
    end
    return list
end

-- The server lane's crash-safe order: begin, persist, call the bridge, end, persist. Here the
-- persist steps are left out because this pure module never touches storage.
local function payOnce(module, record, id, bridge)
    local allowed, status = module.beginReward(record, id)
    if not allowed then
        return status, false
    end
    local ok, err = bridge()
    local final = module.endReward(record, id, ok == true, err)
    return final, final == 'given'
end

describe('aeterna_firsthour progress', function()
    describe('progress record (§ Progress)', function()
        it('creates step 1 and advances in order, keeping the done list', function()
            local path = steps({ 's1', 's2' })
            local record = P.create(100, path)
            assert.are.equal('active', record.state)
            assert.are.equal(1, record.step)
            assert.are.equal('s1', record.stepId)
            assert.are.same({}, record.done)

            local advanced, info = P.advance(record, path, 110)
            assert.are.equal(advanced, record)
            assert.are.equal('s1', info.step)
            assert.are.equal(1, info.index)
            assert.are.equal(2, info.total)
            assert.are.equal(110, info.at)
            assert.is_false(info.finished)
            assert.are.equal(2, advanced.step)
            assert.are.equal('s2', advanced.stepId)
            assert.are.same({ 's1' }, advanced.done)

            local last, lastInfo = P.advance(advanced, path, 120)
            assert.is_true(lastInfo.finished)
            assert.are.equal('done', last.state)
            assert.are.same({ 's1', 's2' }, last.done)

            local refused, err = P.advance(last, path, 130)
            assert.is_nil(refused)
            assert.are.equal('not_active', err)
        end)

        it('adds only online seconds to the path and the current step', function()
            local record = P.create(100, steps({ 's1' }))
            P.addPlayed(record, 5)
            P.addPlayed(record, 7)
            P.addPlayed(record, -3)
            assert.are.equal(12, record.played)
            assert.are.equal(12, record.stepPlayed)

            record.state = 'done'
            P.addPlayed(record, 9)
            assert.are.equal(12, record.played)
        end)
    end)

    describe('reward once (§ Tests 4)', function()
        it('moves giving to given and never pays a second time', function()
            local record = P.create(100, steps({ 's1' }))
            local allowed, status = P.beginReward(record, P.FINAL)
            assert.is_true(allowed)
            assert.are.equal('giving', status)
            assert.are.equal('giving', P.rewardStatus(record, P.FINAL))

            assert.are.equal('given', P.endReward(record, P.FINAL, true))
            assert.are.equal('given', P.rewardStatus(record, P.FINAL))

            local paid = 0
            local final, ok = payOnce(P, record, P.FINAL, function()
                paid = paid + 1
                return true
            end)
            assert.are.equal('given', final)
            assert.is_false(ok)
            assert.are.equal(0, paid)
        end)

        it('turns a record found with giving into failed:unknown and pays nothing', function()
            local record = P.create(100, steps({ 's1' }))
            record.rewarded[P.FINAL] = 'giving'

            local paid = 0
            local status, ok = payOnce(P, record, P.FINAL, function()
                paid = paid + 1
                return true
            end)
            assert.are.equal('failed:unknown', status)
            assert.is_false(ok)
            assert.are.equal(0, paid)
            assert.are.equal('failed:unknown', P.rewardStatus(record, P.FINAL))

            local other = P.create(100, steps({ 's1' }))
            other.rewarded[P.FINAL] = 'giving'
            local allowed, beginStatus, recovered = P.beginReward(other, P.FINAL)
            assert.is_false(allowed)
            assert.are.equal('failed:unknown', beginStatus)
            assert.is_true(recovered)
        end)

        it('stores unsupported from the bridge and still finishes the path', function()
            local path = steps({ 's1' })
            local record = P.create(100, path)

            local status, paid = payOnce(P, record, P.FINAL, function()
                return false, 'unsupported'
            end)
            assert.are.equal('failed:unsupported', status)
            assert.is_false(paid)
            assert.are.equal('failed:unsupported', P.rewardStatus(record, P.FINAL))

            local advanced, info = P.advance(record, path, 200)
            assert.are.equal('done', advanced.state)
            assert.is_true(info.finished)
        end)

        it('treats an unknown bridge result as failed:unknown and never retries it', function()
            local record = P.create(100, steps({ 's1' }))
            local status, paid = payOnce(P, record, P.FINAL, function() return nil end)
            assert.are.equal('failed:unknown', status)
            assert.is_false(paid)

            local calls = 0
            local again = payOnce(P, record, P.FINAL, function()
                calls = calls + 1
                return true
            end)
            assert.are.equal('failed:unknown', again)
            assert.are.equal(0, calls)
        end)

        it('never pays again for an unrecognised stored status', function()
            local record = P.create(100, steps({ 's1' }))
            record.rewarded[P.FINAL] = 'processing'

            local paid = 0
            local status, ok = payOnce(P, record, P.FINAL, function()
                paid = paid + 1
                return true
            end)
            assert.are.equal('failed:unknown', status)
            assert.is_false(ok)
            assert.are.equal(0, paid)
            assert.are.equal('failed:unknown', P.rewardStatus(record, P.FINAL))
        end)

        it('does not let a late result overwrite a terminal status', function()
            local record = P.create(100, steps({ 's1' }))
            assert.is_true(P.beginReward(record, P.FINAL))
            assert.are.equal('given', P.endReward(record, P.FINAL, true))
            assert.are.equal('given', P.endReward(record, P.FINAL, false, 'framework'))
            assert.are.equal('given', P.rewardStatus(record, P.FINAL))
        end)

        it('keys step rewards by step id and the final reward by _final', function()
            local record = P.create(100, steps({ 's1' }))
            assert.is_true(P.beginReward(record, 's1'))
            assert.are.equal('given', P.endReward(record, 's1', true))
            assert.are.equal('given', record.rewarded['s1'])
            assert.is_nil(record.rewarded[P.FINAL])

            assert.is_true(P.beginReward(record, nil))
            assert.are.equal('given', P.endReward(record, nil, true))
            assert.are.equal('given', record.rewarded[P.FINAL])
        end)

        it('marks every started reward with revision 2 and tolerates records without rewardRev', function()
            local record = P.create(100, steps({ 's1' }))
            assert.is_true(P.beginReward(record, 's1', true))
            assert.are.equal(2, record.rewardRev['s1'])
            assert.is_true(P.beginReward(record, nil, true))
            assert.are.equal(2, record.rewardRev[P.FINAL])

            local old = P.create(100, steps({ 's1' }))
            old.rewardRev = nil
            assert.is_true(P.beginReward(old, 's1', true))
            assert.are.equal(2, old.rewardRev['s1'])
        end)

        it('repairs a failed:framework reward once and never twice', function()
            local record = P.create(100, steps({ 's1' }))
            record.rewardRev = nil
            record.rewarded[P.FINAL] = 'failed:framework'

            assert.is_true(P.beginRepair(record, P.FINAL))
            assert.are.equal('giving', P.rewardStatus(record, P.FINAL))
            assert.are.equal(2, record.rewardRev[P.FINAL])

            assert.is_false(P.beginRepair(record, P.FINAL))
            assert.are.equal('giving', P.rewardStatus(record, P.FINAL))

            assert.are.equal('given', P.endReward(record, P.FINAL, true))
            assert.is_false(P.beginRepair(record, P.FINAL))
            assert.are.equal('given', P.rewardStatus(record, P.FINAL))
            assert.are.equal(2, record.rewardRev[P.FINAL])
        end)

        it('does not repair given, unsupported, unknown or giving rewards', function()
            for _, status in ipairs({ 'given', 'failed:unsupported', 'failed:unknown', 'giving' }) do
                local record = P.create(100, steps({ 's1' }))
                record.rewardRev = nil
                record.rewarded[P.FINAL] = status

                assert.is_false(P.beginRepair(record, P.FINAL))
                assert.are.equal(status, P.rewardStatus(record, P.FINAL))
                assert.is_nil(record.rewardRev)
            end

            local fresh = P.create(100, steps({ 's1' }))
            assert.is_false(P.beginRepair(fresh, P.FINAL))
            assert.is_nil(P.rewardStatus(fresh, P.FINAL))
            assert.is_nil(fresh.rewardRev[P.FINAL])
        end)

        it('does not repair a framework failure recorded after the fix', function()
            local record = P.create(100, steps({ 's1' }))
            assert.is_true(P.beginReward(record, P.FINAL, true))
            assert.are.equal(2, record.rewardRev[P.FINAL])
            assert.are.equal('failed:framework', P.endReward(record, P.FINAL, false, 'framework'))

            assert.is_false(P.beginRepair(record, P.FINAL))
            assert.are.equal('failed:framework', P.rewardStatus(record, P.FINAL))
            assert.are.equal(2, record.rewardRev[P.FINAL])
        end)
    end)

    describe('lifecycle (§ Tests 5)', function()
        it('starts a character first seen after installedAt + existingGraceHours, then resumes it', function()
            local installedAt = 1000
            local now = installedAt + 73 * 3600
            local action, record = P.startDecision(nil, {
                startFor = 'new',
                installedAt = installedAt,
                now = now,
                existingGraceHours = 72,
                steps = steps({ 's1', 's2' }),
            })
            assert.are.equal('start', action)
            assert.are.equal('active', record.state)
            assert.are.equal(1, record.step)
            assert.are.equal(now, record.startedAt)

            local again, kept = P.startDecision(record, {
                startFor = 'new',
                installedAt = installedAt,
                now = now + 10,
                existingGraceHours = 72,
            })
            assert.are.equal('resume', again)
            assert.are.equal(record, kept)
        end)

        it('marks an unrecorded character inside the grace window existing and never starts it', function()
            local installedAt = 1000
            local action, record = P.startDecision(nil, {
                startFor = 'new',
                installedAt = installedAt,
                now = installedAt + 71 * 3600,
                existingGraceHours = 72,
                steps = steps({ 's1' }),
            })
            assert.are.equal('existing', action)
            assert.are.equal('existing', record.state)

            local later, unchanged = P.startDecision(record, {
                startFor = 'new',
                installedAt = installedAt,
                now = installedAt + 100 * 3600,
                existingGraceHours = 72,
            })
            assert.are.equal('none', later)
            assert.are.equal('existing', unchanged.state)
        end)

        it('treats the exact end of the grace window as existing, not new', function()
            local installedAt = 1000
            local action = P.startDecision(nil, {
                startFor = 'new',
                installedAt = installedAt,
                now = installedAt + 72 * 3600,
                existingGraceHours = 72,
            })
            assert.are.equal('existing', action)
        end)

        it('keeps the first install time and never writes it again', function()
            local first, wrote = P.installedAt(nil, 500)
            assert.are.equal(500, first)
            assert.is_true(wrote)

            local second, wroteAgain = P.installedAt(first, 900)
            assert.are.equal(500, second)
            assert.is_false(wroteAgain)
        end)

        it('defaults the grace window to 72 hours and the expiry to 7 days', function()
            assert.are.equal(72, P.graceHours({}))
            assert.are.equal(7, P.expireDays({}))
            assert.are.equal(0, P.graceHours({ existingGraceHours = 0 }))
            assert.are.equal(30, P.expireDays({ expireDays = 30 }))
        end)

        it('never restarts skipped, done, expired or existing records', function()
            for _, state in ipairs({ 'skipped', 'done', 'expired', 'existing' }) do
                local record = P.create(100, steps({ 's1' }))
                record.state = state
                local action = P.startDecision(record, {
                    startFor = 'new',
                    installedAt = 50,
                    now = 50 + 100 * 3600,
                    existingGraceHours = 72,
                })
                assert.are.equal('none', action)
            end
        end)

        it('does not auto-start when startFor is none', function()
            local action, record = P.startDecision(nil, {
                startFor = 'none',
                installedAt = 50,
                now = 50 + 100 * 3600,
                existingGraceHours = 72,
            })
            assert.are.equal('none', action)
            assert.is_nil(record)
        end)

        it('closes an active record after expireDays and leaves other states alone', function()
            local record = P.create(1000, steps({ 's1' }))
            local before, changedBefore = P.expire(record, 1000 + 7 * 86400 - 1, 7)
            assert.is_false(changedBefore)
            assert.are.equal('active', before.state)

            local after, changed = P.expire(record, 1000 + 7 * 86400, 7)
            assert.is_true(changed)
            assert.are.equal('expired', after.state)

            local done = P.create(1000, steps({ 's1' }))
            done.state = 'done'
            local unchanged, changedDone = P.expire(done, 1000 + 30 * 86400, 7)
            assert.is_false(changedDone)
            assert.are.equal('done', unchanged.state)
        end)

        it('closes an active record on load once expireDays has passed', function()
            local record = P.create(1000, steps({ 's1' }))
            local action, expired = P.startDecision(record, {
                startFor = 'new',
                installedAt = 100,
                now = 1000 + 8 * 86400,
                existingGraceHours = 72,
                expireDays = 7,
            })
            assert.are.equal('expired', action)
            assert.are.equal('expired', expired.state)
        end)

        it('expires an active record whose startedAt is older than expireDays', function()
            local record = P.create(1000, steps({ 's1' }))
            local action, expired = P.startDecision(record, {
                startFor = 'new',
                installedAt = 100,
                now = 1000 + 10 * 86400,
                existingGraceHours = 72,
                expireDays = 7,
            })
            assert.are.equal('expired', action)
            assert.are.equal(record, expired)
            assert.are.equal('expired', record.state)
        end)

        it('deletes a record on reset so the next load can start again', function()
            local record = P.create(1000, steps({ 's1' }))
            record.state = 'done'
            assert.is_nil(P.reset(record))

            local action, fresh = P.startDecision(nil, {
                startFor = 'new',
                installedAt = 500,
                now = 500 + 100 * 3600,
                existingGraceHours = 72,
            })
            assert.are.equal('start', action)
            assert.are.equal('active', fresh.state)
        end)
    end)

    describe('config changes (§ Tests 6)', function()
        it('keeps the current index when the step id at that index is unchanged', function()
            local before = steps({ 's1', 's2', 's3' })
            local record = P.create(100, before)
            P.advance(record, before, 110)

            local after = steps({ 's1', 's2', 's3', 's4' })
            local moved
            record, moved = P.reindex(record, after, 120)
            assert.is_false(moved)
            assert.are.equal(2, record.step)
            assert.are.equal('s2', record.stepId)
            assert.are.same({ 's1' }, record.done)
        end)

        it('moves to the first not-done step when an earlier step is removed', function()
            local before = steps({ 's1', 's2', 's3' })
            local record = P.create(100, before)
            P.advance(record, before, 110)

            local after = steps({ 's2', 's3' })
            local moved
            record, moved = P.reindex(record, after, 120)
            assert.is_true(moved)
            assert.are.equal(1, record.step)
            assert.are.equal('s2', record.stepId)
            assert.are.same({}, record.done)
        end)

        it('re-targets to the first not-done step when the current step is removed', function()
            local before = steps({ 's1', 's2', 's3' })
            local record = P.create(100, before)
            P.advance(record, before, 110)

            local after = steps({ 's1', 's3' })
            local moved
            record, moved = P.reindex(record, after, 120)
            assert.are.equal(2, record.step)
            assert.are.equal('s3', record.stepId)
            assert.are.same({ 's1' }, record.done)
            assert.is_false(moved)
        end)

        it('keeps done ids that still exist and drops removed ones', function()
            local before = steps({ 's1', 's2', 's3' })
            local record = P.create(100, before)
            P.advance(record, before, 110)
            P.advance(record, before, 120)

            local after = steps({ 's1', 's3' })
            local moved
            record, moved = P.reindex(record, after, 130)
            assert.is_true(moved)
            assert.are.equal(2, record.step)
            assert.are.equal('s3', record.stepId)
            assert.are.same({ 's1' }, record.done)
        end)

        it('cleans done ids on a terminal record without changing its state', function()
            local record = P.create(100, steps({ 's1', 's2' }))
            record.state = 'done'
            record.done = { 's1', 'removed' }

            local moved
            record, moved = P.reindex(record, steps({ 's1' }), 120)
            assert.is_false(moved)
            assert.are.equal('done', record.state)
            assert.are.same({ 's1' }, record.done)
        end)
    end)
end)
