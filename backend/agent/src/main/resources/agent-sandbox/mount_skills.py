# Fixed remote-only skill mounter. Never executed by the business server.
import hashlib
import io
import json
import os
from pathlib import Path
import re
import stat
import sys
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
import uuid
import zipfile

ROOT = Path('/home/user/workspace')
MAX_SPEC_BYTES = 32 * 1024 * 1024
MAX_ZIP_BYTES = 6 * 1024 * 1024
MAX_ENTRIES = 501
MAX_TOTAL_UNCOMPRESSED = 10 * 1024 * 1024
MAX_SINGLE_ENTRY = 512 * 1024
MAX_PATH_DEPTH = 8
MAX_PATH_LENGTH = 256
NAME_RE = re.compile(r'^[a-z0-9][a-z0-9_-]{0,63}$')
SHA256_RE = re.compile(r'^[0-9a-f]{64}$')
SECRET_SEGMENTS = {'.ssh', '.aws', '.npmrc', 'id_rsa', 'id_ed25519', 'agent-model.env'}


class _HttpOnlyRedirectHandler(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        scheme = urllib.parse.urlsplit(newurl).scheme.lower()
        if scheme not in ('http', 'https'):
            raise ValueError('skill_redirect_scheme')
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def _safe_unlink(path):
    if not path:
        return
    try:
        os.unlink(path)
    except FileNotFoundError:
        pass


def _safe_remove(path: Path):
    try:
        st = os.lstat(path)
    except FileNotFoundError:
        return
    if stat.S_ISLNK(st.st_mode) or not stat.S_ISDIR(st.st_mode):
        os.unlink(path)
        return
    os.chmod(path, 0o755)
    with os.scandir(path) as entries:
        for entry in entries:
            child = Path(entry.path)
            if entry.is_symlink() or not entry.is_dir(follow_symlinks=False):
                os.unlink(child)
            else:
                _safe_remove(child)
    os.rmdir(path)


def _read_no_follow(path: str, max_bytes: int) -> bytes:
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW)
    with os.fdopen(fd, 'rb') as handle:
        data = handle.read(max_bytes + 1)
    if len(data) > max_bytes:
        raise ValueError('skill_file_too_large')
    return data


def _fetch_url_bytes(url: str, name: str) -> bytes:
    parsed = urllib.parse.urlsplit(url)
    if parsed.scheme.lower() not in ('http', 'https') or not parsed.netloc:
        raise ValueError(f'skill_url_invalid:{name}')
    opener = urllib.request.build_opener(_HttpOnlyRedirectHandler())
    request = urllib.request.Request(url, headers={'User-Agent': 'dontskb-sandbox/1.0'})
    buf = io.BytesIO()
    total = 0
    try:
        with opener.open(request, timeout=30) as response:
            while True:
                chunk = response.read(65536)
                if not chunk:
                    break
                total += len(chunk)
                if total > MAX_ZIP_BYTES:
                    raise ValueError(f'skill_zip_too_large:{name}')
                buf.write(chunk)
    except ValueError:
        raise
    except urllib.error.HTTPError as exc:
        try:
            exc.close()
        except Exception:
            pass
        raise RuntimeError(f'skill_fetch_http_error:{name}:{exc.code}') from None
    except Exception as exc:
        raise RuntimeError(f'skill_fetch_failed:{name}:{type(exc).__name__}') from None
    return buf.getvalue()


def _validate_rel_path(raw_name: str, is_dir: bool) -> str:
    if not raw_name or '\x00' in raw_name or '\\' in raw_name or ':' in raw_name or raw_name.startswith('/'):
        raise ValueError('skill_zip_path')
    if is_dir:
        rel = raw_name[:-1] if raw_name.endswith('/') else raw_name
        if not rel:
            raise ValueError('skill_zip_path')
    else:
        if raw_name.endswith('/'):
            raise ValueError('skill_zip_path')
        rel = raw_name
    if any(ord(ch) < 0x20 or ord(ch) == 0x7F for ch in rel):
        raise ValueError('skill_zip_path')
    if rel != unicodedata.normalize('NFC', rel) or len(rel.encode('utf-16-le')) // 2 > MAX_PATH_LENGTH:
        raise ValueError('skill_zip_path')
    parts = rel.split('/')
    if len(parts) > MAX_PATH_DEPTH or any(part in ('', '.', '..') for part in parts):
        raise ValueError('skill_zip_path')
    for part in parts:
        low = part.lower()
        if low.startswith('.env') or low in SECRET_SEGMENTS:
            raise ValueError('skill_zip_secret')
    return rel


def _seal_tree(staging_dir: Path, is_root: bool):
    for parent, dirs, files in os.walk(staging_dir, topdown=False, followlinks=False):
        parent_path = Path(parent)
        for name in files:
            target = parent_path / name
            if target.is_symlink():
                raise ValueError('skill_staging_link')
            if is_root:
                os.chown(target, 0, 0, follow_symlinks=False)
            os.chmod(target, 0o444)
        for name in dirs:
            target = parent_path / name
            if target.is_symlink():
                raise ValueError('skill_staging_link')
            if is_root:
                os.chown(target, 0, 0, follow_symlinks=False)
            os.chmod(target, 0o555)
    if is_root:
        os.chown(staging_dir, 0, 0, follow_symlinks=False)
    os.chmod(staging_dir, 0o555)


def _stage_skill(staging_dir: Path, skill_md_bytes: bytes, zip_bytes, is_root: bool):
    os.mkdir(staging_dir, 0o755)
    total_uncompressed = len(skill_md_bytes)
    if zip_bytes is not None:
        seen_paths = set()
        with zipfile.ZipFile(io.BytesIO(zip_bytes), 'r') as zf:
            infos = zf.infolist()
            if len(infos) > MAX_ENTRIES:
                raise ValueError('skill_zip_entries')
            for info in infos:
                mode = info.external_attr >> 16
                if mode != 0:
                    if stat.S_ISLNK(mode):
                        raise ValueError('skill_zip_symlink')
                    fmt = stat.S_IFMT(mode)
                    if fmt != 0:
                        if info.is_dir():
                            if not stat.S_ISDIR(mode):
                                raise ValueError('skill_zip_mode')
                        elif not stat.S_ISREG(mode):
                            raise ValueError('skill_zip_mode')
                rel = _validate_rel_path(info.filename, info.is_dir())
                if rel in seen_paths:
                    raise ValueError('skill_zip_duplicate')
                seen_paths.add(rel)
                # Legacy ZIP bundles may still contain SKILL.md; always prefer authoritative PG skillMd.
                if not info.is_dir() and rel.lower() == 'skill.md':
                    continue
                parts = rel.split('/')
                if info.is_dir():
                    cur = staging_dir
                    for part in parts:
                        cur = cur / part
                        if os.path.lexists(cur):
                            st = os.lstat(cur)
                            if stat.S_ISLNK(st.st_mode) or not stat.S_ISDIR(st.st_mode):
                                raise ValueError('skill_zip_conflict')
                        else:
                            os.mkdir(cur, 0o755)
                    continue
                if info.file_size < 0 or info.file_size > MAX_SINGLE_ENTRY:
                    raise ValueError('skill_zip_entry_limit')
                cur = staging_dir
                for part in parts[:-1]:
                    cur = cur / part
                    if os.path.lexists(cur):
                        st = os.lstat(cur)
                        if stat.S_ISLNK(st.st_mode) or not stat.S_ISDIR(st.st_mode):
                            raise ValueError('skill_zip_conflict')
                    else:
                        os.mkdir(cur, 0o755)
                dest = staging_dir / rel
                if os.path.lexists(dest):
                    raise ValueError('skill_zip_conflict')
                entry_read = 0
                fd = os.open(dest, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o644)
                with os.fdopen(fd, 'wb') as out, zf.open(info, 'r') as src:
                    while True:
                        chunk = src.read(65536)
                        if not chunk:
                            break
                        entry_read += len(chunk)
                        total_uncompressed += len(chunk)
                        if entry_read > MAX_SINGLE_ENTRY or total_uncompressed > MAX_TOTAL_UNCOMPRESSED:
                            raise ValueError('skill_zip_size_limit')
                        out.write(chunk)
    skill_md_dest = staging_dir / 'SKILL.md'
    if os.path.lexists(skill_md_dest):
        raise ValueError('skill_zip_conflict')
    fd = os.open(skill_md_dest, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o644)
    with os.fdopen(fd, 'wb') as out:
        out.write(skill_md_bytes)
    _seal_tree(staging_dir, is_root)


def _load_manifest(manifest_path: Path) -> dict:
    if os.path.lexists(manifest_path):
        st = os.lstat(manifest_path)
        if stat.S_ISLNK(st.st_mode) or not stat.S_ISREG(st.st_mode):
            raise ValueError('skills_manifest_link')
        try:
            loaded = json.loads(_read_no_follow(str(manifest_path), MAX_ZIP_BYTES).decode('utf-8'))
        except ValueError:
            return {}
        if isinstance(loaded, dict):
            return {
                k: v.lower()
                for k, v in loaded.items()
                if isinstance(k, str)
                and NAME_RE.match(k)
                and isinstance(v, str)
                and SHA256_RE.match(v.lower())
            }
    return {}


def _write_manifest(skills_dir: Path, manifest_path: Path, manifest: dict, is_root: bool):
    tmp_manifest = skills_dir / f'.manifest-{uuid.uuid4()}.tmp'
    payload = json.dumps(manifest, sort_keys=True).encode('utf-8')
    fd = os.open(tmp_manifest, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o644)
    with os.fdopen(fd, 'wb') as handle:
        handle.write(payload)
    os.chmod(tmp_manifest, 0o444)
    if is_root:
        os.chown(tmp_manifest, 0, 0, follow_symlinks=False)
    os.replace(tmp_manifest, manifest_path)


def _validate_spec(spec: dict):
    if not isinstance(spec, dict):
        raise ValueError('skill_spec_invalid')
    prune_stale = bool(spec.get('pruneStale', False))
    keep_raw = spec.get('keepNames', [])
    if not isinstance(keep_raw, list):
        raise ValueError('skill_keep_invalid')
    keep_names = set()
    for name in keep_raw:
        if not isinstance(name, str) or not NAME_RE.match(name):
            raise ValueError('skill_keep_name_invalid')
        keep_names.add(name)
    skills_raw = spec.get('skills', [])
    if not isinstance(skills_raw, list):
        raise ValueError('skill_list_invalid')
    seen_skills = set()
    normalized_skills = []
    for item in skills_raw:
        if not isinstance(item, dict):
            raise ValueError('skill_entry_invalid')
        name = item.get('name')
        mount_digest = item.get('mountDigest')
        skill_md = item.get('skillMd')
        bundle_sha256 = item.get('bundleSha256')
        url = item.get('url')
        local_zip = item.get('localZip')
        if not isinstance(name, str) or not NAME_RE.match(name):
            raise ValueError('skill_name_invalid')
        if name in seen_skills:
            raise ValueError('skill_duplicate')
        seen_skills.add(name)
        if not isinstance(mount_digest, str) or not SHA256_RE.match(mount_digest.lower()):
            raise ValueError('skill_mount_digest_invalid')
        mount_digest = mount_digest.lower()
        if not isinstance(skill_md, str) or not skill_md.strip() or '\x00' in skill_md:
            raise ValueError('skill_md_invalid')
        skill_md_bytes = skill_md.encode('utf-8')
        if len(skill_md_bytes) > MAX_SINGLE_ENTRY:
            raise ValueError('skill_md_too_large')
        if bundle_sha256 is None and url is None and local_zip is None:
            normalized_bundle_sha256 = None
        else:
            if not isinstance(bundle_sha256, str) or not SHA256_RE.match(bundle_sha256.lower()):
                raise ValueError('skill_bundle_sha256_invalid')
            normalized_bundle_sha256 = bundle_sha256.lower()
            has_url = isinstance(url, str) and bool(url)
            has_local = isinstance(local_zip, str) and bool(local_zip)
            if has_url == has_local or (url is not None and not has_url) or (local_zip is not None and not has_local):
                raise ValueError('skill_source_invalid')
        skill_md_sha256 = hashlib.sha256(skill_md_bytes).hexdigest()
        expected_mount_digest = hashlib.sha256(
            f'{normalized_bundle_sha256 or ""}\n{skill_md_sha256}'.encode('utf-8')
        ).hexdigest()
        if mount_digest != expected_mount_digest:
            raise ValueError('skill_mount_digest_mismatch')
        normalized_skills.append(
            {
                'name': name,
                'mountDigest': mount_digest,
                'skillMdBytes': skill_md_bytes,
                'bundleSha256': normalized_bundle_sha256,
                'url': url,
                'localZip': local_zip,
            }
        )
    return prune_stale, keep_names, normalized_skills


def main():
    spec_path = sys.argv[1]
    try:
        raw_spec = _read_no_follow(spec_path, MAX_SPEC_BYTES)
        spec = json.loads(raw_spec.decode('utf-8'))
    finally:
        _safe_unlink(spec_path)

    raw_local_zips = []
    if isinstance(spec, dict) and isinstance(spec.get('skills'), list):
        for entry in spec['skills']:
            if isinstance(entry, dict) and isinstance(entry.get('localZip'), str) and entry['localZip']:
                raw_local_zips.append(entry['localZip'])

    try:
        prune_stale, keep_names, skills = _validate_spec(spec)
        if ROOT.is_symlink() or not ROOT.is_dir():
            raise ValueError('workspace_link')
        is_root = os.geteuid() == 0
        skills_dir = ROOT / 'skills'
        if os.path.lexists(skills_dir):
            st = os.lstat(skills_dir)
            if stat.S_ISLNK(st.st_mode) or not stat.S_ISDIR(st.st_mode):
                raise ValueError('skills_link')
            os.chmod(skills_dir, 0o755)
        else:
            os.mkdir(skills_dir, 0o755)

        try:
            manifest_path = skills_dir / '.manifest.json'
            manifest = _load_manifest(manifest_path)

            with os.scandir(skills_dir) as existing_entries:
                for entry in list(existing_entries):
                    if entry.name.startswith('.staging-') or entry.name.startswith('.backup-') or entry.name.startswith('.manifest-'):
                        _safe_remove(Path(entry.path))
                    elif prune_stale and entry.name != '.manifest.json' and entry.name not in keep_names:
                        _safe_remove(Path(entry.path))

            if prune_stale:
                manifest = {k: v for k, v in manifest.items() if k in keep_names}

            for skill in skills:
                name = skill['name']
                mount_digest = skill['mountDigest']
                target_dir = skills_dir / name
                if (
                    manifest.get(name) == mount_digest
                    and os.path.lexists(target_dir)
                    and not target_dir.is_symlink()
                    and target_dir.is_dir()
                ):
                    _safe_unlink(skill['localZip'])
                    continue

                zip_bytes = None
                expected_bundle_sha256 = skill['bundleSha256']
                if expected_bundle_sha256 is not None:
                    if skill['localZip']:
                        try:
                            zip_bytes = _read_no_follow(skill['localZip'], MAX_ZIP_BYTES)
                        finally:
                            _safe_unlink(skill['localZip'])
                    else:
                        zip_bytes = _fetch_url_bytes(skill['url'], name)

                    actual_sha256 = hashlib.sha256(zip_bytes).hexdigest()
                    if actual_sha256 != expected_bundle_sha256:
                        raise ValueError(f'skill_sha256_mismatch:{name}')

                staging_dir = skills_dir / f'.staging-{uuid.uuid4()}'
                _stage_skill(staging_dir, skill['skillMdBytes'], zip_bytes, is_root)

                backup_dir = None
                if os.path.lexists(target_dir):
                    backup_dir = skills_dir / f'.backup-{uuid.uuid4()}'
                    os.rename(target_dir, backup_dir)
                try:
                    os.rename(staging_dir, target_dir)
                except Exception:
                    if backup_dir is not None and os.path.lexists(backup_dir) and not os.path.lexists(target_dir):
                        os.rename(backup_dir, target_dir)
                    raise
                if backup_dir is not None:
                    _safe_remove(backup_dir)

                manifest[name] = mount_digest

            _write_manifest(skills_dir, manifest_path, manifest, is_root)
        finally:
            if os.path.lexists(skills_dir) and not skills_dir.is_symlink() and skills_dir.is_dir():
                with os.scandir(skills_dir) as leftovers:
                    for entry in list(leftovers):
                        if entry.name.startswith('.staging-') or entry.name.startswith('.backup-') or entry.name.startswith('.manifest-'):
                            _safe_remove(Path(entry.path))
                if is_root:
                    os.chown(skills_dir, 0, 0, follow_symlinks=False)
                os.chmod(skills_dir, 0o555)
    finally:
        for local_zip in raw_local_zips:
            _safe_unlink(local_zip)


if __name__ == '__main__':
    main()
