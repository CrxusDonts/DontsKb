# Fixed remote-only scanner. Never executed by the business server.
import hashlib
import os
from pathlib import Path
import stat
import struct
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


def scan():
    rows = []
    total = 0
    if ROOT.is_symlink() or not ROOT.is_dir():
        raise ValueError('workspace_link')
    for parent, directories, names in os.walk(ROOT, followlinks=False):
        directories[:] = sorted(name for name in directories if name not in EXCLUDED and not name.startswith('.env'))
        for name in directories:
            if (Path(parent) / name).is_symlink():
                raise ValueError('workspace_link')
        for name in sorted(names):
            if name.startswith('.env') or name in {'.npmrc', 'id_rsa', 'id_ed25519', 'agent-model.env'}:
                continue
            path = Path(parent) / name
            relative = str(path.relative_to(ROOT))
            if relative != unicodedata.normalize('NFC', relative) or len(relative.encode('utf-16-le')) // 2 > 256 or len(relative.split('/')) > 8:
                raise ValueError('workspace_path')
            before = path.lstat()
            if not stat.S_ISREG(before.st_mode):
                raise ValueError('workspace_type')
            total += before.st_size
            if len(rows) >= 32 or total > 6 * 1024 * 1024:
                raise ValueError(f'workspace_limit:files={len(rows) + 1},total_bytes={total}')
            descriptor = os.open(path, os.O_RDONLY | os.O_NOFOLLOW)
            with os.fdopen(descriptor, 'rb') as content:
                opened = os.fstat(content.fileno())
                if (opened.st_dev, opened.st_ino, opened.st_size, opened.st_mtime_ns, opened.st_ctime_ns) != (before.st_dev, before.st_ino, before.st_size, before.st_mtime_ns, before.st_ctime_ns):
                    raise ValueError('workspace_changed')
                digest = hashlib.sha256()
                while True:
                    chunk = content.read(65536)
                    if not chunk:
                        break
                    digest.update(chunk)
                after = os.fstat(content.fileno())
                if (after.st_size, after.st_mtime_ns, after.st_ctime_ns) != (opened.st_size, opened.st_mtime_ns, opened.st_ctime_ns):
                    raise ValueError('workspace_changed')
            rows.append((relative, before.st_size, digest.digest()))
    rows.sort(key=lambda row: row[0].encode('utf-16-be'))
    return rows


first = scan()
second = scan()
if first != second:
    raise ValueError('workspace_changed')
result = hashlib.sha256()
for path, size, digest in first:
    name = path.encode('utf-8')
    result.update(struct.pack('>I', len(name)))
    result.update(name)
    result.update(struct.pack('>Q', size))
    result.update(digest)
print(result.hexdigest())
