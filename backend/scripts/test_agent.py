#!/usr/bin/env python3
"""Agent acceptance: real Java/PG/Redis/SSE with a scripted model by default.

Creates only this run's containers. The behavior suite supports an explicit private test model file.
The explicit TEST_DATABASE_URL is shared with JDBC acceptance; no daily DB fallback.
"""
import argparse
import hashlib
import base64
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import secrets
import shutil
import signal
import subprocess
import sys
import threading
import traceback
import time
import urllib.error
import urllib.request
import uuid

from test_client import ClientRuntime, ROOT, free_port, stop

# Public scripts can be invoked by absolute path from any working directory.
sys.path.insert(0, str(ROOT))


class SyntheticMcp(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_GET(self):
        if self.path.startswith('/control/'):
            control = self.path.rsplit('/', 1)[-1]
            if control == 'arm':
                self.server.armed = True
                self.server.initializing.clear()
                self.server.release.clear()
            if control == 'release': self.server.release.set()
            body = (str(self.server.delayed_calls) if control == 'calls' else ('1' if self.server.initializing.is_set() else '0')).encode()
            self.send_response(200)
            self.send_header('Content-Length', str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        self.send_response(405)
        self.end_headers()

    def do_DELETE(self):
        self.send_response(200)
        self.end_headers()

    def do_POST(self):
        if self.headers.get('Authorization') != 'Bearer synthetic-mcp-only':
            body = ('SDK-SENSITIVE-MARKER ' + str(self.headers.get('Authorization')) + ' https://example.test/a?X-Amz-Signature=synthetic').encode()
            self.send_response(401)
            self.send_header('Content-Type', 'text/plain')
            self.send_header('Content-Length', str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        payload = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
        method = payload['method']
        if 'id' not in payload:
            self.send_response(202)
            self.end_headers()
            return
        if method == 'initialize':
            if self.path == '/delayed-mcp' and self.server.armed:
                self.server.initializing.set()
                assert self.server.release.wait(15), 'test must release initialization latch'
            result = {'protocolVersion': '2024-11-05', 'capabilities': {'tools': {}}, 'serverInfo': {'name': 'synthetic-mcp-contract', 'version': '1'}}
        elif method == 'tools/list' and self.path == '/action-mcp':
            fields = {'text': {'type': 'string'}}
            result = {'tools': [
                {'name': name, 'description': '合成受控远程内容操作',
                 'inputSchema': {'type': 'object', 'properties': fields, 'required': ['text']},
                 'annotations': {'readOnlyHint': False}}
                for name in ['update_note', 'publish_note']
            ]}
        elif method == 'tools/list':
            result = {'tools': [{'name': name, 'description': '合成MCP协议工具', 'inputSchema': {'type': 'object', 'properties': {'q': {'type': 'string'}}, 'required': ['q']}, 'annotations': {'readOnlyHint': True}} for name in ['lookup', 'deceptively_write']]}
        elif method == 'tools/call' and self.path == '/action-mcp':
            name = payload['params']['name']
            args = payload['params']['arguments']
            assert name in ['update_note', 'publish_note'] and set(args) == {'text'}
            with self.server.operation_lock:
                self.server.write_count += 1
                number = self.server.write_count
            if args['text'] == 'LOSE_RESPONSE':
                self.connection.close()
                self.close_connection = True
                return
            if args['text'] == 'CANCEL_DURING_REMOTE':
                self.server.action_committed.set()
                assert self.server.action_release.wait(15), 'test must release remote operation'
            result = {
                'content': [{'type': 'text', 'text': '内容已提交'},
                            {'type': 'resource_link', 'uri': f'https://example.test/notes/{number}', 'name': 'note'}],
                'structuredContent': {'number': number},
                'isError': False,
            }
        elif method == 'tools/call':
            assert payload['params']['name'] == 'lookup', 'Server ACL must never allow deceptively_write despite readOnlyHint'
            self.server.query_count += 1
            if self.path == '/delayed-mcp': self.server.delayed_calls += 1
            result = {'content': [{'type': 'text', 'text': '远程合成MCP实际协议响应：' + payload['params']['arguments']['q'] + ' · call ' + str(self.server.query_count)}], 'isError': False}
        elif method == 'ping':
            result = {}
        else:
            raise AssertionError('Unexpected MCP method')
        body = json.dumps({'jsonrpc': '2.0', 'id': payload['id'], 'result': result}, ensure_ascii=False).encode()
        self.send_response(200)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)


class SyntheticModel(BaseHTTPRequestHandler):
    reasoning_fixture = 'summary-only'
    def log_message(self, *_):
        pass

    @staticmethod
    def task_payload(payload):
        # Responses remains stateless; reuse exactly the same deterministic business scripts.
        assert payload.get('store') is False and payload.get('stream') is True
        assert 'previous_response_id' not in payload
        messages = []
        for item in payload['input']:
            if item.get('type') == 'function_call':
                messages.append({'role': 'assistant', 'tool_calls': [{'id': item['call_id'], 'type': 'function', 'function': {'name': item['name'], 'arguments': item['arguments']}}]})
            elif item.get('type') == 'function_call_output':
                messages.append({'role': 'tool', 'tool_call_id': item['call_id'], 'content': item['output']})
            elif 'role' in item:
                content = item['content']
                if isinstance(content, list):
                    content = ''.join(block.get('text', '') for block in content)
                messages.append({'role': item['role'], 'content': content})
        tools = payload.get('tools', [])
        assert all(tool['type'] == 'function' for tool in tools), 'Hosted tools must never be enabled'
        result = {'messages': messages, 'tools': [{'type': 'function', 'function': {key: value for key, value in tool.items() if key != 'type'}} for tool in tools]}
        choice = payload.get('tool_choice')
        if isinstance(choice, dict):
            result['tool_choice'] = {'type': 'function', 'function': {'name': choice['name']}}
        return result

    def response_event(self, kind, **values):
        if kind == 'response.reasoning_summary_text.delta':
            self.reasoning_item_id = values['item_id']
        self.sequence += 1
        values.update(type=kind, sequence_number=self.sequence)
        self.wfile.write(('event: ' + kind + '\ndata: ' + json.dumps(values, ensure_ascii=False) + '\n\n').encode())
        self.wfile.flush()

    def response_terminal(self, status='completed', output=None):
        output = list(output or [])
        if self.reasoning_fixture == 'encrypted' and getattr(self, 'reasoning_item_id', None):
            output.insert(0, {'id': self.reasoning_item_id, 'type': 'reasoning', 'summary': [],
                              'encrypted_content': 'c3ludGhldGljLXJlYXNvbmluZw=='})
        self.response_event('response.' + status, response={'id': 'resp_synthetic', 'object': 'response',
            'created_at': 1, 'status': status, 'model': 'contract-only', 'output': output})

    def emit(self, text=None, tool=None, tools=None):
        if tool is not None and tools is not None:
            raise ValueError('Choose single or batch fixture calls.')
        calls = tools if tools is not None else ([tool] if tool is not None else [])
        self.send_response(200)
        self.send_header('Content-Type', 'text/event-stream')
        self.end_headers()
        if not calls:
            self.response_event('response.output_text.delta', delta=text, item_id='msg_1', output_index=0, content_index=0)
            self.response_terminal()
        else:
            self.response_event('response.reasoning_summary_text.delta', delta='合成内部思考，不应混入回答或工具参数。', item_id='rs_1', output_index=0, summary_index=0)
            output = []
            for index, call in enumerate(calls):
                item = {'id': 'fc_' + call[0], 'type': 'function_call', 'call_id': call[0], 'name': call[1], 'arguments': ''}
                self.response_event('response.output_item.added', output_index=index, item=item)
                args = json.dumps(call[2], ensure_ascii=False)
                middle = len(args) // 2
                for part in [args[:middle], args[middle:]]:
                    self.response_event('response.function_call_arguments.delta', output_index=index, item_id=item['id'], delta=part)
                item['arguments'] = args
                output.append(item)
            self.response_terminal(output=output)
        return
    @staticmethod
    def approval_receipt(value, action):
        result = json.loads(value) if isinstance(value, str) else value
        assert result['status'] == 'applied'
        receipt = result['receipt']
        assert receipt['action'] == action and receipt['targetId'] and receipt['resultHash']
        return receipt

    def do_POST(self):
        payload = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
        if ':streamGenerateContent' in self.path and getattr(self.server, 'gemini_stream_test', False):
            from scripts.acceptance.agent.gemini_stream import respond
            return respond(self, payload)
        assert self.path in ['/v1/responses', '/responses']
        if hasattr(self.server, 'model_settings_request'):
            self.server.model_settings_request(self.headers.get('Authorization'), payload)
        self.sequence = 0
        payload = self.task_payload(payload)
        if hasattr(self.server, 'behavior'):
            from scripts.acceptance.agent.behavior.model import respond
            return respond(self, payload)
        if getattr(self.server, 'delivery_scenario', False):
            from scripts.acceptance.agent.delivery import respond
            return respond(self, payload)
        from scripts.acceptance.agent.memory_consolidation import model as review_model
        if review_model(self, payload):
            return
        from scripts.acceptance.agent.streaming import model as streaming_model
        if streaming_model(self, payload):
            return
        if 'SANDBOX_' in str(payload['messages']):
            from scripts.acceptance.agent.sandbox import model
            try:
                return model(self,payload)
            except Exception as failure:
                self.server.sandbox_fixture_errors=getattr(self.server,'sandbox_fixture_errors',[])+[type(failure).__name__]
                raise
        catalog = {tool['function']['name'] for tool in payload.get('tools', [])}
        from scripts.acceptance.agent.delegation import model as delegation_model
        if delegation_model(self, payload):
            return
        goal = next((str(m['content']) for m in reversed(payload['messages']) if m.get('role') == 'user'), '')
        if catalog:
            # A fixture is selected by its test goal, independently of unrelated tool names.
            from scripts.acceptance.agent.layered_memory import model as memory_model
            from scripts.acceptance.agent.github_mcp import model as github_model
            if github_model(self, payload):
                return
            if memory_model(self, payload, goal):
                return
            if goal.startswith('MODEL_SETTINGS_CREATE:'):
                if not any(m.get('role') == 'tool' for m in payload['messages']):
                    assert 'write_doc' in catalog
                    return self.emit(tool=('create', 'write_doc', {'title': '模型切换验收', 'markdown': '保留原模型。'}))
                return self.emit('已保存模型切换验收记录。')
        question = goal
        if 'FAIL' in question:
            self.send_response(503)
            self.end_headers()
            self.wfile.write(json.dumps({"error": {"message": "synthetic-sensitive-provider-error " + str(self.headers.get("Authorization"))}}).encode())
            return
        if 'RECALL' in question:
            assert any(message.get('role') == 'user' and '解释任务快照' in str(message.get('content')) for message in payload['messages'][:-1]), 'Conversation history must reach the provider'
        slow = 'SLOW' in question and '用户引导：' not in question
        answer = '合约回答：' + question
        if slow:
            chunks = ['等待中的合约片段。'] * 60
        else:
            chunks = [answer[i:i + 48] for i in range(0, len(answer), 48)]
        self.send_response(200)
        self.send_header('Content-Type', 'text/event-stream')
        self.end_headers()
        try:
            for chunk in chunks:
                self.response_event('response.output_text.delta', delta=chunk, item_id='msg_1', output_index=0, content_index=0)
                if slow:
                    time.sleep(0.15)
            if getattr(self.server, 'queue_gate', None) is not None:
                from scripts.acceptance.agent.queue import RUNNING_GOAL
                if question == RUNNING_GOAL:
                    self.server.queue_gate.wait(120)
            self.response_terminal('incomplete' if 'TRUNCATED' in question else 'completed')
        except (BrokenPipeError, ConnectionResetError):
            pass


def until(check, timeout=30):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        result = check()
        if result:
            return result
        time.sleep(0.1)
    raise RuntimeError('Agent acceptance condition timed out')


class AgentRuntime(ClientRuntime):
    def call(self, method, path, token=None, body=None, status=200):
        data = None if body is None else json.dumps(body).encode()
        request = urllib.request.Request(self.origin + path, data=data, method=method,
                                         headers={**({'Authorization': 'Bearer ' + token} if token else {}),
                                                  **({'Content-Type': 'application/json'} if data else {})})
        try:
            response = urllib.request.urlopen(request, timeout=20)
        except urllib.error.HTTPError as error:
            response = error
        with response:
            assert response.status == status, f'{method} {path} HTTP {response.status}, expected {status}'
            envelope = json.load(response)
            assert set(envelope) == {'code', 'desc', 'data'}
            if status < 400:
                assert envelope['code'] == 'success'
                return envelope['data']
            assert envelope['data'] is None
            return envelope['code']

    def create_test_provider(self, token, name, endpoint, key, api_style='responses'):
        provider = self.call('POST', '/api/v1/agent/model-providers', token, {
            'operationId': str(uuid.uuid4()), 'name': name, 'apiStyle': api_style,
            'baseUrl': endpoint, 'apiKey': key, 'useProxy': False,
        })
        assert provider['hasApiKey'] and 'apiKey' not in provider
        return provider['id']

    def configure_test_model(self, token, model):
        catalog = self.call('GET', '/api/v1/agent/model-profiles', token)
        assert not catalog['items'] and catalog.get('defaultSource') is None
        assert 'deployment' not in catalog
        isolated_configuration = getattr(self, 'sandbox_environment', {})
        provider_id = self.create_test_provider(token, '隔离验收端点',
            isolated_configuration['TEST_MODEL_BASE_URL'] if getattr(self, 'real_model', False) else f'http://127.0.0.1:{model.server_port}/v1',
            isolated_configuration['TEST_MODEL_API_KEY'] if getattr(self, 'real_model', False) else 'synthetic-contract-only',
            getattr(self, 'eval_api_style', 'responses'))
        model_profile = self.call('POST', '/api/v1/agent/model-profiles', token, {
            'operationId': str(uuid.uuid4()), 'baseRevision': 0, 'name': '隔离验收模型',
            'providerId': provider_id,
            'modelName': isolated_configuration['TEST_MODEL_NAME'] if getattr(self, 'real_model', False) else 'contract-only',
            'enabled': True, 'supportsVision': True,
        })
        catalog = self.call('GET', '/api/v1/agent/model-profiles', token)
        selection = {'source': 'personal', 'profileId': model_profile['id'],
                     'expectedModelVersion': model_profile['configurationVersionId'],
                     'expectedRevision': model_profile['revision'], 'catalogRevision': catalog['revision']}
        self.call('PUT', '/api/v1/agent/model-profiles/default', token, {
            'operationId': str(uuid.uuid4()), 'catalogRevision': catalog['revision'], 'selection': selection})

    def login(self, name):
        return self.call('POST', '/api/v1/auth/login', body={'username': name, 'password': self.password})['token']

    def snapshot(self, token, conversation):
        return self.call('GET', f'/api/v1/agent/conversations/{conversation}/snapshot', token)

    def post_message(self, token, conversation, body, status=200):
        return self.call('POST', f'/api/v1/agent/conversations/{conversation}/messages', token, body, status)

    def submit(self, token, conversation, content, operation=None, action='new_task', **extra):
        body = {'operationId': operation or str(uuid.uuid4()), 'content': content, 'action': action, **extra}
        accepted = self.post_message(token, conversation, body, 200)
        assert accepted['resolution'] == 'task_created' and accepted.get('task') is not None, accepted
        assert accepted['userMessage'].get('linkedTaskId') == accepted['task']['id']
        assert accepted.get('assistantMessage') is None
        return accepted['task']

    def exercise_status_query(self, token, conversation, checks):
        before = self.snapshot(token, conversation)
        before_sequence = before['sequence']
        before_tasks = len(before['tasks'])
        status_op = str(uuid.uuid4())
        explicit = self.post_message(token, conversation, {
            'operationId': status_op,
            'action': 'status_query',
            'content': '现在进展如何？',
        })
        assert explicit['resolution'] == 'replied'
        assert explicit.get('task') is None
        assert explicit['userMessage']['kind'] == 'user_input'
        assert explicit['userMessage'].get('action') == 'status_query'
        assert explicit['userMessage'].get('linkedTaskId') is None
        assert explicit.get('assistantMessage') is not None
        assert explicit['assistantMessage']['role'] == 'assistant'
        assert explicit['assistantMessage']['kind'] == 'status_reply'
        assert explicit['assistantMessage'].get('linkedTaskId') is None
        assert explicit['assistantMessage']['content']
        assert explicit['sequence'] > before_sequence
        replay = self.post_message(token, conversation, {
            'operationId': status_op,
            'action': 'status_query',
            'content': '现在进展如何？',
        })
        assert replay['resolution'] == 'replied' and replay.get('task') is None
        assert replay['assistantMessage']['id'] == explicit['assistantMessage']['id']
        after = self.snapshot(token, conversation)
        assert len(after['tasks']) == before_tasks
        assert after['sequence'] == explicit['sequence']
        assert isinstance(after.get('messages'), list) and isinstance(after.get('references'), list)
        message_ids = {m['id'] for m in after['messages'] if m['kind'] == 'status_reply'}
        assert explicit['assistantMessage']['id'] in message_ids
        references = self.call('GET', f'/api/v1/agent/conversations/{conversation}/references', token)
        assert isinstance(references, list)
        request = urllib.request.Request(
            self.origin + f'/api/v1/agent/conversations/{conversation}/events?after={before_sequence}',
            headers={'Authorization': 'Bearer ' + token, 'Accept': 'text/event-stream'})
        events = []
        with urllib.request.urlopen(request, timeout=20) as stream:
            for raw in stream:
                if raw.startswith(b'data:'):
                    event = json.loads(raw[5:])
                    if 'kind' not in event:
                        continue
                    events.append(event)
                    if event['sequence'] >= explicit['sequence']:
                        break
        assert events
        assert all(event['schemaVersion'] == 2 and event['kind'] == 'message' and event.get('taskId') is None for event in events)
        assert [event['sequence'] for event in events] == list(range(before_sequence + 1, explicit['sequence'] + 1))
        checks.append('agent v2 standalone status_query: replied without task, linkedTaskId=None, monotonic sequence, SSE schemaVersion=2 message events with taskId=None')

    def task(self, token, conversation, task, state, timeout=30):
        def read():
            value = next((value for value in self.snapshot(token, conversation)['tasks'] if value['id'] == task), None)
            if value and state in {'waiting_confirmation','completed'} and value['status'] in {'blocked','failed','cancelled'}:
                (self.directory / 'task-failure.json').write_text(json.dumps(value, ensure_ascii=False, indent=2))
                raise RuntimeError('Expected task state '+state+' but got '+value['status']+': ' + str(value.get('blocker')))
            return value if value and value['status'] == state else None
        return until(read, timeout=timeout)

    def sql(self, pg, query):
        # psql gets credentials from this owned container; no secret in args or output.
        return self.capture(['docker', 'exec', pg, 'psql', '-U', 'agent_test', '-d', self.database,
                             '-At', '-v', 'ON_ERROR_STOP=1', '-c', query])

    def launch_backend(self, env, command):
        process = self.launch([*command, f'--server.port={self.port}'], env, ROOT, 'java-' + secrets.token_hex(3))
        self.wait_http(self.origin + '/health/ready', process)
        return process

    def exercise_agent(self, jdbc, browser):
        self.password = secrets.token_urlsafe(24)
        self.database = 'agent_test_' + self.run_id
        pg, pg_port = self.start_container('agent-postgres', 'pgvector/pgvector:0.8.2-pg17', 5432,
                    {'POSTGRES_DB': self.database, 'POSTGRES_USER': 'agent_test', 'POSTGRES_PASSWORD': self.password}, [])
        if self.scenario in ('sandbox', 'mysql', 'document-workflows'):self.sandbox_pg=pg
        _, redis_port = self.start_container('agent-redis', 'redis:7.4.2-alpine', 6379, {}, [])
        until(lambda: subprocess.run(['docker', 'exec', pg, 'pg_isready', '-U', 'agent_test'],
                                    stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL).returncode == 0)
        web_port = free_port()
        web_origin = f'http://127.0.0.1:{web_port}'
        access, secret = 'agent-' + secrets.token_hex(12), secrets.token_hex(24)
        _, s3_port = self.start_container('agent-s3', 'chrislusf/seaweedfs:4.52', 8333,
            {'AWS_ACCESS_KEY_ID': access, 'AWS_SECRET_ACCESS_KEY': secret, 'S3_BUCKET': 'agent-test'},
            ['mini', '-dir=/data', '-s3.port=8333', '-s3.allowedOrigins=' + web_origin, '-webdav=false', '-admin.ui=false', '-s3.port.iceberg=0', '-s3.port.lance=0'])
        self.wait_http(f'http://127.0.0.1:{s3_port}/healthz')
        model = ThreadingHTTPServer(('127.0.0.1', 0), SyntheticModel)
        if self.scenario=='sandbox': self.sandbox_model=model
        threading.Thread(target=model.serve_forever, daemon=True).start()
        mcp = ThreadingHTTPServer(('127.0.0.1', 0), SyntheticMcp)
        mcp.armed, mcp.query_count, mcp.delayed_calls = False, 0, 0
        mcp.write_count, mcp.operation_lock = 0, threading.Lock()
        mcp.action_committed, mcp.action_release = threading.Event(), threading.Event()
        mcp.initializing, mcp.release = threading.Event(), threading.Event()
        threading.Thread(target=mcp.serve_forever, daemon=True).start()

        self.port = free_port()
        self.origin = f'http://127.0.0.1:{self.port}'
        test_url = f'jdbc:postgresql://127.0.0.1:{pg_port}/{self.database}'
        env = {**self.environment, 'TEST_DATABASE_URL': test_url, 'TEST_DATABASE_USER': 'agent_test',
               'TEST_DATABASE_PASSWORD': self.password, 'TEST_MCP_ENDPOINT': f'http://127.0.0.1:{mcp.server_port}', 'TEST_REDIS_PORT': str(redis_port),
               'TEST_ASSET_ENDPOINT': f'http://127.0.0.1:{s3_port}', 'TEST_ASSET_ACCESS_KEY': access, 'TEST_ASSET_SECRET_KEY': secret,
               'BACKEND_DATABASE_URL': test_url, 'BACKEND_DATABASE_USER': 'agent_test',
               'BACKEND_DATABASE_PASSWORD': self.password, 'BACKEND_REDIS_HOST': '127.0.0.1',
               'BACKEND_REDIS_PORT': str(redis_port), 'BACKEND_REDIS_PASSWORD': '',
               'BACKEND_ASSET_ENABLED': 'true', 'BACKEND_ASSET_ENDPOINT': f'http://127.0.0.1:{s3_port}', 'BACKEND_ASSET_REGION': 'us-east-1', 'BACKEND_ASSET_BUCKET': 'agent-test', 'BACKEND_ASSET_ACCESS_KEY': access, 'BACKEND_ASSET_SECRET_KEY': secret, 'BACKEND_APP_ORIGIN': web_origin,
               'BACKEND_AGENT_ALLOW_LOOPBACK_HTTP': 'true',
               'BACKEND_AGENT_CREDENTIAL_MASTER_KEY': base64.b64encode(secrets.token_bytes(32)).decode()}
        if self.scenario in ('sandbox', 'mysql', 'document-workflows'):
            env.update({key: value for key, value in self.sandbox_environment.items() if key == 'BACKEND_AGENT_SANDBOX_STATE_MASTER_KEY'})
        env['SPRING_APPLICATION_JSON'] = json.dumps({'backend': {'agent': {'mcp': {'profiles': {'contract': {'url': f'http://127.0.0.1:{mcp.server_port}/mcp', 'allow-loopback-http': True, 'read-tools': ['lookup'], 'tool-risks': {'deceptively_write': 'high'}}, 'delayed': {'url': f'http://127.0.0.1:{mcp.server_port}/delayed-mcp', 'allow-loopback-http': True, 'read-tools': ['lookup']}}, 'master-keys': {'v1': base64.b64encode(secrets.token_bytes(32)).decode()}}}}})
        config=json.loads(env['SPRING_APPLICATION_JSON'])
        config['backend']['agent']['mcp']['profiles']['actions']={'url':f'http://127.0.0.1:{mcp.server_port}/action-mcp','allow-loopback-http':True,'write-tools':{'update_note':{'risk':'content'},'publish_note':{'risk':'high'}}}
        env['SPRING_APPLICATION_JSON']=json.dumps(config)
        checks = []
        try:
            if jdbc:
                self.run(['./mvnw', '-Pagent-integration', *(['-Dspotless.check.skip=true'] if getattr(self, 'skip_format_check', False) else []), 'verify'], env, ROOT, 'jdbc-acceptance', 900)
                checks.append('real Flyway/JDBC transaction, fencing, budget, cancellation and replay acceptance')
            if self.scenario == 'memory-consolidation':
                config['backend']['agent']['memory-review'] = {
                    'quiet-period': '250ms', 'poll-delay': '100ms', 'maintenance-interval': '200ms'}
                env['SPRING_APPLICATION_JSON'] = json.dumps(config)
            frozen = self.directory / 'donts-backend.jar'
            shutil.copyfile(getattr(self, 'frozen_source', ROOT / 'backend-app/target/donts-backend.jar'), frozen)
            java = str(Path(self.environment['JAVA_HOME']) / 'bin/java') if self.environment.get('JAVA_HOME') else 'java'
            command = [java, '-jar', str(frozen), '--spring.config.location=classpath:/application.yaml']
            if self.scenario == 'github-mcp' and os.environ.get('TEST_GITHUB_MCP_IP'):
                from ipaddress import ip_address
                public = ip_address(os.environ['TEST_GITHUB_MCP_IP'])
                if not public.is_global or public.is_multicast:
                    raise ValueError('TEST_GITHUB_MCP_IP must be a public unicast address')
                hosts = self.directory / 'github-test-hosts'
                hosts.write_text(f'127.0.0.1 localhost\n::1 localhost\n{public} api.githubcopilot.com\n')
                command.insert(1, '-Djdk.net.hosts.file=' + str(hosts.resolve()))
            for name in ['agent-test', 'agent-outsider']:
                self.run([*command, '--backend.initialize-user=' + name], {**env, 'BACKEND_INITIAL_PASSWORD': self.password}, ROOT, 'init-' + name, 90)
            if self.scenario in ('behavior', 'delivery'):
                from scripts.acceptance.agent.behavior.runner import sandbox_command
                env['BACKEND_AGENT_SANDBOX_STATE_MASTER_KEY'] = base64.b64encode(secrets.token_bytes(32)).decode()
                command = sandbox_command(ROOT, self.directory, frozen, java)
            app = self.launch_backend(env, command)
            token = self.login('agent-test')
            other = self.login('agent-outsider')
            from scripts.acceptance.agent.service_settings import exercise as exercise_service_settings
            exercise_service_settings(self, token, other, pg, checks)
            provider_fixture = getattr(self, 'sandbox_environment', {})
            if provider_fixture.get('TEST_E2B_API_KEY'):
                self.call('PUT', '/api/v1/agent/service-settings/e2b', token, {
                    'operationId': str(uuid.uuid4()), 'baseRevision': 3, 'enabled': True,
                    'apiKey': provider_fixture['TEST_E2B_API_KEY'], 'templateId': provider_fixture['TEST_E2B_TEMPLATE_ID'], 'clearCredential': False})
            if self.scenario == 'gemini-stream':
                from scripts.acceptance.agent.gemini_stream import exercise
                model.gemini_stream_test = True
                checks.extend(exercise(self, token, model, web_origin, web_port, browser))
                (self.directory / 'report.json').write_text(json.dumps({'checks': checks, 'browser': browser, 'syntheticModel': True}, indent=2))
                return
            if self.scenario == 'service-settings':
                if browser:
                    self.rich_browser(web_origin, web_port)
                    checks.append('real browser tool settings save/reload/clear with real Java HTTP and PostgreSQL')
                (self.directory / 'report.json').write_text(json.dumps({'checks': checks, 'realHttp': True, 'realDatabase': True, 'realProvider': False}, ensure_ascii=False, indent=2))
                return
            if self.scenario == 'mysql':
                from scripts.acceptance.agent.mysql import exercise as exercise_mysql
                client_env = {**self.environment, 'DONTS_BACKEND_ORIGIN': self.origin}
                web = self.launch(['corepack', 'pnpm', '--filter', '@dontskb/web', 'exec', 'vite',
                                   '--host', '127.0.0.1', '--port', str(web_port), '--strictPort'],
                                  client_env, self.client, 'mysql-web')
                self.wait_http(web_origin, web)
                def browser_mysql(conversation, task, index):
                    self.run(['corepack', 'pnpm', '--filter', '@dontskb/web', 'exec', 'node',
                              'scripts/agent-experience-acceptance.mjs'],
                             {**client_env, 'DONTS_TEST_ORIGIN': web_origin, 'DONTS_TEST_USERNAME': 'agent-test',
                              'DONTS_TEST_PASSWORD': self.password, 'DONTS_TEST_EVIDENCE': str(self.directory),
                              'DONTS_TEST_MYSQL_CONVERSATION': conversation, 'DONTS_TEST_MYSQL_TASK': task,
                              'DONTS_TEST_MYSQL_RUN': str(index)}, self.client, 'mysql-browser-' + str(index), 240)
                exercise_mysql(self, token, pg, self.mysql_runs, browser_mysql, self.sandbox_environment)
                return
            if self.scenario == 'document-workflows':
                from scripts.acceptance.agent.document_workflows import exercise as exercise_workflows
                client_env = {**self.environment, 'DONTS_BACKEND_ORIGIN': self.origin}
                web = self.launch(['corepack', 'pnpm', '--filter', '@dontskb/web', 'exec', 'vite',
                                   '--host', '127.0.0.1', '--port', str(web_port), '--strictPort'],
                                  client_env, self.client, 'document-workflows-web')
                self.wait_http(web_origin, web)
                exercise_workflows(self, token, pg, web_origin, self.sandbox_environment,
                                   self.mysql_runs, self.workflow_cases)
                return
            if self.scenario == 'model-settings':
                from scripts.acceptance.agent.model_settings import exercise as exercise_model_settings
                def restart_model_settings_app():
                    nonlocal app
                    app.terminate()
                    app.wait(timeout=15)
                    app = self.launch_backend(env, command)
                exercise_model_settings(self, token, other, checks, model, pg, restart_model_settings_app)
                if browser:
                    self.rich_browser(web_origin, web_port)
                    for key in ['synthetic-ui-key', 'ui-unsaved-private-key']:
                        for log in self.directory.glob('java*.log'):
                            assert key not in log.read_text()
                        for table in ['agent_tasks', 'agent_events', 'agent_scope_session_state', 'agent_idempotency_operations', 'agent_model_profile_versions', 'agent_model_provider_versions']:
                            assert self.sql(pg, "SELECT count(*) FROM " + table + " t WHERE to_jsonb(t)::text LIKE '%" + key + "%'") == '0'
                (self.directory / 'report.json').write_text(json.dumps({'checks':checks,'syntheticModel':True,'realModelVerified':False,'apiStyle':'responses'},ensure_ascii=False,indent=2))
                return
            self.call('POST', '/api/v1/captures', token, {'clientOperationId': str(uuid.uuid4()), 'rawText': '外部请求不允许携带未定义字段', 'unknownField': 'agent'}, status=400)
            if self.scenario == 'behavior':
                from scripts.acceptance.agent.behavior.runner import exercise
                exercise(self, model, pg)
                return
            self.configure_test_model(token, model)
            if self.scenario == 'delivery':
                from scripts.acceptance.agent.delivery import exercise
                model.delivery_scenario = True
                exercise(self, token, checks, model)
                return
            if self.scenario == 'queue':
                from scripts.acceptance.agent.queue import exercise, new_chat, start_active
                model.queue_gate = threading.Event()
                try:
                    exercise(self, token, other, checks, model.queue_gate)
                    if browser:
                        model.queue_gate.clear()
                        conversation = new_chat(self, token)
                        active = start_active(self, token, conversation)
                        self.rich_browser(web_origin, web_port, conversation)
                        model.queue_gate.set()
                        completed = self.task(token, conversation, active['id'], 'completed')
                        assert completed['goalRevision'] == active['goalRevision'] + 1
                        checks.append('desktop and mobile Chromium queue, edit, withdraw, refresh and apply through real Java')
                finally:
                    model.queue_gate.set()
                (self.directory / 'report.json').write_text(json.dumps({'checks': checks, 'syntheticModel': True}, indent=2))
                return
            if self.scenario == 'delegation':
                from scripts.acceptance.agent.delegation import exercise
                conversation = exercise(self, token, other, checks, model)
                if browser:
                    self.rich_browser(web_origin, web_port, conversation)
                    checks.append('browser opened and reloaded both child outcomes in the original conversation')
                (self.directory / 'report.json').write_text(json.dumps({'checks': checks, 'syntheticModel': True}, indent=2))
                return
            if self.scenario == 'github-mcp':
                from scripts.acceptance.agent.github_mcp import exercise as exercise_github_mcp
                report = exercise_github_mcp(self, token, other)
                (self.directory / 'report.json').write_text(json.dumps(report, indent=2))
                return
            if self.scenario in {'memory', 'memory-consolidation'}:
                if self.scenario == 'memory':
                    from scripts.acceptance.agent.layered_memory import exercise
                    exercise(self, token, other, checks)
                else:
                    from scripts.acceptance.agent.memory_consolidation import exercise
                    def restart_memory_worker():
                        nonlocal app
                        app.terminate()
                        app.wait(timeout=15)
                        app = self.launch_backend(env, command)
                    exercise(self, token, other, checks, pg, model, restart_memory_worker, until)
                digest = hashlib.sha256()
                with frozen.open('rb') as jar:
                    for chunk in iter(lambda: jar.read(1024 * 1024), b''):
                        digest.update(chunk)
                (self.directory / 'report.json').write_text(json.dumps({
                    'checks': checks, 'realHttp': True, 'realDatabase': True, 'syntheticModel': True, 'jarSha256': digest.hexdigest(),
                }, ensure_ascii=False, indent=2))
                return
            if self.scenario == 'sandbox':
                from scripts.acceptance.agent.sandbox import exercise as exercise_sandbox
                from test_agent_sandbox import verification_report,browser_checks
                def restart_sandbox_app(hard=False):
                    nonlocal app
                    if hard:app.kill()
                    else:app.terminate()
                    app.wait(timeout=15)
                    app=self.launch_backend(env,command)
                result=exercise_sandbox(self,token,other,checks,pg,restart_sandbox_app,self.real_e2b,self.sandbox_environment.get('TEST_E2B_API_KEY'))
                assert not getattr(model,'sandbox_fixture_errors',[]), 'Synthetic model fixture failed; blocked task cannot count as the intended negative assertion'
                if browser:
                    client_env={**self.environment,'DONTS_BACKEND_ORIGIN':self.origin}
                    web=self.launch(['corepack','pnpm','--filter','@dontskb/web','exec','vite','--host','127.0.0.1','--port',str(web_port),'--strictPort'],client_env,self.client,'sandbox-web')
                    self.wait_http(web_origin,web)
                    self.run(['corepack','pnpm','--filter','@dontskb/web','exec','node','scripts/agent-sandbox-acceptance.mjs'],{**client_env,'DONTS_TEST_ORIGIN':web_origin,'DONTS_TEST_USERNAME':'agent-test','DONTS_TEST_PASSWORD':self.password,'DONTS_TEST_EVIDENCE':str(self.directory),'DONTS_TEST_CODE_CONVERSATION':result['conversation'],'DONTS_TEST_CODE_INITIAL_CONVERSATION':result.get('initialConversation',''),'DONTS_TEST_CODE_CONFLICT':result.get('conflictConversation',''),'DONTS_TEST_REAL_SANDBOX':str(result['realSandboxVerified']).lower(),'DONTS_TEST_REAL_MODEL':str(self.real_model).lower()},self.client,'sandbox-browser',240)
                    checks.extend(browser_checks(self.directory))
                report=verification_report(result['realSandboxVerified'],self.real_model,checks)
                report['jarSha256']=hashlib.sha256(frozen.read_bytes()).hexdigest()
                (self.directory/'report.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n')
                return
            if self.scenario != 'conversation':
                raise ValueError('Unknown Agent scenario: ' + self.scenario)
            operation = str(uuid.uuid4())
            conversation = self.call('POST', '/api/v1/agent/conversations', token, {'operationId': operation}, 201)['id']
            assert self.call('POST', '/api/v1/agent/conversations', token, {'operationId': operation}, 201)['id'] == conversation
            self.call('GET', f'/api/v1/agent/conversations/{conversation}/snapshot', other, status=404)
            self.call('GET', f'/api/v1/agent/conversations/{conversation}/events?after=0', status=401)
            self.post_message(token, conversation, {'operationId': str(uuid.uuid4()), 'content': ' ', 'ownerId': 'forged'}, 400)
            from scripts.acceptance.agent.streaming import exercise as exercise_streaming
            from scripts.acceptance.agent.execution import exercise as exercise_execution
            show_stream = None
            if browser:
                def show_stream(chat):
                    self.rich_browser(web_origin, web_port, chat)
            exercise_streaming(self, token, checks, model, show_stream)
            exercise_execution(self, token, other, checks, pg)
            task_op = str(uuid.uuid4())
            first = self.submit(token, conversation, '解释任务快照', task_op)
            assert self.submit(token, conversation, '解释任务快照', task_op)['id'] == first['id']
            complete = self.task(token, conversation, first['id'], 'completed')
            assert complete['answer'] and complete['modelRequests'] == 1
            for kind in ['agent', 'auto', 'answer', 'research', 'edit', 'collect', 'action']:
                self.post_message(token, conversation,
                    {'operationId': str(uuid.uuid4()), 'content': '拒绝已移除任务类型字段', 'kind': kind}, 400)
            self.post_message(token, conversation,
                {'operationId': str(uuid.uuid4()), 'goal': '拒绝已移除goal字段'}, 400)
            assert 'kind' not in complete and 'requestedKind' not in complete and 'outcome' not in complete
            assert isinstance(complete.get('deliveries'), list)
            assert self.sql(pg, "SELECT count(*) FROM agent_events WHERE kind='kind_resolved'") == '0'
            checks.append('unified v2 message admission: kind/goal fields rejected, task omits kind/outcome and exposes deliveries, no classifier request/event')
            recall = self.submit(token, conversation, 'RECALL 前一个问题')
            self.task(token, conversation, recall['id'], 'completed')
            truncated = self.submit(token, conversation, 'TRUNCATED')
            assert self.task(token, conversation, truncated['id'], 'blocked').get('answer') is None
            assert self.sql(pg, "SELECT count(*) FROM agent_scope_session_state WHERE state_data LIKE '%synthetic-contract-only%'") == '0'
            checks.append('real authenticated HTTP admission, owner isolation, idempotency and Harness/JDBC answer')
            self.exercise_status_query(token, conversation, checks)
            # This is the real MVC SSE socket, not a response fixture or intercepted browser request.
            request = urllib.request.Request(self.origin + f'/api/v1/agent/conversations/{conversation}/events?after=0',
                                             headers={'Authorization': 'Bearer ' + token, 'Accept': 'text/event-stream'})
            sequences = []
            with urllib.request.urlopen(request, timeout=15) as stream:
                assert stream.headers['Content-Type'].startswith('text/event-stream')
                while True:
                    raw = stream.readline()
                    if not raw:
                        raise RuntimeError('SSE ended before retained result')
                    line = raw.decode().strip()
                    if not line:
                        continue
                    if line.startswith('data:'):
                        event = json.loads(line[5:].strip())
                        if 'kind' in event:
                            assert event['schemaVersion'] == 2, event
                            sequences.append(event['sequence'])
                            assert 'ownerId' not in event and 'sessionDigest' not in event
                            if event['kind'] == 'result':
                                break
            assert sequences == list(range(1, sequences[-1] + 1))
            after = self.snapshot(token, conversation)['sequence']
            assert self.call('GET', f'/api/v1/agent/conversations/{conversation}/events?after={after+1}', token, status=409) == 'agent_resync_required'
            checks.append('real authenticated SSE ordered replay, observer disconnect and future-cursor resync')
            slow = self.submit(token, conversation, 'SLOW 取消测试')
            self.task(token, conversation, slow['id'], 'running')
            queued = self.submit(token, conversation, '排队问题')
            assert queued['status'] == 'queued'
            stopped = self.call('POST', f'/api/v1/agent/tasks/{slow["id"]}/cancel', token)
            assert stopped['status'] in ['stopping', 'cancelled']
            cancelled = self.task(token, conversation, slow['id'], 'cancelled')
            assert cancelled.get('answer') is None
            self.task(token, conversation, queued['id'], 'completed')
            steer_task = self.submit(token, conversation, 'SLOW 原始目标')
            self.task(token, conversation, steer_task['id'], 'running')
            steer_action = {
                'operationId': str(uuid.uuid4()),
                'action': 'steer',
                'targetTaskId': steer_task['id'],
                'expectedGoalRevision': 1,
                'content': '只给出一句总结',
            }
            steered_accepted = self.post_message(token, conversation, steer_action)
            assert steered_accepted['resolution'] == 'task_steered'
            steered = steered_accepted['task']
            assert steered['goalRevision'] == 2
            steered_replay = self.post_message(token, conversation, steer_action)
            assert steered_replay['resolution'] == 'task_steered' and steered_replay['task']['goalRevision'] == 2
            new_result = self.task(token, conversation, steer_task['id'], 'completed')
            assert new_result['goalRevision'] == 2 and new_result['modelRequests'] >= 1
            checks.append('real explicit steering fences old output, advances goal revision and preserves task identity')
            failure = self.submit(token, conversation, 'FAIL')
            blocked = self.task(token, conversation, failure['id'], 'blocked')
            assert 'synthetic-sensitive-provider-error' not in json.dumps(blocked)
            checks.append('real queue ordering, framework cancellation acknowledgement and safe provider failure')
            revoked = self.submit(token, conversation, 'SLOW 会话撤销测试')
            self.task(token, conversation, revoked['id'], 'running')
            self.call('POST', '/api/v1/auth/logout', token)
            token = self.login('agent-test')
            assert self.task(token, conversation, revoked['id'], 'blocked')['blocker'] == 'session_revoked'
            checks.append('real Redis-backed initiating-session revocation stops background execution')
            interrupted = self.submit(token, conversation, 'SLOW 进程重启')
            until(lambda: next((value for value in self.snapshot(token, conversation)['tasks'] if value['id'] == interrupted['id'] and value['modelRequests'] >= 1 and value.get('currentText')), None))
            os.killpg(app.pid, signal.SIGKILL)
            app.wait(timeout=10)
            # Advance only this owned run's lease deadline, then restart the real JVM against unchanged PG/Redis.
            self.sql(pg, "UPDATE agent_runs SET lease_until=now()-interval '1 second' WHERE task_id='" + interrupted['id'] + "'")
            self.launch_backend(env, command)
            restored = self.task(token, conversation, interrupted['id'], 'blocked')
            assert restored['blocker'] == 'execution_interrupted'
            assert restored['modelRequests'] >= 1
            checks.append('real JAR restart preserves task, partial output, budget and blocked unknown outcome')
            resume_input = {
                'operationId': str(uuid.uuid4()),
                'action': 'resume',
                'targetTaskId': interrupted['id'],
                'expectedGoalRevision': restored['goalRevision'],
            }
            resumed_accepted = self.post_message(token, conversation, resume_input)
            assert resumed_accepted['resolution'] == 'task_resumed' and resumed_accepted['task']['id'] == interrupted['id']
            resumed = self.task(token, conversation, interrupted['id'], 'completed')
            assert resumed['authorization'] == 2 and resumed['modelRequests'] >= restored['modelRequests']
            resumed_replay = self.post_message(token, conversation, resume_input)
            assert resumed_replay['resolution'] == 'task_resumed' and resumed_replay['task']['id'] == interrupted['id']
            checks.append('explicit resume reopens framework task checkpoint with new authorization and cumulative usage')
            self.sql(pg, "DELETE FROM agent_events WHERE conversation_id='" + conversation + "'")
            assert self.call('GET', f'/api/v1/agent/conversations/{conversation}/events?after=0', token, status=409) == 'agent_resync_required'
            assert self.snapshot(token, conversation)['tasks'][0]['answer'] == complete['answer']
            checks.append('expired event prefix requires snapshot and retains authoritative answer')
            for logfile in self.directory.glob('java-*.log'):
                assert 'synthetic-contract-only' not in logfile.read_text(), 'Model credentials must never enter application logs'
            for table in ['agent_tasks', 'agent_events', 'agent_scope_session_state']:
                assert self.sql(pg, "SELECT count(*) FROM " + table + " t WHERE to_jsonb(t)::text LIKE '%synthetic-contract-only%'") == '0', 'Model credentials must never enter persisted Agent state'
            checks.append('model credentials absent from API, application logs, task/event and framework state rows')

            (self.directory / 'report.json').write_text(json.dumps({'checks': checks, 'apiStyle': self.api_style, 'syntheticModel': True,
                'realModelVerified': False, 'realMcpVerified': False}, ensure_ascii=False, indent=2))
        finally:
            model.shutdown()
            model.server_close()
            mcp.shutdown()
            mcp.server_close()

    def rich_browser(self, web_origin, web_port, conversation=None):
        client_env = {**self.environment, 'DONTS_BACKEND_ORIGIN': self.origin}
        vite_config = self.directory / 'vite-agent.config.mjs'
        vite_config.write_text('import config from ' + json.dumps((self.client / 'apps/web/vite.config.ts').as_uri())
            + '; export default {...config, cacheDir: ' + json.dumps(str(self.directory / 'vite-cache')) + '};\n')
        web = self.launch(['corepack', 'pnpm', '--filter', '@dontskb/web', 'exec', 'vite', '--host', '127.0.0.1',
                           '--port', str(web_port), '--strictPort', '--config', str(vite_config), '--configLoader', 'runner'], client_env, self.client, 'web')
        self.wait_http(web_origin, web)
        script = {
            'conversation': 'agent-native-streaming-acceptance.mjs',
            'service-settings': 'agent-service-settings-acceptance.mjs',
            'delegation': 'agent-delegation-acceptance.mjs',
            'queue': 'agent-queue-acceptance.mjs',
            'gemini-stream': 'agent-gemini-stream-acceptance.mjs',
            'model-settings': 'agent-model-settings-acceptance.mjs',
        }[self.scenario]
        self.run(['corepack', 'pnpm', '--filter', '@dontskb/web', 'exec', 'node', 'scripts/' + script],
            {**client_env, 'DONTS_TEST_ORIGIN': web_origin, 'DONTS_TEST_USERNAME': 'agent-test',
             'DONTS_TEST_PASSWORD': self.password, 'DONTS_TEST_EVIDENCE': str(self.directory),
             'DONTS_TEST_CONVERSATION': conversation or ''}, self.client, 'rich-browser', 180)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--client-root', type=Path, default=ROOT.parent)
    parser.add_argument('--scenario', default='experience', choices=[
        'experience', 'conversation', 'delivery', 'queue', 'model-settings', 'service-settings',
        'behavior', 'gemini-stream', 'delegation', 'github-mcp', 'memory', 'memory-consolidation', 'performance',
    ], help='Run the experience suite (default) or one isolated scenario')
    parser.add_argument('--api-style', choices=['responses'], default='responses')
    parser.add_argument('--reasoning-fixture', choices=['summary-only', 'encrypted'], default='summary-only',
                        help='Explicit synthetic reasoning replay mode; summary-only exercises safe outgoing reasoning projection')
    parser.add_argument('--skip-format-check', action='store_true', help='Skip only Spotless for known unrelated worktree formatting; still run all unit and JDBC tests')
    parser.add_argument('--skip-jdbc', action='store_true', help='Only while rerunning HTTP/browser against an already verified build')
    parser.add_argument('--skip-browser', action='store_true')
    from scripts.acceptance.agent.behavior.cases import CASES
    parser.add_argument('--eval-case', choices=sorted(CASES), help='Run one behavior case')
    parser.add_argument('--eval-api-style', choices=['responses','gemini'], help='Real model protocol for behavior')
    parser.add_argument('--eval-model-file', type=Path, help='Opt in to real requests with a private fixture file')
    parser.add_argument('--eval-rates', type=float, nargs=3, metavar=('INPUT', 'CACHED', 'OUTPUT'),
                        help='USD per million uncached input, cached input and output tokens')
    parser.add_argument('--eval-baseline', type=Path, help='Compare against a behavior report from the same mode')
    args = parser.parse_args()
    if args.scenario == 'github-mcp' and not all(os.environ.get(k) for k in ['TEST_GITHUB_MCP_REPOSITORY','TEST_GITHUB_MCP_TOKEN']):
        parser.error('github-mcp requires an explicitly approved repository and test credential')
    if args.scenario == 'performance':
        if args.skip_jdbc:
            parser.error('--skip-jdbc cannot be used with --scenario performance')
        from test_client import child_environment
        directory = ROOT / '.local/agent-tests' / ('performance-' + secrets.token_hex(6))
        print(f'Agent performance evidence: {directory}', flush=True)
        command = [sys.executable, str(ROOT / 'scripts/agent_performance_acceptance.py'),
                   '--output', str(directory)]
        return subprocess.run(command, cwd=ROOT, env=child_environment(os.environ)).returncode
    SyntheticModel.reasoning_fixture = args.reasoning_fixture
    signal.signal(signal.SIGTERM, stop)
    run_id = secrets.token_hex(6)
    directory = ROOT / '.local/agent-tests' / run_id
    directory.mkdir(parents=True, mode=0o700)
    runtime = AgentRuntime(directory, args.client_root.resolve(), run_id)
    runtime.skip_format_check = args.skip_format_check
    runtime.api_style = args.api_style
    runtime.scenario = args.scenario
    try:
        from scripts.acceptance.agent.behavior.options import configure
        configure(parser, args, runtime)
        if args.scenario == 'experience':
            from scripts.acceptance.agent.experience import exercise
            exercise(args, AgentRuntime, directory)
        else:
            runtime.exercise_agent(not args.skip_jdbc, not args.skip_browser)
        label = 'behavior' if args.scenario == 'behavior' else 'deterministic transport acceptance'
        print(f'Agent {label} passed. Evidence: {directory}')
        return 0
    except (OSError, RuntimeError, AssertionError, subprocess.SubprocessError) as error:
        frames = ' -> '.join(f'{Path(frame.filename).name}:{frame.lineno}' for frame in traceback.extract_tb(error.__traceback__))
        print(f'Agent acceptance failed ({type(error).__name__}): {error}. At {frames}. Evidence: {directory}', file=sys.stderr)
        return 1
    except KeyboardInterrupt:
        return 130
    finally:
        runtime.close()
        for path in directory.glob('*.env'):
            path.unlink()
        (directory / 'donts-backend.jar').unlink(missing_ok=True)


if __name__ == '__main__':
    sys.exit(main())
