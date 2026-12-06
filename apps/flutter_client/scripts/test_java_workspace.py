#!/usr/bin/env python3
"""Run native integration tests against isolated disposable Java services."""
import argparse
import base64
from contextlib import ExitStack, contextmanager, nullcontext
import importlib.util
import io
import json
import os
from pathlib import Path
import re
import secrets
import shutil
import signal
import subprocess
import sys
import tempfile
import threading
from http.server import ThreadingHTTPServer
import time
import uuid
from zipfile import ZipFile

REPO = Path(__file__).resolve().parents[3]
APP = REPO / 'apps/flutter_client'
sys.dont_write_bytecode = True
sys.path.insert(0, str(REPO / 'backend/scripts'))
spec = importlib.util.spec_from_file_location('dontskb_client_runtime', REPO / 'backend/scripts/test_client.py')
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
from test_agent import AgentRuntime, SyntheticMcp, SyntheticModel
from scripts.acceptance.agent.delegation import GOALS as DELEGATED_GOALS, PARENT as DELEGATION_GOAL, seed_fixture


WORKSPACE_FIXTURE_GOAL = '原生产物验收：生成研究产物'
WORKSPACE_FIXTURE_FILE = 'native-research-result.md'
WORKSPACE_FIXTURE_SVG = 'native-workspace-preview.svg'
WORKSPACE_FIXTURE_HTML = 'native-workspace-preview.html'
WORKSPACE_FIXTURE_TABLE = 'native-workspace-preview.tsv'
WORKSPACE_FIXTURE_CODE = 'native-workspace-preview.ts'
WORKSPACE_FIXTURE_SOURCE = 'native-workspace-source.txt'
WORKSPACE_CREATE_GOAL = '原生验收：基于研究产物起草新文章'
WORKSPACE_INSERT_GOAL = '原生验收：把研究产物插入原有文章'
WORKSPACE_DRAFT_TITLE = '基于产物的原生验收文章'
TASK_UPDATE_FIXTURE_GOAL = '原生验收：任务引导'
MCP_FIXTURE_GOAL = '原生验收：请用已配置的隔离服务查询资料'


def seed_workspace_output(runtime, postgres):
    # Seed a publication row in this run's disposable database. Java serves the
    # original private asset and its metadata through the normal HTTP routes.
    runtime.capture([
        'docker', 'exec', postgres, 'psql', '-v', 'ON_ERROR_STOP=1',
        '-U', 'client_test', '-d', 'client_test', '-c', f"""
        INSERT INTO agent_workspace_outputs (
          id, owner_id, conversation_id, task_id, goal_revision, sandbox_run_id,
          relative_path, workspace_path, role, file_name, content_type,
          size, sha256, asset_id, source_kind
        )
        SELECT gen_random_uuid()::text, t.owner_id, t.conversation_id, t.id,
          t.goal_revision, t.id,
          CASE WHEN a.file_name = '{WORKSPACE_FIXTURE_SOURCE}' THEN 'workspace/' ELSE 'outputs/' END || a.file_name,
          CASE WHEN a.file_name = '{WORKSPACE_FIXTURE_SOURCE}' THEN 'workspace/' ELSE 'outputs/' END || a.file_name,
          CASE WHEN a.file_name = '{WORKSPACE_FIXTURE_SOURCE}' THEN 'source' ELSE 'output' END,
          a.file_name, a.content_type, a.size_bytes, a.sha256, a.id,
          CASE WHEN a.file_name = '{WORKSPACE_FIXTURE_SOURCE}' THEN 'auto_scan' ELSE 'explicit' END
        FROM agent_tasks t
        JOIN assets a ON a.owner_id = t.owner_id
        WHERE t.goal = '{WORKSPACE_FIXTURE_GOAL}'
          AND a.file_name IN (
            '{WORKSPACE_FIXTURE_FILE}', '{WORKSPACE_FIXTURE_SVG}',
            '{WORKSPACE_FIXTURE_HTML}', '{WORKSPACE_FIXTURE_TABLE}',
            '{WORKSPACE_FIXTURE_CODE}', '{WORKSPACE_FIXTURE_SOURCE}'
          )
        ON CONFLICT (task_id, goal_revision, relative_path) DO NOTHING;

        WITH fixture_run AS (
          SELECT r.id AS run_id, r.fencing, t.id AS task_id, t.owner_id, t.goal_revision
          FROM agent_runs r JOIN agent_tasks t ON t.id = r.task_id AND t.fence = r.fencing
          WHERE t.goal = '{WORKSPACE_FIXTURE_GOAL}' AND r.status = 'running'
        ), entries AS (
          SELECT fixture_run.*, gen_random_uuid()::text AS id, item.*
          FROM fixture_run CROSS JOIN (VALUES
            ('native-write', 'write_file', '写入 · /workspace/outputs/{WORKSPACE_FIXTURE_CODE}'),
            ('native-read', 'read_file', '读取 · /home/user/workspace/workspace/{WORKSPACE_FIXTURE_SOURCE}')
          ) AS item(call_id, name, preview)
        ), summaries AS (
          SELECT *, jsonb_build_object(
            'id', id, 'taskId', task_id, 'callId', call_id, 'kind', 'tool', 'name', name,
            'status', 'completed', 'preview', preview, 'outputPreview', '完成',
            'durationMillis', 12, 'revision', 2, 'startedAt', now(), 'finishedAt', now()
          ) AS summary FROM entries
        )
        INSERT INTO agent_execution_items (
          id, task_id, owner_id, run_id, fencing, goal_revision, call_id,
          kind, revision, summary, payload
        )
        SELECT id, task_id, owner_id, run_id, fencing, goal_revision, call_id,
          'tool', 2, summary, jsonb_build_object(
            'item', summary, 'input', '合成工作区文件调用', 'output', '已返回文件',
            'inputTruncated', false, 'outputTruncated', false
          )
        FROM summaries;

        UPDATE agent_runs r SET tool_calls = GREATEST(r.tool_calls, 2)
        FROM agent_tasks t WHERE t.id = r.task_id AND t.fence = r.fencing
          AND t.goal = '{WORKSPACE_FIXTURE_GOAL}' AND r.status = 'running';
        """,
    ])


class WorkspaceModel(SyntheticModel):
    def do_GET(self):
        releases = {'/__test/task-update-release': self.server.task_update_release}
        delegation = getattr(self.server, 'delegation_fixture', None)
        if delegation is not None:
            releases['/__test/delegation-release'] = delegation.release
        release = releases.get(self.path)
        if release is None:
            return super().do_GET()
        release.set()
        self.send_response(204)
        self.end_headers()

    def do_POST(self):
        raw = self.rfile.read(int(self.headers['Content-Length']))
        payload = json.loads(raw)
        if self.server.blog_metadata:
            messages = self.task_payload(payload)['messages']
            article = json.loads(next(item['content'] for item in messages if item['role'] == 'user'))
            assert not payload.get('tools') and article['title'] == '原生博客发布来源'
            assert '原生文章公开正文' in article['text']
            self.sequence = 0
            return self.emit(text=json.dumps({
                'title': '原生博客发布验收文章', 'slug': 'native-post',
                'summary': '根据文档整理的原生文章摘要', 'tags': ['原生验收'],
            }, ensure_ascii=False))
        choice = payload.get('tool_choice')
        tool = choice.get('name') if isinstance(choice, dict) else None
        if tool in {'draft_capture_article', 'draft_replacement_diagram'}:
            assert self.path in ['/v1/responses', '/responses']
            messages = self.task_payload(payload)['messages']
            self.sequence = 0
            if tool == 'draft_capture_article':
                assert any('补充后的隔离卡片原文' in message['content'] for message in messages)
                draft = {'title': '收集专用流程生成的隔离文章', 'markdown': '这篇文章依据补充后的隔离卡片原文。'}
            else:
                assert any('flowchart LR' in message['content'] for message in messages)
                draft = {'source': 'flowchart TD\n A --> B'}
            return self.emit(tool=('workflow-draft', tool, draft))
        if any(item.get('name') == 'ask_user' for item in payload.get('tools', [])):
            messages = self.task_payload(payload)['messages']
            goal = next((item['content'] for item in reversed(messages)
                         if item['role'] == 'user'), '')
            if goal == MCP_FIXTURE_GOAL:
                return self.mcp_read(messages)
            if goal == WORKSPACE_FIXTURE_GOAL and hasattr(self.server, 'seed_workspace_output'):
                self.server.seed_workspace_output()
                self.sequence = 0
                return self.emit(text='研究产物已放入工作台。')
            if goal in {WORKSPACE_CREATE_GOAL, WORKSPACE_INSERT_GOAL}:
                return self.workspace_article(goal, messages)
            if goal == '安排一次原生定时运行':
                self.sequence = 0
                if not any(message.get('tool_call_id') == 'native-schedule' for message in messages):
                    return self.emit(tool=('native-schedule', 'manage_schedule', {
                        'action': 'create', 'type': 'once', 'instruction': '执行原生定时检查',
                        'runAt': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime(time.time() + 6)),
                        'timeZone': 'UTC',
                    }))
                return self.emit(text='已安排原生定时检查。')
            if goal == '执行原生定时检查':
                self.sequence = 0
                return self.emit(text='原生定时检查已完成。')
            if goal == '首次发送的安全暂存验收':
                self.sequence = 0
                return self.emit(text='首条消息已完成。')
            if goal in {'跨端验收：读书会笔记', '原生验收：新对话重命名'}:
                self.sequence = 0
                return self.emit(text='读书会笔记已就绪。')
            if goal == TASK_UPDATE_FIXTURE_GOAL:
                self.sequence = 0
                self.send_response(200)
                self.send_header('Content-Type', 'text/event-stream')
                self.end_headers()
                self.response_event('response.reasoning_summary_text.delta',
                                    delta='正在准备原目标。', item_id='rs_1',
                                    output_index=0, summary_index=0)
                self.server.task_update_release.wait(60)
                return
            if goal.startswith(TASK_UPDATE_FIXTURE_GOAL + '\n\n用户引导：'):
                self.sequence = 0
                # Let the native client finish both supplements before the synthetic reply completes the task.
                self.server.task_update_release.wait(60)
                self.send_response(200)
                self.send_header('Content-Type', 'text/event-stream')
                self.end_headers()
                for i in range(32):
                    block = f'## 验收段落 {i + 1:02d}\n\n' + '流式输出正文应保持阅读位置稳定。' * 12 + '\n\n'
                    self.response_event('response.output_text.delta', delta=block,
                                        item_id='msg_1', output_index=0, content_index=0)
                    time.sleep(0.18)
                self.response_event('response.output_text.delta', delta='已按新引导继续。',
                                    item_id='msg_1', output_index=0, content_index=0)
                self.response_terminal()
                return
            if goal.startswith('原生确认验收：'):
                return self.ask_user(goal, messages)
        original = self.rfile
        try:
            self.rfile = io.BytesIO(raw)
            return super().do_POST()
        finally:
            self.rfile = original

    def mcp_read(self, messages):
        self.sequence = 0
        results = {m['tool_call_id']: m['content'] for m in messages if m['role'] == 'tool'}
        directory = self.mcp_directory(results, 'native-mcp', 'list_connection_tools', 'lookup', 'contract')
        if directory is None:
            return
        tool, = directory
        assert tool['toolName'] == 'lookup'
        if 'native-mcp-lookup' not in results:
            return self.emit(tool=('native-mcp-lookup', 'query_connection', {
                'connectionId': tool['connectionId'], 'tool': 'lookup', 'args': {'q': '原生验收'},
            }))
        evidence = json.loads(results['native-mcp-lookup'])
        assert '远程合成MCP实际协议响应：原生验收' in evidence['text']
        return self.emit(text='已通过连接读取隔离资料。\n\n[连接资料](dontskb-material:' + evidence['material']['id'] + ')')

    def workspace_article(self, goal, messages):
        self.sequence = 0
        results = {
            message['tool_call_id']: message['content']
            for message in messages if message['role'] == 'tool'
        }
        if 'workspace-article-apply' in results:
            action = 'document_create' if goal == WORKSPACE_CREATE_GOAL else 'document_edit'
            self.approval_receipt(results['workspace-article-apply'], action)
            return self.emit(text='已根据正式回执写入文章。')
        if 'workspace-article-prepare' in results:
            candidate = json.loads(results['workspace-article-prepare'])
            assert candidate['status'] == 'ready', candidate
            return self.emit(tool=('workspace-article-apply', 'apply_document_candidate',
                                   self.candidate_input(candidate, approval=True)))

        context = [message['content'] for message in messages if message['role'] == 'user']
        marker = '用户选择的产物（资料）\n'
        attachment = next(text.partition(marker)[2] for text in context if marker in text)
        source, _ = json.JSONDecoder().raw_decode(attachment)
        assert source['name'] == WORKSPACE_FIXTURE_FILE
        first_line = source['content'].splitlines()[0].removeprefix('# ')
        assert first_line == '研究产物正文', source
        paragraph = {
            'type': 'paragraph',
            'content': [{'type': 'text', 'text': first_line}],
        }
        if goal == WORKSPACE_CREATE_GOAL:
            return self.emit(tool=('workspace-article-prepare', 'prepare_document_create', {
                'title': WORKSPACE_DRAFT_TITLE,
                'format': 'native',
                'body': {'type': 'doc', 'content': [paragraph]},
            }))
        target = re.search(r'本轮需要增补已选文章 ([0-9a-f-]{36}) 的 r(\d+)', '\n'.join(context))
        assert target is not None
        document_id, revision = target.group(1), int(target.group(2))
        if 'workspace-article-read' not in results:
            return self.emit(tool=('workspace-article-read', 'read_document_blocks', {
                'documentId': document_id,
                'view': 'native',
            }))
        document = json.loads(results['workspace-article-read'])
        assert document['revision'] == revision
        assert '已有的正文' in json.dumps(document['node'], ensure_ascii=False)
        return self.emit(tool=('workspace-article-prepare', 'prepare_document_edit', {
            'documentId': document_id,
            'baseRevision': revision,
            'operations': [{'type': 'insert_blocks', 'nodes': [paragraph]}],
        }))


    def ask_user(self, goal, messages):
        self.sequence = 0
        result = next((item['content'] for item in messages
                       if item['role'] == 'tool' and item['tool_call_id'] == 'native-confirm'), None)
        if result is None:
            return self.emit(tool=('native-confirm', 'ask_user', {
                'title': '选择材料范围',
                'questions': [{
                    'id': 'scope',
                    'prompt': '使用哪些材料？',
                    'selectionMode': 'single',
                    'required': True,
                    'allowCustomInput': True,
                    'options': [
                        {'id': 'recent', 'label': '近期材料', 'recommended': True},
                        {'id': 'all', 'label': '全部材料'},
                    ],
                }],
            }))
        answer = json.loads(result)
        if goal.endswith('跳过'):
            assert answer['status'] == 'skipped' and answer['answers'] == []
            return self.emit(text='已按默认范围继续。')
        assert goal.endswith('回答') and answer['status'] == 'answered'
        selected = answer['answers'][0]
        assert selected['selectedOptionIds'] == ['recent']
        assert selected['customText'] == '限制在上周'
        return self.emit(text='已按用户选择继续。')


def set_test_agent_model(runtime, model, origin, password):
    runtime.origin, runtime.password = origin, password
    token = runtime.login('client-test')
    provider = runtime.create_responses_provider(
        token, '隔离原生验收端点', f'http://127.0.0.1:{model.server_port}/v1', 'synthetic-contract-only')
    profile = runtime.call('POST', '/api/v1/agent/model-profiles', token, {
        'operationId': str(uuid.uuid4()), 'baseRevision': 0, 'name': '隔离原生验收',
        'providerId': provider, 'modelName': 'contract-only', 'enabled': True,
    })
    catalog = runtime.call('GET', '/api/v1/agent/model-profiles', token)
    runtime.call('PUT', '/api/v1/agent/model-profiles/default', token, {
        'operationId': str(uuid.uuid4()), 'catalogRevision': catalog['revision'],
        'selection': {'source': 'personal', 'profileId': profile['id'],
                      'expectedModelVersion': profile['configurationVersionId'],
                      'expectedRevision': profile['revision'],
                      'catalogRevision': catalog['revision']},
    })
    return token


def seed_agent_review(runtime, token):
    """Give both rendering engines the same article, user message and scheduled occurrence."""
    article = runtime.call('POST', '/api/v1/documents', token, {
        'operationId': str(uuid.uuid4()), 'title': '发布评审纪要',
        'content': {'schemaVersion': 4, 'editor': {'type': 'doc', 'content': [{
            'type': 'paragraph', 'attrs': {'blockId': str(uuid.uuid4())},
            'content': [{'type': 'text', 'text': '下周跟进本轮评审的三个行动项。'}],
        }]}},
    }, 201)
    conversation = runtime.call('POST', '/api/v1/agent/conversations', token,
                                {'operationId': str(uuid.uuid4())}, 201)['id']
    task = runtime.submit(token, conversation, '安排一次原生定时运行',
                          contextRefs=[{'refType': 'document', 'documentId': article['id'],
                                        'revision': article['revision']}])
    runtime.call('PUT', f'/api/v1/agent/conversations/{conversation}/title', token, {'title': '发布评审跟进'})
    deadline = time.monotonic() + 60
    while time.monotonic() < deadline:
        runs = runtime.call('GET', '/api/v1/agent/schedules/runs?page=1&pageSize=5', token)['items']
        if runs and runs[0]['status'] == 'completed':
            return {'conversation': conversation, 'original': task['id'], 'article': article['id'],
                    'run': runs[0]['taskId'], 'schedule': runs[0]['scheduleId']}
        time.sleep(0.5)
    raise RuntimeError('The isolated scheduled occurrence did not complete.')


def seed_workspace_activity(runtime, postgres, token):
    # Only the harness-owned database is dated backwards so all three ranges differ.
    titles = ['今日写作验收', '两周前的写作验收', '两个月前的写作验收']
    documents = []
    for title, days in zip(titles, [0, 14, 60], strict=True):
        document = runtime.call('POST', '/api/v1/documents', token, {
            'operationId': str(uuid.uuid4()), 'title': title,
            'content': {'schemaVersion': 4, 'editor': {'type': 'doc', 'content': [
                {'type': 'paragraph', 'attrs': {'blockId': str(uuid.uuid4())}},
            ]}},
        }, 201)
        document_id = str(uuid.UUID(document['id']))
        documents.append(document_id)
        if days:
            instant = f"now() - interval '{days} days'"
            runtime.capture(['docker', 'exec', postgres, 'psql', '-U', 'client_test', '-d', 'client_test',
                             '-v', 'ON_ERROR_STOP=1', '-c',
                             f"UPDATE knowledge_document_versions SET saved_at={instant} WHERE document_id='{document_id}';"
                             f"UPDATE knowledge_documents SET created_at={instant}, updated_at={instant} WHERE id='{document_id}';"])
    runtime.call('POST', f'/api/v1/documents/{documents[0]}/visit', token)
    capture = runtime.call('POST', '/api/v1/captures', token, {
        'clientOperationId': str(uuid.uuid4()), 'title': '今日收集验收', 'rawText': '隔离验收笔记',
    }, 201)
    conversation = runtime.call('POST', '/api/v1/agent/conversations', token, {'operationId': str(uuid.uuid4())}, 201)
    task = runtime.submit(token, conversation['id'], '跨端验收：读书会笔记')
    runtime.task(token, conversation['id'], task['id'], 'completed')
    return {'documentId': documents[0], 'captureId': capture['id'], 'conversationId': conversation['id']}


def seed_native_delegation(runtime, model, token):
    fixture = seed_fixture(runtime, token)
    model.delegation_fixture = fixture
    return {'goal': DELEGATION_GOAL,
            'tasks': [{'goal': goal, 'summary': fixture.values[goal]} for goal in DELEGATED_GOALS]}


def verify_document_export(path):
    with ZipFile(path) as archive:
        manifest = json.loads(archive.read('manifest.json'))
        pages = {page['title']: page for page in manifest['documents']}
        parent = pages.get('原生导出保存后的父页')
        child = pages.get('原生导出子页')
        if (manifest['formatVersion'] != 2 or len(pages) != 2 or not parent or not child
                or child['parentId'] != parent['id']):
            raise RuntimeError('Exported ZIP does not contain the saved parent and child hierarchy.')
        markdown = archive.read(child['path']).decode('utf-8')
        if '原生导出子页正文' not in markdown or child['content']['schemaVersion'] != 4:
            raise RuntimeError('Exported ZIP is missing readable Markdown or native content.')
        assets = manifest['assets']
        if (len(assets) != 1 or assets[0]['filename'] != 'native-export.txt'
                or archive.read(assets[0]['path']) != b'dontskb native export attachment\n'):
            raise RuntimeError('Exported ZIP does not preserve the selected attachment bytes.')
    print('Verified native ZIP hierarchy, Markdown, original content and attachment.', flush=True)


@contextmanager
def emulator_config(serial, config, ports, flutter):
    """Expose only this run's loopback fixtures and private configuration to the debug app."""
    adb = ['adb', '-s', serial]
    package = 'com.ddonts.dontskb.mobile.debug'
    if not re.fullmatch(r'emulator-[0-9]+', serial):
        raise ValueError('Choose a dedicated Android emulator serial.')
    if subprocess.check_output([*adb, 'shell', 'getprop', 'ro.boot.qemu'], text=True).strip() != '1':
        raise ValueError('The selected device is not an emulator.')
    installed = subprocess.run([*adb, 'shell', 'pm', 'path', package], capture_output=True, text=True).stdout
    if not installed.strip():
        subprocess.run([str(flutter), 'build', 'apk', '--debug', '--no-pub'], cwd=APP, check=True)
        subprocess.run([*adb, 'install', str(APP / 'build/app/outputs/flutter-apk/app-debug.apk')], check=True)
    private_file = f'/data/user/0/{package}/files/{config.name}'
    with ExitStack() as cleanup:
        for port in sorted(set(ports)):
            endpoint = f'tcp:{port}'
            subprocess.run([*adb, 'reverse', '--no-rebind', endpoint, endpoint], check=True)
            cleanup.callback(subprocess.run, [*adb, 'reverse', '--remove', endpoint], check=False)
        subprocess.run([*adb, 'shell', 'run-as', package, 'mkdir', '-p', 'files'], check=True)
        # Flutter can uninstall its test application before teardown.
        def remove_fixture():
            if subprocess.run([*adb, 'shell', 'pm', 'path', package], capture_output=True).stdout.strip():
                subprocess.run([*adb, 'shell', 'run-as', package, 'rm', '-f', private_file], check=True)
        cleanup.callback(remove_fixture)
        with config.open('rb') as source:
            subprocess.run([*adb, 'shell', '-T', 'run-as', package, 'tee', private_file],
                           stdin=source, stdout=subprocess.DEVNULL, check=True)
        yield private_file


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--jar', required=True, type=Path)
    parser.add_argument('--flutter', required=True, type=Path)
    parser.add_argument('--android-emulator', metavar='SERIAL',
                        help='Run Agent scenarios on an explicitly selected disposable Android emulator.')
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument('--agent-review', action='store_true',
                      help='Serve an isolated Agent account and Web client for comparing platform screenshots until stopped.')
    mode.add_argument('--agent-delegation', action='store_true',
                      help='Verify delegated tasks and summaries through the macOS Agent UI.')
    mode.add_argument('--agent-mcp', action='store_true',
                      help='Connect, probe and authorize a remote MCP service from the macOS client.')
    mode.add_argument('--agent-input', action='store_true',
                      help='Run the macOS Agent confirmation, memory and workspace test.')
    mode.add_argument('--agent-workspace-output', action='store_true',
                      help='Run the macOS workspace output preview and article approval test.')
    mode.add_argument('--agent-first-send', action='store_true',
                      help='Verify first-send feedback through gated Java requests on macOS.')
    mode.add_argument('--agent-rename', action='store_true',
                      help='Rename one conversation from Web and macOS against the same isolated Java backend.')
    mode.add_argument('--agent-task-updates', action='store_true',
                      help='Edit a queued task and steer the running task from macOS.')
    mode.add_argument('--blog', action='store_true',
                      help='Run the macOS blog publication and withdrawal test.')
    mode.add_argument('--capture-inbox', action='store_true',
                      help='Run the macOS random capture inbox test.')
    mode.add_argument('--document-export', action='store_true',
                      help='Export the current macOS document, subpage and attachment to an isolated ZIP.')
    mode.add_argument('--workspace-activity', action='store_true',
                      help='Check workspace activity against the same real Java data on Web and macOS.')
    mode.add_argument('--workspace-search', action='store_true',
                      help='Preview a matched block and create a page from macOS global search.')
    mode.add_argument('--cross-client', action='store_true',
                        help='Run authenticated Chromium and macOS document editing against the same Java instance.')
    args = parser.parse_args()
    jar, flutter = args.jar.resolve(), args.flutter.resolve()
    if not jar.is_file() or not flutter.is_file():
        parser.error('A built backend JAR and Flutter executable are required.')
    if args.android_emulator and not any((args.agent_first_send, args.agent_input, args.agent_workspace_output,
                                          args.agent_task_updates, args.agent_delegation)):
        parser.error('--android-emulator requires an Agent interaction scenario.')
    signal.signal(signal.SIGTERM, module.stop)
    run_id = secrets.token_hex(6)
    with tempfile.TemporaryDirectory(prefix='dontskb-flutter-java-') as temp:
        directory = Path(temp)
        directory.chmod(0o700)
        needs_model_profile = args.agent_review or args.blog or args.agent_delegation or args.agent_rename or args.workspace_activity
        runtime_type = AgentRuntime if needs_model_profile else module.ClientRuntime
        runtime = runtime_type(directory, REPO, run_id)
        # The sandboxed test process can access its own container; the file contains
        # only the temporary account and is created exclusively with mode 0600.
        config_dir = directory if (args.android_emulator or args.agent_review) else Path.home() / 'Library/Containers/com.ddonts.dontskb.flutter/Data/tmp'
        config_dir.mkdir(parents=True, exist_ok=True)
        config = config_dir / f'dontskb-java-test-{run_id}.json'
        exchange = None
        model = ThreadingHTTPServer(('127.0.0.1', 0), WorkspaceModel)
        model.blog_metadata = args.blog
        model.history_release = threading.Event()
        model.task_update_release = threading.Event()
        threading.Thread(target=model.serve_forever, daemon=True).start()
        mcp = ThreadingHTTPServer(('127.0.0.1', 0), SyntheticMcp)
        mcp.query_count = 0
        threading.Thread(target=mcp.serve_forever, daemon=True).start()
        try:
            frozen = directory / 'backend.jar'
            shutil.copyfile(jar, frozen)
            frozen.chmod(0o600)
            password = secrets.token_hex(24)
            postgres, pg_port = runtime.start_container('postgres', 'pgvector/pgvector:0.8.2-pg17', 5432, {'POSTGRES_DB': 'client_test', 'POSTGRES_USER': 'client_test', 'POSTGRES_PASSWORD': password}, [])
            if args.agent_input or args.agent_workspace_output:
                model.seed_workspace_output = lambda: seed_workspace_output(runtime, postgres)
            _, redis_port = runtime.start_container('redis', 'redis:7.4.2-alpine', 6379, {}, [])
            port = module.free_port()
            origin = f'http://127.0.0.1:{port}'
            needs_web = args.agent_review or args.cross_client or args.agent_rename or args.workspace_activity
            web_port = module.free_port() if needs_web else None
            web_origin = f'http://127.0.0.1:{web_port}' if web_port else origin
            access, secret = 'client-' + secrets.token_hex(12), secrets.token_hex(24)
            _, s3_port = runtime.start_container('s3', 'chrislusf/seaweedfs:4.52', 8333, {'AWS_ACCESS_KEY_ID': access, 'AWS_SECRET_ACCESS_KEY': secret, 'S3_BUCKET': 'client-test'}, ['mini', '-dir=/data', '-s3.port=8333', '-s3.allowedOrigins=' + web_origin, '-webdav=false', '-admin.ui=false', '-s3.port.iceberg=0', '-s3.port.lance=0'])
            deadline = time.monotonic() + 60
            while subprocess.run(['docker', 'exec', postgres, 'pg_isready', '-U', 'client_test', '-d', 'client_test'], env=runtime.environment, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=5, check=False).returncode:
                if time.monotonic() >= deadline:
                    raise RuntimeError('Isolated PostgreSQL did not become ready.')
                time.sleep(0.2)
            runtime.wait_http(f'http://127.0.0.1:{s3_port}/healthz')
            env = {**runtime.environment, 'BACKEND_DATABASE_URL': f'jdbc:postgresql://127.0.0.1:{pg_port}/client_test', 'BACKEND_DATABASE_USER': 'client_test', 'BACKEND_DATABASE_PASSWORD': password, 'BACKEND_REDIS_HOST': '127.0.0.1', 'BACKEND_REDIS_PORT': str(redis_port), 'BACKEND_REDIS_PASSWORD': '', 'BACKEND_ASSET_ENABLED': 'true', 'BACKEND_ASSET_ENDPOINT': f'http://127.0.0.1:{s3_port}', 'BACKEND_ASSET_REGION': 'us-east-1', 'BACKEND_ASSET_BUCKET': 'client-test', 'BACKEND_ASSET_ACCESS_KEY': access, 'BACKEND_ASSET_SECRET_KEY': secret, 'BACKEND_APP_ORIGIN': web_origin, 'BACKEND_BLOG_PUBLIC_ORIGIN': web_origin, 'BACKEND_BLOG_APP_ORIGINS': web_origin, 'BACKEND_AGENT_ALLOW_LOOPBACK_HTTP': 'true', 'BACKEND_AGENT_CREDENTIAL_MASTER_KEY': base64.b64encode(secrets.token_bytes(32)).decode()}
            env['SPRING_APPLICATION_JSON'] = json.dumps({
                'backend': {'agent': {'mcp': {
                    'profiles': {
                        'contract': {
                            'url': f'http://127.0.0.1:{mcp.server_port}/mcp',
                            'allow-loopback-http': True,
                            'read-tools': ['lookup'],
                            'tool-risks': {'deceptively_write': 'high'},
                        },
                    },
                    'master-keys': {'v1': base64.b64encode(secrets.token_bytes(32)).decode()},
                }}},
            })
            java = str(Path(env['JAVA_HOME']) / 'bin/java') if env.get('JAVA_HOME') else 'java'
            command = [java, '-jar', str(frozen), '--spring.config.location=classpath:/application.yaml']
            runtime.run([*command, '--backend.initialize-user=client-test'], {**env, 'BACKEND_INITIAL_PASSWORD': password}, REPO / 'backend', 'initialize', 90)
            other_password = secrets.token_hex(24) if args.cross_client else None
            if other_password is not None:
                runtime.run([*command, '--backend.initialize-user=client-other'],
                            {**env, 'BACKEND_INITIAL_PASSWORD': other_password},
                            REPO / 'backend', 'initialize-other', 90)
            backend = runtime.launch([*command, f'--server.port={port}'], env, REPO / 'backend', 'java')
            runtime.wait_http(origin + '/health/ready', backend)
            settings = {'origin': origin, 'username': 'client-test', 'password': password,
                        'modelOrigin': f'http://127.0.0.1:{model.server_port}/v1'}
            if needs_model_profile:
                token = set_test_agent_model(runtime, model, origin, password)
                if args.agent_review:
                    settings['scenario'] = seed_agent_review(runtime, token)
                if args.agent_delegation:
                    settings['delegation'] = seed_native_delegation(runtime, model, token)
            if needs_web:
                settings['webOrigin'] = web_origin
            if args.workspace_activity:
                settings['activity'] = seed_workspace_activity(runtime, postgres, token)
                evidence = REPO / 'backend/.local/workspace-activity-tests' / run_id
                evidence.mkdir(mode=0o700, parents=True)
                settings['evidenceDirectory'] = str(evidence)
            if args.cross_client or args.agent_rename:
                exchange = Path(tempfile.mkdtemp(prefix='dontskb-cross-client-', dir=config_dir))
                settings['exchange'] = str(exchange)
            if args.cross_client:
                settings.update(otherUsername='client-other', otherPassword=other_password)
            if args.document_export:
                exchange = Path(tempfile.mkdtemp(prefix='dontskb-document-export-', dir=config_dir))
                settings['exportFile'] = str(exchange / 'document-export.zip')
            module.write_private(config, json.dumps(settings))
            target = 'integration_test/java_workspace_test.dart'
            if args.blog:
                target = 'integration_test/blog_publication_test.dart'
            elif args.agent_input or args.agent_workspace_output:
                target = 'integration_test/agent_user_input_test.dart'
            elif args.agent_delegation:
                target = 'integration_test/agent_delegation_test.dart'
            elif args.agent_mcp:
                target = 'integration_test/agent_mcp_native_test.dart'
            elif args.agent_first_send:
                target = 'integration_test/agent_first_send_test.dart'
            elif args.agent_task_updates:
                target = 'integration_test/agent_task_updates_test.dart'
            elif args.capture_inbox:
                target = 'integration_test/capture_inbox_test.dart'
            elif args.document_export:
                target = 'integration_test/document_export_test.dart'
            elif args.workspace_search:
                target = 'integration_test/workspace_search_test.dart'
            browser = None
            if needs_web:
                client_env = {**runtime.environment, 'DONTS_BACKEND_ORIGIN': origin}
                web = runtime.launch(['corepack', 'pnpm', '--filter', '@dontskb/web', 'exec', 'vite',
                                      '--host', '127.0.0.1', '--port', str(web_port), '--strictPort'],
                                     client_env, REPO, 'web')
                runtime.wait_http(web_origin, web)
                if args.agent_review:
                    print(f'Isolated Agent review ready; private fixture configuration: {config}', flush=True)
                    while True:
                        signal.pause()
                if args.workspace_activity:
                    target = 'integration_test/workspace_activity_test.dart'
                    script = 'scripts/workspace-activity-acceptance.mjs'
                elif args.agent_rename:
                    target = 'integration_test/agent_rename_test.dart'
                    script = 'scripts/agent-rename-acceptance.mjs'
                else:
                    target = 'integration_test/cross_client_document_test.dart'
                    script = 'scripts/macos-document-acceptance.mjs'
                browser = runtime.launch(['corepack', 'pnpm', '--filter', '@dontskb/web', 'exec', 'node',
                                          script, str(config)],
                                         client_env, REPO, 'browser')
            print('Isolated backend ready; running ' + target, flush=True)
            workspace_defines = (
                ['--dart-define=DONTS_TEST_WORKSPACE_OUTPUT_ONLY=true']
                if args.agent_workspace_output else []
            )
            fixture = emulator_config(args.android_emulator, config, (port, model.server_port, mcp.server_port, s3_port),
                                      flutter) if args.android_emulator else nullcontext(str(config))
            with fixture as device_config:
                result = subprocess.run([str(flutter), 'test', '--no-pub', target, '-d',
                                         args.android_emulator or 'macos', '--dart-define=DONTS_TEST_CONFIG=' + device_config,
                                         *workspace_defines], cwd=APP, env=runtime.environment, timeout=420)
            if browser is None:
                if args.agent_mcp and result.returncode == 0:
                    if mcp.query_count != 1:
                        raise RuntimeError('Expected exactly one approved remote MCP call.')
                    print('Verified one approved MCP query over the local wire fixture.', flush=True)
                if args.document_export and result.returncode == 0:
                    verify_document_export(Path(settings['exportFile']))
                return result.returncode
            if result.returncode and browser.poll() is None:
                return result.returncode
            browser_code = browser.wait(timeout=20)
            print((directory / 'browser.log').read_text(encoding='utf-8').replace(password, '[redacted]').strip(), flush=True)
            return result.returncode or browser_code
        except (OSError, RuntimeError, subprocess.SubprocessError) as error:
            print(f'Isolated test failed: {error}', file=sys.stderr)
            return 1
        except KeyboardInterrupt:
            return 130
        finally:
            model.task_update_release.set()
            delegation = getattr(model, 'delegation_fixture', None)
            if delegation is not None:
                delegation.release.set()
                delegation.release_slow.set()
            runtime.close()
            config.unlink(missing_ok=True)
            if exchange is not None:
                shutil.rmtree(exchange)
            model.shutdown()
            model.server_close()
            mcp.shutdown()
            mcp.server_close()

if __name__ == '__main__':
    sys.exit(main())
