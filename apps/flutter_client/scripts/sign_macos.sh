#!/bin/bash
set -euo pipefail

if [[ $# -ne 3 ]]; then
  echo 'Usage: sign_macos.sh <release .app> <new output .dmg> <Developer ID Application identity>' >&2
  exit 2
fi

source_app="$1"
output_dmg="$2"
identity="$3"
script_dir="$(cd "$(dirname "$0")" && pwd)"
entitlements="$script_dir/../macos/Runner/Release.entitlements"

if [[ ! -d "$source_app/Contents/Frameworks" || -e "$output_dmg" ]]; then
  echo 'Provide a built app and a new output path.' >&2
  exit 2
fi

stage="$(mktemp -d "${TMPDIR:-/tmp}/dontskb-flutter-sign.XXXXXXXX")"
trap 'rm -rf "$stage"' EXIT
app="$stage/${source_app##*/}"
ditto "$source_app" "$app"

sparkle="$app/Contents/Frameworks/Sparkle.framework/Versions/Current"
if [[ -d "$sparkle" ]]; then
  codesign --force --options runtime --timestamp --sign "$identity" "$sparkle/XPCServices/Installer.xpc"
  if [[ -d "$sparkle/XPCServices/Downloader.xpc" ]]; then
    codesign --force --options runtime --timestamp --preserve-metadata=entitlements \
      --sign "$identity" "$sparkle/XPCServices/Downloader.xpc"
  fi
  codesign --force --options runtime --timestamp --sign "$identity" "$sparkle/Autoupdate"
  codesign --force --options runtime --timestamp --sign "$identity" "$sparkle/Updater.app"
fi

while IFS= read -r -d '' component; do
  codesign --force --options runtime --timestamp --sign "$identity" "$component"
done < <(find "$app/Contents/Frameworks" -mindepth 1 -maxdepth 1 \
  \( -type d -name '*.framework' -o -type f -name '*.dylib' \) -print0)

codesign --force --options runtime --timestamp --sign "$identity" \
  --entitlements "$entitlements" "$app"
codesign --verify --deep --strict "$app"

ln -s /Applications "$stage/Applications"
hdiutil create -volname 'DontsKb Preview' -srcfolder "$stage" -format UDZO "$output_dmg"
codesign --force --timestamp --sign "$identity" "$output_dmg"
codesign --verify --strict "$output_dmg"
hdiutil verify "$output_dmg"
