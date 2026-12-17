"""Check actual APK permissions, entry points and build variant isolation, without installing."""
import os
import re
import shutil
import subprocess
import sys
import zipfile
from pathlib import Path
from xml.etree import ElementTree

root = Path(__file__).resolve().parents[1]
tools = Path(os.environ.get("BUILD_TOOLS", Path(os.environ.get("ANDROID_HOME", ".")) / "build-tools/36.0.0"))
aapt = str(tools / "aapt") if (tools / "aapt").exists() else shutil.which("aapt")
base = {"android.permission." + name for name in [
    "USE_BIOMETRIC", "HIDE_OVERLAY_WINDOWS", "RECORD_AUDIO", "POST_NOTIFICATIONS",
    "FOREGROUND_SERVICE", "FOREGROUND_SERVICE_MICROPHONE"
]} | {"com.android.alarm.permission.SET_ALARM"}


def verify(apk, connected):
    output = subprocess.check_output([aapt, "dump", "permissions", apk], text=True)
    identity = re.search(r"^package: (\S+)", output, re.MULTILINE).group(1)
    test_id = "app.artsoul.pulse.connected" if connected else "app.artsoul.pulse.preview"
    release_id = "app.artsoul.pulse.online" if connected else "app.artsoul.pulse.offline"
    assert identity in {test_id, release_id}, output
    metadata = subprocess.check_output([aapt, "dump", "badging", apk], text=True)
    assert "versionCode='11' versionName='0.11'" in metadata, metadata
    assert "launchable-activity: name='app.artsoul.pulse.preview.MainActivity'" in metadata, metadata
    if identity == release_id:
        label = "Pulse Connected 0.11" if connected else "Pulse Offline 0.11"
        assert f"application-label:'{label}'" in metadata, metadata
    expected = base | ({"android.permission.INTERNET"} if connected else set())
    assert set(re.findall(r"uses-permission: name='([^']+)'", output)) == expected, output
    manifest = subprocess.check_output([aapt, "dump", "xmltree", apk, "AndroidManifest.xml"], text=True)
    assert identity + ".capture" in manifest
    for component in ("MediaListeningService", "StopListeningReceiver", "CaptureProvider"):
        assert "app.artsoul.pulse.preview." + component in manifest
    assert "android:foregroundServiceType" in manifest and "android:stopWithTask" in manifest
    assert ("app.artsoul.pulse.preview.VoiceReaderActivity" in manifest) == connected
    for action in ("android.intent.action.DIAL", "android.intent.action.PICK",
                   "android.speech.action.RECOGNIZE_SPEECH", "android.intent.action.SET_ALARM"):
        assert action in manifest
    assert "BOOT_COMPLETED" not in manifest
    with zipfile.ZipFile(apk) as bundle:
        dex = bundle.read("classes.dex")
        for feature in ["PulseAndroid", "createOnDeviceSpeechRecognizer", "dispatchMediaKeyEvent",
                        "startBackground", "stopBackground", "openMusic", "openApp", "deviceLocale",
                        "capabilities", "openSettings", "android.settings.APPLICATION_DETAILS_SETTINGS",
                        "launchKnown", "launchSearch", "org.telegram.messenger", "org.telegram.messenger.web",
                        "com.google.android.youtube", "com.google.android.apps.youtube.music",
                        "com.apple.android.music", "smsto:", "pulse-voice-progress",
                        "android.speech.extra.PARTIAL_RESULTS"]:
            assert feature.encode() in dex, feature
        for feature in ["PulseChatPlan", "ChatPlanBridge", "VoiceReaderActivity", "PulseReader"]:
            assert (feature.encode() in dex) == connected, feature
        assert not any(name.lower().endswith((".gguf", ".pem", ".key", ".jks", ".p12")) for name in bundle.namelist())
    print("PASS", identity, "permissions, DEX bridge isolation and service manifest")
    return identity == release_id


def strings(path):
    return {entry.attrib["name"]: re.findall(r"%\d+\$[ds]", entry.text)
            for entry in ElementTree.parse(root / "android/res" / path / "strings.xml").findall("string")}


if __name__ == "__main__":
    assert strings("values") == strings("values-en")
    release = verify(sys.argv[1], False)
    if len(sys.argv) > 2:
        connected_release = verify(sys.argv[2], True)
        assert release == connected_release, "Mixed preview and release IDs"
