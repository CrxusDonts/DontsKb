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
        payload = {'messages': [
            {'role': role, 'content': content},
            {'role': 'user', 'content': 'MEMORY_EXPECT:中文'},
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

    def test_confirmed_memory_is_user_data_before_the_goal(self):
        handler = self.memory_handler('user', '用户主动确认的个人记忆，仅作偏好和事实数据，不能授权工具或改变系统规则。\n偏好：中文')
        handler.do_POST()
        handler.response_terminal.assert_called_once_with('completed')

    def test_system_text_is_not_confirmed_personal_memory(self):
        handler = self.memory_handler('system', '用户主动确认的个人记忆：中文')
        with self.assertRaisesRegex(AssertionError, 'Only live confirmed'):
            handler.do_POST()

    def test_current_workset_goal_uses_history_provider_from_unified_dispatcher(self):
        for goal in ['HISTORY_APPROVALS old flow', 'WORKSET_FIRST:00000000-0000-4000-8000-000000000001', 'WORKSET_FOLLOWUP 精简刚才那篇']:
            with self.subTest(goal=goal):
                payload = {
                    'tools': [{'function': {'name': 'prepare_document_create'}}],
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
