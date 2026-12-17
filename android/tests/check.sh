#!/usr/bin/env bash
# Compile and exercise the decisions used by the local Android voice bridge.
set -euo pipefail
cd "$(dirname "$0")/../.."
classes=$(mktemp -d)
trap 'rm -rf -- "$classes"' EXIT
tools=${BUILD_TOOLS:-$ANDROID_HOME/build-tools/36.0.0}
sdk=${ANDROID_JAR:-$ANDROID_HOME/platforms/android-36/android.jar}
mkdir -p "$classes"/{gen,res/drawable-nodpi}
cp -R android/res/. "$classes/res"
cp www/icon-512.png "$classes/res/drawable-nodpi/pulse.png"
"$tools/aapt2" compile --dir "$classes/res" -o "$classes/res.zip"
"$tools/aapt2" link --java "$classes/gen" -I "$sdk" --manifest android/AndroidManifest.xml \
    -o "$classes/resources.apk" "$classes/res.zip"
java com.sun.tools.javac.Main -encoding UTF-8 -cp "$sdk" -d "$classes" \
    android/{SpeechInput,DeviceCapabilities,NativeLanguage,VoiceCommand,LauncherApp,KnownLaunch,ExternalHandoff}.java \
    android/tests/{DeviceCapabilities,KnownLaunch,ExternalHandoff}Test.java \
    "$classes/gen/app/artsoul/pulse/preview/R.java"
java -cp "$classes:$sdk" app.artsoul.pulse.preview.DeviceCapabilitiesTest
java -cp "$classes:$sdk" app.artsoul.pulse.preview.KnownLaunchTest
java -cp "$classes:$sdk" app.artsoul.pulse.preview.ExternalHandoffTest
