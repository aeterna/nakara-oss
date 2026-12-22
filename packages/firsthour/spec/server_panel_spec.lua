-- server_panel_spec.lua -- aeterna_firsthour uikit checklist panel under the devkit harness
-- (docs/specs/aeterna_firsthour.md § NUI messages, § Commands and keys, § Progress, § Reward;
-- docs/specs/aeterna_uikit.md § Panels (server), § Menu).

local natives = require('helpers.natives')
local resource = require('helpers.resource')

local HERE = debug.getinfo(1, 'S').source:match('^@(.*)/[^/]*$') or '.'
local DIR = HERE .. '/..'
local CORE_VALIDATE = DIR .. '/../core/shared/logic/validate.lua'
local UIKIT_LOGIC = DIR .. '/../uikit/shared/logic/uikit.lua'

-- Read the icon names uikit accepts without leaving its module behind in the spec's globals.
local function uikitIcons()
    local saved = UikitLogic
    local ok, err = pcall(function() assert(loadfile(UIKIT_LOGIC))() end)
    local icons = ok and UikitLogic.ICONS or nil
    UikitLogic = saved
    assert(ok, err)
    return icons
end

local function translate(key, vars)
    local text = (Locales and Locales.en and Locales.en[key]) or key
    if type(vars) == 'table' then
        text = text:gsub('{([%w_]+)}', function(k)
            local value = vars[k]
            return value ~= nil and tostring(value) or ('{' .. k .. '}')
        end)
    end
    return text
end

local function setup(opts)
    opts = opts or {}
    natives.reset({ resource = 'aeterna_firsthour', side = 'server', now = opts.now or 1000 * 1000 })

    local logs = { debug = {}, info = {}, warn = {}, error = {} }
    local buckets = {}

    local core = {
        log = {
            debug = function(msg, fields) logs.debug[#logs.debug + 1] = { msg = msg, fields = fields } end,
            info = function(msg, fields) logs.info[#logs.info + 1] = { msg = msg, fields = fields } end,
            warn = function(msg, fields) logs.warn[#logs.warn + 1] = { msg = msg, fields = fields } end,
            error = function(msg, fields) logs.error[#logs.error + 1] = { msg = msg, fields = fields } end,
        },
        t = translate,
        time = { now = function() return math.floor(natives.now() / 1000) end },
        rateLimit = function(src, key, max, windowMs)
            local bucket = tostring(src) .. ':' .. tostring(key)
            local list, nowMs, kept = buckets[bucket] or {}, natives.now(), {}
            for i = 1, #list do
                if list[i] > nowMs - windowMs then
                    kept[#kept + 1] = list[i]
                end
            end
            if #kept >= max then
                buckets[bucket] = kept
                return false
            end
            kept[#kept + 1] = nowMs
            buckets[bucket] = kept
            return true
        end,
        can = function() return false end,
        yes = function(value) return value == true or value == 1 end,
        fw = {
            ready = function() return true end,
            name = function() return 'qbx' end,
            player = function(src)
                return { citizenid = 'c' .. tostring(src), job = { name = 'unemployed' } }
            end,
            item = { count = function() return 0 end, add = function() return true end },
            money = { add = function() return true end },
        },
    }

    _G.AeternaCore = core
    natives.track_global('AeternaCore')
    assert(loadfile(CORE_VALIDATE))()

    natives.stub('RegisterCommand', function(name, fn) end)
    natives.stub('GetPlayerPed', function(src) return tonumber(src) end)
    natives.stub('GetPlayerIdentifierByType', function() return nil end)
    natives.stub('IsPlayerAceAllowed', function() return false end)

    local opens, menuEntries, closes, updates = {}, {}, {}, {}
    natives.stub_export('aeterna_uikit', 'open', function(src, spec)
        opens[#opens + 1] = { src = src, spec = spec }
        return 'p' .. tostring(#opens)
    end)
    natives.stub_export('aeterna_uikit', 'addMenuEntry', function(entry)
        menuEntries[#menuEntries + 1] = entry
        return true
    end)
    natives.stub_export('aeterna_uikit', 'update', function(src, panelId, patch)
        updates[#updates + 1] = { src = src, panelId = panelId, patch = patch }
        return true
    end)
    natives.stub_export('aeterna_uikit', 'close', function(src, panelId)
        closes[#closes + 1] = { src = src, panelId = panelId }
        return true
    end)
    natives.stub_export('aeterna_core', 'addSelftest', function(name) return name end)
    natives.stub_export('aeterna_core', 'reportSelftest', function() return true end)

    local res = resource.load_resource(DIR, 'server', {
        skip = { ['@aeterna_core/import.lua'] = true },
    })
    return {
        core = core,
        logs = logs,
        res = res,
        opens = opens,
        menuEntries = menuEntries,
        closes = closes,
        updates = updates,
    }
end

local function who(src)
    return 'cid:c' .. tostring(src)
end

local function joinPath()
    Config.existingGraceHours = 0
    natives.set_kvp(FirsthourStore.INSTALLED, '0')
    natives.fire('aeterna_core:fw:playerLoaded', 1)
end

local function blockOfType(spec, kind)
    for i = 1, #spec.blocks do
        if spec.blocks[i].type == kind then
            return spec.blocks[i]
        end
    end
    return nil
end

local function openSpec(panel)
    assert.is_truthy(panel)
    assert.are.equal(1, #panel.opens)
    return panel.opens[1].spec
end

describe('aeterna_firsthour uikit checklist panel', function()
    it('lists every step with done, current and later state', function()
        local h = setup()
        local record = FirsthourProgress.create(0, Config.steps)
        record.done = { 'arrive', 'phone' }
        record.step = 3
        record.stepId = 'checklist'
        FirsthourStore.save(who(1), record)

        local panelId = FirsthourPanel.open(1)
        assert.is_truthy(panelId)

        local spec = openSpec(h)
        assert.are.equal('md', spec.size)
        assert.are.equal('Your first hour', spec.title)

        local list = blockOfType(spec, 'list')
        assert.is_truthy(list)
        assert.are.equal(#Config.steps, #list.items)
        assert.are.equal('Look around', list.items[1].label)
        assert.are.equal('Done', list.items[1].meta)
        assert.are.equal('check', list.items[1].icon)
        assert.are.equal('Done', list.items[2].meta)
        assert.are.equal('Now', list.items[3].meta)
        assert.are.equal('Visit the job centre', list.items[4].label)
        assert.are.equal('Later', list.items[4].meta)
        assert.are.equal('Later', list.items[5].meta)
        assert.is_nil(list.items[4].icon)

        local text = blockOfType(spec, 'text')
        assert.is_truthy(text)
        assert.is_truthy(text.label:find('Reward:', 1, true))
        assert.is_truthy(text.label:find('500', 1, true))

        local buttons = blockOfType(spec, 'buttons')
        assert.is_truthy(buttons)
        assert.are.equal(1, #buttons.items)
        assert.are.equal('skip', buttons.items[1].id)
        assert.are.equal('Skip the path', buttons.items[1].label)
        assert.are.equal('danger', buttons.items[1].variant)
    end)

    it('has no skip button when the path is finished', function()
        local h = setup()
        local record = FirsthourProgress.create(0, Config.steps)
        for i = 1, #Config.steps do
            record.done[i] = Config.steps[i].id
        end
        record.state = 'done'
        record.step = #Config.steps
        FirsthourStore.save(who(1), record)

        FirsthourPanel.open(1)

        local spec = openSpec(h)
        assert.is_nil(blockOfType(spec, 'buttons'))
        local list = blockOfType(spec, 'list')
        for i = 1, #list.items do
            assert.are.equal('Done', list.items[i].meta)
        end
    end)

    it('has no skip button when skipping is disabled', function()
        local h = setup()
        Config.allowSkip = false
        local record = FirsthourProgress.create(0, Config.steps)
        FirsthourStore.save(who(1), record)

        FirsthourPanel.open(1)

        local spec = openSpec(h)
        assert.is_nil(blockOfType(spec, 'buttons'))
    end)

    it('sends cl:confirmSkip to the panel owner only and forgets a closed panel', function()
        setup()
        joinPath()
        local panelId = FirsthourPanel.open(1)
        assert.is_truthy(panelId)

        natives.fire('aeterna_uikit:action', 1, {
            owner = 'aeterna_firsthour', panelId = panelId, action = 'skip', values = {},
        })
        local sent = natives.emitted('client', 'aeterna_firsthour:cl:confirmSkip')
        assert.are.equal(1, #sent)
        assert.are.equal(1, sent[1].target)

        -- Another player cannot reuse this panelId.
        natives.fire('aeterna_uikit:action', 2, {
            owner = 'aeterna_firsthour', panelId = panelId, action = 'skip', values = {},
        })
        assert.are.equal(1, #natives.emitted('client', 'aeterna_firsthour:cl:confirmSkip'))

        natives.fire('aeterna_uikit:action', 1, {
            owner = 'aeterna_firsthour', panelId = panelId, action = '__close', values = {},
        })
        natives.fire('aeterna_uikit:action', 1, {
            owner = 'aeterna_firsthour', panelId = panelId, action = 'skip', values = {},
        })
        assert.are.equal(1, #natives.emitted('client', 'aeterna_firsthour:cl:confirmSkip'))
    end)

    it("ignores another resource's action", function()
        local h = setup()
        joinPath()
        local panelId = FirsthourPanel.open(1)
        assert.is_truthy(panelId)

        natives.fire('aeterna_uikit:action', 1, {
            owner = 'other_resource', panelId = panelId, action = 'skip', values = {},
        })

        assert.are.equal(0, #natives.emitted('client', 'aeterna_firsthour:cl:confirmSkip'))
        assert.are.equal(1, #h.opens)
    end)

    it('opens from the uikit menu for a player on the path only', function()
        local h = setup()
        joinPath()

        assert.are.equal(1, #h.menuEntries)
        assert.are.equal('firsthour', h.menuEntries[1].id)
        assert.are.equal('First hour', h.menuEntries[1].label)
        assert.are.equal('check', h.menuEntries[1].icon)
        assert.are.equal(20, h.menuEntries[1].order)

        local before = #h.opens
        natives.fire('aeterna_uikit:menu', 1, { owner = 'aeterna_firsthour', id = 'firsthour' })
        assert.are.equal(before + 1, #h.opens)
        assert.are.equal(1, h.opens[#h.opens].src)

        -- No record for player 2: nothing opens.
        natives.fire('aeterna_uikit:menu', 2, { owner = 'aeterna_firsthour', id = 'firsthour' })
        assert.are.equal(before + 1, #h.opens)

        -- A different id or owner is not this package's entry.
        natives.fire('aeterna_uikit:menu', 1, { owner = 'aeterna_firsthour', id = 'other' })
        natives.fire('aeterna_uikit:menu', 1, { owner = 'other_resource', id = 'firsthour' })
        assert.are.equal(before + 1, #h.opens)
    end)

    it('uses a menu icon that uikit accepts', function()
        local h = setup()
        assert.are.equal(1, #h.menuEntries)
        local icon = h.menuEntries[1].icon
        assert.is_true(uikitIcons()[icon])
        assert.are.equal('check', icon)
    end)

    it('keeps hello state-only without an open flag', function()
        local h = setup()
        joinPath()
        local stateBefore = #natives.emitted('client', 'aeterna_firsthour:cl:state')
        local opensBefore = #h.opens

        natives.fire_net('aeterna_firsthour:sv:hello', 1)
        assert.are.equal(opensBefore, #h.opens)
        assert.are.equal(stateBefore + 1, #natives.emitted('client', 'aeterna_firsthour:cl:state'))

        natives.advance(5000)
        natives.fire_net('aeterna_firsthour:sv:hello', 1, { open = 'yes' })
        natives.advance(5000)
        natives.fire_net('aeterna_firsthour:sv:hello', 1, { open = false })
        assert.are.equal(opensBefore, #h.opens)
    end)

    it('opens on hello with { open = true }', function()
        local h = setup()
        joinPath()
        local before = #h.opens

        natives.fire_net('aeterna_firsthour:sv:hello', 1, { open = true })

        assert.are.equal(before + 1, #h.opens)
        assert.are.equal(1, h.opens[#h.opens].src)
        local list = blockOfType(h.opens[#h.opens].spec, 'list')
        assert.are.equal(#Config.steps, #list.items)
    end)
end)
