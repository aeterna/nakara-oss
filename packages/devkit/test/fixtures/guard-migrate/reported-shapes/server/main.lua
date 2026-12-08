local suffix = 'x'
local function onNamed(a)
    print(a)
end

RegisterNetEvent('demo:' .. suffix, function() end)
RegisterNetEvent('demo:two', function(a, b) end)
RegisterNetEvent('demo:vararg', function(...) end)
RegisterNetEvent('demo:named', onNamed)
RegisterNetEvent('demo:split')
AddEventHandler('demo:split', function() end)
AeternaGuard.event('demo:ok', false, {}, function(src) end)
