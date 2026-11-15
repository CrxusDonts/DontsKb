"""Real artifact source/render/S3/approval acceptance; only the model transport is synthetic."""
import hashlib
import json
import os
import re
import urllib.request
import uuid


def graph(label):
    return "<mxGraphModel><root><mxCell id='0'/><mxCell id='1' parent='0'/><mxCell id='a' vertex='1' value='" + label + "' parent='1' style='rounded=1;'><mxGeometry x='10' y='10' width='180' height='80' as='geometry'/></mxCell></root></mxGraphModel>"


def source(kind):
    if kind == 'mermaid':
        return 'graph TD; A[开始]-->B[完整作品]'
    if kind == 'drawio':
        return "<mxfile><diagram id='one' name='第一页'>" + graph('第一页') + "</diagram><diagram id='two' name='第二页'>" + graph('第二页') + '</diagram></mxfile>'
    return '<!doctype html><html><head><meta charset="utf-8"><title>受控作品</title></head><body><h1>HTML完整作品</h1><script>document.body.dataset.artifactRan="yes"</script></body></html>' + '\n<!--' + ('source-line-0123456789\n' * 700) + '-->'


def model(handler, payload):
    results = {}
    for message in payload['messages']:
        if message.get('role') == 'tool':
            value = message['content']
            if isinstance(value, list):
                value = ''.join(block.get('text', '') for block in value)
            results[message['tool_call_id']] = json.loads(value)
    call = lambda id, name, args: handler.emit(tool=(id, name, args))
    goal = ' '.join(str(message.get('content')) for message in payload['messages'] if message.get('role') == 'user')
    if 'ARTIFACT_REPLACE:' in goal:
        return replacement(handler, results, re.search(r'ARTIFACT_REPLACE:([a-f0-9-]{36})', goal).group(1))
    kinds = ['mermaid', 'drawio', 'html']
    missing = [kind for kind in kinds if kind + '-bad' not in results]
    if missing:
        invalid = {'mermaid': 'graph TD; A[unfinished', 'drawio': graph('bad').replace("parent='1'", "parent='missing'"), 'html': '<h1>fragment</h1>'}
        return handler.emit(tools=[(kind+'-bad','prepare_document_artifact',{'kind':kind,'source':invalid[kind]}) for kind in missing])
    for kind in kinds:
        assert results[kind+'-bad']['status'] == 'needs_correction', results[kind+'-bad']
    missing = [kind for kind in kinds if kind+'-fix' not in results]
    if missing:
        handler.server.artifact_guard('all-invalid')
        return handler.emit(tools=[(kind+'-fix','prepare_document_artifact',{'kind':kind,'source':source(kind),'artifactId':results[kind+'-bad']['artifactId'],'expectedVersion':1,'title':kind+'作品'}) for kind in missing])
    artifacts = [results[kind+'-fix'] for kind in kinds]
    for ready in artifacts:
        assert ready['status'] == 'ready' and ready['artifactVersion'] == 2, ready
        assert len(ready['pages']) == {'mermaid':1,'drawio':2,'html':0}[ready['kind']]
    missing = [kind for kind in kinds if kind+'-inspect' not in results]
    if missing:
        return handler.emit(tools=[(kind+'-inspect','inspect_document_artifact',{'artifactId':results[kind+'-fix']['artifactId']}) for kind in missing])
    if 'artifact-document' not in results:
        handler.server.artifact_guard('all-ready')
        body = {'type': 'doc', 'content': [{'type': 'heading', 'attrs': {'level': 2}, 'content': [{'type': 'text', 'text': '真实作品验收'}]}, *[{'type': 'artifact', 'artifactId': artifact['artifactId']} for artifact in artifacts]]}
        return call('artifact-document', 'prepare_document_create', {'title': '实际作品验收', 'format': 'native', 'body': body})
    ready = results['artifact-document']
    assert ready['status'] == 'ready', ready
    if 'artifact-document-inspect' not in results:
        return call('artifact-document-inspect', 'inspect_document_candidate', {'candidateId': ready['candidateId'], 'candidateVersion': ready['candidateVersion'], 'view': 'native'})
    if 'artifact-ask' not in results:
        return call('artifact-ask', 'apply_document_candidate', {'candidateId': ready['candidateId'], 'candidateVersion': ready['candidateVersion'], 'digest': ready['digest']})
    handler.approval_receipt(results['artifact-ask'], 'document_create')
    return handler.emit('三种作品已按正式回执保存；HTML只校验结构，未声称脚本效果已验证。')


def template_instances(values, template_id):
    return {value['sandboxID'] for value in values
            if value.get('sandboxID') and value.get('templateID') == template_id
            and value.get('metadata', {}).get('dontskb_role') == 'agent-code-v1'}


def cancelled_render(runtime, token, checks, provider):
    # Read-only control-plane observation; only the product's own task-cancel endpoint terminates work.
    class NoRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, *_args, **_kwargs):
            return None
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect)
    key = os.environ['TEST_E2B_API_KEY']
    def inventory():
        request = urllib.request.Request('https://api.e2b.app/v2/sandboxes?metadata=dontskb_role%3Dagent-code-v1&limit=100',
                                         headers={'X-API-Key': key})
        with opener.open(request, timeout=10) as response:
            values = json.load(response)
        return template_instances(values, os.environ['TEST_E2B_TEMPLATE_ID'])
    from test_agent import until
    before = inventory()
    provider.artifact_guard = lambda phase: None
    conversation = runtime.call('POST', '/api/v1/agent/conversations', token, {'operationId': str(uuid.uuid4())}, 201)['id']
    task = runtime.submit(token, conversation, 'ARTIFACT_CONTENT: 取消正在准备的远端图形，不保存文章。')
    seen = until(lambda: inventory() - before, timeout=45)
    runtime.call('POST', '/api/v1/agent/tasks/' + task['id'] + '/cancel', token)
    stopped = runtime.task(token, conversation, task['id'], 'cancelled')
    assert not stopped['proposals']
    until(lambda: not (inventory() & seen), timeout=25)
    checks.append('real HTTP cancel while E2B instance exists -> cancelled task without proposal -> original remote instances absent; no direct test kill')


def exercise(runtime, token, other, checks, provider, pg):
    cancelled_render(runtime, token, checks, provider)
    conversation = runtime.call('POST', '/api/v1/agent/conversations', token, {'operationId': str(uuid.uuid4())}, 201)['id']
    before = {doc['id'] for doc in runtime.call('GET', '/api/v1/documents', token)}
    phases = []
    def guard(phase):
        assert {doc['id'] for doc in runtime.call('GET', '/api/v1/documents', token)} == before
        assert all(not task['proposals'] for task in runtime.snapshot(token, conversation)['tasks'])
        phases.append(phase)
    provider.artifact_guard = guard
    task = runtime.submit(token, conversation, '生成Mermaid、完整多页draw.io及HTML，错误自动修正，批准后才保存。ARTIFACT_CONTENT:')
    waiting = runtime.task(token, conversation, task['id'], 'waiting_confirmation', timeout=180)
    proposal, = waiting['proposals']
    path = '/api/v1/agent/proposals/' + proposal['id']
    detail = runtime.call('GET', path, token)
    runtime.call('GET', path, other, status=404)
    (runtime.directory / 'artifact-native-content.json').write_text(json.dumps(detail['afterContent'],ensure_ascii=False,indent=2))
    assert sorted(report['kind'] for report in detail['artifacts']) == ['drawio', 'html', 'mermaid']
    for report in detail['artifacts']:
        assert report['status'] == 'ready'
        request = urllib.request.Request(runtime.origin + '/api/v1/assets/' + report['sourceAssetId'] + '/content', headers={'Authorization': 'Bearer ' + token})
        with urllib.request.urlopen(request, timeout=20) as response:
            raw = response.read()
        assert raw.decode('utf-8') == source(report['kind'])
        assert hashlib.sha256(raw).hexdigest() == report['sourceHash']
        for index, page in enumerate(report['pages']):
            request = urllib.request.Request(runtime.origin + '/api/v1/assets/' + page['assetId'] + '/content', headers={'Authorization': 'Bearer ' + token})
            with urllib.request.urlopen(request, timeout=20) as response:
                png = response.read()
            assert png[:8] == b'\x89PNG\r\n\x1a\n'
            (runtime.directory / (report['kind'] + '-' + str(index) + '.png')).write_bytes(png)
    confirm = {'operationId': str(uuid.uuid4()), 'digest': proposal['digest']}
    first = runtime.call('POST', path + '/confirm', token, confirm)
    assert runtime.call('POST', path + '/confirm', token, confirm) == first
    complete = runtime.task(token, conversation, task['id'], 'completed')
    receipt = complete['proposals'][0]['receipt']
    document = runtime.call('GET', '/api/v1/documents/' + receipt['targetId'], token)
    assert document['content'] == detail['afterContent']
    assert all(report['status'] == 'bound' for report in runtime.call('GET', path, token)['artifacts'])
    assert runtime.sql(pg, "SELECT count(*) FROM agent_document_artifact_bindings WHERE proposal_id='" + proposal['id'] + "'") == '3'
    checks.append('real fixed renderer: Mermaid/draw.io/HTML correction -> all-pages/source hashes -> single native proposal -> transactional BOUND + exact confirmed content + receipt replay + owner isolation')
    (runtime.directory / 'artifact-report.json').write_text(json.dumps({'conversationId': conversation, 'documentId': document['id'], 'taskId': task['id'], 'phasesWithoutBusinessWrites': phases, 'checks': checks, 'syntheticModel': True, 'realRenderer': True}, ensure_ascii=False, indent=2))
    provider.artifact_guard = lambda phase: None
    replacement_conversation = runtime.call('POST', '/api/v1/agent/conversations', token, {'operationId': str(uuid.uuid4())}, 201)['id']
    task = runtime.submit(token, replacement_conversation, '整体替换三类作品，保持块身份和标题。ARTIFACT_CONTENT: ARTIFACT_REPLACE:' + document['id'])
    waiting = runtime.task(token, replacement_conversation, task['id'], 'waiting_confirmation', timeout=180)
    proposal, = waiting['proposals']
    path = '/api/v1/agent/proposals/' + proposal['id']
    changed = runtime.call('GET', path, token)
    old_nodes = document['content']['editor']['content']
    new_nodes = changed['afterContent']['editor']['content']
    assert new_nodes[0] == old_nodes[0]
    for old_node, new_node in zip(old_nodes[1:], new_nodes[1:]):
        assert old_node['attrs']['blockId'] == new_node['attrs']['blockId']
        if 'title' in old_node['attrs']:
            assert old_node['attrs']['title'] == new_node['attrs']['title']
    assert old_nodes[2]['attrs']['sourceAssetId'] != new_nodes[2]['attrs']['sourceAssetId']
    assert old_nodes[2]['attrs']['previewAssetId'] != new_nodes[2]['attrs']['previewAssetId']
    assert old_nodes[3]['attrs']['assetId'] != new_nodes[3]['attrs']['assetId']
    confirm = {'operationId':str(uuid.uuid4()),'digest':proposal['digest']}
    first = runtime.call('POST',path+'/confirm',token,confirm)
    assert runtime.call('POST',path+'/confirm',token,confirm) == first
    complete = runtime.task(token,replacement_conversation,task['id'],'completed')
    assert complete['proposals'][0]['receipt']['action'] == 'document_edit'
    assert runtime.call('GET','/api/v1/documents/'+document['id'],token)['content'] == changed['afterContent']
    checks.append('actual whole-source replacement for Mermaid/draw.io/HTML reads frozen source and preserves block identity/title; source and preview move together with one edit receipt')
    (runtime.directory/'artifact-replacement-report.json').write_text(json.dumps({'documentId':document['id'],'checks':checks},ensure_ascii=False,indent=2))


def replacement(handler, results, document):
    call = lambda id, name, args: handler.emit(tool=(id, name, args))
    if 'replace-read' not in results:
        return call('replace-read', 'read_document_blocks', {'documentId': document, 'view': 'native'})
    read = results['replace-read']
    nodes = read['node']['content'][1:]
    kinds = ['mermaid', 'drawio', 'html']
    missing = [kind for kind in kinds if kind+'-source' not in results]
    if missing:
        return handler.emit(tools=[(kind+'-source','read_block_source',{'documentId':document,'blockId':nodes[kinds.index(kind)]['attrs']['blockId'],'expectedRevision':read['revision']}) for kind in missing])
    for kind in kinds:
        read_source = results[kind+'-source']
        assert read_source['sourceMaterialId']
        if not read_source['complete']:
            if kind+'-source-tail' not in results:
                return call(kind+'-source-tail', 'read_block_source', {'documentId':document,'blockId':nodes[kinds.index(kind)]['attrs']['blockId'],'expectedRevision':read['revision'],'cursor':read_source['cursor']})
            assert results[kind+'-source-tail']['complete']
    missing = [kind for kind in kinds if kind+'-replacement' not in results]
    if missing:
        return handler.emit(tools=[(kind+'-replacement','prepare_document_artifact',{'kind':kind,'source':source(kind).replace('完整作品','替换作品').replace('第一页','替换第一页'),'title':'新标题不覆盖既有标题'}) for kind in missing])
    if 'replacement-edit' not in results:
        return call('replacement-edit','prepare_document_edit',{'documentId':document,'baseRevision':read['revision'],'operations':[{'type':'replace_artifact','blockId':nodes[index]['attrs']['blockId'],'artifactId':results[kind+'-replacement']['artifactId']} for index,kind in enumerate(kinds)]})
    candidate = results['replacement-edit']
    assert candidate['status'] == 'ready', candidate
    if 'replacement-inspect' not in results:
        return call('replacement-inspect','inspect_document_candidate',{'candidateId':candidate['candidateId'],'candidateVersion':candidate['candidateVersion'],'view':'native'})
    if 'replacement-ask' not in results:
        return call('replacement-ask','apply_document_candidate',{'candidateId':candidate['candidateId'],'candidateVersion':candidate['candidateVersion'],'digest':candidate['digest']})
    receipt = handler.approval_receipt(results['replacement-ask'], 'document_edit')
    assert receipt['targetId'] == document
    return handler.emit('三类作品已整体替换，保留既有块身份、标题与布局，以正式修改回执为准。')
