fx_version 'cerulean'
game 'gta5'
lua54 'yes'

name 'aeterna_testkit'
author 'AETERNA'
description 'One-button test menu, eye-check card, player B invite and report on top of the aeterna_core self-tests, for the AETERNA Starter Kit.'
version '0.4.0-pilot.1'
repository 'https://github.com/aeterna/nakara-oss'

dependencies {
    'aeterna_core',
    'aeterna_uikit',
}

shared_scripts {
    '@aeterna_core/import.lua',
    'config.lua',
    'locales/en.lua',
    'locales/th.lua',
    'shared/logic/menu.lua',
    'shared/logic/selftest.lua',
}

client_scripts {
    'client/main.lua',
}

server_scripts {
    'shared/logic/scrub.lua',
    'shared/logic/report.lua',
    'server/main.lua',
}

ui_page 'html/index.html'
nui_callback_strict_mode 'true'

files {
    'html/index.html',
    'html/theme.css',
    'html/fonts/*.woff2',
    'html/fonts/OFL.txt',
    'html/style.css',
    'html/app.js',
}
