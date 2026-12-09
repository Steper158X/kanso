#!/bin/sh
# Builds android/libs/kanso-media.jar from android/java (run after changing it;
# the jar is committed, so building the app needs no JDK).
set -e
cd "$(dirname "$0")"
SDK="${ANDROID_HOME:-${LOCALAPPDATA:-$HOME/AppData/Local}/Android/Sdk}"
PLATFORM="$(ls -d "$SDK"/platforms/android-* | sort -V | head -1)"
OUT="$(mktemp -d)"
javac --release 11 -cp "$PLATFORM/android.jar" -d "$OUT" $(find java -name '*.java')
mkdir -p libs
# The JDK's `jar` is often not on PATH: a jar is a zip.
(cd "$OUT" && python -c "import sys,zipfile,os
z=zipfile.ZipFile(sys.argv[1],'w',zipfile.ZIP_DEFLATED)
[z.write(os.path.join(r,f),os.path.relpath(os.path.join(r,f)).replace(os.sep,'/')) for r,_,fs in os.walk('.') for f in sorted(fs)]" "$OLDPWD/libs/kanso-media.jar")
rm -rf "$OUT"
echo "built android/libs/kanso-media.jar"
