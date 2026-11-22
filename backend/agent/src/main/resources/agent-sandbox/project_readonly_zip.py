# Fixed remote-only read-only projection extractor. Never executed by the business server.
import io
import os
from pathlib import Path
import stat
import sys
import unicodedata
import zipfile

ROOT = Path('/home/user/workspace')
MAX_ENTRIES = 1000
MAX_SINGLE_BYTES = 6 * 1024 * 1024
MAX_TOTAL_BYTES = 32 * 1024 * 1024
MAX_PATH_DEPTH = 8
MAX_PATH_LENGTH = 256
SECRET_SEGMENTS = {'.ssh', '.aws', '.npmrc', 'id_rsa', 'id_ed25519', 'agent-model.env'}


def _safe_unlink(path):
    if not path:
        return
    try:
        os.unlink(path)
    except FileNotFoundError:
        pass


def _validate_rel_path(raw_name: str, is_dir: bool) -> str:
    if not raw_name or '\x00' in raw_name or '\\' in raw_name or ':' in raw_name or raw_name.startswith('/'):
        raise ValueError('projection_path')
    if is_dir:
        rel = raw_name[:-1] if raw_name.endswith('/') else raw_name
        if not rel:
            raise ValueError('projection_path')
    else:
        if raw_name.endswith('/'):
            raise ValueError('projection_path')
        rel = raw_name
    if any(ord(ch) < 0x20 or ord(ch) == 0x7F for ch in rel):
        raise ValueError('projection_path')
    if rel != unicodedata.normalize('NFC', rel) or len(rel.encode('utf-16-le')) // 2 > MAX_PATH_LENGTH:
        raise ValueError('projection_path')
    parts = rel.split('/')
    if len(parts) > MAX_PATH_DEPTH or any(part in ('', '.', '..') for part in parts):
        raise ValueError('projection_path')
    if parts[0] not in ('inputs', 'skills'):
        raise ValueError('projection_root')
    if not is_dir and len(parts) < 2:
        raise ValueError('projection_path')
    for part in parts:
        low = part.lower()
        if low.startswith('.env') or low in SECRET_SEGMENTS:
            raise ValueError('projection_secret')
    return rel


def _read_and_validate_zip(zip_path: str):
    fd = os.open(zip_path, os.O_RDONLY | os.O_NOFOLLOW)
    with os.fdopen(fd, 'rb') as handle:
        zip_bytes = handle.read(MAX_TOTAL_BYTES + 1)
    if len(zip_bytes) > MAX_TOTAL_BYTES:
        raise ValueError('projection_zip_limit')

    seen_paths = set()
    dirs = []
    files = []
    total_uncompressed = 0

    with zipfile.ZipFile(io.BytesIO(zip_bytes), 'r') as zf:
        infos = zf.infolist()
        if len(infos) > MAX_ENTRIES:
            raise ValueError('projection_entries')
        for info in infos:
            mode = info.external_attr >> 16
            if mode != 0:
                if stat.S_ISLNK(mode):
                    raise ValueError('projection_symlink')
                fmt = stat.S_IFMT(mode)
                if fmt != 0:
                    if info.is_dir():
                        if not stat.S_ISDIR(mode):
                            raise ValueError('projection_mode')
                    elif not stat.S_ISREG(mode):
                        raise ValueError('projection_mode')
            rel = _validate_rel_path(info.filename, info.is_dir())
            if rel in seen_paths:
                raise ValueError('projection_duplicate')
            seen_paths.add(rel)
            parts = rel.split('/')
            if info.is_dir():
                dirs.append(parts)
                continue
            if info.file_size < 0 or info.file_size > MAX_SINGLE_BYTES:
                raise ValueError('projection_file_limit')
            buf = io.BytesIO()
            entry_read = 0
            with zf.open(info, 'r') as src:
                while True:
                    chunk = src.read(65536)
                    if not chunk:
                        break
                    entry_read += len(chunk)
                    total_uncompressed += len(chunk)
                    if entry_read > MAX_SINGLE_BYTES or total_uncompressed > MAX_TOTAL_BYTES:
                        raise ValueError('projection_total_limit')
                    buf.write(chunk)
            files.append((parts, buf.getvalue()))
    return dirs, files


def _unseal_dir(parts, touched_dirs):
    cur = ROOT
    for part in parts:
        cur = cur / part
        if os.path.lexists(cur):
            st = os.lstat(cur)
            if stat.S_ISLNK(st.st_mode) or not stat.S_ISDIR(st.st_mode):
                raise ValueError('projection_link')
            os.chmod(cur, 0o755)
        else:
            os.mkdir(cur, 0o755)
        touched_dirs.add(cur)
    return cur


def _extract_readonly(dirs, files):
    if ROOT.is_symlink() or not ROOT.is_dir():
        raise ValueError('workspace_link')
    is_root = os.geteuid() == 0
    touched_dirs = set()
    try:
        for dir_parts in dirs:
            _unseal_dir(dir_parts, touched_dirs)
        for parts, data in files:
            parent = _unseal_dir(parts[:-1], touched_dirs)
            dest = parent / parts[-1]
            if os.path.lexists(dest):
                st = os.lstat(dest)
                if stat.S_ISLNK(st.st_mode) or not stat.S_ISREG(st.st_mode):
                    raise ValueError('projection_link')
                os.chmod(dest, 0o644)
            fd = os.open(dest, os.O_WRONLY | os.O_CREAT | os.O_TRUNC | os.O_NOFOLLOW, 0o644)
            with os.fdopen(fd, 'wb') as out:
                out.write(data)
            if is_root:
                os.chown(dest, 0, 0, follow_symlinks=False)
            os.chmod(dest, 0o444)
    finally:
        for directory in sorted(touched_dirs, key=lambda item: len(item.parts), reverse=True):
            if os.path.lexists(directory) and not directory.is_symlink() and directory.is_dir():
                if is_root:
                    os.chown(directory, 0, 0, follow_symlinks=False)
                os.chmod(directory, 0o555)


def main():
    zip_path = sys.argv[1]
    try:
        dirs, files = _read_and_validate_zip(zip_path)
    finally:
        _safe_unlink(zip_path)
    _extract_readonly(dirs, files)


if __name__ == '__main__':
    main()
