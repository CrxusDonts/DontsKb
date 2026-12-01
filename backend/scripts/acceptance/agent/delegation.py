"""Verify independent AgentScope children through the live task, SQL and model boundaries."""
import threading
import uuid

GOALS = ('核对采摘记录', '核对装箱记录')
PARENT = '分别查阅两份记录，把核对结果合并为一句话。'
STOP = '把慢速核对分给子任务，等待我的停止操作。'
SLOW = '等待核对冷藏记录'
PARENT_ONLY = '只交给主任务的标记'


class DelegationFixture:
    def __init__(self):
        self.started = {goal: threading.Event() for goal in (*GOALS, SLOW)}
        self.release = threading.Event()
        self.release_slow = threading.Event()
        self.slow_finished = threading.Event()
        self.documents = {}
        self.values = {}


def model(handler, payload):
    fixture = getattr(handler.server, 'delegation_fixture', None)
    if fixture is None:
        return False
    messages = payload['messages']
    users = [str(m['content']) for m in messages if m.get('role') == 'user']
    catalog = {tool['function']['name'] for tool in payload['tools']}
    outputs = {m['tool_call_id']: m['content'] for m in messages if m.get('role') == 'tool'}
    parent_goal = next((goal for goal in (PARENT, STOP)
                        if any(goal in content for content in users)), None)
    if 'delegate_tasks' in catalog and parent_goal:
        if 'batch' in outputs:
            assert parent_goal == PARENT
            result = str(outputs['batch'])
            assert all(value in result for value in fixture.values.values()), result
            handler.emit('核对结果为' + '、'.join(fixture.values[goal] for goal in GOALS) + '。')
        else:
            goals = GOALS if parent_goal == PARENT else [SLOW]
            assignments = [{'goal': goal, 'context': fixture.documents.get(goal, '')} for goal in goals]
            handler.emit(tool=('batch', 'delegate_tasks', {'assignments': assignments}))
        return True
    child = next((goal for goal in (*GOALS, SLOW) if any(goal in text for text in users)), None)
    if child is None:
        return False
    assert catalog == {'search_knowledge', 'read_document'}, catalog
    assert all(PARENT_ONLY not in text for text in users)
    assert all(other not in str(users) for other in GOALS if other != child)
    fixture.started[child].set()
    if child == SLOW:
        assert fixture.release_slow.wait(30)
        try:
            handler.emit('取消后才送达的结果')
        except (BrokenPipeError, ConnectionResetError):
            pass
        finally:
            fixture.slow_finished.set()
        return True
    assert fixture.release.wait(30)
    read_id = 'read-' + str(GOALS.index(child))
    if read_id in outputs:
        # Ensure the answer could only originate in this account's document body.
        body = str(outputs[read_id])
        assert fixture.values[child] in body
        handler.emit(fixture.values[child])
    else:
        assert fixture.documents[child] in str(users)
        handler.emit(tool=(read_id, 'read_document', {'documentId': fixture.documents[child]}))
    return True


def seed_fixture(runtime, token):
    fixture = DelegationFixture()
    for goal in GOALS:
        value = '回执-' + uuid.uuid4().hex[:12]
        fixture.values[goal] = value
        content = {'schemaVersion': 4, 'editor': {'type': 'doc', 'content': [
            {'type': 'paragraph', 'attrs': {'blockId': str(uuid.uuid4())},
             'content': [{'type': 'text', 'text': value}]}]}}
        doc = runtime.call('POST', '/api/v1/documents', token, {
            'operationId': str(uuid.uuid4()), 'title': goal, 'content': content}, 201)
        fixture.documents[goal] = doc['id']
    return fixture


def exercise(runtime, token, other, checks, server):
    fixture = seed_fixture(runtime, token)
    server.delegation_fixture = fixture
    def new_chat():
        return runtime.call('POST', '/api/v1/agent/conversations', token,
                            {'operationId': str(uuid.uuid4())}, 201)['id']

    try:
        conversation = new_chat()
        task = runtime.submit(token, conversation, PARENT + PARENT_ONLY)
        for goal in GOALS:
            assert fixture.started[goal].wait(20), f'{goal} did not reach model concurrently'
        running = runtime.task(token, conversation, task['id'], 'running')['delegatedTasks']
        assert [(r['goal'], r['status']) for r in running] == [(g, 'running') for g in GOALS], running
        fixture.release.set()
        completed = runtime.task(token, conversation, task['id'], 'completed')
        children = completed['delegatedTasks']
        assert [r['id'] for r in children] == [r['id'] for r in running]
        assert all(r['status'] == 'succeeded' and fixture.values[r['goal']] in r['summary'] for r in children), children
        assert all(v in completed['answer'] for v in fixture.values.values())
        assert completed['executionUsage']['modelAttempts'] >= 6 and completed['executionUsage']['toolAttempts'] >= 3
        runtime.call('GET', '/api/v1/agent/conversations/' + conversation + '/snapshot', other, status=404)
        checks.append('two parallel SDK children saw isolated contexts and read their own real documents; parent consumed both receipts and paid model/tool usage')
        slow_chat = new_chat()
        slow_task = runtime.submit(token, slow_chat, STOP)
        assert fixture.started[SLOW].wait(20), 'slow child never started'
        runtime.call('POST', f"/api/v1/agent/tasks/{slow_task['id']}/cancel", token)
        stopped = runtime.task(token, slow_chat, slow_task['id'], 'cancelled')
        [child] = stopped['delegatedTasks']
        assert child['status'] == 'cancelled' and '取消后才送达' not in (child.get('summary') or '')
        fixture.release_slow.set()
        assert fixture.slow_finished.wait(5)
        refreshed = runtime.task(token, slow_chat, slow_task['id'], 'cancelled')
        assert refreshed['delegatedTasks'] == [child]
        checks.append('stopping a parent cancelled its running child before the provider returned; owner-only snapshot retained outcomes')
        return conversation
    finally:
        fixture.release.set()
        fixture.release_slow.set()
        del server.delegation_fixture
