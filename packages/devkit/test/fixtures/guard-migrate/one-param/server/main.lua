RegisterServerEvent('demo:give', function(amount)
    local src = source
    print(src, amount)
end)
