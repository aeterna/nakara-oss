-- aeterna_smoke_trigger exists only for tools/kit-smoke: it lets the runner start a testkit run from the
-- console without a person in the game. It is installed by the smoke runner on the test server and is
-- never released.
fx_version 'cerulean'
game 'gta5'

server_script 'server.lua'
