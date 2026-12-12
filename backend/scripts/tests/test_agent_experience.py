import importlib.util
from pathlib import Path
from types import SimpleNamespace
import tempfile
import unittest


class ExperienceAcceptanceTest(unittest.TestCase):
    def module(self):
        path = Path(__file__).resolve().parents[1] / 'acceptance/agent/experience.py'
        spec = importlib.util.spec_from_file_location('scripts.acceptance.agent.experience', path)
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        return module

    def test_experience_does_not_allow_omitting_database_or_browser(self):
        for skip in ('skip_jdbc', 'skip_browser'):
            args = SimpleNamespace(skip_jdbc=skip == 'skip_jdbc', skip_browser=skip == 'skip_browser')
            with self.assertRaises(RuntimeError):
                self.module().exercise(args, lambda *_: self.fail('must reject before resources'), Path('/unused'))

    def test_scenarios_share_verified_jar_and_close_only_their_runtime(self):
        calls = []
        class Runtime:
            def __init__(self, directory, client, run_id):
                self.directory = directory
                assert self.directory.is_dir(), 'Each real runtime needs its private directory before opening logs'
            def exercise_agent(self, jdbc, browser):
                calls.append((self.scenario, jdbc, browser, getattr(self, 'frozen_source', None)))
                (self.directory / 'donts-backend.jar').write_bytes(b'verified-test-jar')
            def close(self):
                calls.append('closed')
        with tempfile.TemporaryDirectory() as tmp:
            args = SimpleNamespace(skip_jdbc=False, skip_browser=False, client_root=Path(tmp),
                                   skip_format_check=False, api_style='responses')
            self.module().exercise(args, Runtime, Path(tmp))
            runs = [call for call in calls if call != 'closed']
            self.assertEqual([call[0] for call in runs], ['delivery', 'queue', 'conversation', 'model-settings'])
            self.assertEqual([call[1] for call in runs], [True, False, False, False])
            self.assertTrue(all(call[2] for call in runs))
            self.assertEqual(calls.count('closed'), 4)
            self.assertEqual({run[3] for run in runs[1:]}, {runs[1][3]})
            self.assertEqual(runs[1][3].read_bytes(), b'verified-test-jar')
