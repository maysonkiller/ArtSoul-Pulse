#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
build=$(mktemp -d)
trap 'rm -rf -- "$build"' EXIT
java com.sun.tools.javac.Main -encoding UTF-8 -d "$build" android/VoiceReaderPolicy.java reader-tests/VoiceReaderTest.java
java -cp "$build" app.artsoul.pulse.preview.VoiceReaderTest
tools=${BUILD_TOOLS:-$ANDROID_HOME/build-tools/36.0.0}
sdk=${ANDROID_JAR:-$ANDROID_HOME/platforms/android-36/android.jar}
mkdir -p "$build"/{classes,gen,res/drawable-nodpi}
cp -R android/res/. "$build/res"
cp www/icon-512.png "$build/res/drawable-nodpi/pulse.png"
"$tools/aapt2" compile --dir "$build/res" -o "$build/resources.zip"
"$tools/aapt2" link --java "$build/gen" -I "$sdk" --manifest android/AndroidManifest.xml \
   -o "$build/test.apk" "$build/resources.zip"
java com.sun.tools.javac.Main -source 8 -target 8 -Xlint:-options -encoding UTF-8 \
    -bootclasspath "$sdk:$tools/core-lambda-stubs.jar" -d "$build/classes" \
    android/VoiceReader*.java android/{SpeechInput,NativeLanguage,VoiceCommand,MediaListeningService,StopListeningReceiver,MediaKeys,WakePrompt}.java \
    "$build/gen/app/artsoul/pulse/preview/R.java"
echo "Android Reader compiled successfully"
