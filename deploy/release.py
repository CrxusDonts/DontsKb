#!/usr/bin/env python3
"""Fetch, build and activate one exact product commit on the deployment host."""
import fcntl
import hashlib
import os
from pathlib import Path
import re
import shlex
import shutil
import subprocess
import sys
import time

REMOTE = 'git@github.com:CrxusDonts/DontsKb.git'
COMPONENTS = {'backend': ('backend/deploy', 'backend/deploy/Dockerfile'),
              'web': ('deploy', 'apps/web/Dockerfile')}


def git(source: Path, *arguments, environment, capture=False):
    command = ['git', '-c', 'core.hooksPath=/dev/null', '-C', str(source), *arguments]
    if capture:
        return subprocess.check_output(command, env=environment, text=True).strip()
    subprocess.run(command, env=environment, check=True)


def checkout(root: Path, sha: str, environment):
    source = root / 'source'
    marker = source / '.git/dontskb-managed-source'
    existing = False
    if source.exists() or source.is_symlink():
        if source.is_symlink() or not marker.is_file() or marker.is_symlink() or marker.read_text().strip() != REMOTE:
            raise RuntimeError('Refusing an unknown source directory; provision a new owned checkout')
        if not (source / '.git').is_dir() or (source / '.git').is_symlink():
            raise RuntimeError('Source must be an owned standalone Git checkout')
        if git(source, 'remote', 'get-url', 'origin', environment=environment, capture=True) != REMOTE:
            raise RuntimeError('Source origin does not match the product repository')
        if git(source, 'status', '--porcelain', '--untracked-files=all', '--ignored=matching', environment=environment, capture=True):
            raise RuntimeError('Refusing a dirty source checkout')
        existing = True
    else:
        source.mkdir(mode=0o700)
        subprocess.run(['git', 'init', '--initial-branch=main', str(source)], env=environment, check=True)
        git(source, 'remote', 'add', 'origin', REMOTE, environment=environment)
        marker.write_text(REMOTE + '\n')
        marker.chmod(0o600)
    if existing:
        head = subprocess.run(
            ['git', '-c', 'core.hooksPath=/dev/null', '-C', str(source), 'rev-parse', '--verify', '-q', 'HEAD'],
            env=environment, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True)
        previous = head.stdout.strip() if head.returncode == 0 else ''
        if re.fullmatch('[0-9a-f]{40}', previous):
            git(source, 'update-ref', 'refs/remotes/origin/current', previous, environment=environment)
    for attempt in range(3):
        try:
            git(source, 'fetch', '--depth=1', '--no-tags', 'origin', sha, environment=environment)
            break
        except subprocess.CalledProcessError:
            if attempt == 2:
                raise
            time.sleep(2)
    git(source, 'checkout', '--detach', sha, environment=environment)
    if git(source, 'rev-parse', 'HEAD', environment=environment, capture=True) != sha:
        raise RuntimeError('Checked out revision does not match the requested commit')
    git(source, 'update-ref', 'refs/remotes/origin/current', sha, environment=environment)
    return source


def release(root: Path, component: str, sha: str):
    if not root.is_absolute() or root.is_symlink() or not root.is_dir() or component not in COMPONENTS or not re.fullmatch('[0-9a-f]{40}', sha):
        raise RuntimeError('Existing absolute deployment root, component and full commit SHA required')
    root = root.resolve()
    if (root / 'shared').is_symlink():
        raise RuntimeError('Shared configuration directory must not be a symlink')
    key = root / 'shared/repository_key'
    known_hosts = root / 'shared/repository_known_hosts'
    if not key.is_file() or key.is_symlink() or key.stat().st_mode & 0o077:
        raise RuntimeError('Provision a private shared/repository_key before deploying')
    if not known_hosts.is_file() or known_hosts.is_symlink():
        raise RuntimeError('Provision shared/repository_known_hosts before deploying')
    # Keep explicit environment values for Docker/proxies while preventing inherited Git overrides.
    environment = {name: value for name, value in os.environ.items() if not name.startswith('GIT_')}
    environment.update({'GIT_TERMINAL_PROMPT': '0', 'DOCKER_BUILDKIT': '1',
                        'GIT_SSH_COMMAND': shlex.join(['ssh', '-i', str(key), '-o', 'BatchMode=yes',
                            '-o', 'IdentitiesOnly=yes', '-o', 'StrictHostKeyChecking=yes',
                            '-o', 'ServerAliveInterval=15', '-o', 'ServerAliveCountMax=4',
                            '-o', 'UserKnownHostsFile=' + str(known_hosts)])})
    lock_path = root / '.deploy.lock'
    if lock_path.is_symlink():
        raise RuntimeError('Deployment lock must not be a symlink')
    with lock_path.open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        source = checkout(root, sha, environment)
        directory, dockerfile = COMPONENTS[component]
        image = 'dontskb-' + component + ':' + sha
        subprocess.run(['docker', 'build', '--file', dockerfile, '--tag', image,
                        '--label', 'org.opencontainers.image.revision=' + sha,
                        '--label', 'io.dontskb.component=' + component, str(source)],
                       cwd=source, env=environment, check=True)
        if (root / 'releases').is_symlink() or (root / 'releases' / component).is_symlink():
            raise RuntimeError('Release parent directories must not be symlinks')
        destination = root / 'releases' / component / sha
        if destination.is_symlink():
            raise RuntimeError('Release directory must not be a symlink')
        if destination.exists():
            marker = destination / '.managed-release'
            allowed = {'compose.yaml', 'activate.py', 'SHA256SUMS', '.managed-release', '.candidate.env'}
            if not marker.is_file() or marker.is_symlink() or marker.read_text().strip() != sha or any(
                    item.is_symlink() or not item.is_file() or item.name not in allowed for item in destination.iterdir()):
                raise RuntimeError('Refusing to overwrite an unknown release directory')
        else:
            destination.mkdir(parents=True, mode=0o700)
        for name in ['compose.yaml', 'activate.py']:
            shutil.copyfile(source / directory / name, destination / name)
        (destination / 'SHA256SUMS').write_text(''.join(
            hashlib.sha256((destination / name).read_bytes()).hexdigest() + '  ' + name + '\n'
            for name in ['compose.yaml', 'activate.py']))
        (destination / '.managed-release').write_text(sha + '\n')
        subprocess.run([sys.executable, str(destination / 'activate.py'), str(root), sha,
                        '--lock-fd', str(lock.fileno())], env=environment, check=True,
                       pass_fds=(lock.fileno(),))


if __name__ == '__main__':
    try:
        if len(sys.argv) != 4:
            raise RuntimeError('Usage: release.py DEPLOYMENT_ROOT backend|web FULL_SHA')
        release(Path(sys.argv[1]), sys.argv[2], sys.argv[3])
    except (OSError, ValueError, RuntimeError, subprocess.CalledProcessError) as error:
        print('Server release failed: ' + str(error), file=sys.stderr)
        sys.exit(1)
