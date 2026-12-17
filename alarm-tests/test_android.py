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
    identity = "app.artsoul.pulse.connected" if connected else "app.artsoul.pulse.preview"
    assert "package: " + identity in output, output
    expected = base | ({"android.permission.INTERNET"} if connected else set())
    assert set(re.findall(r"uses-permission: name='([^']+)'", output)) == expected, output
    manifest = subprocess.check_output([aapt, "dump", "xmltree", apk, "AndroidManifest.xml"], text=True)
    assert identity + ".capture" in manifest
    assert "MediaListeningService" in manifest and "android:foregroundServiceType" in manifest
    assert "StopListeningReceiver" in manifest and "android:stopWithTask" in manifest
    assert ("VoiceReaderActivity" in manifest) == connected
    assert "BOOT_COMPLETED" not in manifest
    with zipfile.ZipFile(apk) as bundle:
        dex = bundle.read("classes.dex")
        for feature in ["PulseAndroid", "createOnDeviceSpeechRecognizer", "dispatchMediaKeyEvent",
                        "startBackground", "stopBackground", "openMusic", "openApp", "deviceLocale"]:
            assert feature.encode() in dex, feature
        for feature in ["PulseChatPlan", "ChatPlanBridge", "VoiceReaderActivity", "PulseReader"]:
            assert (feature.encode() in dex) == connected, feature
        assert not any(name.lower().endswith((".gguf", ".pem", ".key", ".jks", ".p12")) for name in bundle.namelist())
    print("PASS", identity, "permissions, DEX bridge isolation and service manifest")


def strings(path):
    return {entry.attrib["name"]: re.findall(r"%\d+\$[ds]", entry.text)
            for entry in ElementTree.parse(root / "android/res" / path / "strings.xml").findall("string")}


if __name__ == "__main__":
    assert strings("values") == strings("values-en")
    verify(sys.argv[1], False)
    if len(sys.argv) > 2:
        verify(sys.argv[2], True)
