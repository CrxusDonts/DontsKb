#!/usr/bin/env python3
"""Manage this checkout's local dependencies and run its built backend without exposing credentials."""

import argparse
import getpass
import os
from pathlib import Path
import secrets
import subprocess
import sys


ROOT = Path(__file__).resolve().parents[1]


def load_config(root: Path, create: bool = False) -> dict[str, str]:
    path = root / '.local/development.env'
    if create:
        path.parent.mkdir(parents=True, exist_ok=True)
        values = {
            'BACKEND_COMPOSE_PROJECT': 'donts-backend-dev-' + secrets.token_hex(4),
            'BACKEND_DATABASE_URL': 'jdbc:postgresql://127.0.0.1:15432/donts_backend',
            'BACKEND_DATABASE_USER': 'donts',
            'BACKEND_DATABASE_PASSWORD': secrets.token_hex(24),
            'BACKEND_REDIS_HOST': '127.0.0.1',
            'BACKEND_REDIS_PORT': '16379',
            'BACKEND_REDIS_PASSWORD': secrets.token_hex(24),
        }
        try:
            descriptor = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        except FileExistsError:
            pass
        else:
            with os.fdopen(descriptor, 'w', encoding='utf-8') as output:
                output.write(''.join(f'{key}={value}\n' for key, value in values.items()))
    if not path.is_file() or path.is_symlink():
        raise RuntimeError('Local config missing or not a regular file; run python3 scripts/dev.py up first.')
    values = dict(line.split('=', 1) for line in path.read_text(encoding='utf-8').splitlines() if line)
    required = {'BACKEND_COMPOSE_PROJECT', 'BACKEND_DATABASE_URL', 'BACKEND_DATABASE_USER',
                'BACKEND_DATABASE_PASSWORD', 'BACKEND_REDIS_HOST', 'BACKEND_REDIS_PORT', 'BACKEND_REDIS_PASSWORD'}
    if set(values) != required or any(not value for value in values.values()):
        raise RuntimeError('Local config is incomplete; fix .local/development.env without printing credentials.')
    # 对象存储配置单独创建，升级时不改写原有数据库/Redis凭据文件。
    storage_path = root / '.local/assets.env'
    if create:
        storage_values = {
            'BACKEND_ASSET_ENABLED': 'true',
            'BACKEND_ASSET_ENDPOINT': 'http://127.0.0.1:19000',
            'BACKEND_ASSET_REGION': 'us-east-1',
            'BACKEND_ASSET_BUCKET': 'donts-backend-dev',
            'BACKEND_ASSET_ACCESS_KEY': 'donts-' + secrets.token_hex(12),
            'BACKEND_ASSET_SECRET_KEY': secrets.token_hex(24),
        }
        try:
            descriptor = os.open(storage_path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        except FileExistsError:
            pass
        else:
            with os.fdopen(descriptor, 'w', encoding='utf-8') as output:
                output.write(''.join(f'{key}={value}\n' for key, value in storage_values.items()))
    if not storage_path.is_file() or storage_path.is_symlink():
        raise RuntimeError('Object storage config missing; run python3 scripts/dev.py up to add it without rewriting existing credentials.')
    storage = dict(line.split('=', 1) for line in storage_path.read_text(encoding='utf-8').splitlines() if line)
    required_storage = {'BACKEND_ASSET_ENABLED', 'BACKEND_ASSET_ENDPOINT', 'BACKEND_ASSET_REGION',
                        'BACKEND_ASSET_BUCKET', 'BACKEND_ASSET_ACCESS_KEY', 'BACKEND_ASSET_SECRET_KEY'}
    if set(storage) != required_storage or any(not value for value in storage.values()):
        raise RuntimeError('Object storage config is incomplete; fix .local/assets.env without printing credentials.')
    values.update(storage)
    return values


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('action', choices=['up', 'down', 'run', 'init-user'])
    parser.add_argument('username', nargs='?')
    arguments = parser.parse_args()
    try:
        config = load_config(ROOT, create=arguments.action == 'up')
        environment = os.environ.copy()
        environment.update(config)
        if arguments.action in {'up', 'down'}:
            command = ['docker', 'compose', '--project-name', config['BACKEND_COMPOSE_PROJECT'],
                       '--env-file', str(ROOT / '.local/development.env'),
                       '--env-file', str(ROOT / '.local/assets.env'), '-f', str(ROOT / 'compose.dev.yaml')]
            command += ['up', '-d', '--wait'] if arguments.action == 'up' else ['down']
            subprocess.run(command, cwd=ROOT, env=environment, check=True)
            return 0
        jar = ROOT / 'backend-app/target/donts-backend.jar'
        if not jar.is_file():
            raise RuntimeError('Built JAR missing; run ./mvnw verify first.')
        # Java 子进程只使用本仓库配置，防止宿主 Spring/JVM 参数覆盖专用连接。
        environment = {
            key: value for key, value in environment.items()
            if not key.startswith('SPRING_')
            and key not in {'JAVA_TOOL_OPTIONS', 'JDK_JAVA_OPTIONS', '_JAVA_OPTIONS'}
        }
        java = str(Path(environment['JAVA_HOME']) / 'bin/java') if environment.get('JAVA_HOME') else 'java'
        command = [java, '-jar', str(jar), '--spring.config.location=classpath:/application.yaml']
        if arguments.action == 'init-user':
            if not arguments.username:
                parser.error('init-user requires a username')
            password = getpass.getpass('New account password: ')
            if password != getpass.getpass('Confirm password: '):
                raise RuntimeError('Passwords do not match; account was not created.')
            environment['BACKEND_INITIAL_PASSWORD'] = password
            command.append('--backend.initialize-user=' + arguments.username)
        subprocess.run(command, cwd=ROOT, env=environment, check=True)
        return 0
    except (OSError, RuntimeError, ValueError) as error:
        print(str(error), file=sys.stderr)
        return 1
    except subprocess.CalledProcessError as error:
        print(f'Command failed with exit code {error.returncode}.', file=sys.stderr)
        return 1
    except KeyboardInterrupt:
        return 130


if __name__ == '__main__':
    raise SystemExit(main())
