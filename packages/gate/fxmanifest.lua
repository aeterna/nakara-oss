fx_version 'cerulean'
game 'gta5'
lua54 'yes'
name 'aeterna_gate'
author 'AETERNA'
description 'Discord-application whitelist: connect-time deferral check, link-code fallback, Tickets actions.'
version '0.1.0-pilot.1'
repository 'https://github.com/aeterna/nakara-oss'
dependencies { 'aeterna_core', 'nakara_tickets' }
shared_scripts { '@aeterna_core/import.lua', 'config.lua', 'shared/logic.lua', 'shared/locales.lua' }
server_scripts { 'server/crypto.js', 'server/main.lua' }
