-- logic_spec.lua -- busted tests for tools/guard-bench/guard_bench/logic.lua (O9).

local HERE = debug.getinfo(1, 'S').source:match('^@(.*)/[^/]*$') or '.'
local LOGIC_PATH = HERE .. '/../guard_bench/logic.lua'

local GuardBenchLogic = assert(loadfile(LOGIC_PATH))()

describe('guard_bench logic (O9)', function()
    describe('parseRun', function()
        it('accepts valid boundary and mid-range arguments', function()
            assert.are.same(
                { players = 1, seconds = 5, perSecond = 1, scenario = 'pass' },
                GuardBenchLogic.parseRun({ '1', '5', '1', 'pass' })
            )
            assert.are.same(
                { players = 128, seconds = 300, perSecond = 50, scenario = 'flood' },
                GuardBenchLogic.parseRun({ '128', '300', '50', 'flood' })
            )
            assert.are.same(
                { players = 32, seconds = 60, perSecond = 10, scenario = 'pass' },
                GuardBenchLogic.parseRun({ '32', '60', '10', 'pass' })
            )
        end)

        it('rejects missing, non-integer, or out-of-range players with key players', function()
            for _, bad in ipairs({ nil, '', 'abc', '0', '129', '-1', '1.5' }) do
                local opts, key = GuardBenchLogic.parseRun({ bad, '10', '2', 'pass' })
                assert.is_nil(opts)
                assert.are.equal('players', key)
            end
            local opts, key = GuardBenchLogic.parseRun(nil)
            assert.is_nil(opts)
            assert.are.equal('players', key)
        end)

        it('rejects missing, non-integer, or out-of-range seconds with key seconds', function()
            for _, bad in ipairs({ nil, '', 'x', '4', '301', '5.5' }) do
                local opts, key = GuardBenchLogic.parseRun({ '10', bad, '2', 'pass' })
                assert.is_nil(opts)
                assert.are.equal('seconds', key)
            end
        end)

        it('rejects missing, non-integer, or out-of-range perSecond with key perSecond', function()
            for _, bad in ipairs({ nil, '', 'x', '0', '51', '2.5' }) do
                local opts, key = GuardBenchLogic.parseRun({ '10', '10', bad, 'pass' })
                assert.is_nil(opts)
                assert.are.equal('perSecond', key)
            end
        end)

        it('rejects missing or unknown scenario with key scenario', function()
            for _, bad in ipairs({ nil, '', 'block', 'enforce', 'PASS' }) do
                local opts, key = GuardBenchLogic.parseRun({ '10', '10', '2', bad })
                assert.is_nil(opts)
                assert.are.equal('scenario', key)
            end
        end)
    end)

    describe('parseMicro', function()
        it('accepts valid call counts from 1000 to 1000000', function()
            assert.are.equal(1000, GuardBenchLogic.parseMicro({ '1000' }))
            assert.are.equal(50000, GuardBenchLogic.parseMicro({ '50000' }))
            assert.are.equal(1000000, GuardBenchLogic.parseMicro({ '1000000' }))
        end)

        it('rejects missing, non-integer, or out-of-range calls with key calls', function()
            for _, bad in ipairs({ nil, '', 'abc', '999', '1000001', '-5', '1000.5' }) do
                local calls, key = GuardBenchLogic.parseMicro({ bad })
                assert.is_nil(calls)
                assert.are.equal('calls', key)
            end
            local calls, key = GuardBenchLogic.parseMicro(nil)
            assert.is_nil(calls)
            assert.are.equal('calls', key)
        end)
    end)

    describe('newTicker', function()
        it('carries fractional calls for 1 player x 2/s (0.1/tick -> 1 every 10 ticks)', function()
            local ticker = GuardBenchLogic.newTicker(1, 2)
            local counts = {}
            local total = 0
            for tick = 1, 20 do
                local n = ticker:next()
                counts[tick] = n
                total = total + n
            end
            assert.are.equal(2, total)
            for tick = 1, 9 do
                assert.are.equal(0, counts[tick])
            end
            assert.are.equal(1, counts[10])
            for tick = 11, 19 do
                assert.are.equal(0, counts[tick])
            end
            assert.are.equal(1, counts[20])
        end)

        it('produces exact total calls == players * perSecond over 20 ticks', function()
            for _, case in ipairs({ { 32, 10 }, { 3, 7 }, { 64, 2 }, { 128, 50 } }) do
                local players, perSecond = case[1], case[2]
                local ticker = GuardBenchLogic.newTicker(players, perSecond)
                local total = 0
                for _ = 1, 20 do
                    total = total + ticker:next()
                end
                assert.are.equal(players * perSecond, total)
            end
        end)
    end)

    describe('nextPlayer', function()
        it('cycles round-robin across 1..players', function()
            local seq = {}
            local idx = 0
            for i = 1, 7 do
                idx = GuardBenchLogic.nextPlayer(idx, 3)
                seq[i] = idx
            end
            assert.are.same({ 1, 2, 3, 1, 2, 3, 1 }, seq)
        end)
    end)

    describe('rateFor', function()
        it('returns pass and flood rate options', function()
            assert.are.same({ max = 20, windowMs = 1000 }, GuardBenchLogic.rateFor('pass', 10))
            assert.are.same({ max = 1, windowMs = 60000 }, GuardBenchLogic.rateFor('flood', 10))
        end)
    end)

    describe('line formatters', function()
        it('formats startLine', function()
            local line = GuardBenchLogic.startLine({
                players = 32,
                seconds = 60,
                perSecond = 10,
                scenario = 'pass',
            })
            assert.are.equal('start players=32 seconds=60 perSecond=10 scenario=pass', line)
        end)

        it('formats resultLine with 3 decimals', function()
            local line = GuardBenchLogic.resultLine({
                players = 32,
                seconds = 10,
                perSecond = 5,
                scenario = 'flood',
                calls = 1600,
                handled = 1600,
                cpuMs = 12.8,
                worstTickMs = 0.375,
                ticks = 200,
            })
            assert.are.equal(
                'result players=32 perSecond=5 scenario=flood calls=1600 handled=1600 cpu_ms=12.800 ms_per_s=1.280 us_per_call=8.000 worst_tick_ms=0.375 ticks=200',
                line
            )
        end)

        it('formats microLine with 3 decimals', function()
            local line = GuardBenchLogic.microLine(10000, 25.0)
            assert.are.equal('micro calls=10000 cpu_ms=25.000 us_per_call=2.500', line)
        end)
    end)
end)
