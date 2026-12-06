#!/usr/bin/env python3
"""Run the deterministic stream persistence load against disposable local containers."""
import argparse
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import secrets
import shutil
import subprocess
import sys
import tempfile
import time

ROOT = Path(__file__).resolve().parents[1]
try:
    from .test_client import child_environment
except ImportError:
    from test_client import child_environment
WORKLOAD = {'tasks': 2, 'fragments_per_task': 2000, 'fragment_bytes': 16, 'interval_ms': 5}


def maven_command(lock_wrapper=None):
    command = ['./mvnw', '-Pagent-integration',
               '-Dspotless.check.skip=true', '-Dtest=NoSuchTest',
               '-Dsurefire.failIfNoSpecifiedTests=false',
               '-Dit.test=AgentStreamPerformanceIT', 'verify']
    return [sys.executable, lock_wrapper, *command] if lock_wrapper else command


def validate_test_url(url):
    if not re.fullmatch(r'jdbc:postgresql://127\.0\.0\.1:[0-9]+/agent_test_[a-f0-9]+', url):
        raise ValueError('Explicit isolated loopback agent_test database required')


def cleanup(names, run_id):
    prefix = 'agent-perf-' + run_id + '-'
    if not re.fullmatch(r'[a-f0-9]+', run_id) or any(not n.startswith(prefix) for n in names):
        raise ValueError('Refusing to remove resources outside this run')
    for name in names:
        subprocess.run(['docker', 'rm', '-f', name], stdout=subprocess.DEVNULL,
                       stderr=subprocess.DEVNULL, check=False)


def docker_port(name, port):
    result = subprocess.check_output(['docker', 'port', name, str(port)], text=True).strip()
    return int(result.rsplit(':', 1)[1])


def database_metrics(log_text):
    start = log_text.rfind("SELECT 'STREAM_PERF_START'")
    end = log_text.rfind("SELECT 'STREAM_PERF_END'")
    if start < 0 or end <= start:
        raise RuntimeError('PostgreSQL measurement markers missing')
    first_line = log_text.find("\n", start)
    end_line = log_text.rfind("\n", 0, end)
    if first_line < 0 or end_line < first_line:
        raise RuntimeError('PostgreSQL measurement marker lines incomplete')
    measured = log_text[first_line + 1:end_line]
    statements = [line for line in measured.splitlines()
                  if re.search(r'LOG:  (?:execute [^:]+|statement):', line)]
    sql = [line for line in statements if not re.search(
        r'LOG:  (?:execute [^:]+|statement): (?:BEGIN|COMMIT|ROLLBACK)(?:;|$)', line)]
    return {'postgres_logged_sql_statements': len(sql),
            'task_projection_statements': sum('substring(t.partial_text' in line or ' AS current_text' in line for line in sql),
            'stream_batch_insert_statements': sum(
                'INSERT INTO agent_idempotency_operations' in line and 'stream_batch' in line
                for line in sql),
            'event_insert_statements': sum('INSERT INTO agent_events' in line for line in sql),
            'transaction_control_statements': len(statements) - len(sql),
            'commit_statements': sum(bool(re.search(r': COMMIT(?:;|$)', line)) for line in statements),
            'lock_waits_over_50ms': len(re.findall(r'still waiting for .*?Lock\b', measured))}


def validate_wal(metrics):
    start = metrics.get('wal_start_lsn')
    end = metrics.get('wal_end_lsn')
    size = metrics.get('wal_bytes')
    pattern = r'[0-9A-F]+/[0-9A-F]+'
    if (not isinstance(start, str) or not re.fullmatch(pattern, start)
            or not isinstance(end, str) or not re.fullmatch(pattern, end)
            or type(size) is not int or size < 0):
        raise ValueError('Missing or invalid WAL window measurement')
    def position(lsn):
        high, low = lsn.split('/')
        return (int(high, 16) << 32) + int(low, 16)
    if position(end) - position(start) != size:
        raise ValueError('WAL byte delta does not match LSN window')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', type=Path, required=True, help='New directory for metrics and logs')
    parser.add_argument('--mode', choices=['legacy', 'batched'], default='legacy')
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=False)
    output = args.output.resolve()
    run_id = secrets.token_hex(6)
    database = 'agent_test_' + run_id
    password = secrets.token_urlsafe(24)
    pg, redis = ('agent-perf-' + run_id + suffix for suffix in ('-pg', '-redis'))
    owned = []
    try:
        with tempfile.TemporaryDirectory(prefix='agent-perf-') as temporary:
            envfile = Path(temporary) / 'postgres.env'
            envfile.write_text(f'POSTGRES_DB={database}\nPOSTGRES_USER=agent_test\nPOSTGRES_PASSWORD={password}\n')
            envfile.chmod(0o600)
            for name, image, port, extra in [
                (pg, 'pgvector/pgvector:0.8.2-pg17', 5432,
                 ['--env-file', str(envfile)]),
                (redis, 'redis:7.4.2-alpine', 6379, [])]:
                subprocess.run(['docker', 'run', '-d', '--name', name, '-p', f'127.0.0.1::{port}',
                                *extra, image, *(['-c', 'log_statement=all', '-c', 'log_lock_waits=on', '-c', 'deadlock_timeout=50ms'] if name == pg else [])], check=True, stdout=subprocess.DEVNULL)
                owned.append(name)
            for _ in range(120):
                if subprocess.run(['docker', 'exec', pg, 'pg_isready', '-U', 'agent_test'],
                                  stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL).returncode == 0:
                    break
                time.sleep(.25)
            else:
                raise RuntimeError('Isolated PostgreSQL did not become ready')
            url = f'jdbc:postgresql://127.0.0.1:{docker_port(pg, 5432)}/{database}'
            validate_test_url(url)
            env = dict(child_environment(os.environ), TEST_DATABASE_URL=url, TEST_DATABASE_USER='agent_test',
                       TEST_DATABASE_PASSWORD=password, TEST_REDIS_PORT=str(docker_port(redis, 6379)),
                       AGENT_PERFORMANCE_OUTPUT=str(output / 'metrics.json'), AGENT_PERFORMANCE_MODE=args.mode)
            command = maven_command(os.environ.get('AGENT_MAVEN_LOCK_WRAPPER'))
            lock = Path(os.environ.get('AGENT_PERF_MAVEN_LOCK', str(ROOT / '.local/agent-perf-maven.lock')))
            lock.parent.mkdir(parents=True, exist_ok=True)
            with lock.open('a') as lock_file, (output / 'maven.log').open('w') as log:
                fcntl.flock(lock_file, fcntl.LOCK_EX)
                subprocess.run(command, cwd=ROOT, env=env, stdout=log,
                               stderr=subprocess.STDOUT, check=True)
                jar = ROOT / 'backend-app/target/donts-backend.jar'
                jar_copy = output / 'donts-backend.jar'
                shutil.copyfile(jar, jar_copy)
                with jar_copy.open('rb') as jar_file:
                    jar_sha256 = hashlib.file_digest(jar_file, 'sha256').hexdigest()
            with (output / 'postgres.log').open('w') as log:
                subprocess.run(['docker', 'logs', pg], stdout=log, stderr=log, check=True)
            metrics = json.loads((output / 'metrics.json').read_text())
            validate_wal(metrics)
            metrics.update(database_metrics((output / 'postgres.log').read_text()))
            (output / 'run.json').write_text(json.dumps({'mode': args.mode, 'workload': WORKLOAD, 'runId': run_id, 'jar_sha256': jar_sha256,
                'metrics': metrics, 'wal_scope': 'whole PostgreSQL cluster during the measurement window, including background writes'}, indent=2) + '\n')
    finally:
        cleanup(owned, run_id)


if __name__ == '__main__':
    main()
