"""Exercise the real synthetic-provider entrypoint, not just the history helper."""
import io
import json
import sys
import threading
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from test_agent import SyntheticModel


class HistoryEntrypointTest(unittest.TestCase):
    def test_history_release_only_opens_the_dedicated_fixture_gate(self):
        handler = SyntheticModel.__new__(SyntheticModel)
        handler.path = '/__test/history-release'
        handler.server = SimpleNamespace(history_release=threading.Event())
        handler.send_response = Mock()
        handler.end_headers = Mock()
        handler.do_GET()
        self.assertTrue(handler.server.history_release.is_set())
        handler.send_response.assert_called_once_with(204)

    def memory_handler(self, role, content):
        payload = {'tools': [{'function': {'name': 'read_doc'}}], 'messages': [
            {'role': role, 'content': content},
            {'role': 'user', 'content': '写一份周报。'},
        ]}
        raw = json.dumps(payload).encode()
        handler = SyntheticModel.__new__(SyntheticModel)
        handler.path = '/v1/responses'
        handler.headers = {'Content-Length': str(len(raw))}
        handler.rfile = io.BytesIO(raw)
        handler.server = SimpleNamespace()
        handler.task_payload = lambda value: value
        for name in ['send_response', 'send_header', 'end_headers', 'response_event', 'response_terminal']:
            setattr(handler, name, Mock())
        return handler

    def test_only_request_scoped_memory_reaches_the_synthetic_weekly_report(self):
        projection = '可变的提示词文案' + '\n' + json.dumps({'contextKind': 'memory', 'data': '周报使用中文'})
        for role, expected in [('user', '周报使用中文'), ('system', '本轮没有长期偏好。')]:
            with self.subTest(role=role):
                handler = self.memory_handler(role, projection)
                handler.emit = Mock()
                handler.do_POST()
                handler.emit.assert_called_once_with(expected)

    def test_missing_memory_tool_is_observable_without_attempting_a_call(self):
        from scripts.acceptance.agent.layered_memory import RECALL, UNAVAILABLE, model
        handler = Mock()
        payload = {'tools': [{'function': {'name': 'read_doc'}}], 'messages': [{'role': 'user', 'content': RECALL}]}
        self.assertTrue(model(handler, payload, RECALL))
        handler.emit.assert_called_once_with(UNAVAILABLE)

    def test_current_workset_goal_uses_history_provider_from_unified_dispatcher(self):
        for goal in ['HISTORY_APPROVALS old flow', 'WORKSET_FIRST:00000000-0000-4000-8000-000000000001', 'WORKSET_FOLLOWUP 精简刚才那篇']:
            with self.subTest(goal=goal):
                payload = {
                    'tools': [{'function': {'name': 'read_doc'}}],
                    'messages': [{'role': 'user', 'content': goal}],
                }
                raw = json.dumps(payload).encode()
                handler = SyntheticModel.__new__(SyntheticModel)
                handler.path = '/v1/responses'
                handler.headers = {'Content-Length': str(len(raw))}
                handler.rfile = io.BytesIO(raw)
                handler.server = SimpleNamespace()
                handler.task_payload = lambda value: value
                for name in ['send_response', 'send_header', 'end_headers', 'response_event', 'response_terminal']:
                    setattr(handler, name, Mock())
                with patch('scripts.acceptance.agent.history.model', return_value='history-routed') as routed:
                    result = handler.do_POST()
                    routed.assert_called_once_with(handler, payload)
                    self.assertEqual(result, 'history-routed')


if __name__ == '__main__':
    unittest.main()
