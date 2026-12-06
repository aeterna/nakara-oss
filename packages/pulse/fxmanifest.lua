fx_version 'cerulean'
game 'gta5'
lua54 'yes'

name 'aeterna_pulse'
author 'AETERNA'
description 'Play-session events for retention numbers, sent to Tickets as salted-hash batches.'
version '0.1.0-pilot.1'
repository 'https://github.com/aeterna/nakara-oss'

dependencies {
    'aeterna_core',
}

shared_scripts {
    '@aeterna_core/import.lua',
    'config.lua',
    'locales/*.lua',
    'shared/logic/*.lua',
}

server_scripts {
    'server/crypto.js',
    'server/*.lua',
}
