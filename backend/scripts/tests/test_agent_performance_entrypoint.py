from contextlib import redirect_stderr
import io
import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import test_agent


class AgentEntrypointTest(unittest.TestCase):
    def test_retired_scenarios_are_rejected_before_initializing_services(self):
        for scenario in ('all', 'history', 'agent', 'artifacts', 'rich-content'):
            with self.subTest(scenario=scenario), redirect_stderr(io.StringIO()) as error, \
                 patch.object(sys, 'argv', ['test_agent.py', '--scenario', scenario]), \
                 patch.object(test_agent, 'AgentRuntime') as runtime, \
                 patch.object(test_agent.secrets, 'token_hex', side_effect=AssertionError('unexpected run')):
                with self.assertRaises(SystemExit) as failure:
                    test_agent.main()
                self.assertEqual(failure.exception.code, 2)
                self.assertIn('invalid choice', error.getvalue())
                runtime.assert_not_called()

    def test_default_runs_the_experience_suite(self):
        with tempfile.TemporaryDirectory() as temporary, patch.object(sys, 'argv', ['test_agent.py']), \
             patch.object(test_agent, 'ROOT', Path(temporary)), patch.object(test_agent, 'AgentRuntime') as runtime, \
             patch('scripts.acceptance.agent.experience.exercise') as suite:
            self.assertEqual(test_agent.main(), 0)
            suite.assert_called_once()
            self.assertEqual(suite.call_args.args[0].scenario, 'experience')
            runtime.return_value.exercise_agent.assert_not_called()

    def test_routes_performance_to_isolated_runner_and_returns_exit_code(self):
        arguments = ['test_agent.py', '--scenario', 'performance']
        with patch.object(sys, 'argv', arguments), \
             patch.dict(os.environ, {'PATH': '/bin', 'TEST_DATABASE_URL': 'daily-secret',
                                     'TEST_MODEL_API_KEY': 'secret'}, clear=True), \
             patch.object(test_agent, 'AgentRuntime') as runtime, \
             patch.object(test_agent.secrets, 'token_hex', return_value='deadbeef'), \
             patch.object(test_agent.subprocess, 'run') as run:
            run.return_value.returncode = 7
            self.assertEqual(test_agent.main(), 7)
        runtime.assert_not_called()
        command = run.call_args.args[0]
        self.assertEqual(command[:2], [sys.executable, str(test_agent.ROOT / 'scripts/agent_performance_acceptance.py')])
        self.assertEqual(command[2:], ['--output', str(test_agent.ROOT / '.local/agent-tests/performance-deadbeef')])
        self.assertEqual(run.call_args.kwargs['env'], {'PATH': '/bin'})
        self.assertEqual(run.call_args.kwargs['cwd'], test_agent.ROOT)

    def test_performance_cannot_skip_jdbc(self):
        with patch.object(sys, 'argv', ['test_agent.py', '--scenario', 'performance', '--skip-jdbc']), \
             patch.object(test_agent.subprocess, 'run') as run:
            with self.assertRaises(SystemExit) as failure:
                test_agent.main()
            self.assertEqual(failure.exception.code, 2)
        run.assert_not_called()

    def test_nonperformance_defaults_to_monorepo_product_root(self):
        with tempfile.TemporaryDirectory() as temporary:
            backend = Path(temporary) / 'backend'
            with patch.object(sys, 'argv', ['test_agent.py', '--scenario', 'conversation']), \
                 patch.object(test_agent, 'ROOT', backend), \
                 patch.object(test_agent, 'AgentRuntime') as runtime:
                self.assertEqual(test_agent.main(), 0)
            self.assertEqual(runtime.call_args.args[1], backend.parent.resolve())
            runtime.return_value.exercise_agent.assert_called_once_with(True, True)
            runtime.return_value.close.assert_called_once_with()
