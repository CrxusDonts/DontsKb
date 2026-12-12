#!/bin/sh
set -eu

repository=${DONTKSB_REPO:-CrxusDonts/DontsKb}
install_dir=${DONTKSB_INSTALL_DIR:-"${HOME}/.local/bin"}
requested_version=${DONTKSB_VERSION:-}

require_command() {
  if ! command -v "$1" >/dev/null 2>&1; then
    printf 'Required command not found: %s\n' "$1" >&2
    exit 1
  fi
}

local_assets=''
case "${1:-}" in
  --local-release)
    if [ "$#" -ne 2 ] || [ ! -d "$2" ] || [ -z "$requested_version" ]; then
      printf 'Expected a local release directory and a pinned version.\n' >&2
      exit 1
    fi
    local_assets=$2
    ;;
  ''|--latest-tag) require_command gh ;;
  *) printf 'Unknown installer option.\n' >&2; exit 1 ;;
esac

# Sort all stable CLI tags across pages; the repository also publishes client releases.
latest_tag() {
  tags=$(gh api --paginate "repos/$repository/releases?per_page=100" \
    --jq '.[] | select((.draft or .prerelease) | not) | .tag_name') || return 1
  printf '%s\n' "$tags" |
    sed -nE 's/^(v(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*))$/\2 \3 \4 \1/p' |
    LC_ALL=C sort -k1,1n -k2,2n -k3,3n | tail -n 1 | cut -d ' ' -f 4
}

if [ "${1:-}" = '--latest-tag' ]; then
  latest_tag
  exit
fi

require_command tar
if [ -n "$requested_version" ]; then
  tag=$requested_version
else
  tag=$(latest_tag)
  if [ -z "$tag" ]; then
    printf 'No stable DontsApp CLI release found.\n' >&2
    exit 1
  fi
fi

version=${tag#v}
numeric_version=${version%-java}
major=${numeric_version%%.*}
remainder=${numeric_version#*.}
minor=${remainder%%.*}
patch=${remainder#*.}
is_digits() {
  case "$1" in ''|*[!0-9]*) return 1 ;; *) return 0 ;; esac
}
if [ "$tag" != "v$version" ] || [ "$numeric_version" != "$major.$minor.$patch" ] || ! is_digits "$major" || ! is_digits "$minor" || ! is_digits "$patch"; then
  printf 'Invalid DontsApp CLI release tag: %s\n' "$tag" >&2
  exit 1
fi

case "$(uname -s)" in
  Darwin) os=darwin ;;
  Linux) os=linux ;;
  *) printf 'Unsupported operating system: %s\n' "$(uname -s)" >&2; exit 1 ;;
esac

case "$(uname -m)" in
  arm64|aarch64) arch=arm64 ;;
  x86_64|amd64) arch=x64 ;;
  *) printf 'Unsupported CPU architecture: %s\n' "$(uname -m)" >&2; exit 1 ;;
esac

archive="dontskb-${os}-${arch}.tar.gz"
download_dir=$(mktemp -d "${TMPDIR:-/tmp}/dontskb-install.XXXXXX")
stage=''
candidate=''
cleanup() {
  rm -rf "$download_dir"
  if [ -n "$candidate" ]; then rm -rf "$candidate"; fi
  if [ -n "$stage" ]; then rm -rf "$stage"; fi
}
trap cleanup EXIT
trap 'exit 1' HUP INT TERM

if [ -n "$local_assets" ]; then
  archive_dir=$local_assets
else
  archive_dir=$download_dir
  gh release download "$tag" --repo "$repository" -p "$archive" -p SHA256SUMS -D "$archive_dir"
fi

expected=''
while read -r checksum filename; do
  if [ "$filename" = "$archive" ] || [ "$filename" = "*$archive" ]; then
    expected=$checksum
    break
  fi
done < "$archive_dir/SHA256SUMS"
if [ -z "$expected" ]; then
  printf 'No checksum found for %s.\n' "$archive" >&2
  exit 1
fi

if command -v sha256sum >/dev/null 2>&1; then
  set -- $(sha256sum "$archive_dir/$archive")
elif command -v shasum >/dev/null 2>&1; then
  set -- $(shasum -a 256 "$archive_dir/$archive")
else
  printf 'Required checksum command not found: sha256sum or shasum\n' >&2
  exit 1
fi
actual=$1
if [ "$actual" != "$expected" ]; then
  printf 'Checksum verification failed for %s.\n' "$archive" >&2
  exit 1
fi

extract_dir="$download_dir/extracted"
mkdir -p "$extract_dir"
tar -xzf "$archive_dir/$archive" -C "$extract_dir"
if [ ! -f "$extract_dir/dontskb" ]; then
  printf 'Release archive does not contain the dontskb executable.\n' >&2
  exit 1
fi
chmod 755 "$extract_dir/dontskb"
installed_version=$("$extract_dir/dontskb" --version)
if [ "$installed_version" != "$version" ]; then
  printf 'Release version mismatch: tag=%s binary=%s.\n' "$version" "$installed_version" >&2
  exit 1
fi

installed_help=$("$extract_dir/dontskb" --help)
case "$installed_help" in
  'DontsApp CLI ('*'java-v1'*|'DontsKb CLI ('*'java-v1'*|'DontsKb Java CLI ('*'java-v1'*) ;;
  *)
    printf 'Release %s does not advertise the supported java-v1 protocol; existing installation is unchanged.\n' "$tag" >&2
    exit 1
    ;;
esac

# Each release owns both the executable and its Skills. Agent links follow current.
store="$install_dir/.dontskb-cli"
mkdir -p "$store/releases"
if [ -d "$install_dir/dontskb" ] || { [ -e "$store/current" ] && [ ! -L "$store/current" ]; }; then
  printf 'Installation path is occupied: %s\n' "$install_dir" >&2
  exit 1
fi

# GNU and BSD mv have different flags for replacing a link to a directory.
replace_link() {
  if mv --version >/dev/null 2>&1; then
    mv -fT "$1" "$2"
  else
    mv -fh "$1" "$2"
  fi
}

stage=$(mktemp -d "$store/.stage.XXXXXX")
if [ ! -f "$store/current/.archive-sha256" ] || [ "$(cat "$store/current/.archive-sha256")" != "$actual" ]; then
  candidate=$(mktemp -d "$store/releases/$version.XXXXXX")
  chmod 755 "$candidate"
  cp "$extract_dir/dontskb" "$candidate/dontskb"
  if [ -d "$extract_dir/skills" ]; then cp -R "$extract_dir/skills" "$candidate/skills"; fi
  case "$installed_help" in
    *skills*) "$candidate/dontskb" skills list >/dev/null ;;
  esac
  printf '%s\n' "$actual" > "$candidate/.archive-sha256"
  printf '%s\n' "$repository" > "$candidate/.release-repo"
  ln -s "releases/${candidate##*/}" "$stage/current"
  published=$candidate
  candidate=''
  if ! replace_link "$stage/current" "$store/current"; then
    rm -rf "$published"
    exit 1
  fi
fi
if [ "$(readlink "$install_dir/dontskb" || true)" != '.dontskb-cli/current/dontskb' ]; then
  ln -s '.dontskb-cli/current/dontskb' "$stage/dontskb"
  replace_link "$stage/dontskb" "$install_dir/dontskb"
fi

if [ -d "$store/current/skills" ]; then
  printf 'Bundled Skills: %s/current/skills\n' "$store"
  case "$installed_help" in
    *skills*) printf 'Enable for Codex: dontskb skills install --agent codex (other agents: claude, pi).\n' ;;
  esac
else
  printf 'This release does not bundle Skills.\n'
fi

case "$installed_help" in
  *'dontskb update '*) printf '检查新版：dontskb update --check。升级：dontskb update。\n' ;;
esac
printf 'Installed DontsApp CLI %s to %s/dontskb\n' "$version" "$install_dir"
case ":${PATH:-}:" in
  *":$install_dir:"*) ;;
  *) printf 'Add %s to PATH before running dontskb.\n' "$install_dir" ;;
esac
