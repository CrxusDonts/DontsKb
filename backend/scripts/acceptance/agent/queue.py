"""Exercise versioned queue actions against the real worker and authenticated HTTP API."""
import uuid

RUNNING_GOAL = '整理本周阅读记录，提炼三条结论。'


def new_chat(runtime, token):
    return runtime.call('POST', '/api/v1/agent/conversations', token,
                        {'operationId': str(uuid.uuid4())}, 201)['id']


def start_active(runtime, token, chat):
    task = runtime.submit(token, chat, RUNNING_GOAL)
    return runtime.task(token, chat, task['id'], 'running')


def exercise(runtime, token, other, checks, gate):
    chat = new_chat(runtime, token)
    active = start_active(runtime, token, chat)
    queued = runtime.submit(token, chat, '可以的话，配几张图。')
    assert queued['canManageQueuedTask'] and queued['canApplyQueuedText'], queued
    target = {'targetTaskId': active['id'], 'targetGoalRevision': active['goalRevision']}
    action = {'action': 'apply', 'operationId': str(uuid.uuid4()),
              'goalRevision': queued['goalRevision'], **target}
    path = f"/api/v1/agent/tasks/{queued['id']}/queue-action"
    runtime.call('POST', path, other, action, 404)
    edited = '配两张图，分别说明方法和结果。'
    updated = runtime.call('PATCH', f"/api/v1/agent/tasks/{queued['id']}", token, {
        'operationId': str(uuid.uuid4()), 'baseRevision': queued['goalRevision'], 'instruction': edited})
    runtime.call('POST', path, token, action, 409)
    stored = runtime.task(token, chat, queued['id'], 'queued')
    assert stored['goal'] == edited and not stored.get('queueDisposition')
    action.update(operationId=str(uuid.uuid4()), goalRevision=updated['goalRevision'])
    merged = runtime.call('POST', path, token, action)
    assert merged['status'] == 'cancelled' and merged['queueDisposition'] == 'applied'
    assert runtime.call('POST', path, token, action)['id'] == merged['id']
    gate.set()
    completed = runtime.task(token, chat, active['id'], 'completed')
    assert completed['goalRevision'] == active['goalRevision'] + 1
    assert completed['goal'].count(edited) == 1 and edited in completed['answer']
    # A delayed remove click must never reach the general running-task cancel path.
    gate.clear()
    chat2 = new_chat(runtime, token)
    active2 = start_active(runtime, token, chat2)
    removal = {'operationId': str(uuid.uuid4()), 'goalRevision': active2['goalRevision'], 'action': 'withdraw'}
    runtime.call('POST', f"/api/v1/agent/tasks/{active2['id']}/queue-action", token, removal, 409)
    assert runtime.task(token, chat2, active2['id'], 'running')['id'] == active2['id']
    content = {'schemaVersion': 4, 'editor': {'type': 'doc', 'content': [{'type': 'paragraph',
               'attrs': {'blockId': str(uuid.uuid4())}, 'content': [{'type': 'text', 'text': '仅供隔离验收。'}]}]}}
    doc = runtime.call('POST', '/api/v1/documents', token, {
        'operationId': str(uuid.uuid4()), 'title': '队列验收材料', 'content': content}, 201)
    rich = runtime.submit(token, chat2, '根据这份资料制作摘要。', contextRefs=[
        {'refType': 'document', 'documentId': doc['id'], 'revision': doc['revision']}])
    assert rich['canManageQueuedTask'] and not rich['canApplyQueuedText']
    rich_path = f"/api/v1/agent/tasks/{rich['id']}/queue-action"
    runtime.call('POST', rich_path, token, {'operationId': str(uuid.uuid4()), 'action': 'apply',
                 'goalRevision': rich['goalRevision'], 'targetTaskId': active2['id'],
                 'targetGoalRevision': active2['goalRevision']}, 409)
    removal.update(operationId=str(uuid.uuid4()), goalRevision=rich['goalRevision'])
    assert runtime.call('POST', rich_path, token, removal)['queueDisposition'] == 'removed'
    assert runtime.call('POST', rich_path, token, removal)['queueDisposition'] == 'removed'
    assert runtime.task(token, chat2, active2['id'], 'running')['goalRevision'] == active2['goalRevision']
    gate.set()
    runtime.task(token, chat2, active2['id'], 'completed')
    checks.extend([
        'queued text can be edited, atomically applied once, and reflected in the original task answer',
        'other owner, stale source revision, running source and rich-input conversion rejected without losing work',
        'withdrawing rich input is replay-safe and leaves the current task running',
    ])
