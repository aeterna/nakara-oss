fx_version 'cerulean'
game 'gta5'
lua54 'yes'

name 'aeterna_core'
author 'AETERNA'
description 'Shared foundation for the AETERNA Starter Kit: logging, event bus, Thai-aware text, locales, time, schema validation, rate limiting, ACE checks, versioned KVP, key mappings, NUI focus lock, theme path and self-tests.'
version '0.4.0-pilot.1'
repository 'https://github.com/aeterna/nakara-oss'

shared_scripts {
    'locales/en.lua',
    'locales/th.lua',
    'shared/logic/text.lua',
    'shared/logic/validate.lua',
    'shared/logic/ratelimit.lua',
    'shared/logic/time.lua',
    'shared/logic/locale.lua',
    'shared/logic/focus.lua',
    'shared/logic/selftest.lua',
    'shared/logic/kvp.lua',
    'import.lua',
}

client_scripts {
    'client/main.lua',
}

server_scripts {
    'server/fw/standalone.lua',
    'server/fw/qbx.lua',
    'server/fw/esx.lua',
    'server/fw/init.lua',
    'server/main.lua',
    'server/env.lua',
    'server/session.lua',
    'server/fw/selftest.lua',
}

files {
    'import.lua',
}
