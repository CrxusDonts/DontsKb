"""Real-provider and browser acceptance for the two document workflows."""

import base64
import hashlib
import json
import time
import urllib.request
import uuid


URL = 'https://usemagpie.ai/zh/'
KINDS = ('note', 'link', 'mermaid', 'drawio', 'chat')
BEFORE = '这一段在图表之前，必须保留。'
AFTER = '这一段在图表之后，也必须保留。'


def drawio_source():
    def page(identifier, label):
        return (
            f'<diagram id="{identifier}" name="{label}"><mxGraphModel><root>'
            '<mxCell id="0"/><mxCell id="1" parent="0"/>'
            f'<mxCell id="a" vertex="1" value="{label}" parent="1" style="rounded=1;">'
            '<mxGeometry x="10" y="10" width="180" height="80" as="geometry"/>'
            '</mxCell></root></mxGraphModel></diagram>'
        )
    return '<mxfile>' + page('one', '第一页') + page('two', '第二页') + '</mxfile>'


def operation():
    return str(uuid.uuid4())


def configure(runtime, token, values):
    base = '/api/v1/agent/model-profiles'
    provider_id = runtime.create_test_provider(token, '验收端点', values['TEST_MODEL_BASE_URL'], values['TEST_MODEL_API_KEY'])
    profile = runtime.call('POST', base, token, {
        'operationId': operation(), 'baseRevision': 0, 'name': '工作流验收模型',
        'enabled': True, 'supportsVision': True, 'supportedEfforts': ['low'], 'reasoningEffort': 'low',
        'providerId': provider_id, 'modelName': values['TEST_MODEL_NAME'],
    })
    catalog = runtime.call('GET', base, token)
    runtime.call('PUT', base + '/default', token, {
        'operationId': operation(), 'catalogRevision': catalog['revision'],
        'selection': {'source': 'personal', 'profileId': profile['id'],
                      'catalogRevision': catalog['revision'], 'expectedRevision': profile['revision'],
                      'expectedModelVersion': profile['configurationVersionId']},
    })
    path = '/api/v1/agent/service-settings/tavily'
    settings = runtime.call('GET', path, token)
    result = runtime.call('PUT', path, token, {
        'operationId': operation(), 'baseRevision': settings['revision'], 'enabled': True,
        'apiKey': values['TEST_TAVILY_API_KEY'], 'clearCredential': False,
    })
    assert result['available']


def upload(runtime, token, name, media_type, data):
    ticket = runtime.call('POST', '/api/v1/assets/uploads', token, {
        'operationId': operation(), 'fileName': name, 'contentType': media_type,
        'size': len(data), 'sha256': hashlib.sha256(data).hexdigest(),
    }, 201)
    headers = ticket['headers']
    assert not {'cookie', 'authorization'}.intersection(k.lower() for k in headers)
    request = urllib.request.Request(ticket['url'], data=data, headers=headers, method='PUT')
    class NoRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, *_):
            return None
    try:
        with urllib.request.build_opener(NoRedirect).open(request, timeout=20) as response:
            assert response.status == 200
    except Exception:
        raise RuntimeError('Private fixture upload failed') from None
    return runtime.call('POST', '/api/v1/assets/uploads/' + ticket['asset']['id'] + '/complete', token, status=201)['id']


def paragraph(value):
    return {'type': 'paragraph', 'attrs': {'blockId': operation()},
            'content': [{'type': 'text', 'text': value}]}


def seed(runtime, token, kind, run):
    if kind in ('note', 'link'):
        value = URL if kind == 'link' else '周五前，阿宁负责整理会议纪要。晓晨检查新版页面，周一汇报。'
        result = runtime.call('POST', '/api/v1/captures', token, {
            'clientOperationId': operation(), 'rawText': value,
            'title': f'工作流验收 {kind} {run}',
        }, 201)
        return result['capture'], None
    if kind == 'chat':
        return None, None
    block_id = operation()
    if kind == 'mermaid':
        block = {'type': 'codeBlock', 'attrs': {'blockId': block_id, 'language': 'mermaid'},
                 'content': [{'type': 'text', 'text':
                     'flowchart LR\n  A[客户端] --> B[SQL 层]\n  B --> C[InnoDB]\n  C --> D[数据文件]'}]}
    else:
        xml = drawio_source().encode()
        png = base64.b64decode(
            'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR42mP8/x8AAwMCAO+aC1cAAAAASUVORK5CYII=')
        source = upload(runtime, token, 'original.drawio', 'text/plain', xml)
        preview = upload(runtime, token, 'original.png', 'image/png', png)
        block = {'type': 'diagram', 'attrs': {'blockId': block_id, 'title': '原始图',
                 'sourceAssetId': source, 'previewAssetId': preview, 'widthPercent': 75,
                 'alignment': 'center'}}
    content = {'schemaVersion': 4, 'editor': {'type': 'doc', 'content': [paragraph(BEFORE), block, paragraph(AFTER)]}}
    document = runtime.call('POST', '/api/v1/documents', token, {
        'operationId': operation(), 'title': f'MySQL 工作流图表 {kind} {run}', 'content': content,
    }, 201)
    return document, block_id


def validate(runtime, token, pg, case, original, block, old_documents, browser):
    conv = browser['conversationId']
    task = runtime.task(token, conv, browser['taskId'], 'completed', timeout=45)
    assert 'outcome' not in task and 'kind' not in task and isinstance(task.get('deliveries'), list), 'V2 task must expose deliveries instead of outcome'
    assert all(item['status'] == 'delivered' for item in task['deliveries'] if item.get('required')), 'The saved result must complete the task'
    assert not task.get('blocker'), 'Completed workflow task must not carry a blocker'
    if case == 'chat':
        assert not task['proposals'] and task['toolCalls'] == 0
        assert '2' in task['answer'] or '二' in task['answer']
        return {'modelRequests': task['modelRequests'], 'toolCalls': task['toolCalls']}
    proposal, = task['proposals']
    assert proposal['status'] == 'applied' and proposal['id'] == browser['proposalId'], 'Expected original applied proposal'
    assert task['modelRequests'] == browser['beforeModelRequests'], 'A model was called after approval'
    document = runtime.call('GET', '/api/v1/documents/' + proposal['receipt']['targetId'], token)
    detail = runtime.call('GET', '/api/v1/agent/proposals/' + proposal['id'], token)
    assert document['content'] == detail['afterContent'], 'Saved native content differs from approved content'
    current_documents = {item['id'] for item in runtime.call('GET', '/api/v1/documents', token)}
    request = browser['submission']
    path = f'/api/v1/agent/conversations/{conv}/messages'
    replay = runtime.call('POST', path, token, request, 200)
    assert replay['resolution'] == 'task_created' and replay['task']['id'] == task['id'], 'Replaying the accepted submission must return its original task'
    conflicting_target = dict(request['workflow'])
    if case in ('mermaid', 'drawio'):
        conflicting_target['blockId'] = operation()
    else:
        conflicting_target.update(sourceMode='provided_text', providedText='另一份正文')
    runtime.call('POST', path, token, {**request, 'workflow': conflicting_target}, 409)
    if case in ('mermaid', 'drawio'):
        assert old_documents == current_documents
        assert document['id'] == original['id'] and document['revision'] == original['revision'] + 1
        assert document['title'] == original['title'] and proposal['receipt']['changedBlockIds'] == [block]
        before = original['content']['editor']['content']
        after = document['content']['editor']['content']
        assert before[0] == after[0] and before[2] == after[2] and before[1] != after[1]
        assert before[1]['attrs']['blockId'] == after[1]['attrs']['blockId'] and len(after) == len(before)
        assert any(a['kind'] == case and a.get('pages') for a in detail['artifacts'])
        task_id = str(uuid.UUID(task['id']))
        checkpoint = json.loads(runtime.sql(pg, f"SELECT workflow_checkpoint::text FROM agent_tasks WHERE id='{task_id}'"))
        assert any('review' in key and 'pass' in value for key, value in checkpoint['data'].items())
        if case == 'drawio':
            for key in ('title', 'widthPercent', 'alignment'):
                assert after[1]['attrs'].get(key) == before[1]['attrs'].get(key)
            assert after[1]['attrs']['sourceAssetId'] != before[1]['attrs']['sourceAssetId']
    else:
        assert current_documents == old_documents | {document['id']}, 'Approval must create exactly one article'
        original_capture = runtime.call('GET', '/api/v1/captures/' + original['id'], token)
        assert original_capture['rawText'] == original['rawText']
        assert (
            original_capture['title'] == original['title']
            and original_capture['entries'] == original['entries']
            and original_capture['revision'] == original['revision']
        )
        if case == 'link':
            markdown = detail['afterMarkdown']
            assert URL in markdown and 'magpie' in markdown.casefold(), 'Draft must identify its source'
            assert 'Codex' in markdown and '本地网关' in markdown, 'Draft omitted facts from the extracted page'
            assert task['toolCalls'] == 1
        else:
            assert task['toolCalls'] == 0 and '周五' in detail['afterMarkdown'] and '阿宁' in detail['afterMarkdown']
    return {'documentId': document['id'], 'revision': document['revision'],
            'modelRequests': task['modelRequests'], 'toolCalls': task['toolCalls']}


def exercise(runtime, token, pg, web_origin, values, runs, cases):
    configure(runtime, token, values)
    reports = []
    evidence = runtime.directory / 'document-workflows-report.json'
    with (runtime.directory / 'donts-backend.jar').open('rb') as jar:
        build = hashlib.file_digest(jar, 'sha256').hexdigest()
    for case in cases or KINDS:
        for index in range(1, (runs if case in ('link', 'mermaid') else 1) + 1):
            started = time.monotonic()
            name = f'{case}-{index}'
            report = {'case': name, 'passed': False}
            browser_path = runtime.directory / f'{name}-browser.json'
            try:
                before, block = seed(runtime, token, case, index)
                old_documents = {d['id'] for d in runtime.call('GET', '/api/v1/documents', token)}
                environment = {**runtime.environment, 'DONTS_TEST_ORIGIN': web_origin,
                               'DONTS_TEST_USERNAME': 'agent-test', 'DONTS_TEST_PASSWORD': runtime.password,
                               'DONTS_TEST_EVIDENCE': str(runtime.directory), 'DONTS_TEST_WORKFLOW_CASE': case,
                               'DONTS_TEST_WORKFLOW_RUN': str(index),
                               'DONTS_TEST_WORKFLOW_SOURCE_ID': before['id'] if before else '',
                               'DONTS_TEST_WORKFLOW_BLOCK_ID': block or ''}
                runtime.run(['corepack', 'pnpm', '--filter', '@dontskb/web', 'exec', 'node',
                             'scripts/agent-workflows-acceptance.mjs'], environment, runtime.client, name, 420)
                report['browser'] = json.loads(browser_path.read_text())
                report.update(validate(runtime, token, pg, case, before, block, old_documents, report['browser']))
                report['passed'] = True
            except Exception as error:
                report['failure'] = type(error).__name__
                if isinstance(error, AssertionError) and str(error):
                    report['assertion'] = str(error)
                if browser_path.is_file():
                    report['browser'] = json.loads(browser_path.read_text())
                    task_id = report['browser'].get('taskId')
                    conv = report['browser'].get('conversationId')
                    if task_id and conv:
                        task = next(t for t in runtime.snapshot(token, conv)['tasks'] if t['id'] == task_id)
                        report['taskStatus'] = {key: task.get(key) for key in ('status', 'blocker', 'workflow', 'modelRequests', 'toolCalls')}
            finally:
                report['elapsedSeconds'] = round(time.monotonic() - started, 2)
                reports.append(report)
                evidence.write_text(json.dumps({
                    'model': values['TEST_MODEL_NAME'], 'reasoningEffort': 'low',
                    'jarSha256': build, 'runs': reports,
                }, ensure_ascii=False, indent=2) + '\n')
            if not report['passed']:
                break
    assert all(report['passed'] for report in reports), 'At least one real workflow run failed'
