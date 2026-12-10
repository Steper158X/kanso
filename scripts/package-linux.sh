#!/usr/bin/env bash
# Packages Kanso for Linux into one directory: the AppImage, the Debian (.deb)
# and RPM (.rpm) packages, and the <Name>-<version>-linux-<arch>.tar.gz the
# updater installs. Runs on Linux with GTK 4.14+ (e.g. Ubuntu 24.04) and the
# libgtk-4-dev, libwebkitgtk-6.0-dev and rpm packages, appimagetool, Rust and
# nsh installed; release.ps1 -Linux <dir> adds the result to a release.
#
#   bash scripts/package-linux.sh            # into .nsh/release/<version>-linux
#   bash scripts/package-linux.sh out/linux
#   bash scripts/package-linux.sh out/linux --skip-tests
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
cd "$root"

version="$(sed -n 's/^[[:space:]]*"version":[[:space:]]*"\([^"]*\)".*/\1/p' nsh.json | head -n 1)"
out="${1:-.nsh/release/$version-linux}"
skip_tests="${2:-}"

rm -rf "$out"
mkdir -p "$out"

step() { printf '\033[36m==> %s\033[0m\n' "$1"; }

step "type check"
nsh check
if [[ "$skip_tests" != "--skip-tests" ]]; then
  step "tests"
  nsh test
fi

# Each format also writes the directory and the .tar.gz: packaging into one
# directory leaves one of each next to the three packages.
for format in appimage deb rpm; do
  step "package Linux ($format)"
  nsh package --target linux --format "$format" -o "$out"
done

shopt -s nullglob
archives=("$out"/*-"$version"-linux-*.tar.gz)
packages=("$out"/*.AppImage "$out"/*.deb "$out"/*.rpm)
if [[ ${#archives[@]} -eq 0 ]]; then
  echo "nsh package wrote no update archive (*-$version-linux-*.tar.gz)" >&2
  exit 1
fi
if [[ ${#packages[@]} -ne 3 ]]; then
  echo "Expected an AppImage, a .deb and a .rpm in $out, found: ${packages[*]:-none}" >&2
  exit 1
fi

echo
printf '\033[32mLinux packages are in %s\033[0m\n' "$out"
for file in "${archives[@]}" "${packages[@]}"; do echo "  $(basename "$file")"; done
