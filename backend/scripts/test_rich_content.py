#!/usr/bin/env python3
"""Run document candidate persistence against a fresh explicitly configured test database."""
import argparse
import os
from pathlib import Path
import secrets
import subprocess
import time

ROOT = Path(__file__).resolve().parents[1]


def run() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--schema-target', help='Optional baseline migration target for a RED migration check')
    parser.add_argument('--test-class', choices=['DocumentCandidatePersistenceTest', 'ModelProfilesPersistenceTest', 'SchemaBaselineAcceptanceIT', 'EmailUsernameMigrationIT', 'AgentUxMigrationIT'], default='DocumentCandidatePersistenceTest')
    args = parser.parse_args()
    suffix = secrets.token_hex(6)
    database = 'rich_content_test_' + suffix
    environment = {k: v for k, v in os.environ.items()
                   if k in {'PATH', 'JAVA_HOME', 'HOME', 'LANG', 'LC_ALL', 'TMPDIR'}}
    environment.update(POSTGRES_DB=database, POSTGRES_USER='tavily_test', POSTGRES_PASSWORD=secrets.token_hex(24))
    container = None
    try:
        created = subprocess.run(['docker', 'run', '--detach', '--rm', '--name', 'dontskb-rich-content-' + suffix,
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
            environment['RICH_TEST_SCHEMA_TARGET'] = args.schema_target
        command = [str(ROOT / 'mvnw'), '-q', '-pl', 'backend-app', '-am', '-Dspotless.check.skip=true',
                   '-Dtest=' + args.test_class, '-Dsurefire.failIfNoSpecifiedTests=false', 'test']
        result = subprocess.run(command, cwd=ROOT, env=environment)
        return result.returncode
    finally:
        if container:
            subprocess.run(['docker', 'rm', '--force', container], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)



if __name__ == '__main__':
    raise SystemExit(run())
