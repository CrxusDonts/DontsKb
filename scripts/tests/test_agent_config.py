import importlib.util
from pathlib import Path
import tempfile
import unittest


SCRIPT = Path(__file__).resolve().parents[1] / 'agent_config.py'


class AgentConfigTest(unittest.TestCase):
    def load(self):
        spec = importlib.util.spec_from_file_location('agent_config', SCRIPT)
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        return module

    def test_diagrams_and_code_use_only_the_unified_template_selection(self):
        with tempfile.TemporaryDirectory() as directory:
            root=Path(directory);(root/'.local').mkdir()
            (root/'.local/e2b-sandbox.json').write_text('{"templateId":"shared-template"}')
            archived=root/'.local/e2b-renderer.json'
            archived.write_text('{"templateId":"retired-renderer"}')
            values=self.load().load_agent_config(root,{})
            self.assertEqual(values['BACKEND_AGENT_SANDBOX_TEMPLATE_ID'],'shared-template')
            self.assertNotIn('BACKEND_AGENT_ARTIFACT_E2B_TEMPLATE_ID',values)
            self.assertEqual(archived.read_text(),'{"templateId":"retired-renderer"}')

    def test_optional_config_maps_e2b_alias_and_preserves_file_and_explicit_environment(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            config = root / 'agent-model.env'
            original = 'E2B_SANDBOX_API_KEY="test-only"\nBACKEND_DATABASE_URL=forbidden\n'
            config.write_text(original)
            module = self.load()
            values = module.load_agent_config(root, {})
            self.assertEqual(values['BACKEND_AGENT_SANDBOX_E2B_API_KEY'], 'test-only')
            self.assertNotIn('BACKEND_DATABASE_URL', values)
            explicit = module.load_agent_config(root, {'BACKEND_AGENT_SANDBOX_E2B_API_KEY': 'explicit-only'})
            self.assertEqual(explicit['BACKEND_AGENT_SANDBOX_E2B_API_KEY'], 'explicit-only')
            self.assertEqual(config.read_text(), original)

    def test_absent_optional_file_does_not_enable_agent_and_symlink_is_rejected(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            module = self.load()
            self.assertEqual(module.load_agent_config(root, {}), {})
            (root / 'other').write_text('E2B_SANDBOX_API_KEY=test-only')
            (root / 'agent-model.env').symlink_to(root / 'other')
            with self.assertRaises(RuntimeError):
                module.load_agent_config(root, {})

    def test_environment_alias_overrides_file_but_explicit_primary_stays_first(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / 'agent-model.env').write_text('BACKEND_AGENT_SANDBOX_E2B_API_KEY=file-primary\nE2B_SANDBOX_API_KEY=file-alias\n')
            module = self.load()
            source = {'E2B_SANDBOX_API_KEY': 'environment-alias'}
            self.assertEqual(module.load_agent_config(root, source)['BACKEND_AGENT_SANDBOX_E2B_API_KEY'], 'environment-alias')
            source['BACKEND_AGENT_SANDBOX_E2B_API_KEY'] = 'environment-primary'
            self.assertEqual(module.load_agent_config(root, source)['BACKEND_AGENT_SANDBOX_E2B_API_KEY'], 'environment-primary')

    def test_explicit_private_file_uses_exact_path_and_never_an_adjacent_name(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / 'agent-model.env').write_text('E2B_SANDBOX_API_KEY=wrong-file\n')
            selected = root / 'selected.env'
            original = 'E2B_SANDBOX_API_KEY=selected-fixture\n'
            selected.write_text(original)
            values = self.load().read_agent_file(selected)
            self.assertEqual(values['E2B_SANDBOX_API_KEY'], 'selected-fixture')
            self.assertEqual(selected.read_text(), original)
            with self.assertRaises(FileNotFoundError):
                self.load().read_agent_file(root / 'absent.env')
