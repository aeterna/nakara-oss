-- aeterna_core fw: qbx adapter placeholder; lane D1 fills in the qbx_core calls.

AeternaCore = AeternaCore or {}
AeternaCore._fwAdapters = AeternaCore._fwAdapters or {}

local Adapter = {}

function Adapter.player() return nil end
function Adapter.moneyGet() return nil, 'unsupported' end
function Adapter.moneyAdd() return false, 'unsupported' end
function Adapter.moneyRemove() return false, 'unsupported' end
function Adapter.itemCount() return 0, 'unsupported' end
function Adapter.itemAdd() return false, 'unsupported' end
function Adapter.itemRemove() return false, 'unsupported' end

AeternaCore._fwAdapters.qbx = Adapter
return Adapter
