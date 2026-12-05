import importlib.util
from pathlib import Path
import tempfile
import unittest


SCRIPT = Path(__file__).resolve().parents[1] / 'agent_config.py'
RETIRED = {
    'BACKEND_AGENT_MODEL_MASTER_KEY':'retired-master',
    'BACKEND_AGENT_BASE_URL':'retired-model',
    'BACKEND_AGENT_API_KEY':'retired-key',
    'BACKEND_AGENT_MODEL_NAME':'retired-model',
    'BACKEND_AGENT_REASONING_SUMMARY':'true',
    'BACKEND_AGENT_COMPLETION_REASONING_EFFORT':'low',
    'BACKEND_AGENT_TAVILY_ENABLED': 'true',
    'BACKEND_AGENT_TAVILY_API_KEY': 'retired-tavily',
    'BACKEND_AGENT_SANDBOX_ENABLED': 'true',
    'BACKEND_AGENT_SANDBOX_E2B_API_KEY': 'retired-e2b',
    'BACKEND_AGENT_SANDBOX_TEMPLATE_ID': 'retired-template',
    'BACKEND_AGENT_ARTIFACT_E2B_TEMPLATE_ID': 'retired-renderer',
    'E2B_SANDBOX_API_KEY': 'retired-alias',
    'TAVILY_API_KEY': 'retired-alias',
}
TEST_VALUES = {'TEST_E2B_API_KEY': 'test-e2b', 'TEST_E2B_TEMPLATE_ID': 'test-template',
               'TEST_TAVILY_API_KEY': 'test-tavily', 'TEST_MODEL_API_KEY': 'test-model'}


class AgentConfigTest(unittest.TestCase):
    def load(self):
        spec = importlib.util.spec_from_file_location('agent_config', SCRIPT)
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        return module

    def test_retired_provider_values_are_not_loaded_from_file_or_environment(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            original = ''.join(f'{key}={value}\n' for key, value in {**RETIRED, **TEST_VALUES}.items())
            config = root / 'agent-model.env'
            config.write_text(original)
            self.assertEqual(self.load().load_agent_config(root, RETIRED), {})
            self.assertEqual(config.read_text(), original)

    def test_template_metadata_is_never_read_but_state_master_key_remains_private_infra(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / '.local').mkdir()
            for name in ('e2b-sandbox.json', 'e2b-renderer.json'):
                (root / '.local' / name).write_text('not-valid-json-and-must-not-be-read')
            master = root / '.local/e2b-sandbox-state.key'
            master.write_text('state-master-only\n')
            values = self.load().load_agent_config(root, {})
            self.assertEqual(values, {'BACKEND_AGENT_SANDBOX_STATE_MASTER_KEY': 'state-master-only'})
            self.assertEqual(master.read_text(), 'state-master-only\n')

    def test_private_configuration_preserves_master_keys_and_explicit_environment_priority(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            config = root / 'agent-model.env'
            config.write_text('BACKEND_AGENT_CREDENTIAL_MASTER_KEY=file-master\nBACKEND_DATABASE_URL=forbidden\n')
            values = self.load().load_agent_config(root, {'BACKEND_AGENT_CREDENTIAL_MASTER_KEY': 'explicit-master',
                                                        'BACKEND_AGENT_SANDBOX_STATE_MASTER_KEY': 'state-master'})
            self.assertEqual(values, {'BACKEND_AGENT_CREDENTIAL_MASTER_KEY': 'explicit-master',
                                      'BACKEND_AGENT_SANDBOX_STATE_MASTER_KEY': 'state-master'})

    def test_absent_optional_file_and_symlink_rejection(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            module = self.load()
            self.assertEqual(module.load_agent_config(root, {}), {})
            (root / 'other').write_text('TEST_E2B_API_KEY=test-only')
            (root / 'agent-model.env').symlink_to(root / 'other')
            with self.assertRaises(RuntimeError):
                module.load_agent_config(root, {})

    def test_explicit_test_file_retains_test_inputs_without_provider_aliases_or_database(self):
        with tempfile.TemporaryDirectory() as directory:
            selected = Path(directory) / 'selected.env'
            values = {**RETIRED, **TEST_VALUES, 'BACKEND_DATABASE_URL': 'forbidden', 'TEST_DATABASE_URL': 'forbidden'}
            original = ''.join(f'{key}={value}\n' for key, value in values.items())
            selected.write_text(original)
            self.assertEqual(self.load().read_agent_file(selected), TEST_VALUES)
            self.assertEqual(selected.read_text(), original)
            self.assertEqual(self.load().read_e2b_key(selected), 'test-e2b')
            with self.assertRaises(FileNotFoundError):
                self.load().read_agent_file(Path(directory) / 'absent.env')

    def test_state_master_key_symlink_is_rejected(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / '.local').mkdir()
            (root / 'master').write_text('private')
            (root / '.local/e2b-sandbox-state.key').symlink_to(root / 'master')
            with self.assertRaises(RuntimeError):
                self.load().load_agent_config(root, {})

    def test_langfuse_settings_load_from_file_and_environment(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            config = root / 'agent-model.env'
            config.write_text(
                'LANGFUSE_BASE_URL=https://cloud.langfuse.com\n'
                'LANGFUSE_PUBLIC_KEY=pk-lf-file\n'
                'LANGFUSE_SECRET_KEY=sk-lf-file\n'
                'LANGFUSE_TRACING_ENVIRONMENT=local\n'
            )
            values = self.load().load_agent_config(
                root,
                {
                    'LANGFUSE_PUBLIC_KEY': 'pk-lf-env',
                    'BACKEND_AGENT_LANGFUSE_ENABLED': 'true',
                },
            )
            self.assertEqual(
                values,
                {
                    'LANGFUSE_BASE_URL': 'https://cloud.langfuse.com',
                    'LANGFUSE_PUBLIC_KEY': 'pk-lf-env',
                    'LANGFUSE_SECRET_KEY': 'sk-lf-file',
                    'LANGFUSE_TRACING_ENVIRONMENT': 'local',
                    'BACKEND_AGENT_LANGFUSE_ENABLED': 'true',
                },
            )
