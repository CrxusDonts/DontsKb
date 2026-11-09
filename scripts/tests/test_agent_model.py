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
        chat = SyntheticModel.chat_payload(payload)
        self.assertEqual(chat['messages'][1]['content'], 'question')
        self.assertEqual(chat['messages'][-1]['tool_call_id'], 'call-1')
        self.assertEqual(chat['tools'][0]['function']['name'], 'choose_task_kind')
        self.assertEqual(chat['tool_choice']['function']['name'], 'choose_task_kind')

    def test_real_http_streams_work_for_both_protocols(self):
        server = ThreadingHTTPServer(('127.0.0.1', 0), SyntheticModel)
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            for style in ['chat/completions', 'responses']:
                messages = [{'role': 'user', 'content': 'question'}]
                body = {'messages': messages} if style == 'chat/completions' else {'store': False, 'stream': True, 'input': messages}
                request = urllib.request.Request(f'http://127.0.0.1:{server.server_port}/v1/{style}', data=json.dumps(body).encode(), headers={'Content-Type': 'application/json'})
                with urllib.request.urlopen(request, timeout=3) as response:
                    data = response.read().decode()
                self.assertIn('data:', data)
                self.assertIn('response.completed' if style == 'responses' else '[DONE]', data)
        finally:
            server.shutdown()
            server.server_close()
            thread.join(3)

    def test_classification_streams_reasoning_and_fragmented_arguments_by_default(self):
        server = ThreadingHTTPServer(('127.0.0.1', 0), SyntheticModel)
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            body = {'messages': [{'role': 'system', 'content': '判断任务类型。answer：'}, {'role': 'user', 'content': 'EDIT_DOCUMENT:fixture'}],
                    'tools': [{'type': 'function', 'function': {'name': 'choose_task_kind'}}],
                    'tool_choice': {'type': 'function', 'function': {'name': 'choose_task_kind'}}}
            request = urllib.request.Request(f'http://127.0.0.1:{server.server_port}/v1/chat/completions', data=json.dumps(body).encode(), headers={'Content-Type': 'application/json'})
            with urllib.request.urlopen(request, timeout=3) as response:
                chunks = [json.loads(line[5:]) for line in response.read().decode().splitlines() if line.startswith('data:') and '[DONE]' not in line]
            deltas = [chunk['choices'][0]['delta'] for chunk in chunks]
            self.assertIn('reasoning_content', deltas[0])
            calls = [call for delta in deltas for call in delta.get('tool_calls', [])]
            self.assertGreater(len(calls), 2)
            self.assertTrue(calls[0]['id'])
            self.assertTrue(all(not call.get('id') for call in calls[1:]))
            arguments = json.loads(''.join(call['function'].get('arguments', '') for call in calls))
            self.assertEqual(arguments['kind'], 'edit')
            self.assertEqual(chunks[-1]['choices'][0]['finish_reason'], 'tool_calls')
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
                body = {'messages': [{'role': 'system', 'content': f'执行{label}完成自检'}, {'role': 'user', 'content': json.dumps(data)}]}
                request = urllib.request.Request(f'http://127.0.0.1:{server.server_port}/v1/chat/completions', data=json.dumps(body).encode(), headers={'Content-Type': 'application/json'})
                with urllib.request.urlopen(request, timeout=3) as response:
                    frames = [json.loads(line[5:]) for line in response.read().decode().splitlines() if line.startswith('data:') and '[DONE]' not in line]
                text = ''.join(frame['choices'][0]['delta'].get('content', '') for frame in frames)
                self.assertTrue(json.loads(text)['grounded'])
        finally:
            server.shutdown()
            server.server_close()
            thread.join(3)

    def test_provider_refuses_state_and_hosted_tools(self):
        for extra in [{'store': True}, {'previous_response_id': 'resp-old'}, {'tools': [{'type': 'web_search'}]}]:
            with self.assertRaises(AssertionError):
                SyntheticModel.chat_payload({'input': [], 'store': False, 'stream': True, **extra})
