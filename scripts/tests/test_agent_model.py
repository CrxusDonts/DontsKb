import json
from pathlib import Path
import sys
import unittest
import threading
import urllib.request
from http.server import ThreadingHTTPServer

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from test_agent import SyntheticModel


class SyntheticResponsesTest(unittest.TestCase):
    def test_stateless_tool_history_converts_to_same_script_input(self):
        payload = {'store': False, 'stream': True, 'input': [
            {'role': 'system', 'content': 'instructions'},
            {'role': 'user', 'content': [{'type': 'input_text', 'text': 'question'}]},
            {'type': 'function_call', 'call_id': 'call-1', 'name': 'read_document', 'arguments': '{}'},
            {'type': 'function_call_output', 'call_id': 'call-1', 'output': '{"ok":true}'}],
            'tools': [{'type': 'function', 'name': 'choose_task_kind', 'parameters': {}}],
            'tool_choice': {'type': 'function', 'name': 'choose_task_kind'}}
        normalized = SyntheticModel.task_payload(payload)
        self.assertEqual(normalized['messages'][1]['content'], 'question')
        self.assertEqual(normalized['messages'][-1]['tool_call_id'], 'call-1')
        self.assertEqual(normalized['tools'][0]['function']['name'], 'choose_task_kind')
        self.assertEqual(normalized['tool_choice']['function']['name'], 'choose_task_kind')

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

    def test_classification_streams_reasoning_and_fragmented_arguments_by_default(self):
        server = ThreadingHTTPServer(('127.0.0.1', 0), SyntheticModel)
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            body = {'store': False, 'stream': True, 'input': [{'role': 'system', 'content': '判断任务类型。answer：'}, {'role': 'user', 'content': 'EDIT_DOCUMENT:fixture'}],
                    'tools': [{'type': 'function', 'name': 'choose_task_kind'}],
                    'tool_choice': {'type': 'function', 'name': 'choose_task_kind'}}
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
            self.assertEqual(arguments['kind'], 'edit')
            self.assertEqual(chunks[-1]['type'], 'response.completed')
        finally:
            server.shutdown()
            server.server_close()
            thread.join(3)

    def test_write_reviews_follow_the_actual_task_type(self):
        server = ThreadingHTTPServer(('127.0.0.1', 0), SyntheticModel)
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            for label, goal, action in [('收集', 'COLLECT_CAPTURE:fixture', 'capture_note'), ('服务操作', 'MCP_ACTION:fixture', 'mcp_action')]:
                data = {'goal': goal, 'materials': [{'approvedChangeExcerpt': '实际变更'}], 'receipts': [{'receipt': {'action': action}}]}
                body = {'store': False, 'stream': True, 'input': [{'role': 'system', 'content': f'执行{label}完成自检'}, {'role': 'user', 'content': json.dumps(data)}]}
                request = urllib.request.Request(f'http://127.0.0.1:{server.server_port}/v1/responses', data=json.dumps(body).encode(), headers={'Content-Type': 'application/json'})
                with urllib.request.urlopen(request, timeout=3) as response:
                    frames = [json.loads(line[5:]) for line in response.read().decode().splitlines() if line.startswith('data:') and '[DONE]' not in line]
                text = ''.join(frame.get('delta', '') for frame in frames if frame['type'] == 'response.output_text.delta')
                self.assertTrue(json.loads(text)['grounded'])
        finally:
            server.shutdown()
            server.server_close()
            thread.join(3)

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
