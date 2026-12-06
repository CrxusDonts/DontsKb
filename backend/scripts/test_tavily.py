#!/usr/bin/env python3
"""Run Tavily research persistence against a fresh explicitly configured test database."""
import argparse
import os
from pathlib import Path
import secrets
import shlex
import subprocess
import time

ROOT = Path(__file__).resolve().parents[1]


def run() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--schema-target', help='Optional baseline migration target for a RED migration check')
    parser.add_argument('--live', action='store_true', help='Explicitly call real Tavily with TEST_TAVILY_API_KEY from a private fixture')
    parser.add_argument('--agent-env', type=Path, default=ROOT / 'agent-model.env')
    args = parser.parse_args()
    if args.live:
        return live(args.agent_env)
    suffix = secrets.token_hex(6)
    database = 'tavily_test_' + suffix
    environment = {k: v for k, v in os.environ.items()
                   if k in {'PATH', 'JAVA_HOME', 'HOME', 'LANG', 'LC_ALL', 'TMPDIR'}}
    environment.update(POSTGRES_DB=database, POSTGRES_USER='tavily_test', POSTGRES_PASSWORD=secrets.token_hex(24))
    container = None
    try:
        created = subprocess.run(['docker', 'run', '--detach', '--rm', '--name', 'dontskb-tavily-' + suffix,
                                  '--env', 'POSTGRES_DB', '--env', 'POSTGRES_USER', '--env', 'POSTGRES_PASSWORD',
                                  '--tmpfs', '/var/lib/postgresql/data:rw', '-p', '127.0.0.1::5432',
                                  'pgvector/pgvector:0.8.2-pg17'], env=environment, capture_output=True, text=True)
        if created.returncode:
            raise RuntimeError('Cannot start this test PostgreSQL container; existing resources were not changed.')
        container = created.stdout.strip()
        for _ in range(80):
            ready = subprocess.run(['docker', 'exec', container, 'pg_isready', '-U', 'tavily_test', '-d', database],
                                   capture_output=True)
            if ready.returncode == 0:
                break
            time.sleep(.25)
        else:
            raise RuntimeError('Test PostgreSQL readiness timeout.')
        port = subprocess.check_output(['docker', 'port', container, '5432/tcp'], text=True).strip().rsplit(':', 1)[1]
        environment.update(TEST_DATABASE_URL=f'jdbc:postgresql://127.0.0.1:{port}/{database}',
                           TEST_DATABASE_USER=environment['POSTGRES_USER'], TEST_DATABASE_PASSWORD=environment['POSTGRES_PASSWORD'])
        if args.schema_target:
            environment['TAVILY_TEST_SCHEMA_TARGET'] = args.schema_target
        command = [str(ROOT / 'mvnw'), '-q', '-pl', 'backend-app', '-am', '-Dspotless.check.skip=true',
                   '-Dtest=TavilyPersistenceTest', '-Dsurefire.failIfNoSpecifiedTests=false', 'test']
        result = subprocess.run(command, cwd=ROOT, env=environment)
        return result.returncode
    finally:
        if container:
            subprocess.run(['docker', 'rm', '--force', container], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def live_environment(path: Path) -> dict[str, str]:
    environment = {k: v for k, v in os.environ.items()
                   if k in {'PATH', 'JAVA_HOME', 'HOME', 'LANG', 'LC_ALL', 'TMPDIR'}}
    if path.is_symlink() or not path.is_file():
        raise RuntimeError('Live fixture must be a regular private file')
    key = None
    for line in path.read_text().splitlines():
        value = line.strip().removeprefix('export ').strip()
        if not value or value.startswith('#') or '=' not in value:
            continue
        name, raw = value.split('=', 1)
        if name.strip() == 'TEST_TAVILY_API_KEY':
            parts = shlex.split(raw, comments=True)
            if len(parts) == 1:
                key = parts[0]
    if not key:
        raise RuntimeError('TEST_TAVILY_API_KEY is missing; no live request was sent.')
    environment.update(TEST_TAVILY_API_KEY=key, TAVILY_LIVE='true')
    return environment


def live(path: Path) -> int:
    environment = live_environment(path)
    command = [str(ROOT / 'mvnw'), '-q', '-pl', 'agent', '-am', '-Dspotless.check.skip=true',
               '-Dtest=TavilyLiveTest', '-Dsurefire.failIfNoSpecifiedTests=false', 'test']
    return subprocess.run(command, cwd=ROOT, env=environment).returncode


if __name__ == '__main__':
    raise SystemExit(run())
