"""Launcher regressions use owned files and simulated external processes, never Java or Docker."""

import contextlib
import importlib.util
import io
from pathlib import Path
import signal
import subprocess
import sys
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, patch
from urllib.error import HTTPError, URLError


SCRIPTS = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(SCRIPTS))


def load_script(name):
    spec = importlib.util.spec_from_file_location(name, SCRIPTS / f'{name}.py')
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


DEV = load_script('dev')
with patch.dict(sys.modules, {'dev': DEV}):
    WORKSPACE = load_script('workspace')
SMOKE = load_script('smoke_jar')


class WorkspaceLauncherTest(unittest.TestCase):
    def test_preparation_freezes_jar_and_limits_credentials_to_backend(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            config = DEV.load_config(root, create=True)
            (root / 'agent-model.env').write_text('E2B_SANDBOX_API_KEY=retired-e2b\nTEST_E2B_API_KEY=test-only\nBACKEND_AGENT_SANDBOX_STATE_MASTER_KEY=state-master\n')
            source = root / 'backend-app/target/donts-backend.jar'
            source.parent.mkdir(parents=True)
            source.write_bytes(b'owned-jar')
            client = root / 'client'
            (client / 'apps/web').mkdir(parents=True)
            (client / 'apps/web/vite.config.ts').touch()
            jar = root / 'frozen.jar'
            arguments = SimpleNamespace(client_root=client, backend_port=8080, web_port=5173)
            inherited = {'PATH': '/bin', 'JAVA_HOME': '/test-jdk',
                         'BACKEND_DATABASE_URL': 'foreign-database', 'NODE_OPTIONS': 'foreign-loader',
                         'SPRING_APPLICATION_JSON': 'foreign-config', 'JAVA_TOOL_OPTIONS': 'foreign-options'}
            with patch.object(WORKSPACE, 'ROOT', root), patch.dict(WORKSPACE.os.environ, inherited, clear=True), \
                    patch.object(WORKSPACE.socket, 'socket'):
                commands, web_origin, backend_origin = WORKSPACE.prepare_commands(arguments, jar)
            self.assertEqual(jar.read_bytes(), b'owned-jar')
            self.assertEqual(jar.stat().st_mode & 0o777, 0o600)
            self.assertEqual(web_origin, 'http://localhost:5173')
            self.assertEqual(backend_origin, 'http://127.0.0.1:8080')
            self.assertEqual([item[0] for item in commands], ['java', 'web'])
            backend = commands[0]
            self.assertEqual(backend[3]['BACKEND_DATABASE_URL'], config['BACKEND_DATABASE_URL'])
            self.assertIn('--spring.config.location=classpath:/application.yaml', backend[1])
            self.assertNotIn('BACKEND_BLOG_STATIC_ROOT', backend[3])
            self.assertNotIn('BLOG_STATIC_ROOT', commands[-1][3])
            for name, command, _, environment, _ in commands:
                self.assertNotIn(config['BACKEND_DATABASE_PASSWORD'], ' '.join(command))
                for key in ('NODE_OPTIONS', 'SPRING_APPLICATION_JSON', 'JAVA_TOOL_OPTIONS'):
                    self.assertNotIn(key, environment)
                if name != 'java':
                    self.assertNotIn('BACKEND_AGENT_SANDBOX_E2B_API_KEY', environment)
                    self.assertNotIn('BACKEND_DATABASE_PASSWORD', environment)
                    self.assertNotIn('BACKEND_DATABASE_URL', environment)
                else:
                    self.assertNotIn('BACKEND_AGENT_SANDBOX_E2B_API_KEY', environment)
                    self.assertEqual(environment['BACKEND_AGENT_SANDBOX_STATE_MASTER_KEY'], 'state-master')
                self.assertNotIn('TEST_E2B_API_KEY', environment)
                self.assertNotIn('E2B_SANDBOX_API_KEY', environment)

    def test_readiness_distinguishes_finished_build_from_running_service_and_retries(self):
        build = Mock()
        build.poll.return_value = 0
        self.assertFalse(WORKSPACE.wait_ready(build, 'build', None, Path('/owned')))
        service = Mock()
        service.poll.return_value = None
        response = Mock()
        response.__enter__ = Mock(return_value=SimpleNamespace(status=200))
        response.__exit__ = Mock(return_value=False)
        with patch.object(WORKSPACE.urllib.request, 'urlopen', side_effect=[URLError('not ready'), response]), \
                patch.object(WORKSPACE.time, 'sleep'):
            self.assertTrue(WORKSPACE.wait_ready(service, 'web', 'http://127.0.0.1:1234', Path('/owned')))
        build.poll.return_value = 7
        with self.assertRaisesRegex(RuntimeError, 'build exited \\(7\\)'):
            WORKSPACE.wait_ready(build, 'build', None, Path('/owned'))

    def test_cleanup_signals_owned_process_groups_in_reverse_order_and_escalates(self):
        first = Mock(pid=10001)
        first.poll.return_value = None
        first.wait.side_effect = [subprocess.TimeoutExpired('owned', 10), 0]
        second = Mock(pid=10002)
        second.poll.return_value = None
        exited = Mock(pid=10003)
        exited.poll.return_value = 0
        with patch.object(WORKSPACE.os, 'killpg') as killpg:
            WORKSPACE.stop_processes([first, second, exited])
        self.assertEqual([call.args for call in killpg.call_args_list], [
            (10002, signal.SIGTERM), (10001, signal.SIGTERM), (10001, signal.SIGKILL),
        ])
        exited.wait.assert_not_called()


class SmokeLauncherTest(unittest.TestCase):
    def test_smoke_reports_success_only_after_contract_checks_and_stops_its_process(self):
        self.run_smoke(ready=True)

    def test_readiness_timeout_is_failure_and_still_stops_its_process(self):
        self.run_smoke(ready=False)

    def run_smoke(self, ready):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            jar = root / 'backend-app/target/donts-backend.jar'
            jar.parent.mkdir(parents=True)
            jar.touch()
            process = Mock()
            process.poll.return_value = None
            process.wait.side_effect = [subprocess.TimeoutExpired('owned', 5), 0]
            launches = []
            requests = []

            def launch(command, **kwargs):
                launches.append(command)
                kwargs['stdout'].write('Tomcat started on port 32123\n')
                kwargs['stdout'].flush()
                return process

            def request(url, **_kwargs):
                requests.append(url)
                if url.endswith('/env'):
                    raise HTTPError(url, 404, 'not found', None, None)
                response = io.BytesIO(b'{"status":"UP"}')
                response.status = 200
                return response

            environment = {'JAVA_HOME': '/test-jdk', 'BACKEND_DATABASE_URL': 'dedicated-test',
                           'BACKEND_DATABASE_USER': 'test-owner', 'BACKEND_DATABASE_PASSWORD': 'test-secret'}
            clock = [0, 0] if ready else [0, 61]
            with patch.object(SMOKE, '__file__', str(root / 'scripts/smoke_jar.py')), \
                    patch.dict(SMOKE.os.environ, environment, clear=True), \
                    patch.object(SMOKE.subprocess, 'Popen', side_effect=launch), \
                    patch.object(SMOKE, 'urlopen', side_effect=request), \
                    patch.object(SMOKE.time, 'monotonic', side_effect=clock), \
                    contextlib.redirect_stdout(io.StringIO()) as output, \
                    contextlib.redirect_stderr(io.StringIO()) as errors:
                result = SMOKE.main()
            self.assertEqual(result, 0 if ready else 1)
            self.assertIn('--server.port=0', launches[0])
            self.assertNotIn('test-secret', ' '.join(launches[0]))
            process.terminate.assert_called_once()
            process.kill.assert_called_once()
            if ready:
                self.assertEqual(requests, [f'http://127.0.0.1:32123{path}' for path in
                                           ('/health/ready', '/health/liveness', '/env')])
                self.assertIn('JAR smoke passed', output.getvalue())
            else:
                self.assertEqual(requests, [])
                self.assertNotIn('JAR smoke passed', output.getvalue())
                self.assertIn('Readiness did not become UP', errors.getvalue())


if __name__ == '__main__':
    unittest.main()
