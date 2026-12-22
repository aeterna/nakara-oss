fx_version 'cerulean'
game 'gta5'
lua54 'yes'
nui_callback_strict_mode 'true'

name 'aeterna_hudkit'
author 'AETERNA'
description 'Player HUD (status bars, vehicle panel, street/compass, and minimap integration) for the AETERNA Starter Kit.'
version '0.4.0-pilot.1'
repository 'https://github.com/aeterna/nakara-oss'

dependencies {
    'aeterna_core',
    'aeterna_uikit',
    'aeterna_layout',
}

shared_scripts {
    '@aeterna_core/import.lua',
    'config.lua',
    'locales/en.lua',
    'locales/th.lua',
    'shared/logic/hud.lua',
    'shared/logic/minimap.lua',
    'shared/logic/compass.lua',
    'shared/logic/voice.lua',
    'shared/logic/seatbelt.lua',
    'shared/logic/selftest.lua',
}

client_scripts {
    'client/main.lua',
    'client/selftest.lua',
}

server_scripts {
    'server/main.lua',
    'server/selftest.lua',
}

ui_page 'html/index.html'

files {
    'html/index.html',
    'html/theme.css',
    'html/fonts/*.woff2',
    'html/fonts/OFL.txt',
    'html/style.css',
    'html/icons.js',
    'html/app.js',
}
