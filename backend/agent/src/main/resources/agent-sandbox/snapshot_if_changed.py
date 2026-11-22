# Fixed remote-only conditional exporter. Never executed by the business server.
import hashlib
import os
from pathlib import Path
import stat
import struct
import sys
import tarfile
import unicodedata

ROOT = Path('/home/user/workspace')
EXCLUDED = {
    'inputs', 'skills', '.ssh', '.aws',
    '.cache', '.matplotlib', '.config', '.local', '.fontconfig',
    '.npm', '.pnpm-store', '.yarn', '.pip',
    '__pycache__', '.pytest_cache', '.mypy_cache', '.ruff_cache', '.ipynb_checkpoints',
    'node_modules', '.venv', 'venv', '.git',
    '.playwright', '.puppeteer', '.tmp',
}
MAX_FILES = 32
MAX_BYTES = 6 * 1024 * 1024
SECRET_NAMES = {'.npmrc', 'id_rsa', 'id_ed25519', 'agent-model.env'}


def is_valid_hex64(value):
    return len(value) == 64 and all(ch in '0123456789abcdef' for ch in value)


def scan():
    rows = []
    total = 0
    if ROOT.is_symlink() or not ROOT.is_dir():
        raise ValueError('workspace_link')
    for parent, directories, names in os.walk(ROOT, followlinks=False):
        directories[:] = sorted(
            name for name in directories if name not in EXCLUDED and not name.startswith('.env')
        )
        for name in directories:
            if (Path(parent) / name).is_symlink():
                raise ValueError('workspace_link')
        for name in sorted(names):
            if name.startswith('.env') or name in SECRET_NAMES:
                continue
            path = Path(parent) / name
            relative = str(path.relative_to(ROOT))
            if (
                relative != unicodedata.normalize('NFC', relative)
                or len(relative.encode('utf-16-le')) // 2 > 256
                or len(relative.split('/')) > 8
            ):
                raise ValueError('workspace_path')
            before = path.lstat()
            if not stat.S_ISREG(before.st_mode):
                raise ValueError('workspace_type')
            total += before.st_size
            if len(rows) >= MAX_FILES or total > MAX_BYTES:
                raise ValueError(f'workspace_limit:files={len(rows) + 1},total_bytes={total}')
            descriptor = os.open(path, os.O_RDONLY | os.O_NOFOLLOW)
            with os.fdopen(descriptor, 'rb') as content:
                opened = os.fstat(content.fileno())
                if (
                    opened.st_dev,
                    opened.st_ino,
                    opened.st_size,
                    opened.st_mtime_ns,
                    opened.st_ctime_ns,
                ) != (
                    before.st_dev,
                    before.st_ino,
                    before.st_size,
                    before.st_mtime_ns,
                    before.st_ctime_ns,
                ):
                    raise ValueError('workspace_changed')
                file_digest = hashlib.sha256()
                while True:
                    chunk = content.read(65536)
                    if not chunk:
                        break
                    file_digest.update(chunk)
                after = os.fstat(content.fileno())
                if (after.st_size, after.st_mtime_ns, after.st_ctime_ns) != (
                    opened.st_size,
                    opened.st_mtime_ns,
                    opened.st_ctime_ns,
                ):
                    raise ValueError('workspace_changed')
            rows.append((relative, before.st_size, file_digest.digest(), path))
    rows.sort(key=lambda row: row[0].encode('utf-16-be'))
    return rows


def compute_fingerprint(rows):
    result = hashlib.sha256()
    for relative, size, file_digest, _ in rows:
        encoded = relative.encode('utf-8')
        result.update(struct.pack('>I', len(encoded)))
        result.update(encoded)
        result.update(struct.pack('>Q', size))
        result.update(file_digest)
    return result.hexdigest()


def write_tar(tar_path, rows):
    with tarfile.open(tar_path, 'w', format=tarfile.PAX_FORMAT) as archive:
        for relative, size, _, path in sorted(rows, key=lambda row: row[0]):
            descriptor = os.open(path, os.O_RDONLY | os.O_NOFOLLOW)
            with os.fdopen(descriptor, 'rb') as content:
                if os.fstat(content.fileno()).st_size != size:
                    raise ValueError('workspace_changed')
                entry = tarfile.TarInfo(relative)
                entry.size = size
                entry.mode = 0o600
                archive.addfile(entry, content)
    tar_size = Path(tar_path).stat().st_size
    if tar_size > MAX_BYTES:
        raise ValueError(f'workspace_limit:tar_bytes={tar_size}')


def main():
    if len(sys.argv) != 4:
        raise ValueError('invalid_arguments')
    tar_path = sys.argv[1]
    known_fp = sys.argv[2]
    double_scan = sys.argv[3] == '1'

    rows = scan()
    if double_scan:
        second = scan()
        if rows != second:
            raise ValueError('workspace_changed')

    fingerprint = compute_fingerprint(rows)
    if is_valid_hex64(known_fp) and fingerprint == known_fp:
        print(f'UNCHANGED:{fingerprint}')
        return

    try:
        write_tar(tar_path, rows)
    except Exception:
        try:
            os.unlink(tar_path)
        except FileNotFoundError:
            pass
        raise
    print(f'CHANGED:{fingerprint}')


if __name__ == '__main__':
    main()
