# OpenSSL: on PATH (GitHub's Windows runners), else the one Git for Windows ships.
function Get-OpenSsl {
  $command = Get-Command openssl -ErrorAction SilentlyContinue
  if ($command) { return $command.Source }
  foreach ($candidate in "$env:ProgramFiles\Git\usr\bin\openssl.exe", "$env:ProgramFiles\Git\mingw64\bin\openssl.exe") {
    if (Test-Path $candidate) { return $candidate }
  }
  throw "OpenSSL not found: install Git for Windows or put openssl on PATH."
}
