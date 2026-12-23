# kit-smoke host setup: the only step that handles the test server's Cfx.re key and the database login.
# Written by Claude Code - Claude Opus 5.5 (the Orchestrator keeps credential handling out of engineer runs).
#
# Run by install.ps1 after the server-data folder and server.cfg exist, before the database container starts:
#   & "$PSScriptRoot\host-setup.ps1" -Root C:\aeterna-smoke\qbox -DbHost aeterna-smoke-qbox-db -DbName qbox
# It writes three files and prints none of their contents:
#   <Root>\server-data\host.cfg  copy of the host's shared test key file (C:\aeterna-test-shared\secrets.cfg)
#   <Root>\db.env                MariaDB container env: a new random root and user password per install
#   <Root>\server-data\db.cfg    the matching connection string for oxmysql
# and replaces the two template lines in <Root>\server-data\server.cfg (the {{sv_licenseKey}} and
# {{dbConnectionString}} variables) with `exec host.cfg` and `exec db.cfg`.
# The database user is always `kit`. Scripts that need SQL run it inside the container with the container's own
# env (sh -c 'mariadb -u"$MARIADB_USER" -p"$MARIADB_PASSWORD" "$MARIADB_DATABASE"'), so no value leaves this file.
param(
  [Parameter(Mandatory)][string]$Root,
  [Parameter(Mandatory)][string]$DbHost,
  [Parameter(Mandatory)][string]$DbName,
  [string]$SharedKeyFile = 'C:\aeterna-test-shared\secrets.cfg'
)
$ErrorActionPreference = 'Stop'
$sd = Join-Path $Root 'server-data'
$cfgPath = Join-Path $sd 'server.cfg'
if (-not (Test-Path -LiteralPath $cfgPath)) { throw "host-setup: $cfgPath does not exist yet" }
if (-not (Test-Path -LiteralPath $SharedKeyFile)) { throw "host-setup: the shared test key file is missing on this host" }

# 1. key: copied unread, compared by hash only
$keyOut = Join-Path $sd 'host.cfg'
Copy-Item -LiteralPath $SharedKeyFile -Destination $keyOut -Force
$same = (Get-FileHash -Algorithm SHA256 -LiteralPath $keyOut).Hash -eq (Get-FileHash -Algorithm SHA256 -LiteralPath $SharedKeyFile).Hash
if (-not $same) { throw 'host-setup: key copy differs from the shared file' }

# 2. database login: new random values for every install, never printed
function New-Secret { -join ((48..57) + (65..90) + (97..122) | Get-Random -Count 32 | ForEach-Object { [char]$_ }) }
$rootPw = New-Secret
$userPw = New-Secret
"MARIADB_ROOT_PASSWORD=$rootPw`nMARIADB_DATABASE=$DbName`nMARIADB_USER=kit`nMARIADB_PASSWORD=$userPw" |
  Set-Content -NoNewline -Encoding ascii -LiteralPath (Join-Path $Root 'db.env')
"set mysql_connection_string `"mysql://kit:$userPw@$DbHost/$DbName`?charset=utf8mb4`"" |
  Set-Content -Encoding ascii -LiteralPath (Join-Path $sd 'db.cfg')
Remove-Variable rootPw, userPw

# 3. server.cfg: the two template lines point at the files above
$cfg = Get-Content -Raw -LiteralPath $cfgPath
$before = ([regex]::Matches($cfg, '\{\{(sv_licenseKey|dbConnectionString)\}\}')).Count
$cfg = $cfg -replace '(?m)^sv_licenseKey .*$', 'exec host.cfg'
$cfg = $cfg -replace '(?m)^set mysql_connection_string .*$', 'exec db.cfg'
Set-Content -LiteralPath $cfgPath -Value $cfg -Encoding ascii -NoNewline
$left = ([regex]::Matches($cfg, '\{\{(sv_licenseKey|dbConnectionString)\}\}')).Count
if ($before -ne 2 -or $left -ne 0) { throw "host-setup: expected 2 template lines in server.cfg, found $before, $left left" }
"host-setup ok: key copy matches: True · db.env and db.cfg written · server.cfg lines replaced: 2"
