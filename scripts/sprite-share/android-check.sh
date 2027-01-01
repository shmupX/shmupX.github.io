#!/usr/bin/env bash
# Shares a PNG to an installed APK's Sprite Share screen in a running Android
# emulator, the way a phone's share sheet does, and checks the picker comes up
# and reads the picture. Run by .github/workflows/sprite-share-test.yml.
#
#   scripts/sprite-share/android-check.sh <apk> <shots dir>
#
# Four shares:
#  1. a file in the app's own storage (file:// URI), which needs no grant;
#  2. a picture in Downloads by its MediaStore content:// URI with a read
#     grant, the shape of a share from the Files app, Photos or Messages;
#  3. the same picture by its Gallery MediaStore URI
#     (content://media/external/images/media/<id>), ACTION_SEND image/png;
#  4. that Gallery URI again as ACTION_SEND_MULTIPLE.
# Each must end on the picker's own status line ("Detected N sprites" or "No
# sprites detected"), never on the activity's error screen.
set -uo pipefail

APK="$1"
SHOTS="$2"
mkdir -p "$SHOTS"
AAPT2=$(ls "$ANDROID_HOME"/build-tools/*/aapt2 | tail -1)
PKG=$("$AAPT2" dump packagename "$APK")
ACT="$PKG/com.easierbycode.spriteshare.SpriteShareActivity"
echo "package $PKG"

adb install -r "$APK" || { echo "::error::install failed"; exit 1; }

# A 64x32 PNG with two solid squares on transparent ground: two sprites.
python3 - "$RUNNER_TEMP/sprite.png" <<'PY'
import struct, sys, zlib
w, h = 64, 32
rows = []
for y in range(h):
    row = bytearray([0])
    for x in range(w):
        if 4 <= y < 28 and 4 <= x < 28:
            row += bytes([230, 40, 40, 255])
        elif 4 <= y < 28 and 36 <= x < 60:
            row += bytes([40, 120, 230, 255])
        else:
            row += bytes([0, 0, 0, 0])
    rows.append(bytes(row))
def chunk(t, d):
    return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xffffffff)
png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 6, 0, 0, 0)) \
    + chunk(b"IDAT", zlib.compress(b"".join(rows))) + chunk(b"IEND", b"")
open(sys.argv[1], "wb").write(png)
PY

# Polls the screen until the picker's status or an error screen shows.
# Prints the matching text; returns 0 for the picker, 1 for anything else.
wait_for_result() {
  local name="$1" i xml
  for i in $(seq 1 30); do
    sleep 2
    adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1
    xml=$(adb shell cat /sdcard/ui.xml 2>/dev/null)
    if grep -qE 'Detected [0-9]+ sprites|No sprites detected' <<<"$xml"; then
      grep -oE 'Detected [0-9]+ sprites[^"]*|No sprites detected[^"]*' <<<"$xml" | head -1
      return 0
    fi
    if grep -qE 'Failed to load|Could not read|built without|crashed|failed during|fatal error|Detection failed|No image data' <<<"$xml"; then
      grep -oE 'text="[^"]*(Failed|Could not|built without|crashed|failed|fatal|No image)[^"]*"' <<<"$xml" | head -3
      return 1
    fi
  done
  echo "(nothing after 60 s)"
  return 1
}

finish_case() {
  local name="$1"
  adb exec-out screencap -p > "$SHOTS/$name.png"
  adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1
  adb shell cat /sdcard/ui.xml > "$SHOTS/$name.ui.xml" 2>/dev/null
  adb logcat -d -s SpriteShare:* chromium:* AndroidRuntime:E > "$SHOTS/$name.logcat.txt" 2>/dev/null
  adb shell run-as "$PKG" cat cache/spriteshare-log.txt > "$SHOTS/$name.share-log.txt" 2>/dev/null
  adb shell am force-stop "$PKG"
  adb logcat -c
}

fail=0

# 1. A file of the app's own.
adb push "$RUNNER_TEMP/sprite.png" /data/local/tmp/sprite.png >/dev/null
adb shell chmod 644 /data/local/tmp/sprite.png
adb shell "run-as $PKG mkdir -p files"
adb shell "cat /data/local/tmp/sprite.png | run-as $PKG sh -c 'cat > files/sprite.png'"
adb shell "run-as $PKG ls -l files/sprite.png" || { echo "::error::could not stage the picture"; exit 1; }
adb logcat -c
adb shell am start -W -n "$ACT" -a android.intent.action.SEND -t image/png \
  --eu android.intent.extra.STREAM "file:///data/user/0/$PKG/files/sprite.png"
if out=$(wait_for_result own-file); then
  echo "own file: picker up: $out"
else
  echo "::error title=Sprite Share (own file)::$out"
  fail=1
fi
finish_case own-file

# 2. Downloads, by MediaStore URI, with a read grant.
adb push "$RUNNER_TEMP/sprite.png" /sdcard/Download/sprite-share-test.png >/dev/null
adb shell am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE \
  -d file:///sdcard/Download/sprite-share-test.png >/dev/null
sleep 3
id=""
for i in 1 2 3 4 5; do
  id=$(adb shell content query --uri content://media/external/downloads --projection _id:_display_name \
    | grep 'sprite-share-test.png' | grep -oE '_id=[0-9]+' | head -1 | cut -d= -f2)
  [ -n "$id" ] && break
  sleep 2
done
if [ -z "$id" ]; then
  echo "::warning title=Sprite Share (Downloads)::the test picture never reached MediaStore; skipped"
else
  uri="content://media/external/downloads/$id"
  echo "Downloads URI $uri"
  # An app's share sheet copies EXTRA_STREAM into the intent's ClipData, so
  # the read grant covers it; `am` does not, and grants only the data URI.
  # The same URI as data stands in for that.
  adb logcat -c
  adb shell am start -W -n "$ACT" -a android.intent.action.SEND -t image/png \
    --eu android.intent.extra.STREAM "$uri" -d "$uri" --grant-read-uri-permission
  if out=$(wait_for_result downloads); then
    echo "Downloads: picker up: $out"
  else
    echo "::error title=Sprite Share (Downloads)::$out"
    fail=1
  fi
  finish_case downloads
fi

# 3. Gallery-style MediaStore images URI, the shape Android Gallery / Photos
#    puts on ACTION_SEND (content://media/external/images/media/<id>).
adb push "$RUNNER_TEMP/sprite.png" /sdcard/Pictures/sprite-share-test.png >/dev/null
adb shell am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE \
  -d file:///sdcard/Pictures/sprite-share-test.png >/dev/null
sleep 3
img=""
for i in 1 2 3 4 5; do
  img=$(adb shell content query --uri content://media/external/images/media --projection _id:_display_name \
    | grep 'sprite-share-test.png' | grep -oE '_id=[0-9]+' | head -1 | cut -d= -f2)
  [ -n "$img" ] && break
  sleep 2
done
if [ -z "$img" ]; then
  echo "::warning title=Sprite Share (Gallery)::the test picture never reached MediaStore images; skipped"
else
  uri="content://media/external/images/media/$img"
  echo "Gallery URI $uri"
  adb logcat -c
  adb shell am start -W -n "$ACT" -a android.intent.action.SEND -t image/png \
    --eu android.intent.extra.STREAM "$uri" -d "$uri" --grant-read-uri-permission
  if out=$(wait_for_result gallery); then
    echo "Gallery: picker up: $out"
  else
    echo "::error title=Sprite Share (Gallery)::$out"
    fail=1
  fi
  finish_case gallery
fi

# 4. ACTION_SEND_MULTIPLE with the same Gallery URI as the first item.
if [ -n "$img" ]; then
  uri="content://media/external/images/media/$img"
  adb logcat -c
  # This emulator's `am` has --eu (one Uri) and no Uri-list flag. The
  # activity reads ACTION_SEND_MULTIPLE as a list first, then falls back
  # to a single Uri, ClipData, and the data URI, so this still opens the
  # picker. A real share sheet sends the ArrayList.
  adb shell am start -W -n "$ACT" -a android.intent.action.SEND_MULTIPLE -t image/png \
    --eu android.intent.extra.STREAM "$uri" -d "$uri" --grant-read-uri-permission
  if out=$(wait_for_result gallery-multiple); then
    echo "Gallery SEND_MULTIPLE: picker up: $out"
  else
    echo "::error title=Sprite Share (Gallery SEND_MULTIPLE)::$out"
    fail=1
  fi
  finish_case gallery-multiple
fi

exit $fail
