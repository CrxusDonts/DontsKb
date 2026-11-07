#!/usr/bin/env python3
"""Run the migrated Web, public reader and Java backend together using this checkout's development data."""

import argparse
import os
from pathlib import Path
import secrets
import shutil
import signal
import socket
import subprocess
import sys
import time
import urllib.request

from dev import ROOT, load_config


def stop(_signal, _frame):
    raise KeyboardInterrupt


def prepare_commands(arguments, jar: Path):
    ports = [arguments.backend_port, arguments.web_port, arguments.blog_port]
    if len(set(ports)) != 3 or any(port < 1024 or port > 65535 for port in ports):
        raise RuntimeError('Choose three distinct unprivileged ports between 1024 and 65535.')
    for port in ports:
        with socket.socket() as probe:
            probe.bind(('127.0.0.1', port))
    config = load_config(ROOT)
    client = arguments.client_root.resolve()
    if not (client / 'apps/web/vite.config.ts').is_file():
        raise RuntimeError('The migrated client checkout is missing.')
    source = ROOT / 'backend-app/target/donts-backend.jar'
    if not source.is_file():
        raise RuntimeError('Build the backend with ./mvnw verify first.')
    shutil.copyfile(source, jar)
    jar.chmod(0o600)
    environment = {name: value for name, value in os.environ.items()
                   if name in {'PATH', 'HOME', 'JAVA_HOME', 'LANG', 'LC_ALL', 'LC_CTYPE',
                               'TMPDIR', 'TEMP', 'TMP', 'SYSTEMROOT', 'WINDIR', 'USERPROFILE'}}
    backend_origin = f'http://127.0.0.1:{arguments.backend_port}'
    web_origin = f'http://localhost:{arguments.web_port}'
    blog_origin = f'http://127.0.0.1:{arguments.blog_port}'
    client_environment = {**environment, 'DONTS_BACKEND_ORIGIN': backend_origin,
                          'DONTS_BLOG_ORIGIN': blog_origin, 'BLOG_API_ORIGIN': backend_origin,
                          'BLOG_ORIGIN': web_origin, 'APP_ORIGIN': web_origin,
                          'APP_ORIGINS': ','.join([web_origin, 'tauri://localhost',
                                                  'http://tauri.localhost', 'https://tauri.localhost']),
                          'HOST': '127.0.0.1', 'PORT': str(arguments.blog_port)}
    java = str(Path(environment['JAVA_HOME']) / 'bin/java') if environment.get('JAVA_HOME') else 'java'
    commands = [
        ('java', [java, '-jar', str(jar), '--spring.config.location=classpath:/application.yaml',
                  f'--server.port={arguments.backend_port}'], ROOT,
         {**environment, **config, 'BACKEND_APP_ORIGIN': web_origin}, backend_origin + '/health/ready'),
        ('blog-build', ['corepack', 'pnpm', '--filter', '@dontskb/blog', 'build'], client,
         client_environment, None),
        ('blog', ['node', 'apps/blog/dist/server/entry.mjs'], client,
         client_environment, blog_origin + '/health'),
        ('web', ['corepack', 'pnpm', '--filter', '@dontskb/web', 'exec', 'vite', '--host',
                 '127.0.0.1', '--port', str(arguments.web_port), '--strictPort'], client,
         client_environment, f'http://127.0.0.1:{arguments.web_port}'),
    ]
    return commands, web_origin, backend_origin


def service_ready(url: str) -> bool:
    try:
        with urllib.request.urlopen(url, timeout=2) as response:
            return response.status == 200
    except OSError:
        return False


def wait_ready(process, name: str, ready: str | None, directory: Path) -> bool:
    """Wait for a build to finish or a service to answer before starting its dependants."""
    deadline = time.monotonic() + 120
    while True:
        result = process.poll()
        if ready is None and result == 0:
            return False
        if result is not None:
            raise RuntimeError(f'{name} exited ({result}); see {directory / (name + ".log")}.')
        if ready is not None and service_ready(ready):
            return True
        if time.monotonic() >= deadline:
            raise RuntimeError(f'{name} readiness timed out; see private logs.')
        time.sleep(0.2)


def stop_processes(processes) -> None:
    for process in reversed(processes):
        if process.poll() is None:
            try:
                os.killpg(process.pid, signal.SIGTERM)
                process.wait(timeout=10)
            except subprocess.TimeoutExpired:
                os.killpg(process.pid, signal.SIGKILL)
                process.wait(timeout=10)
            except ProcessLookupError:
                pass


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--client-root', type=Path, required=True)
    parser.add_argument('--backend-port', type=int, default=8080)
    parser.add_argument('--web-port', type=int, default=5173)
    parser.add_argument('--blog-port', type=int, default=4321)
    arguments = parser.parse_args()
    signal.signal(signal.SIGTERM, stop)
    processes = []
    running = []
    outputs = []
    directory = ROOT / '.local/workspace' / secrets.token_hex(6)
    directory.mkdir(parents=True, mode=0o700)
    jar = directory / 'donts-backend.jar'
    try:
        commands, web_origin, backend_origin = prepare_commands(arguments, jar)
        for name, command, cwd, child_env, ready in commands:
            descriptor = os.open(directory / f'{name}.log', os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
            output = os.fdopen(descriptor, 'w', encoding='utf-8')
            outputs.append(output)
            process = subprocess.Popen(command, cwd=cwd, env=child_env, stdout=output,
                                       stderr=subprocess.STDOUT, start_new_session=True)
            processes.append(process)
            if wait_ready(process, name, ready, directory):
                running.append(process)
        print(f'Workspace ready: {web_origin}  |  Java: {backend_origin}  |  Logs: {directory}', flush=True)
        print('Ctrl+C stops only these application processes; development data and middleware remain.', flush=True)
        while all(process.poll() is None for process in running):
            time.sleep(0.5)
        raise RuntimeError('A workspace process exited; inspect private runtime logs.')
    except (OSError, RuntimeError, ValueError) as error:
        print(str(error), file=sys.stderr)
        return 1
    except KeyboardInterrupt:
        return 130
    finally:
        stop_processes(processes)
        for output in outputs:
            output.close()
        jar.unlink(missing_ok=True)


if __name__ == '__main__':
    sys.exit(main())
