-- Dev-only target for tools/guard-redteam. Never shipped: release zips are built only from packages/<name>.

local okEvent, eventErr = AeternaGuard.event('aeterna_guard_demo:sv:action', {
    type = 'table',
    fields = {
        amount = { type = 'number', integer = true, min = 1, max = 10 },
    },
    extra = false,
}, {
    ace = 'aeterna.guard.demo',
    rate = { max = 10, windowMs = 10000 },
    near = { coords = vector3(0, 0, 70), maxDist = 50.0 },
}, function(src, clean)
    print(('[aeterna_guard_demo] action accepted src=%d amount=%d'):format(src, clean.amount))
end)

if not okEvent then
    print('[aeterna_guard_demo] event registration failed: ' .. tostring(eventErr))
end

local okCommand, commandErr = AeternaGuard.command('aeterna_guard_demo_mod', 'mod', function(src)
    print(('[aeterna_guard_demo] mod command accepted src=%d'):format(src))
end)

if not okCommand then
    print('[aeterna_guard_demo] command registration failed: ' .. tostring(commandErr))
end
