-- phone.lua -- Pure logic for aeterna_phonekit:
-- Notes & Contacts storage and validation (16 KB KVP limit),
-- App registry and ACE filtering,
-- Screen spec and action validation (reusing uikit panel spec rules),
-- Opening check controller (Config.ask = true),
-- Badge clamping and notification routing,
-- and layout helper definitions.
-- Natives-free so stock Lua 5.1+ can test it.

PhoneLogic = {}
local L = PhoneLogic

local ICON_NAMES = {
    'home', 'bell', 'box', 'user', 'users', 'phone',
    'message-circle', 'calculator', 'file-text', 'settings', 'sliders',
    'map', 'map-pin', 'car', 'wrench', 'shield', 'heart', 'droplet',
    'utensils', 'clock', 'calendar', 'info', 'alert-triangle', 'check',
    'x', 'plus', 'minus', 'search', 'lock', 'unlock', 'key', 'star',
    'flag', 'trash', 'log-out', 'log-in', 'chevron-right', 'chevron-left',
    'arrow-up', 'arrow-down', 'camera', 'image',
}

L.ICONS = {}
for i = 1, #ICON_NAMES do
    L.ICONS[ICON_NAMES[i]] = true
end

L.BLOCK_TYPES = {
    text = true,
    list = true,
    field = true,
    toggle = true,
    select = true,
    progress = true,
    divider = true,
    buttons = true,
    -- uikit 0.2 block types (phonekit keeps its own copy of the validator)
    tabs = true,
    slider = true,
    table = true,
    empty = true,
}
L.VARIANTS = { primary = true, secondary = true, danger = true }
L.PATCH_KEYS = { label = true, value = true, items = true, disabled = true, rows = true, empty = true }

local BASE36_CHARS = '0123456789abcdefghijklmnopqrstuvwxyz'
local MAX_KVP_BYTES = 16384
local MAX_NOTES_COUNT = 50
local MAX_CONTACTS_COUNT = 100

function L.isValidIcon(name)
    return type(name) == 'string' and L.ICONS[name] == true
end

function L.isValidId(id, maxLen)
    local limit = maxLen or 32
    if type(id) ~= 'string' then return false end
    if #id < 1 or #id > limit then return false end
    return id:match('^[%w_%-]+$') ~= nil
end

function L.formatScreenId(counter)
    local n = math.floor(tonumber(counter) or 1)
    if n < 1 then n = 1 end
    local digits = {}
    while n > 0 do
        local rem = n % 36
        digits[#digits + 1] = BASE36_CHARS:sub(rem + 1, rem + 1)
        n = math.floor(n / 36)
    end
    local rev = {}
    for i = #digits, 1, -1 do
        rev[#rev + 1] = digits[i]
    end
    local id = 's' .. table.concat(rev)
    if #id > 24 then
        id = id:sub(1, 24)
    end
    return id
end

local screenCounterPerPlayer = {}

function L.generateScreenId(src)
    local s = tostring(src or 1)
    local count = (screenCounterPerPlayer[s] or 0) + 1
    screenCounterPerPlayer[s] = count
    local chars = '0123456789abcdefghijklmnopqrstuvwxyz'
    local rand = {}
    for i = 1, 8 do
        local r = math.random(1, #chars)
        rand[i] = chars:sub(r, r)
    end
    local id = 's' .. s .. '_' .. tostring(count) .. '_' .. table.concat(rand)
    if #id > 24 then
        id = id:sub(1, 24)
    end
    return id
end

-- UTF-8 helpers (portable across Lua 5.1 - 5.4; Thai combining marks count as 0 visible chars)
local function isThaiCombining(b1, b2, b3)
    if b1 ~= 224 then return false end
    if b2 == 184 then
        return b3 == 177 or (b3 >= 180 and b3 <= 186)
    elseif b2 == 185 then
        return b3 >= 135 and b3 <= 142
    end
    return false
end

local function isControlSeq(b1, b2, b3)
    if b1 < 32 or b1 == 127 then return true, 1 end
    if b1 == 226 and b2 == 128 and b3 then
        if (b3 >= 139 and b3 <= 143) or (b3 >= 170 and b3 <= 174) then
            return true, 3
        end
    end
    return false, 0
end

local function utf8SeqLen(b1)
    if not b1 then return 0 end
    if b1 < 128 then return 1 end
    if b1 >= 194 and b1 <= 223 then return 2 end
    if b1 >= 224 and b1 <= 239 then return 3 end
    if b1 >= 240 and b1 <= 244 then return 4 end
    return 1
end

function L.stripControlAndTrim(s)
    if type(s) ~= 'string' then return '' end
    local out = {}
    local i = 1
    local len = #s
    while i <= len do
        local b1 = s:byte(i)
        local b2 = s:byte(i + 1)
        local b3 = s:byte(i + 2)
        local isCtrl, ctrlLen = isControlSeq(b1, b2, b3)
        if isCtrl then
            i = i + ctrlLen
        else
            local seqLen = utf8SeqLen(b1)
            if i + seqLen - 1 > len then break end
            out[#out + 1] = s:sub(i, i + seqLen - 1)
            i = i + seqLen
        end
    end
    local joined = table.concat(out)
    return joined:match('^%s*(.-)%s*$') or ''
end

function L.textLen(s)
    if AeternaCore and AeternaCore.text and type(AeternaCore.text.len) == 'function' then
        return AeternaCore.text.len(s)
    end
    if type(s) ~= 'string' then return 0 end
    local count = 0
    local i = 1
    local len = #s
    while i <= len do
        local b1 = s:byte(i)
        local seqLen = utf8SeqLen(b1)
        if i + seqLen - 1 > len then break end
        if seqLen == 3 then
            local b2, b3 = s:byte(i + 1), s:byte(i + 2)
            if not isThaiCombining(b1, b2, b3) then
                count = count + 1
            end
        else
            count = count + 1
        end
        i = i + seqLen
    end
    return count
end

function L.textCut(s, maxVisible)
    if AeternaCore and AeternaCore.text and type(AeternaCore.text.cut) == 'function' then
        return AeternaCore.text.cut(s, maxVisible)
    end
    if type(s) ~= 'string' then return '' end
    if maxVisible <= 0 then return '' end
    local visible = 0
    local i = 1
    local len = #s
    local lastEnd = 0
    while i <= len do
        local b1 = s:byte(i)
        local seqLen = utf8SeqLen(b1)
        if i + seqLen - 1 > len then break end
        local combining = false
        if seqLen == 3 then
            local b2, b3 = s:byte(i + 1), s:byte(i + 2)
            combining = isThaiCombining(b1, b2, b3)
        end
        if combining then
            if visible == 0 then
                i = i + seqLen
            else
                lastEnd = i + seqLen - 1
                i = i + seqLen
            end
        else
            if visible >= maxVisible then break end
            visible = visible + 1
            lastEnd = i + seqLen - 1
            i = i + seqLen
        end
    end
    if lastEnd == 0 then return '' end
    return s:sub(1, lastEnd)
end

function L.textClean(s, maxLen)
    if AeternaCore and AeternaCore.text and type(AeternaCore.text.clean) == 'function' then
        return AeternaCore.text.clean(s, maxLen)
    end
    local stripped = L.stripControlAndTrim(s)
    if maxLen then
        return L.textCut(stripped, maxLen)
    end
    return stripped
end

local function checkCleanString(val, minLen, maxLen, path)
    if type(val) ~= 'string' then
        return false, path .. ': type'
    end
    local stripped = L.stripControlAndTrim(val)
    local vlen = L.textLen(stripped)
    if minLen and vlen < minLen then
        return false, path .. ': minLen ' .. tostring(minLen)
    end
    if maxLen and vlen > maxLen then
        return false, path .. ': maxLen ' .. tostring(maxLen)
    end
    return true, nil, L.textClean(val, maxLen)
end

local function isArrayTable(t)
    if type(t) ~= 'table' then return false end
    local count = 0
    for k in pairs(t) do
        if type(k) ~= 'number' or k < 1 or k ~= math.floor(k) then
            return false
        end
        count = count + 1
    end
    return count == #t
end

local function checkUniqueId(id, seenIds, path)
    if not L.isValidId(id, 32) then
        return false, path .. ': pattern'
    end
    if seenIds[id] then
        return false, path .. ': duplicate'
    end
    seenIds[id] = true
    return true
end

--------------------------------------------------------------------------------
-- 1. Notes & Contacts Storage and Validation (Client KVP)
--------------------------------------------------------------------------------

local function currentUnixSeconds()
    if GetCloudTimeAsInt then
        return GetCloudTimeAsInt()
    end
    return os.time()
end

local function defaultEncodeJson(tbl)
    if type(json) == 'table' and type(json.encode) == 'function' then
        return json.encode(tbl)
    end
    -- Fallback simple JSON serializer for tests if json library is absent
    local parts = {}
    for i = 1, #tbl do
        local item = tbl[i]
        local itemParts = {}
        for k, v in pairs(item) do
            itemParts[#itemParts + 1] = string.format('%q:%q', tostring(k), tostring(v))
        end
        parts[#parts + 1] = '{' .. table.concat(itemParts, ',') .. '}'
    end
    return '[' .. table.concat(parts, ',') .. ']'
end

function L.validateNote(note)
    if type(note) ~= 'table' then
        return false, 'note: type'
    end
    local id = note.id
    if not L.isValidId(id, 32) then
        return false, 'note.id: pattern'
    end
    if type(note.title) ~= 'string' then
        return false, 'note.title: type'
    end
    local cleanTitle = L.textClean(note.title, 60)
    if L.textLen(cleanTitle) < 1 then
        return false, 'note.title: minLen 1'
    end
    local bodyStr = type(note.body) == 'string' and note.body or ''
    local cleanBody = L.textClean(bodyStr, 2000)

    return true, nil, {
        id = id,
        title = cleanTitle,
        body = cleanBody,
        updatedAt = tonumber(note.updatedAt) or currentUnixSeconds(),
    }
end

function L.createNotesStore(initialData)
    local store = {
        notes = {},
        seq = 0,
    }

    if type(initialData) == 'table' then
        for i = 1, #initialData do
            local ok, _, clean = L.validateNote(initialData[i])
            if ok then
                store.notes[#store.notes + 1] = clean
                local num = tonumber(clean.id:match('^n(%d+)$'))
                if num and num > store.seq then
                    store.seq = num
                end
            end
        end
    end

    function store:list()
        local out = {}
        for i = 1, #self.notes do
            out[i] = self.notes[i]
        end
        return out
    end

    function store:get(id)
        for i = 1, #self.notes do
            if self.notes[i].id == id then
                return self.notes[i]
            end
        end
        return nil
    end

    function store:save(note, encodeFn)
        local n = type(note) == 'table' and note or {}
        local targetId = n.id
        local existingIdx = nil

        if targetId ~= nil then
            for i = 1, #self.notes do
                if self.notes[i].id == targetId then
                    existingIdx = i
                    break
                end
            end
        end

        if not existingIdx and #self.notes >= MAX_NOTES_COUNT then
            return false, 'phonekit.notes.full'
        end

        if not targetId or targetId == '' then
            self.seq = self.seq + 1
            targetId = 'n' .. tostring(self.seq)
        end

        local noteWithId = {
            id = targetId,
            title = n.title or '',
            body = n.body or '',
            updatedAt = n.updatedAt,
        }
        local okVal, errVal, clean = L.validateNote(noteWithId)
        if not okVal then
            return false, errVal
        end

        -- Prepare candidate list to test 16 KB boundary
        local candidate = {}
        for i = 1, #self.notes do
            if i == existingIdx then
                candidate[i] = clean
            else
                candidate[i] = self.notes[i]
            end
        end
        if not existingIdx then
            candidate[#candidate + 1] = clean
        end

        local encoder = encodeFn or defaultEncodeJson
        local okEnc, encoded = pcall(encoder, candidate)
        if not okEnc or type(encoded) ~= 'string' or #encoded > MAX_KVP_BYTES then
            return false, 'phonekit.notes.full'
        end

        self.notes = candidate
        return true, nil, clean
    end

    function store:delete(id)
        for i = 1, #self.notes do
            if self.notes[i].id == id then
                table.remove(self.notes, i)
                return true
            end
        end
        return false
    end

    function store:count()
        return #self.notes
    end

    return store
end

function L.validateContact(contact)
    if type(contact) ~= 'table' then
        return false, 'contact: type'
    end
    local id = contact.id
    if not L.isValidId(id, 32) then
        return false, 'contact.id: pattern'
    end
    if type(contact.name) ~= 'string' then
        return false, 'contact.name: type'
    end
    local cleanName = L.textClean(contact.name, 40)
    if L.textLen(cleanName) < 1 then
        return false, 'contact.name: minLen 1'
    end
    local numStr = type(contact.number) == 'string' and contact.number or ''
    local cleanNum = L.textClean(numStr, 20)
    if L.textLen(cleanNum) < 1 then
        return false, 'contact.number: minLen 1'
    end

    return true, nil, {
        id = id,
        name = cleanName,
        number = cleanNum,
    }
end

function L.createContactsStore(initialData)
    local store = {
        contacts = {},
        seq = 0,
    }

    if type(initialData) == 'table' then
        for i = 1, #initialData do
            local ok, _, clean = L.validateContact(initialData[i])
            if ok then
                store.contacts[#store.contacts + 1] = clean
                local num = tonumber(clean.id:match('^c(%d+)$'))
                if num and num > store.seq then
                    store.seq = num
                end
            end
        end
    end

    function store:list()
        local out = {}
        for i = 1, #self.contacts do
            out[i] = self.contacts[i]
        end
        table.sort(out, function(a, b)
            return tostring(a.name) < tostring(b.name)
        end)
        return out
    end

    function store:get(id)
        for i = 1, #self.contacts do
            if self.contacts[i].id == id then
                return self.contacts[i]
            end
        end
        return nil
    end

    function store:save(contact, encodeFn)
        local c = type(contact) == 'table' and contact or {}
        local targetId = c.id
        local existingIdx = nil

        if targetId ~= nil then
            for i = 1, #self.contacts do
                if self.contacts[i].id == targetId then
                    existingIdx = i
                    break
                end
            end
        end

        if not existingIdx and #self.contacts >= MAX_CONTACTS_COUNT then
            return false, 'phonekit.contacts.full'
        end

        if not targetId or targetId == '' then
            self.seq = self.seq + 1
            targetId = 'c' .. tostring(self.seq)
        end

        local contactWithId = {
            id = targetId,
            name = c.name or '',
            number = c.number or '',
        }
        local okVal, errVal, clean = L.validateContact(contactWithId)
        if not okVal then
            return false, errVal
        end

        -- Check 16 KB boundary
        local candidate = {}
        for i = 1, #self.contacts do
            if i == existingIdx then
                candidate[i] = clean
            else
                candidate[i] = self.contacts[i]
            end
        end
        if not existingIdx then
            candidate[#candidate + 1] = clean
        end

        local encoder = encodeFn or defaultEncodeJson
        local okEnc, encoded = pcall(encoder, candidate)
        if not okEnc or type(encoded) ~= 'string' or #encoded > MAX_KVP_BYTES then
            return false, 'phonekit.contacts.full'
        end

        self.contacts = candidate
        return true, nil, clean
    end

    function store:delete(id)
        for i = 1, #self.contacts do
            if self.contacts[i].id == id then
                table.remove(self.contacts, i)
                return true
            end
        end
        return false
    end

    function store:count()
        return #self.contacts
    end

    return store
end

--------------------------------------------------------------------------------
-- 2. App Registry (Server)
--------------------------------------------------------------------------------

function L.createAppRegistry(config)
    local cfg = type(config) == 'table' and config or {}
    local maxApps = tonumber(cfg.maxApps) or 24
    local warnFn = type(cfg.warn) == 'function' and cfg.warn or nil

    local reg = {
        maxApps = maxApps,
        apps = {},
    }

    local function emitWarn(msg, fields)
        if warnFn then
            warnFn(msg, fields)
        elseif AeternaCore and AeternaCore.log and type(AeternaCore.log.warn) == 'function' then
            AeternaCore.log.warn(msg, fields)
        end
    end

    function reg:addTile(owner, app)
        if type(owner) ~= 'string' or owner == '' then
            return false, 'owner: type'
        end
        if type(app) ~= 'table' then
            return false, 'app: type'
        end
        if not L.isValidId(app.id, 32) then
            return false, 'id: pattern'
        end
        if app.id == 'calculator' or app.id == 'notes' or app.id == 'contacts' or app.id == 'settings' then
            return false, 'id: reserved'
        end
        local okLbl, errLbl, cleanLbl = checkCleanString(app.label, 1, 24, 'label')
        if not okLbl then
            return false, errLbl
        end
        if type(app.icon) ~= 'string' or not L.isValidIcon(app.icon) then
            return false, 'icon: invalid'
        end
        local orderNum = tonumber(app.order) or 100
        local aceStr = nil
        if app.ace ~= nil then
            if type(app.ace) ~= 'string' or #app.ace < 1 or #app.ace > 64 then
                return false, 'ace: type'
            end
            aceStr = app.ace
        end
        -- 0.2: `needs = 'voice'` (hidden on models without calls) and `handles` (contact intents)
        if app.needs ~= nil and app.needs ~= 'voice' then
            return false, 'needs: enum'
        end
        local handles = nil
        if app.handles ~= nil then
            if not isArrayTable(app.handles) or #app.handles > 2 then
                return false, 'handles: type'
            end
            handles = {}
            for i = 1, #app.handles do
                local kind = app.handles[i]
                if kind ~= 'tel' and kind ~= 'sms' then
                    return false, 'handles: enum'
                end
                handles[#handles + 1] = kind
            end
        end

        local key = owner .. ':' .. app.id
        local existing = self.apps[key]

        if not existing then
            local totalCustom = 0
            for _ in pairs(self.apps) do
                totalCustom = totalCustom + 1
            end
            if totalCustom >= self.maxApps then
                emitWarn('phonekit maximum custom apps reached', {
                    max = self.maxApps,
                    owner = owner,
                    id = app.id,
                })
                return false, 'maxApps'
            end
        end

        self.apps[key] = {
            owner = owner,
            id = app.id,
            label = cleanLbl,
            icon = app.icon,
            order = orderNum,
            ace = aceStr,
            needs = app.needs,
            handles = handles,
        }
        return true
    end

    function reg:removeTile(owner, id)
        local key = tostring(owner) .. ':' .. tostring(id)
        if self.apps[key] then
            self.apps[key] = nil
            return true
        end
        return false
    end

    function reg:removeOwner(owner)
        if type(owner) ~= 'string' then return 0 end
        local removed = 0
        for k, app in pairs(self.apps) do
            if app.owner == owner then
                self.apps[k] = nil
                removed = removed + 1
            end
        end
        return removed
    end

    function reg:find(owner, id)
        if owner ~= nil then
            return self.apps[tostring(owner) .. ':' .. tostring(id)]
        end
        for _, app in pairs(self.apps) do
            if app.id == id then
                return app
            end
        end
        return nil
    end

    function reg:getVisibleApps(src, canFn)
        local visible = {}
        for _, app in pairs(self.apps) do
            local allowed = true
            if app.ace then
                if type(canFn) == 'function' then
                    allowed = canFn(src, app.ace) == true
                else
                    allowed = false
                end
            end
            if allowed then
                visible[#visible + 1] = {
                    owner = app.owner,
                    id = app.id,
                    label = app.label,
                    icon = app.icon,
                    order = app.order,
                    needs = app.needs,
                }
            end
        end

        table.sort(visible, function(a, b)
            if a.order ~= b.order then
                return a.order < b.order
            end
            return a.id < b.id
        end)

        return visible
    end

    function reg:count()
        local c = 0
        for _ in pairs(self.apps) do c = c + 1 end
        return c
    end

    return reg
end

--------------------------------------------------------------------------------
-- 3. Screen Spec & Action Validation (reusing uikit rules)
--------------------------------------------------------------------------------

local function validateListItems(items, path, seenIds, maxItems)
    local limit = maxItems or 50
    if not isArrayTable(items) then
        return false, path .. ': type'
    end
    if #items > limit then
        return false, path .. ': maxItems ' .. tostring(limit)
    end
    local cleanItems = {}
    for j = 1, #items do
        local item = items[j]
        local ipath = ('%s[%d]'):format(path, j)
        if type(item) ~= 'table' then
            return false, ipath .. ': type'
        end
        local okId, errId = checkUniqueId(item.id, seenIds, ipath .. '.id')
        if not okId then return false, errId end

        local okLbl, errLbl, cleanLbl = checkCleanString(item.label, 1, 60, ipath .. '.label')
        if not okLbl then return false, errLbl end

        local cleanMeta
        if item.meta ~= nil then
            local okMeta, errMeta, cm = checkCleanString(item.meta, 0, 30, ipath .. '.meta')
            if not okMeta then return false, errMeta end
            cleanMeta = cm
        end

        local cleanIcon
        if item.icon ~= nil and item.icon ~= '' then
            if not L.isValidIcon(item.icon) then
                return false, ipath .. '.icon: unknown icon'
            end
            cleanIcon = item.icon
        end

        cleanItems[j] = {
            id = item.id,
            label = cleanLbl,
            meta = cleanMeta,
            icon = cleanIcon,
            disabled = item.disabled == true,
        }
    end
    return true, nil, cleanItems
end

local function validateButtonItems(items, path, seenIds)
    if not isArrayTable(items) then
        return false, path .. ': type'
    end
    if #items < 1 then
        return false, path .. ': minItems 1'
    end
    if #items > 4 then
        return false, path .. ': maxItems 4'
    end
    local cleanItems = {}
    for j = 1, #items do
        local btn = items[j]
        local bpath = ('%s[%d]'):format(path, j)
        if type(btn) ~= 'table' then
            return false, bpath .. ': type'
        end
        local okId, errId = checkUniqueId(btn.id, seenIds, bpath .. '.id')
        if not okId then return false, errId end

        local okLbl, errLbl, cleanLbl = checkCleanString(btn.label, 1, 24, bpath .. '.label')
        if not okLbl then return false, errLbl end

        local variant = btn.variant or 'secondary'
        if type(variant) ~= 'string' or not L.VARIANTS[variant] then
            return false, bpath .. '.variant: enum'
        end

        local cleanIcon
        if btn.icon ~= nil and btn.icon ~= '' then
            if not L.isValidIcon(btn.icon) then
                return false, bpath .. '.icon: unknown icon'
            end
            cleanIcon = btn.icon
        end

        cleanItems[j] = {
            id = btn.id,
            label = cleanLbl,
            variant = variant,
            icon = cleanIcon,
            disabled = btn.disabled == true,
        }
    end
    return true, nil, cleanItems
end

local function validateFieldBlock(b, bpath)
    local okLbl, errLbl, cleanLbl = checkCleanString(b.label, 1, 40, bpath .. '.label')
    if not okLbl then return false, errLbl end

    local inputKind = b.input or 'text'
    if inputKind ~= 'text' and inputKind ~= 'number' then
        return false, bpath .. '.input: enum'
    end

    local minVal = b.min
    local maxVal = b.max
    if minVal ~= nil and (type(minVal) ~= 'number' or minVal ~= minVal) then
        return false, bpath .. '.min: type'
    end
    if maxVal ~= nil and (type(maxVal) ~= 'number' or maxVal ~= maxVal) then
        return false, bpath .. '.max: type'
    end
    if minVal ~= nil and maxVal ~= nil and minVal > maxVal then
        return false, bpath .. '.min: max'
    end

    local maxLen = b.maxLen or 60
    if type(maxLen) ~= 'number' or maxLen ~= math.floor(maxLen) or maxLen < 1 or maxLen > 400 then
        return false, bpath .. '.maxLen: range'
    end

    local cleanPlaceholder
    if b.placeholder ~= nil then
        local okPh, errPh, cph = checkCleanString(b.placeholder, 0, 60, bpath .. '.placeholder')
        if not okPh then return false, errPh end
        cleanPlaceholder = cph
    end

    local cleanVal = b.value
    if inputKind == 'number' then
        if cleanVal ~= nil and cleanVal ~= '' then
            if type(cleanVal) ~= 'number' or cleanVal ~= cleanVal then
                return false, bpath .. '.value: type'
            end
            if minVal ~= nil and cleanVal < minVal then
                return false, bpath .. '.value: min ' .. tostring(minVal)
            end
            if maxVal ~= nil and cleanVal > maxVal then
                return false, bpath .. '.value: max ' .. tostring(maxVal)
            end
        end
    else
        if cleanVal == nil then
            cleanVal = ''
        else
            local okVal, errVal, cv = checkCleanString(cleanVal, 0, maxLen, bpath .. '.value')
            if not okVal then return false, errVal end
            cleanVal = cv
        end
    end

    return true, nil, {
        id = b.id,
        type = 'field',
        label = cleanLbl,
        input = inputKind,
        value = cleanVal,
        min = minVal,
        max = maxVal,
        maxLen = maxLen,
        placeholder = cleanPlaceholder,
        disabled = b.disabled == true,
    }
end

-- uikit 0.2 helpers ------------------------------------------------------------

-- `empty = { icon?, label, body? }` (option of list and table, and the shape of the empty block).
local function validateEmptyShape(e, path, required)
    if e == nil and not required then return true, nil, nil end
    if type(e) ~= 'table' then return false, path .. ': type' end
    local okL, errL, cl = checkCleanString(e.label, 1, 60, path .. '.label')
    if not okL then return false, errL end
    local cb
    if e.body ~= nil then
        local okB, errB, c = checkCleanString(e.body, 0, 160, path .. '.body')
        if not okB then return false, errB end
        cb = c
    end
    local icon
    if e.icon ~= nil and e.icon ~= '' then
        if not L.isValidIcon(e.icon) then return false, path .. '.icon: unknown icon' end
        icon = e.icon
    end
    return true, nil, { icon = icon, label = cl, body = cb }
end

local function validateColumns(cols, path)
    if not isArrayTable(cols) or #cols < 1 or #cols > 6 then
        return false, path .. ': range'
    end
    local clean, seen = {}, {}
    for j = 1, #cols do
        local c = cols[j]
        local cpath = ('%s[%d]'):format(path, j)
        if type(c) ~= 'table' then return false, cpath .. ': type' end
        local okId, errId = checkUniqueId(c.id, seen, cpath .. '.id')
        if not okId then return false, errId end
        local okL, errL, cl = checkCleanString(c.label, 1, 24, cpath .. '.label')
        if not okL then return false, errL end
        local align = c.align or 'start'
        if align ~= 'start' and align ~= 'end' then return false, cpath .. '.align: enum' end
        clean[j] = { id = c.id, label = cl, align = align }
    end
    return true, nil, clean
end

local function validateRows(rows, columns, path, seenIds)
    if not isArrayTable(rows) then return false, path .. ': type' end
    if #rows > 50 then return false, path .. ': maxItems 50' end
    local colSet = {}
    for j = 1, #columns do colSet[columns[j].id] = true end
    local clean = {}
    for j = 1, #rows do
        local r = rows[j]
        local rpath = ('%s[%d]'):format(path, j)
        if type(r) ~= 'table' then return false, rpath .. ': type' end
        local okId, errId = checkUniqueId(r.id, seenIds, rpath .. '.id')
        if not okId then return false, errId end
        local cells = {}
        if r.cells ~= nil then
            if type(r.cells) ~= 'table' then return false, rpath .. '.cells: type' end
            for k, v in pairs(r.cells) do
                if type(k) ~= 'string' or not colSet[k] then
                    return false, ('%s.cells.%s: unknown column'):format(rpath, tostring(k))
                end
                local okC, errC, cc = checkCleanString(type(v) == 'number' and tostring(v) or v, 0, 40,
                    ('%s.cells.%s'):format(rpath, k))
                if not okC then return false, errC end
                cells[k] = cc
            end
        end
        clean[j] = { id = r.id, cells = cells, disabled = r.disabled == true }
    end
    return true, nil, clean
end

local function onStepGrid(v, b)
    local n = (v - b.min) / b.step
    return math.abs(n - math.floor(n + 0.5)) <= 1e-6
end

function L.validateSpec(spec)
    if type(spec) ~= 'table' then
        return false, 'spec: type'
    end

    -- 0.2 `detailOf` / `detailItem`: shape only; the host checks the earlier screen.
    if spec.detailOf ~= nil and not L.isValidId(spec.detailOf, 32) then
        return false, 'detailOf: pattern'
    end
    if spec.detailItem ~= nil then
        if spec.detailOf == nil then return false, 'detailItem: needs detailOf' end
        if not L.isValidId(spec.detailItem, 32) then return false, 'detailItem: pattern' end
    end

    local okTitle, errTitle, cleanTitle = checkCleanString(spec.title, 1, 60, 'title')
    if not okTitle then return false, errTitle end

    local cleanSubtitle
    if spec.subtitle ~= nil then
        local okSub, errSub, cs = checkCleanString(spec.subtitle, 0, 120, 'subtitle')
        if not okSub then return false, errSub end
        cleanSubtitle = cs
    end

    if not isArrayTable(spec.blocks) then
        return false, 'blocks: type'
    end
    if #spec.blocks > 40 then
        return false, 'blocks: maxItems 40'
    end

    local seenIds = {}
    local cleanBlocks = {}

    -- tabs: at most one per spec; its item ids are what a block's `tab` may name.
    local tabIds = nil
    for i = 1, #spec.blocks do
        local b = spec.blocks[i]
        if type(b) == 'table' and b.type == 'tabs' then
            if tabIds then return false, ('blocks[%d]: one tabs block per spec'):format(i) end
            tabIds = {}
            if isArrayTable(b.items) then
                for j = 1, #b.items do
                    if type(b.items[j]) == 'table' and type(b.items[j].id) == 'string' then
                        tabIds[b.items[j].id] = true
                    end
                end
            end
        end
    end

    for i = 1, #spec.blocks do
        local b = spec.blocks[i]
        local bpath = ('blocks[%d]'):format(i)
        if type(b) ~= 'table' then
            return false, bpath .. ': type'
        end
        if b.tab ~= nil then
            if b.type == 'tabs' then return false, bpath .. '.tab: not allowed on tabs' end
            if not tabIds or type(b.tab) ~= 'string' or not tabIds[b.tab] then
                return false, bpath .. '.tab: unknown tab'
            end
        end

        local okId, errId = checkUniqueId(b.id, seenIds, bpath .. '.id')
        if not okId then return false, errId end

        local btype = b.type
        if type(btype) ~= 'string' or not L.BLOCK_TYPES[btype] then
            return false, bpath .. '.type: unknown type'
        end

        if btype == 'text' then
            local okLbl, errLbl, cleanLbl = checkCleanString(b.label, 1, 400, bpath .. '.label')
            if not okLbl then return false, errLbl end
            cleanBlocks[i] = { id = b.id, type = 'text', label = cleanLbl }

        elseif btype == 'list' then
            local cleanLbl
            if b.label ~= nil then
                local okLbl, errLbl, cl = checkCleanString(b.label, 0, 40, bpath .. '.label')
                if not okLbl then return false, errLbl end
                cleanLbl = cl
            end
            local search
            if b.search == true then
                search = {}
            elseif type(b.search) == 'table' then
                search = {}
                if b.search.placeholder ~= nil then
                    local okP, errP, cp = checkCleanString(b.search.placeholder, 0, 40, bpath .. '.search.placeholder')
                    if not okP then return false, errP end
                    search.placeholder = cp
                end
            elseif b.search ~= nil and b.search ~= false then
                return false, bpath .. '.search: type'
            end
            local okItems, errItems, cleanItems = validateListItems(b.items, bpath .. '.items', seenIds, search and 200 or 50)
            if not okItems then return false, errItems end
            local okE, errE, cleanEmpty = validateEmptyShape(b.empty, bpath .. '.empty', false)
            if not okE then return false, errE end
            cleanBlocks[i] = { id = b.id, type = 'list', label = cleanLbl, items = cleanItems, search = search,
                empty = cleanEmpty }

        elseif btype == 'field' then
            local okField, errField, cleanField = validateFieldBlock(b, bpath)
            if not okField then return false, errField end
            cleanBlocks[i] = cleanField

        elseif btype == 'toggle' then
            local okLbl, errLbl, cleanLbl = checkCleanString(b.label, 1, 40, bpath .. '.label')
            if not okLbl then return false, errLbl end
            cleanBlocks[i] = {
                id = b.id,
                type = 'toggle',
                label = cleanLbl,
                value = b.value == true,
                disabled = b.disabled == true,
            }

        elseif btype == 'select' then
            local okLbl, errLbl, cleanLbl = checkCleanString(b.label, 1, 40, bpath .. '.label')
            if not okLbl then return false, errLbl end
            if not isArrayTable(b.options) or #b.options < 1 or #b.options > 50 then
                return false, bpath .. '.options: range'
            end
            local cleanOpts = {}
            local optSet = {}
            for j = 1, #b.options do
                local opt = b.options[j]
                local opath = ('%s.options[%d]'):format(bpath, j)
                if type(opt) ~= 'table' then
                    return false, opath .. ': type'
                end
                local okOptId, errOptId = checkUniqueId(opt.id, seenIds, opath .. '.id')
                if not okOptId then return false, errOptId end
                local okOptLbl, errOptLbl, cleanOptLbl = checkCleanString(opt.label, 1, 40, opath .. '.label')
                if not okOptLbl then return false, errOptLbl end
                optSet[opt.id] = true
                cleanOpts[j] = { id = opt.id, label = cleanOptLbl }
            end
            local selVal = b.value
            if selVal == nil then
                selVal = cleanOpts[1].id
            elseif type(selVal) ~= 'string' or not optSet[selVal] then
                return false, bpath .. '.value: option'
            end
            cleanBlocks[i] = {
                id = b.id,
                type = 'select',
                label = cleanLbl,
                options = cleanOpts,
                value = selVal,
                disabled = b.disabled == true,
            }

        elseif btype == 'progress' then
            local okLbl, errLbl, cleanLbl = checkCleanString(b.label, 1, 40, bpath .. '.label')
            if not okLbl then return false, errLbl end
            if type(b.value) ~= 'number' or b.value ~= b.value or b.value < 0 or b.value > 1 then
                return false, bpath .. '.value: range'
            end
            cleanBlocks[i] = {
                id = b.id,
                type = 'progress',
                label = cleanLbl,
                value = b.value,
            }

        elseif btype == 'divider' then
            cleanBlocks[i] = { id = b.id, type = 'divider' }

        elseif btype == 'buttons' then
            local okBtns, errBtns, cleanBtns = validateButtonItems(b.items, bpath .. '.items', seenIds)
            if not okBtns then return false, errBtns end
            cleanBlocks[i] = { id = b.id, type = 'buttons', items = cleanBtns }

        elseif btype == 'tabs' then
            if not isArrayTable(b.items) or #b.items < 2 or #b.items > 6 then
                return false, bpath .. '.items: range'
            end
            local items = {}
            for j = 1, #b.items do
                local it = b.items[j]
                local ipath = ('%s.items[%d]'):format(bpath, j)
                if type(it) ~= 'table' then return false, ipath .. ': type' end
                local okId, errId = checkUniqueId(it.id, seenIds, ipath .. '.id')
                if not okId then return false, errId end
                local okL, errL, cl = checkCleanString(it.label, 1, 24, ipath .. '.label')
                if not okL then return false, errL end
                local icon
                if it.icon ~= nil and it.icon ~= '' then
                    if not L.isValidIcon(it.icon) then return false, ipath .. '.icon: unknown icon' end
                    icon = it.icon
                end
                items[j] = { id = it.id, label = cl, icon = icon }
            end
            local val = b.value
            if val == nil then
                val = items[1].id
            elseif not tabIds[val] then
                return false, bpath .. '.value: tab'
            end
            cleanBlocks[i] = { id = b.id, type = 'tabs', items = items, value = val, report = b.report == true }

        elseif btype == 'slider' then
            local okL, errL, cl = checkCleanString(b.label, 1, 40, bpath .. '.label')
            if not okL then return false, errL end
            local mn, mx, st = b.min, b.max, b.step
            if type(mn) ~= 'number' or type(mx) ~= 'number' or mn ~= mn or mx ~= mx or mn >= mx then
                return false, bpath .. '.min: max'
            end
            if type(st) ~= 'number' or st ~= st or st <= 0 then
                return false, bpath .. '.step: range'
            end
            if (mx - mn) / st > 1000 then
                return false, bpath .. '.step: maxSteps 1000'
            end
            local val = b.value
            if val == nil then
                val = mn
            elseif type(val) ~= 'number' or val ~= val or val < mn or val > mx then
                return false, bpath .. '.value: range'
            end
            local unit
            if b.unit ~= nil then
                local okU, errU, cu = checkCleanString(b.unit, 0, 8, bpath .. '.unit')
                if not okU then return false, errU end
                unit = cu
            end
            cleanBlocks[i] = { id = b.id, type = 'slider', label = cl, min = mn, max = mx, step = st, value = val,
                unit = unit, disabled = b.disabled == true }

        elseif btype == 'table' then
            local okC, errC, cols = validateColumns(b.columns, bpath .. '.columns')
            if not okC then return false, errC end
            local okR, errR, rows = validateRows(b.rows or {}, cols, bpath .. '.rows', seenIds)
            if not okR then return false, errR end
            local okE, errE, cleanEmpty = validateEmptyShape(b.empty, bpath .. '.empty', false)
            if not okE then return false, errE end
            cleanBlocks[i] = { id = b.id, type = 'table', columns = cols, rows = rows, selectable = b.selectable == true,
                empty = cleanEmpty }

        elseif btype == 'empty' then
            local okE, errE, shape = validateEmptyShape(b, bpath, true)
            if not okE then return false, errE end
            local action
            if b.action ~= nil then
                if type(b.action) ~= 'table' then return false, bpath .. '.action: type' end
                local okId, errId = checkUniqueId(b.action.id, seenIds, bpath .. '.action.id')
                if not okId then return false, errId end
                local okL, errL, cl = checkCleanString(b.action.label, 1, 24, bpath .. '.action.label')
                if not okL then return false, errL end
                action = { id = b.action.id, label = cl }
            end
            cleanBlocks[i] = { id = b.id, type = 'empty', icon = shape.icon, label = shape.label, body = shape.body,
                action = action }
        end

        if b.tab ~= nil and cleanBlocks[i] then
            cleanBlocks[i].tab = b.tab
        end
    end

    return true, nil, {
        title = cleanTitle,
        subtitle = cleanSubtitle,
        blocks = cleanBlocks,
        detailOf = spec.detailOf,
        detailItem = spec.detailItem,
    }
end

function L.validateValues(spec, values)
    if type(spec) ~= 'table' or type(spec.blocks) ~= 'table' then
        return false, 'spec: invalid'
    end
    if values == nil then
        return true, nil, {}
    end
    if type(values) ~= 'table' then
        return false, 'values: type'
    end

    local valueBlocks = {}
    for i = 1, #spec.blocks do
        local b = spec.blocks[i]
        if b and (b.type == 'field' or b.type == 'toggle' or b.type == 'select' or b.type == 'slider'
            or b.type == 'tabs') then
            valueBlocks[b.id] = b
        end
    end

    local keyCount = 0
    local cleanValues = {}
    for k, v in pairs(values) do
        keyCount = keyCount + 1
        if keyCount > 40 then
            return false, 'values: maxKeys 40'
        end
        if type(k) ~= 'string' then
            return false, 'values: key type'
        end
        local b = valueBlocks[k]
        if not b then
            return false, ('values.%s: extra key not allowed'):format(k)
        end

        if b.type == 'field' then
            if b.input == 'number' then
                if v ~= nil and v ~= '' then
                    if type(v) ~= 'number' or v ~= v then
                        return false, ('values.%s: type'):format(k)
                    end
                    if b.min ~= nil and v < b.min then
                        return false, ('values.%s: min %s'):format(k, tostring(b.min))
                    end
                    if b.max ~= nil and v > b.max then
                        return false, ('values.%s: max %s'):format(k, tostring(b.max))
                    end
                    cleanValues[k] = v
                end
            else
                local maxLen = b.maxLen or 60
                local okStr, errStr, cleanStr = checkCleanString(v, 0, maxLen, 'values.' .. k)
                if not okStr then
                    return false, errStr
                end
                cleanValues[k] = cleanStr
            end

        elseif b.type == 'toggle' then
            if type(v) ~= 'boolean' then
                return false, ('values.%s: type'):format(k)
            end
            cleanValues[k] = v

        elseif b.type == 'slider' then
            if type(v) ~= 'number' or v ~= v or v < b.min or v > b.max or not onStepGrid(v, b) then
                return false, ('values.%s: range'):format(k)
            end
            cleanValues[k] = v

        elseif b.type == 'tabs' then
            local found = false
            for j = 1, #b.items do
                if b.items[j].id == v then found = true end
            end
            if not found then
                return false, ('values.%s: tab'):format(k)
            end
            cleanValues[k] = v

        elseif b.type == 'select' then
            if type(v) ~= 'string' then
                return false, ('values.%s: type'):format(k)
            end
            local found = false
            if type(b.options) == 'table' then
                for j = 1, #b.options do
                    if b.options[j].id == v then
                        found = true
                        break
                    end
                end
            end
            if not found then
                return false, ('values.%s: option not in list'):format(k)
            end
            cleanValues[k] = v
        end
    end

    return true, nil, cleanValues
end

local function isActionInSpec(spec, action)
    if action == '__close' or action == '__back' then return true end
    if not L.isValidId(action, 32) then return false end
    for i = 1, #spec.blocks do
        local b = spec.blocks[i]
        if b and (b.type == 'list' or b.type == 'buttons' or (b.type == 'tabs' and b.report == true))
            and type(b.items) == 'table' then
            for j = 1, #b.items do
                local item = b.items[j]
                if item and item.id == action then
                    return item.disabled ~= true
                end
            end
        elseif b and b.type == 'table' and b.selectable == true and type(b.rows) == 'table' then
            for j = 1, #b.rows do
                if b.rows[j].id == action then
                    return b.rows[j].disabled ~= true
                end
            end
        elseif b and b.type == 'empty' and type(b.action) == 'table' and b.action.id == action then
            return true
        end
    end
    return false
end

-- 0.2 two panes: an item action from the list or table the detail on top names (`detailOf`).
function L.isDetailSourceAction(underSpec, detailOf, action)
    if type(underSpec) ~= 'table' or type(underSpec.blocks) ~= 'table' or type(detailOf) ~= 'string' then
        return false
    end
    for i = 1, #underSpec.blocks do
        local b = underSpec.blocks[i]
        if b.id == detailOf then
            local list = b.type == 'list' and b.items or (b.type == 'table' and b.selectable == true and b.rows) or nil
            if type(list) ~= 'table' then return false end
            for j = 1, #list do
                if list[j].id == action then return list[j].disabled ~= true end
            end
            return false
        end
    end
    return false
end

function L.validateAction(activeScreen, payload)
    if type(activeScreen) ~= 'table' or type(activeScreen.spec) ~= 'table' then
        return false, 'screen: closed'
    end
    if type(payload) ~= 'table' then
        return false, 'payload: type'
    end
    if type(payload.screenId) ~= 'string' or #payload.screenId > 24 or payload.screenId ~= activeScreen.screenId then
        return false, 'screenId: mismatch'
    end
    local action = payload.action
    if type(action) ~= 'string' or #action < 1 or #action > 32 then
        return false, 'action: invalid'
    end
    if not isActionInSpec(activeScreen.spec, action) then
        return false, 'action: not in spec'
    end

    local okVal, errVal, cleanValues = L.validateValues(activeScreen.spec, payload.values)
    if not okVal then
        return false, errVal
    end

    return true, nil, {
        owner = activeScreen.owner,
        id = activeScreen.id,
        screenId = activeScreen.screenId,
        action = action,
        values = cleanValues,
    }
end

function L.validatePatch(spec, patch)
    if type(spec) ~= 'table' or type(spec.blocks) ~= 'table' then
        return false, 'spec: invalid'
    end
    if type(patch) ~= 'table' or type(patch.blocks) ~= 'table' then
        return false, 'patch: type'
    end
    for k in pairs(patch) do
        if k ~= 'blocks' then
            return false, ('patch.%s: extra key'):format(tostring(k))
        end
    end

    local blockMap = {}
    local seenIds = {}
    for i = 1, #spec.blocks do
        local b = spec.blocks[i]
        blockMap[b.id] = b
        seenIds[b.id] = true
        local pb = patch.blocks[b.id]
        local replacingItems = (b.type == 'list' or b.type == 'buttons') and type(pb) == 'table' and pb.items ~= nil
        if not replacingItems and type(b.items) == 'table' then
            for j = 1, #b.items do
                if b.items[j] and b.items[j].id then
                    seenIds[b.items[j].id] = true
                end
            end
        end
        local replacingRows = b.type == 'table' and type(pb) == 'table' and pb.rows ~= nil
        if not replacingRows and type(b.rows) == 'table' then
            for j = 1, #b.rows do
                seenIds[b.rows[j].id] = true
            end
        end
        if type(b.action) == 'table' and b.action.id then
            seenIds[b.action.id] = true
        end
    end

    local cleanBlocksPatch = {}
    for blockId, partial in pairs(patch.blocks) do
        if type(blockId) ~= 'string' or not blockMap[blockId] then
            return false, ('blocks.%s: unknown block'):format(tostring(blockId))
        end
        if type(partial) ~= 'table' then
            return false, ('blocks.%s: type'):format(blockId)
        end

        local target = blockMap[blockId]
        local btype = target.type
        local cleanPartial = {}

        for k in pairs(partial) do
            if not L.PATCH_KEYS[k] then
                return false, ('blocks.%s.%s: field not allowed'):format(blockId, tostring(k))
            end
        end

        if partial.disabled ~= nil then
            if type(partial.disabled) ~= 'boolean' then
                return false, ('blocks.%s.disabled: type'):format(blockId)
            end
            cleanPartial.disabled = partial.disabled
        end

        if partial.label ~= nil then
            if btype == 'divider' or btype == 'buttons' then
                return false, ('blocks.%s.label: not supported'):format(blockId)
            end
            local maxLbl = btype == 'text' and 400 or 40
            local minLbl = btype == 'list' and 0 or 1
            local okLbl, errLbl, cl = checkCleanString(partial.label, minLbl, maxLbl, ('blocks.%s.label'):format(blockId))
            if not okLbl then return false, errLbl end
            cleanPartial.label = cl
        end

        if partial.items ~= nil then
            if btype == 'list' then
                local okIt, errIt, ci = validateListItems(partial.items, ('blocks.%s.items'):format(blockId), seenIds,
                    target.search and 200 or 50)
                if not okIt then return false, errIt end
                cleanPartial.items = ci
            elseif btype == 'buttons' then
                local okBt, errBt, cb = validateButtonItems(partial.items, ('blocks.%s.items'):format(blockId), seenIds)
                if not okBt then return false, errBt end
                cleanPartial.items = cb
            else
                return false, ('blocks.%s.items: not supported'):format(blockId)
            end
        end

        if partial.value ~= nil then
            if btype == 'field' then
                if target.input == 'number' then
                    if type(partial.value) ~= 'number' or partial.value ~= partial.value then
                        return false, ('blocks.%s.value: type'):format(blockId)
                    end
                    if target.min ~= nil and partial.value < target.min then
                        return false, ('blocks.%s.value: min'):format(blockId)
                    end
                    if target.max ~= nil and partial.value > target.max then
                        return false, ('blocks.%s.value: max'):format(blockId)
                    end
                    cleanPartial.value = partial.value
                else
                    local maxLen = target.maxLen or 60
                    local okVal, errVal, cv = checkCleanString(partial.value, 0, maxLen, ('blocks.%s.value'):format(blockId))
                    if not okVal then return false, errVal end
                    cleanPartial.value = cv
                end
            elseif btype == 'toggle' then
                if type(partial.value) ~= 'boolean' then
                    return false, ('blocks.%s.value: type'):format(blockId)
                end
                cleanPartial.value = partial.value
            elseif btype == 'select' then
                local found = false
                for j = 1, #target.options do
                    if target.options[j].id == partial.value then
                        found = true
                        break
                    end
                end
                if not found then
                    return false, ('blocks.%s.value: option not in list'):format(blockId)
                end
                cleanPartial.value = partial.value
            elseif btype == 'progress' then
                if type(partial.value) ~= 'number' or partial.value ~= partial.value or partial.value < 0 or partial.value > 1 then
                    return false, ('blocks.%s.value: range'):format(blockId)
                end
                cleanPartial.value = partial.value
            elseif btype == 'slider' then
                local v = partial.value
                if type(v) ~= 'number' or v ~= v or v < target.min or v > target.max then
                    return false, ('blocks.%s.value: range'):format(blockId)
                end
                cleanPartial.value = v
            elseif btype == 'tabs' then
                local found = false
                for j = 1, #target.items do
                    if target.items[j].id == partial.value then found = true end
                end
                if not found then
                    return false, ('blocks.%s.value: tab'):format(blockId)
                end
                cleanPartial.value = partial.value
            else
                return false, ('blocks.%s.value: not supported'):format(blockId)
            end
        end

        if partial.rows ~= nil then
            if btype ~= 'table' then
                return false, ('blocks.%s.rows: not supported'):format(blockId)
            end
            local okR, errR, cr = validateRows(partial.rows, target.columns, ('blocks.%s.rows'):format(blockId), seenIds)
            if not okR then return false, errR end
            cleanPartial.rows = cr
        end

        if partial.empty ~= nil then
            if btype ~= 'list' and btype ~= 'table' then
                return false, ('blocks.%s.empty: not supported'):format(blockId)
            end
            local okE, errE, ce = validateEmptyShape(partial.empty, ('blocks.%s.empty'):format(blockId), true)
            if not okE then return false, errE end
            cleanPartial.empty = ce
        end

        cleanBlocksPatch[blockId] = cleanPartial
    end

    return true, nil, { blocks = cleanBlocksPatch }
end

--------------------------------------------------------------------------------
-- 4. Opening Check Manager (Config.ask = true)
--------------------------------------------------------------------------------

-- onResolve(src, allowed, reasonKey, devices): `devices` is the cleaned gate answer list (0.2) or nil.
-- createCheck opts (0.2): { silenceDenies = true, silenceReason = key } makes silence a denial even with no
-- listener (item mode). Validation of an `answer` uses DeviceLogic (shared/logic/device.lua) when loaded.
function L.createOpeningCheckManager(options)
    local opts = type(options) == 'table' and options or {}
    local setTimeoutFn = opts.setTimeout
    local clearTimeoutFn = opts.clearTimeout

    local mgr = {
        hasListeners = false,
        pendingChecks = {},
        seq = 0,
    }

    function mgr:listenOpen()
        self.hasListeners = true
        return true
    end

    function mgr:createCheck(src, onResolve, checkOpts)
        self.seq = self.seq + 1
        local checkId = 'chk_' .. tostring(self.seq)
        local co = type(checkOpts) == 'table' and checkOpts or {}

        local check = {
            id = checkId,
            src = src,
            resolved = false,
            timer = nil,
            onResolve = onResolve,
            silenceDenies = co.silenceDenies == true,
            silenceReason = co.silenceReason,
        }

        if type(setTimeoutFn) == 'function' then
            check.timer = setTimeoutFn(1000, function()
                self:handleTimeout(checkId)
            end)
        end

        self.pendingChecks[checkId] = check
        return checkId
    end

    local function take(self, checkId)
        local check = self.pendingChecks[checkId]
        if not check or check.resolved then
            return nil
        end
        check.resolved = true
        if check.timer and type(clearTimeoutFn) == 'function' then
            clearTimeoutFn(check.timer)
        end
        self.pendingChecks[checkId] = nil
        return check
    end

    -- Drops every pending check of `src` without resolving it.
    function mgr:cancel(src)
        for checkId, check in pairs(self.pendingChecks) do
            if tonumber(check.src) == tonumber(src) then take(self, checkId) end
        end
    end

    local function resolve(check, allowed, reason, devices)
        if type(check.onResolve) == 'function' then
            check.onResolve(check.src, allowed, reason, devices)
        end
    end

    -- `answer` (0.2, optional) = { allow = true, devices = { ... } } or the single-device form.
    function mgr:allowOpen(checkId, answer)
        if answer ~= nil then
            return self:answer(checkId, answer)
        end
        local check = take(self, checkId)
        if not check then return false, 'stale' end
        resolve(check, true, nil, nil)
        return true
    end

    function mgr:denyOpen(checkId, reasonKey)
        local check = take(self, checkId)
        if not check then return false, 'stale' end

        local reason = 'phonekit.refused.default'
        if type(reasonKey) == 'string' and reasonKey ~= '' then
            reason = L.textClean(reasonKey, 64)
        end
        resolve(check, false, reason, nil)
        return true
    end

    -- The local-event form (`aeterna_phonekit:answer`). allow = false is denyOpen.
    function mgr:answer(checkId, answer)
        if type(answer) == 'table' and answer.allow == false then
            return self:denyOpen(checkId, answer.reason)
        end
        local check = take(self, checkId)
        if not check then return false, 'stale' end
        local ok, devicesOrReason
        if DeviceLogic and type(DeviceLogic.validateGateAnswer) == 'function' then
            ok, devicesOrReason = DeviceLogic.validateGateAnswer(answer)
        else
            ok, devicesOrReason = false, 'phonekit.refused.nodevice'
        end
        if ok then
            resolve(check, true, nil, devicesOrReason)
        else
            resolve(check, false, L.textClean(devicesOrReason, 64), nil)
        end
        return true
    end

    function mgr:handleTimeout(checkId)
        local check = take(self, checkId)
        if not check then return end

        if check.silenceDenies then
            resolve(check, false, check.silenceReason or 'phonekit.refused.default', nil)
        elseif self.hasListeners then
            -- Silence with listeners counts as denied
            resolve(check, false, 'phonekit.refused.default', nil)
        else
            -- Silence without listeners counts as allowed
            resolve(check, true, nil, nil)
        end
    end

    return mgr
end

--------------------------------------------------------------------------------
-- 5. Badge & Notification Manager
--------------------------------------------------------------------------------

function L.clampBadge(count)
    local n = math.floor(tonumber(count) or 0)
    if n < 0 then return 0 end
    if n > 99 then return 99 end
    return n
end

function L.createBadgeManager()
    local mgr = {
        players = {},
    }

    local function getPlayer(src)
        local s = tostring(src)
        if not mgr.players[s] then
            mgr.players[s] = {
                phoneOpen = false,
                currentApp = nil,
                badges = {},
            }
        end
        return mgr.players[s]
    end

    function mgr:isPhoneOpen(src)
        local p = getPlayer(src)
        return p.phoneOpen == true
    end

    function mgr:setPhoneOpen(src, isOpen)
        local p = getPlayer(src)
        p.phoneOpen = isOpen == true
        if not p.phoneOpen then
            p.currentApp = nil
        end
    end

    function mgr:setCurrentApp(src, appId)
        local p = getPlayer(src)
        p.currentApp = appId
    end

    function mgr:setBadge(src, owner, id, count)
        if count == nil and type(id) == 'number' then
            count = id
            id = owner
            owner = ''
        end
        local p = getPlayer(src)
        local clamped = L.clampBadge(count)
        local ownerStr = tostring(owner or '')
        local idStr = tostring(id)
        local key = (ownerStr ~= '') and (ownerStr .. ':' .. idStr) or idStr
        p.badges[key] = clamped
        return clamped
    end

    function mgr:getBadge(src, owner, id)
        local p = getPlayer(src)
        if id == nil then
            id = owner
            owner = nil
        end
        local idStr = tostring(id)
        if owner ~= nil and owner ~= '' then
            local key = tostring(owner) .. ':' .. idStr
            return p.badges[key] or 0
        end
        if p.badges[idStr] ~= nil then
            return p.badges[idStr]
        end
        for k, v in pairs(p.badges) do
            if k:match(':' .. idStr .. '$') then
                return v
            end
        end
        return 0
    end

    function mgr:notifyApp(src, owner, id, opts, appInfo, notifyFn, bannerFn)
        if type(opts) ~= 'table' and type(id) == 'table' then
            bannerFn = notifyFn
            notifyFn = appInfo
            appInfo = opts
            opts = id
            id = owner
            owner = (appInfo and appInfo.owner) or ''
        end
        local p = getPlayer(src)
        local ownerStr = tostring(owner or '')
        local strId = tostring(id)
        local key = (ownerStr ~= '') and (ownerStr .. ':' .. strId) or strId
        local isOnScreen = (p.phoneOpen and p.currentApp == strId)

        if not isOnScreen then
            local current = p.badges[key] or (ownerStr ~= '' and p.badges[strId]) or 0
            p.badges[key] = L.clampBadge(current + 1)
        end

        local titleClean = L.textClean(opts and opts.title or '', 60)
        local bodyClean = L.textClean(opts and opts.body or '', 160)

        if p.phoneOpen then
            if type(bannerFn) == 'function' then
                bannerFn(src, {
                    id = strId,
                    title = titleClean,
                    body = bodyClean,
                })
            end
        else
            if type(notifyFn) == 'function' then
                local icon = (appInfo and appInfo.icon) or 'bell'
                notifyFn(src, {
                    title = titleClean,
                    description = bodyClean,
                    icon = icon,
                })
            end
        end

        return p.badges[key] or 0
    end

    function mgr:removeOwner(owner)
        if type(owner) ~= 'string' or owner == '' then return end
        local prefix = owner .. ':'
        for _, p in pairs(mgr.players) do
            for k in pairs(p.badges) do
                if k:sub(1, #prefix) == prefix then
                    p.badges[k] = nil
                end
            end
        end
    end

    function mgr:removePlayer(src)
        mgr.players[tostring(src)] = nil
    end

    return mgr
end

--------------------------------------------------------------------------------
-- 6. Position & Layout Helpers
--------------------------------------------------------------------------------

function L.positionToAnchor(pos)
    if pos == 'bottom-left' then
        return { x = 0.0125, y = 0.9778, ax = 0, ay = 1 }
    end
    -- Default 'bottom-right' (24 px inset on 1920x1080)
    return { x = 0.9875, y = 0.9778, ax = 1, ay = 1 }
end

-- `w`, `h` (0.2): the held model's frame size; 0.1 callers get 320 x 640.
function L.buildLayoutDefs(pos, label, w, h)
    local anchor = L.positionToAnchor(pos)
    local lbl = 'Phone'
    if type(label) == 'string' and L.stripControlAndTrim(label) ~= '' then
        lbl = L.textClean(label, 32)
    end
    return {
        {
            id = 'phone',
            label = lbl,
            w = tonumber(w) or 320,
            h = tonumber(h) or 640,
            x = anchor.x,
            y = anchor.y,
            ax = anchor.ax,
            ay = anchor.ay,
            scalable = true,
            hideable = false,
        },
    }
end

function L.validateLayoutPlace(place)
    if type(place) ~= 'table' then
        return false, 'place: type'
    end
    local x = tonumber(place.x)
    local y = tonumber(place.y)
    local ax = tonumber(place.ax)
    local ay = tonumber(place.ay)
    local scale = place.scale ~= nil and tonumber(place.scale) or 1.0

    if not x or x < 0 or x > 1 then
        return false, 'place.x: range'
    end
    if not y or y < 0 or y > 1 then
        return false, 'place.y: range'
    end
    if ax ~= 0 and ax ~= 0.5 and ax ~= 1 then
        return false, 'place.ax: enum'
    end
    if ay ~= 0 and ay ~= 0.5 and ay ~= 1 then
        return false, 'place.ay: enum'
    end
    if not scale or scale ~= scale or scale <= 0 or scale > 4 then
        return false, 'place.scale: range'
    end

    return true, nil, {
        x = x,
        y = y,
        ax = ax,
        ay = ay,
        scale = scale,
        hidden = false,
    }
end

return PhoneLogic
