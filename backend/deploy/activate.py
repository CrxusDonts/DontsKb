#!/usr/bin/env python3
"""Activate a checksummed Java release without touching the retired Node stack."""
import fcntl
from contextlib import contextmanager
import hashlib
import os
from pathlib import Path
import re
import subprocess
import sys
import shutil


def atomic(path: Path, value: str):
    temporary = path.with_name(path.name + '.next')
    temporary.write_text(value)
    temporary.chmod(0o600)
    temporary.replace(path)


@contextmanager
def deployment_lock(root: Path, inherited_fd=None):
    path = root / '.deploy.lock'
    if path.is_symlink():
        raise RuntimeError('Deployment lock must not be a symlink')
    with path.open('a') as owned:
        if inherited_fd is None:
            lock = owned
        else:
            supplied = os.fstat(inherited_fd)
            expected = os.fstat(owned.fileno())
            if (supplied.st_dev, supplied.st_ino) != (expected.st_dev, expected.st_ino):
                raise RuntimeError('Inherited deployment lock is not the deployment root lock')
            lock = os.fdopen(os.dup(inherited_fd), 'a')
        try:
            # An inherited descriptor shares release.py's open-file description.
            fcntl.flock(lock, fcntl.LOCK_EX)
            yield
        finally:
            if lock is not owned:
                lock.close()


def cleanup(root: Path, sha: str, in_use):
    allowed = {'SHA256SUMS', 'activate.py', 'compose.yaml', '.candidate.env', '.managed-release'}
    for directory in (root / 'releases/backend').iterdir():
        if directory.name in {sha, in_use} or not directory.is_dir() or directory.is_symlink() or not re.fullmatch('[0-9a-f]{40}', directory.name):
            continue
        stamp = directory / '.managed-release'
        if not stamp.is_file() or stamp.is_symlink() or stamp.read_text().strip() != directory.name:
            continue
        # Only the component's explicitly managed release files are disposable.
        if all(p.is_file() and not p.is_symlink() and p.name in allowed for p in directory.iterdir()):
            subprocess.run(['docker', 'image', 'rm', 'dontskb-backend:' + directory.name], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            shutil.rmtree(directory)
    subprocess.run(['docker', 'image', 'prune', '-f', '--filter', 'label=io.dontskb.component=backend'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    subprocess.run(['docker', 'builder', 'prune', '-f', '--keep-storage=4GB'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def activate(root: Path, sha: str, inherited_fd=None):
    if not root.is_absolute() or not re.fullmatch('[0-9a-f]{40}', sha):
        raise RuntimeError('Absolute deployment root and full commit SHA required')
    with deployment_lock(root.resolve(), inherited_fd):
        activate_locked(root, sha)


def activate_locked(root: Path, sha: str):
    release = Path(__file__).resolve().parent
    if not root.is_absolute() or not re.fullmatch('[0-9a-f]{40}', sha):
        raise RuntimeError('Absolute deployment root and full commit SHA required')
    root = root.resolve()
    if release != root / 'releases/backend' / sha:
        raise RuntimeError('Release must be inside the explicit Java deployment root')
    expected = {'compose.yaml', 'activate.py'}
    if (release / 'SHA256SUMS').is_symlink() or any((release / name).is_symlink() for name in expected):
        raise RuntimeError('Release manifest and files must not be symlinks')
    checked = set()
    for line in (release / 'SHA256SUMS').read_text().splitlines():
        digest, name = line.split('  ', 1)
        if name not in expected or name in checked:
            raise RuntimeError('Unexpected release manifest entry')
        with (release / name).open('rb') as source:
            actual = hashlib.sha256()
            for block in iter(lambda: source.read(1024 * 1024), b''):
                actual.update(block)
            if actual.hexdigest() != digest:
                raise RuntimeError('Release checksum mismatch')
        checked.add(name)
    if checked != expected:
        raise RuntimeError('Incomplete release manifest')
    if not (root / 'shared/backend.env').is_file():
        raise RuntimeError('Provision shared/backend.env for the new Java database before deployment')
    environment = {**os.environ, 'PRODUCTION_ROOT': str(root)}
    def compose(directory, config, *arguments):
        subprocess.run(['docker', 'compose', '--project-name', 'dontskb-java-backend', '--env-file', str(config), '-f', str(directory / 'compose.yaml'), *arguments], env=environment, check=True)
    marker = root / 'backend.deployed-sha'
    current = root / 'backend.current.env'
    image = 'dontskb-backend:' + sha
    revision = subprocess.check_output(['docker', 'image', 'inspect', '--format', '{{index .Config.Labels "org.opencontainers.image.revision"}}', image], text=True).strip()
    if revision != sha:
        raise RuntimeError('Local image revision does not match the requested commit')
    network = subprocess.run(['docker', 'network', 'inspect', 'dontskb-java'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    if network.returncode:
        subprocess.run(['docker', 'network', 'create', 'dontskb-java'], check=True)
    candidate = release / '.candidate.env'
    atomic(candidate, 'BACKEND_IMAGE=' + image + '\n')
    compose(release, candidate, 'config', '--quiet')
    try:
        compose(release, candidate, 'up', '-d', '--wait', '--wait-timeout', '180')
    except subprocess.CalledProcessError:
        compose(release, candidate, 'stop', 'api')
        raise
    atomic(current, candidate.read_text())
    atomic(marker, sha + '\n')
    atomic(release / '.managed-release', sha + '\n')
    cleanup(root, sha, sha)
    print('Java backend activated: ' + sha)

if __name__ == '__main__':
    try:
        activate(Path(sys.argv[1]), sys.argv[2], int(sys.argv[4]) if len(sys.argv) == 5 and sys.argv[3] == '--lock-fd' else None)
    except (OSError, ValueError, RuntimeError, subprocess.CalledProcessError) as error:
        print('Backend activation failed: ' + str(error), file=sys.stderr)
        sys.exit(1)
