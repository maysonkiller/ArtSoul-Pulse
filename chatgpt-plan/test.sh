#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
json=${ANDROID_JSON_JAR:?Set ANDROID_JSON_JAR to the Android JSON compatibility jar}
printf '%s  %s\n' dfb7bae2f404cfe0b72b4d23944698cb716b7665171812a0a4d0f5926c0fac79 "$json" | sha256sum --check
classes=$(mktemp -d)
trap 'rm -rf -- "$classes"' EXIT
java com.sun.tools.javac.Main -source 8 -target 8 -Xlint:-options -d "$classes" -cp "$json" \
  ../android/ChatPlanProtocol.java ../android/ChatPlanClient.java ../android/ChatPlanConversation.java \
  ../android/ChatPlanNetwork.java ChatPlanTest.java ChatPlanConversationTest.java ChatPlanNetworkTest.java
java -cp "$classes:$json" app.artsoul.pulse.preview.ChatPlanNetworkTest
java -cp "$classes:$json" app.artsoul.pulse.preview.ChatPlanConversationTest
java -cp "$classes:$json" app.artsoul.pulse.preview.ChatPlanTest
