<#
.SYNOPSIS
  Builds a signed Kanso release: the Windows zip (what the updater installs), the
  Windows installer, the Android APK signed with the release key, and latest.json
  signed with the update key. With -Linux, also the Linux packages (AppImage,
  .deb, .rpm and the updater's .tar.gz) that scripts/package-linux.sh built on
  Linux. Optionally uploads them as a GitHub release.

.DESCRIPTION
  The keys live outside the repository, in -Keys (default: ~\.kanso-keys):
    update.secret       signs latest.json; its update.pub is nsh.json's updater.publicKey
    kanso-release.jks   the Android release keystore (alias "kanso")
    secrets.env         NSH_KEYSTORE_PASSWORD=<the keystore's password>
    files.pem           Ed25519 key that writes a <file>.sig beside each download;
                        its public half is docs/kanso-files.pub.pem
  Losing update.secret or the keystore means installed apps can no longer
  update: back up that folder somewhere safe (a password manager, an offline drive).

  -Only builds one platform's packages without publishing anything, and
  -Packages signs (and with -Publish, publishes) packages built that way. The
  release workflow builds the platforms on separate runners like this, so each
  runner has only the keys it needs: none for Windows, the keystore and
  secrets.env for Android, update.secret and files.pem for -Packages.

  Every release is checked with scripts/check-release.ps1 before it is published.

  Before each release, raise "version" (semver) and "build" in nsh.json.

  -Prerelease publishes a GitHub pre-release (also implied by a version with a
  suffix, such as 0.0.2-beta.1). The updater's default source reads
  releases/latest, which skips pre-releases. Apps on the "prerelease" channel
  (Settings -> Updates) read the copy of the newest manifest that -Publish keeps
  on the prerelease-channel release instead.

.EXAMPLE
  ./scripts/release.ps1                 # build into .nsh/release/<version>
  ./scripts/release.ps1 -Publish        # also create the GitHub release v<version>
  ./scripts/release.ps1 -Publish -Prerelease -Title "Kanso 0.0.1 Beta"
  ./scripts/release.ps1 -Notes CHANGES.md -SkipTests
  ./scripts/release.ps1 -Linux .\linux-out -Publish   # with scripts/package-linux.sh's output
  ./scripts/release.ps1 -Only Windows   # build into .nsh/release/<version>-windows
  ./scripts/release.ps1 -Only Android -SkipTests
  ./scripts/release.ps1 -Packages .\packages   # all seven packages, from all three platforms
#>
param(
  [string]$Keys = (Join-Path $env:USERPROFILE ".kanso-keys"),
  [string]$Notes,
  [string]$Title,
  [string]$Linux,
  [ValidateSet("Windows", "Android")][string]$Only,
  [string]$Packages,
  [switch]$Publish,
  [switch]$Prerelease,
  [switch]$SkipTests
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root
. (Join-Path $PSScriptRoot "openssl.ps1")

if ($Only -and ($Packages -or $Linux -or $Publish)) { throw "-Only builds one platform: use it without -Packages, -Linux and -Publish." }
if ($Packages -and $Linux) { throw "-Packages already has the Linux packages: use it without -Linux." }
$buildWindows = -not $Packages -and $Only -ne "Android"
$buildAndroid = -not $Packages -and $Only -ne "Windows"

function Invoke-Step([string]$name, [scriptblock]$block) {
  Write-Host "==> $name" -ForegroundColor Cyan
  & $block
  if ($LASTEXITCODE -ne 0) { throw "$name failed (exit $LASTEXITCODE)" }
}

# Semantic version order: 1 when $a is newer, -1 when older, 0 when the same
# (0.0.2-beta.1 < 0.0.2-beta.2 < 0.0.2-rc.1 < 0.0.2). Windows PowerShell has
# no [semver].
function Compare-SemVer([string]$a, [string]$b) {
  $coreA, $preA = ($a -split '\+')[0] -split '-', 2
  $coreB, $preB = ($b -split '\+')[0] -split '-', 2
  $numA = @($coreA -split '\.' | ForEach-Object { [long]$_ })
  $numB = @($coreB -split '\.' | ForEach-Object { [long]$_ })
  for ($i = 0; $i -lt 3; $i++) {
    if ($numA[$i] -ne $numB[$i]) { return [Math]::Sign($numA[$i] - $numB[$i]) }
  }
  if (-not $preA -and -not $preB) { return 0 }
  if (-not $preA) { return 1 }
  if (-not $preB) { return -1 }
  $idsA = $preA -split '\.'
  $idsB = $preB -split '\.'
  for ($i = 0; $i -lt [Math]::Min($idsA.Count, $idsB.Count); $i++) {
    $x = $idsA[$i]; $y = $idsB[$i]
    $xNum = $x -match '^\d+$'; $yNum = $y -match '^\d+$'
    if ($xNum -and $yNum) { $d = [Math]::Sign([long]$x - [long]$y) }
    elseif ($xNum) { $d = -1 }
    elseif ($yNum) { $d = 1 }
    else { $d = [Math]::Sign([string]::CompareOrdinal($x, $y)) }
    if ($d -ne 0) { return $d }
  }
  return [Math]::Sign($idsA.Count - $idsB.Count)
}

# gh's output, or $null when it fails (a missing release, say). Windows
# PowerShell turns a native command's stderr into errors that "Stop" throws.
function Invoke-GhQuiet {
  $ErrorActionPreference = "Continue"
  $output = & gh @args 2>$null
  if ($LASTEXITCODE -ne 0) { $global:LASTEXITCODE = 0; return $null }
  $output
}

$keyFiles = @()
if (-not $Only) { $keyFiles += "update.secret", "files.pem" }
if ($buildAndroid) { $keyFiles += "kanso-release.jks", "secrets.env" }
foreach ($file in $keyFiles) {
  if (-not (Test-Path (Join-Path $Keys $file))) { throw "Missing $file in $Keys" }
}
if ($buildAndroid) {
  foreach ($line in Get-Content (Join-Path $Keys "secrets.env")) {
    if ($line -match '^\s*([A-Z_]+)=(.*)$') { Set-Item "env:$($Matches[1])" $Matches[2] }
  }
}

$app = Get-Content nsh.json -Raw | ConvertFrom-Json
$version = $app.version
$repo = $app.updater.github
$tag = "v$version"
if ($version -match '-') { $Prerelease = $true }
if (-not $Title) { $Title = "Kanso $version" }
$out = Join-Path $root ".nsh/release/$version"
if ($Only) { $out += "-$($Only.ToLowerInvariant())" }
if ($Packages) {
  $Packages = (Resolve-Path $Packages).Path
  if ("$Packages\".StartsWith([IO.Path]::GetFullPath($out) + "\", "OrdinalIgnoreCase")) { throw "-Packages cannot be in ${out}: it is cleared first." }
}
if (Test-Path $out) { Remove-Item -Recurse -Force $out }
New-Item -ItemType Directory -Force $out | Out-Null

$apkName = "Kanso-$version.apk"
if ($Packages) {
  $Linux = $Packages
  $built = @("*-$version-windows-*.zip", "*-setup.exe", $apkName | ForEach-Object {
    $found = @(Get-ChildItem $Packages -File -Filter $_)
    if ($found.Count -ne 1) { throw "Expected one $_ in $Packages (built for another version?)" }
    $found
  })
  $built | ForEach-Object { Copy-Item $_.FullName $out }
} else {
  Invoke-Step "type check" { nsh check }
  if (-not $SkipTests) { Invoke-Step "tests" { nsh test } }
}

if ($buildWindows) { Invoke-Step "package Windows" { nsh package --target windows -o $out } }
if ($buildAndroid) {
  Invoke-Step "package Android" {
    nsh package --target android -o $out --keystore (Join-Path $Keys "kanso-release.jks") --key-alias kanso
  }
}

# The updater's archive is <Name>-<version>-windows-<arch>.zip; the installer is
# for first installs (the updater replaces what either one installed).
$archives = @(Get-ChildItem $out -File -Filter "*-$version-*.zip")
if (-not $archives -and $Only -ne "Android") { throw "nsh package wrote no update archive (is nsh.json's updater set?)" }

# Linux is packaged on Linux (scripts/package-linux.sh): its .tar.gz joins the
# update archives, the AppImage, .deb and .rpm are for first installs.
$linuxPackages = @()
if ($Linux) {
  if (-not (Test-Path $Linux)) { throw "No Linux packages in $Linux" }
  $linuxArchives = @(Get-ChildItem $Linux -File -Filter "*-$version-linux-*.tar.gz")
  $linuxPackages = @(Get-ChildItem $Linux -File | Where-Object { $_.Extension -in ".AppImage", ".deb", ".rpm" })
  if (-not $linuxArchives) { throw "No *-$version-linux-*.tar.gz in $Linux (built for another version?)" }
  if ($linuxPackages.Count -ne 3) { throw "Expected an AppImage, a .deb and a .rpm in $Linux" }
  $archives += @($linuxArchives + $linuxPackages | ForEach-Object { Copy-Item $_.FullName $out -PassThru } |
    Where-Object { $_.Name -like "*.tar.gz" })
  $linuxPackages = @($linuxPackages | ForEach-Object { Join-Path $out $_.Name })
}
$apk = Get-ChildItem $out -File -Filter "*.apk" | Select-Object -First 1
$setup = Get-ChildItem $out -File -Filter "*-setup.exe" | Select-Object -First 1
if (-not $setup -and $Only -ne "Android") { Write-Warning "No installer: install Inno Setup 6 (winget install JRSoftware.InnoSetup)." }

# Android cannot install updates itself: the prompt opens the release's APK.
if ($apk -and $apk.Name -cne $apkName) { Move-Item $apk.FullName (Join-Path $out $apkName) -Force }
if ($Only) {
  Write-Host "The $Only packages are in $out" -ForegroundColor Green
  return
}
$base = "https://github.com/$repo/releases/download/$tag"
$manifestArgs = @($archives.FullName) + @("--entry", $root, "--key", (Join-Path $Keys "update.secret"), "--base-url", $base, "-o", $out)
if ($apk) { $manifestArgs += @("--link", "android=$base/$apkName") }
if ($Notes) { $manifestArgs += @("--notes", (Resolve-Path $Notes)) }
Invoke-Step "update manifest" { nsh update-manifest @manifestArgs }

# A detached Ed25519 signature beside each download, for people who check what
# they downloaded by hand. The updater does not need them:
# the signed latest.json holds each archive's SHA-256.
$downloads = @($archives.FullName)
if ($apk) { $downloads += Join-Path $out $apkName }
if ($setup) { $downloads += $setup.FullName }
$downloads += $linuxPackages
$downloads = @($downloads | Select-Object -Unique)
$openssl = Get-OpenSsl
$fileKey = (Join-Path $Keys "files.pem") -replace '\\', '/'
$filePub = (Join-Path $root "docs/kanso-files.pub.pem") -replace '\\', '/'
$signatures = @()
foreach ($download in $downloads) {
  $file = $download -replace '\\', '/'
  Invoke-Step "sign $(Split-Path -Leaf $download)" {
    & $openssl pkeyutl -sign -inkey $fileKey -rawin -in $file -out "$file.sig"
    if ($LASTEXITCODE -eq 0) { & $openssl pkeyutl -verify -pubin -inkey $filePub -rawin -in $file -sigfile "$file.sig" | Out-Null }
  }
  $signatures += "$download.sig"
}

$assets = @($archives.FullName) + @(Join-Path $out "latest.json")
if (Test-Path (Join-Path $out "latest.json.sig")) { $assets += Join-Path $out "latest.json.sig" }
if ($apk) { $assets += Join-Path $out $apkName }
if ($setup) { $assets += $setup.FullName }
$assets += $linuxPackages
$assets += $signatures
$assets += @(Get-ChildItem $out -File -Filter "notes*.md" | ForEach-Object FullName)

Write-Host ""
Write-Host "Release $tag is in $out" -ForegroundColor Green
$assets | ForEach-Object { Write-Host "  $(Split-Path -Leaf $_)" }

Invoke-Step "check the release" { & (Join-Path $PSScriptRoot "check-release.ps1") $out -Complete:([bool]$Packages) }

if (-not $Publish) {
  Write-Host "Not published (no -Publish): $tag, titled ""$Title""$(if ($Prerelease) { ', a pre-release' })." -ForegroundColor Yellow
}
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

  # The "prerelease" update channel (nsh.json updater.channels) reads
  # latest.json from the prerelease-channel release: a copy of the newest
  # release's manifest, full release or pre-release. Its archives' URLs point
  # at their own release (--base-url), so only the manifest moves. That release
  # is a pre-release itself, so GitHub never makes it releases/latest.
  $channelTag = "prerelease-channel"
  $feed = Invoke-GhQuiet release view $channelTag --repo $repo --json assets --jq '.assets[].name'
  $feedVersion = $null
  if ($null -eq $feed) {
    Invoke-Step "create the $channelTag release" {
      gh release create $channelTag --repo $repo --target $commit --prerelease --title "Pre-release update channel" `
        --notes "Not a release to download: Kanso's updater reads latest.json here for apps on the pre-release channel. Each release copies its manifest here when it is the newest version."
    }
    $feed = @()
  } else {
    $feedManifest = Invoke-GhQuiet release download $channelTag --repo $repo --pattern latest.json --output -
    if ($feedManifest) { $feedVersion = (($feedManifest -join "`n") | ConvertFrom-Json).version }
  }
  if ($feedVersion -and (Compare-SemVer $version $feedVersion) -lt 0) {
    Write-Host "The $channelTag channel stays on $feedVersion, newer than $version." -ForegroundColor Yellow
  } else {
    $channelAssets = @(Join-Path $out "latest.json")
    if (Test-Path (Join-Path $out "latest.json.sig")) { $channelAssets += Join-Path $out "latest.json.sig" }
    $channelAssets += @(Get-ChildItem $out -File -Filter "notes*.md" | ForEach-Object FullName)
    Invoke-Step "update the $channelTag channel to $version" { gh release upload $channelTag @channelAssets --repo $repo --clobber }
    # Notes in a language this release has none in would otherwise stay.
    $names = @($channelAssets | ForEach-Object { Split-Path -Leaf $_ })
    foreach ($stale in @($feed | Where-Object { $_ -like "notes*.md" -and $names -notcontains $_ })) {
      Invoke-Step "remove the stale $stale" { gh release delete-asset $channelTag $stale --repo $repo --yes }
    }
  }
}
