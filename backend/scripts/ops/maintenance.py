#!/usr/bin/env python3
"""停写窗口下的新后端联合备份与空目标恢复；无默认连接、无覆盖和删除模式。"""
import argparse
import os
from pathlib import Path
import shutil
import subprocess
import sys
from urllib.parse import parse_qs, unquote, urlsplit

REQUIRED = ('BACKEND_DATABASE_URL', 'BACKEND_DATABASE_USER', 'BACKEND_DATABASE_PASSWORD',
            'BACKEND_ASSET_ENDPOINT', 'BACKEND_ASSET_BUCKET', 'BACKEND_ASSET_REGION',
            'BACKEND_ASSET_ACCESS_KEY', 'BACKEND_ASSET_SECRET_KEY')
OS_KEYS = ('PATH', 'HOME', 'LANG', 'LC_ALL', 'LC_CTYPE', 'TMPDIR', 'TEMP', 'TMP',
           'SYSTEMROOT', 'WINDIR', 'USERPROFILE', 'JAVA_HOME')
MAIN = 'com.donts.backend.maintenance.MaintenanceMain'
SAFE_FAILURES = frozenset(('archive_integrity', 'object_integrity', 'metadata_integrity',
    'object_listing_incomplete', 'object_listing_duplicate', 'target_bucket_not_empty',
    'restored_object_integrity', 'invalid_database_configuration', 'missing_explicit_configuration',
    'database_has_other_clients', 'target_database_not_empty', 'source_not_initialized_backend',
    'writers_must_be_stopped', 'invalid_maintenance_command', 'maintenance_failed',
    'maintenance_subprocess_failed', 'matching_postgresql_tools_required', 'packaged_jar_required',
    'java_25_required'))


def configuration(environment):
    url = environment.get('BACKEND_DATABASE_URL', '')
    if not url.startswith('jdbc:postgresql://'):
        raise RuntimeError('invalid_database_configuration')
    try:
        parsed = urlsplit(url[5:])
        query = parse_qs(parsed.query, strict_parsing=True) if parsed.query else {}
        if (not parsed.hostname or parsed.username is not None or parsed.password is not None
                or parsed.fragment or set(query) - {'sslmode'} or not parsed.path.startswith('/')
                or not unquote(parsed.path[1:]) or '/' in unquote(parsed.path[1:])
                or any(ord(c) < 32 for c in unquote(parsed.path[1:]))
                or any(len(values) != 1 for values in query.values())
                or any(ord(c) < 32 for c in url)):
            raise ValueError()
        port = parsed.port or 5432
    except (ValueError, TypeError):
        raise RuntimeError('invalid_database_configuration') from None
    if any(not environment.get(key) for key in REQUIRED):
        raise RuntimeError('missing_explicit_configuration')
    config = {key: environment[key] for key in REQUIRED}
    config.update(PGHOST=parsed.hostname, PGPORT=str(port), PGDATABASE=unquote(parsed.path[1:]),
                  PGUSER=config['BACKEND_DATABASE_USER'], PGPASSWORD=config['BACKEND_DATABASE_PASSWORD'],
                  PGSSLMODE=query.get('sslmode', ['prefer'])[0])
    if config['PGSSLMODE'] not in ('disable', 'allow', 'prefer', 'require', 'verify-ca', 'verify-full'):
        raise RuntimeError('invalid_database_configuration')
    return config


def child_environment(config, source):
    # 不继承PGSERVICE/.env/Spring/JVM覆盖；敏感配置只留在子进程环境。
    safe = {key: source[key] for key in OS_KEYS if source.get(key)}
    safe.update(config)
    safe['BACKEND_MAINTENANCE_WRITERS_STOPPED'] = '1'
    safe['PGCONNECT_TIMEOUT'] = '10'
    safe['PGCLIENTENCODING'] = 'UTF8'
    return safe


def pg_command(tool, config, binary_directory):
    binary = str(binary_directory / tool) if binary_directory else shutil.which(tool)
    if not binary:
        raise RuntimeError('matching_postgresql_tools_required')
    if tool == 'pg_dump':
        return [binary, '--format=custom', '--no-owner', '--no-privileges', '--no-password']
    # 数据库名不含凭据；只对预检确认的空库恢复，不接受clean/create；--no-comments 避免非超管恢复预装扩展注释失败。
    return [binary, '--single-transaction', '--exit-on-error', '--no-owner', '--no-privileges',
            '--no-comments', '--no-password', '--dbname=' + config['PGDATABASE']]


def execute(command, environment, *, stdin=None, stdout=None):
    # 底层输出可能包含对象键、连接和凭据，不将其拼接进异常或日志。
    try:
        result = subprocess.run(command, env=environment, stdin=stdin, stdout=stdout if stdout is not None else subprocess.PIPE,
                                stderr=subprocess.DEVNULL, timeout=3600, check=False)
    except (OSError, subprocess.TimeoutExpired):
        raise RuntimeError('maintenance_subprocess_failed') from None
    if result.returncode:
        output = result.stdout if isinstance(result.stdout, bytes) else b''
        code = next((code for code in sorted(SAFE_FAILURES, key=len, reverse=True)
                     if code.encode('ascii') in output), 'maintenance_subprocess_failed')
        raise RuntimeError(code)


def perform(action, directory, jar, source, writers_stopped, binary_directory):
    if not writers_stopped:
        raise RuntimeError('writers_must_be_stopped')
    config = configuration(source)
    environment = child_environment(config, source)
    if not jar.is_file():
        raise RuntimeError('packaged_jar_required')
    java = str(Path(source['JAVA_HOME']) / 'bin' / 'java') if source.get('JAVA_HOME') else shutil.which('java')
    if not java:
        raise RuntimeError('java_25_required')
    command = [java, '-Dloader.main=' + MAIN, '-cp', str(jar.resolve()),
               'org.springframework.boot.loader.launch.PropertiesLauncher']
    def maintenance(stage):
        execute(command + [stage, str(directory.resolve())], environment)
    if action == 'backup':
        dump_command = pg_command('pg_dump', config, binary_directory)
        # 只新建备份目录，保留失败现场；不覆盖或清理用户既有文件。
        directory.mkdir(mode=0o700, parents=False, exist_ok=False)
        maintenance('check-source')
        dump = directory / 'database.dump'
        descriptor = os.open(dump, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
        with os.fdopen(descriptor, 'wb') as output:
            execute(dump_command, environment, stdout=output)
            output.flush()
            os.fsync(output.fileno())
        maintenance('backup-objects')
    elif action == 'restore':
        restore_command = pg_command('pg_restore', config, binary_directory)
        maintenance('verify')
        maintenance('check-target')
        with (directory / 'database.dump').open('rb') as dump:
            execute(restore_command, environment, stdin=dump)
        maintenance('restore-objects')
    else:
        raise RuntimeError('invalid_maintenance_command')


def main(arguments=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('action', choices=('backup', 'restore'))
    parser.add_argument('--directory', required=True, type=Path)
    parser.add_argument('--jar', required=True, type=Path)
    parser.add_argument('--pg-bin-dir', type=Path)
    parser.add_argument('--writers-stopped', action='store_true', help='已停止所有应用写入和对象清理；连接快照不构成在线停写锁')
    options = parser.parse_args(arguments)
    os.umask(0o077)
    try:
        perform(options.action, options.directory, options.jar, os.environ, options.writers_stopped, options.pg_bin_dir)
        print('maintenance_completed')
        return 0
    except (RuntimeError, OSError) as failure:
        code = str(failure) if isinstance(failure, RuntimeError) and str(failure) in SAFE_FAILURES else 'maintenance_failed'
        print('maintenance_failed: ' + code, file=sys.stderr)
        return 1

if __name__ == '__main__':
    raise SystemExit(main())
