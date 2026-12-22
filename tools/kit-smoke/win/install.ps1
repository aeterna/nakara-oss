# kit-smoke Windows installer: build one fresh AETERNA Starter Kit server from the smoke plan, then start it.
# Run on the Windows host with:
#   powershell -NoProfile -ExecutionPolicy Bypass -File C:\aeterna-smoke\<fw>-in\install.ps1 -Fw <qbox|esx> -In C:\aeterna-smoke\<fw>-in
# Host needs Docker Desktop with Linux containers, the two game-server-fxserver-enhanced FXServer images at the
# tags plan.json pins (one per framework), curl.exe, tar.exe, robocopy and the shared test key file that
# host-setup.ps1 expects. run.mjs uploads plan.json, server.cfg.template, this script and its siblings, the
# kitsmoke_trigger folder and local kit zips under kit\ into the -In folder.
param(
  [Parameter(Mandatory)][ValidateSet('qbox', 'esx', 'qbox-gta5enhanced', 'esx-gta5enhanced', 'qbox-gta5', 'esx-gta5')][string]$Fw,
  [Parameter(Mandatory)][string]$In
)
$ErrorActionPreference = 'Stop'

$root = "C:\aeterna-smoke\$Fw"
$sd = Join-Path $root 'server-data'
$serverContainer = "aeterna-smoke-$Fw"
$dbContainer = "aeterna-smoke-$Fw-db"
$network = 'aeterna-kit-net'

$plan = Get-Content -Raw -LiteralPath (Join-Path $In 'plan.json') | ConvertFrom-Json
$port = [int]$plan.port
$image = [string]$plan.image
$dbName = if ($Fw -eq 'qbox' -or $Fw -like 'qbox-*') { 'qbox' } else { 'es_extended' }

function Assert-UnderData([string]$Path, [string]$What) {
  $sep = [System.IO.Path]::DirectorySeparatorChar
  $base = ([System.IO.Path]::GetFullPath($sd)).TrimEnd($sep)
  $full = [System.IO.Path]::GetFullPath($Path)
  $prefix = $base + $sep
  if (-not ($full.Equals($base, [System.StringComparison]::OrdinalIgnoreCase) -or
      $full.StartsWith($prefix, [System.StringComparison]::OrdinalIgnoreCase))) {
    throw "$What is outside server-data: $full"
  }
  return $full
}

function Get-DataPath([string]$Relative) {
  $clean = $Relative -replace '^\./', ''
  return Assert-UnderData -Path (Join-Path $sd $clean) -What "path $Relative"
}

function Remove-Container([string]$Name) {
  $present = & docker ps -a --format '{{.Names}}'
  if ($LASTEXITCODE -ne 0) { throw 'install: docker ps failed' }
  if ($present -contains $Name) {
    & docker rm --force $Name
    if ($LASTEXITCODE -ne 0) { throw "install: removing container $Name failed" }
  }
}

function Get-Curl([string]$Url, [string]$OutFile) {
  [System.IO.Directory]::CreateDirectory([System.IO.Path]::GetDirectoryName($OutFile)) | Out-Null
  & curl.exe -sSfL -o $OutFile $Url
  if ($LASTEXITCODE -ne 0) { throw "install: download failed: $Url" }
}

function Expand-Tar([string]$Archive, [string]$Destination) {
  [System.IO.Directory]::CreateDirectory($Destination) | Out-Null
  & tar.exe -xf $Archive -C $Destination
  if ($LASTEXITCODE -ne 0) { throw "install: extraction failed: $Archive" }
}

function Copy-Tree([string]$Source, [string]$Destination) {
  [System.IO.Directory]::CreateDirectory([System.IO.Path]::GetDirectoryName($Destination)) | Out-Null
  & robocopy.exe $Source $Destination /E /NFL /NDL /NJH /NJS /NP
  if ($LASTEXITCODE -ge 8) { throw "install: robocopy to $Destination failed with exit code $LASTEXITCODE" }
}

function Move-Tree([string]$Source, [string]$Destination) {
  [System.IO.Directory]::CreateDirectory([System.IO.Path]::GetDirectoryName($Destination)) | Out-Null
  & robocopy.exe $Source $Destination /E /MOVE /NFL /NDL /NJH /NJS /NP
  if ($LASTEXITCODE -ge 8) { throw "install: robocopy move to $Destination failed with exit code $LASTEXITCODE" }
}

function Get-QueryDatabaseCommand {
  param([string]$Container, [string]$File, [switch]$WhatIf)
  # sh expands the three values inside the container; PowerShell must keep them literal.
  $command = "docker exec -i $Container sh -c ""mariadb -u\""`$MARIADB_USER\"" -p\""`$MARIADB_PASSWORD\"" \""`$MARIADB_DATABASE\"""" < ""$File"""
  if ($WhatIf) { Write-Output "query_database command: $command" }
  return $command
}

# 1. Fresh host state: remove our two containers and keep the previous tree as <root>.prev.
Remove-Container $serverContainer
Remove-Container $dbContainer
$prev = "$root.prev"
if (Test-Path -LiteralPath $prev) { Remove-Item -LiteralPath $prev -Recurse -Force }
if (Test-Path -LiteralPath $root) { Rename-Item -LiteralPath $root -NewName ($Fw + '.prev') }

# 2. server-data with the uploaded template.
[System.IO.Directory]::CreateDirectory($sd) | Out-Null
Copy-Item -LiteralPath (Join-Path $In 'server.cfg.template') -Destination (Join-Path $sd 'server.cfg') -Force

# 3. The private host files and the two server.cfg lines that point at them.
& "$PSScriptRoot\host-setup.ps1" -Root $root -DbHost "aeterna-smoke-$Fw-db" -DbName $dbName

# 4. Fill the template, use the plan's port and make the server private and testkit-capable.
$cfgPath = Join-Path $sd 'server.cfg'
$cfg = Get-Content -Raw -LiteralPath $cfgPath
$cfg = $cfg.Replace('{{serverName}}', "AETERNA kit-smoke $Fw")
$cfg = $cfg -replace '(?m)^(endpoint_add_(?:tcp|udp) "[^"]*:)30120', ('${1}' + $port)
$append = @(
  'sv_master1 ""',
  'ensure kitsmoke_trigger',
  'add_ace resource.kitsmoke_trigger command.aeterna_testkit_run allow'
)
$cfg = $cfg.TrimEnd() + "`r`n" + ($append -join "`r`n") + "`r`n"
if ($cfg -match '\{\{') { throw 'install: server.cfg still has an unfilled {{ variable' }
Set-Content -LiteralPath $cfgPath -Value $cfg -Encoding ascii -NoNewline

# 5. The test-server-only trigger resource.
$smokeDir = Join-Path (Join-Path $sd 'resources') '[smoke]'
[System.IO.Directory]::CreateDirectory($smokeDir) | Out-Null
$triggerDest = Join-Path $smokeDir 'kitsmoke_trigger'
if (Test-Path -LiteralPath $triggerDest) { Remove-Item -LiteralPath $triggerDest -Recurse -Force }
Copy-Item -LiteralPath (Join-Path $In 'kitsmoke_trigger') -Destination $triggerDest -Recurse -Force

# 6. Run the plan's tasks in order.
$n = 0
foreach ($task in @($plan.tasks)) {
  $n += 1
  $action = [string]$task.action
  switch ($action) {
    'download_file' {
      Get-Curl -Url ([string]$task.url) -OutFile (Get-DataPath $task.path)
    }
    'local_file' {
      $dest = Get-DataPath $task.path
      [System.IO.Directory]::CreateDirectory([System.IO.Path]::GetDirectoryName($dest)) | Out-Null
      Copy-Item -LiteralPath (Join-Path (Join-Path $In 'kit') ([string]$task.name)) -Destination $dest -Force
    }
    'download_github' {
      $match = [regex]::Match([string]$task.src, '^https://github\.com/([^/]+)/([^/]+)/?$')
      if (-not $match.Success) { throw "task $n download_github src is not a GitHub repository: $($task.src)" }
      $repo = $match.Groups[2].Value -replace '\.git$', ''
      $url = "https://codeload.github.com/$($match.Groups[1].Value)/$repo/zip/$($task.ref)"
      $tmp = Join-Path ([System.IO.Path]::GetTempPath()) ([System.IO.Path]::GetRandomFileName())
      [System.IO.Directory]::CreateDirectory($tmp) | Out-Null
      try {
        $zip = Join-Path $tmp 'source.zip'
        Get-Curl -Url $url -OutFile $zip
        Expand-Tar -Archive $zip -Destination $tmp
        $top = @(Get-ChildItem -LiteralPath $tmp -Directory)
        if ($top.Count -ne 1) { throw "task $n download_github expected one top-level folder, found $($top.Count)" }
        $source = $top[0].FullName
        if ($task.subpath) { $source = Join-Path $source ([string]$task.subpath) }
        if (-not (Test-Path -LiteralPath $source)) { throw "task $n download_github folder is missing: $source" }
        Copy-Tree -Source $source -Destination (Get-DataPath $task.dest)
      } finally {
        Remove-Item -LiteralPath $tmp -Recurse -Force -ErrorAction SilentlyContinue
      }
    }
    'move_path' {
      $src = Get-DataPath $task.src
      $dest = Get-DataPath $task.dest
      [System.IO.Directory]::CreateDirectory([System.IO.Path]::GetDirectoryName($dest)) | Out-Null
      if (Test-Path -LiteralPath $dest) {
        Move-Tree -Source $src -Destination $dest
      } else {
        Move-Item -LiteralPath $src -Destination $dest -Force
      }
    }
    'unzip' {
      Expand-Tar -Archive (Get-DataPath $task.src) -Destination (Get-DataPath $task.dest)
    }
    'write_file' {
      $file = Get-DataPath $task.file
      [System.IO.Directory]::CreateDirectory([System.IO.Path]::GetDirectoryName($file)) | Out-Null
      [System.IO.File]::WriteAllText($file, [string]$task.data,
        (New-Object -TypeName System.Text.UTF8Encoding -ArgumentList $false))
    }
    'connect_database' {
      $networks = & docker network ls --format '{{.Name}}'
      if ($LASTEXITCODE -ne 0) { throw 'connect_database: docker network ls failed' }
      if (-not ($networks -contains $network)) {
        & docker network create $network
        if ($LASTEXITCODE -ne 0) { throw "connect_database: creating network $network failed" }
      }
      [System.IO.Directory]::CreateDirectory((Join-Path $root 'db')) | Out-Null
      $dbVolume = ($root -replace '\\', '/') + '/db:/var/lib/mysql'
      & docker run -d --name $dbContainer --network $network --restart no `
        --env-file (Join-Path $root 'db.env') `
        -v $dbVolume `
        --health-cmd "healthcheck.sh --connect --innodb_initialized" `
        --health-interval 5s `
        mariadb:11
      if ($LASTEXITCODE -ne 0) { throw "connect_database: starting $dbContainer failed" }
      $deadline = (Get-Date).AddSeconds(120)
      while ($true) {
        Start-Sleep -Seconds 2
        $health = [string](& docker inspect --format '{{.State.Health.Status}}' $dbContainer)
        if ($LASTEXITCODE -ne 0) { throw "connect_database: inspecting $dbContainer failed" }
        $health = $health.Trim()
        if ($health -eq 'healthy') { break }
        if ((Get-Date) -gt $deadline) {
          throw "connect_database: $dbContainer not healthy after 120 s (last: $health)"
        }
      }
    }
    'query_database' {
      $command = Get-QueryDatabaseCommand -Container $dbContainer -File (Get-DataPath $task.file)
      & cmd /c $command
      if ($LASTEXITCODE -ne 0) { throw "task $n query_database failed for $($task.file)" }
    }
    'waste_time' {
      Start-Sleep -Seconds ([int]$task.seconds)
    }
    'load_vars' { }
    'remove_path' {
      $target = Get-DataPath $task.path
      if (Test-Path -LiteralPath $target) { Remove-Item -Recurse -Force -LiteralPath $target }
    }
    default { throw "task $n has unknown action: $action" }
  }
  if ($action -eq 'load_vars') {
    "task $n load_vars ok (server.cfg already filled)"
  } else {
    "task $n $action ok"
  }
}

# 7. Boot the server on the plan's port and image.
# -i keeps stdin open: FiveM Legacy FXServer quits ("Ctrl-C pressed in server console") when it is closed.
& docker run -d -i --name $serverContainer --network $network --restart no `
  -p "$($port):$($port)/tcp" -p "$($port):$($port)/udp" `
  -v "C:/aeterna-smoke/$Fw/server-data:/opt/server-data" `
  $image
if ($LASTEXITCODE -ne 0) { throw "install: starting $serverContainer failed" }
"install ok $Fw port $port image $image"
