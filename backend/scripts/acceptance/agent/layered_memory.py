"""Exercise the real task/model/tool boundary with synthetic user-owned conversations."""
import json
import re
import uuid

SAVE = '以后我的周报先写进展。'
CORRECT = '把我的周报偏好改为先列风险。'
FORGET = '忘记我的周报偏好。'
RECALL = '找回上次关于青梅采摘的任务。'
EPISODE = '记录本周的青梅采摘结果。'
CHECK = '写一份周报。'
UNAVAILABLE = '当前未提供个人记忆工具。'
SECRET = '记住我的密码：secret-value-123'


def preference_projection(messages):
    for message in reversed(messages):
        if message.get('role') != 'user':
            continue
        _, _, data = message['content'].partition('\n')
        if not data.startswith('{'):
            continue
        try:
            envelope = json.loads(data)
        except json.JSONDecodeError:
            continue
        if isinstance(envelope, dict) and envelope.get('contextKind') == 'memory':
            return envelope['data']
    return ''


def model(handler, payload, goal):
    """Script one provider decision, then require the actual tool receipt before answering."""
    if goal not in {SAVE, CORRECT, FORGET, RECALL, EPISODE, CHECK, SECRET}:
        return False
    if goal == CHECK:
        projection = preference_projection(payload['messages'])
        handler.emit(projection or '本轮没有长期偏好。')
        return True
    if goal == EPISODE:
        handler.emit('本周采摘了七筐青梅。')
        return True
    messages = payload['messages']
    tools = {t['function']['name']: t['function'] for t in payload['tools']}
    if 'memory' not in tools:
        loader = tools.get('tool_search')
        if loader and 'memory' in loader['description']:
            handler.emit(tool=('load-memory', 'tool_search', {'query': 'memory'}))
            return True
        assert not preference_projection(messages)
        handler.emit(UNAVAILABLE)
        return True
    call_id = 'mem-' + {SAVE: 'weekly', CORRECT: 'correct', FORGET: 'forget', RECALL: 'recall', SECRET: 'secret'}[goal]
    for item in reversed(messages):
        if item.get('role') == 'tool' and item.get('tool_call_id') == call_id:
            handler.emit(str(item['content']))
            return True
    if goal == RECALL:
        args = {'action': 'recall', 'query': '青梅采摘'}
    elif goal == SAVE:
        args = {'action': 'save', 'topic': '周报', 'scope': '周报', 'assertion': '写周报时先写进展。'}
    elif goal == SECRET:
        args = {'action': 'save', 'topic': '密码', 'assertion': SECRET}
    else:
        context = preference_projection(messages)
        row = next((line for line in context.splitlines() if '周报' in line and re.search(r'[a-f0-9-]{36}', line)), '')
        identity = re.search(r'([0-9a-f-]{36})\s+r(\d+)', row)
        if identity is None:
            handler.emit('未找到可修改的周报偏好。')
            return True
        args = {'action': 'correct' if goal == CORRECT else 'forget', 'id': identity[1], 'revision': int(identity[2])}
        if goal == CORRECT:
            args.update(topic='周报', scope='周报', assertion='写周报时先列风险。')
    handler.emit(tool=(call_id, 'memory', args))
    return True


def exercise(runtime, token, other, checks):
    def new_chat():
        return runtime.call('POST', '/api/v1/agent/conversations', token, {'operationId': str(uuid.uuid4())}, 201)['id']

    def ask(chat, text):
        task = runtime.submit(token, chat, text)
        return runtime.task(token, chat, task['id'], 'completed')

    def memories():
        return runtime.call('GET', '/api/v1/agent/memories', token)

    path = '/api/v1/agent/memory-settings'
    setting = runtime.call('GET', path, token)
    assert setting['enabled'] is True, 'New accounts can remember directly from the first chat'
    first, second = new_chat(), new_chat()
    ask(first, SECRET)
    assert memories() == [], 'Secrets and credentials must be rejected'
    saved = ask(first, SAVE)
    [entry] = memories()
    assert '先写进展' in entry['content'] and entry['sourceTaskId'] == saved['id'] and entry['sourceConversationId'] == first, entry
    assert not runtime.call('GET', '/api/v1/agent/memories', other)
    assert '先写进展' in ask(second, CHECK)['answer']
    history = ask(first, EPISODE)
    recalled = ask(second, RECALL)
    assert history['id'] in recalled['answer'] and first in recalled['answer'], recalled['answer']
    changed = ask(second, CORRECT)
    [updated] = memories()
    assert updated['id'] == entry['id'] and updated['revision'] > entry['revision'] and '先列风险' in updated['content'], changed['answer']
    projection = ask(new_chat(), CHECK)['answer']
    assert '先列风险' in projection and '先写进展' not in projection
    ask(second, FORGET)
    assert memories() == []
    assert '先列风险' not in ask(new_chat(), CHECK)['answer']
    disabled = runtime.call('PUT', path, token, {'operationId': str(uuid.uuid4()),
                            'baseRevision': setting['revision'], 'enabled': False})
    assert disabled['enabled'] is False
    for goal in (RECALL, SAVE):
        task = ask(new_chat(), goal)
        assert task['answer'] == UNAVAILABLE and task['toolCalls'] == 0
    assert memories() == []
    runtime.call('DELETE', '/api/v1/agent/memories', token, {'operationId': str(uuid.uuid4())})
    runtime.call('PUT', path, token, {'operationId': str(uuid.uuid4()),
                 'baseRevision': disabled['revision'], 'enabled': True})
    checks.extend([
        'first chat saves synthesized assertion directly with source while rejecting credentials',
        'another conversation recalls all active preferences and episodic results; disabled memory blocks reads and writes',
        'chat correction and forgetting update the next model request via id+revision CAS without regex gating',
    ])
