fx_version 'cerulean'
game 'gta5'
lua54 'yes'

name 'aeterna_guard_demo'
author 'AETERNA'
description 'Dev-only guarded-event and command target for the aeterna_guard red-team kit; never shipped.'
version '0.1.0'
repository 'https://github.com/aeterna/nakara-oss'

dependencies {
    'aeterna_core',
    'aeterna_guard',
}

server_scripts {
    '@aeterna_core/import.lua',
    '@aeterna_guard/lib/server.lua',
    'server.lua',
}
