<#
.SYNOPSIS
    Build, cook, and (optionally) upload Archer Wars to the Steam Workshop.

.DESCRIPTION
    Windows-only. Requires Dota 2 + Workshop Tools installed and a logged-in
    Steam session. See docs/PUBLISHING.md for the full picture -- the FIRST
    publish must be done through the Workshop Tools GUI to create the item ID;
    this script handles build + cook and can UPDATE an existing item via
    steamcmd once you pass its -WorkshopId.

.PARAMETER WorkshopId
    Published file ID of an existing Workshop item to update. Omit (or 0) to
    stop after cook -- you then upload via the GUI (needed for the very first
    publish, which mints the ID).

.PARAMETER SteamUser
    Steam account name for the steamcmd upload. Required only when -WorkshopId
    is set. The account must already have a cached, Steam-Guard-approved login
    on this machine (run `steamcmd +login <user>` once interactively first).

.PARAMETER BuildOnly
    Run bun build only; skip cook and upload. Fast sanity check.

.EXAMPLE
    pwsh scripts/publish.ps1 -BuildOnly
.EXAMPLE
    pwsh scripts/publish.ps1                       # build + cook, then publish via GUI
.EXAMPLE
    pwsh scripts/publish.ps1 -WorkshopId 1234567890 -SteamUser myacct
#>
[CmdletBinding()]
param(
    [long]$WorkshopId = 0,
    [string]$SteamUser = $env:ARCHER_WARS_STEAM_USER,
    [switch]$BuildOnly
)

$ErrorActionPreference = "Stop"
$Addon = "archer_wars"
$RepoRoot = Split-Path -Parent $PSScriptRoot

function Find-DotaRoot {
    # Read libraryfolders.vdf to locate the Steam library holding Dota 2 (appid 570).
    $steam = "${env:ProgramFiles(x86)}\Steam"
    $libs = Join-Path $steam "steamapps\libraryfolders.vdf"
    if (-not (Test-Path $libs)) { throw "Steam not found at $steam" }
    $candidates = @($steam)
    (Get-Content $libs) | Select-String '"path"\s+"([^"]+)"' | ForEach-Object {
        $candidates += ($_.Matches[0].Groups[1].Value -replace '\\\\', '\')
    }
    foreach ($c in $candidates) {
        $p = Join-Path $c "steamapps\common\dota 2 beta"
        if (Test-Path $p) { return $p }
    }
    throw "Dota 2 beta not found in any Steam library. Install it + the Workshop Tools."
}

Write-Host "==> bun run build (TS -> Lua + panorama)" -ForegroundColor Cyan
Push-Location $RepoRoot
try {
    & bun run build
    if ($LASTEXITCODE -ne 0) { throw "bun run build failed ($LASTEXITCODE)" }
} finally { Pop-Location }

if ($BuildOnly) { Write-Host "Build OK (build-only)." -ForegroundColor Green; return }

$Dota = Find-DotaRoot
$RC   = Join-Path $Dota "game\bin\win64\resourcecompiler.exe"
$ContentSrc = Join-Path $Dota "content\dota_addons\$Addon"
$GameOut    = Join-Path $Dota "game\dota_addons\$Addon"
if (-not (Test-Path $RC))         { throw "resourcecompiler.exe not found -- install the Dota 2 Workshop Tools." }
if (-not (Test-Path $ContentSrc)) { throw "Addon content not linked at $ContentSrc -- run `bun install` first." }

Write-Host "==> Cook: compiling addon content via resourcecompiler" -ForegroundColor Cyan
# Community-validated invocation -- VALIDATE against your tools version before trusting in CI.
& $RC -game (Join-Path $Dota "game\dota") -i "$ContentSrc\*" -r
if ($LASTEXITCODE -ne 0) { throw "resourcecompiler failed ($LASTEXITCODE)" }
Write-Host "Cook OK. Cooked addon at $GameOut" -ForegroundColor Green

if ($WorkshopId -le 0) {
    Write-Host @"

Build + cook complete. No -WorkshopId given, so stopping here.
Next: open the Workshop Tools (bun run launch) and use the GUI Publish button.
First publish MINTS the item ID -- record it (docs/PUBLISHING.md) to enable
scripted updates on later runs.
"@ -ForegroundColor Yellow
    return
}

if (-not $SteamUser) { throw "-SteamUser (or `$env:ARCHER_WARS_STEAM_USER) required to upload." }

# Resolve the VDF template into a temp file with absolute paths filled in.
$vdfTemplate = Join-Path $RepoRoot "workshop\$Addon.vdf"
$preview     = Join-Path $ContentSrc "$Addon.jpg"   # adjust if your preview lives elsewhere
$changenote  = (& git -C $RepoRoot rev-parse --short HEAD) 2>$null
if (-not $changenote) { $changenote = "manual build" }

$vdf = (Get-Content $vdfTemplate -Raw) `
    -replace '"publishedfileid"\s+"0"', "`"publishedfileid`" `"$WorkshopId`"" `
    -replace '__CONTENT_FOLDER__', ($GameOut -replace '\\', '\\') `
    -replace '__PREVIEW_FILE__',   ((Test-Path $preview) ? ($preview -replace '\\', '\\') : '') `
    -replace '__CHANGENOTE__',     "build $changenote"

$resolved = Join-Path $env:TEMP "archer_wars_workshop.vdf"
Set-Content -Path $resolved -Value $vdf -Encoding ASCII

Write-Host "==> Upload: steamcmd workshop_build_item -> item $WorkshopId" -ForegroundColor Cyan
& steamcmd +login $SteamUser +workshop_build_item $resolved +quit
if ($LASTEXITCODE -ne 0) { throw "steamcmd upload failed ($LASTEXITCODE). Fall back to GUI Publish." }
Write-Host "Uploaded to Workshop item $WorkshopId." -ForegroundColor Green
