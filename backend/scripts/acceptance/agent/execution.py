"""Actual HTTP/PG/SSE execution history checks; model transport remains explicitly synthetic."""
import json
import urllib.request


def exercise(runtime, token, other, checks, pg):
    task = runtime.sql(pg, "SELECT task_id FROM agent_execution_items WHERE kind='tool' ORDER BY ordinal DESC LIMIT 1")
    assert task, 'Real tool loop must have persisted execution items'
    path = f'/api/v1/agent/tasks/{task}/execution-items'
    page = runtime.call('GET', path, token)
    assert page['items']
    item = next(row for row in page['items'] if row['kind'] == 'tool')
    assert item['status'] in ['completed', 'failed', 'needs_correction', 'interrupted', 'unknown', 'rejected']
    detail = runtime.call('GET', path + '/' + item['id'], token)
    assert detail['input'] and 'synthetic-contract-only' not in json.dumps(detail)
    assert detail['item']['callId'] == item['callId']
    assert runtime.call('GET', path + '/' + item['id'], token) == detail
    runtime.call('GET', path, other, status=404)
    runtime.call('GET', path + '/' + item['id'], other, status=404)
    runtime.call('GET', path, status=401)
    assert runtime.sql(pg, "SELECT count(*) FROM agent_execution_items WHERE task_id='" + task + "'") != '0'
    conversation = runtime.sql(pg, "SELECT conversation_id FROM agent_tasks WHERE id='" + task + "'")
    request = urllib.request.Request(runtime.origin + f'/api/v1/agent/conversations/{conversation}/events?after=0',
        headers={'Authorization': 'Bearer ' + token, 'Accept': 'text/event-stream'})
    observed = False
    with urllib.request.urlopen(request, timeout=15) as stream:
        for _ in range(1000):
            line = stream.readline().decode()
            if not line:
                break
            if line.startswith('data:'):
                event = json.loads(line[5:].strip())
                if 'kind' in event:
                    assert event['schemaVersion'] == 2, event
                if event.get('payload', {}).get('executionItem'):
                    assert 'input' not in event['payload']['executionItem']
                    observed = True
                    break
    assert observed, 'Authenticated replay must carry persisted execution summaries'
    checks.append('real PG/Java execution items: detail reload, owner isolation, no unauthenticated reads and authenticated SSE summary replay')
