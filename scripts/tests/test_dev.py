import importlib.util
import contextlib
import io
from pathlib import Path
import stat
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch


sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
SPEC = importlib.util.spec_from_file_location('dev', Path(__file__).resolve().parents[1] / 'dev.py')
DEV = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(DEV)


class DevelopmentConfigTest(unittest.TestCase):
    def test_repeated_setup_preserves_database_credentials_and_project_ownership(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            original = DEV.load_config(root, create=True)
            repeated = DEV.load_config(root, create=True)
            self.assertEqual(original, repeated)
            self.assertTrue(original['BACKEND_COMPOSE_PROJECT'].startswith('donts-backend-dev-'))
            self.assertGreaterEqual(len(original['BACKEND_DATABASE_PASSWORD']), 32)
            self.assertEqual(stat.S_IMODE((root / '.local/development.env').stat().st_mode), 0o600)

    def test_object_storage_config_is_private_and_preserved_without_rewriting_database_config(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            first = DEV.load_config(root, create=True)
            primary = root / '.local/development.env'
            original_bytes = primary.read_bytes()
            storage = root / '.local/assets.env'
            self.assertEqual(first['BACKEND_ASSET_ENABLED'], 'true')
            self.assertGreaterEqual(len(first['BACKEND_ASSET_SECRET_KEY']), 32)
            self.assertEqual(stat.S_IMODE(storage.stat().st_mode), 0o600)
            self.assertEqual(DEV.load_config(root, create=True), first)
            storage.unlink()
            upgraded = DEV.load_config(root, create=True)
            self.assertEqual(primary.read_bytes(), original_bytes)
            self.assertEqual(upgraded['BACKEND_DATABASE_PASSWORD'], first['BACKEND_DATABASE_PASSWORD'])
            self.assertNotEqual(upgraded['BACKEND_ASSET_SECRET_KEY'], first['BACKEND_ASSET_SECRET_KEY'])

    def test_running_without_setup_does_not_invent_or_connect_to_default_database(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            with self.assertRaises(RuntimeError):
                DEV.load_config(root)
            self.assertFalse((root / '.local/development.env').exists())

    def test_existing_invalid_config_is_rejected_without_overwriting_it(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            path = root / '.local/development.env'
            path.parent.mkdir()
            path.write_text('BACKEND_DATABASE_PASSWORD=existing-value\n')
            with self.assertRaises(RuntimeError):
                DEV.load_config(root, create=True)
            self.assertEqual(path.read_text(), 'BACKEND_DATABASE_PASSWORD=existing-value\n')


class DevelopmentCommandTest(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.root = Path(self.directory.name)
        self.config = DEV.load_config(self.root, create=True)
        jar = self.root / 'backend-app/target/donts-backend.jar'
        jar.parent.mkdir(parents=True)
        jar.touch()
        root_patch = patch.object(DEV, 'ROOT', self.root)
        root_patch.start()
        self.addCleanup(root_patch.stop)

    def test_initialize_user_passes_password_only_in_child_environment(self):
        password = 'unit-test-only-password'
        with patch.object(DEV.sys, 'argv', ['dev.py', 'init-user', 'test-owner']), \
                patch.object(DEV.getpass, 'getpass', side_effect=[password, password]), \
                patch.object(DEV.subprocess, 'run') as run:
            self.assertEqual(DEV.main(), 0)
        command = run.call_args.args[0]
        self.assertNotIn(password, ' '.join(command))
        self.assertEqual(command[-1], '--backend.initialize-user=test-owner')
        environment = run.call_args.kwargs['env']
        self.assertEqual(environment['BACKEND_INITIAL_PASSWORD'], password)
        self.assertEqual(environment['BACKEND_DATABASE_PASSWORD'], self.config['BACKEND_DATABASE_PASSWORD'])
        self.assertEqual(environment['BACKEND_REDIS_PASSWORD'], self.config['BACKEND_REDIS_PASSWORD'])

    def test_initialize_user_does_not_load_optional_agent_runtime_credentials(self):
        (self.root / 'agent-model.env').write_text('BACKEND_AGENT_ENABLED=true\nE2B_SANDBOX_API_KEY=test-only\n')
        with patch.dict(DEV.os.environ, {'PATH': '/bin'}, clear=True), \
                patch.object(DEV.sys, 'argv', ['dev.py', 'init-user', 'test-owner']), \
                patch.object(DEV.getpass, 'getpass', return_value='unit-test-only-password'), \
                patch.object(DEV.subprocess, 'run') as run:
            self.assertEqual(DEV.main(), 0)
        self.assertNotIn('BACKEND_AGENT_SANDBOX_E2B_API_KEY', run.call_args.kwargs['env'])
        self.assertNotIn('BACKEND_AGENT_ENABLED', run.call_args.kwargs['env'])

    def test_java_start_drops_retired_provider_variables_and_all_test_inputs(self):
        supplied = {
            'BACKEND_AGENT_TAVILY_ENABLED': 'true', 'BACKEND_AGENT_TAVILY_API_KEY': 'retired',
            'BACKEND_AGENT_SANDBOX_ENABLED': 'true', 'BACKEND_AGENT_SANDBOX_E2B_API_KEY': 'retired',
            'BACKEND_AGENT_SANDBOX_TEMPLATE_ID': 'retired', 'BACKEND_AGENT_ARTIFACT_E2B_TEMPLATE_ID': 'retired',
            'E2B_SANDBOX_API_KEY': 'retired', 'TAVILY_API_KEY': 'retired',
            'TEST_E2B_API_KEY': 'test-only', 'TEST_E2B_TEMPLATE_ID': 'test-only',
            'TEST_TAVILY_API_KEY': 'test-only', 'TEST_MODEL_API_KEY': 'test-only',
        }
        for action in ('run', 'init-user'):
            with self.subTest(action=action), patch.dict(DEV.os.environ, supplied), \
                    patch.object(DEV.sys, 'argv', ['dev.py', action, 'test-owner']), \
                    patch.object(DEV.getpass, 'getpass', return_value='unit-test-only-password'), \
                    patch.object(DEV.subprocess, 'run') as run:
                self.assertEqual(DEV.main(), 0)
            environment = run.call_args.kwargs['env']
            for key in supplied:
                self.assertFalse(key in environment, key)

    def test_password_mismatch_prevents_starting_the_application(self):
        output = io.StringIO()
        with patch.object(DEV.sys, 'argv', ['dev.py', 'init-user', 'test-owner']), \
                patch.object(DEV.getpass, 'getpass', side_effect=['first-secret', 'second-secret']), \
                patch.object(DEV.subprocess, 'run') as run, contextlib.redirect_stderr(output):
            self.assertEqual(DEV.main(), 1)
        run.assert_not_called()
        self.assertIn('Passwords do not match', output.getvalue())
        self.assertNotIn('first-secret', output.getvalue())
        self.assertNotIn('second-secret', output.getvalue())

    def test_java_commands_ignore_inherited_spring_and_jvm_overrides(self):
        overrides = {
            'SPRING_DATASOURCE_URL': 'jdbc:postgresql://unrelated.invalid/shared',
            'SPRING_APPLICATION_JSON': '{"server":{"port":9999}}',
            'JAVA_TOOL_OPTIONS': '-Dspring.profiles.active=unrelated',
            'JDK_JAVA_OPTIONS': '-Dspring.config.location=unrelated.yaml',
            '_JAVA_OPTIONS': '-Dspring.datasource.username=unrelated',
            'SERVER_PORT': '0',
        }
        for action in ('run', 'init-user'):
            with self.subTest(action=action), \
                    patch.dict(DEV.os.environ, overrides), \
                    patch.object(DEV.sys, 'argv', ['dev.py', action, 'test-owner']), \
                    patch.object(DEV.getpass, 'getpass', return_value='unit-test-only-password'), \
                    patch.object(DEV.subprocess, 'run') as run:
                self.assertEqual(DEV.main(), 0)
            environment = run.call_args.kwargs['env']
            for key in overrides:
                if key != 'SERVER_PORT':
                    self.assertNotIn(key, environment, f'Inherited override must be removed: {key}')
            self.assertEqual(environment['SERVER_PORT'], '0')
            self.assertEqual(environment['BACKEND_DATABASE_URL'], self.config['BACKEND_DATABASE_URL'])
            self.assertIn('--spring.config.location=classpath:/application.yaml', run.call_args.args[0])

    def test_down_uses_checkout_project_and_preserves_volumes(self):
        with patch.object(DEV.sys, 'argv', ['dev.py', 'down']), \
                patch.object(DEV.subprocess, 'run') as run:
            self.assertEqual(DEV.main(), 0)
        command = run.call_args.args[0]
        self.assertEqual(command[command.index('--project-name') + 1], self.config['BACKEND_COMPOSE_PROJECT'])
        self.assertEqual(command[-1], 'down')
        self.assertNotIn('--volumes', command)
        self.assertNotIn('-v', command)

    def test_process_failure_does_not_echo_credentials(self):
        output = io.StringIO()
        failure = subprocess.CalledProcessError(7, ['failed-command', 'private-value'])
        with patch.object(DEV.sys, 'argv', ['dev.py', 'run']), \
                patch.object(DEV.subprocess, 'run', side_effect=failure), \
                contextlib.redirect_stderr(output):
            self.assertEqual(DEV.main(), 1)
        self.assertEqual(output.getvalue(), 'Command failed with exit code 7.\n')


if __name__ == '__main__':
    unittest.main()
