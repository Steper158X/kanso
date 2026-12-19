<#
.SYNOPSIS
  Checks a release that scripts/release.ps1 built and signed, before it is
  published: the files, their signatures, latest.json and the APK's certificate.
  It reads public keys only.

.DESCRIPTION
  - each download has a .sig that docs/kanso-files.pub.pem verifies
  - latest.json.sig verifies with nsh.json's updater.publicKey
  - latest.json names this version and each archive's URL, size and SHA-256
  - the APK has this version and the certificate of the published APKs: Android
    installs an update only over an app signed with the same one

  -Complete also fails when one of the seven packages is missing, or when the
  Android SDK's build tools that read the APK are.

.EXAMPLE
  ./scripts/check-release.ps1 .nsh/release/0.0.2 -Complete
#>
param(
  [Parameter(Mandatory)][string]$Dir,
  [switch]$Complete
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
. (Join-Path $PSScriptRoot "openssl.ps1")

# SHA-256 of the release certificate (kanso-release.jks, alias "kanso").
$apkCertificate = "39da6a00d8bf41ca08e603a855df2e2aba46c7928a53f1d44bacefd2598aadaa"

$Dir = (Resolve-Path $Dir).Path
$app = Get-Content (Join-Path $root "nsh.json") -Raw | ConvertFrom-Json
$version = $app.version
$base = "https://github.com/$($app.updater.github)/releases/download/v$version"
$openssl = Get-OpenSsl

function Assert-Release([bool]$ok, [string]$what) {
  if (-not $ok) { throw "Release check failed: $what" }
  Write-Host "  ok  $what"
}

function Test-Signature([string]$publicKey, [string]$file, [string]$signature) {
  & $openssl pkeyutl -verify -pubin -inkey $publicKey -rawin -in $file -sigfile $signature | Out-Null
  $LASTEXITCODE -eq 0
}

# The Android SDK's newest build tools, or $null.
function Get-BuildTools {
  foreach ($sdk in $env:ANDROID_HOME, $env:ANDROID_SDK_ROOT, "$env:LOCALAPPDATA\Android\Sdk") {
    if (-not $sdk -or -not (Test-Path "$sdk\build-tools")) { continue }
    $tools = Get-ChildItem "$sdk\build-tools" -Directory |
      Where-Object { $_.Name -match '^\d+(\.\d+)+$' -and (Test-Path "$($_.FullName)\apksigner.bat") } |
      Sort-Object { [version]$_.Name } | Select-Object -Last 1
    if ($tools) { return $tools.FullName }
  }
}

# The packages. The .deb and .rpm write a suffix their own way: since nsh
# 0.10 with a tilde (0.0.4~beta.1), which sorts before the release itself.
$apk = "Kanso-$version.apk"
$windows = "Kanso-$version-windows-x86_64.zip"
$linux = "Kanso-$version-linux-x86_64.tar.gz"
$packageVersion = $version -replace '-', '~'
$expected = @($windows, "Kanso-setup.exe", $linux, "Kanso-x86_64.AppImage",
  "kanso_${packageVersion}_amd64.deb", "kanso-$packageVersion-1.x86_64.rpm", $apk)
$present = @(Get-ChildItem $Dir -File | Where-Object { $expected -ccontains $_.Name } | ForEach-Object Name)
if ($Complete) {
  $missing = @($expected | Where-Object { $present -cnotcontains $_ })
  Assert-Release (-not $missing) "all $($expected.Count) packages are there$(if ($missing) { ", missing: $($missing -join ', ')" })"
}

$filePub = Join-Path $root "docs/kanso-files.pub.pem"
foreach ($name in $present) {
  $file = Join-Path $Dir $name
  Assert-Release ((Test-Path "$file.sig") -and (Test-Signature $filePub $file "$file.sig")) "$name matches its .sig"
}

# nsh signs "nsh-updater-manifest", a zero byte and the file, and writes raw
# Ed25519 in base64; OpenSSL reads the key as a PEM with this fixed prefix, and
# the signature as bytes.
$manifestFile = Join-Path $Dir "latest.json"
$temp = Join-Path ([IO.Path]::GetTempPath()) ([Guid]::NewGuid())
New-Item -ItemType Directory $temp | Out-Null
try {
  $der = [byte[]](0x30, 0x2a, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x03, 0x21, 0x00) + [Convert]::FromBase64String($app.updater.publicKey)
  [IO.File]::WriteAllText("$temp\update.pem", "-----BEGIN PUBLIC KEY-----`n$([Convert]::ToBase64String($der))`n-----END PUBLIC KEY-----`n")
  [IO.File]::WriteAllBytes("$temp\latest.sig", [Convert]::FromBase64String((Get-Content "$manifestFile.sig" -Raw).Trim()))
  [IO.File]::WriteAllBytes("$temp\latest.signed", [Text.Encoding]::ASCII.GetBytes("nsh-updater-manifest`0") + [IO.File]::ReadAllBytes($manifestFile))
  Assert-Release (Test-Signature "$temp\update.pem" "$temp\latest.signed" "$temp\latest.sig") "latest.json matches its .sig and nsh.json's updater key"
} finally {
  Remove-Item -Recurse -Force $temp
}

$manifest = [IO.File]::ReadAllText($manifestFile) | ConvertFrom-Json
Assert-Release ($manifest.id -ceq $app.id -and $manifest.version -ceq $version) "latest.json is $($app.id) $version"
foreach ($entry in @("windows-x86_64", $windows), @("linux-x86_64", $linux)) {
  $platform, $name = $entry
  if ($present -cnotcontains $name) { continue }
  $file = Get-Item (Join-Path $Dir $name)
  $listed = $manifest.platforms.$platform
  Assert-Release ($listed.url -ceq "$base/$name" -and $listed.size -eq $file.Length -and
    $listed.sha256 -eq (Get-FileHash $file.FullName -Algorithm SHA256).Hash) "latest.json has the URL, size and SHA-256 of $name"
}

if ($present -ccontains $apk) {
  Assert-Release ($manifest.platforms.android.url -ceq "$base/$apk") "latest.json links to $apk"
  $tools = Get-BuildTools
  if ($tools) {
    $file = Join-Path $Dir $apk
    $signers = @(& "$tools\apksigner.bat" verify --print-certs $file)
    Assert-Release ($LASTEXITCODE -eq 0) "$apk has a valid APK signature"
    $certificates = @($signers | ForEach-Object { if ($_ -match 'certificate SHA-256 digest: ([0-9a-f]{64})') { $Matches[1] } } | Select-Object -Unique)
    Assert-Release ($certificates.Count -eq 1 -and $certificates[0] -eq $apkCertificate) "$apk has the release certificate ($($certificates -join ', '))"
    $badging = @(& "$tools\aapt2.exe" dump badging $file)[0]
    Assert-Release ($badging -match "name='$([regex]::Escape($app.id))' versionCode='$($app.build)' versionName='$([regex]::Escape($version))'") "$apk is $version (build $($app.build))"
  } elseif ($Complete) {
    throw "Release check failed: no Android SDK build tools to read $apk with (set ANDROID_HOME)"
  } else {
    Write-Warning "No Android SDK build tools: the certificate of $apk was not checked."
  }
}
$global:LASTEXITCODE = 0
