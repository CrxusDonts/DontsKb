"""Semantic edits through actual Harness/preview/approval, never through a mock business API."""
import json
import re
import uuid


def model(handler, payload):
    results = {}
    for message in payload['messages']:
        if message.get('role') == 'tool':
            value = message['content']
            if isinstance(value, list):
                value = ''.join(block.get('text', '') for block in value)
            results[message['tool_call_id']] = json.loads(value)
    goal = ' '.join(str(m.get('content')) for m in payload['messages'] if m.get('role') == 'user')
    document = re.search(r'SEMANTIC_CONTENT:([a-f0-9-]{36})', goal).group(1)
    call = lambda id, name, args: handler.emit(tool=(id, name, args))
    if 'semantic-read' not in results:
        return call('semantic-read', 'read_document_blocks', {'documentId': document, 'view': 'native'})
    read = results['semantic-read']
    paragraph, table, _ = read['node']['content']
    base = {'documentId': document, 'baseRevision': read['revision'], 'operations': [{'type': 'format_text', 'blockId': paragraph['attrs']['blockId'], 'text': '精确样式', 'expectedOccurrences': 2, 'addMarks': [{'type': 'underline'}]}]}
    if 'semantic-bad' not in results:
        return call('semantic-bad', 'prepare_document_edit', base)
    assert results['semantic-bad']['issues'][0]['code'] == 'TEXT_MATCH_MISMATCH'
    if 'semantic-fix' not in results:
        handler.server.semantic_guard()
        base['operations'][0]['expectedOccurrences'] = 1
        base['operations'] += [{'type': 'convert_block', 'blockId': paragraph['attrs']['blockId'], 'kind': 'heading', 'level': 3}, {'type': 'edit_table', 'blockId': table['attrs']['blockId'], 'action': 'merge_cells', 'row': 0, 'column': 0, 'rowCount': 2, 'columnCount': 2}]
        if results['semantic-bad'].get('candidateRef'):
            return call('semantic-fix', 'revise_document_candidate', {'candidateRef': results['semantic-bad']['candidateRef'], 'operations': base['operations']})
        base.update(candidateId=results['semantic-bad']['candidateId'], expectedVersion=1)
        return call('semantic-fix', 'prepare_document_edit', base)
    ready = results['semantic-fix']
    assert ready['status'] == 'ready', ready
    if ready.get('candidateRef'):
        assert ready['candidateRef'] != results['semantic-bad']['candidateRef']
    else:
        assert ready['candidateVersion'] == 2, ready
    if 'semantic-inspect' not in results:
        return call('semantic-inspect', 'inspect_document_candidate', {**handler.candidate_input(ready), 'view': 'native'})
    assert results['semantic-inspect']['candidate']['candidateVersion'] == 2
    if 'semantic-ask' not in results:
        return call('semantic-ask', 'apply_document_candidate', handler.candidate_input(ready, approval=True))
    receipt = handler.approval_receipt(results['semantic-ask'], 'document_edit')
    assert receipt['targetId'] == document
    return handler.emit('已按正式回执完成精确样式、标题和无损表格合并。')


def exercise(runtime, token, checks, provider):
    def node(kind, content, **attrs):
        return {'type': kind, 'attrs': {'blockId': str(uuid.uuid4()), **attrs}, 'content': content}
    paragraph = node('paragraph', [{'type': 'text', 'text': '精确', 'marks': [{'type': 'italic'}]}, {'type': 'text', 'text': '样式与原文', 'marks': [{'type': 'bold'}]}])
    rich = [node('paragraph', [{'type': 'text', 'text': '单元格一', 'marks': [{'type': 'bold'}]}]), node('codeBlock', [{'type': 'text', 'text': 'int value = 1;'}], language='java'), node('paragraph', [{'type': 'text', 'text': '单元格三'}]), node('paragraph', [{'type': 'text', 'text': '单元格四'}])]
    table = node('table', [node('tableRow', [node('tableCell', [rich[0]]), node('tableCell', [rich[1]])]), node('tableRow', [node('tableCell', [rich[2]]), node('tableCell', [rich[3]])])])
    untouched = node('paragraph', [{'type': 'text', 'text': '独立段落原样保留', 'marks': [{'type': 'italic'}]}])
    original = {'schemaVersion': 4, 'editor': {'type': 'doc', 'content': [paragraph, table, untouched]}}
    document = runtime.call('POST', '/api/v1/documents', token, {'operationId': str(uuid.uuid4()), 'title': '语义操作验收', 'content': original}, 201)
    conversation = runtime.call('POST', '/api/v1/agent/conversations', token, {'operationId': str(uuid.uuid4())}, 201)['id']
    def guard():
        assert runtime.call('GET', '/api/v1/documents/' + document['id'], token)['content'] == original
        assert all(not task['proposals'] for task in runtime.snapshot(token, conversation)['tasks'])
    provider.semantic_guard = guard
    task = runtime.submit(token, conversation, '对已读正文精确添加样式，转换标题，合并表格保留代码和样式。SEMANTIC_CONTENT:' + document['id'])
    waiting = runtime.task(token, conversation, task['id'], 'waiting_confirmation')
    proposal, = waiting['proposals']
    path = '/api/v1/agent/proposals/' + proposal['id']
    preview = runtime.call('GET', path, token)
    heading, merged, untouched_preview = preview['afterContent']['editor']['content']
    assert untouched_preview == untouched
    assert preview['beforeContent'] == original
    current = runtime.call('GET', '/api/v1/documents/' + document['id'], token)
    assert current['revision'] == document['revision'] and current['content'] == original
    assert heading['type'] == 'heading' and heading['attrs']['blockId'] == paragraph['attrs']['blockId']
    assert heading['content'][0]['marks'] == [{'type': 'italic'}, {'type': 'underline'}]
    assert merged['attrs']['blockId'] == table['attrs']['blockId']
    assert merged['content'][0]['content'][0]['content'] == rich
    assert merged['content'][0]['content'][0]['attrs']['rowspan'] == 2
    confirm = {'operationId': str(uuid.uuid4()), 'digest': proposal['digest']}
    first = runtime.call('POST', path + '/confirm', token, confirm)
    assert runtime.call('POST', path + '/confirm', token, confirm) == first
    finished = runtime.task(token, conversation, task['id'], 'completed')
    applied, = finished['proposals']
    receipt = applied['receipt']
    saved = runtime.call('GET', '/api/v1/documents/' + document['id'], token)
    assert applied['status'] == 'applied' and receipt['action'] == 'document_edit'
    assert receipt['targetId'] == document['id'] and receipt['revision'] == saved['revision'] == document['revision'] + 1
    assert {paragraph['attrs']['blockId'], table['attrs']['blockId']} <= set(receipt['changedBlockIds'])
    assert untouched['attrs']['blockId'] not in receipt['changedBlockIds']
    assert saved['content'] == preview['afterContent']
    checks.append('semantic: real read -> mismatch correction same candidate -> exact styled fragments + heading + lossless native table merge without touching an adjacent formatted paragraph -> approval -> exact new revision and idempotent receipt')
    (runtime.directory / 'semantic-report.json').write_text(json.dumps({'documentId': document['id'], 'conversationId': conversation, 'taskId': task['id'], 'receipt': receipt, 'checks': checks}, ensure_ascii=False, indent=2))
    provider.semantic_guard = lambda: None
