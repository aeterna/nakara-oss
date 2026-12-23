-- @aeterna_guard/shared/logic/b64.lua -- pure-Lua base64 encode/decode (standard alphabet + padding).

GuardB64 = GuardB64 or {}

local ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
local ENC, DEC = {}, {}
for i = 1, 64 do
    local ch = ALPHABET:sub(i, i)
    ENC[i - 1], DEC[ch:byte()] = ch, i - 1
end

function GuardB64.encode(input)
    if type(input) ~= 'string' then return nil end
    local len = #input
    if len == 0 then return '' end
    local out = {}
    for idx = 1, len, 3 do
        local b1, b2, b3 = input:byte(idx, idx + 2)
        local n = b1 * 65536 + (b2 or 0) * 256 + (b3 or 0)
        out[#out + 1] = ENC[math.floor(n / 262144) % 64]
            .. ENC[math.floor(n / 4096) % 64]
            .. (b2 and ENC[math.floor(n / 64) % 64] or '=')
            .. (b3 and ENC[n % 64] or '=')
    end
    return table.concat(out)
end

function GuardB64.decode(input)
    if type(input) ~= 'string' then return nil end
    local len = #input
    if len == 0 then return '' end
    if len % 4 ~= 0 then return nil end
    local out = {}
    for idx = 1, len, 4 do
        local a, b, c, d = input:byte(idx, idx + 3)
        local va, vb = DEC[a], DEC[b]
        if va == nil or vb == nil then return nil end
        local pad, vc, vd = 0, 0, 0
        if d == 61 then
            if idx + 3 ~= len then return nil end
            pad = c == 61 and 2 or 1
            if pad == 1 then
                vc = DEC[c]
                if vc == nil then return nil end
            end
        else
            vc, vd = DEC[c], DEC[d]
            if vc == nil or vd == nil then return nil end
        end
        local n = va * 262144 + vb * 4096 + vc * 64 + vd
        local chunk = string.char(math.floor(n / 65536) % 256)
        if pad < 2 then chunk = chunk .. string.char(math.floor(n / 256) % 256) end
        if pad == 0 then chunk = chunk .. string.char(n % 256) end
        out[#out + 1] = chunk
    end
    return table.concat(out)
end

return GuardB64
