fx_version 'cerulean'
game 'gta5'
lua54 'yes'

name 'aeterna_guard'
author 'AETERNA'
description 'Server-side protection patterns for the AETERNA Starter Kit: guarded net events, targeted messages, world and money limits, command tiers and an audit record.'
version '0.1.0-pilot.1'
repository 'https://github.com/aeterna/nakara-oss'

dependencies {
    'aeterna_core',
}

shared_scripts {
    '@aeterna_core/import.lua',
    'locales/*.lua',
}

client_scripts {
    'client/selftest.lua',
}

server_scripts {
    'config.lua',
    'lib/server.lua',
    'shared/logic/b64.lua',
    'server/*.lua',
}

files {
    'lib/server.lua',
}
