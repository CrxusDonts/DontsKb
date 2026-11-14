"""Real persisted conversation targets; deterministic model transport, never a receipt fixture."""
import json
import uuid


def model(handler, payload):
    results = {m['tool_call_id']: m['content'] for m in payload['messages'] if m.get('role') == 'tool'}
    if not results:
        return handler.emit(tools=[('history-' + str(i), 'create_capture_note', {
            'title': '历史定位条目 ' + str(i), 'text': '由实际工具生成的待确认条目 ' + str(i)
        }) for i in range(2)])
    return handler.emit('已处理你确认的条目。')


def exercise(runtime, token, other, checks):
    create = lambda: runtime.call('POST', '/api/v1/agent/conversations', token, {'operationId': str(uuid.uuid4())}, 201)['id']
    target, ordinary = create(), create()
    first = runtime.submit(token, target, 'LONG 历史长内容定位')
    runtime.task(token, target, first['id'], 'completed')
    normal = runtime.submit(token, ordinary, '普通对话继续使用')
    runtime.task(token, ordinary, normal['id'], 'completed')
    pending = runtime.submit(token, target, 'HISTORY_APPROVALS 整理两条资料，分别等待我确认')
    waiting = runtime.task(token, target, pending['id'], 'waiting_confirmation')
    assert len(waiting['proposals']) == 2, 'Both real native HITL proposals must exist'
    snapshot = runtime.snapshot(token, target)
    targets = snapshot['conversation']['attention']
    assert {a['proposalId'] for a in targets} == {p['id'] for p in waiting['proposals']}
    assert all(a['kind'] == 'approval' and a['taskId'] == pending['id'] and a['status'] == 'pending' for a in targets)
    ordinary_view = next(c for c in runtime.call('GET', '/api/v1/agent/conversations', token) if c['id'] == ordinary)
    assert ordinary_view['attention'] == []
    assert not any(key in ordinary_view for key in ['activeTasks', 'completedTasks', 'pendingApprovals'])
    assert runtime.call('GET', '/api/v1/agent/conversations', other) == []
    runtime.call('GET', '/api/v1/agent/conversations/' + target + '/snapshot', other, status=404)
    checks.append('real HTTP owner-isolated task/proposal targets; two actual native HITL capture proposals, completed conversation has no status counters')
    return {'conversation': target, 'ordinary': ordinary, 'task': pending['id'], 'firstTask': first['id'], 'proposals': [p['id'] for p in sorted(waiting['proposals'], key=lambda p: p['summary'])]}
