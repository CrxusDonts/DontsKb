#!/usr/bin/env python3
"""Activate Web under one deployment lock."""
import fcntl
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


def cleanup(root: Path, sha: str, in_use):
    allowed = {'image.tar.gz', 'blog-client.tar.gz', 'SHA256SUMS', 'activate.py', 'compose.yaml', '.candidate.env', '.managed-release'}
    for directory in (root / 'releases/web').iterdir():
        if directory.name in {sha, in_use} or not directory.is_dir() or directory.is_symlink() or not re.fullmatch('[0-9a-f]{40}', directory.name):
            continue
        stamp = directory / '.managed-release'
        if not stamp.is_file() or stamp.read_text().strip() != directory.name:
            continue
        # Only our release bundle is disposable; databases, shared data and volumes are never inputs.
        subprocess.run(['docker', 'image', 'rm', 'dontskb-web:' + directory.name], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        if all(p.is_file() and p.name in allowed for p in directory.iterdir()):
            shutil.rmtree(directory)
        else:
            for name in ['image.tar.gz', 'blog-client.tar.gz']:
                (directory / name).unlink(missing_ok=True)
    subprocess.run(['docker', 'image', 'prune', '-f', '--filter', 'label=io.dontskb.component=web'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def activate(root: Path, sha: str):
    release = Path(__file__).resolve().parent
    if not root.is_absolute() or not re.fullmatch('[0-9a-f]{40}', sha):
        raise RuntimeError('Absolute deployment root and full commit SHA required')
    root = root.resolve()
    if release != root / 'releases/web' / sha:
        raise RuntimeError('Release must be inside the explicit Java deployment root')
    expected = {'image.tar.gz', 'compose.yaml', 'activate.py'}
    checked = set()
    for line in (release / 'SHA256SUMS').read_text().splitlines():
        digest, name = line.split('  ', 1)
        if name not in expected or name in checked:
            raise RuntimeError('Unexpected release manifest entry')
        actual = hashlib.sha256()
        with (release / name).open('rb') as source:
            for block in iter(lambda: source.read(1024 * 1024), b''):
                actual.update(block)
        if actual.hexdigest() != digest:
            raise RuntimeError('Release checksum mismatch')
        checked.add(name)
    if checked != expected:
        raise RuntimeError('Incomplete release manifest')
    if not (root / 'backend.deployed-sha').is_file():
        raise RuntimeError('Deploy the new Java backend before Web')
    with (root / '.deploy.lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        environment = {**os.environ, 'PRODUCTION_ROOT': str(root)}
        def compose(directory, config, *arguments):
            subprocess.run(['docker', 'compose', '--project-name', 'dontskb-java-web', '--env-file', str(config), '-f', str(directory / 'compose.yaml'), *arguments], env=environment, check=True)
        marker = root / 'web.deployed-sha'
        current = root / 'web.current.env'
        previous = marker.read_text().strip() if marker.exists() else None
        atomic(release / '.managed-release', sha + '\n')
        cleanup(root, sha, previous)
        image = 'dontskb-web:' + sha
        with (release / 'image.tar.gz').open('rb') as source:
            subprocess.run(['docker', 'load'], stdin=source, check=True)
        revision = subprocess.check_output(['docker', 'image', 'inspect', '--format', '{{index .Config.Labels "org.opencontainers.image.revision"}}', image], text=True).strip()
        if revision != sha:
            raise RuntimeError('Loaded image revision does not match the requested commit')
        candidate = release / '.candidate.env'
        atomic(candidate, 'WEB_IMAGE=' + image + '\n')
        compose(release, candidate, 'config', '--quiet')
        try:
            compose(release, candidate, 'up', '-d', '--wait', '--wait-timeout', '180')
        except subprocess.CalledProcessError:
            compose(release, candidate, 'stop', 'web')
            raise
        atomic(current, candidate.read_text())
        atomic(marker, sha + '\n')
        atomic(release / '.managed-release', sha + '\n')
        cleanup(root, sha, sha)
        (release / 'image.tar.gz').unlink(missing_ok=True)
        print('Web activated: ' + sha)


if __name__ == '__main__':
    try:
        activate(Path(sys.argv[1]), sys.argv[2])
    except (OSError, ValueError, RuntimeError, subprocess.CalledProcessError) as error:
        print('Web activation failed: ' + str(error), file=sys.stderr)
        sys.exit(1)
