-- kitsmoke_trigger exists only for tools/kit-smoke: it lets the runner start a testkit run from the
-- console without a person in the game. It is installed by the smoke runner on the test server and is
-- never released.
-- The name must not start with aeterna_: aeterna_testkit treats every started aeterna_* resource as a kit
-- resource that has to register a self-test, and this trigger registers none.
fx_version 'cerulean'
game 'gta5'

server_script 'server.lua'
