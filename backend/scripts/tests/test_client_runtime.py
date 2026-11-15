import importlib.util
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch, Mock


SPEC = importlib.util.spec_from_file_location('client_runtime', Path(__file__).resolve().parents[1] / 'test_client.py')
RUNTIME = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(RUNTIME)


class ClientRuntimeIsolationTest(unittest.TestCase):
    def test_child_environment_drops_existing_application_connections_and_loader_options(self):
        inherited = {'PATH': '/bin', 'HOME': '/tmp/home', 'JAVA_HOME': '/jdk',
                     'BACKEND_DATABASE_URL': 'daily-database', 'DATABASE_URL': 'production',
                     'SPRING_CONFIG_LOCATION': 'daily.yaml', 'NODE_OPTIONS': '--require=foreign.js',
                     'JAVA_TOOL_OPTIONS': '-Dspring.profiles.active=production',
                     'BLOG_API_ORIGIN': 'https://production', 'AWS_SECRET_ACCESS_KEY': 'secret'}
        environment = RUNTIME.child_environment(inherited)
        self.assertEqual(environment, {'PATH': '/bin', 'HOME': '/tmp/home', 'JAVA_HOME': '/jdk'})

    def test_runtime_files_are_private_and_preexisting_files_are_not_overwritten(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / 'postgres.env'
            RUNTIME.write_private(path, 'POSTGRES_PASSWORD=test-secret\n')
            self.assertEqual(path.stat().st_mode & 0o777, 0o600)
            with self.assertRaises(FileExistsError):
                RUNTIME.write_private(path, 'replacement')
            self.assertEqual(path.read_text(), 'POSTGRES_PASSWORD=test-secret\n')

    def test_acceptance_runs_java_and_web_with_separate_static_builds(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / 'backend-app/target').mkdir(parents=True)
            (root / 'backend-app/target/donts-backend.jar').write_bytes(b'jar-fixture')
            (root / 'apps/web/scripts').mkdir(parents=True)
            (root / 'apps/web/scripts/client-acceptance.mjs').touch()
            evidence = root / 'evidence'
            evidence.mkdir()
            runtime = RUNTIME.ClientRuntime(evidence, root, 'self-contained')
            runtime.start_container = Mock(side_effect=[('pg', 15432), ('redis', 16379), ('s3', 18333)])
            runtime.wait_http = Mock()
            runtime.run = Mock()
            runtime.launch = Mock(return_value=Mock())
            with patch.object(RUNTIME, 'ROOT', root), \
                    patch.object(RUNTIME, 'free_port', side_effect=[18080, 15173, 14321]), \
                    patch.object(RUNTIME.subprocess, 'run', return_value=Mock(returncode=0)):
                runtime.exercise()
            launches = runtime.launch.call_args_list
            self.assertEqual([call.args[3] for call in launches], ['java', 'web'])
            commands = [call.args[0] for call in runtime.run.call_args_list] + [call.args[0] for call in launches]
            self.assertFalse(any('dist/server/entry.mjs' in str(command) for command in commands))
            for call in launches:
                self.assertNotIn('DONTS_BLOG_ORIGIN', call.args[1])
                self.assertNotIn('BLOG_API_ORIGIN', call.args[1])

    def test_cleanup_refuses_a_container_whose_owner_label_has_changed(self):
        with tempfile.TemporaryDirectory() as directory:
            stack = RUNTIME.ClientRuntime(Path(directory), Path(directory), 'test-run')
            stack.containers.append('only-created-container')
            with patch.object(stack, 'capture', return_value='someone-else'), \
                    patch.object(RUNTIME.subprocess, 'run') as run:
                stack.close()
                self.assertFalse(any(call.args[0][:3] == ['docker', 'rm', '-f'] for call in run.call_args_list))


if __name__ == '__main__':
    unittest.main()
