#!/usr/bin/env bash
set -euo pipefail
APK_DIR="android/app/build/outputs/apk/debug"
APK="$(find "$APK_DIR" -name 'VELA-android-universal.apk' -print -quit)"
test -s "$APK"
mkdir -p test-results/android
adb install -r "$APK"
adb shell settings put system accelerometer_rotation 0
adb shell settings put system user_rotation 1
adb shell wm size 1920x1080
adb shell am force-stop com.jiegex.vela.tv
adb shell monkey -p com.jiegex.vela.tv 1
sleep 12
adb shell dumpsys activity activities | grep -q 'com.jiegex.vela.tv'
adb shell uiautomator dump /sdcard/vela-before.xml >/dev/null
adb pull /sdcard/vela-before.xml test-results/android/focus-before.xml >/dev/null
for key in KEYCODE_DPAD_DOWN KEYCODE_DPAD_DOWN KEYCODE_DPAD_RIGHT KEYCODE_DPAD_DOWN KEYCODE_DPAD_UP KEYCODE_DPAD_LEFT KEYCODE_DPAD_CENTER KEYCODE_BACK KEYCODE_DPAD_DOWN KEYCODE_DPAD_RIGHT KEYCODE_DPAD_CENTER KEYCODE_BACK; do
  adb shell input keyevent "$key"
  sleep 0.25
done
sleep 2
adb shell dumpsys activity activities | grep -q 'com.jiegex.vela.tv'
adb shell uiautomator dump /sdcard/vela-after.xml >/dev/null
adb pull /sdcard/vela-after.xml test-results/android/focus-after.xml >/dev/null
adb shell dumpsys meminfo com.jiegex.vela.tv > test-results/android/meminfo.txt
adb shell dumpsys activity | grep -E 'ResumedActivity|topResumedActivity' > test-results/android/activity.txt || true
python3 - <<'PY'
import xml.etree.ElementTree as ET
from pathlib import Path
def focused(path):
    root = ET.parse(path).getroot()
    return [(n.attrib.get('text',''), n.attrib.get('resource-id',''), n.attrib.get('bounds',''))
            for n in root.iter('node') if n.attrib.get('focused') == 'true']
before = focused('test-results/android/focus-before.xml')
after = focused('test-results/android/focus-after.xml')
assert after, 'No focused UI node after DPAD traversal'
print('Focused node before:', before[:3])
print('Focused node after:', after[:3])
print('Android TV remote traversal smoke: PASS')
PY
