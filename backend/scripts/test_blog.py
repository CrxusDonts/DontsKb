#!/usr/bin/env python3
"""Run Java-served blog acceptance with this run's fresh PostgreSQL, Redis and S3.

No reader service, dotenv, existing account, model or production connections are used.
"""
import argparse
import os
import json
import secrets
import shutil
import signal
import subprocess
import sys
import time
from pathlib import Path

from test_client import ClientRuntime, ROOT, free_port, stop


class BlogRuntime(ClientRuntime):
    def exercise(self):
        jar = getattr(self, 'jar', ROOT / 'backend-app/target/donts-backend.jar')
        acceptance = self.client / 'apps/web/scripts/blog-java-acceptance.mjs'
        if not jar.is_file() or not acceptance.is_file():
            raise RuntimeError('Build the Java JAR and provide the blog acceptance client first.')
        frozen = self.directory / 'donts-backend.jar'
        shutil.copyfile(jar, frozen)
        frozen.chmod(0o600)
        password = secrets.token_hex(24)
        postgres, pg_port = self.start_container('blog-postgres', 'pgvector/pgvector:0.8.2-pg17', 5432,
                                               {'POSTGRES_DB': 'blog_test', 'POSTGRES_USER': 'blog_test',
                                                'POSTGRES_PASSWORD': password}, [])
        redis_container, redis_port = self.start_container('blog-redis', 'redis:7.4.2-alpine', 6379, {}, [])
        backend_port, web_port = free_port(), free_port()
        backend_origin = f'http://127.0.0.1:{backend_port}'
        web_origin = f'http://127.0.0.1:{web_port}'
        access, secret = 'blog-' + secrets.token_hex(12), secrets.token_hex(24)
        _, s3_port = self.start_container('blog-s3', 'chrislusf/seaweedfs:4.52', 8333,
                                       {'AWS_ACCESS_KEY_ID': access, 'AWS_SECRET_ACCESS_KEY': secret,
                                        'S3_BUCKET': 'blog-test'},
                                       ['mini', '-dir=/data', '-s3.port=8333', '-s3.allowedOrigins=' + web_origin,
                                        '-webdav=false', '-admin.ui=false', '-s3.port.iceberg=0', '-s3.port.lance=0'])
        deadline = time.monotonic() + 60
        while subprocess.run(['docker', 'exec', postgres, 'pg_isready', '-U', 'blog_test', '-d', 'blog_test'],
                             env=self.environment, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                             timeout=5, check=False).returncode:
            if time.monotonic() >= deadline:
                raise RuntimeError('Dedicated blog PostgreSQL readiness timed out.')
            time.sleep(.2)
        self.wait_http(f'http://127.0.0.1:{s3_port}/healthz')
        backend_env = {**self.environment,
                       'BACKEND_DATABASE_URL': f'jdbc:postgresql://127.0.0.1:{pg_port}/blog_test',
                       'BACKEND_DATABASE_USER': 'blog_test', 'BACKEND_DATABASE_PASSWORD': password,
                       'TEST_DATABASE_URL': f'jdbc:postgresql://127.0.0.1:{pg_port}/blog_test',
                       'TEST_DATABASE_USER': 'blog_test', 'TEST_DATABASE_PASSWORD': password,
                       'BACKEND_REDIS_HOST': '127.0.0.1', 'BACKEND_REDIS_PORT': str(redis_port),
                       'BACKEND_REDIS_PASSWORD': '', 'BACKEND_ASSET_ENABLED': 'true',
                       'BACKEND_ASSET_ENDPOINT': f'http://127.0.0.1:{s3_port}',
                       'BACKEND_ASSET_REGION': 'us-east-1', 'BACKEND_ASSET_BUCKET': 'blog-test',
                       'BACKEND_ASSET_ACCESS_KEY': access, 'BACKEND_ASSET_SECRET_KEY': secret,
                       'BACKEND_APP_ORIGIN': web_origin,
                       'BACKEND_BLOG_PUBLIC_ORIGIN': web_origin,
                       'BACKEND_BLOG_APP_ORIGINS': web_origin}
        java = str(Path(self.environment['JAVA_HOME']) / 'bin/java') if self.environment.get('JAVA_HOME') else 'java'
        command = [java, '-jar', str(frozen), '--spring.config.location=classpath:/application.yaml']
        self.run([*command, '--backend.initialize-user=blog-test'],
                 {**backend_env, 'BACKEND_INITIAL_PASSWORD': password}, ROOT, 'initialize', 120)
        backend = self.launch([*command, f'--server.port={backend_port}'], backend_env, ROOT, 'java')
        self.wait_http(backend_origin + '/health/ready', backend)
        client_env = {**self.environment, 'DONTS_BACKEND_ORIGIN': backend_origin}
        web = self.launch(['corepack', 'pnpm', '--filter', '@dontskb/web', 'exec', 'vite',
                           '--host', '127.0.0.1', '--port', str(web_port), '--strictPort'],
                          client_env, self.client, 'web')
        self.wait_http(web_origin, web)
        self.run(['corepack', 'pnpm', '--filter', '@dontskb/web', 'exec', 'node',
                  'scripts/blog-java-acceptance.mjs'],
                 {**client_env, 'DONTS_TEST_ORIGIN': web_origin,
                  'DONTS_TEST_BACKEND_ORIGIN': backend_origin,
                  'DONTS_TEST_USERNAME': 'blog-test', 'DONTS_TEST_PASSWORD': password,
                  'DONTS_TEST_REPORT': str(self.directory / 'browser-report.json')},
                 self.client, 'browser', 600)
        # This is the run-owned Redis container; pause it only after authenticated browser work.
        import urllib.request
        browser_report = json.loads((self.directory / 'browser-report.json').read_text())
        site_path = next(path for path in browser_report['publicRequests']
                         if path.startswith('/blog/') and path.count('/') == 2)
        page_url = backend_origin + site_path + '/live-article'
        with urllib.request.urlopen(page_url, timeout=15) as response:
            response.read()
        with urllib.request.urlopen(page_url, timeout=15) as response:
            assert response.headers.get('X-DontsKb-Blog-Cache') == 'HIT'
            response.read()
        # A warmed response must not need PostgreSQL at all.
        self.capture(['docker', 'pause', postgres])
        try:
            started = time.monotonic()
            with urllib.request.urlopen(page_url, timeout=5) as response:
                assert response.status == 200
                assert response.headers.get('X-DontsKb-Blog-Cache') == 'HIT'
                assert b'ImmediatePublicationNeedle' in response.read()
            (self.directory / 'cache-no-database-report.json').write_text(json.dumps({
                'passed': True, 'runOwnedPostgresPaused': True,
                'response': 'HTTP 200 cache HIT while PostgreSQL is paused',
                'elapsedMs': (time.monotonic() - started) * 1000,
            }, indent=2) + '\n')
        finally:
            self.capture(['docker', 'unpause', postgres])
        self.capture(['docker', 'pause', redis_container])
        try:
            with urllib.request.urlopen(page_url, timeout=15) as response:
                assert response.status == 200
                assert response.headers.get('X-DontsKb-Blog-Cache') == 'BYPASS'
                assert b'ImmediatePublicationNeedle' in response.read()
        finally:
            self.capture(['docker', 'unpause', redis_container])
        deadline = time.monotonic() + 20
        while True:
            with urllib.request.urlopen(page_url, timeout=15) as response:
                state = response.headers.get('X-DontsKb-Blog-Cache')
                response.read()
            if state == 'HIT':
                break
            if time.monotonic() >= deadline:
                raise RuntimeError('Blog cache did not recover after dedicated Redis resumed.')
            time.sleep(.2)
        (self.directory / 'cache-outage-report.json').write_text(json.dumps({
            'passed': True, 'runOwnedRedisOnly': True,
            'duringOutage': 'HTTP 200 Java-rendered HTML, cache BYPASS',
            'afterRecovery': 'cache HIT',
        }, indent=2) + '\n')
        if getattr(self, 'caddy', False):
            os.killpg(web.pid, signal.SIGTERM)
            web.wait(timeout=15)
            container = self.capture(['docker', 'run', '-d', '--rm',
                '--label', 'com.donts.client-test=' + self.run_id,
                '--name', 'donts-blog-caddy-' + self.run_id,
                '-p', f'127.0.0.1:{web_port}:80',
                '-e', f'JAVA_API_UPSTREAM=host.docker.internal:{backend_port}',
                '-v', str(self.client / 'apps/web/Caddyfile') + ':/etc/caddy/Caddyfile:ro',
                'caddy:2.10.2-alpine'])
            self.containers.append(container)
            self.wait_http(web_origin + '/health/ready')
            self.run(['corepack', 'pnpm', '--filter', '@dontskb/web', 'exec', 'node',
                      'scripts/blog-caddy-acceptance.mjs'],
                     {**client_env, 'DONTS_TEST_ORIGIN': web_origin,
                      'DONTS_TEST_REPORT': str(self.directory / 'browser-report.json')},
                     self.client, 'caddy-browser', 120)
        # Inspect only this run's Java descendants after acceptance.
        processes = []
        for line in self.capture(['ps', '-axo', 'pid=,ppid=,comm=']).splitlines():
            fields = line.strip().split(None, 2)
            if len(fields) == 3:
                processes.append((int(fields[0]), int(fields[1]), fields[2]))
        descendants = {backend.pid}
        while True:
            expanded = descendants | {pid for pid, parent, _ in processes if parent in descendants}
            if expanded == descendants:
                break
            descendants = expanded
        build_children = [name for pid, _, name in processes if pid in descendants and pid != backend.pid]
        if any('node' in name.rsplit('/', 1)[-1] for name in build_children):
            raise RuntimeError('A Node process remained below the Java build worker after acceptance.')
        (self.directory / 'runtime-report.json').write_text(json.dumps({
            'backendOrigin': backend_origin, 'webOrigin': web_origin,
            'processes': ['java', 'caddy'] if getattr(self, 'caddy', False) else ['java', 'vite'],
            'blogNodeProcess': False,
            'javaChildrenAfterAcceptance': build_children,
            'database': 'dedicated ephemeral blog_test', 'jar': 'frozen for this run',
        }, indent=2) + '\n')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--client-root', type=Path, default=ROOT.parent)
    parser.add_argument('--jar', type=Path, help='Use an explicitly frozen, isolated build artifact.')
    parser.add_argument('--caddy', action='store_true',
                        help="Stop this run's Vite and verify the same URLs through real Caddy and Java.")
    args = parser.parse_args()
    signal.signal(signal.SIGTERM, stop)
    run_id = secrets.token_hex(6)
    directory = ROOT / '.local/blog-tests' / run_id
    directory.mkdir(parents=True, mode=0o700)
    runtime = BlogRuntime(directory, args.client_root.resolve(), run_id)
    runtime.caddy = args.caddy
    if args.jar:
        runtime.jar = args.jar.resolve()
    try:
        runtime.exercise()
        print(f'Java blog acceptance passed. Evidence: {directory}')
        return 0
    except (OSError, RuntimeError, subprocess.SubprocessError) as error:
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
