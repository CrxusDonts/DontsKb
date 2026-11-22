# Fixed remote-only archive restorer. Never executed by the business server.
import hashlib
import io
import json
import os
from pathlib import Path
import pwd
import re
import stat
import sys
import tarfile
import unicodedata
import urllib.error
import urllib.parse
import urllib.request

ROOT = Path('/home/user/workspace')
MAX_ARCHIVE_BYTES = 6 * 1024 * 1024
MAX_TAR_ENTRIES = 128
MAX_REGULAR_FILES = 32
MAX_TOTAL_UNCOMPRESSED = 32 * 1024 * 1024
MAX_PATH_DEPTH = 8
MAX_PATH_LENGTH = 256
SHA256_RE = re.compile(r'^[0-9a-f]{64}$')
SECRET_SEGMENTS = {'.ssh', '.aws', '.npmrc', 'id_rsa', 'id_ed25519', 'agent-model.env'}
EXCLUDED = {
    'inputs', 'skills', '.ssh', '.aws',
    '.cache', '.matplotlib', '.config', '.local', '.fontconfig',
    '.npm', '.pnpm-store', '.yarn', '.pip',
    '__pycache__', '.pytest_cache', '.mypy_cache', '.ruff_cache', '.ipynb_checkpoints',
    'node_modules', '.venv', 'venv', '.git',
    '.playwright', '.puppeteer', '.tmp',
}


class _HttpOnlyRedirectHandler(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        scheme = urllib.parse.urlsplit(newurl).scheme.lower()
        if scheme not in ('http', 'https'):
            raise ValueError('restore_redirect_scheme')
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def _safe_unlink(path):
    if not path:
        return
    try:
        os.unlink(path)
    except FileNotFoundError:
        pass


def _read_no_follow(path: str, max_bytes: int) -> bytes:
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW)
    with os.fdopen(fd, 'rb') as handle:
        data = handle.read(max_bytes + 1)
    if len(data) > max_bytes:
        raise ValueError('archive_size_limit')
    return data


def _fetch_url_bytes(url: str) -> bytes:
    parsed = urllib.parse.urlsplit(url)
    if parsed.scheme.lower() not in ('http', 'https') or not parsed.netloc:
        raise ValueError('restore_url_invalid')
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
                if total > MAX_ARCHIVE_BYTES:
                    raise ValueError('archive_size_limit')
                buf.write(chunk)
    except ValueError:
        raise
    except urllib.error.HTTPError as exc:
        try:
            exc.close()
        except Exception:
            pass
        raise RuntimeError(f'restore_fetch_http_error:{exc.code}') from None
    except Exception as exc:
        raise RuntimeError(f'restore_fetch_failed:{type(exc).__name__}') from None
    return buf.getvalue()


def _validate_tar_path(entry: tarfile.TarInfo) -> str:
    if (
        entry.issym()
        or entry.islnk()
        or entry.ischr()
        or entry.isblk()
        or entry.isfifo()
        or entry.isdev()
        or entry.issparse()
        or any(k.startswith('GNU.sparse.') for k in (entry.pax_headers or {}))
        or not (entry.isreg() or entry.isdir())
    ):
        raise ValueError('archive_entry_type')
    name = entry.name
    if entry.isdir() and name.endswith('/'):
        name = name[:-1]
    if not name or '\x00' in name or '\\' in name or ':' in name or name.startswith('/'):
        raise ValueError('archive_path')
    if any(ord(ch) < 0x20 or ord(ch) == 0x7F for ch in name):
        raise ValueError('archive_path')
    if name != unicodedata.normalize('NFC', name) or len(name.encode('utf-16-le')) // 2 > MAX_PATH_LENGTH:
        raise ValueError('archive_path')
    parts = name.split('/')
    if len(parts) > MAX_PATH_DEPTH or any(part in ('', '.', '..') for part in parts):
        raise ValueError('archive_path')
    if parts[0] in ('inputs', 'skills'):
        raise ValueError('archive_readonly_segment')
    for part in parts:
        low = part.lower()
        if low.startswith('.env') or low in SECRET_SEGMENTS:
            raise ValueError('archive_secret_segment')
    return name


def _validate_and_collect_tar(raw_tar: bytes):
    if (
        len(raw_tar) < 1024
        or len(raw_tar) > MAX_ARCHIVE_BYTES
        or len(raw_tar) % 512 != 0
        or raw_tar[-1024:] != b'\x00' * 1024
    ):
        raise ValueError('archive_envelope')

    seen_paths = set()
    dirs = []
    files = []
    entries = 0
    total_uncompressed = 0

    with tarfile.open(fileobj=io.BytesIO(raw_tar), mode='r:') as tf:
        for entry in tf:
            entries += 1
            if entries > MAX_TAR_ENTRIES:
                raise ValueError('archive_entry_count')
            rel = _validate_tar_path(entry)
            if rel in seen_paths:
                raise ValueError('archive_duplicate')
            seen_paths.add(rel)
            parts = rel.split('/')
            if any(part in EXCLUDED for part in parts):
                continue
            if entry.isdir():
                dirs.append(parts)
                continue
            if len(files) >= MAX_REGULAR_FILES:
                raise ValueError('archive_file_count')
            if entry.size < 0 or entry.size > MAX_ARCHIVE_BYTES:
                raise ValueError('archive_file_size')
            total_uncompressed += entry.size
            if total_uncompressed > MAX_TOTAL_UNCOMPRESSED:
                raise ValueError('archive_total_size')
            extracted = tf.extractfile(entry)
            if extracted is None:
                raise ValueError('archive_unreadable_entry')
            with extracted:
                data = extracted.read(entry.size + 1)
            if len(data) != entry.size:
                raise ValueError('archive_truncated_entry')
            files.append((parts, data))
    return dirs, files


def _ensure_dir(parts, user_ids):
    cur = ROOT
    for part in parts:
        cur = cur / part
        if os.path.lexists(cur):
            st = os.lstat(cur)
            if stat.S_ISLNK(st.st_mode) or not stat.S_ISDIR(st.st_mode):
                raise ValueError('workspace_link')
        else:
            os.mkdir(cur, 0o700)
            os.chmod(cur, 0o700)
            if user_ids is not None:
                os.chown(cur, user_ids[0], user_ids[1], follow_symlinks=False)
    return cur


def _extract_to_workspace(dirs, files):
    if ROOT.is_symlink() or not ROOT.is_dir():
        raise ValueError('workspace_link')
    user_ids = None
    if os.geteuid() == 0:
        pw = pwd.getpwnam('user')
        user_ids = (pw.pw_uid, pw.pw_gid)

    for dir_parts in dirs:
        _ensure_dir(dir_parts, user_ids)

    for parts, data in files:
        parent = _ensure_dir(parts[:-1], user_ids)
        dest = parent / parts[-1]
        if os.path.lexists(dest):
            st = os.lstat(dest)
            if stat.S_ISLNK(st.st_mode) or not stat.S_ISREG(st.st_mode):
                raise ValueError('workspace_link')
            os.chmod(dest, 0o600)
        fd = os.open(dest, os.O_WRONLY | os.O_CREAT | os.O_TRUNC | os.O_NOFOLLOW, 0o600)
        with os.fdopen(fd, 'wb') as out:
            out.write(data)
        os.chmod(dest, 0o600)
        if user_ids is not None:
            os.chown(dest, user_ids[0], user_ids[1], follow_symlinks=False)


def main():
    spec_path = sys.argv[1]
    try:
        raw_spec = _read_no_follow(spec_path, MAX_ARCHIVE_BYTES)
        spec = json.loads(raw_spec.decode('utf-8'))
    finally:
        _safe_unlink(spec_path)

    if not isinstance(spec, dict):
        raise ValueError('restore_spec_invalid')
    url = spec.get('url')
    local_tar = spec.get('localTar')
    expected_size = spec.get('expectedSize')
    expected_sha256 = spec.get('sha256')
    has_url = isinstance(url, str) and bool(url)
    has_local = isinstance(local_tar, str) and bool(local_tar)
    if has_url == has_local or (url is not None and not has_url) or (local_tar is not None and not has_local):
        raise ValueError('restore_source_invalid')
    if (
        not isinstance(expected_size, int)
        or isinstance(expected_size, bool)
        or expected_size <= 0
        or expected_size > MAX_ARCHIVE_BYTES
    ):
        raise ValueError('restore_expected_size_invalid')
    if not isinstance(expected_sha256, str) or not SHA256_RE.match(expected_sha256.lower()):
        raise ValueError('restore_sha256_invalid')
    expected_sha256 = expected_sha256.lower()

    try:
        if has_local:
            raw_tar = _read_no_follow(local_tar, MAX_ARCHIVE_BYTES)
        else:
            raw_tar = _fetch_url_bytes(url)
    finally:
        _safe_unlink(local_tar)

    if len(raw_tar) != expected_size:
        raise ValueError('restore_size_mismatch')
    if hashlib.sha256(raw_tar).hexdigest() != expected_sha256:
        raise ValueError('restore_sha256_mismatch')

    dirs, files = _validate_and_collect_tar(raw_tar)
    _extract_to_workspace(dirs, files)


if __name__ == '__main__':
    main()
