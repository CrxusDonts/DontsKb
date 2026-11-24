"""Preterminal real Java/JDBC/authenticated SSE with a deliberately gated local provider."""
import json
import threading
import urllib.request
import uuid


MARKER = 'NATIVE_STREAM_PROGRESS:'


def model(handler, payload):
    if MARKER not in str(payload['messages']):
        return False
    if any(message['role'] == 'tool' for message in payload['messages']):
        handler.emit('流式准备与正式执行均已完成。')
        return True
    handler.send_response(200)
    handler.send_header('Content-Type', 'text/event-stream')
    handler.end_headers()
    handler.response_event('response.reasoning_summary_text.delta', delta='先确认问题范围。', item_id='rs_native', output_index=0, summary_index=0)
    handler.response_event('response.output_item.added', output_index=1, item={'id': 'fc_native', 'type': 'function_call', 'call_id': 'native-search', 'name': 'search_knowledge', 'arguments': ''})
    handler.response_event('response.function_call_arguments.delta', output_index=1, item_id='fc_native', delta='{"query":')
    handler.server.native_stream_started.set()
    assert handler.server.native_stream_release.wait(60), 'Test must release the preterminal model gate'
    handler.response_event('response.function_call_arguments.delta', output_index=1, item_id='fc_native', delta='"流式验证"}')
    handler.response_terminal()
    return True


def exercise(runtime, token, checks, provider, browser=None):
    provider.native_stream_started = threading.Event()
    provider.native_stream_release = threading.Event()
    conversation = runtime.call('POST', '/api/v1/agent/conversations', token, {'operationId': str(uuid.uuid4())}, 201)['id']
    try:
        task = runtime.submit(token, conversation, MARKER + '请查询资料后简短回答。')
        assert provider.native_stream_started.wait(8), 'Provider must flush fragments before observing SSE'
        request = urllib.request.Request(runtime.origin + '/api/v1/agent/conversations/' + conversation + '/events?after=0',
            headers={'Authorization': 'Bearer ' + token, 'Accept': 'text/event-stream'})
        observed = []
        with urllib.request.urlopen(request, timeout=15) as stream:
            for raw in stream:
                if not raw.startswith(b'data:'):
                    continue
                event = json.loads(raw[5:])
                if 'kind' not in event:
                    continue
                assert event['schemaVersion'] == 2, event
                observed.append(event)
                if (event.get('payload', {}).get('task') or {}).get('currentAction') == 'preparing:search_knowledge':
                    break
        assert any(event['kind'] == 'thinking_delta' for event in observed)
        assert observed[-1]['payload']['task']['currentAction'] == 'preparing:search_knowledge'
        held = runtime.snapshot(token, conversation)['tasks'][0]
        assert held['status'] == 'running' and held['toolCalls'] == 0 and held['modelRequests'] == 1
        assert not held.get('answer') and not provider.native_stream_release.is_set()
        if browser:
            browser(conversation)
    finally:
        provider.native_stream_release.set()
    completed = runtime.task(token, conversation, task['id'], 'completed')
    assert completed['toolCalls'] == 1 and completed['modelRequests'] == 2
    checks.append('gated local provider: real Java/JDBC/authenticated SSE yields summary and preparing phase before terminal; no premature tool reservation; final execution exactly once')
