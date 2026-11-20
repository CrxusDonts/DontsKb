# Fixed remote-only exporter. Never executed by the business server.
import os
from pathlib import Path
import stat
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
files = []
total = 0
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
        info = path.lstat()
        if not stat.S_ISREG(info.st_mode):
            raise ValueError('workspace_type')
        total += info.st_size
        if len(files) >= 32 or total > 6 * 1024 * 1024:
            raise ValueError(f'workspace_limit:files={len(files) + 1},total_bytes={total}')
        files.append((path, relative, info.st_size))
with tarfile.open(sys.argv[1], 'w', format=tarfile.PAX_FORMAT) as archive:
    for path, relative, size in sorted(files, key=lambda value: value[1]):
        descriptor = os.open(path, os.O_RDONLY | os.O_NOFOLLOW)
        with os.fdopen(descriptor, 'rb') as content:
            if os.fstat(content.fileno()).st_size != size:
                raise ValueError('workspace_changed')
            entry = tarfile.TarInfo(relative)
            entry.size, entry.mode = size, 0o600
            archive.addfile(entry, content)
tar_size = Path(sys.argv[1]).stat().st_size
if tar_size > 6 * 1024 * 1024:
    raise ValueError(f'workspace_limit:tar_bytes={tar_size}')
