#!/usr/bin/env python3
"""Run the existing client against an isolated real Java/PostgreSQL/Redis/S3 stack."""

import argparse
import json
import os
from pathlib import Path
import secrets
import shutil
import signal
import socket
import subprocess
import sys
import time
import urllib.error
import urllib.request


ROOT = Path(__file__).resolve().parents[1]
OS_VARIABLES = {'PATH', 'HOME', 'JAVA_HOME', 'LANG', 'LC_ALL', 'LC_CTYPE',
                'TMPDIR', 'TEMP', 'TMP', 'SYSTEMROOT', 'WINDIR', 'USERPROFILE'}


def child_environment(source: dict[str, str]) -> dict[str, str]:
    """Do not inherit daily databases, application origins, credentials or loader options."""
    return {name: value for name, value in source.items() if name in OS_VARIABLES}


def write_private(path: Path, contents: str) -> None:
    descriptor = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(descriptor, 'w', encoding='utf-8') as output:
        output.write(contents)


def free_port() -> int:
    with socket.socket() as listener:
        listener.bind(('127.0.0.1', 0))
        return listener.getsockname()[1]


def stop(_signal, _frame):
    raise KeyboardInterrupt


class ClientRuntime:
    def __init__(self, directory: Path, client: Path, run_id: str):
        self.directory = directory
        self.client = client
        self.run_id = run_id
        self.environment = child_environment(os.environ)
        self.containers: list[str] = []
        self.processes: list[subprocess.Popen] = []
        self.outputs = []

    def capture(self, command: list[str]) -> str:
        result = subprocess.run(command, env=self.environment, text=True, capture_output=True,
                                timeout=60, check=True)
        return result.stdout.strip()

    def start_container(self, name: str, image: str, port: int,
                        values: dict[str, str], arguments: list[str]) -> tuple[str, int]:
        env_path = self.directory / f'{name}.env'
        write_private(env_path, ''.join(f'{key}={value}\n' for key, value in values.items()))
        container = self.capture(['docker', 'run', '-d', '--rm', '--label',
                                  'com.donts.client-test=' + self.run_id,
                                  '--name', f'donts-client-{self.run_id}-{name}',
                                  '--env-file', str(env_path), '-p', f'127.0.0.1::{port}',
                                  image, *arguments])
        self.containers.append(container)
        bindings = json.loads(self.capture(['docker', 'inspect', '--format',
                                           '{{json .NetworkSettings.Ports}}', container]))
        return container, int(bindings[f'{port}/tcp'][0]['HostPort'])

    def output(self, name: str):
        path = self.directory / f'{name}.log'
        descriptor = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        output = os.fdopen(descriptor, 'w', encoding='utf-8')
        self.outputs.append(output)
        return output

    def launch(self, command: list[str], environment: dict[str, str], cwd: Path, name: str):
        output = self.output(name)
        process = subprocess.Popen(command, cwd=cwd, env=environment, stdout=output,
                                   stderr=subprocess.STDOUT, start_new_session=True)
        self.processes.append(process)
        return process

    def run(self, command: list[str], environment: dict[str, str], cwd: Path,
            name: str, timeout: int = 180):
        process = self.launch(command, environment, cwd, name)
        try:
            result = process.wait(timeout=timeout)
        except subprocess.TimeoutExpired:
            raise RuntimeError(f'{name} timed out; see private runtime logs.') from None
        if result:
            raise RuntimeError(f'{name} failed ({result}); see {self.directory / (name + ".log")}.')

    def wait_http(self, url: str, process=None, timeout: int = 90):
        deadline = time.monotonic() + timeout
        # Readiness is semantic HTTP success, rather than a fixed startup sleep.
        while time.monotonic() < deadline:
            if process is not None and process.poll() is not None:
                raise RuntimeError('A runtime process exited before readiness; see private logs.')
            try:
                with urllib.request.urlopen(url, timeout=2) as response:
                    if response.status == 200:
                        return
            except (OSError, urllib.error.URLError):
                pass
            time.sleep(0.2)
        raise RuntimeError('Runtime HTTP readiness timed out.')

    def close(self):
        for process in reversed(self.processes):
            if process.poll() is None:
                try:
                    os.killpg(process.pid, signal.SIGTERM)
                    process.wait(timeout=10)
                except subprocess.TimeoutExpired:
                    os.killpg(process.pid, signal.SIGKILL)
                    process.wait(timeout=10)
                except ProcessLookupError:
                    pass
        for container in reversed(self.containers):
            try:
                owner = self.capture(['docker', 'inspect', '--format',
                                      '{{index .Config.Labels "com.donts.client-test"}}', container])
                if owner == self.run_id:
                    subprocess.run(['docker', 'rm', '-f', container], env=self.environment,
                                   stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                                   timeout=30, check=False)
            except (OSError, subprocess.SubprocessError):
                # Never broaden cleanup to a name prefix or an existing Compose project.
                pass
        for output in self.outputs:
            output.close()

    def exercise(self, skip_blog_build: bool):
        jar = ROOT / 'backend-app/target/donts-backend.jar'
        acceptance = self.client / 'apps/web/scripts/java-acceptance.mjs'
        if not jar.is_file() or not acceptance.is_file():
            raise RuntimeError('Build the backend JAR and provide the migrated client checkout first.')
        # Freeze the exact artifact for this run, even when another feature is built later.
        frozen_jar = self.directory / 'donts-backend.jar'
        shutil.copyfile(jar, frozen_jar)
        frozen_jar.chmod(0o600)
        password = secrets.token_hex(24)
        postgres, pg_port = self.start_container('postgres', 'postgres:17.6-alpine', 5432,
                                               {'POSTGRES_DB': 'client_test', 'POSTGRES_USER': 'client_test',
                                                'POSTGRES_PASSWORD': password}, [])
        _, redis_port = self.start_container('redis', 'redis:7.4.2-alpine', 6379, {}, [])
        backend_port, web_port, blog_port = free_port(), free_port(), free_port()
        backend_origin = f'http://127.0.0.1:{backend_port}'
        web_origin = f'http://127.0.0.1:{web_port}'
        blog_origin = f'http://127.0.0.1:{blog_port}'
        access, secret = 'client-' + secrets.token_hex(12), secrets.token_hex(24)
        _, s3_port = self.start_container('s3', 'chrislusf/seaweedfs:4.52', 8333,
                                       {'AWS_ACCESS_KEY_ID': access, 'AWS_SECRET_ACCESS_KEY': secret,
                                        'S3_BUCKET': 'client-test'},
                                       ['mini', '-dir=/data', '-s3.port=8333', '-s3.allowedOrigins=' + web_origin, '-webdav=false',
                                        '-admin.ui=false', '-s3.port.iceberg=0', '-s3.port.lance=0'])
        deadline = time.monotonic() + 60
        while subprocess.run(['docker', 'exec', postgres, 'pg_isready', '-U', 'client_test', '-d', 'client_test'],
                             env=self.environment, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                             timeout=5, check=False).returncode:
            if time.monotonic() >= deadline:
                raise RuntimeError('Isolated PostgreSQL did not become ready.')
            time.sleep(0.2)
        self.wait_http(f'http://127.0.0.1:{s3_port}/healthz')
        backend_env = {**self.environment,
                       'BACKEND_DATABASE_URL': f'jdbc:postgresql://127.0.0.1:{pg_port}/client_test',
                       'BACKEND_DATABASE_USER': 'client_test', 'BACKEND_DATABASE_PASSWORD': password,
                       'BACKEND_REDIS_HOST': '127.0.0.1', 'BACKEND_REDIS_PORT': str(redis_port),
                       'BACKEND_REDIS_PASSWORD': '', 'BACKEND_ASSET_ENABLED': 'true',
                       'BACKEND_ASSET_ENDPOINT': f'http://127.0.0.1:{s3_port}',
                       'BACKEND_ASSET_REGION': 'us-east-1', 'BACKEND_ASSET_BUCKET': 'client-test',
                       'BACKEND_ASSET_ACCESS_KEY': access, 'BACKEND_ASSET_SECRET_KEY': secret,
                       'BACKEND_APP_ORIGIN': web_origin}
        java = str(Path(self.environment['JAVA_HOME']) / 'bin/java') if self.environment.get('JAVA_HOME') else 'java'
        command = [java, '-jar', str(frozen_jar), '--spring.config.location=classpath:/application.yaml']
        self.run([*command, '--backend.initialize-user=client-test'],
                 {**backend_env, 'BACKEND_INITIAL_PASSWORD': password}, ROOT, 'initialize', 90)
        backend = self.launch([*command, f'--server.port={backend_port}'], backend_env, ROOT, 'java')
        self.wait_http(backend_origin + '/health/ready', backend)
        client_env = {**self.environment, 'DONTS_BACKEND_ORIGIN': backend_origin,
                      'DONTS_BLOG_ORIGIN': blog_origin, 'BLOG_API_ORIGIN': backend_origin,
                      'BLOG_ORIGIN': web_origin, 'APP_ORIGIN': web_origin,
                      'APP_ORIGINS': web_origin,
                      'HOST': '127.0.0.1', 'PORT': str(blog_port)}
        if not skip_blog_build:
            self.run(['corepack', 'pnpm', '--filter', '@dontskb/blog', 'build'],
                     client_env, self.client, 'blog-build')
        blog = self.launch(['node', 'apps/blog/dist/server/entry.mjs'], client_env, self.client, 'blog')
        self.wait_http(blog_origin + '/health', blog)
        web = self.launch(['corepack', 'pnpm', '--filter', '@dontskb/web', 'exec', 'vite',
                           '--host', '127.0.0.1', '--port', str(web_port), '--strictPort'],
                          client_env, self.client, 'web')
        self.wait_http(web_origin, web)
        self.run(['corepack', 'pnpm', '--filter', '@dontskb/web', 'exec', 'node',
                  'scripts/java-acceptance.mjs'],
                 {**client_env, 'DONTS_TEST_ORIGIN': web_origin,
                  'DONTS_TEST_BACKEND_ORIGIN': backend_origin,
                  'DONTS_TEST_USERNAME': 'client-test', 'DONTS_TEST_PASSWORD': password,
                  'DONTS_TEST_REPORT': str(self.directory / 'browser-report.json')},
                 self.client, 'browser', 420)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--client-root', type=Path, required=True)
    parser.add_argument('--skip-blog-build', action='store_true', help='Use the explicitly prebuilt migrated blog.')
    arguments = parser.parse_args()
    signal.signal(signal.SIGTERM, stop)
    run_id = secrets.token_hex(6)
    directory = ROOT / '.local/client-tests' / run_id
    directory.mkdir(parents=True, mode=0o700)
    runtime = ClientRuntime(directory, arguments.client_root.resolve(), run_id)
    try:
        runtime.exercise(arguments.skip_blog_build)
        print(f'Real Java/client acceptance passed. Private evidence: {directory}')
        return 0
    except (OSError, RuntimeError, subprocess.SubprocessError) as error:
        # Commands never contain passwords; do not print response bodies or environments.
        print(str(error), file=sys.stderr)
        return 1
    except KeyboardInterrupt:
        return 130
    finally:
        runtime.close()
        for path in directory.glob('*.env'):
            path.unlink()
        (directory / 'donts-backend.jar').unlink(missing_ok=True)


if __name__ == '__main__':
    sys.exit(main())
