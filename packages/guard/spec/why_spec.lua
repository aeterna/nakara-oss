-- why_spec.lua -- busted tests for aeterna_guard_why (O5, test item 19).

local natives = require('helpers.natives')

local HERE = debug.getinfo(1, 'S').source:match('^@(.*)/[^/]*$') or '.'
local GUARD_DIR = HERE .. '/..'
local CORE_DIR = GUARD_DIR .. '/../core'

local function run_file(path)
    return assert(loadfile(path))()
end

describe('aeterna_guard_why (O5)', function()
    local registered
    local messages
    local ace_allowed

    local function load_guard(lang)
        natives.reset({
            resource = 'aeterna_guard',
            side = 'server',
            convars = { aeterna_locale = lang or 'en' },
            players = { [1] = 'Alice' },
        })
        registered = {}
        messages = {}
        ace_allowed = false

        natives.stub('RegisterCommand', function(name, fn)
            registered[name] = fn
        end)
        natives.stub('IsPlayerAceAllowed', function(_src, _ace)
            return ace_allowed
        end)
        natives.stub('GetPlayerIdentifiers', function(src)
            if tonumber(src) == 1 then
                return { 'license:secret123456' }
            end
            return {}
        end)

        run_file(CORE_DIR .. '/import.lua')
        run_file(GUARD_DIR .. '/locales/en.lua')
        run_file(GUARD_DIR .. '/locales/th.lua')
        run_file(GUARD_DIR .. '/config.lua')
        run_file(GUARD_DIR .. '/lib/server.lua')
        run_file(GUARD_DIR .. '/server/audit.lua')
        run_file(GUARD_DIR .. '/server/commands.lua')
    end

    local function run_why(src, args)
        messages = {}
        if tonumber(src) == 0 then
            local orig_print = print
            _G.print = function(msg)
                messages[#messages + 1] = msg
            end
            local ok, err = pcall(registered['aeterna_guard_why'], src, args)
            _G.print = orig_print
            if not ok then error(err, 0) end
            return messages
        end
        registered['aeterna_guard_why'](src, args)
        local emitted = natives.emitted('client', 'chat:addMessage')
        for i = 1, #emitted do
            if emitted[i].target == src then
                messages[#messages + 1] = emitted[i].args[1].args[1]
            end
        end
        return messages
    end

    before_each(function()
        load_guard('en')
    end)

    it('registers aeterna_guard_why as an admin-tier command', function()
        assert.is_function(registered['aeterna_guard_why'])
        ace_allowed = false
        local out = run_why(1, { 'g1' })
        assert.are.equal(1, #out)
        assert.are.equal(Locales.en['guard.command.denied'], out[1])
    end)

    it('prints usage on missing or blank id', function()
        assert.are.same({ Locales.en['guard.why.usage'] }, run_why(0, {}))
        assert.are.same({ Locales.en['guard.why.usage'] }, run_why(0, { '' }))
        assert.are.same({ Locales.en['guard.why.usage'] }, run_why(0, { '   ' }))
    end)

    it('prints guard.why.none for an unknown id', function()
        local out = run_why(0, { 'g999' })
        assert.are.equal(1, #out)
        assert.are.equal(AeternaCore.t('guard.why.none', { id = 'g999' }), out[1])
    end)

    it('prints 4 lines in order for a record with measure and windowMs (never exposing license)', function()
        local id = GuardAudit.append({
            at = 1700000000,
            check = 'entity',
            mode = 'enforce',
            action = 'blocked',
            src = 1,
            name = 'Alice',
            license = 'license:secret123456',
            resource = 'aeterna_guard',
            subject = 'entity',
            detail = 'count 31/30',
            value = 31,
            limit = 30,
            windowMs = 10000,
        })
        ace_allowed = true
        local out = run_why(1, { id })
        assert.are.equal(4, #out)
        assert.are.equal(id .. ' 1700000000 entity enforce blocked src 1 Alice resource aeterna_guard', out[1])
        assert.are.equal('measured 31 of 30 in 10 s', out[2])
        assert.are.equal(Locales.en['guard.why.reason.entity'], out[3])
        assert.are.equal(Locales.en['guard.why.fix.entity'], out[4])
        for i = 1, #out do
            assert.is_nil(out[i]:find('secret123456', 1, true))
        end
    end)

    it('omits window seconds when windowMs is absent', function()
        local id = GuardAudit.append({
            at = 1700000001,
            check = 'money',
            mode = 'observe',
            action = 'recorded',
            src = 1,
            name = 'Alice',
            resource = 'my_job',
            subject = 'cash',
            detail = 'perCall 60000/50000',
            value = 60000,
            limit = 50000,
        })
        local out = run_why(0, { id })
        assert.are.equal(4, #out)
        assert.are.equal('measured 60000 of 50000', out[2])
        assert.are.equal(Locales.en['guard.why.reason.money'], out[3])
        assert.are.equal(Locales.en['guard.why.fix.money'], out[4])
    end)

    it('prints guard.why.detail when measure is absent', function()
        local id = GuardAudit.append({
            at = 1700000002,
            check = 'event',
            mode = 'observe',
            action = 'blocked',
            src = 1,
            name = 'Alice',
            resource = 'my_shop',
            subject = 'shop:buy',
            detail = 'amount: min 1',
        })
        local out = run_why(0, { id })
        assert.are.equal(4, #out)
        assert.are.equal('detail: amount: min 1', out[2])
        assert.are.equal(Locales.en['guard.why.reason.event'], out[3])
        assert.are.equal(Locales.en['guard.why.fix.event'], out[4])
    end)

    it('prints guard.why.bypassed instead of fix when action is bypassed', function()
        local id = GuardAudit.append({
            at = 1700000003,
            check = 'command',
            mode = 'enforce',
            action = 'bypassed',
            src = 1,
            name = 'Alice',
            resource = 'my_admin',
            subject = 'kick',
            detail = 'rate 5/10000 via ace',
            value = 6,
            limit = 5,
            windowMs = 10000,
        })
        local out = run_why(0, { id })
        assert.are.equal(4, #out)
        assert.are.equal('measured 6 of 5 in 10 s', out[2])
        assert.are.equal(Locales.en['guard.why.reason.command'], out[3])
        assert.are.equal('This was let through by a bypass (ace).', out[4])
    end)

    it('falls back to .other reason and fix for unknown check names', function()
        local id = GuardAudit.append({
            at = 1700000004,
            check = 'custom_check',
            mode = 'observe',
            action = 'recorded',
            src = 1,
            name = 'Alice',
            resource = 'my_res',
            subject = 'custom',
            detail = 'custom rule failed',
        })
        local out = run_why(0, { id })
        assert.are.equal(4, #out)
        assert.are.equal(Locales.en['guard.why.reason.other'], out[3])
        assert.are.equal(Locales.en['guard.why.fix.other'], out[4])
    end)

    it('has reason and fix keys for every check in both en and th locales without numbers', function()
        local checks = {
            'event', 'explosion', 'entity', 'entity_model',
            'money', 'command', 'watchdog', 'exempt', 'other',
        }
        local core_keys = {
            'guard.why.usage', 'guard.why.none', 'guard.why.head',
            'guard.why.measure', 'guard.why.window', 'guard.why.detail', 'guard.why.bypassed',
        }
        for _, lang in ipairs({ 'en', 'th' }) do
            local tbl = Locales[lang]
            assert.is_table(tbl)
            for _, key in ipairs(core_keys) do
                assert.is_string(tbl[key], lang .. ' missing ' .. key)
                assert.is_true(#tbl[key] > 0, lang .. ' empty ' .. key)
            end
            for _, check in ipairs(checks) do
                local rkey = 'guard.why.reason.' .. check
                local fkey = 'guard.why.fix.' .. check
                assert.is_string(tbl[rkey], lang .. ' missing ' .. rkey)
                assert.is_string(tbl[fkey], lang .. ' missing ' .. fkey)
                assert.is_true(#tbl[rkey] > 0, lang .. ' empty ' .. rkey)
                assert.is_true(#tbl[fkey] > 0, lang .. ' empty ' .. fkey)
                assert.is_nil(tbl[rkey]:match('%d'), lang .. ' ' .. rkey .. ' must not contain numbers')
                assert.is_nil(tbl[fkey]:match('%d'), lang .. ' ' .. fkey .. ' must not contain numbers')
            end
        end
    end)
end)
