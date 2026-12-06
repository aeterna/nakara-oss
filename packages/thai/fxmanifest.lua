fx_version 'cerulean'
game 'gta5'
lua54 'yes'

name 'aeterna_thai'
author 'AETERNA'
description 'Thai fonts and a Thai word breaker for NUI pages in the AETERNA Starter Kit.'
version '0.1.0-pilot.1'
repository 'https://github.com/aeterna/nakara-oss'

server_scripts {
    'server/selftest.lua',
}

files {
    'html/thai.css',
    'html/fonts/*.woff2',
    'html/fonts/OFL.txt',
    'html/thai/*.js',
}
