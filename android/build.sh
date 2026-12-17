#!/usr/bin/env bash
# Build the standalone test APK from the same static files served by the PWA.
set -euo pipefail
umask 077
here=$(cd "$(dirname "$0")" && pwd)
www=${WWW:-$here/../www}
tools=${BUILD_TOOLS:-${ANDROID_HOME:?set ANDROID_HOME}/build-tools/36.0.0}
sdk=${ANDROID_JAR:-$ANDROID_HOME/platforms/android-36/android.jar}
variant=offline
if [[ "${CONNECTED:-0}" == 1 ]]; then variant=connected; fi
out=${1:-"$here/../../Pulse-Android-$variant.apk"}
build=$(mktemp -d)
trap 'rm -rf -- "$build"' EXIT
mkdir -p "$build"/{classes,dex,gen,res/drawable-nodpi,assets}
cp -R "$here/res/." "$build/res"
sources=("$here/$variant/OptionalConnections.java")
for file in "$here"/*.java; do
    case "$file" in
      */ChatPlan*.java|*/VoiceReader*.java) [[ "$variant" == connected ]] || continue ;;
    esac
    sources+=("$file")
done
manifest="$build/AndroidManifest.xml"
# The Java namespace remains unchanged. Signed releases install alongside the
# 0.5 previews, whose one-time signing keys cannot authenticate an update.
id=app.artsoul.pulse.preview
label="ArtSoul Pulse"
if [[ "$variant" == connected ]]; then
    id=app.artsoul.pulse.connected
    label="Pulse Connected"
fi
if [[ -n "${PULSE_KEYSTORE:-}" ]]; then
    : "${PULSE_PASSWORD:?set PULSE_PASSWORD for the private signing key}"
    version=$(sed -n 's/.*android:versionName="\([^"]*\)".*/\1/p' "$here/AndroidManifest.xml")
    if [[ "$variant" == connected ]]; then
        id=app.artsoul.pulse.online
        label="Pulse Connected $version"
    else
        id=app.artsoul.pulse.offline
        label="Pulse Offline $version"
    fi
fi
sed -e "s/package=\"app\.artsoul\.pulse\.preview\"/package=\"$id\"/" \
    -e 's/android:name="\./android:name="app.artsoul.pulse.preview./g' \
    -e "s/app\.artsoul\.pulse\.preview\.capture/$id.capture/" \
    -e "s/label=\"ArtSoul Pulse\"/label=\"$label\"/" \
    "$here/AndroidManifest.xml" > "$manifest"
if [[ "$variant" == connected ]]; then
    sed -i -e '/<uses-sdk/a\    <uses-permission android:name="android.permission.INTERNET" />' \
        -e '/android:host="talk"/a\                <data android:scheme="artsoulpulse" android:host="signin" />' \
        -e '/<provider/i\        <activity android:name="app.artsoul.pulse.preview.VoiceReaderActivity" android:process=":reader" android:exported="false" android:excludeFromRecents="true" />' \
        "$manifest"
fi
cp "$www/icon-512.png" "$build/res/drawable-nodpi/pulse.png"
test -f "$www/index.html"
for asset in "$www"/*; do
    case "$asset" in
      */sw.js) continue ;; # No service worker: the entire origin is packaged.
      *.html|*.css|*.js|*.mjs|*.svg|*.png|*.webmanifest|*.woff2|*.ico|*.json) cp "$asset" "$build/assets/" ;;
    esac
done
model_runtime="${GGUF_JS:-$here/../inference/dist/gguf.js}"
if [[ ! -s "$model_runtime" ]]; then
    echo "Build the local runtime in inference/ with npm ci --ignore-scripts && npm run build" >&2
    exit 1
fi
cp "$model_runtime" "$build/assets/gguf.js"
"$tools/aapt2" compile --dir "$build/res" -o "$build/resources.zip"
"$tools/aapt2" link --custom-package app.artsoul.pulse.preview --java "$build/gen" -I "$sdk" --manifest "$manifest" -A "$build/assets" \
    -o "$build/unsigned.apk" "$build/resources.zip"
java com.sun.tools.javac.Main -source 8 -target 8 -bootclasspath "$sdk:$tools/core-lambda-stubs.jar" -Xlint:-options \
    -encoding UTF-8 -d "$build/classes" "${sources[@]}" "$build/gen/app/artsoul/pulse/preview/R.java"
"$tools/d8" --min-api 30 --lib "$sdk" --output "$build/dex" \
    "$build"/classes/app/artsoul/pulse/preview/*.class
zip -qj "$build/unsigned.apk" "$build/dex/classes.dex"
"$tools/zipalign" -f 4 "$build/unsigned.apk" "$build/aligned.apk"
# Never ship the signing key. By default a fresh test identity is discarded after every build.
if [[ -z "${PULSE_KEYSTORE:-}" ]]; then
    PULSE_KEYSTORE="$build/preview.p12"
    export PULSE_PASSWORD=$(od -An -N32 -tx1 /dev/urandom | tr -d ' \n')
    keytool -genkeypair -storetype PKCS12 -alias pulse -keyalg RSA -keysize 3072 \
        -keystore "$PULSE_KEYSTORE" -storepass:env PULSE_PASSWORD -validity 3650 -dname "CN=Pulse Local Preview"
fi
"$tools/apksigner" sign --ks "$PULSE_KEYSTORE" --ks-key-alias pulse --ks-pass env:PULSE_PASSWORD \
    --v4-signing-enabled false --out "$out" "$build/aligned.apk"
"$tools/apksigner" verify --verbose --print-certs "$out"
"$tools/zipalign" -c 4 "$out"
"$tools/aapt" dump permissions "$out"
sha256sum "$out"
