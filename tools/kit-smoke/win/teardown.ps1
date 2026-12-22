# kit-smoke teardown: remove the two smoke containers of one framework and leave the folders on disk.
# Run on the Windows host by run.mjs (or by hand):
#   powershell -NoProfile -ExecutionPolicy Bypass -File C:\aeterna-smoke\<fw>-in\teardown.ps1 -Fw qbox
# It only ever removes the two containers this tool created (aeterna-smoke-<fw> and aeterna-smoke-<fw>-db)
# and prints what it removed.
param(
  [Parameter(Mandatory)][ValidateSet('qbox', 'esx', 'qbox-gta5enhanced', 'esx-gta5enhanced', 'qbox-gta5', 'esx-gta5')][string]$Fw
)
$ErrorActionPreference = 'Stop'

$present = docker ps -a --format '{{.Names}}'
if ($LASTEXITCODE -ne 0) { throw 'teardown: docker ps failed' }

foreach ($name in @("aeterna-smoke-$Fw", "aeterna-smoke-$Fw-db")) {
  if ($present -contains $name) {
    docker rm --force $name
    if ($LASTEXITCODE -ne 0) { throw "teardown: removing container $name failed" }
    "teardown: removed container $name"
  } else {
    "teardown: container $name not present"
  }
}
"teardown ok $Fw (folders left in place)"
