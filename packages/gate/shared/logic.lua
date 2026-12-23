-- Pure Gate rules shared by the server script and its busted specs. No natives here.
GateLogic = {}
function GateLogic.identifier(raw)
    if type(raw) ~= 'string' then return nil end
    local value = raw:match('^%s*(.-)%s*$')
    if #value < 3 or #value > 80 then return nil end
    local kind, rest = value:match('^([%l]+):([%w%-]+)$')
    if not kind or not rest or (kind ~= 'discord' and kind ~= 'license' and kind ~= 'link') then return nil end
    if kind == 'link' then rest = rest:upper():gsub('-', '') end -- the screen shows XXXX-XXXX, the key has no dash
    return kind, kind .. ':' .. rest, rest
end
function GateLogic.code(raw)
    if type(raw) ~= 'string' then return nil end
    local value = raw:upper():gsub('[^%w]', '')
    if #value < 6 or #value > 12 then return nil end
    for i = 1, #value do if not ('23456789ABCDEFGHJKMNPQRSTUVWXYZ'):find(value:sub(i, i), 1, true) then return nil end end
    local parts = {}; for i = 1, #value, 4 do parts[#parts + 1] = value:sub(i, i + 3) end
    return table.concat(parts, '-'), value
end
