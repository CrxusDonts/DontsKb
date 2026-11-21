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

require_command gh
require_command tar

if [ -n "$requested_version" ]; then
  tag=$requested_version
else
  tags=$(gh api --paginate "repos/$repository/releases?per_page=100" \
    --jq '.[] | select((.draft or .prerelease) | not) | .tag_name')
  tag=$(printf '%s\n' "$tags" |
    sed -nE 's/^(v([0-9]+)\.([0-9]+)\.([0-9]+)(-java)?)$/\2 \3 \4 \1/p' |
    LC_ALL=C sort -k1,1n -k2,2n -k3,3n -k4,4r | tail -n 1 | cut -d ' ' -f 4)
  if [ -z "$tag" ]; then
    printf 'No stable DontsKb CLI release found.\n' >&2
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
  printf 'Invalid DontsKb CLI release tag: %s\n' "$tag" >&2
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
staged_path=''
staged_skill_path=''
cleanup() {
  rm -rf "$download_dir"
  if [ -n "$staged_path" ]; then rm -f "$staged_path"; fi
  if [ -n "$staged_skill_path" ]; then rm -f "$staged_skill_path"; fi
}
trap cleanup EXIT HUP INT TERM

gh release download "$tag" --repo "$repository" -p "$archive" -p SHA256SUMS -D "$download_dir"

expected=''
while read -r checksum filename; do
  if [ "$filename" = "$archive" ] || [ "$filename" = "*$archive" ]; then
    expected=$checksum
    break
  fi
done < "$download_dir/SHA256SUMS"
if [ -z "$expected" ]; then
  printf 'No checksum found for %s.\n' "$archive" >&2
  exit 1
fi

if command -v sha256sum >/dev/null 2>&1; then
  set -- $(sha256sum "$download_dir/$archive")
elif command -v shasum >/dev/null 2>&1; then
  set -- $(shasum -a 256 "$download_dir/$archive")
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
tar -xzf "$download_dir/$archive" -C "$extract_dir"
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
  'DontsKb CLI ('*'java-v1'*|'DontsKb Java CLI ('*'java-v1'*) ;;
  *)
    printf 'Release %s does not advertise the supported java-v1 protocol; existing installation is unchanged.\n' "$tag" >&2
    exit 1
    ;;
esac

# 先准备好所有随包文件，再替换已安装的程序。创建 Skill 目录或复制、改权限失败时，保留旧版本。
mkdir -p "$install_dir"
staged_path="$install_dir/.dontskb.new.$$"
cp "$extract_dir/dontskb" "$staged_path"
chmod 755 "$staged_path"
bundled_skill="$extract_dir/skills/dontskb-capture/SKILL.md"
if [ -f "$bundled_skill" ]; then
  skill_dir="$install_dir/dontskb-skills/dontskb-capture"
  mkdir -p "$skill_dir"
  if [ -d "$skill_dir/SKILL.md" ]; then
    printf 'Skill install target is a directory; existing CLI is unchanged.\n' >&2
    exit 1
  fi
  staged_skill_path="$skill_dir/.SKILL.md.new.$$"
  cp "$bundled_skill" "$staged_skill_path"
  chmod 644 "$staged_skill_path"
fi
mv "$staged_path" "$install_dir/dontskb"
staged_path=''

# 资源留在 CLI 安装目录，不查找或修改 AI 运行环境。程序和资源不能同时原子替换，
# 因此最后一步失败时要如实报告安装未完成。
if [ -n "$staged_skill_path" ]; then
  if ! mv "$staged_skill_path" "$skill_dir/SKILL.md"; then
    printf 'Partial installation: CLI %s is installed at %s/dontskb, but the bundled Skill could not be published. Retry the installer after fixing %s; AI runtime Skills are unchanged.\n' "$version" "$install_dir" "$skill_dir" >&2
    exit 1
  fi
  staged_skill_path=''
  printf 'Capture Skill: %s/SKILL.md\n' "$skill_dir"
  printf 'To enable it, manually copy the dontskb-capture directory into your chosen AI runtime skill directory.\n'
else
  printf 'This release does not bundle a capture Skill; existing manually installed Skills are unchanged.\n'
fi

printf 'Installed DontsKb CLI %s to %s/dontskb\n' "$version" "$install_dir"
case ":${PATH:-}:" in
  *":$install_dir:"*) ;;
  *) printf 'Add %s to PATH before running dontskb.\n' "$install_dir" ;;
esac
