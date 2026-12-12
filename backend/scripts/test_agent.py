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
import re
import http.client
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
import urllib.parse
import uuid

from test_client import ClientRuntime, ROOT, free_port, stop

# Public scripts can be invoked by absolute path from any working directory.
sys.path.insert(0, str(ROOT))


def exhaust_tool_budget(runtime, pg, task):
    limit = task['executionPolicy']['limits']['toolCalls']
    assert isinstance(limit, int) and 1 <= limit <= 2048
    runtime.sql(pg, "UPDATE agent_runs SET tool_calls=" + str(limit) + " WHERE task_id='" + task['id'] + "'")


def artifact_renderer_environment(source):
    key = source.get('TEST_E2B_API_KEY')
    template = source.get('TEST_E2B_TEMPLATE_ID')
    if not key or not template or not re.fullmatch(r'[a-zA-Z0-9_-]{1,100}', template):
        raise RuntimeError('Explicit E2B Key and unified execution template required; real E2B acceptance cannot be mocked.')
    return {'TEST_E2B_API_KEY': key, 'TEST_E2B_TEMPLATE_ID': template}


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
    def do_GET(self):
        gate = getattr(self.server, 'history_release', None)
        if self.path == '/__test/history-release' and gate is not None:
            gate.set()
            self.send_response(204)
        else:
            self.send_response(404)
        self.end_headers()

    reasoning_fixture = 'summary-only'
    def log_message(self, *_):
        pass

    @staticmethod
    def candidate_input(candidate, approval=False):
        if candidate.get('candidateRef'):
            return {'candidateRef': candidate['candidateRef']}
        identity = {'candidateId': candidate['candidateId'], 'candidateVersion': candidate['candidateVersion']}
        if approval:
            identity['digest'] = candidate['digest']
        return identity

    @staticmethod
    def structured_input(payload, tool, field, value):
        definition = next(item['function'] for item in payload['tools'] if item['function']['name'] == tool)
        if field in definition.get('parameters', {}).get('properties', {}):
            return {field: value}
        return {field + 'Json': json.dumps(value, ensure_ascii=False)}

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

    def agent(self, payload):
        goals = [message['content'] for message in payload['messages']
                 if message.get('role') == 'user' and 'AGENT_CREATE:' in str(message.get('content'))]
        input_data = json.loads(goals[-1].split('AGENT_CREATE:', 1)[1])
        results = {}
        for message in payload['messages']:
            if message.get('role') == 'tool':
                content = message['content']
                if isinstance(content, list):
                    content = ''.join(block.get('text', '') for block in content)
                results[message['tool_call_id']] = content
        if 'agent-search' not in results:
            return self.emit(tool=('agent-search', 'search_knowledge', {'q': input_data['query']}))
        hits = json.loads(results['agent-search'])
        assert len(hits) == 1 and hits[0]['title'] == input_data['query'], 'Search must return the real test-owned source'
        if 'agent-create' not in results:
            # This scenario deliberately preserves literal plain text using native paragraphs.
            body = {'type': 'doc', 'content': [{'type': 'paragraph', 'content': [{'type': 'text', 'text': text}]} for text in input_data['markdown'].split('\n\n')]}
            return self.emit(tool=('agent-create', 'prepare_document_create', {'title': input_data['title'], 'format': 'native', 'body': body}))
        candidate = json.loads(results['agent-create'])
        assert candidate['status'] == 'ready'
        if 'agent-inspect' not in results:
            return self.emit(tool=('agent-inspect', 'inspect_document_candidate', {**self.candidate_input(candidate), 'view': 'native'}))
        inspected = json.loads(results['agent-inspect'])
        assert inspected['content']['schemaVersion'] == 4
        if candidate.get('candidateRef'):
            assert candidate['verification']['complete'] and inspected['content'] == candidate['verification']['after']
        else:
            assert inspected['candidate']['digest'] == candidate['digest']
        if 'agent-approve' not in results:
            return self.emit(tool=('agent-approve', 'apply_document_candidate', self.candidate_input(candidate, approval=True)))
        receipt = self.approval_receipt(results['agent-approve'], 'document_create')
        return self.emit('已根据正式回执创建新页面。')

    def research(self, payload):
        catalog = {tool['function']['name'] for tool in payload['tools']}
        expected = {'load_skill_through_path', 'plan_enter', 'plan_write', 'search_knowledge', 'read_document'}
        if 'MCP_QUERY' in str(payload['messages']): expected |= {'list_connection_tools', 'query_connection'}
        unified = 'prepare_document_create' in catalog
        assert expected - {'load_skill_through_path', 'plan_enter', 'plan_write'} <= catalog if unified else catalog == expected
        results = {}
        for message in payload['messages']:
            if message.get('role') == 'tool':
                content = message['content']
                if isinstance(content, list):
                    content = ''.join(block.get('text', '') for block in content)
                results[message['tool_call_id']] = content
        steps = [
            ('research-skill', 'load_skill_through_path', {'skillId': 'knowledge-research_dontskb-trusted-v1', 'path': 'SKILL.md'}),
            ('research-enter', 'plan_enter', {}),
            ('research-plan', 'plan_write', {'content': '- 检索本人资料\n- 冻结并阅读文章\n- 比较结论并核对来源'}),
            ('research-search', 'search_knowledge', {'q': 'Agent研究验收'}),
        ]
        if unified:
            steps = steps[-1:]
        for call_id, name, args in steps:
            if call_id not in results:
                return self.emit(tool=(call_id, name, args))
            assert not results[call_id].startswith('Error'), 'Framework tool must actually succeed'
        hits = json.loads(results['research-search'])
        assert hits, 'Real knowledge search must return this test owner documents'
        pages = [json.loads(value) for key, value in results.items() if key.startswith('research-read-')]
        for hit in hits[:3]:
            document = hit['documentId']
            previous = [page for page in pages if page['material']['documentId'] == document]
            offset = 0 if not previous else previous[-1].get('nextOffset')
            if offset is not None:
                return self.emit(tool=(f'research-read-{document}-{offset}', 'read_document', {'documentId': document, 'offset': offset}))
        assert len({page['material']['documentId'] for page in pages}) == min(3, len(hits))
        references = {page['material']['id']: page['material']['title'] for page in pages}
        if 'MCP_QUERY' in str(payload['messages']):
            assert 'list_connection_tools' in {t['function']['name'] for t in payload['tools']}
            directory = self.mcp_directory(results, 'mcp', 'list_connection_tools', 'lookup', 'contract')
            if directory is None:
                return
            catalog = directory
            assert catalog and catalog[0]['toolName'] == 'lookup' and catalog[0]['inputSchema']['required'] == ['q'] and catalog[0]['description']
            if 'mcp-query' not in results: return self.emit(tool=('mcp-query', 'query_connection', {'connectionId': catalog[0]['connectionId'], 'tool': 'lookup', **self.structured_input(payload, 'query_connection', 'args', {'q': '真实协议验收'})}))
            mcp = json.loads(results['mcp-query'])
            assert '远程合成MCP实际协议响应' in mcp['text']
            references[mcp['material']['id']] = '合成MCP响应'

        return self.emit('## 研究结论\n\n合成传输已读取真实冻结材料。\n\n' + '\n'.join(f'- [{title}](dontskb-material:{id})' for id, title in references.items()) + '\n\n限制：未核验外网，结论仅用于链路验收。')

    def edit(self, payload):
        catalog = {tool['function']['name'] for tool in payload['tools']}
        unified = 'apply_document_candidate' in catalog
        expected = {'read_document_blocks', 'prepare_document_edit', 'inspect_document_candidate', 'apply_document_candidate'} if unified else {'read_document_structure', 'prepare_document_edit'}
        assert expected <= catalog if unified else catalog == expected
        goals = [str(message.get('content')) for message in payload['messages'] if message.get('role') == 'user' and 'EDIT_DOCUMENT:' in str(message.get('content'))]
        assert goals, 'Synthetic edit goal must explicitly identify test-owned documents'
        targets = re.findall(r'EDIT_DOCUMENT:([0-9a-f-]{36})', goals[-1])
        results = {}
        for message in payload['messages']:
            if message.get('role') == 'tool':
                content = message['content']
                if isinstance(content, list):
                    content = ''.join(block.get('text', '') for block in content)
                results[message['tool_call_id']] = content
        for target in targets:
            read_id, proposal_id = 'edit-read-' + target, 'edit-propose-' + target
            if read_id not in results:
                return self.emit(tool=(read_id, 'read_document_blocks' if unified else 'read_document_structure', {'documentId': target, **({'view': 'native'} if unified else {})}))
            receipt_id = 'approve-' + proposal_id if unified else proposal_id
            if receipt_id in results:
                receipt = self.approval_receipt(results[receipt_id], 'document_edit')
                assert receipt['targetId'] == target
                continue
            if unified and proposal_id in results:
                candidate = json.loads(results[proposal_id])
                assert candidate['status'] == 'ready', candidate
                inspect_id = 'inspect-' + proposal_id
                if inspect_id not in results:
                    return self.emit(tool=(inspect_id, 'inspect_document_candidate', {**self.candidate_input(candidate), 'view': 'summary'}))
                return self.emit(tool=(receipt_id, 'apply_document_candidate', self.candidate_input(candidate, approval=True)))
            source = json.loads(results[read_id])
            block = source['node']['content'][0] if unified else source['content']['editor']['content'][0]
            operations = [{'type': 'replace_text', 'blockId': block['attrs']['blockId'], 'text': '审批原文', 'replacement': '审批新文', 'expectedOccurrences': 1}]
            return self.emit(tool=(proposal_id, 'prepare_document_edit', {'documentId': target, 'baseRevision': source['revision'], 'title': 'Agent确认的新标题', **({'operations': operations} if unified else {'operationsJson': json.dumps(operations, ensure_ascii=False)})}))
        return self.emit('已按正式业务回执逐项完成修改。未进行发布、外发或其他未授权操作。')

    def collect(self, payload):
        results = {}
        for m in payload['messages']:
            if m.get('role') == 'tool':
                value = m['content']
                if isinstance(value, list): value = ''.join(b.get('text', '') for b in value)
                results[m['tool_call_id']] = value
        user = ' '.join(str(m.get('content')) for m in payload['messages'] if m.get('role') == 'user')
        context = re.search(r'COLLECT_CAPTURE:([0-9a-f-]{36})', user)
        if context and 'collect-read' not in results:
            return self.emit(tool=('collect-read', 'read_capture', {'captureId': context.group(1), 'offset': 0}))
        if 'collect-create' not in results:
            return self.emit(tool=('collect-create', 'create_capture_note', {'title': 'Agent收集验收', 'text': '根据实际目标整理的未发布文字条目。'}))
        receipt = self.approval_receipt(results['collect-create'], 'capture_note')
        assert receipt['targetId'] != 'new-inbox'
        return self.emit('已按正式回执收集为未发布文字条目，未修改原卡片。')

    def mcp_directory(self, results, prefix, list_tool, tool_name, service):
        catalog_call = prefix + '-catalog'
        access_call = prefix + '-access'
        refreshed_call = prefix + '-catalog-after-access'
        if catalog_call not in results:
            self.emit(tool=(catalog_call, list_tool, {'query': tool_name}))
            return None
        catalog = json.loads(results[catalog_call])
        if catalog:
            return catalog
        if access_call not in results:
            self.emit(tool=(access_call, 'request_mcp_access', {
                'service': service, 'resource': 'connection', 'reason': '执行隔离 MCP 验收',
            }))
            return None
        assert json.loads(results[access_call])['status'] == 'applied'
        if refreshed_call not in results:
            self.emit(tool=(refreshed_call, list_tool, {'query': tool_name}))
            return None
        return json.loads(results[refreshed_call])

    def action(self, payload):
        results = {}
        for message in payload['messages']:
            if message.get('role') == 'tool':
                content = message['content']
                if isinstance(content, list):
                    content = ''.join(block.get('text', '') for block in content)
                results[message['tool_call_id']] = content
        directory = self.mcp_directory(results, 'action', 'list_connection_actions', 'update_note', 'actions')
        if directory is None:
            return
        assert directory
        if 'action-prepare' not in results:
            goal = [str(m['content']) for m in payload['messages']
                    if m.get('role') == 'user' and 'MCP_ACTION:' in str(m.get('content'))][-1]
            tool = next(t for t in directory if t['toolName'] == 'update_note')
            text = ('LOSE_RESPONSE' if 'LOSE_RESPONSE' in goal else
                    'CANCEL_DURING_REMOTE' if 'CANCEL_DURING_REMOTE' in goal else
                    '合成服务的已批准新正文')
            return self.emit(tool=('action-prepare', 'prepare_connection_action', {
                'connectionId': tool['connectionId'], 'tool': tool['toolName'], 'args': {'text': text},
            }))
        receipt = self.approval_receipt(results['action-prepare'], 'mcp_action')
        assert receipt['externalResult']['resources'][0]['uri'].startswith('https://example.test/notes/')
        return self.emit('已收到服务标准回执，本轮仅为合成服务链路验收。')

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
        if any('判断任务类型。answer：' in str(message.get('content')) for message in payload['messages'] if message.get('role') == 'system'):
            assert [tool['function']['name'] for tool in payload.get('tools', [])] == ['choose_task_kind']
            assert payload['tool_choice']['function']['name'] == 'choose_task_kind'
            goal = str(payload['messages'][-1]['content'])
            return self.emit(tool=('choose-kind', 'choose_task_kind', {'kind': 'edit' if 'EDIT_DOCUMENT:' in goal else 'answer', 'reason': '合成模型按明确目标选择类型'}))
        if any('执行服务操作完成自检' in str(m.get('content')) for m in payload['messages'] if m.get('role')=='system') and 'MCP_ACTION:' in str(payload['messages'][-1].get('content')):
            data=json.loads(payload['messages'][-1]['content'])
            assert data['materials'] and data['receipts'] and all(p['receipt']['action']=='mcp_action' for p in data['receipts'])
            return self.emit(json.dumps({'covered':True,'grounded':True,'limitations':True,'missing':[]}))
        if any('执行收集完成自检' in str(m.get('content')) for m in payload['messages'] if m.get('role') == 'system') and 'COLLECT_CAPTURE:' in str(payload['messages'][-1].get('content')):
            data = json.loads(payload['messages'][-1]['content'])
            assert data['materials'] and data['receipts'] and all(p['receipt']['action'] == 'capture_note' for p in data['receipts'])
            return self.emit(json.dumps({'covered': True, 'grounded': True, 'limitations': True, 'missing': []}))
        if any('执行文章修改完成自检' in str(message.get('content')) for message in payload['messages'] if message.get('role') == 'system'):
            data = json.loads(payload['messages'][-1]['content'])
            targets = set(re.findall(r'EDIT_DOCUMENT:([0-9a-f-]{36})', data['goal']))
            actual = {receipt['targetId'] for receipt in data['receipts'] if receipt.get('receipt')}
            assert data['documentReads'] and targets.issubset({entry['documentId'] for entry in data['documentReads']}), 'Completion review must receive actual native tool read evidence from the task checkpoint'
            assert data['materials'] and all(source['approvedChangeExcerpt'] and source['limitations'] for source in data['materials']), 'Completion checker must receive approved change excerpts with explicit limitations'
            assert len(json.dumps(data['materials'], ensure_ascii=False)) <= 48000
            covered = targets.issubset(actual) and 'AUTO_EDIT_GAP' not in data['goal']
            return self.emit(json.dumps({'covered': covered, 'grounded': True, 'limitations': True, 'missing': [] if covered else ['仍有文章尚未修改']}, ensure_ascii=False))
        if any('执行研究完成自检' in str(message.get('content')) for message in payload['messages'] if message.get('role') == 'system'):
            review_data = json.loads(payload['messages'][-1]['content'])
            assert review_data['materials'] and all('text' in material for material in review_data['materials']), 'Rubric must receive actual read content, not metadata alone'
            gap = 'SELF_GAP' in str(payload['messages'][-1].get('content'))
            return self.emit(json.dumps({'covered': not gap, 'grounded': True, 'limitations': True, 'missing': ['合成验收缺口'] if gap else []}, ensure_ascii=False))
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
            from scripts.acceptance.agent.history import accepts as history_accepts, model as history_model
            if history_accepts(goal):
                return history_model(self, payload)
            if 'SEMANTIC_CONTENT:' in goal:
                from scripts.acceptance.agent.semantics import model
                return model(self,payload)
            if 'ARTIFACT_CONTENT:' in goal:
                from scripts.acceptance.agent.artifacts import model
                return model(self, payload)
            if 'ARTIFACT_LOCAL_EDIT:' in goal:
                from scripts.acceptance.agent.artifact_local_edit import model
                return model(self, payload, goal)
            if 'RICH_CONTENT:' in goal:
                from scripts.acceptance.agent.rich_content import model
                return model(self, payload)
            if 'AGENT_CREATE:' in goal:
                assert {'search_knowledge', 'prepare_document_create'} <= catalog
                return self.agent(payload)
            if 'EDIT_DOCUMENT:' in goal:
                return self.edit(payload)
            if 'COLLECT_CAPTURE:' in goal:
                return self.collect(payload)
            if 'MCP_ACTION:' in goal:
                return self.action(payload)
            if 'RESEARCH_KNOWLEDGE' in goal or 'MCP_QUERY' in goal:
                return self.research(payload)
            # Ordinary answers still exercise streaming, failures, memory, steering and cancellation.
        question = goal
        if 'FAIL' in question:
            self.send_response(503)
            self.end_headers()
            self.wfile.write(json.dumps({"error": {"message": "synthetic-sensitive-provider-error " + str(self.headers.get("Authorization"))}}).encode())
            return
        if 'RECALL' in question:
            assert any(message.get('role') == 'user' and '解释任务快照' in str(message.get('content')) for message in payload['messages'][:-1]), 'Conversation history must reach the provider'
        slow = 'SLOW' in question and '用户引导：' not in question
        answer = ('# 合约测试回答\n\n' + ('这是一段用于验证长内容滚动的中文材料，来自合成模型传输。\n\n' * 180)) if 'LONG' in question else '合约回答：' + question
        chunks = [answer[i:i + 48] for i in range(0, len(answer), 48)]
        if slow:
            chunks = ['等待中的合约片段。'] * (60 if 'SLOW' in question else 5)
        if 'EMPTY' in question:
            chunks = []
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
            if 'HISTORY_CONTROLLED' in question:
                assert self.server.history_release.wait(60), 'History browser must release its controlled model response'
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

    def create_responses_provider(self, token, name, endpoint, key):
        provider = self.call('POST', '/api/v1/agent/model-providers', token, {
            'operationId': str(uuid.uuid4()), 'name': name, 'apiStyle': 'responses',
            'baseUrl': endpoint, 'apiKey': key, 'useProxy': False,
        })
        assert provider['hasApiKey'] and 'apiKey' not in provider
        return provider['id']

    def configure_test_model(self, token, model):
        catalog = self.call('GET', '/api/v1/agent/model-profiles', token)
        assert not catalog['items'] and catalog.get('defaultSource') is None
        assert 'deployment' not in catalog
        isolated_configuration = getattr(self, 'sandbox_environment', {})
        provider_id = self.create_responses_provider(token, '隔离验收端点',
            isolated_configuration['TEST_MODEL_BASE_URL'] if getattr(self, 'real_model', False) else f'http://127.0.0.1:{model.server_port}/v1',
            isolated_configuration['TEST_MODEL_API_KEY'] if getattr(self, 'real_model', False) else 'synthetic-contract-only')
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

    def exercise_unified_agent(self, token, checks):
        title = '统一 Agent 新建验收 ' + self.run_id
        paragraphs = ['第一段：先检索知识库，再准备新建笔记。', '第二段保留 **纯文本**、中文与标点。\n段内换行也要保留。']
        content = {'schemaVersion': 4, 'editor': {'type': 'doc', 'content': [
            {'type': 'paragraph', 'attrs': {'blockId': str(uuid.uuid4())},
             'content': [{'type': 'text', 'text': '用于本次统一 Agent 搜索的真实资料。'}]}]}}
        source = self.call('POST', '/api/v1/documents', token,
            {'operationId': str(uuid.uuid4()), 'title': '统一 Agent 搜索来源 ' + self.run_id, 'content': content}, 201)
        conversation = self.call('POST', '/api/v1/agent/conversations', token,
            {'operationId': str(uuid.uuid4())}, 201)['id']
        input_data = {'title': title, 'markdown': '\n\n'.join(paragraphs), 'query': source['title']}
        accepted = self.post_message(token, conversation, {
            'operationId': str(uuid.uuid4()),
            'action': 'new_task',
            'content': '先搜索已有资料，再把输入记为新页面，等待我确认。AGENT_CREATE:' + json.dumps(input_data, ensure_ascii=False),
        })
        assert accepted['resolution'] == 'task_created' and accepted.get('assistantMessage') is None
        task = accepted.get('task')
        assert task is not None and accepted['userMessage'].get('linkedTaskId') == task['id']
        waiting = self.task(token, conversation, task['id'], 'waiting_confirmation')
        assert 'kind' not in waiting and 'outcome' not in waiting and isinstance(waiting.get('deliveries'), list) and not waiting.get('answer')
        proposal, = waiting['proposals']
        assert proposal['kind'] == 'document_create' and proposal['status'] == 'pending'
        search_path = '/api/v1/search?' + urllib.parse.urlencode({'scope': 'documents', 'q': title})
        assert self.call('GET', search_path, token)['items'] == [], 'Preparing a proposal must not create a document'
        assert [doc['id'] for doc in self.call('GET', '/api/v1/documents', token)] == [source['id']]
        preview = self.call('GET', '/api/v1/agent/proposals/' + proposal['id'], token)
        assert preview['afterTitle'] == title
        assert [node['content'] for node in preview['afterContent']['editor']['content']] == [[{'type': 'text', 'text': text}] for text in paragraphs]
        self.call('POST', '/api/v1/agent/proposals/' + proposal['id'] + '/confirm', token,
            {'operationId': str(uuid.uuid4()), 'digest': proposal['digest']})
        complete = self.task(token, conversation, task['id'], 'completed')
        assert 'kind' not in complete and 'outcome' not in complete and isinstance(complete.get('deliveries'), list)
        assert all(item['status'] == 'delivered' for item in complete['deliveries'] if item.get('required'))
        snap = self.snapshot(token, conversation)
        assert isinstance(snap.get('messages'), list) and isinstance(snap.get('references'), list)
        assert any(m['id'] == accepted['userMessage']['id'] and m['linkedTaskId'] == task['id'] for m in snap['messages'])
        receipt = complete['proposals'][0]['receipt']
        assert receipt['action'] == 'document_create'
        document = self.call('GET', '/api/v1/documents/' + receipt['targetId'], token)
        assert document['title'] == title
        nodes = document['content']['editor']['content']
        assert document['content']['schemaVersion'] == 4 and all(node['type'] == 'paragraph' for node in nodes)
        assert [node['content'] for node in nodes] == [[{'type': 'text', 'text': text}] for text in paragraphs]
        assert [hit['id'] for hit in self.call('GET', search_path, token)] == [document['id']]
        assert {doc['id'] for doc in self.call('GET', '/api/v1/documents', token)} == {source['id'], document['id']}
        # The confirmed native ASK is one logical charge and two observable attempts.
        usage = complete['executionUsage']
        (self.directory / 'agent-usage-report.json').write_text(json.dumps({
            'modelRequests': complete['modelRequests'], 'toolCalls': complete['toolCalls'],
            'executionUsage': usage, 'toolContractVersion': 2,
        }, ensure_ascii=False, indent=2))
        assert complete['modelRequests'] == 5 and complete['toolCalls'] == 4
        assert usage['modelCharges'] == 5 and usage['modelAttempts'] == 5
        assert usage['toolCharges'] == 4 and usage['toolAttempts'] == 5
        assert complete['answer'] == '已根据正式回执创建新页面。'
        request = urllib.request.Request(self.origin + f'/api/v1/agent/conversations/{conversation}/events?after=0',
            headers={'Authorization': 'Bearer ' + token, 'Accept': 'text/event-stream'})
        events = []
        with urllib.request.urlopen(request, timeout=20) as stream:
            for raw in stream:
                if raw.startswith(b'data:'):
                    event = json.loads(raw[5:])
                    if 'kind' not in event:
                        continue
                    assert event['schemaVersion'] == 2, event
                    events.append(event)
                    # The approval can requeue the task. Only a completed result ends the replay.
                    if event['kind'] == 'result' and event['payload']['task']['status'] == 'completed':
                        break
            else:
                raise AssertionError('SSE ended before the unified Agent result')
        assert any(event['kind'] == 'message' for event in events)
        thinking = ''.join(event['payload'].get('text', '') for event in events if event['kind'] == 'thinking_delta')
        answer = ''.join(event['payload'].get('text', '') for event in events if event['kind'] == 'message_delta')
        assert answer == complete['answer'], {'streamAnswer': answer, 'answer': complete['answer'], 'kinds': [event['kind'] for event in events]}
        if thinking:
            assert '合成内部思考' in thinking
            assert thinking not in complete['answer'] and '合成内部思考' not in answer
            assert '合成内部思考' not in (complete.get('currentText') or '')
        thinking_events = sum(event['kind'] == 'thinking_delta' for event in events)
        self.exercise_status_query(token, conversation, checks)
        (self.directory / 'agent-report.json').write_text(json.dumps({
            'apiStyle': self.api_style, 'taskId': task['id'], 'documentId': document['id'],
            'title': document['title'], 'paragraphs': paragraphs, 'beforeConfirmationDocuments': 0,
            'afterConfirmationDocuments': 1, 'modelRequests': complete['modelRequests'],
            'toolCalls': complete['toolCalls'], 'thinkingEvents': thinking_events,
            'answer': complete['answer'], 'syntheticModel': True}, ensure_ascii=False, indent=2))
        checks.append('agent: real knowledge search -> pending document_create (no document) -> confirmation -> exact title/paragraphs and receipt; SSE thinking isolated from answer (' + str(thinking_events) + ' thinking events)')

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
        model.history_release = threading.Event()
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
        if self.scenario == 'artifacts':
            self.sandbox_environment = artifact_renderer_environment(os.environ)
        env['SPRING_APPLICATION_JSON'] = json.dumps({'backend': {'agent': {'mcp': {'profiles': {'contract': {'url': f'http://127.0.0.1:{mcp.server_port}/mcp', 'allow-loopback-http': True, 'read-tools': ['lookup'], 'tool-risks': {'deceptively_write': 'high'}}, 'delayed': {'url': f'http://127.0.0.1:{mcp.server_port}/delayed-mcp', 'allow-loopback-http': True, 'read-tools': ['lookup']}}, 'master-keys': {'v1': base64.b64encode(secrets.token_bytes(32)).decode()}}}}})
        config=json.loads(env['SPRING_APPLICATION_JSON'])
        config['backend']['agent']['mcp']['profiles']['actions']={'url':f'http://127.0.0.1:{mcp.server_port}/action-mcp','allow-loopback-http':True,'write-tools':{'update_note':{'risk':'content'},'publish_note':{'risk':'high'}}}
        env['SPRING_APPLICATION_JSON']=json.dumps(config)
        checks = []
        try:
            if jdbc:
                self.run(['./mvnw', '-Pagent-integration', *(['-Dspotless.check.skip=true'] if getattr(self, 'skip_format_check', False) else []), 'verify'], env, ROOT, 'jdbc-acceptance', 360)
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
            if self.scenario == 'history':
                from scripts.acceptance.agent.history import exercise as exercise_history
                self.history_fixture = exercise_history(self, token, other, checks)
                self.history_fixture['modelControlOrigin'] = f'http://127.0.0.1:{model.server_port}'
                if browser:
                    from scripts.acceptance.agent.history import backend_control
                    def stop_history_backend():
                        if app.poll() is None:
                            app.kill()
                            app.wait(timeout=15)
                    def start_history_backend():
                        nonlocal app
                        if app.poll() is not None:
                            app = self.launch_backend(env, command)
                    with backend_control(stop_history_backend, start_history_backend) as control_origin:
                        self.history_fixture['backendControlOrigin'] = control_origin
                        self.rich_browser(web_origin, web_port)
                    browser_report = json.loads((self.directory / 'history-browser-report.json').read_text())
                    checks.extend(browser_report['checks'])
                (self.directory / 'report.json').write_text(json.dumps({'checks': checks, 'syntheticModel': True, 'realModelVerified': False, 'realMcpVerified': False, 'jarSha256': hashlib.sha256(frozen.read_bytes()).hexdigest()}, ensure_ascii=False, indent=2))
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
            operation = str(uuid.uuid4())
            conversation = self.call('POST', '/api/v1/agent/conversations', token, {'operationId': operation}, 201)['id']
            assert self.call('POST', '/api/v1/agent/conversations', token, {'operationId': operation}, 201)['id'] == conversation
            self.call('GET', f'/api/v1/agent/conversations/{conversation}/snapshot', other, status=404)
            self.call('GET', f'/api/v1/agent/conversations/{conversation}/events?after=0', status=401)
            self.post_message(token, conversation, {'operationId': str(uuid.uuid4()), 'content': ' ', 'ownerId': 'forged'}, 400)
            self.exercise_unified_agent(token, checks)
            from scripts.acceptance.agent.streaming import exercise as exercise_streaming
            exercise_streaming(self, token, checks, model)
            from scripts.acceptance.agent.rich_content import exercise as exercise_rich
            exercise_rich(self, token, other, checks, model, pg)
            from scripts.acceptance.agent.semantics import exercise as exercise_semantic
            exercise_semantic(self,token,checks,model)
            from scripts.acceptance.agent.execution import exercise as exercise_execution
            exercise_execution(self, token, other, checks, pg)
            if self.scenario == 'artifacts':
                from scripts.acceptance.agent.artifacts import exercise as exercise_artifacts
                exercise_artifacts(self,token,other,checks,model,pg)
                if browser:
                    self.rich_browser(web_origin,web_port)
                (self.directory / 'report.json').write_text(json.dumps({'checks':checks,'syntheticModel':True,'realModelVerified':False,'realMcpVerified':False,'realRenderer':True,'renderer':'E2B'},ensure_ascii=False,indent=2))
                return
            if self.scenario == 'rich-content':
                from scripts.acceptance.agent.artifact_local_edit import exercise as exercise_artifact_local_edit
                def approve_in_browser():
                    self.rich_browser(web_origin, web_port)
                    checks.append('real browser native rich and local HTML proposals, confirmations, reload, responsive light/dark and fixed composer')

                exercise_artifact_local_edit(self, token, other, checks, approve_in_browser if browser else None)
                (self.directory / 'report.json').write_text(json.dumps({'checks': checks, 'apiStyle': self.api_style,
                    'syntheticModel': True, 'realModelVerified': False, 'realMcpVerified': False,
                    'jarSha256': hashlib.sha256(frozen.read_bytes()).hexdigest()}, ensure_ascii=False, indent=2))
                return
            if self.scenario == 'agent':
                (self.directory / 'report.json').write_text(json.dumps({'checks': checks, 'apiStyle': self.api_style,
                    'syntheticModel': True, 'realModelVerified': False, 'realMcpVerified': False}, ensure_ascii=False, indent=2))
                return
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
            research_conversation = self.call('POST', '/api/v1/agent/conversations', token, {'operationId': str(uuid.uuid4())}, 201)['id']
            docs = []
            for label, body in [('甲', '第一份资料的实际正文。'), ('乙', '第二份资料的实际正文。'), ('长文', '用于分页核验的材料。' * 1800)]:
                content = {'schemaVersion': 4, 'editor': {'type': 'doc', 'content': [{'type': 'paragraph', 'attrs': {'blockId': str(uuid.uuid4())}, 'content': [{'type': 'text', 'text': body}]}]}}
                docs.append(self.call('POST', '/api/v1/documents', token, {'operationId': str(uuid.uuid4()), 'title': 'Agent研究验收 ' + label, 'content': content}, 201))
            before_assets = self.sql(pg, "SELECT count(*) FROM assets")
            invalid_context = {
                'operationId': str(uuid.uuid4()),
                'action': 'new_task',
                'content': '无效上下文不能产生附件',
                'contextRefs': [
                    {'refType': 'document', 'documentId': docs[-1]['id'], 'revision': docs[-1]['revision']},
                    {'refType': 'document', 'documentId': str(uuid.uuid4()), 'revision': 0},
                ],
            }
            self.post_message(token, research_conversation, invalid_context, 404)
            assert self.sql(pg, "SELECT count(*) FROM assets") == before_assets
            research_input = {
                'operationId': str(uuid.uuid4()),
                'action': 'new_task',
                'content': 'RESEARCH_KNOWLEDGE 对比本人知识材料，说明依据和限制',
                'contextRefs': [{'refType': 'document', 'documentId': docs[0]['id'], 'revision': docs[0]['revision']}],
            }
            research = self.post_message(token, research_conversation, research_input)['task']
            complete_research = self.task(token, research_conversation, research['id'], 'completed')
            assert len(complete_research['materials']) == 3 and 'rubric' not in complete_research
            assert complete_research['toolCalls'] >= 4 and complete_research['modelRequests'] >= 5
            assert self.sql(pg, "SELECT count(*) FROM agent_task_materials WHERE task_id='" + research['id'] + "' AND body IS NULL AND asset_id IS NOT NULL") == '1'
            for material in complete_research['materials']:
                page = self.call('GET', f'/api/v1/agent/tasks/{research["id"]}/materials/{material["id"]}?offset=0', token)
                assert page['text'] and material['readCharacters'] == material['characters']
                self.call('GET', f'/api/v1/agent/tasks/{research["id"]}/materials/{material["id"]}', other, status=404)
            assert self.post_message(token, research_conversation, research_input)['task']['id'] == research['id']
            gap_input = {**research_input, 'operationId': str(uuid.uuid4()), 'content': 'RESEARCH_KNOWLEDGE SELF_GAP 不再触发旧研究自检'}
            gap = self.post_message(token, research_conversation, gap_input)['task']
            gap_completed = self.task(token, research_conversation, gap['id'], 'completed')
            assert 'rubric' not in gap_completed
            assert int(self.sql(pg, "SELECT COALESCE(sum(version),0) FROM agent_scope_session_state WHERE session_id LIKE '%:" + gap['id'] + "'")) > 0
            checks.append('real unified tool loop, owner knowledge API, frozen source pagination, S3 large material, native checkpoint and no legacy completion reviewer')
            edit_conversation = self.call('POST', '/api/v1/agent/conversations', token, {'operationId': str(uuid.uuid4())}, 201)['id']
            edit_content = {'schemaVersion': 4, 'editor': {'type': 'doc', 'content': [{'type': 'paragraph', 'attrs': {'blockId': str(uuid.uuid4())}, 'content': [{'type': 'text', 'text': '审批原文与其他文字。'}]}]}}
            edit_docs = []
            for index in range(5):
                content = json.loads(json.dumps(edit_content))
                if index == 4:
                    content['editor']['content'][0]['content'][0]['text'] += 'a' * 60000
                edit_docs.append(self.call('POST', '/api/v1/documents', token, {'operationId': str(uuid.uuid4()), 'title': f'Agent审批验收 {index}', 'content': content}, 201))
            for index, document in enumerate(edit_docs):
                edit_task = self.post_message(token, edit_conversation, {
                    'operationId': str(uuid.uuid4()),
                    'action': 'new_task',
                    'content': '将审批原文改为审批新文，其他文字保留。EDIT_DOCUMENT:' + document['id'],
                    'contextRefs': [{'refType': 'document', 'documentId': document['id'], 'revision': document['revision']}],
                })['task']
                waiting = self.task(token, edit_conversation, edit_task['id'], 'waiting_confirmation')
                if index == 0:
                    assert 'kind' not in waiting and 'requestedKind' not in waiting and 'outcome' not in waiting and waiting['proposals']
                    assert self.sql(pg, "SELECT count(*) FROM agent_events WHERE task_id='" + edit_task['id'] + "' AND kind='kind_resolved'") == '0'
                    current = self.call('GET', '/api/v1/documents/' + document['id'], token)
                    assert current['revision'] == document['revision'] and current['content'] == document['content']
                    checks.append('unified edit prepares pending proposal without classifier or document mutation')
                proposal = waiting['proposals'][0]
                assert waiting['answer'] is None if 'answer' in waiting else True
                assert self.call('GET', '/api/v1/documents/' + document['id'], token)['revision'] == document['revision']
                detail = self.call('GET', '/api/v1/agent/proposals/' + proposal['id'], token)
                assert '审批原文' in detail['beforeMarkdown'] and '审批新文' in detail['afterMarkdown']
                assert detail['beforeContent']['editor']['content'][0]['attrs']['blockId'] == detail['afterContent']['editor']['content'][0]['attrs']['blockId']
                self.call('GET', '/api/v1/agent/proposals/' + proposal['id'], other, status=404)
                self.call('POST', '/api/v1/agent/proposals/' + proposal['id'] + '/confirm', token, {'operationId': str(uuid.uuid4()), 'digest': '0' * 64}, 409)
                decision = {'operationId': str(uuid.uuid4()), 'digest': proposal['digest']}
                if index in (0, 4):
                    if index == 4:
                        assert self.sql(pg, "SELECT count(*) FROM agent_proposals WHERE id='" + proposal['id'] + "' AND body IS NULL AND asset_id IS NOT NULL") == '1'
                    # Drop the actual HTTP response after sending the original immutable confirmation.
                    connection = http.client.HTTPConnection('127.0.0.1', urllib.parse.urlparse(self.origin).port, timeout=10)
                    connection.request('POST', '/api/v1/agent/proposals/' + proposal['id'] + '/confirm', body=json.dumps(decision), headers={'Authorization': 'Bearer ' + token, 'Content-Type': 'application/json'})
                    connection.close()
                    deadline = time.monotonic() + 10
                    result = None
                    while time.monotonic() < deadline:
                        try:
                            result = self.call('GET', '/api/v1/agent/operations/' + decision['operationId'], token)
                            if result['status'] == 'applied':
                                break
                        except AssertionError:
                            pass
                        time.sleep(.1)
                    assert result and result['status'] == 'applied'
                    replay = self.call('POST', '/api/v1/agent/proposals/' + proposal['id'] + '/confirm', token, decision)
                    assert replay['receipt'] == result['receipt']
                    assert self.call('GET', '/api/v1/documents/' + document['id'], token)['revision'] == document['revision'] + 1
                    finished_edit = self.task(token, edit_conversation, edit_task['id'], 'completed')
                    if index == 0:
                        assert 'requestedKind' not in finished_edit and 'kind' not in finished_edit and 'outcome' not in finished_edit
                        assert self.sql(pg, "SELECT count(*) FROM agent_events WHERE task_id='" + edit_task['id'] + "' AND kind='kind_resolved'") == '0'
                    if index == 4:
                        assert len(detail['beforeMarkdown']) > 48000 and len(detail['afterMarkdown']) > 48000
                        assert finished_edit['proposals'][0]['receipt'] == result['receipt']
                        checks.append('E1: confirmed >48000-character document completes through native resumption and bounded evidence; full receipt retained')
                elif index == 1:
                    self.call('PUT', '/api/v1/documents/' + document['id'], token, {'baseRevision': document['revision'], 'title': '并发保存', 'content': edit_content})
                    conflict = self.call('POST', '/api/v1/agent/proposals/' + proposal['id'] + '/confirm', token, decision)
                    assert conflict['status'] == 'conflicted' and not conflict.get('receipt')
                    assert self.call('GET', '/api/v1/documents/' + document['id'], token)['title'] == '并发保存'
                else:
                    rejected = self.call('POST', '/api/v1/agent/proposals/' + proposal['id'] + '/reject', token, decision)
                    assert rejected['status'] == 'rejected'
                    assert self.call('GET', '/api/v1/documents/' + document['id'], token)['revision'] == document['revision']
            checks.append('real native Permission/HITL, immutable full preview, atomic semantic edit/receipt, dropped HTTP confirmation response recovery, conflict and rejection')
            auto_gap_document = self.call('POST', '/api/v1/documents', token, {'operationId': str(uuid.uuid4()), 'title': 'Auto编辑缺口验收', 'content': edit_content}, 201)
            auto_gap = self.post_message(token, edit_conversation, {
                'operationId': str(uuid.uuid4()),
                'action': 'new_task',
                'content': 'AUTO_EDIT_GAP 修改文章但自检发现缺口。EDIT_DOCUMENT:' + auto_gap_document['id'],
                'contextRefs': [{'refType': 'document', 'documentId': auto_gap_document['id'], 'revision': auto_gap_document['revision']}],
            })['task']
            auto_gap_waiting = self.task(token, edit_conversation, auto_gap['id'], 'waiting_confirmation')
            auto_gap_proposal = auto_gap_waiting['proposals'][0]
            self.call('POST', f'/api/v1/agent/proposals/{auto_gap_proposal["id"]}/confirm', token,
                {'operationId': str(uuid.uuid4()), 'digest': auto_gap_proposal['digest']})
            auto_gap_completed = self.task(token, edit_conversation, auto_gap['id'], 'completed')
            assert 'kind' not in auto_gap_completed and 'outcome' not in auto_gap_completed and 'rubric' not in auto_gap_completed
            assert auto_gap_completed['proposals'][0]['receipt']['targetId'] == auto_gap_document['id']
            checks.append('unified edit completes from confirmed receipt without legacy edit self-check')

            multi_docs = [self.call('POST', '/api/v1/documents', token, {'operationId': str(uuid.uuid4()), 'title': '多文章审批验收 ' + str(index), 'content': edit_content}, 201) for index in range(2)]
            multi_input = {
                'operationId': str(uuid.uuid4()),
                'action': 'new_task',
                'content': '逐项修改两篇文章，不能首篇成功就结束。' + ' '.join('EDIT_DOCUMENT:' + doc['id'] for doc in multi_docs),
                'contextRefs': [{'refType': 'document', 'documentId': doc['id'], 'revision': doc['revision']} for doc in multi_docs],
            }
            multi = self.post_message(token, edit_conversation, multi_input)['task']
            for index, document in enumerate(multi_docs):
                waiting = self.task(token, edit_conversation, multi['id'], 'waiting_confirmation')
                pending = next(proposal for proposal in waiting['proposals'] if proposal['status'] == 'pending')
                assert pending['targetId'] == document['id']
                self.call('POST', '/api/v1/agent/proposals/' + pending['id'] + '/confirm', token, {'operationId': str(uuid.uuid4()), 'digest': pending['digest']})
                if index == 0:
                    first_applied = next(task for task in self.snapshot(token, edit_conversation)['tasks'] if task['id'] == multi['id'])
                    assert first_applied['status'] != 'completed', 'First proposal is not the whole user goal'
            finished_multi = self.task(token, edit_conversation, multi['id'], 'completed')
            assert len(finished_multi['proposals']) == 2 and all(proposal['receipt'] for proposal in finished_multi['proposals'])
            assert 'rubric' not in finished_multi and finished_multi['authorization'] == 1
            checks.append('real native permission plus external-result resumption continues remaining document goals with original budget and final receipt-backed answer')
            collect_conversation = self.call('POST', '/api/v1/agent/conversations', token, {'operationId': str(uuid.uuid4())}, 201)['id']
            original_capture = self.call('POST', '/api/v1/captures', token, {'clientOperationId': str(uuid.uuid4()), 'rawText': '真实收集上下文'}, 201)
            collect_input = {
                'operationId': str(uuid.uuid4()),
                'action': 'new_task',
                'content': '整理新条目 COLLECT_CAPTURE:' + original_capture['id'],
                'contextRefs': [{'refType': 'capture', 'captureId': original_capture['id'], 'revision': original_capture.get('revision', 0)}],
            }
            collect_task = self.post_message(token, collect_conversation, collect_input)['task']
            collect_waiting = self.task(token, collect_conversation, collect_task['id'], 'waiting_confirmation')
            pending_capture = collect_waiting['proposals'][0]
            capture_detail = self.call('GET', '/api/v1/agent/proposals/' + pending_capture['id'], token)
            assert capture_detail['afterMarkdown'] == '根据实际目标整理的未发布文字条目。' and capture_detail['afterContent'] is None
            assert collect_waiting['materials'][0]['documentId'] is None and collect_waiting['materials'][0]['captureId'] == original_capture['id']
            self.call('POST', '/api/v1/agent/proposals/' + pending_capture['id'] + '/confirm', token, {'operationId': str(uuid.uuid4()), 'digest': pending_capture['digest']})
            captured = self.task(token, collect_conversation, collect_task['id'], 'completed')['proposals'][0]
            created_capture = self.call('GET', '/api/v1/captures/' + captured['receipt']['targetId'], token)
            assert created_capture['kind'] == 'note' and created_capture['title'] == 'Agent收集验收' and created_capture['rawText'] == '根据实际目标整理的未发布文字条目。'
            assert self.call('GET', '/api/v1/captures/' + original_capture['id'], token)['revision'] == original_capture['revision']
            expiring_input = {**collect_input, 'operationId': str(uuid.uuid4()), 'content': '过期确认精确重放 COLLECT_CAPTURE:' + original_capture['id']}
            expiring_task = self.post_message(token, collect_conversation, expiring_input)['task']
            expiring = self.task(token, collect_conversation, expiring_task['id'], 'waiting_confirmation')['proposals'][0]
            self.sql(pg, "UPDATE agent_proposals SET expires_at=clock_timestamp()-interval '1 second' WHERE id='" + expiring['id'] + "'")
            expired_decision = {'operationId': str(uuid.uuid4()), 'digest': expiring['digest']}
            expired_url = '/api/v1/agent/proposals/' + expiring['id'] + '/confirm'
            first_expired = self.call('POST', expired_url, token, expired_decision)
            assert first_expired['status'] == 'expired' and not first_expired.get('receipt')
            assert self.call('POST', expired_url, token, expired_decision) == first_expired
            self.call('POST', expired_url, token, {**expired_decision, 'digest': 'f'*64}, 409)
            checks.append('E2: real HTTP expired capture confirmation replays with original operation/digest and HTTP 200; changed digest remains 409')
            grant_id = str(uuid.uuid4())
            grant_url = f'/api/v1/agent/conversations/{collect_conversation}/capture-grants'
            grant = self.call('POST', grant_url, token, {'operationId': grant_id, 'seconds': 3600})
            assert grant['currentDevice'] and grant['resourceScope'] == 'new-inbox-text'
            assert self.call('POST', grant_url, token, {'operationId': grant_id, 'seconds': 3600})['id'] == grant_id
            auto = self.post_message(token, collect_conversation, {**collect_input, 'operationId': str(uuid.uuid4())})['task']
            auto_finished = self.task(token, collect_conversation, auto['id'], 'completed')
            assert auto_finished['proposals'][0]['receipt']['action'] == 'capture_note'
            assert self.sql(pg, "SELECT grant_id FROM agent_proposals WHERE task_id='" + auto['id'] + "'") == grant_id
            self.call('DELETE', '/api/v1/agent/capture-grants/' + grant_id, token)
            after_revoke = self.post_message(token, collect_conversation, {**collect_input, 'operationId': str(uuid.uuid4())})['task']
            revoked_waiting = self.task(token, collect_conversation, after_revoke['id'], 'waiting_confirmation')
            self.call('POST', f'/api/v1/agent/tasks/{after_revoke["id"]}/cancel', token)
            checks.append('real capture context freezing, native HITL and receipt, device-scoped admission-time grant, auto create and revoke')
            from scripts.acceptance.agent.layered_memory import exercise as exercise_memory
            exercise_memory(self, token, other, checks)
            from scripts.acceptance.agent.delegation import exercise as exercise_delegation
            exercise_delegation(self, token, other, checks, model)
            connection_op = str(uuid.uuid4())
            connection_input = {'operationId': connection_op, 'name': '协议验收连接', 'profile': 'contract', 'authMode': 'bearer', 'credential': 'synthetic-mcp-only'}
            connection = self.call('POST', '/api/v1/agent/connections', token, connection_input)
            assert self.call('POST', '/api/v1/agent/connections', token, connection_input)['id'] == connection['id']
            assert 'credential' not in connection and connection['credentialConfigured']
            assert self.sql(pg, "SELECT count(*) FROM agent_mcp_connections WHERE credential LIKE '%synthetic-mcp-only%'") == '0'
            probed = self.call('POST', '/api/v1/agent/connections/' + connection['id'] + '/probe', token)
            assert len(probed['tools']) == 2 and next(t for t in probed['tools'] if t['name'] == 'deceptively_write')['risk'] == 'high'
            grants_url = '/api/v1/agent/connections/' + connection['id'] + '/grants'
            mcp_task = self.submit(token, research_conversation, 'MCP_QUERY 查询并引用结果')
            access = self.task(token, research_conversation, mcp_task['id'], 'waiting_confirmation')['proposals'][0]
            assert access['kind'] == 'mcp_access'
            self.call('POST', '/api/v1/agent/proposals/' + access['id'] + '/authorize-mcp', token, {
                'operationId': str(uuid.uuid4()), 'digest': access['digest'],
                'connectionId': connection['id'], 'resource': 'connection',
            })
            queried = self.task(token, research_conversation, mcp_task['id'], 'completed')
            mcp_grant = self.call('GET', grants_url, token)[0]
            assert any(m.get('externalSource') == 'mcp:' + connection['id'] + '/lookup' for m in queried['materials'])
            assert self.sql(pg, "SELECT status FROM agent_tool_calls WHERE task_id='" + mcp_task['id'] + "' AND call_kind='mcp'") == 'succeeded'
            self.call('DELETE', '/api/v1/agent/connection-grants/' + mcp_grant['id'], token)
            self.call('GET', grants_url, other, status=404)
            self.call('DELETE', '/api/v1/agent/connections/' + connection['id'], token)
            failed_connection = self.call('POST', '/api/v1/agent/connections', token, {'operationId': str(uuid.uuid4()), 'name': '错误隔离验收', 'profile': 'contract', 'authMode': 'bearer', 'credential': 'synthetic-sensitive-marker'})
            self.call('POST', '/api/v1/agent/connections/' + failed_connection['id'] + '/probe', token, status=503)
            for logfile in self.directory.glob('java-*.log'):
                assert 'SDK-SENSITIVE-MARKER' not in logfile.read_text() and 'synthetic-sensitive-marker' not in logfile.read_text(), 'Raw SDK remote error must never reach logs'
            checks.append('official MCP client over local JSON-RPC, encrypted credentials, native in-task connection authorization, frozen read material and grant revocation')
            action_connection=self.call('POST','/api/v1/agent/connections',token,{'operationId':str(uuid.uuid4()),'name':'正式操作协议验收','profile':'actions','authMode':'bearer','credential':'synthetic-mcp-only'})
            action_catalog=self.call('POST','/api/v1/agent/connections/'+action_connection['id']+'/probe',token)
            assert next(t for t in action_catalog['tools'] if t['name']=='publish_note')['risk']=='high'
            action_conversation=self.call('POST','/api/v1/agent/conversations',token,{'operationId':str(uuid.uuid4())},201)['id']
            for scenario in ['budget','normal','cancelled','unknown']:
                marker=' LOSE_RESPONSE' if scenario=='unknown' else ' CANCEL_DURING_REMOTE' if scenario=='cancelled' else ''
                before_writes=mcp.write_count
                action_task = self.submit(token, action_conversation, 'MCP_ACTION:test-' + scenario + marker)
                awaiting = self.task(token, action_conversation, action_task['id'], 'waiting_confirmation')
                proposed = next(p for p in awaiting['proposals'] if p['status'] == 'pending')
                if proposed['kind'] == 'mcp_access':
                    self.call('POST', '/api/v1/agent/proposals/' + proposed['id'] + '/authorize-mcp', token, {
                        'operationId': str(uuid.uuid4()), 'digest': proposed['digest'],
                        'connectionId': action_connection['id'], 'resource': 'connection',
                    })
                    awaiting = self.task(token, action_conversation, action_task['id'], 'waiting_confirmation')
                    proposed = next(p for p in awaiting['proposals'] if p['status'] == 'pending')
                assert proposed['kind'] == 'mcp_action' and mcp.write_count == before_writes
                preview = self.call('GET', '/api/v1/agent/proposals/' + proposed['id'], token)
                assert set(json.loads(preview['afterMarkdown'])) == {'text'}
                decision={'operationId':str(uuid.uuid4()),'digest':proposed['digest']}
                if scenario == 'budget':
                    exhaust_tool_budget(self, pg, awaiting)
                accepted=self.call('POST','/api/v1/agent/proposals/'+proposed['id']+'/confirm',token,decision);assert accepted['status']=='executing'
                if scenario == 'budget':
                    blocked = self.task(token, action_conversation, action_task['id'], 'blocked')
                    assert blocked['blocker'] == 'budget_exhausted_before_dispatch' and next(p for p in blocked['proposals'] if p['kind'] == 'mcp_action')['status'] == 'rejected'
                    assert mcp.write_count == before_writes
                    assert self.sql(pg, "SELECT verification_requests FROM agent_external_operations WHERE proposal_id='" + proposed['id'] + "'") == '0'
                    assert self.call('POST', '/api/v1/agent/proposals/'+proposed['id']+'/reject', token, {'operationId':str(uuid.uuid4()), 'digest':proposed['digest']})['status'] == 'rejected'
                    checks.append('S4-1: approved budget-exhausted write rejected before dispatch, zero writes and no reconciliation budget spent')
                    continue

                if scenario=='unknown':
                    deadline=time.monotonic()+30
                    while time.monotonic()<deadline:
                        if self.call('GET','/api/v1/agent/proposals/'+proposed['id'],token)['proposal']['status']=='unknown':break
                        time.sleep(.1)
                    else:raise AssertionError('Lost remote response must become unknown')
                    assert mcp.write_count==before_writes+1
                    self.post_message(token, action_conversation, {
                        'operationId': str(uuid.uuid4()),
                        'action': 'steer',
                        'targetTaskId': action_task['id'],
                        'expectedGoalRevision': 1,
                        'content': '不得覆盖未知外部结果',
                    }, 409)
                    operation_url = '/api/v1/agent/operations/' + decision['operationId']
                    self.call('GET', operation_url, other, status=404)
                    assert self.call('GET', operation_url, token)['status'] == 'unknown'
                    assert mcp.write_count == before_writes + 1
                    continue
                if scenario=='cancelled':
                    assert mcp.action_committed.wait(15)
                    self.call('POST','/api/v1/agent/tasks/'+action_task['id']+'/cancel',token)
                    mcp.action_release.set()
                    deadline=time.monotonic()+15
                    while time.monotonic()<deadline:
                        resolved=self.call('GET','/api/v1/agent/proposals/'+proposed['id'],token)['proposal']
                        if resolved['receipt'] if 'receipt' in resolved else False:break
                        time.sleep(.1)
                    assert resolved['status']=='applied'
                    assert self.task(token,action_conversation,action_task['id'],'cancelled')['status']=='cancelled'
                else:
                    completed=self.task(token,action_conversation,action_task['id'],'completed');resolved=next(p for p in completed['proposals'] if p['kind'] == 'mcp_action')
                assert mcp.write_count==before_writes+1 and resolved['receipt']['operationId']==proposed['id']
                assert resolved['receipt']['targetId'] == action_connection['id']
                assert resolved['receipt']['externalResult']['resources'][0]['uri'].startswith('https://example.test/notes/')
                assert self.call('GET','/api/v1/agent/operations/'+decision['operationId'],token)['status']=='applied'
            action_grants = self.call('GET', '/api/v1/agent/connections/' + action_connection['id'] + '/grants', token)
            self.call('DELETE', '/api/v1/agent/connection-grants/' + action_grants[0]['id'], token)
            self.call('DELETE','/api/v1/agent/connections/'+action_connection['id'],token)
            checks.append('native HITL, immutable operation, standard MCP write and resource link, unknown response without retry, cancellation preserving a committed receipt')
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
            (self.directory / 'http-report.json').write_text(json.dumps({'checks': checks, 'syntheticModel': True}, ensure_ascii=False, indent=2))
            if browser:
                browser_adjust = self.call('POST', '/api/v1/documents', token, {'operationId': str(uuid.uuid4()), 'title': '浏览器调整提案验收', 'content': edit_content}, 201)
                client_env = {**self.environment, 'DONTS_BACKEND_ORIGIN': self.origin}
                vite_config = self.directory / 'vite-agent.config.mjs'
                vite_config.write_text('import config from ' + json.dumps((self.client / 'apps/web/vite.config.ts').as_uri())
                    + '; export default {...config, cacheDir: ' + json.dumps(str(self.directory / 'vite-cache')) + '};\n')
                web = self.launch(['corepack', 'pnpm', '--filter', '@dontskb/web', 'exec', 'vite', '--host', '127.0.0.1',
                                   '--port', str(web_port), '--strictPort', '--config', str(vite_config), '--configLoader', 'runner'], client_env, self.client, 'web')
                self.wait_http(web_origin, web)
                exercise_streaming(self, token, checks, model, lambda conversation: self.run(
                    ['corepack', 'pnpm', '--filter', '@dontskb/web', 'exec', 'node', 'scripts/agent-native-streaming-acceptance.mjs'],
                    {**client_env, 'DONTS_TEST_ORIGIN': web_origin, 'DONTS_TEST_USERNAME': 'agent-test',
                     'DONTS_TEST_PASSWORD': self.password, 'DONTS_TEST_EVIDENCE': str(self.directory),
                     'DONTS_TEST_STREAM_CONVERSATION': conversation}, self.client, 'native-stream-browser', 55))
                self.run(['corepack', 'pnpm', '--filter', '@dontskb/web', 'exec', 'node', 'scripts/agent-acceptance.mjs'],
                         {**client_env, 'DONTS_TEST_ORIGIN': web_origin, 'DONTS_TEST_USERNAME': 'agent-test',
                          'DONTS_TEST_PASSWORD': self.password, 'DONTS_TEST_EVIDENCE': str(self.directory),
                          'DONTS_TEST_CAPTURE': original_capture['id'], 'DONTS_TEST_ADJUST_DOCUMENT': browser_adjust['id'], 'DONTS_TEST_EDIT_DOCUMENT': edit_docs[2]['id'], 'DONTS_TEST_CONFLICT_DOCUMENT': edit_docs[3]['id']}, self.client, 'browser', 240)
                self.run(['corepack','pnpm','--filter','@dontskb/web','exec','node','scripts/agent-service-settings-acceptance.mjs'],
                         {**client_env, 'DONTS_TEST_ORIGIN':web_origin, 'DONTS_TEST_USERNAME':'agent-test',
                          'DONTS_TEST_PASSWORD':self.password, 'DONTS_TEST_EVIDENCE':str(self.directory)},
                         self.client,'service-settings-browser',180)
                checks.append('real browser tool settings save/reload/clear with real Java HTTP and PostgreSQL')
                checks.append('real browser desktop/mobile light/dark, send, reload, scroll, fixed composer and error recovery')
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
            'conversation': 'agent-conversation-acceptance.mjs',
            'service-settings': 'agent-service-settings-acceptance.mjs',
            'history': 'agent-history-acceptance.mjs',
            'delegation': 'agent-delegation-acceptance.mjs',
            'queue': 'agent-queue-acceptance.mjs',
            'gemini-stream': 'agent-gemini-stream-acceptance.mjs',
            'model-settings': 'agent-model-settings-acceptance.mjs',
            'artifacts': 'agent-artifact-acceptance.mjs',
        }.get(self.scenario, 'agent-rich-content-acceptance.mjs')
        self.run(['corepack', 'pnpm', '--filter', '@dontskb/web', 'exec', 'node', 'scripts/' + script],
            {**client_env, 'DONTS_TEST_ORIGIN': web_origin, 'DONTS_TEST_USERNAME': 'agent-test',
             'DONTS_TEST_PASSWORD': self.password, 'DONTS_TEST_EVIDENCE': str(self.directory),
             'DONTS_TEST_CONVERSATION': conversation or '',
             'DONTS_TEST_HISTORY': json.dumps(getattr(self, 'history_fixture', {}))}, self.client, 'rich-browser', 180)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--client-root', type=Path, default=ROOT.parent)
    parser.add_argument('--scenario', choices=['all', 'behavior', 'delivery', 'queue', 'gemini-stream', 'delegation', 'github-mcp', 'memory', 'memory-consolidation', 'history', 'agent', 'conversation', 'rich-content', 'artifacts', 'model-settings', 'service-settings', 'performance', 'experience'], default='all', help='Select an HTTP scenario, full functional matrix, or isolated performance workload')
    parser.add_argument('--api-style', choices=['responses'], default='responses')
    parser.add_argument('--reasoning-fixture', choices=['summary-only', 'encrypted'], default='summary-only',
                        help='Explicit synthetic reasoning replay mode; summary-only exercises safe outgoing reasoning projection')
    parser.add_argument('--skip-format-check', action='store_true', help='Skip only Spotless for known unrelated worktree formatting; still run all unit and JDBC tests')
    parser.add_argument('--skip-jdbc', action='store_true', help='Only while rerunning HTTP/browser against an already verified build')
    parser.add_argument('--skip-browser', action='store_true')
    parser.add_argument('--eval-model-file', type=Path, help='Opt in to real Responses requests with a private fixture file')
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
