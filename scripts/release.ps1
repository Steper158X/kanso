<#
.SYNOPSIS
  Builds a signed Kanso release: the Windows zip (what the updater installs), the
  Windows installer, the Android APK signed with the release key, and latest.json
  signed with the update key. Optionally uploads them as a GitHub release.

.DESCRIPTION
  The keys live outside the repository, in -Keys (default: ~\.kanso-keys):
    update.secret       signs latest.json; its update.pub is nsh.json's updater.publicKey
    kanso-release.jks   the Android release keystore (alias "kanso")
    secrets.env         NSH_KEYSTORE_PASSWORD=<the keystore's password>
  Losing update.secret or the keystore means installed apps can no longer
  update: back up that folder somewhere safe (a password manager, an offline drive).

  Before each release, raise "version" (semver) and "build" in nsh.json.

  -Prerelease publishes a GitHub pre-release (also implied by a version with a
  suffix, such as 0.0.2-beta.1). The updater reads releases/latest, which skips
  pre-releases: installed apps are not offered them (see docs/RELEASING.md).

.EXAMPLE
  ./scripts/release.ps1                 # build into .nsh/release/<version>
  ./scripts/release.ps1 -Publish        # also create the GitHub release v<version>
  ./scripts/release.ps1 -Publish -Prerelease -Title "Kanso 0.0.1 Beta"
  ./scripts/release.ps1 -Notes CHANGES.md -SkipTests
#>
param(
  [string]$Keys = (Join-Path $env:USERPROFILE ".kanso-keys"),
  [string]$Notes,
  [string]$Title,
  [switch]$Publish,
  [switch]$Prerelease,
  [switch]$SkipTests
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

function Invoke-Step([string]$name, [scriptblock]$block) {
  Write-Host "==> $name" -ForegroundColor Cyan
  & $block
  if ($LASTEXITCODE -ne 0) { throw "$name failed (exit $LASTEXITCODE)" }
}

foreach ($file in "update.secret", "kanso-release.jks", "secrets.env") {
  if (-not (Test-Path (Join-Path $Keys $file))) { throw "Missing $file in $Keys" }
}
foreach ($line in Get-Content (Join-Path $Keys "secrets.env")) {
  if ($line -match '^\s*([A-Z_]+)=(.*)$') { Set-Item "env:$($Matches[1])" $Matches[2] }
}

$app = Get-Content nsh.json -Raw | ConvertFrom-Json
$version = $app.version
$repo = $app.updater.github
$tag = "v$version"
if ($version -match '-') { $Prerelease = $true }
if (-not $Title) { $Title = "Kanso $version" }
$out = Join-Path $root ".nsh/release/$version"
if (Test-Path $out) { Remove-Item -Recurse -Force $out }
New-Item -ItemType Directory -Force $out | Out-Null

Invoke-Step "type check" { nsh check }
if (-not $SkipTests) { Invoke-Step "tests" { nsh test } }

Invoke-Step "package Windows" { nsh package --target windows -o $out }
Invoke-Step "package Android" {
  nsh package --target android -o $out --keystore (Join-Path $Keys "kanso-release.jks") --key-alias kanso
}

# The updater's archive is <Name>-<version>-windows-<arch>.zip; the installer is
# for first installs (the updater replaces what either one installed).
$archives = @(Get-ChildItem $out -File -Filter "*-$version-*.zip")
if (-not $archives) { throw "nsh package wrote no update archive (is nsh.json's updater set?)" }
$apk = Get-ChildItem $out -File -Filter "*.apk" | Select-Object -First 1
$setup = Get-ChildItem $out -File -Filter "*-setup.exe" | Select-Object -First 1
if (-not $setup) { Write-Warning "No installer: install Inno Setup 6 (winget install JRSoftware.InnoSetup)." }

# Android cannot install updates itself: the prompt opens the release's APK.
$apkName = "Kanso-$version.apk"
if ($apk) { Move-Item $apk.FullName (Join-Path $out $apkName) -Force }
$base = "https://github.com/$repo/releases/download/$tag"
$manifestArgs = @($archives.FullName) + @("--entry", $root, "--key", (Join-Path $Keys "update.secret"), "--base-url", $base, "-o", $out)
if ($apk) { $manifestArgs += @("--link", "android=$base/$apkName") }
if ($Notes) { $manifestArgs += @("--notes", (Resolve-Path $Notes)) }
Invoke-Step "update manifest" { nsh update-manifest @manifestArgs }

$assets = @($archives.FullName) + @(Join-Path $out "latest.json")
if (Test-Path (Join-Path $out "latest.json.sig")) { $assets += Join-Path $out "latest.json.sig" }
if ($apk) { $assets += Join-Path $out $apkName }
if ($setup) { $assets += $setup.FullName }
$assets += @(Get-ChildItem $out -File -Filter "notes*.md" | ForEach-Object FullName)

Write-Host ""
Write-Host "Release $tag is in $out" -ForegroundColor Green
$assets | ForEach-Object { Write-Host "  $(Split-Path -Leaf $_)" }

if ($Publish) {
  # The updater reads the release anonymously: the repository (or at least
  # its releases) must be public for installed apps to see it.
  $visibility = gh repo view $repo --json visibility --jq .visibility
  if ($visibility -ne "PUBLIC") { Write-Warning "$repo is ${visibility}: installed apps cannot download its releases." }
  $notesArgs = if ($Notes) { @("--notes-file", $Notes) } else { @("--notes", "Kanso $version") }
  if ($Prerelease) { $notesArgs += "--prerelease" }
  # A missing tag is created on the commit that was built, not on main's tip.
  $commit = git rev-parse HEAD
  Invoke-Step "GitHub release" { gh release create $tag @assets --repo $repo --target $commit --title $Title @notesArgs }
}
