"""Public commands stay runnable while internal Agent scenarios share one package."""
import importlib
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[2]


class AcceptanceLayoutTest(unittest.TestCase):
    def test_agent_scenarios_are_importable_from_the_categorized_package(self):
        for name in ('artifacts', 'execution', 'experience', 'history', 'model_settings',
                     'mysql', 'rich_content', 'sandbox', 'semantics', 'service_settings', 'streaming'):
            with self.subTest(name=name):
                try:
                    module = importlib.import_module('scripts.acceptance.agent.' + name)
                except ModuleNotFoundError as missing:
                    self.fail('Missing categorized scenario module: ' + str(missing))
                self.assertTrue(callable(module.exercise))

    def test_public_help_runs_from_outside_the_checkout_without_loader_environment(self):
        commands = ('test_agent.py', 'test_agent_sandbox.py', 'test_client.py', 'test_blog.py',
                    'test_tavily.py', 'test_rich_content.py', 'agent_performance_acceptance.py')
        environment = {name: value for name, value in os.environ.items()
                       if name in {'PATH', 'HOME', 'JAVA_HOME', 'LANG', 'LC_ALL', 'TMPDIR'}}
        with tempfile.TemporaryDirectory() as outside:
            for command in commands:
                with self.subTest(command=command):
                    result = subprocess.run([sys.executable, str(ROOT / 'scripts' / command), '--help'],
                                            cwd=outside, env=environment, capture_output=True, text=True, timeout=15)
                    self.assertEqual(result.returncode, 0, result.stderr)
                    self.assertIn('usage:', result.stdout)

    def test_schema_baseline_can_use_the_existing_isolated_database_command(self):
        with tempfile.TemporaryDirectory() as outside:
            result = subprocess.run([sys.executable, str(ROOT / 'scripts/test_rich_content.py'),
                                     '--test-class', 'SchemaBaselineAcceptanceIT', '--help'],
                                    cwd=outside, capture_output=True, text=True, timeout=15)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn('SchemaBaselineAcceptanceIT', result.stdout)
