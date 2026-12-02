"""Local HTML source editing through the real Agent, storage, and approval endpoints."""

import hashlib
import json
import re
import urllib.request
import uuid


OLD_TEXT = '<h1>图表概览</h1>'
NEW_TEXT = '<h1>替换后的图表概览😀</h1>'
SOURCE = (
    '<!doctype html><html><head><meta charset="utf-8"><title>局部编辑验收</title>'
    '</head><body>' + OLD_TEXT + '<p>这段保持原样。</p>'
    '<!-- ' + ('source-0123456789\n' * 750) + '--></body></html>'
)


def model(handler, payload, goal):
    results = {}
    for message in payload['messages']:
        if message.get('role') == 'tool':
            value = message['content']
            if isinstance(value, list):
                value = ''.join(block.get('text', '') for block in value)
            results[message['tool_call_id']] = json.loads(value)

    def call(id, name, args):
        return handler.emit(tool=(id, name, args))

    matching = re.search(r'ARTIFACT_LOCAL_EDIT:(create|edit|conflict):([a-f0-9-]{36})?', goal)
    mode, document_id = matching.groups()
    if mode == 'create':
        if 'html-source' not in results:
            return call('html-source', 'prepare_document_artifact', {'kind': 'html', 'source': SOURCE, 'title': '嵌入图表'})
        artifact = results['html-source']
        assert artifact['status'] == 'ready', artifact
        if 'html-create' not in results:
            return call('html-create', 'prepare_document_create', {
                'title': '文章嵌入产物验收', 'format': 'native',
                'body': {'type': 'doc', 'content': [
                    {'type': 'paragraph', 'content': [{'type': 'text', 'text': '独立正文', 'marks': [{'type': 'bold'}]}]},
                    {'type': 'artifact', 'artifactRef': artifact['artifactRef']},
                    {'type': 'paragraph', 'content': [{'type': 'text', 'text': '原样保留结尾'}]},
                ]},
            })
        candidate = results['html-create']
        action = 'document_create'
    else:
        if 'html-read-document' not in results:
            return call('html-read-document', 'read_document_blocks', {'documentId': document_id, 'view': 'native'})
        read = results['html-read-document']
        block_id = read['node']['content'][1]['attrs']['blockId']
        if 'html-read-source' not in results:
            return call('html-read-source', 'read_block_source', {
                'documentId': document_id, 'blockId': block_id, 'expectedRevision': read['revision'],
            })
        material = results['html-read-source']
        assert material['sourceHash'] == hashlib.sha256(SOURCE.encode()).hexdigest()
        assert not material['complete'] and material['cursor'] and OLD_TEXT in material['source']
        assert SOURCE.startswith(material['source'])
        if 'html-mismatch' not in results:
            return call('html-mismatch', 'prepare_document_artifact', {
                'kind': 'html', 'sourceMaterialId': material['sourceMaterialId'],
                'edits': [{'oldText': '<h1>已不存在的部分</h1>', 'newText': NEW_TEXT}],
            })
        mismatch = results['html-mismatch']
        assert mismatch.get('status') != 'ready' and not mismatch.get('artifactRef'), mismatch
        assert any(issue['code'] == 'source_edit_no_match' for issue in mismatch.get('issues', [])), mismatch
        if mode == 'conflict':
            return handler.emit('源码片段不匹配，原文章没有修改。')
        if 'html-local-edit' not in results:
            return call('html-local-edit', 'prepare_document_artifact', {
                'kind': 'html', 'sourceMaterialId': material['sourceMaterialId'],
                'edits': [{'oldText': OLD_TEXT, 'newText': NEW_TEXT}],
            })
        artifact = results['html-local-edit']
        assert artifact['status'] == 'ready', artifact
        if 'html-edit' not in results:
            return call('html-edit', 'prepare_document_edit', {
                'documentId': document_id, 'baseRevision': read['revision'],
                'operations': [{'type': 'replace_artifact', 'blockId': block_id, 'artifactRef': artifact['artifactRef']}],
            })
        candidate = results['html-edit']
        action = 'document_edit'

    assert candidate['status'] == 'ready', candidate
    if 'html-approval' not in results:
        return call('html-approval', 'apply_document_candidate', handler.candidate_input(candidate, approval=True))
    receipt = handler.approval_receipt(results['html-approval'], action)
    if document_id:
        assert receipt['targetId'] == document_id
    return handler.emit('已收到文章正式保存回执。')


def exercise(runtime, token, other, checks, approve_in_browser):
    def submit(mode, document_id=''):
        conversation = runtime.call('POST', '/api/v1/agent/conversations', token, {
            'operationId': str(uuid.uuid4()),
        }, 201)['id']
        task = runtime.submit(token, conversation, '验收文章嵌入产物。ARTIFACT_LOCAL_EDIT:' + mode + ':' + document_id)
        return conversation, task['id']

    def proposal_for(conversation, task_id):
        waiting = runtime.task(token, conversation, task_id, 'waiting_confirmation')
        proposal, = waiting['proposals']
        assert proposal['status'] == 'pending'
        return proposal, '/api/v1/agent/proposals/' + proposal['id']

    def confirm(conversation, task_id, proposal, path, action, browser_result=None):
        body = {'operationId': str(uuid.uuid4()), 'digest': proposal['digest']}
        first = runtime.call('POST', path + '/confirm', token, body)
        assert runtime.call('POST', path + '/confirm', token, body) == first
        if browser_result is not None:
            assert browser_result == first
        finished = runtime.task(token, conversation, task_id, 'completed')
        assert finished['answer'] == '已收到文章正式保存回执。'
        applied, = finished['proposals']
        assert applied['status'] == 'applied' and applied['receipt']['action'] == action
        return applied['receipt']

    def read_asset(asset):
        request = urllib.request.Request(runtime.origin + '/api/v1/assets/' + asset + '/content',
                                         headers={'Authorization': 'Bearer ' + token})
        with urllib.request.urlopen(request, timeout=20) as response:
            return response.read()

    conversation, task_id = submit('create')
    receipt = confirm(conversation, task_id, *proposal_for(conversation, task_id), 'document_create')
    document_id = receipt['targetId']
    document_path = '/api/v1/documents/' + document_id
    original = runtime.call('GET', document_path, token)
    original_nodes = original['content']['editor']['content']
    original_asset = original_nodes[1]['attrs']['assetId']
    assert read_asset(original_asset) == SOURCE.encode()

    conflict_conversation, conflict_task = submit('conflict', document_id)
    conflict = runtime.task(token, conflict_conversation, conflict_task, 'completed')
    assert conflict['answer'] == '源码片段不匹配，原文章没有修改。' and not conflict['proposals']
    assert runtime.call('GET', document_path, token) == original
    assert read_asset(original_asset) == SOURCE.encode()

    stale_conversation, stale_task = submit('edit', document_id)
    stale_proposal, stale_path = proposal_for(stale_conversation, stale_task)
    concurrent = runtime.call('PUT', document_path, token, {
        'baseRevision': original['revision'], 'title': original['title'] + ' · 并发保存',
        'content': original['content'],
    })
    assert concurrent['revision'] == original['revision'] + 1
    assert concurrent['content'] == original['content']
    stale_decision = {'operationId': str(uuid.uuid4()), 'digest': stale_proposal['digest']}
    stale_result = runtime.call('POST', stale_path + '/confirm', token, stale_decision)
    assert stale_result['status'] == 'conflicted' and not stale_result.get('receipt')
    assert runtime.call('POST', stale_path + '/confirm', token, stale_decision) == stale_result
    stale_outcome = runtime.task(token, stale_conversation, stale_task, 'blocked')
    assert stale_outcome['proposals'][0]['status'] == 'conflicted'
    original = runtime.call('GET', document_path, token)
    assert original['revision'] == concurrent['revision'] and original['title'] == concurrent['title']
    assert original['content'] == concurrent['content']
    assert read_asset(original_asset) == SOURCE.encode()

    conversation, task_id = submit('edit', document_id)
    proposal, path = proposal_for(conversation, task_id)
    preview = runtime.call('GET', path, token)
    runtime.call('GET', path, other, status=404)
    assert preview['beforeContent'] == original['content']
    assert runtime.call('GET', document_path, token) == original
    new_nodes = preview['afterContent']['editor']['content']
    assert len(new_nodes) == len(original_nodes)
    assert new_nodes[0] == original_nodes[0] and new_nodes[2] == original_nodes[2]
    assert new_nodes[1]['type'] == original_nodes[1]['type']
    assert new_nodes[1]['attrs']['blockId'] == original_nodes[1]['attrs']['blockId']
    assert new_nodes[1]['attrs'].get('title') == original_nodes[1]['attrs'].get('title')
    new_asset = new_nodes[1]['attrs']['assetId']
    assert new_asset != original_asset
    expected = SOURCE.replace(OLD_TEXT, NEW_TEXT).encode()
    expected_hash = hashlib.sha256(expected).hexdigest()
    report, = preview['artifacts']
    assert report['kind'] == 'html' and report['status'] == 'ready'
    assert report['sourceAssetId'] == new_asset and report['sourceHash'] == expected_hash
    assert read_asset(new_asset) == expected

    runtime.call('POST', path + '/confirm', token, {
        'operationId': str(uuid.uuid4()), 'digest': '0' * 64,
    }, status=409)
    assert runtime.call('GET', document_path, token) == original
    browser_result = None
    if approve_in_browser:
        (runtime.directory / 'artifact-local-edit-pending.json').write_text(json.dumps({
            'conversationId': conversation, 'taskId': task_id, 'proposalPath': path, 'digest': proposal['digest'],
        }))
        approve_in_browser()
        browser_result = json.loads((runtime.directory / 'artifact-local-edit-browser-result.json').read_text())
    receipt = confirm(conversation, task_id, proposal, path, 'document_edit', browser_result)
    saved = runtime.call('GET', document_path, token)
    assert receipt['targetId'] == document_id
    assert receipt['changedBlockIds'] == [original_nodes[1]['attrs']['blockId']]
    assert receipt['revision'] == saved['revision'] == original['revision'] + 1
    assert saved['title'] == concurrent['title'] and saved['content'] == preview['afterContent']
    bound, = runtime.call('GET', path, token)['artifacts']
    assert bound['status'] == 'bound' and bound['sourceAssetId'] == new_asset
    assert read_asset(new_asset) == expected
    assert read_asset(original_asset) == SOURCE.encode()
    checks.append('actual HTML block source read and local replacement: mismatch and stale approval preserve the article and concurrent edit; pending has no article write; idempotent approval, exact full bytes and intact block identity and surrounding content')
    (runtime.directory / 'artifact-local-edit-report.json').write_text(json.dumps({
        'documentId': document_id, 'conversationId': conversation, 'taskId': task_id,
        'sourceMismatchTaskId': conflict_task, 'staleApprovalTaskId': stale_task,
        'staleApprovalProposalId': stale_proposal['id'], 'proposalId': proposal['id'], 'receipt': receipt,
        'confirmedInBrowser': browser_result is not None,
        'oldRevision': original['revision'], 'newRevision': saved['revision'],
        'oldSourceSha256': hashlib.sha256(SOURCE.encode()).hexdigest(),
        'newSourceSha256': expected_hash,
    }, ensure_ascii=False, indent=2))
