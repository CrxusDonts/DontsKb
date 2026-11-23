#!/bin/sh
# A disposable compatibility probe; generated output never enters the repository.
set -eu
version=7.27.0
expected=db9c4b738727698748746144394cb7ee96512fe50166555baaeeca9311ee1dba
script_dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
repo=$(CDPATH= cd -- "$script_dir/../../../.." && pwd)
spec="$repo/backend/backend-app/src/main/resources/static/openapi.yaml"
dart_bin=${DART_BIN:-dart}
work=$(mktemp -d "${TMPDIR:-/tmp}/dontskb-openapi-probe.XXXXXXXX")
trap 'rm -rf "$work"' EXIT HUP INT TERM
jar="$work/openapi-generator-cli.jar"
curl -fsSL "https://repo.maven.apache.org/maven2/org/openapitools/openapi-generator-cli/$version/openapi-generator-cli-$version.jar" -o "$jar"
actual=$(shasum -a 256 "$jar" | cut -d ' ' -f 1)
[ "$actual" = "$expected" ] || { printf '%s\n' 'Generator JAR checksum mismatch' >&2; exit 1; }
validation_failed=0
printf '%s\n' 'Checking the full source contract:'
if java -jar "$jar" validate -i "$spec" > "$work/validation.log" 2>&1; then
  printf '%s\n' 'Full contract validation passed.'
else
  cat "$work/validation.log"
  validation_failed=1
fi
ruby "$script_dir/slice.rb" "$spec" "$work/slice.yaml"
java -jar "$jar" generate -g dart-dio -i "$work/slice.yaml" -o "$work/client" --additional-properties=pubName=dontskb_probe > "$work/generate.log" 2>&1 || { cat "$work/generate.log"; exit 1; }
printf '%s\n' 'Generated representative client; resolving Dart dependencies.'
(cd "$work/client" && "$dart_bin" pub get && "$dart_bin" run build_runner build > "$work/build.log" 2>&1) || { cat "$work/build.log"; exit 1; }
(cd "$work/client" && "$dart_bin" analyze lib)
[ "$validation_failed" -eq 0 ]
