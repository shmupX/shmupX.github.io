#!/usr/bin/env bash
# scripts/ios-inspect/inspectable-ipa.sh — turns a CI-built .ipa of a web
# (Cordova/Capacitor) app into one you can inspect with Chrome DevTools over
# the web: it adds a Chii listener to the app's start page, re-signs the app
# with a DEVELOPMENT (or Ad Hoc) certificate and profile, and zips it back up.
#
#   CHII_URL=https://chii.example.com \
#   PROFILE=dev.mobileprovision \
#   [SIGN_IDENTITY=<sha1 or "Apple Development: …">] [KEYCHAIN=path] \
#   [BUNDLE_ID=com.x.y] [DEVICE_UDID=00008020-…] [STRIP_EXTENSIONS=1] [EMBEDDED=1] \
#     scripts/ios-inspect/inspectable-ipa.sh in.ipa out.ipa
#
# Runs on any Mac with Xcode's command line tools and Deno: on GitHub's macOS
# runners (.github/workflows/ios-inspect.yml), or on a desk with the
# certificate already in the login keychain (then SIGN_IDENTITY and KEYCHAIN
# can stay unset and the first "Apple Development" identity is used).
#
# What it refuses, and why, before it spends time signing:
#   - an App Store / TestFlight copy: its binary is FairPlay-encrypted
#     (cryptid 1). Only Apple can decrypt it, and a re-signed encrypted
#     binary will not launch. Use the .ipa your CI built.
#   - an App Store distribution profile: it lists no devices, so iOS will
#     not install what it signs. Development or Ad Hoc only.
#   - a profile that has expired, or that does not list DEVICE_UDID.
#   - a profile for another bundle id (unless BUNDLE_ID renames the app to
#     the profile's id, or the profile is a wildcard).
set -euo pipefail

IN=${1:?usage: inspectable-ipa.sh in.ipa out.ipa}
OUT=${2:?usage: inspectable-ipa.sh in.ipa out.ipa}
: "${CHII_URL:?CHII_URL is the Chii server, e.g. https://chii.example.com}"
: "${PROFILE:?PROFILE is the development .mobileprovision to sign with}"
HERE=$(cd "$(dirname "$0")" && pwd)
PB=/usr/libexec/PlistBuddy

say() { printf '%s\n' "$*"; }
fail() {
  # ::error lines become annotations on a GitHub run and plain text elsewhere.
  printf '::error title=%s::%s\n' "$1" "$2"
  exit 1
}

WORK=$(mktemp -d "${TMPDIR:-/tmp}/ios-inspect.XXXXXX")
trap 'rm -rf "$WORK"' EXIT
mkdir -p "$WORK/ipa"
ditto -x -k "$IN" "$WORK/ipa" || fail "IPA" "$IN is not a readable .ipa (zip)."
APP=$(ls -d "$WORK"/ipa/Payload/*.app 2>/dev/null | head -1)
[ -n "$APP" ] || fail "IPA" "$IN has no Payload/*.app inside."
say "App: $(basename "$APP")"

# ── 1. Is this a binary we can re-sign at all? ───────────────────────────
EXE=$($PB -c "Print :CFBundleExecutable" "$APP/Info.plist")
if otool -l "$APP/$EXE" | grep -A4 LC_ENCRYPTION_INFO | grep -q "cryptid 1"; then
  fail "Encrypted" "$(basename "$APP") is FairPlay-encrypted, so it came from the App Store or TestFlight. Re-signing cannot fix that: use the unencrypted .ipa your CI (GitHub Actions or Bitrise) built."
fi

# ── 2. The profile: development or Ad Hoc, current, for this device ──────
security cms -D -i "$PROFILE" > "$WORK/profile.plist" \
  || fail "Profile" "$PROFILE is not a provisioning profile."
P() { $PB -c "Print :$1" "$WORK/profile.plist" 2>/dev/null; }
PROFILE_NAME=$(P Name)
APP_ID=$(P Entitlements:application-identifier)
TEAM=$(P TeamIdentifier:0)
# ISO 8601 from plutil sorts as text, so no date parsing is needed.
EXPIRES=$(plutil -extract ExpirationDate raw -o - "$WORK/profile.plist")
say "Profile: $PROFILE_NAME ($APP_ID), expires $EXPIRES"

if [ "$(P ProvisionsAllDevices)" = "true" ]; then
  fail "Profile" "$PROFILE_NAME is an Enterprise profile. Use your Development profile."
fi
if ! P ProvisionedDevices >/dev/null; then
  fail "Profile" "$PROFILE_NAME lists no devices, so it is an App Store profile and iOS will not install what it signs. Make an iOS App Development profile with your iPhone in it."
fi
if [[ "$EXPIRES" < "$(date -u +%Y-%m-%dT%H:%M:%SZ)" ]]; then
  fail "Profile" "$PROFILE_NAME expired on $EXPIRES. Renew it in the Apple Developer portal and update the secret."
fi
DEVICES=$(plutil -extract ProvisionedDevices raw -o - "$WORK/profile.plist" 2>/dev/null || echo "?")
say "Devices in profile: $DEVICES"
if [ -n "${DEVICE_UDID:-}" ] && ! P ProvisionedDevices | grep -qi -- "$DEVICE_UDID"; then
  fail "Device" "$PROFILE_NAME does not list device $DEVICE_UDID. Add the iPhone under Devices in the Apple Developer portal, regenerate the profile, and update the secret."
fi
if [ "$(P Entitlements:get-task-allow)" = "true" ]; then KIND=development; else KIND=ad-hoc; fi

# ── 3. Which bundle id the app is signed as ──────────────────────────────
CURRENT_ID=$($PB -c "Print :CFBundleIdentifier" "$APP/Info.plist")
PROFILE_ID=${APP_ID#*.}          # strip the team prefix
WANT_ID=${BUNDLE_ID:-}
if [ -z "$WANT_ID" ]; then
  if [ "$PROFILE_ID" = "*" ] || [ "$PROFILE_ID" = "$CURRENT_ID" ]; then
    WANT_ID=$CURRENT_ID
  elif [[ "$PROFILE_ID" == *".*" && "$CURRENT_ID" == "${PROFILE_ID%\*}"* ]]; then
    WANT_ID=$CURRENT_ID
  else
    fail "Bundle id" "The app is $CURRENT_ID but $PROFILE_NAME is for $PROFILE_ID. Set the bundle_id input to $PROFILE_ID to install it under that id (beside, not over, the TestFlight copy), or use a profile for $CURRENT_ID."
  fi
fi
case "$PROFILE_ID" in
  "*" | "$WANT_ID") ;;
  *".*") [[ "$WANT_ID" == "${PROFILE_ID%\*}"* ]] || fail "Bundle id" "$WANT_ID is not covered by $PROFILE_ID." ;;
  *) fail "Bundle id" "$WANT_ID is not covered by $PROFILE_ID." ;;
esac
if [ "$WANT_ID" != "$CURRENT_ID" ]; then
  $PB -c "Set :CFBundleIdentifier $WANT_ID" "$APP/Info.plist"
  say "Bundle id: $CURRENT_ID -> $WANT_ID"
else
  say "Bundle id: $WANT_ID"
fi

# ── 4. Extensions need their own profiles; this signs only the app ───────
if [ -d "$APP/PlugIns" ] || [ -d "$APP/Watch" ] || [ -d "$APP/Extensions" ]; then
  if [ "${STRIP_EXTENSIONS:-}" = "1" ] || [ "${STRIP_EXTENSIONS:-}" = "true" ]; then
    rm -rf "$APP/PlugIns" "$APP/Watch" "$APP/Extensions"
    say "Removed app extensions (STRIP_EXTENSIONS)."
  else
    fail "Extensions" "The app carries extensions (PlugIns/, Watch/ or Extensions/), which each need their own profile. Run again with strip_extensions on: a debug build rarely needs them."
  fi
fi

# ── 5. The listener ──────────────────────────────────────────────────────
INJECT_FLAGS=()
if [ "${EMBEDDED:-}" = "1" ] || [ "${EMBEDDED:-}" = "true" ]; then INJECT_FLAGS+=(--embedded); fi
REPORT=$(deno run --allow-read --allow-write "$HERE/inject.ts" "$APP" "$CHII_URL" ${INJECT_FLAGS[@]+"${INJECT_FLAGS[@]}"})
say "Injected: $REPORT"
if printf '%s' "$REPORT" | grep -q '"insecure":true'; then
  # An http:// server is blocked by App Transport Security unless web content
  # is exempted. https (a tunnel) needs none of this.
  $PB -c "Add :NSAppTransportSecurity dict" "$APP/Info.plist" 2>/dev/null || true
  $PB -c "Delete :NSAppTransportSecurity:NSAllowsArbitraryLoadsInWebContent" "$APP/Info.plist" 2>/dev/null || true
  $PB -c "Add :NSAppTransportSecurity:NSAllowsArbitraryLoadsInWebContent bool true" "$APP/Info.plist"
  say "Chii is http://, so web content is exempted from App Transport Security in this build."
fi

# ── 6. Entitlements from the profile, with this app's id written in ──────
$PB -x -c "Print :Entitlements" "$WORK/profile.plist" > "$WORK/entitlements.plist"
$PB -c "Set :application-identifier $TEAM.$WANT_ID" "$WORK/entitlements.plist"
cp "$PROFILE" "$APP/embedded.mobileprovision"

# ── 7. Sign: innermost first, the app last ───────────────────────────────
KC_ARGS=()
[ -n "${KEYCHAIN:-}" ] && KC_ARGS=(--keychain "$KEYCHAIN")
IDENTITY=${SIGN_IDENTITY:-}
if [ -z "$IDENTITY" ]; then
  IDENTITY=$(security find-identity -v -p codesigning ${KEYCHAIN:+"$KEYCHAIN"} \
    | awk '/Apple Development|iPhone Developer|Apple Distribution|iPhone Distribution/ {print $2; exit}')
  [ -n "$IDENTITY" ] || fail "Certificate" "No signing identity in the keychain. Is the .p12 the Development certificate, with its private key?"
fi
SIGN=(codesign --force --timestamp=none --sign "$IDENTITY" ${KC_ARGS[@]+"${KC_ARGS[@]}"})

find "$APP" -name _CodeSignature -type d -prune -exec rm -rf {} +
# Frameworks and loose dylibs (Cordova plugins, Swift runtime), deepest first.
while IFS= read -r item; do
  "${SIGN[@]}" "$item"
done < <(find "$APP" \( -name "*.framework" -o -name "*.dylib" \) -print \
  | awk '{ print gsub("/","/") "\t" $0 }' | sort -rn | cut -f2-)
"${SIGN[@]}" --entitlements "$WORK/entitlements.plist" "$APP"
codesign --verify --deep --strict --verbose=2 "$APP"

# ── 8. Zip it back up, everything the original .ipa held ─────────────────
mkdir -p "$(dirname "$OUT")"
OUT_ABS=$(cd "$(dirname "$OUT")" && pwd)/$(basename "$OUT")
rm -f "$OUT_ABS"
(cd "$WORK/ipa" && zip -qry "$OUT_ABS" .)
say "Wrote $OUT ($KIND signing, $WANT_ID)"
