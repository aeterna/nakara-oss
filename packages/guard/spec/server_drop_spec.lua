-- server_drop_spec.lua -- O6 disconnect message in server/drop.lua and lib/server.lua
-- (docs/specs/aeterna_guard.md § Disconnect message (O6), § Tests 0.2 wave 2 item 20).

local natives = require('helpers.natives')

local CORE = 'packages/core/import.lua'
local CONFIG = 'packages/guard/config.lua'
local EN = 'packages/guard/locales/en.lua'
local TH = 'packages/guard/locales/th.lua'
local DROP = 'packages/guard/server/drop.lua'
local LIB = 'packages/guard/lib/server.lua'

local function resetGlobals()
    local globals = { 'AeternaCore', 'AeternaCoreLogic', 'Locales', 'Config', 'AeternaGuard' }
    for i = 1, #globals do
        rawset(_G, globals[i], nil)
    end
end

local function bootServer(opts)
    opts = opts or {}
    natives.reset({
        resource = 'aeterna_guard',
        side = 'server',
        convars = opts.convars or {},
        players = opts.players or { [1] = 'Alice' },
    })
    resetGlobals()

    assert(loadfile(CORE))()
    assert(loadfile(EN))()
    assert(loadfile(TH))()
    assert(loadfile(CONFIG))()
    if opts.contact ~= nil then
        Config.drop = { contact = opts.contact }
    elseif opts.dropConfig ~= nil then
        Config.drop = opts.dropConfig
    end

    local errors = {}
    if opts.captureError then
        AeternaCore.log.error = function(msg)
            errors[#errors + 1] = msg
        end
    end

    assert(loadfile(DROP))()

    natives.track_global('AeternaCore')
    natives.track_global('AeternaCoreLogic')
    natives.track_global('Locales')
    natives.track_global('Config')
    return {
        dropText = function(id)
            return exports.aeterna_guard:dropText(id)
        end,
        errors = errors,
    }
end

local function bootCaller(opts)
    opts = opts or {}
    natives.reset({
        resource = 'demo_resource',
        side = 'server',
        convars = opts.convars or {},
        players = opts.players or { [1] = 'Alice' },
    })
    resetGlobals()

    assert(loadfile(CORE))()
    local guard = assert(loadfile(LIB))()

    natives.track_global('AeternaCore')
    natives.track_global('AeternaCoreLogic')
    natives.track_global('Locales')
    natives.track_global('AeternaGuard')
    return guard
end

local function capturePrint(fn)
    local previous = rawget(_G, 'print')
    local prints = {}
    rawset(_G, 'print', function(...)
        local parts = {}
        for i = 1, select('#', ...) do
            parts[#parts + 1] = tostring(select(i, ...))
        end
        prints[#prints + 1] = table.concat(parts, ' ')
    end)
    local ok, err = pcall(fn)
    rawset(_G, 'print', previous)
    if not ok then
        error(err, 0)
    end
    return prints
end

describe('server/drop.lua dropText', function()
    it('builds the message with code and no contact when Config.drop.contact is empty', function()
        local env = bootServer()
        assert.are.equal("You were disconnected by the server's protection. Code: g42.", env.dropText('g42'))
    end)

    it('appends the contact line when Config.drop.contact is set', function()
        local env = bootServer({ contact = 'discord.gg/nakara' })
        assert.are.equal(
            "You were disconnected by the server's protection. Code: g42. Contact staff: discord.gg/nakara",
            env.dropText('g42')
        )
    end)

    it('uses the Thai locale strings when aeterna_locale is th', function()
        local env = bootServer({
            convars = { aeterna_locale = 'th' },
            contact = 'discord.gg/nakara',
        })
        assert.are.equal(
            'คุณถูกตัดการเชื่อมต่อโดยระบบป้องกันของเซิร์ฟเวอร์ รหัส: g42 ติดต่อทีมงาน: discord.gg/nakara',
            env.dropText('g42')
        )
    end)

    it('uses the no-code message when id is nil or not a string', function()
        local env = bootServer({ contact = 'open #support' })
        assert.are.equal(
            "You were disconnected by the server's protection. Contact staff: open #support",
            env.dropText(nil)
        )
        assert.are.equal(
            "You were disconnected by the server's protection. Contact staff: open #support",
            env.dropText(123)
        )

        local noContact = bootServer()
        assert.are.equal("You were disconnected by the server's protection.", noContact.dropText(nil))
    end)

    it('caps total length at 250 bytes and cuts contact first on UTF-8 boundaries', function()
        local env = bootServer({
            convars = { aeterna_locale = 'th' },
            contact = ('ก'):rep(120),
        })
        local msg = env.dropText('g123')
        assert.is_true(#msg <= 250)
        assert.is_truthy(msg:find('รหัส: g123', 1, true))
        assert.is_truthy(msg:find('ติดต่อทีมงาน:', 1, true))
        -- Every remaining Thai character is a complete 3-byte UTF-8 sequence.
        local tail = msg:match('ติดต่อทีมงาน: (.*)$')
        assert.is_string(tail)
        assert.are.equal(0, #tail % 3)

        -- With combining marks at the 250-byte cap, only the contact is cut.
        local envMarks = bootServer({
            convars = { aeterna_locale = 'th' },
            contact = ('กั'):rep(120),
        })
        local msgMarks = envMarks.dropText('g123')
        assert.is_true(#msgMarks <= 250)
        local expectedHead = 'คุณถูกตัดการเชื่อมต่อโดยระบบป้องกันของเซิร์ฟเวอร์ รหัส: g123'
        assert.are.equal(expectedHead, msgMarks:sub(1, #expectedHead))
        local tailMarks = msgMarks:match('ติดต่อทีมงาน: (.*)$')
        assert.is_string(tailMarks)
        assert.is_true(#tailMarks > 0)
        assert.are.equal(0, #tailMarks % 3)
    end)

    it('cleans Config.drop.contact to 120 visible characters and resets invalid types', function()
        local cleaned = bootServer({ contact = '  hello\nworld ' .. ('x'):rep(130) .. '  ' })
        assert.are.equal(120, AeternaCore.text.len(Config.drop.contact))
        assert.is_nil(Config.drop.contact:find('\n', 1, true))

        local prints = capturePrint(function()
            bootServer({ contact = 12345 })
        end)
        assert.are.equal(1, #prints)
        assert.are.equal('', Config.drop.contact)

        local errEnv
        capturePrint(function()
            errEnv = bootServer({ dropConfig = 'bad', captureError = true })
        end)
        assert.are.equal(1, #errEnv.errors)
        assert.are.equal('', Config.drop.contact)
    end)
end)

describe('AeternaGuard.drop disconnect text', function()
    it('passes the record id to dropText and never puts the rule detail in DropPlayer', function()
        local guard = bootCaller()
        natives.stub_export('aeterna_guard', 'append', function()
            return 'g99'
        end)
        local seenId
        natives.stub_export('aeterna_guard', 'dropText', function(id)
            seenId = id
            return "You were disconnected by the server's protection. Code: " .. tostring(id) .. '.'
        end)

        assert.is_true(guard.drop(1, 'rate 10/10000'))
        assert.are.equal('g99', seenId)

        local drops = natives.emitted('local', 'DropPlayer')
        assert.are.equal(1, #drops)
        assert.are.equal(1, drops[1].target)
        assert.are.equal("You were disconnected by the server's protection. Code: g99.", drops[1].args[1])
        assert.is_nil(drops[1].args[1]:find('rate 10/10000', 1, true))
    end)

    it('falls back to the fixed English no-code sentence when dropText fails or is missing', function()
        local guard = bootCaller()
        natives.stub_export('aeterna_guard', 'dropText', function()
            error('boom')
        end)

        assert.is_true(guard.drop(1, 'secret rule detail'))

        local drops = natives.emitted('local', 'DropPlayer')
        assert.are.equal(1, #drops)
        assert.are.equal("You were disconnected by the server's protection.", drops[1].args[1])
        assert.is_nil(drops[1].args[1]:find('secret rule detail', 1, true))
    end)
end)
