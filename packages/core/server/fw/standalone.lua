-- aeterna_core fw: standalone adapter for a server with no framework.

AeternaCore = AeternaCore or {}
AeternaCore._fwAdapters = AeternaCore._fwAdapters or {}

local Adapter = {}

local function licenseOf(src)
    if type(GetPlayerIdentifierByType) ~= 'function' then return nil end
    local ok, id = pcall(GetPlayerIdentifierByType, src, 'license')
    if ok and type(id) == 'string' and id ~= '' then return id end
    return nil
end

function Adapter.player(src)
    local name = GetPlayerName(src)
    if name == nil then return nil end
    return {
        src = src,
        citizenid = licenseOf(src),
        name = name,
        job = { name = 'unemployed', label = 'Unemployed', grade = 0, gradeLabel = '', onDuty = false },
    }
end

function Adapter.group() return nil end

function Adapter.ready() return false end

function Adapter.moneyGet() return nil, 'unsupported' end
function Adapter.moneyAdd() return false, 'unsupported' end
function Adapter.moneyRemove() return false, 'unsupported' end
function Adapter.itemCount() return 0, 'unsupported' end
function Adapter.itemAdd() return false, 'unsupported' end
function Adapter.itemRemove() return false, 'unsupported' end

AeternaCore._fwAdapters.standalone = Adapter
return Adapter
