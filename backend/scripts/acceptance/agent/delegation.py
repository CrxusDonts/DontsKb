"""Verify independent AgentScope children through the live task, SQL and model boundaries."""
import threading
import uuid

GOALS = ('核对采摘记录', '核对装箱记录')
ROLES = {'核对采摘记录': '采摘调研', '核对装箱记录': '装箱对照'}
PARENT = '分别查阅两份记录，把核对结果合并为一句话。'
STOP = '把慢速核对分给子任务，等待我的停止操作。'
SINGLE_STOP = '并行分派两个子任务，我准备单独停止其中一个。'
SLOW = '等待核对冷藏记录'
SINGLE_SLOW = '持续等待单停的慢任务'
SINGLE_FAST = '继续完成的兄弟任务'
PARENT_ONLY = '只交给主任务的标记'
EXPECTED_CHILD_TOOLS = {
    'search_knowledge',
    'read_document',
    'read_capture',
    'search_references',
    'open_reference',
    'read_execution_result',
}


class DelegationFixture:
    def __init__(self):
        self.started = {
            goal: threading.Event() for goal in (*GOALS, SLOW, SINGLE_SLOW, SINGLE_FAST)
        }
        self.release = threading.Event()
        self.release_slow = threading.Event()
        self.slow_finished = threading.Event()
        self.release_single_slow = threading.Event()
        self.release_single_fast = threading.Event()
        self.single_slow_finished = threading.Event()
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
    parent_goal = next(
        (goal for goal in (PARENT, STOP, SINGLE_STOP) if any(goal in content for content in users)),
        None,
    )
    if 'delegate_tasks' in catalog and parent_goal:
        if 'batch' in outputs:
            result = str(outputs['batch'])
            if parent_goal == PARENT:
                assert all(value in result for value in fixture.values.values()), result
                handler.emit('核对结果为' + '、'.join(fixture.values[goal] for goal in GOALS) + '。')
            elif parent_goal == SINGLE_STOP:
                assert 'cancelled_by_user' in result and '兄弟任务正常完成' in result, result
                handler.emit('单停验证完成：兄弟任务正常完成，慢任务已手动停止。')
            else:
                raise AssertionError(f'Unexpected batch completion for {parent_goal}')
        else:
            if parent_goal == PARENT:
                assignments = [
                    {
                        'goal': goal,
                        'role': ROLES[goal],
                        'context': fixture.documents.get(goal, ''),
                    }
                    for goal in GOALS
                ]
            elif parent_goal == SINGLE_STOP:
                assignments = [
                    {'goal': SINGLE_SLOW, 'role': '慢速调研', 'context': '等待单停'},
                    {'goal': SINGLE_FAST, 'role': '快速核对', 'context': '继续执行'},
                ]
            else:
                assignments = [{'goal': SLOW, 'role': '慢速核对', 'context': ''}]
            handler.emit(tool=('batch', 'delegate_tasks', {'assignments': assignments}))
        return True
    child = next(
        (
            goal
            for goal in (*GOALS, SLOW, SINGLE_SLOW, SINGLE_FAST)
            if any(goal in text for text in users)
        ),
        None,
    )
    if child is None:
        return False
    assert catalog == EXPECTED_CHILD_TOOLS, catalog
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
    if child == SINGLE_SLOW:
        assert fixture.release_single_slow.wait(30)
        try:
            handler.emit('单停后才送达的结果')
        except (BrokenPipeError, ConnectionResetError):
            pass
        finally:
            fixture.single_slow_finished.set()
        return True
    if child == SINGLE_FAST:
        assert fixture.release_single_fast.wait(30)
        handler.emit('兄弟任务正常完成')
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
        content = {
            'schemaVersion': 4,
            'editor': {
                'type': 'doc',
                'content': [
                    {
                        'type': 'paragraph',
                        'attrs': {'blockId': str(uuid.uuid4())},
                        'content': [{'type': 'text', 'text': value}],
                    }
                ],
            },
        }
        doc = runtime.call(
            'POST',
            '/api/v1/documents',
            token,
            {'operationId': str(uuid.uuid4()), 'title': goal, 'content': content},
            201,
        )
        fixture.documents[goal] = doc['id']
    return fixture


def exercise(runtime, token, other, checks, server):
    fixture = seed_fixture(runtime, token)
    server.delegation_fixture = fixture

    def new_chat():
        return runtime.call(
            'POST',
            '/api/v1/agent/conversations',
            token,
            {'operationId': str(uuid.uuid4())},
            201,
        )['id']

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
        assert all(
            r['status'] == 'succeeded'
            and r['role'] == ROLES[r['goal']]
            and r['iterationCount'] >= 2
            and r['maxIterations'] == 12
            and r['toolCallCount'] >= 1
            and r['traceVersion'] >= 1
            and r['durationMs'] is not None
            and fixture.values[r['goal']] in r['summary']
            for r in children
        ), children
        assert all(v in completed['answer'] for v in fixture.values.values())
        assert completed['executionUsage']['modelAttempts'] >= 6 and completed['executionUsage']['toolAttempts'] >= 3

        # 按需拉取子任务详情、增量步骤、关联冻结材料及跨账号 404 校验。
        first_child = children[0]
        detail = runtime.call(
            'GET',
            f"/api/v1/agent/tasks/{task['id']}/delegated/{first_child['id']}?afterStep=0",
            token,
        )
        assert detail['task']['id'] == first_child['id']
        assert detail['context'] == fixture.documents[first_child['goal']]
        assert fixture.values[first_child['goal']] in (detail['fullOutput'] or '')
        assert detail['outputTruncated'] is False
        assert len(detail['steps']) >= 1 and any(s['kind'] == 'tool_call' and s['materialId'] for s in detail['steps']), detail['steps']
        assert len(detail['materials']) == 1 and detail['materials'][0]['documentId'] == fixture.documents[first_child['goal']], detail['materials']
        last_step_no = detail['steps'][-1]['stepNo']
        incremental = runtime.call(
            'GET',
            f"/api/v1/agent/tasks/{task['id']}/delegated/{first_child['id']}?afterStep={last_step_no}",
            token,
        )
        assert incremental['steps'] == []
        runtime.call(
            'GET',
            f"/api/v1/agent/tasks/{task['id']}/delegated/{first_child['id']}",
            other,
            status=404,
        )
        runtime.call('GET', '/api/v1/agent/conversations/' + conversation + '/snapshot', other, status=404)
        checks.append(
            'two parallel SDK children saw isolated contexts, read real documents, persisted steps/materials and served on-demand detail API'
        )

        # 单停其中一个子任务：仅停止该子任务，兄弟子任务与父任务继续完成。
        single_chat = new_chat()
        single_task = runtime.submit(token, single_chat, SINGLE_STOP)
        assert fixture.started[SINGLE_SLOW].wait(20), 'single-stop slow child never started'
        assert fixture.started[SINGLE_FAST].wait(20), 'single-stop fast child never started'
        active_pair = runtime.task(token, single_chat, single_task['id'], 'running')['delegatedTasks']
        slow_child = next(c for c in active_pair if c['goal'] == SINGLE_SLOW)
        cancelled_child = runtime.call(
            'POST',
            f"/api/v1/agent/tasks/{single_task['id']}/delegated/{slow_child['id']}/cancel",
            token,
        )
        assert cancelled_child['status'] == 'cancelled' and cancelled_child['errorCode'] == 'cancelled_by_user'
        fixture.release_single_fast.set()
        fixture.release_single_slow.set()
        single_done = runtime.task(token, single_chat, single_task['id'], 'completed')
        by_goal = {c['goal']: c for c in single_done['delegatedTasks']}
        assert by_goal[SINGLE_SLOW]['status'] == 'cancelled'
        assert by_goal[SINGLE_SLOW]['errorCode'] == 'cancelled_by_user'
        assert by_goal[SINGLE_FAST]['status'] == 'succeeded'
        assert '兄弟任务正常完成' in (by_goal[SINGLE_FAST]['summary'] or '')
        checks.append('single child cancel stopped only target child while sibling and parent completed')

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
        checks.append(
            'stopping a parent cancelled its running child before the provider returned; owner-only snapshot retained outcomes'
        )
        return conversation
    finally:
        fixture.release.set()
        fixture.release_slow.set()
        fixture.release_single_slow.set()
        fixture.release_single_fast.set()
        del server.delegation_fixture
