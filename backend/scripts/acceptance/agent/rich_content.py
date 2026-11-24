"""Deterministic provider script; actual candidate, JDBC, HTTP and SSE are never mocked."""

import json
import uuid
import urllib.request


def rich_body(ratios):
    def paragraph(text, marks=None):
        return {'type': 'paragraph', 'content': [{'type': 'text', 'text': text, **({'marks': marks} if marks else {})}]}
    return {'type': 'doc', 'content': [
        {'type': 'heading', 'attrs': {'level': 2}, 'content': [{'type': 'text', 'text': '原生候选验收'}]},
        paragraph('保留加粗与中文😀', [{'type': 'bold'}]),
        {'type': 'columns', 'attrs': {'ratios': ratios}, 'content': [
            {'type': 'column', 'content': [paragraph('左栏真实内容')]},
            {'type': 'column', 'content': [paragraph('右栏真实内容')]}]},
        {'type': 'table', 'content': [{'type': 'tableRow', 'content': [
            {'type': 'tableCell', 'content': [paragraph('A')]},
            {'type': 'tableCell', 'content': [paragraph('B')]}]}]},
        {'type': 'codeBlock', 'attrs': {'language': 'java'}, 'content': [{'type': 'text', 'text': 'System.out.println("原生正文");'}]},
    ]}


def model(handler, payload):
    results = {}
    for message in payload['messages']:
        if message.get('role') == 'tool':
            value = message['content']
            if isinstance(value, list):
                value = ''.join(block.get('text', '') for block in value)
            results[message['tool_call_id']] = json.loads(value)
    def call(id, name, args):
        return handler.emit(tool=(id, name, args))
    if 'rich-bad' not in results:
        return call('rich-bad', 'prepare_document_create', {'title': '富文本候选验收', 'format': 'native', 'body': rich_body([70, 50])})
    invalid = results['rich-bad']
    assert invalid['status'] == 'needs_correction'
    assert invalid['issues'][0]['code'] == 'COLUMN_RATIOS_SUM_INVALID'
    assert invalid['issues'][0]['path'] == '/body/content/2/attrs/ratios'
    assert invalid['issues'][0]['expected']['sum'] == 100
    if 'rich-fix' not in results:
        handler.server.rich_guard('invalid')
        if invalid.get('candidateRef'):
            return call('rich-fix', 'revise_document_candidate', {'candidateRef': invalid['candidateRef'], 'title': '富文本候选验收', 'format': 'native', 'body': rich_body([60, 40])})
        return call('rich-fix', 'prepare_document_create', {'title': '富文本候选验收', 'format': 'native', 'body': rich_body([60, 40]), 'candidateId': invalid['candidateId'], 'expectedVersion': 1})
    ready = results['rich-fix']
    assert ready['status'] == 'ready'
    if ready.get('candidateRef'):
        assert ready['candidateRef'] != invalid['candidateRef']
    else:
        assert ready['candidateVersion'] == 2 and ready['candidateId'] == invalid['candidateId']
    if 'rich-inspect' not in results:
        handler.server.rich_guard('ready')
        return call('rich-inspect', 'inspect_document_candidate', {**handler.candidate_input(ready), 'view': 'native'})
    inspected = results['rich-inspect']
    assert inspected['content']['editor']['content'][2]['attrs']['ratios'] == [60, 40]
    assert inspected['candidate']['candidateVersion'] == 2
    if 'rich-stale' not in results:
        if ready.get('candidateRef'):
            return call('rich-stale', 'apply_document_candidate', {'candidateRef': invalid['candidateRef']})
        return call('rich-stale', 'apply_document_candidate', {'candidateId': ready['candidateId'], 'candidateVersion': 1, 'digest': ready['digest']})
    assert results['rich-stale']['decisionSource'] == 'system_validation'
    assert results['rich-stale']['diagnostic']['issues'][0]['code'] == 'CANDIDATE_NOT_READY'
    if 'rich-approve' not in results:
        handler.server.rich_guard('stale-denied')
        return call('rich-approve', 'apply_document_candidate', handler.candidate_input(ready, approval=True))
    handler.approval_receipt(results['rich-approve'], 'document_create')
    return handler.emit('已按正式回执保存富文本文章。')


def exercise(runtime, token, other, checks, provider, pg):
    conversation = runtime.call('POST', '/api/v1/agent/conversations', token, {'operationId': str(uuid.uuid4())}, 201)['id']
    before = {doc['id'] for doc in runtime.call('GET', '/api/v1/documents', token)}
    guarded = []
    def guard(phase):
        assert {doc['id'] for doc in runtime.call('GET', '/api/v1/documents', token)} == before
        assert all(not task['proposals'] for task in runtime.snapshot(token, conversation)['tasks'])
        guarded.append(phase)
    provider.rich_guard = guard
    task = runtime.submit(token, conversation, '生成标题、加粗、两栏、表格和代码，错误先自修正，批准后才保存。RICH_CONTENT:')
    waiting = runtime.task(token, conversation, task['id'], 'waiting_confirmation')
    assert guarded == ['invalid', 'ready', 'stale-denied']
    proposal, = waiting['proposals']
    assert proposal['status'] == 'pending'
    path = '/api/v1/agent/proposals/' + proposal['id']
    runtime.call('GET', path, other, status=404)
    preview = runtime.call('GET', path, token)
    assert preview['afterContent']['schemaVersion'] == 4
    expected = preview['afterContent']
    assert expected['editor']['content'][2]['attrs']['ratios'] == [60, 40]
    confirm = {'operationId': str(uuid.uuid4()), 'digest': proposal['digest']}
    first = runtime.call('POST', path + '/confirm', token, confirm)
    assert runtime.call('POST', path + '/confirm', token, confirm) == first
    complete = runtime.task(token, conversation, task['id'], 'completed')
    receipt = complete['proposals'][0]['receipt']
    document = runtime.call('GET', '/api/v1/documents/' + receipt['targetId'], token)
    assert document['content'] == expected, 'Confirmation must save the exact frozen native tree and block identities'
    assert {doc['id'] for doc in runtime.call('GET', '/api/v1/documents', token)} == before | {document['id']}
    assert runtime.sql(pg, "SELECT count(*) FROM agent_document_candidate_versions v JOIN agent_document_candidates c ON c.id=v.candidate_id WHERE c.task_id='" + task['id'] + "'") == '2'
    request = urllib.request.Request(runtime.origin + f'/api/v1/agent/conversations/{conversation}/events?after=0', headers={'Authorization': 'Bearer ' + token, 'Accept': 'text/event-stream'})
    events = []
    with urllib.request.urlopen(request, timeout=20) as stream:
        for raw in stream:
            if raw.startswith(b'data:'):
                event = json.loads(raw[5:])
                if 'kind' not in event:
                    continue
                assert event['schemaVersion'] == 2, event
                events.append(event)
                if event['kind'] == 'result' and event['payload']['task']['status'] == 'completed':
                    break
    assert events and [event['sequence'] for event in events] == list(range(1, events[-1]['sequence'] + 1))
    assert ''.join(event['payload'].get('text', '') for event in events if event['kind'] == 'message_delta') == complete['answer']
    checks.append('rich native: real persisted invalid -> v2 ready -> inspect -> stale ASK system rejection -> valid ASK -> exact confirmed native document + receipt + idempotent replay + authenticated SSE + owner isolation')
    (runtime.directory / 'rich-report.json').write_text(json.dumps({'checks': checks, 'taskId': task['id'], 'documentId': document['id'], 'conversationId': conversation, 'phasesWithoutBusinessWrites': guarded, 'syntheticModel': True, 'realModelVerified': False}, ensure_ascii=False, indent=2))
    provider.rich_guard = lambda phase: None
    return conversation
