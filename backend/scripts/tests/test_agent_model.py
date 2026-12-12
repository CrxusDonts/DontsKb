import io
import json
from pathlib import Path
import sys
import unittest
import threading
import urllib.request
from http.server import ThreadingHTTPServer
from unittest.mock import Mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from test_agent import SyntheticModel


class SyntheticResponsesTest(unittest.TestCase):
    def test_stateless_tool_history_converts_to_same_script_input(self):
        payload = {'store': False, 'stream': True, 'input': [
            {'role': 'system', 'content': 'instructions'},
            {'role': 'user', 'content': [{'type': 'input_text', 'text': 'question'}]},
            {'type': 'function_call', 'call_id': 'call-1', 'name': 'read_doc', 'arguments': '{}'},
            {'type': 'function_call_output', 'call_id': 'call-1', 'output': '{"ok":true}'}],
            'tools': [{'type': 'function', 'name': 'write_doc', 'parameters': {}}],
            'tool_choice': {'type': 'function', 'name': 'write_doc'}}
        normalized = SyntheticModel.task_payload(payload)
        self.assertEqual(normalized['messages'][1]['content'], 'question')
        self.assertEqual(normalized['messages'][-1]['tool_call_id'], 'call-1')
        self.assertEqual(normalized['tools'][0]['function']['name'], 'write_doc')
        self.assertEqual(normalized['tool_choice']['function']['name'], 'write_doc')

    def test_real_http_stream_uses_responses_protocol(self):
        server = ThreadingHTTPServer(('127.0.0.1', 0), SyntheticModel)
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            body = {'store': False, 'stream': True, 'input': [{'role': 'user', 'content': 'question'}]}
            request = urllib.request.Request(f'http://127.0.0.1:{server.server_port}/v1/responses', data=json.dumps(body).encode(), headers={'Content-Type': 'application/json'})
            with urllib.request.urlopen(request, timeout=3) as response:
                data = response.read().decode()
            self.assertIn('response.output_text.delta', data)
            self.assertIn('response.completed', data)
        finally:
            server.shutdown(); server.server_close(); thread.join(3)

    def test_write_doc_streams_reasoning_and_fragmented_arguments_by_default(self):
        server = ThreadingHTTPServer(('127.0.0.1', 0), SyntheticModel)
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            body = {'store': False, 'stream': True, 'input': [{'role': 'user', 'content': 'MODEL_SETTINGS_CREATE: 新建文章'}],
                    'tools': [{'type': 'function', 'name': 'write_doc'}],
                    'tool_choice': {'type': 'function', 'name': 'write_doc'}}
            request = urllib.request.Request(f'http://127.0.0.1:{server.server_port}/v1/responses', data=json.dumps(body).encode(), headers={'Content-Type': 'application/json'})
            with urllib.request.urlopen(request, timeout=3) as response:
                chunks = [json.loads(line[5:]) for line in response.read().decode().splitlines() if line.startswith('data:') and '[DONE]' not in line]
            self.assertEqual(chunks[0]['type'], 'response.reasoning_summary_text.delta')
            calls = [chunk for chunk in chunks if chunk['type'] == 'response.output_item.added']
            self.assertEqual(len(calls), 1)
            self.assertTrue(calls[0]['item']['call_id'])
            fragments = [chunk['delta'] for chunk in chunks if chunk['type'] == 'response.function_call_arguments.delta']
            self.assertGreater(len(fragments), 1)
            arguments = json.loads(''.join(fragments))
            self.assertEqual(calls[0]['item']['name'], 'write_doc')
            self.assertEqual(arguments, {'title': '模型切换验收', 'markdown': '保留原模型。'})
            self.assertEqual(chunks[-1]['type'], 'response.completed')
        finally:
            server.shutdown()
            server.server_close()
            thread.join(3)

    def test_batch_preserves_distinct_call_ids_and_every_argument_fragment(self):
        handler = SyntheticModel.__new__(SyntheticModel)
        handler.sequence = 0
        handler.wfile = io.BytesIO()
        handler.send_response = handler.send_header = handler.end_headers = Mock()
        expected = [('one', 'search', {'query': '任务状态'}), ('two', 'search', {'query': '事件回放'})]
        handler.emit(tools=expected)
        calls = {}
        for line in handler.wfile.getvalue().decode().splitlines():
            if not line.startswith('data: ') or line == 'data: [DONE]':
                continue
            event = json.loads(line[6:])
            if event['type'] == 'response.output_item.added':
                calls[event['output_index']] = {'id': event['item']['call_id'], 'arguments': ''}
            if event['type'] == 'response.function_call_arguments.delta':
                calls[event['output_index']]['arguments'] += event['delta']
        self.assertEqual([calls[i]['id'] for i in sorted(calls)], ['one', 'two'])
        self.assertEqual([json.loads(calls[i]['arguments']) for i in sorted(calls)], [item[2] for item in expected])

    def test_github_tool_search_discovers_and_calls_tools_on_the_authorized_connection(self):
        from scripts.acceptance.agent import github_mcp

        handler = Mock()
        messages = [{'role': 'user', 'content': 'GITHUB_MCP_ACCEPTANCE example/test abcdef123456'}]

        def step(call_id, name, result):
            self.assertTrue(github_mcp.model(handler, {'messages': messages}))
            key, tool, args = handler.emit.call_args.kwargs['tool']
            self.assertEqual((key, tool), (call_id, name))
            messages.append({'role': 'tool', 'tool_call_id': key, 'content': json.dumps(result)})
            return args

        grant = step('grant', 'mcp_call', {'status': 'applied'})
        self.assertEqual((grant['mode'], grant['resource']), ('request_access', 'example/test'))
        reads = step('reads', 'tool_search', {'tools': [{'toolName': 'list_issues', 'connectionId': 'c1'}]})
        self.assertEqual(reads['kind'], 'read')
        query = step('issues', 'mcp_call', {'material': {'id': 'm1'}})
        self.assertEqual(query, {'mode': 'query', 'toolName': 'list_issues', 'connectionId': 'c1',
                                 'arguments': {'owner': 'example', 'repo': 'test', 'perPage': 1}})
        writes = step('writes', 'tool_search', {'tools': [{'toolName': 'issue_write', 'connectionId': 'c1'}]})
        self.assertEqual((writes['kind'], writes['connectionId']), ('action', 'c1'))
        action = step('create', 'mcp_call', {})
        self.assertEqual((action['mode'], action['toolName'], action['connectionId']), ('action', 'issue_write', 'c1'))
        self.assertEqual(action['arguments']['method'], 'create')

    def test_approval_result_requires_current_envelope_and_receipt_identity(self):
        receipt = {'action': 'document_create', 'targetId': 'document', 'resultHash': 'hash'}
        result = json.dumps({'status': 'applied', 'receipt': receipt, 'meaning': '已执行'})
        self.assertEqual(SyntheticModel.approval_receipt(result, 'document_create'), receipt)
        for invalid in [receipt, {'status': 'unknown', 'receipt': receipt},
                        {'status': 'applied', 'receipt': {**receipt, 'resultHash': ''}},
                        {'status': 'applied', 'receipt': {**receipt, 'targetId': ''}},
                        {'status': 'applied', 'receipt': {**receipt, 'action': 'document_edit'}}]:
            with self.subTest(invalid=invalid), self.assertRaises((AssertionError, KeyError)):
                SyntheticModel.approval_receipt(json.dumps(invalid), 'document_create')

    def test_provider_refuses_state_and_hosted_tools(self):
        for extra in [{'store': True}, {'previous_response_id': 'resp-old'}, {'tools': [{'type': 'web_search'}]}]:
            with self.assertRaises(AssertionError):
                SyntheticModel.task_payload({'input': [], 'store': False, 'stream': True, **extra})
