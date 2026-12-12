"""Real owner configuration/JDBC/HTTP/Responses/approval restart acceptance; provider is explicitly synthetic."""
import json
import threading
import uuid


def exercise(runtime, token, other, checks, provider, pg, restart):
    profiles_path = '/api/v1/agent/model-profiles'
    path = profiles_path
    runtime.call('GET', path, status=401)
    initial = runtime.call('GET', path, token)
    assert initial['revision'] == 0
    assert 'apiKey' not in initial and 'credential' not in initial
    origin = 'http://127.0.0.1:' + str(provider.server_port)
    expected = {'personal-a': 'synthetic-model-key-a', 'personal-b': 'synthetic-model-key-b'}
    requests = []
    lock = threading.Lock()
    def observe(authorization, body):
        name = body['model']
        (runtime.directory / 'model-settings-reasoning-fixture.json').write_text(
            json.dumps({'model': name, 'reasoning': body.get('reasoning')}, ensure_ascii=False))
        if name == 'personal-a':
            assert body.get('reasoning', {}).get('summary') == 'auto', 'Pinned version must preserve native summary preference'
            assert body.get('reasoning', {}).get('effort') == 'low', 'Selected version must preserve its low effort'
        elif name == 'personal-b':
            assert 'summary' not in body.get('reasoning', {}), 'Summary must remain opt-in per model version'
            assert body.get('reasoning', {}).get('effort') == 'low', 'Selected version must preserve its low effort'
        key = 'synthetic-ui-key' if name.startswith('ui-') else expected.get(name)
        if key is not None:
            assert authorization == 'Bearer ' + key, 'Configured owner/version must use its own original credential'
            assert key not in json.dumps(body), 'Key must never enter model body/context'
        with lock:
            requests.append(name)
    provider.model_settings_request = observe
    service_a = runtime.create_test_provider(token, '服务 A', origin, expected['personal-a'])
    change = {'operationId': str(uuid.uuid4()), 'baseRevision': 0, 'name': 'Personal A', 'providerId': service_a, 'modelName': 'personal-a', 'enabled': True, 'reasoningSummary': True, 'reasoningEffort': 'low', 'supportedEfforts': ['low']}
    first = runtime.call('POST', path, token, change)
    assert first['revision'] == 1 and first['providerId'] == service_a and first['reasoningSummary'] is True
    assert runtime.sql(pg, "SELECT reasoning_summary FROM agent_model_profile_versions WHERE version_id='" + first['configurationVersionId'] + "'") == 't'
    assert runtime.call('POST', path, token, change) == first
    assert not runtime.call('GET', path, other)['items']
    assert runtime.call('POST', path, token, {**change, 'modelName': 'changed'}, status=409) == 'operation_conflict'
    assert runtime.call('PUT', path + '/' + first['id'], token, {**change, 'operationId': str(uuid.uuid4()), 'baseRevision': 0}, status=409) == 'revision_conflict'
    catalog = runtime.call('GET', path, token)
    first_selection = {'source': 'personal', 'profileId': first['id'], 'expectedRevision': first['revision'],
                       'expectedModelVersion': first['configurationVersionId'], 'catalogRevision': catalog['revision']}
    runtime.call('PUT', path + '/default', token,
                 {'operationId': str(uuid.uuid4()), 'catalogRevision': catalog['revision'], 'selection': first_selection})
    old_model = {'id': first['id']}
    old_conversation = runtime.call('POST', '/api/v1/agent/conversations', token, {'operationId': str(uuid.uuid4())}, 201)['id']
    before_documents = {doc['id'] for doc in runtime.call('GET', '/api/v1/documents', token)}
    task = runtime.submit(token, old_conversation, 'MODEL_SETTINGS_CREATE: 新建文章，批准后才保存。')
    waiting = runtime.task(token, old_conversation, task['id'], 'waiting_confirmation')
    assert waiting['modelId'] == old_model['id']
    proposal, = waiting['proposals']
    assert proposal['kind'] == 'document_create' and proposal['status'] == 'pending'
    assert {doc['id'] for doc in runtime.call('GET', '/api/v1/documents', token)} == before_documents
    # A separate profile changes the default without mutating the already-selected A version.
    catalog = runtime.call('GET', profiles_path, token)
    service_b = runtime.create_test_provider(token, '服务 B', origin, expected['personal-b'])
    create_b = {'operationId': str(uuid.uuid4()), 'name': 'Personal B', 'providerId': service_b,
                'modelName': 'personal-b', 'enabled': True,
                'baseRevision': 0, 'reasoningSummary': False, 'reasoningEffort': 'low', 'supportedEfforts': ['low']}
    second = runtime.call('POST', profiles_path, token, create_b)
    assert second['reasoningSummary'] is False and second['providerId'] == service_b
    assert runtime.call('POST', profiles_path, token, create_b) == second
    catalog = runtime.call('GET', profiles_path, token)
    selection = {'source': 'personal', 'profileId': second['id'],
                 'expectedRevision': second['revision'], 'expectedModelVersion': second['configurationVersionId'],
                 'catalogRevision': catalog['revision']}
    runtime.call('PUT', profiles_path + '/default', token,
                 {'operationId': str(uuid.uuid4()), 'catalogRevision': catalog['revision'], 'selection': selection})
    assert runtime.call('POST', path, token, change) == first
    assert runtime.call('GET', profiles_path, token)['defaultProfileId'] == second['id']
    # Real process restart uses the same dedicated PG/Redis and encryption key; no in-memory pinning can pass this.
    restart()
    assert runtime.call('GET', profiles_path, token)['defaultProfileId'] == second['id']
    before_resume = len(requests)
    confirmed = runtime.call('POST', '/api/v1/agent/proposals/' + proposal['id'] + '/confirm', token, {'operationId': str(uuid.uuid4()), 'digest': proposal['digest']})
    assert confirmed['status'] == 'applied'
    finished = runtime.task(token, old_conversation, task['id'], 'completed')
    assert finished['modelName'] == 'personal-a'
    assert finished['modelId'] == old_model['id'] and 'personal-a' in requests[before_resume:]
    assert finished['proposals'][0]['receipt']['action'] == 'document_create'
    conversation = runtime.call('POST', '/api/v1/agent/conversations', token, {'operationId': str(uuid.uuid4())}, 201)['id']
    newer = runtime.submit(token, conversation, 'MODEL_SETTINGS_SIMPLE: 请简短回答。')
    finished_new = runtime.task(token, conversation, newer['id'], 'completed')
    assert finished_new['modelName'] == 'personal-b'
    assert finished_new['modelId'] == second['id'] != old_model['id']
    assert 'personal-b' in requests
    for key in expected.values():
        assert key not in json.dumps(runtime.snapshot(token, conversation))
        assert runtime.sql(pg, "SELECT count(*) FROM agent_model_provider_versions WHERE credential LIKE '%" + key + "%'") == '0'
        for table in ['agent_tasks','agent_events','agent_scope_session_state','agent_idempotency_operations']:
            assert runtime.sql(pg, "SELECT count(*) FROM " + table + " t WHERE to_jsonb(t)::text LIKE '%" + key + "%'") == '0'
        for log in runtime.directory.glob('java*.log'):
            assert key not in log.read_text()
    checks.append('owner settings: encrypted immutable versions + exact replay/CAS + auth/owner isolation; real JVM restart then old approval uses original Responses model/key and new task uses replacement')
    (runtime.directory / 'model-settings-report.json').write_text(json.dumps({'checks': checks, 'responsesModelsObserved': requests, 'syntheticProvider': True, 'syntheticProviderOrigin': origin, 'realModelVerified': False}, ensure_ascii=False, indent=2))
