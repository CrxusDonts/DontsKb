"""Real owner configuration/JDBC/HTTP/Responses/approval restart acceptance; provider is explicitly synthetic."""
import json
import threading
import uuid


def exercise(runtime, token, other, checks, provider, pg, restart):
    path = '/api/v1/agent/model-settings'
    runtime.call('GET', path, status=401)
    initial = runtime.call('GET', path, token)
    assert initial['revision'] == 0 and initial['source'] == 'deployment' and initial['credentialStorageReady']
    assert 'apiKey' not in initial and 'credential' not in initial and initial['apiStyle'] == 'responses'
    origin = 'http://127.0.0.1:' + str(provider.server_port)
    expected = {'personal-a': 'synthetic-model-key-a', 'personal-b': 'synthetic-model-key-b'}
    requests = []
    lock = threading.Lock()
    def observe(authorization, body):
        name = body['model']
        if name == 'personal-a':
            assert body.get('reasoning') == {'summary': 'auto'}, 'Pinned version must preserve native summary preference'
        elif name == 'personal-b':
            assert 'reasoning' not in body, 'Summary must remain opt-in per model version'
        key = 'synthetic-ui-key' if name.startswith('ui-') else expected.get(name)
        if key is not None:
            assert authorization == 'Bearer ' + key, 'Configured owner/version must use its own original credential'
            assert key not in json.dumps(body), 'Key must never enter model body/context'
        with lock:
            requests.append(name)
    provider.model_settings_request = observe
    change = {'operationId': str(uuid.uuid4()), 'baseRevision': 0, 'baseUrl': origin, 'modelName': 'personal-a', 'apiKey': expected['personal-a'], 'enabled': True, 'reasoningSummary': True}
    first = runtime.call('PUT', path, token, change)
    assert first['revision'] == 1 and first['hasApiKey'] and first['source'] == 'personal'
    assert first['reasoningSummary'] is True
    assert runtime.sql(pg, 'SELECT reasoning_summary FROM agent_model_configuration_versions WHERE revision=1') == 't'
    assert runtime.call('PUT', path, token, change) == first
    assert runtime.call('GET', path, other)['source'] == 'deployment'
    assert runtime.call('PUT', path, token, {**change, 'modelName': 'changed'}, status=409) == 'operation_conflict'
    assert runtime.call('PUT', path, token, {**change, 'operationId': str(uuid.uuid4())}, status=409) == 'revision_conflict'
    assert runtime.call('PUT', path, token, {**change, 'apiStyle': 'chat'}, status=400) == 'invalid_input'
    old_model = runtime.call('GET', '/api/v1/agent/models', token)[0]
    old_conversation = runtime.call('POST', '/api/v1/agent/conversations', token, {'operationId': str(uuid.uuid4())}, 201)['id']
    before_documents = {doc['id'] for doc in runtime.call('GET', '/api/v1/documents', token)}
    def rich_guard(phase):
        assert {doc['id'] for doc in runtime.call('GET', '/api/v1/documents', token)} == before_documents
        assert all(not item['proposals'] for item in runtime.snapshot(token, old_conversation)['tasks'])
    provider.rich_guard = rich_guard
    task = runtime.submit(token, old_conversation, '生成标题、加粗、两栏、表格和代码，批准后才保存。RICH_CONTENT:')
    waiting = runtime.task(token, old_conversation, task['id'], 'waiting_confirmation')
    assert waiting['modelId'] == old_model['id']
    proposal, = waiting['proposals']
    second = runtime.call('PUT', path, token, {**change, 'operationId': str(uuid.uuid4()), 'baseRevision': 1, 'modelName': 'personal-b', 'apiKey': expected['personal-b'], 'reasoningSummary': False})
    assert second['revision'] == 2
    assert second['reasoningSummary'] is False
    assert runtime.call('PUT', path, token, change) == first
    assert runtime.call('GET', path, token) == second
    # Real process restart uses the same dedicated PG/Redis and encryption key; no in-memory pinning can pass this.
    restart()
    assert runtime.call('GET', path, token) == second
    before_resume = len(requests)
    confirmed = runtime.call('POST', '/api/v1/agent/proposals/' + proposal['id'] + '/confirm', token, {'operationId': str(uuid.uuid4()), 'digest': proposal['digest']})
    assert confirmed['status'] == 'applied'
    finished = runtime.task(token, old_conversation, task['id'], 'completed')
    assert finished['modelId'] == old_model['id'] and 'personal-a' in requests[before_resume:]
    assert finished['proposals'][0]['receipt']['action'] == 'document_create'
    conversation = runtime.call('POST', '/api/v1/agent/conversations', token, {'operationId': str(uuid.uuid4())}, 201)['id']
    newer = runtime.submit(token, conversation, 'MODEL_SETTINGS_SIMPLE: 请简短回答。')
    finished_new = runtime.task(token, conversation, newer['id'], 'completed')
    current_model = runtime.call('GET', '/api/v1/agent/models', token)[0]
    assert finished_new['modelId'] == current_model['id'] != old_model['id']
    assert 'personal-b' in requests
    for key in expected.values():
        assert key not in json.dumps(runtime.snapshot(token, conversation))
        assert runtime.sql(pg, "SELECT count(*) FROM agent_model_configuration_versions WHERE credential LIKE '%" + key + "%'") == '0'
        for table in ['agent_tasks','agent_events','agent_scope_session_state','agent_model_settings_operations']:
            assert runtime.sql(pg, "SELECT count(*) FROM " + table + " t WHERE to_jsonb(t)::text LIKE '%" + key + "%'") == '0'
        for log in runtime.directory.glob('java*.log'):
            assert key not in log.read_text()
    checks.append('owner settings: encrypted immutable versions + exact replay/CAS + auth/owner isolation; real JVM restart then old approval uses original Responses model/key and new task uses replacement')
    (runtime.directory / 'model-settings-report.json').write_text(json.dumps({'checks': checks, 'responsesModelsObserved': requests, 'syntheticProvider': True, 'realModelVerified': False}, ensure_ascii=False, indent=2))
