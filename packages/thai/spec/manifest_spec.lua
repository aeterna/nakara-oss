-- spec/manifest_spec.lua -- package files for aeterna_thai (docs/specs/aeterna_thai.md § Install,
-- § Fonts, § Use from a page). It pins the manifest's files block and the six faces in thai.css; the
-- font binaries themselves are not touched here.

local resource = require('helpers.resource')

local HERE = debug.getinfo(1, 'S').source:match('^@(.*)/[^/]*$') or '.'
local DIR = HERE .. '/..'
local FONT_DIR = 'html/fonts'

local FONTS = {
    'ibm-plex-sans-thai-thai-400-normal.woff2',
    'ibm-plex-sans-thai-thai-500-normal.woff2',
    'ibm-plex-sans-thai-thai-600-normal.woff2',
    'ibm-plex-sans-thai-latin-400-normal.woff2',
    'ibm-plex-sans-thai-latin-500-normal.woff2',
    'ibm-plex-sans-thai-latin-600-normal.woff2',
}

local function read(rel)
    local f = assert(io.open(DIR .. '/' .. rel, 'rb'), 'cannot read ' .. rel)
    local body = f:read('*a')
    f:close()
    return body
end

local function file_exists(rel)
    local f = io.open(DIR .. '/' .. rel, 'rb')
    if f then f:close() end
    return f ~= nil
end

local function contains(haystack, needle)
    return haystack:find(needle, 1, true) ~= nil
end

local function count(haystack, needle)
    local n, pos = 0, 1
    while true do
        local at = haystack:find(needle, pos, true)
        if not at then return n end
        n = n + 1
        pos = at + #needle
    end
end

describe('aeterna_thai package files', function()
    it('declares the package identity and no dependencies', function()
        local manifest = resource.read_manifest(DIR)
        assert.are.equal('cerulean', manifest.fx_version)
        assert.are.equal('gta5', manifest.game)
        assert.are.equal('yes', manifest.lua54)
        assert.are.equal('aeterna_thai', manifest.name)
        assert.are.equal('0.1.0-pilot.1', manifest.version)
        assert.are.same({}, manifest.dependencies)
    end)

    it('lists the files other resources load by nui:// path', function()
        local manifest = resource.read_manifest(DIR)
        assert.are.same({
            'html/thai.css',
            'html/fonts/*.woff2',
            'html/fonts/OFL.txt',
            'html/thai/*.js',
        }, manifest.files)
    end)

    it('names all six woff2 files that exist on disk', function()
        local css = read('html/thai.css')
        for _, font in ipairs(FONTS) do
            assert.is_true(file_exists(FONT_DIR .. '/' .. font), FONT_DIR .. '/' .. font .. ' is missing')
            assert.is_true(contains(css, font), 'html/thai.css does not name ' .. font)
        end
    end)

    it('declares each face with font-display swap and its subset unicode-range', function()
        local css = read('html/thai.css')
        assert.are.equal(6, count(css, '@font-face'))
        assert.are.equal(6, count(css, 'font-display: swap'))
        assert.are.equal(3, count(css, 'U+0E01-0E5B'))
        assert.are.equal(3, count(css, 'U+0000-00FF'))
    end)

    it('declares both custom properties with the spec values', function()
        local css = read('html/thai.css')
        assert.is_true(contains(css, '--font-thai-ui:'))
        assert.is_true(contains(css, '--font-thai-text:'))
        assert.are.equal(2, count(css, '"IBM Plex Sans Thai", system-ui, sans-serif'))
    end)
end)
