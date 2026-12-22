-- spec/hudkit_04_spec.lua -- W3 C: hunger and thirst from esx_status on ESX.

local natives = require('helpers.natives')
local resource = require('helpers.resource')

local HERE = debug.getinfo(1, 'S').source:match('^@(.*)/[^/]*$') or '.'
local DIR = HERE .. '/..'

local function load_client(playerState)
    natives.reset({ side = 'client', resource = 'aeterna_hudkit' })
    natives.spy('RegisterCommand')
    natives.spy('RegisterKeyMapping')
    natives.spy('RegisterNUICallback')
    local ui = natives.spy('SendNUIMessage')
    local bagHandlers = {}
    natives.stub('AddStateBagChangeHandler', function(key, _, fn)
        bagHandlers[#bagHandlers + 1] = { key = key, fn = fn }
        return #bagHandlers
    end)
    natives.stub('RemoveStateBagChangeHandler', function() end)
    natives.stub('GetResourceState', function() return 'missing' end)
    natives.stub('GetPlayerServerId', function() return 7 end)
    natives.stub('LocalPlayer', { state = playerState or {} })
    natives.stub('NetworkIsPlayerTalking', function() return false end)
    natives.stub('IsPedInAnyVehicle', function() return false end)
    natives.stub('GetVehiclePedIsIn', function() return 0 end)
    resource.load_resource(DIR, 'client')

    local ctx = {}
    function ctx.fireBag(key, value)
        for _, h in ipairs(bagHandlers) do
            if h.key == key then h.fn('player:7', key, value, 0, false) end
        end
    end
    function ctx.status()
        local last
        for _, call in ipairs(ui) do
            local msg = call[1]
            if type(msg) == 'table' and msg.type == 'hud:values' then last = msg end
        end
        return last and last.status
    end
    return ctx
end

describe('aeterna_hudkit esx_status needs', function()
    it('shows hunger and thirst from esx_status', function()
        local ctx = load_client()
        assert.is_true(natives.handler_count('esx_status:onTick') >= 1)
        assert.is_false(natives.is_net_event('esx_status:onTick'))
        natives.fire('esx_status:onTick', {
            { name = 'hunger', val = 250000, percent = 25.5 },
            { name = 'thirst', val = 800000 },
        })
        natives.advance(250)
        local status = ctx.status()
        assert.are.equal(25.5, status.hunger)
        assert.are.equal(80, status.thirst)

        -- Out-of-range values clamp to 0-100.
        natives.fire('esx_status:onTick', {
            { name = 'hunger', val = 0, percent = 150 },
            { name = 'thirst', val = 0, percent = -5 },
        })
        natives.advance(250)
        status = ctx.status()
        assert.are.equal(100, status.hunger)
        assert.are.equal(0, status.thirst)
    end)

    it('a state bag value wins over esx_status', function()
        local ctx = load_client({ hunger = 40 })
        natives.fire('esx_status:onTick', {
            { name = 'hunger', val = 100000, percent = 10 },
            { name = 'thirst', val = 200000, percent = 20 },
        })
        natives.advance(250)
        local status = ctx.status()
        assert.are.equal(40, status.hunger)
        assert.are.equal(20, status.thirst)

        ctx.fireBag('thirst', 55)
        natives.advance(250)
        assert.are.equal(55, ctx.status().thirst)
    end)

    it('ignores a malformed esx_status tick', function()
        local ctx = load_client()
        natives.fire('esx_status:onTick', {
            { name = 'hunger', val = 500000, percent = 50 },
            { name = 'thirst', val = 500000, percent = 50 },
        })
        natives.advance(250)
        assert.are.equal(50, ctx.status().hunger)
        assert.are.equal(50, ctx.status().thirst)

        for _, tick in ipairs({ 'bad', 42, true, {} }) do
            natives.fire('esx_status:onTick', tick)
        end
        natives.fire('esx_status:onTick', {
            'not a table',
            { name = 'stress', val = 500000, percent = 15 },
            { name = 'hunger', val = 'bad' },
            { name = 'thirst', val = 500000, percent = 0 / 0 },
            { name = 'hunger', val = math.huge },
            { name = 'thirst', val = 500000, percent = math.huge },
        })
        natives.advance(250)
        local status = ctx.status()
        assert.are.equal(50, status.hunger)
        assert.are.equal(50, status.thirst)
        assert.is_nil(status.stress)
    end)
end)
