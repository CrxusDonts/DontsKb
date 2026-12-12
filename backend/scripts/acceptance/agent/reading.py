"""Read-only delivery through real HTTP, including a concurrent edit between search and read."""
import json
import uuid

from scripts.acceptance.agent.document_workflows import paragraph, upload

FILE = '读取附件 gateway.csv，告诉我最慢的路由。'
EMPTY = '仅查看输入队列的大纲，并给出引用。'
VERSIONS = '对照输入队列更新前后的内容，分别引用两个版本。'
FOLLOWUP = '把刚才两版的引用再列一次。'
GOALS = {FILE, EMPTY, VERSIONS, FOLLOWUP}


def respond(handler, messages, names):
    goal = next(m['content'] for m in reversed(messages) if m.get('role') == 'user' and m['content'] in GOALS)
    results = {m['tool_call_id']: m['content'] for m in messages if m.get('role') == 'tool'}
    assert {'read_file', 'write_file', 'execute', 'edit_doc'}.isdisjoint(names)
    if goal == FOLLOWUP:
        return handler.emit(handler.server.version_links)
    if goal == FILE:
        if 'missing' not in results:
            context = str(messages)
            assert 'input:1' in context and 'gateway.csv' in context and 'probe-137' not in context
            return handler.emit(tool=('missing', 'read_ref', {'handle': 'input:2'}))
        assert 'probe-137' not in str(results['missing'])
        if 'file' not in results:
            return handler.emit(tool=('file', 'read_ref', {'handle': 'input:1'}))
        assert 'probe-137' in str(results['file'])
        return handler.emit('probe-137')

    query = {'scope': 'knowledge', 'query': '输入队列'}
    if 'find' not in results:
        return handler.emit(tool=('find', 'search', query))
    first = json.loads(results['find'])['data'][0]['handle']
    if goal == EMPTY:
        if 'outline' not in results:
            return handler.emit(tool=('outline', 'read_doc', {'documentId': first, 'mode': 'outline', 'offset': 9999}))
        return handler.emit(f'[资料](dontskb-material:{first})')

    if 'old' not in results:
        handler.server.advance_document()
        return handler.emit(tool=('old', 'read_ref', {'handle': first}))
    assert '单条操作' in str(results['old'])
    if 'again' not in results:
        return handler.emit(tool=('again', 'search', query))
    second = json.loads(results['again'])['data'][0]['handle']
    assert second != first
    if 'new' not in results:
        return handler.emit(tool=('new', 'read_doc', {'documentId': second}))
    assert '批量操作' in str(results['new'])
    handler.server.version_links = f'[旧版](dontskb-material:{first})和[新版](dontskb-material:{second})。'
    return handler.emit(handler.server.version_links)


def exercise(runtime, token, model, start, checks):
    def run(goal, status='completed', **inputs):
        chat, task = start(goal, executionInputs={'readOnly': True, **inputs})
        return runtime.task(token, chat, task, status)

    asset = upload(runtime, token, 'gateway.csv', 'text/csv', b'route,duration\nprobe-137,87\n')
    answer = run(FILE, inputAssetIds=[asset])
    assert answer['answer'] == 'probe-137' and answer['readOnly'] and not answer.get('sandbox')
    checks.append('Read-only sees only its own input handle and reads the CSV without command execution.')

    def document(text):
        return {'title': '输入队列', 'content': {'schemaVersion': 4, 'editor': {
            'type': 'doc', 'content': [paragraph(text)]}}}

    doc = runtime.call('POST', '/api/v1/documents', token, {
        'operationId': str(uuid.uuid4()), **document('单条操作。')}, 201)
    blocked = run(EMPTY, 'blocked')
    assert blocked['blocker'] == 'answer_citations_unverified' and not blocked.get('answer')
    checks.append('An empty outline cannot serve as citation evidence.')

    def advance():
        runtime.call('PUT', '/api/v1/documents/' + doc['id'], token, {
            'baseRevision': doc['revision'], **document('批量操作。')})

    model.advance_document = advance
    try:
        chat, first = start(VERSIONS, executionInputs={'readOnly': True})
        answer = runtime.task(token, chat, first, 'completed')['answer']
        assert answer.count('dontskb-material:') == 2 and '旧版' in answer and '新版' in answer
        assert answer != model.version_links
        second = runtime.submit(token, chat, FOLLOWUP, executionInputs={'readOnly': True})
        repeated = runtime.task(token, chat, second['id'], 'completed')
        assert repeated['answer'] == answer
    finally:
        del model.advance_document
        if hasattr(model, 'version_links'):
            del model.version_links
    checks.append('A concurrent edit preserves both versions. The follow-up reuses both material IDs.')
