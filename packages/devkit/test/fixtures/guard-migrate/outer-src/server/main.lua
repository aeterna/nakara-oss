RegisterNetEvent('demo:outerSrc', function()
    print(src)
end)

RegisterNetEvent('demo:fieldSrc', function(data)
    print(data.src)
end)

RegisterNetEvent('demo:forSrc', function()
    for _, src in ipairs({}) do
        print(src)
    end
end)

RegisterNetEvent('demo:nestedFnSrc', function()
    local fn = function(src)
        return src
    end
    fn(1)
end)
