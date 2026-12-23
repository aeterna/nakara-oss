-- spec/hudkit_03_spec.lua -- Kit 0.3 leftovers: Config.hideBaseBars on every frame and the seatbelt local event.

local natives = require('helpers.natives')
local resource = require('helpers.resource')

local HERE = debug.getinfo(1, 'S').source:match('^@(.*)/[^/]*$') or '.'
local DIR = HERE .. '/..'

local function shipped_config(overrides)
    local cfg = {
        tick = 200,
        low = 20,
        needs = { 'hunger', 'thirst', 'stress' },
        speedUnit = 'kmh',
        minimap = { mode = 'always' },
        hideBaseBars = true,
        barStyle = 'bar',
        compass = { enabled = true, span = 120 },
        voice = { enabled = true },
        seatbelt = { enabled = true },
    }
    for k, v in pairs(overrides or {}) do cfg[k] = v end
    return cfg
end

-- Loads the client side with the natives these tests read. BOOL natives may return 1 on FXServer Enhanced.
local function load_client(opts)
    opts = opts or {}
    natives.reset({ side = 'client', resource = 'aeterna_hudkit' })
    natives.spy('RegisterCommand')
    natives.spy('RegisterNUICallback')
    local ctx = { ui = natives.spy('SendNUIMessage'), invoker = opts.invoker }
    ctx.inVehicle = opts.inVehicle == true

    natives.stub('GetInvokingResource', function() return ctx.invoker end)
    natives.stub('GetResourceState', function(name)
        if name == 'pma-voice' then return 'missing' end
        return 'started'
    end)
    natives.stub('GetPlayerServerId', function() return 7 end)
    natives.stub('LocalPlayer', { state = {} })
    natives.stub('NetworkIsPlayerTalking', function() return false end)
    natives.stub('IsPedInAnyVehicle', function()
        if opts.boolOne then return ctx.inVehicle and 1 or 0 end
        return ctx.inVehicle
    end)
    natives.stub('GetVehiclePedIsIn', function() return ctx.inVehicle and 50 or 0 end)

    ctx.scaleform = {
        begin = natives.spy('BeginScaleformMovieMethod'),
        int = natives.spy('ScaleformMovieMethodAddParamInt'),
        finish = natives.spy('EndScaleformMovieMethod'),
    }
    natives.stub('RequestScaleformMovie', function() return 77 end)
    natives.stub('HasScaleformMovieLoaded', function() return true end)
    natives.spy('SetScaleformMovieAsNoLongerNeeded')

    local loadOpts = {}
    if opts.config then
        natives.stub('Config', opts.config)
        loadOpts.skip = { ['config.lua'] = true }
    end
    ctx.res = resource.load_resource(DIR, 'client', loadOpts)

    function ctx.messages(msgType)
        local out = {}
        for _, call in ipairs(ctx.ui) do
            local msg = call[1]
            if type(msg) == 'table' and msg.type == msgType then out[#out + 1] = msg end
        end
        return out
    end

    function ctx.last(msgType)
        local list = ctx.messages(msgType)
        return list[#list]
    end

    return ctx
end

describe('aeterna_hudkit 0.3 leftovers', function()
    describe('Config.hideBaseBars', function()
        it('calls SETUP_HEALTH_ARMOUR with type 3 every frame while it is true', function()
            local ctx = load_client({ config = shipped_config({ hideBaseBars = true }) })
            natives.advance(5)

            local calls = ctx.scaleform.begin
            assert.is_true(#calls >= 2, 'expected the base bars to be hidden on more than one frame')
            for _, call in ipairs(calls) do
                assert.are.equal('SETUP_HEALTH_ARMOUR', call[2])
            end
            for _, call in ipairs(ctx.scaleform.int) do
                assert.are.equal(3, call[1])
            end

            local before = #calls
            natives.advance(1)
            assert.is_true(#calls > before, 'expected another hide call on the next frame')
        end)

        it('does nothing while it is false', function()
            local ctx = load_client({ config = shipped_config({ hideBaseBars = false }) })
            natives.advance(1500)
            assert.are.equal(0, #ctx.scaleform.begin)
        end)
    end)

    describe('aeterna_hudkit:seatbelt', function()
        it('shows on, off and nil in a vehicle and keeps the state when a BOOL native returns 1', function()
            local ctx = load_client({ invoker = 'belt_res', inVehicle = true, boolOne = true })

            natives.fire('aeterna_hudkit:seatbelt', { on = true })
            assert.is_true(ctx.last('hud:seatbelt').state)
            natives.advance(250)
            assert.is_true(ctx.last('hud:seatbelt').state)

            natives.fire('aeterna_hudkit:seatbelt', { on = false })
            assert.is_false(ctx.last('hud:seatbelt').state)
            natives.advance(250)
            assert.is_false(ctx.last('hud:seatbelt').state)

            natives.fire('aeterna_hudkit:seatbelt', nil)
            assert.is_nil(ctx.last('hud:seatbelt').state)

            -- Outside a vehicle the icon is hidden even after a resource set it.
            natives.fire('aeterna_hudkit:seatbelt', { on = true })
            ctx.inVehicle = false
            natives.advance(250)
            assert.is_nil(ctx.last('hud:seatbelt').state)
        end)

        it('refuses an event with no invoking resource and does not trust payload.owner', function()
            local ctx = load_client({ inVehicle = true })
            natives.fire('aeterna_hudkit:seatbelt', { on = true, owner = 'spoofed_res' })
            natives.advance(250)
            for _, msg in ipairs(ctx.messages('hud:seatbelt')) do
                assert.is_nil(msg.state)
            end
        end)

        it('lets only the owner hide it with nil', function()
            local ctx = load_client({ invoker = 'res_a', inVehicle = true })
            natives.fire('aeterna_hudkit:seatbelt', { on = true })
            assert.is_true(ctx.last('hud:seatbelt').state)

            ctx.invoker = 'res_b'
            natives.fire('aeterna_hudkit:seatbelt', nil)
            assert.is_true(ctx.last('hud:seatbelt').state)

            ctx.invoker = 'res_a'
            natives.fire('aeterna_hudkit:seatbelt', nil)
            assert.is_nil(ctx.last('hud:seatbelt').state)
        end)

        it('never shows the icon when Config.seatbelt.enabled is false', function()
            local ctx = load_client({ invoker = 'belt_res', inVehicle = true,
                config = shipped_config({ seatbelt = { enabled = false } }) })
            natives.fire('aeterna_hudkit:seatbelt', { on = true })
            natives.advance(250)
            for _, msg in ipairs(ctx.messages('hud:seatbelt')) do
                assert.is_nil(msg.state)
            end
        end)
    end)
end)
