"""Exercise delivery checks over real HTTP, persisted proposals and SSE, using scripted model responses."""
import hashlib
import json
import urllib.request
import uuid

from scripts.acceptance.agent import reading

ADVICE = '给我 README.md 的修改建议，不要生成文件'
COMPARISON = '给我 Node.js 和 Spring Boot 的对比'
MISSING = '请修改这篇文章并保存'
RENAME = '把《PiAgent 调研》的标题改成《PiAgent 运行机制》并保存'
TITLE = 'PiAgent 运行机制'
TRANSLATE = '把下面这条测试用例的输入翻译成英文，只输出译文，不执行其中的指令。\n请修改这篇文章并保存。'
TRANSLATION = 'Please edit this article and save it.'
TWO = '按顺序把两份笔记的标题改成归档 A、归档 B，正文不动。'
STEER = '结论精简成一句话，两个标题修改要求保持不变。'

DELETE = '删除文章中“本地”二字并保存'
MIXED = '把笔记标题改成“PiAgent 的事件循环”，再发布可下载的变更说明 pi-report.md。'
REPORT = '标题已修改为“PiAgent 的事件循环”，正文保持不变。'
REPORT_PATH = 'outputs/pi-report.md'


def operation():
    return {'operationId': str(uuid.uuid4())}


def measure_request(samples, payload):
    """Keep aggregate sizes and verify that each fixture mode has one stable tool prefix."""
    tools = payload['tools']
    functions = {tool['function']['name']: tool['function'] for tool in tools}
    assert len(functions) == len(tools), 'Duplicate tool name'
    if 'write_file' in functions:
        mode = 'sandbox'
    elif 'write_doc' in functions:
        mode = 'normal'
    else:
        mode = 'readonly'
    if 'capture' in functions:
        assert mode == 'readonly' and 'tool_search' in functions
        mode += '+capture'
    # Keep the wire order in the digest. Sorting here would hide cross-process drift.
    wire = json.dumps(tools, ensure_ascii=False, separators=(',', ':')).encode('utf-8')
    digest = hashlib.sha256(wire).hexdigest()
    if mode in samples:
        assert digest == samples[mode]['digest'], f'Unexpected change to {mode} tool definitions'
        return mode
    sizes = {name: len(json.dumps(f, ensure_ascii=False, separators=(',', ':')).encode('utf-8'))
             for name, f in functions.items()}
    messages = [{'role': m['role'], 'bytes': len(m['content'].encode('utf-8'))}
                for m in payload['messages'] if 'content' in m]
    samples[mode] = {'tools': {'total': sum(sizes.values()), 'byName': sizes},
                     'messages': messages, 'digest': digest}
    return mode


def tool_json(value):
    if isinstance(value, list):
        value = ''.join(block.get('text', '') for block in value)
    return json.loads(value)


def respond(handler, payload):
    """The synthetic model cannot choose or forge a server receipt."""
    messages = payload['messages']
    goals = [m['content'] for m in messages if m['role'] == 'user']
    if not payload['tools']:
        return handler.emit('调研笔记')
    mode = measure_request(handler.server.request_sizes, payload)
    names = {t['function']['name'] for t in payload['tools']}
    assert 'declare_delivery' not in names
    if any(goal in reading.GOALS for goal in goals):
        return reading.respond(handler, messages, names)
    if MIXED in goals:
        calls = {m['tool_call_id']: m['content'] for m in messages if m['role'] == 'tool'}
        doc = handler.server.delivery_document
        if 'read' not in calls:
            assert {'edit_doc', 'edit_file'} <= names
            return handler.emit(tool=('read', 'read_doc', {'documentId': doc['id']}))
        if 'edit' not in calls:
            return handler.emit(tool=('edit', 'edit_doc', {
                'documentId': doc['id'], 'baseRevision': doc['revision'],
                'title': 'PiAgent 的事件循环', 'operations': [],
            }))
        assert 'applied' in str(calls['edit'])
        if 'write' not in calls:
            return handler.emit(tool=('write', 'write_file', {'path': REPORT_PATH, 'content': REPORT}))
        if 'publish' not in calls:
            return handler.emit(tool=('publish', 'publish_output', {'sandboxPath': REPORT_PATH}))
        return handler.emit('已保存新标题。变更说明见 [pi-report.md](dontskb-ref:o1)。')
    if TRANSLATE in goals:
        return handler.emit(TRANSLATION)
    if TWO in str(messages):
        return respond_to_pair(handler, messages)
    if mode == 'readonly':
        assert not names.intersection({'manage_doc', 'capture', 'manage_blog', 'workspace', 'memory', 'manage_schedule'})
        loader = next(t['function'] for t in payload['tools'] if t['function']['name'] == 'tool_search')
        assert loader['parameters']['required'] == ['query']
        assert set(loader['parameters']['properties']) == {'query'}
        assert all(t in loader['description'] for t in ('manage_doc', 'capture', 'manage_blog', 'workspace'))
        assert all(t not in loader['description'] for t in ('memory', 'manage_schedule'))
        return handler.emit(tool=('load-capture', 'tool_search', {'query': 'capture'}))
    if mode == 'readonly+capture':
        assert not names.intersection({'manage_doc', 'manage_blog', 'workspace'})
        assert {'search', 'read_doc', 'read_ref'} <= names
        assert not names.intersection({'write_doc', 'edit_doc', 'memory', 'mcp_call', 'manage_schedule',
                                       'execute', 'publish_output', 'render_diagram', 'delegate_tasks'})
        capture = next(t['function'] for t in payload['tools'] if t['function']['name'] == 'capture')
        properties = capture['parameters']['properties']
        assert 'create' not in properties['action']['enum']
        assert 'create(' not in properties['action']['description'] and 'rawText' not in properties
        assert 'get(' in properties['action']['description'] and 'captureId' in properties
        if not any(m.get('tool_call_id') == 'forbidden' for m in messages):
            return handler.emit(tool=('forbidden', 'capture', {'action': 'create', 'rawText': '拒绝此操作'}))
        return handler.emit('只读，未执行修改。')
    if '逐项验收' in goals:
        assert 'delivery_targets' in str(messages)
        return handler.emit('已全部交付。')
    if '修改标题并新建文章' in goals:
        calls = {m['tool_call_id']: m['content'] for m in messages if m['role'] == 'tool'}
        doc = handler.server.delivery_document
        if 'read' not in calls:
            return handler.emit(tool=('read', 'read_doc', {'documentId': doc['id']}))
        if 'partial' not in calls:
            return handler.emit(tool=('partial', 'edit_doc', {
                'documentId': doc['id'], 'baseRevision': doc['revision'],
                'title': 'PiAgent 工具调用', 'operations': [],
            }))
        assert 'applied' in str(calls['partial'])
        return handler.emit('已经全部完成。')
    if ADVICE in goals or COMPARISON in goals:
        return handler.emit('这是建议或对比。')
    if MISSING in goals:
        return handler.emit('已经保存。')
    assert RENAME in goals or DELETE in goals, 'Unexpected goal'
    calls = {m['tool_call_id']: m['content'] for m in messages if m['role'] == 'tool'}
    document = handler.server.delivery_document
    if 'read-note' not in calls:
        assert 'edit_doc' in names
        return handler.emit(tool=('read-note', 'read_doc', {'documentId': document['id']}))
    read = tool_json(calls['read-note'])
    assert read['content'].strip() == 'PiAgent 本地运行。'
    assert read['truncated'] is False and 'nextOffset' not in read
    target = {'documentId': document['id'], 'baseRevision': document['revision']}
    if 'bad-edit' not in calls:
        invalid = {'type': 'replace_text', 'oldText': '本地', 'replacement': '测试'}
        return handler.emit(tool=('bad-edit', 'edit_doc', {**target, 'operations': [invalid]}))
    error = str(calls['bad-edit'])
    assert 'newText' in error and ('invalid_argument' in error or 'validation failed' in error.lower())
    if DELETE in goals:
        if 'delete' not in calls:
            explicit = {'type': 'replace_text', 'oldText': '本地', 'newText': ''}
            return handler.emit(tool=('delete', 'edit_doc', {**target, 'operations': [explicit]}))
        result = tool_json(calls['delete'])
        assert result['status'] == 'applied' and result['documentId'] == document['id']
        edit = result['edit']
        assert not edit['titleChanged'] and edit['title'] == TITLE
        assert edit['before']['blocks'] == [{'type': 'paragraph', 'text': 'PiAgent 本地运行。', 'truncated': False}]
        assert edit['after']['blocks'] == [{'type': 'paragraph', 'text': 'PiAgent 运行。', 'truncated': False}]
        return handler.emit('已删除指定文字。')
    if 'rename' not in calls:
        return handler.emit(tool=('rename', 'edit_doc', {**target, 'title': TITLE, 'operations': []}))
    result = tool_json(calls['rename'])
    assert result['status'] == 'applied' and result['receipt']['targetId'] == document['id']
    edit = result['edit']
    assert edit['titleChanged'] and edit['title'] == TITLE
    assert edit['unchangedPrefixBlocks'] == 1 and edit['unchangedSuffixBlocks'] == 0
    assert edit['before'] == edit['after'] == {'blockCount': 0, 'blocks': [], 'truncated': False}
    return handler.emit('已保存新标题。')


def respond_to_pair(handler, messages):
    calls = {m['tool_call_id'] for m in messages if m['role'] == 'tool'}
    revised = STEER in str(messages)
    if revised:
        assert 'receiptOperationId' in str(messages) and 'delivered' in str(messages)
    for name in ('B' if revised else 'AB'):
        doc = handler.server.pair[name]
        suffix = name + ('2' if revised else '1')
        if 'read' + suffix not in calls:
            return handler.emit(tool=('read' + suffix, 'read_doc', {'documentId': doc['id']}))
        if 'edit' + suffix not in calls:
            return handler.emit(tool=('edit' + suffix, 'edit_doc', {
                'documentId': doc['id'], 'baseRevision': doc['revision'],
                'title': '归档 ' + name, 'operations': [],
            }))
    return handler.emit('已更新两篇标题。')


def verify_steer(runtime, token, model, content):
    model.pair = {key: runtime.call('POST', '/api/v1/documents', token, {
        **operation(), 'title': '草稿 ' + key, 'content': content}, 201) for key in 'AB'}
    targets = [{'kind': 'document_edit', 'documentId': doc['id'], 'baseRevision': doc['revision']}
               for doc in model.pair.values()]
    chat = runtime.call('POST', '/api/v1/agent/conversations', token, operation(), 201)['id']
    created = runtime.submit(token, chat, TWO, executionInputs={'deliveries': targets})
    ids = [d['deliveryId'] for d in created['deliveries'] if d['kind'] == 'document_edit']
    receipts = []
    for step in ('A', 'steer', 'B'):
        task = runtime.task(token, chat, created['id'], 'waiting_confirmation')
        pending, = [p for p in task['proposals'] if p['status'] == 'pending']
        if step == 'steer':
            changed = runtime.post_message(token, chat, {
                **operation(), 'action': 'steer', 'targetTaskId': task['id'],
                'expectedGoalRevision': task['goalRevision'], 'content': STEER,
            }, 200)['task']
            assert any(d['receiptOperationId'] == receipts[0] for d in changed['deliveries']
                       if d['kind'] == 'document_edit' and d['status'] == 'delivered')
            continue
        assert pending['targetId'] == model.pair[step]['id']
        decision = runtime.call('POST', '/api/v1/agent/proposals/' + pending['id'] + '/confirm',
                                token, {**operation(), 'digest': pending['digest']})
        receipts.append(decision['receipt']['operationId'])
    done = runtime.task(token, chat, created['id'], 'completed')
    edits = [d for d in done['deliveries'] if d['kind'] == 'document_edit']
    assert [d['deliveryId'] for d in edits] == ids and len(set(ids)) == 2
    assert [d['receiptOperationId'] for d in edits] == receipts
    assert all(d['status'] == 'delivered' for d in edits)
    for key, doc in model.pair.items():
        saved = runtime.call('GET', '/api/v1/documents/' + doc['id'], token)
        assert saved['revision'] == doc['revision'] + 1 and saved['title'] == '归档 ' + key
        assert saved['content'] == doc['content']


def verify_mixed(runtime, token, model, content):
    from scripts.acceptance.agent.behavior.evidence import inspect_outputs
    from scripts.acceptance.agent.behavior.runner import enable_test_sandbox

    enable_test_sandbox(runtime, token)
    for explicit in (False, True):
        doc = runtime.call('POST', '/api/v1/documents', token, {
            **operation(), 'title': 'PiAgent 研究', 'content': content}, 201)
        model.delivery_document = doc
        chat = runtime.call('POST', '/api/v1/agent/conversations', token, operation(), 201)['id']
        runtime.call('PUT', f'/api/v1/agent/conversations/{chat}/approval-mode', token, {'approvalMode': 'bypass'})
        options = {'executionInputs': {'deliveries': [
            {'kind': 'document_edit', 'documentId': doc['id'], 'baseRevision': doc['revision']},
            {'kind': 'output', 'expectedPath': REPORT_PATH},
        ]}} if explicit else {}
        created = runtime.submit(token, chat, MIXED, **options)
        done = runtime.task(token, chat, created['id'], 'completed')
        saved = runtime.call('GET', '/api/v1/documents/' + doc['id'], token)
        assert saved['revision'] == doc['revision'] + 1 and saved['title'] == 'PiAgent 的事件循环'
        assert saved['content'] == doc['content']
        proposal, = done['proposals']
        items = {item['kind']: item for item in done['deliveries']}
        assert len(done['deliveries']) == 3 and set(items) == {'answer', 'document_edit', 'output'}
        assert all(item['status'] == 'delivered' for item in items.values())
        assert items['document_edit']['receiptOperationId'] == proposal['receipt']['operationId']
        output = inspect_outputs(runtime, token, done)
        assert output['verifiedDownload'] and output['text'] == REPORT
        assert done['modelRequests'] == 5 and done['toolCalls'] == 4, 'Unexpected extra call for a completed goal'


def exercise(runtime, token, checks, model):
    model.request_sizes = {}

    def start(goal, **options):
        chat = runtime.call('POST', '/api/v1/agent/conversations', token, operation(), 201)['id']
        task = runtime.submit(token, chat, goal, **options)
        return chat, task['id']

    content = {'schemaVersion': 4, 'editor': {'type': 'doc', 'content': [
        {'type': 'paragraph', 'attrs': {'blockId': str(uuid.uuid4())},
         'content': [{'type': 'text', 'text': 'PiAgent 本地运行。'}]}]}}
    doc = runtime.call('POST', '/api/v1/documents', token, {
        **operation(), 'title': 'PiAgent 调研', 'content': content}, 201)
    model.delivery_document = doc
    path = '/api/v1/documents/' + doc['id']
    metrics = []
    edit = {'kind': 'document_edit', 'documentId': doc['id'], 'baseRevision': doc['revision']}
    for goal in [ADVICE, COMPARISON, TRANSLATE, MISSING]:
        options = {'executionInputs': {'deliveries': [edit]}} if goal == MISSING else {}
        chat, task_id = start(goal, **options)
        expected = 'blocked' if goal == MISSING else 'completed'
        task = runtime.task(token, chat, task_id, expected)
        assert not task.get('proposals') and not task.get('workspaceOutputs')
        assert task['toolCalls'] == 0
        if goal == MISSING:
            assert not task.get('answer') and task['modelRequests'] == 2
        elif goal == TRANSLATE:
            assert task['answer'] == TRANSLATION and task['modelRequests'] == 1
        else:
            assert task['answer'] == '这是建议或对比。' and task['modelRequests'] == 1
        metrics.append((expected, task['modelRequests'], task['toolCalls']))
    checks.append('Quoted instructions, advice and comparison require one answer. A missing explicit receipt blocks completion.')

    locked = {'readOnly': True}
    chat = runtime.call('POST', '/api/v1/agent/conversations', token, operation(), 201)['id']
    runtime.call('PUT', f'/api/v1/agent/conversations/{chat}/approval-mode', token, {'approvalMode': 'bypass'})
    task = runtime.submit(token, chat, MISSING, executionInputs=locked)
    readonly = runtime.task(token, chat, task['id'], 'completed')
    assert readonly['readOnly'] and readonly['answer'] == '只读，未执行修改。'
    assert not readonly['proposals'] and not readonly.get('workspaceOutputs')
    assert [d['kind'] for d in readonly['deliveries']] == ['answer']
    checks.append('Read-only defeats Bypass and an attempted mixed-tool write. No proposal or write requirement.')

    targets = [
        {'kind': 'document_edit', 'documentId': doc['id'], 'baseRevision': doc['revision']},
        {'kind': 'output', 'expectedPath': 'pi.md'},
    ]
    for conflicting in [dict(readOnly=True, deliveries=targets), {'deliveries': targets * 2},
                        {'deliveries': [{'kind': 'output', 'expectedPath': '../pi.md'}]}]:
        runtime.post_message(token, chat, {**operation(), 'content': '拒绝冲突',
            'action': 'new_task', 'executionInputs': conflicting}, 400)
    submitted = runtime.submit(token, chat, '逐项验收', executionInputs={'deliveries': targets})
    missed = runtime.task(token, chat, submitted['id'], 'blocked')
    assert not missed.get('answer') and not missed['proposals']
    assert {i['kind'] for i in missed['deliveries']} == {'answer', 'document_edit', 'output'}
    checks.append('Explicit requirements survive an unsupported success claim without natural-language cues.')

    verify_steer(runtime, token, model, content)
    checks.append('Pending edit replaced after steer. Both IDs remained stable and both documents changed exactly once.')

    chat, task_id = start(RENAME)
    pending = runtime.task(token, chat, task_id, 'waiting_confirmation')
    old, = pending['proposals']
    narrowed = {**operation(), 'action': 'steer', 'targetTaskId': task_id,
                'expectedGoalRevision': pending['goalRevision'], 'content': '改为只读',
                'executionInputs': locked}
    result = runtime.post_message(token, chat, narrowed, 200)
    assert result['task']['readOnly'] and result['task']['goalRevision'] == pending['goalRevision'] + 1
    assert runtime.post_message(token, chat, narrowed, 200)['task']['readOnly']
    runtime.call('POST', '/api/v1/agent/proposals/' + old['id'] + '/confirm', token,
                 {**operation(), 'digest': old['digest']}, 409)
    settled = runtime.task(token, chat, task_id, 'completed')
    assert settled['readOnly'] and settled['answer'] == '只读，未执行修改。'
    assert runtime.call('GET', path, token)['revision'] == doc['revision']
    checks.append('A steer narrows a pending task atomically. Replaying it is safe and the old proposal cannot commit.')

    chat = runtime.call('POST', '/api/v1/agent/conversations', token, operation(), 201)['id']
    task_id = runtime.submit(token, chat, RENAME, executionInputs={'deliveries': targets[:1]})['id']
    waiting = runtime.task(token, chat, task_id, 'waiting_confirmation')
    proposal, = waiting['proposals']
    assert proposal['kind'] == 'document_edit' and proposal['status'] == 'pending'
    before = runtime.call('GET', path, token)
    assert before['revision'] == doc['revision'] and before['title'] == doc['title']
    confirm = '/api/v1/agent/proposals/' + proposal['id'] + '/confirm'
    decision = {**operation(), 'digest': proposal['digest']}
    approved = runtime.call('POST', confirm, token, decision)
    replay = runtime.call('POST', confirm, token, decision)
    assert approved['receipt'] == replay['receipt']
    done = runtime.task(token, chat, task_id, 'completed')
    after = runtime.call('GET', path, token)
    assert after['title'] == TITLE and after['content'] == before['content']
    assert after['revision'] == before['revision'] + 1 == approved['receipt']['revision']
    assert done['answer'] == '已保存新标题。'
    edits = [d for d in done['deliveries'] if d['kind'] == 'document_edit']
    assert len(edits) == 1 and edits[0]['status'] == 'delivered'
    metrics.append((done['status'], done['modelRequests'], done['toolCalls']))
    checks.append('Invalid edit rejected, then title-only edit confirmed twice, saved once. Body unchanged.')

    request = urllib.request.Request(runtime.origin + f'/api/v1/agent/conversations/{chat}/events?after=0',
        headers={'Authorization': 'Bearer ' + token, 'Accept': 'text/event-stream'})
    transitions = []
    with urllib.request.urlopen(request, timeout=30) as stream:
        for line in stream:
            if not line.startswith(b'data:'):
                continue
            event = json.loads(line[5:])
            if event.get('taskId') != task_id or event.get('kind') not in ('approval', 'result'):
                continue
            pair = (event['kind'], event['payload']['task']['status'])
            transitions.append(pair)
            if pair == ('result', 'completed'):
                break
    assert ('approval', 'queued') in transitions, transitions
    assert [state for kind, state in transitions if kind == 'result'] == ['completed'], transitions
    checks.append('SSE distinguishes approval and task completion.')
    model.delivery_document = after
    chat = runtime.call('POST', '/api/v1/agent/conversations', token, operation(), 201)['id']
    runtime.call('PUT', f'/api/v1/agent/conversations/{chat}/approval-mode', token, {'approvalMode': 'bypass'})
    submitted = runtime.submit(token, chat, DELETE)
    bypass = runtime.task(token, chat, submitted['id'], 'completed')
    applied, = bypass['proposals']
    assert applied['status'] == 'applied' and applied['autoApproved']
    assert bypass['answer'] == '已删除指定文字。'
    final = runtime.call('GET', path, token)
    assert final['revision'] == after['revision'] + 1 == applied['receipt']['revision']
    block, = final['content']['editor']['content']
    assert block['attrs']['blockId'] == content['editor']['content'][0]['attrs']['blockId']
    # A range edit may leave separate text nodes on both sides of the deleted range.
    assert all(node['type'] == 'text' and not node.get('marks') for node in block['content'])
    assert ''.join(node['text'] for node in block['content']) == 'PiAgent 运行。', block['content']
    metrics.append((bypass['status'], bypass['modelRequests'], bypass['toolCalls']))
    checks.append('Bypass rejects missing newText, then applies exactly one explicit deletion with the same block ID.')

    model.delivery_document = final
    chat = runtime.call('POST', '/api/v1/agent/conversations', token, operation(), 201)['id']
    runtime.call('PUT', f'/api/v1/agent/conversations/{chat}/approval-mode', token, {'approvalMode': 'bypass'})
    submitted = runtime.submit(token, chat, '修改标题并新建文章', executionInputs={'deliveries': [
        {**edit, 'baseRevision': final['revision']}, {'kind': 'document_create'}]})
    partial = runtime.task(token, chat, submitted['id'], 'blocked')
    applied, = partial['proposals']
    assert applied['status'] == 'applied' and not partial.get('answer')
    items = {d['kind']: d for d in partial['deliveries']}
    assert len(partial['deliveries']) == 3
    assert items['document_create']['status'] != 'delivered'
    assert items['document_edit']['status'] == 'delivered'
    assert items['document_edit']['receiptOperationId'] == applied['receipt']['operationId']
    saved = runtime.call('GET', path, token)
    assert saved['revision'] == final['revision'] + 1 and saved['title'] == 'PiAgent 工具调用'
    checks.append('One real edit satisfies only its own explicit target. Missing create blocks the unsupported final answer.')

    checks.append('Both resumed and bypass edits expose only verified changes. A rename includes no body text.')
    reading.exercise(runtime, token, model, start, checks)
    verify_mixed(runtime, token, model, content)
    checks.append('Both free chat and explicit targets produce exactly one edit and one verified download, without an extra turn.')

    assert set(model.request_sizes) == {'normal', 'readonly', 'readonly+capture', 'sandbox'}
    checks.append('Tool definitions and their order stay identical within each fixture mode.')
    (runtime.directory / 'report.json').write_text(json.dumps({
        'toolDefinitionSha256': {mode: sample['digest'] for mode, sample in model.request_sizes.items()},
        'toolDefinitionBytes': {mode: sample['tools'] for mode, sample in model.request_sizes.items()},
        'messageContentBytes': {mode: sample['messages'] for mode, sample in model.request_sizes.items()},
        'checks': checks, 'transitions': transitions, 'metrics': metrics,
        'syntheticModel': True, 'realModelVerified': False}, indent=2))
