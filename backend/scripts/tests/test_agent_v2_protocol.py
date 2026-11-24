"""Unit tests for Agent V2 unified message, standalone status query, and delivery protocol migration."""
import io
import json
from pathlib import Path
import re
import sys
import unittest
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import test_agent
from scripts.acceptance.agent import document_workflows


class FakeSseStream:
    def __init__(self, events):
        lines = []
        for event in events:
            lines.append(b'data: ' + json.dumps(event, ensure_ascii=False).encode() + b'\n')
        self._lines = lines

    def __enter__(self):
        return iter(self._lines)

    def __exit__(self, *_args):
        return False


class AgentV2ProtocolTest(unittest.TestCase):
    def test_submit_uses_unified_messages_endpoint_and_unwraps_task(self):
        runtime = test_agent.AgentRuntime.__new__(test_agent.AgentRuntime)
        calls = []

        def fake_call(method, path, token=None, body=None, status=200):
            calls.append((method, path, token, body, status))
            return {
                'resolution': 'task_created',
                'userMessage': {'id': 'msg-1', 'linkedTaskId': 'task-1'},
                'assistantMessage': None,
                'task': {'id': 'task-1', 'status': 'queued', 'deliveries': []},
                'sequence': 2,
            }

        runtime.call = fake_call
        task = runtime.submit('tok', 'conv-1', '解释任务快照', 'op-1')
        self.assertEqual(task['id'], 'task-1')
        self.assertEqual(len(calls), 1)
        method, path, token, body, status = calls[0]
        self.assertEqual((method, path, token, status), ('POST', '/api/v1/agent/conversations/conv-1/messages', 'tok', 200))
        self.assertEqual(body, {'operationId': 'op-1', 'content': '解释任务快照', 'action': 'new_task'})

    def test_standalone_status_query_checks_explicit_and_natural_replies_and_v2_sse(self):
        runtime = test_agent.AgentRuntime.__new__(test_agent.AgentRuntime)
        runtime.origin = 'http://127.0.0.1:18080'
        snapshots = [
            {'conversation': {'id': 'conv-1'}, 'messages': [], 'tasks': [{'id': 'task-1'}], 'references': [], 'sequence': 10},
            {
                'conversation': {'id': 'conv-1'},
                'messages': [
                    {'id': 'reply-1', 'kind': 'status_reply', 'linkedTaskId': None},
                    {'id': 'reply-2', 'kind': 'status_reply', 'linkedTaskId': None},
                ],
                'tasks': [{'id': 'task-1'}],
                'references': [],
                'sequence': 14,
            },
        ]
        runtime.snapshot = Mock(side_effect=snapshots)

        explicit_resp = {
            'resolution': 'replied',
            'userMessage': {'id': 'user-1', 'role': 'user', 'kind': 'user_input', 'action': 'status_query', 'linkedTaskId': None},
            'assistantMessage': {'id': 'reply-1', 'role': 'assistant', 'kind': 'status_reply', 'linkedTaskId': None, 'content': '当前任务已完成'},
            'task': None,
            'sequence': 12,
        }
        natural_resp = {
            'resolution': 'replied',
            'userMessage': {'id': 'user-2', 'role': 'user', 'kind': 'user_input', 'action': 'status_query', 'linkedTaskId': None},
            'assistantMessage': {'id': 'reply-2', 'role': 'assistant', 'kind': 'status_reply', 'linkedTaskId': None, 'content': '当前任务已完成'},
            'task': None,
            'sequence': 14,
        }
        calls = []

        def fake_call(method, path, token=None, body=None, status=200):
            calls.append((method, path, body, status))
            if method == 'GET' and path.endswith('/references'):
                return []
            if body.get('action') == 'status_query':
                return explicit_resp
            if body.get('content') == '到哪了':
                return natural_resp
            raise AssertionError(f'Unexpected call: {method} {path} {body}')

        runtime.call = fake_call
        sse_events = [
            {'sequence': 10},  # heartbeat without kind must be skipped cleanly
            {'schemaVersion': 2, 'kind': 'message', 'taskId': None, 'sequence': 11, 'payload': {}},
            {'schemaVersion': 2, 'kind': 'message', 'taskId': None, 'sequence': 12, 'payload': {}},
            {'schemaVersion': 2, 'kind': 'message', 'taskId': None, 'sequence': 13, 'payload': {}},
            {'schemaVersion': 2, 'kind': 'message', 'taskId': None, 'sequence': 14, 'payload': {}},
        ]
        checks = []
        with patch.object(test_agent.urllib.request, 'urlopen', return_value=FakeSseStream(sse_events)) as urlopen:
            runtime.exercise_status_query('tok', 'conv-1', checks)
        self.assertEqual(len(checks), 1)
        self.assertIn('status_query', checks[0])
        self.assertIn('after=10', urlopen.call_args.args[0].full_url)
        self.assertEqual([c[1] for c in calls], [
            '/api/v1/agent/conversations/conv-1/messages',
            '/api/v1/agent/conversations/conv-1/messages',
            '/api/v1/agent/conversations/conv-1/messages',
            '/api/v1/agent/conversations/conv-1/references',
        ])

    def test_document_workflows_validate_uses_deliveries_and_v2_message_replay(self):
        runtime = Mock()
        chat_task = {
            'id': 'task-chat',
            'status': 'completed',
            'deliveries': [{'deliveryId': 'd1', 'kind': 'answer', 'label': '回答', 'required': True, 'status': 'delivered'}],
            'proposals': [],
            'toolCalls': 0,
            'modelRequests': 1,
            'answer': '1+1=2',
        }
        runtime.task.return_value = chat_task
        result = document_workflows.validate(runtime, 'tok', None, 'chat', None, None, set(), {
            'conversationId': 'conv-1', 'taskId': 'task-chat',
        })
        self.assertEqual(result, {'modelRequests': 1, 'toolCalls': 0})

        with self.assertRaises(AssertionError):
            runtime.task.return_value = {**chat_task, 'outcome': {'goalSatisfied': True}}
            document_workflows.validate(runtime, 'tok', None, 'chat', None, None, set(), {
                'conversationId': 'conv-1', 'taskId': 'task-chat',
            })

        with self.assertRaises(AssertionError):
            runtime.task.return_value = {
                **chat_task,
                'deliveries': [{'deliveryId': 'd1', 'kind': 'answer', 'label': '回答', 'required': True, 'status': 'incomplete'}],
            }
            document_workflows.validate(runtime, 'tok', None, 'chat', None, None, set(), {
                'conversationId': 'conv-1', 'taskId': 'task-chat',
            })

    def test_backend_agent_scripts_have_no_retired_v1_endpoints_or_fields(self):
        scripts_root = Path(__file__).resolve().parents[1]
        targets = [scripts_root / 'test_agent.py', *sorted((scripts_root / 'acceptance/agent').glob('*.py'))]
        retired = (
            r'/conversations/[^\'"]+/tasks',
            r'/tasks/[^\'"]+/steer',
            r'/tasks/[^\'"]+/resume',
            r'contextDocumentIds',
            r'contextCaptureIds',
            r"task\['outcome'\]",
            r"waiting\['kind'\]",
            r"complete\['kind'\]",
        )
        for path in targets:
            text = path.read_text(encoding='utf-8')
            for pattern in retired:
                self.assertIsNone(re.search(pattern, text), f'{path.name} still matches retired V1 pattern: {pattern}')


if __name__ == '__main__':
    unittest.main()
