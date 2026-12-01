"""Real persisted conversation targets; deterministic model transport, never a receipt fixture."""
import json
import re
import uuid
import threading
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer


@contextmanager
def backend_control(stop, start):
    """Fault injection for callbacks owning only this acceptance run's Java process."""
    class Control(BaseHTTPRequestHandler):
        def log_message(self, *_args):
            pass

        def do_POST(self):
            action = {'/stop': stop, '/start': start}.get(self.path)
            if action is None:
                self.send_response(404)
            else:
                try:
                    action()
                    self.send_response(204)
                except Exception:
                    self.send_response(503)
            self.end_headers()

    server = ThreadingHTTPServer(('127.0.0.1', 0), Control)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        yield f'http://127.0.0.1:{server.server_port}'
    finally:
        server.shutdown()
        server.server_close()
        thread.join(timeout=5)


def accepts(goal):
    return any(marker in goal for marker in ('HISTORY_APPROVALS', 'WORKSET_FIRST:', 'WORKSET_FOLLOWUP'))


def model(handler, payload):
    goal = next(str(item.get('content')) for item in reversed(payload['messages']) if item.get('role') == 'user')
    if 'WORKSET_FIRST:' not in goal and 'WORKSET_FOLLOWUP' not in goal:
        return legacy_model(handler, payload)
    results = {}
    for message in payload['messages']:
        if message.get('role') != 'tool':
            continue
        value = message['content']
        if isinstance(value, list):
            value = ''.join(block.get('text', '') for block in value)
        try:
            results[message['tool_call_id']] = json.loads(value)
        except (ValueError, TypeError):
            pass
    if 'WORKSET_FIRST:' in goal:
        document = re.search(r'WORKSET_FIRST:([a-f0-9-]{36})', goal).group(1)
        if 'workset-first-read' not in results:
            return handler.emit(tool=('workset-first-read', 'read_document_blocks', {'documentId': document, 'view': 'native'}))
        read = results['workset-first-read']
        if 'workset-first-edit' not in results:
            block = read['node']['content'][2]['attrs']['blockId']
            return handler.emit(tool=('workset-first-edit', 'prepare_document_edit', {
                'documentId': document, 'baseRevision': read['revision'],
                'operations': [{'type': 'delete_blocks', 'blockIds': [block]}]}))
        candidate = results['workset-first-edit']
        assert candidate['status'] == 'ready', candidate
        return handler.emit(tool=('workset-first-ask', 'apply_document_candidate', handler.candidate_input(candidate, approval=True)))
    data = None
    for message in payload['messages']:
        text = str(message.get('content', ''))
        if message.get('role') == 'user' and '以下是本会话冻结的业务事实数据' in text:
            parsed = json.loads(text[text.index('{'):])
            assert parsed.get('contextKind') == 'working_set', parsed
            data = parsed['data']
    assert data is not None, 'Frozen working set must be present as data'
    assert isinstance(data, list), data
    documents = [entry for entry in data if (entry.get('ref') or {}).get('refType') == 'document']
    rejected = [entry for entry in data if (entry.get('ref') or {}).get('refType') == 'proposal' and entry.get('status') == 'rejected']
    assert len(documents) == 1 and len(rejected) == 1 and rejected[0]['ref']['targetId'] == documents[0]['ref']['documentId']
    assert documents[0].get('handle') and rejected[0].get('handle')
    if 'follow-find' not in results:
        return handler.emit(tool=('follow-find', 'search_references', {'refType': 'document', 'limit': 1}))
    match, = results['follow-find']['data']
    assert {'handle', 'refType', 'title'} <= set(match) <= {'handle', 'refType', 'title', 'versionLabel', 'status'}, match
    assert match['refType'] == 'document' and match['title'] == documents[0]['title'], match
    if 'follow-open' not in results:
        return handler.emit(tool=('follow-open', 'open_reference', {'handle': match['handle'], 'limit': 2}))
    first = results['follow-open']['data']
    assert first['hasMore'] and first['nextOffset'] > first['offset'] and len(first['content']) == 2, first
    if 'follow-next' not in results:
        return handler.emit(tool=('follow-next', 'open_reference', {'handle': match['handle'], 'offset': first['nextOffset']}))
    rest = results['follow-next']['data']
    assert rest['offset'] == first['nextOffset'] and not rest['hasMore'] and '第三段' in first['content'] + rest['content']
    assert 'workset-follow-read' not in results or results['workset-follow-read']['documentId'] == documents[0]['ref']['documentId']
    if 'workset-follow-read' not in results:
        return handler.emit(tool=('workset-follow-read', 'read_document_blocks', {'documentId': documents[0]['ref']['documentId'], 'view': 'native'}))
    assert results['workset-follow-read']['revision'] > documents[0]['ref']['revision'], 'Follow-up must reread the newer server revision'
    return handler.emit('已重新读取刚才的文章；先前删除提案被拒绝，未执行删除。')


def legacy_model(handler, payload):
    results = {m['tool_call_id']: m['content'] for m in payload['messages'] if m.get('role') == 'tool'}
    if not results:
        return handler.emit(tools=[('history-' + str(i), 'create_capture_note', {
            'title': '历史定位条目 ' + str(i), 'text': '由实际工具生成的待确认条目 ' + str(i)
        }) for i in range(2)])
    return handler.emit('已处理你确认的条目。')


def exercise(runtime, token, other, checks):
    create = lambda: runtime.call('POST', '/api/v1/agent/conversations', token, {'operationId': str(uuid.uuid4())}, 201)['id']
    target, ordinary = create(), create()
    first = runtime.submit(token, target, 'LONG 历史长内容定位')
    runtime.task(token, target, first['id'], 'completed')
    normal = runtime.submit(token, ordinary, '普通对话继续使用')
    runtime.task(token, ordinary, normal['id'], 'completed')
    pending = runtime.submit(token, target, 'HISTORY_APPROVALS 整理两条资料，分别等待我确认')
    waiting = runtime.task(token, target, pending['id'], 'waiting_confirmation')
    assert len(waiting['proposals']) == 2, 'Both real native HITL proposals must exist'
    snapshot = runtime.snapshot(token, target)
    targets = snapshot['conversation']['attention']
    assert {a['proposalId'] for a in targets} == {p['id'] for p in waiting['proposals']}
    assert all(a['kind'] == 'approval' and a['taskId'] == pending['id'] and a['status'] == 'pending' for a in targets)
    ordinary_view = next(c for c in runtime.call('GET', '/api/v1/agent/conversations', token) if c['id'] == ordinary)
    assert ordinary_view['attention'] == []
    assert not any(key in ordinary_view for key in ['activeTasks', 'completedTasks', 'pendingApprovals'])
    assert runtime.call('GET', '/api/v1/agent/conversations', other) == []
    runtime.call('GET', '/api/v1/agent/conversations/' + target + '/snapshot', other, status=404)
    checks.append('real HTTP owner-isolated task/proposal targets; two actual native HITL capture proposals, completed conversation has no status counters')
    # Separate conversation: a real document read and rejected edit must become bounded
    # data for the next task; the next request must reread the current revision.
    def paragraph(text):
        return {'type': 'paragraph', 'attrs': {'blockId': str(uuid.uuid4())},
                'content': [{'type': 'text', 'text': text}]}
    original = {'schemaVersion': 4, 'editor': {'type': 'doc', 'content': [paragraph('第一段'), paragraph('第二段'), paragraph('第三段')]}}
    document = runtime.call('POST', '/api/v1/documents', token,
        {'operationId': str(uuid.uuid4()), 'title': '工作集真实文章', 'content': original}, 201)
    workset_conversation = create()
    workset_task = runtime.submit(token, workset_conversation, '请先阅读这篇文章并提出删除第三段。WORKSET_FIRST:' + document['id'])
    waiting_workset = runtime.task(token, workset_conversation, workset_task['id'], 'waiting_confirmation')
    workset_proposal, = waiting_workset['proposals']
    rejected = runtime.call('POST', '/api/v1/agent/proposals/' + workset_proposal['id'] + '/reject', token,
        {'operationId': str(uuid.uuid4()), 'digest': workset_proposal['digest']})
    assert rejected['status'] == 'rejected'
    runtime.task(token, workset_conversation, workset_task['id'], 'blocked')
    assert runtime.call('GET', '/api/v1/documents/' + document['id'], token)['content'] == original
    changed = runtime.call('PUT', '/api/v1/documents/' + document['id'], token,
        {'baseRevision': document['revision'], 'title': '工作集当前文章', 'content': original})
    assert changed['revision'] > document['revision']
    follow = runtime.submit(token, workset_conversation, 'WORKSET_FOLLOWUP 精简刚才那篇，不要删除第三段。')
    completed = runtime.task(token, workset_conversation, follow['id'], 'completed')
    assert '被拒绝' in completed['answer'] and '重新读取' in completed['answer']
    assert runtime.call('GET', '/api/v1/documents/' + document['id'], token)['revision'] == changed['revision']
    runtime.call('GET', '/api/v1/agent/conversations/' + workset_conversation + '/snapshot', other, status=404)
    runtime.call('GET', '/api/v1/documents/' + document['id'], other, status=404)
    checks.append('working set: actual read, rejected immutable proposal, search returned a compact handle, two open_reference pages, updated revision, follow-up reread and cross-owner denial')
    return {'conversation': target, 'ordinary': ordinary, 'task': pending['id'], 'firstTask': first['id'], 'proposals': [p['id'] for p in sorted(waiting['proposals'], key=lambda p: p['summary'])]}
