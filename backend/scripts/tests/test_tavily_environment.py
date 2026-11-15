import importlib.util
from pathlib import Path
import tempfile
import unittest


class TavilyLiveEnvironmentTest(unittest.TestCase):
    def module(self):
        path = Path(__file__).resolve().parents[1] / 'test_tavily.py'
        spec = importlib.util.spec_from_file_location('tavily_test_entrypoint', path)
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        return module

    def test_only_explicit_test_key_is_used_without_shell_evaluation(self):
        module = self.module()
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / 'private.env'
            path.write_text("TEST_TAVILY_API_KEY='test-only'\nBACKEND_DATABASE_URL=daily\n")
            env = module.live_environment(path)
            self.assertEqual(env['TEST_TAVILY_API_KEY'], 'test-only')
            self.assertEqual(env['TAVILY_LIVE'], 'true')
            self.assertNotIn('BACKEND_DATABASE_URL', env)
            self.assertNotIn('BACKEND_AGENT_TAVILY_API_KEY', env)
            path.write_text('BACKEND_AGENT_TAVILY_API_KEY=retired\nTAVILY_API_KEY=retired\n')
            with self.assertRaises(RuntimeError):
                module.live_environment(path)
