"""Real HTTP/JDBC settings checks, using synthetic credentials without provider calls."""
import uuid


def exercise(runtime, token, other, pg, checks):
    for provider in ('tavily', 'e2b'):
        path = '/api/v1/agent/service-settings/' + provider
        initial = runtime.call('GET', path, token)
        assert initial['revision'] == 0 and not initial['credentialConfigured']
        assert initial['templateId'] is None and initial['credentialStorageReady']
        runtime.call('GET', path, None, status=401)
        command = {'operationId': str(uuid.uuid4()), 'baseRevision': 0, 'enabled': True,
                   'apiKey': 'synthetic-service-key-only', 'templateId': 'synthetic-template' if provider == 'e2b' else None,
                   'clearCredential': False}
        saved = runtime.call('PUT', path, token, command)
        assert saved['revision'] == 1 and saved['available'] and saved['credentialConfigured']
        assert 'synthetic-service-key-only' not in str(saved)
        assert runtime.call('GET', path, other)['revision'] == 0
        disabled = {**command, 'operationId': str(uuid.uuid4()), 'baseRevision': 1,
                    'enabled': False, 'apiKey': None}
        assert not runtime.call('PUT', path, token, disabled)['available']
        assert runtime.call('PUT', path, token, command) == saved
        runtime.call('PUT', path, token, {**command, 'enabled': False}, status=409)
        runtime.call('PUT', path, token, {**disabled, 'operationId': str(uuid.uuid4()), 'baseRevision': 0}, status=409)
        cleared = {**disabled, 'operationId': str(uuid.uuid4()), 'baseRevision': 2, 'clearCredential': True}
        assert not runtime.call('PUT', path, token, cleared)['credentialConfigured']
    assert runtime.sql(pg, "SELECT count(*) FROM agent_tool_service_versions WHERE credential LIKE '%synthetic-service-key-only%'") == '0'
    assert runtime.sql(pg, "SELECT count(*) FROM agent_idempotency_operations WHERE scope='tool_service' AND receipt::text LIKE '%synthetic-service-key-only%'") == '0'
    checks.append('real authenticated HTTP/JDBC tool settings: owner isolation, encrypted credentials, CAS, retain/clear and exact replay')
