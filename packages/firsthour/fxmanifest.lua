fx_version 'cerulean'
game 'gta5'
lua54 'yes'

name 'aeterna_firsthour'
author 'AETERNA'
description 'A config-driven first-hour path for new players: ordered steps, hints, a checklist and a small reward for the AETERNA Starter Kit.'
version '0.2.0-pilot.1'
repository 'https://github.com/aeterna/nakara-oss'

dependencies {
    'aeterna_core',
    'aeterna_uikit',
}

shared_scripts {
    '@aeterna_core/import.lua',
    'config.lua',
    'shared/logic/*.lua',
    'locales/*.lua',
}

server_scripts {
    'server/*.lua',
}

client_scripts {
    'client/*.lua',
}

ui_page 'html/index.html'
nui_callback_strict_mode 'true'

files {
    'html/index.html',
    'html/theme.css',
    'html/*.js',
    'html/*.css',
}
