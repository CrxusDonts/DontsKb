"""Exercise the real task/model/tool boundary with synthetic user-owned conversations."""
import json
import re
import uuid

SAVE = '以后我的周报先写进展。'
SECOND = '以后我的月报要列出风险。'
CORRECT = '把我的周报偏好改为先列风险。'
FORGET = '忘记我的周报偏好。'
RECALL = '找回上次关于青梅采摘的任务。'
EPISODE = '记录本周的青梅采摘结果。'
CHECK = '写一份周报。'
UNRELATED = '请推荐一本小说。'
LOCAL = '这一次周报先写图表。'
GENERAL = '我喜欢月报按时间排序。'
PREFIX = '本次请求实时读取的个人偏好和事实。'


def preference_projection(messages):
    for message in messages:
        content = message.get('content')
        if message.get('role') == 'user' and isinstance(content, str) and content.startswith(PREFIX):
            envelope = json.loads(content.split('\n', 1)[1])
            assert envelope['contextKind'] == 'memory'
            return envelope['data']
    return ''


def model(handler, payload, goal):
    """Script one provider decision, then require the actual tool receipt before answering."""
    topics = {SAVE: '周报', SECOND: '月报', CORRECT: '周报', FORGET: '周报'}
    if goal not in {*topics, RECALL, EPISODE, CHECK, UNRELATED, LOCAL, GENERAL}:
        return False
    if goal in (CHECK, UNRELATED):
        projection = preference_projection(payload['messages'])
        handler.emit(projection or '本轮没有长期偏好。')
        return True
    if goal == EPISODE:
        handler.emit('本周采摘了七筐青梅。')
        return True
    messages = payload['messages']
    call_id = 'mem-' + {SAVE: 'weekly', SECOND: 'monthly', CORRECT: 'correct', FORGET: 'forget', RECALL: 'recall', LOCAL: 'local', GENERAL: 'general'}[goal]
    for item in reversed(messages):
        if item.get('role') == 'tool' and item.get('tool_call_id') == call_id:
            handler.emit(str(item['content']))
            return True
    if goal == RECALL:
        name, args = 'recall_episodes', {'query': '青梅采摘'}
    else:
        name = {CORRECT: 'memory_correct', FORGET: 'memory_forget'}.get(goal, 'memory_save')
        args = {'quote': goal}
        if goal != FORGET:
            topic = {LOCAL: '周报', GENERAL: '月报'}.get(goal) or topics[goal]
            assertion = {SAVE: '先写进展', LOCAL: '先写图表', GENERAL: '按时间排序'}.get(goal, '先列风险')
            args.update(topic=topic, scope=topic, assertion=assertion)
        if goal in (CORRECT, FORGET):
            context = preference_projection(messages)
            row = next((line for line in context.splitlines() if '周报' in line and re.search(r'[a-f0-9-]{36}', line)), '')
            identity = re.search(r'([0-9a-f-]{36})\s+r(\d+)', row)
            if identity is None:
                handler.emit('未找到可修改的周报偏好。')
                return True
            args.update(id=identity[1], revision=int(identity[2]))
    handler.emit(tool=(call_id, name, args))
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
    ask(first, LOCAL)
    assert memories() == [], 'A task-local instruction must stay in working memory'
    saved = ask(first, SAVE)
    [entry] = memories()
    assert '先写进展' in entry['content'] and entry['sourceTaskId'] == saved['id'] and entry['sourceConversationId'] == first, entry
    assert not runtime.call('GET', '/api/v1/agent/memories', other)
    assert SAVE in ask(second, CHECK)['answer']
    assert SAVE not in ask(second, UNRELATED)['answer']
    history = ask(first, EPISODE)
    recalled = ask(second, RECALL)
    assert history['id'] in recalled['answer'] and first in recalled['answer'], recalled['answer']
    changed = ask(second, CORRECT)
    [updated] = memories()
    assert updated['id'] == entry['id'] and updated['revision'] > entry['revision'] and '先列风险' in updated['content'], changed['answer']
    projection = ask(new_chat(), CHECK)['answer']
    assert CORRECT in projection and SAVE not in projection
    ask(second, FORGET)
    assert memories() == []
    assert CORRECT not in ask(new_chat(), CHECK)['answer']
    ask(first, GENERAL)
    assert memories() == [], 'One general observation must remain pending'
    ask(second, GENERAL)
    [promoted] = memories()
    assert GENERAL in promoted['content']
    disabled = runtime.call('PUT', path, token, {'operationId': str(uuid.uuid4()),
                            'baseRevision': setting['revision'], 'enabled': False})
    assert disabled['enabled'] is False
    assert history['id'] not in ask(new_chat(), RECALL)['answer']
    ask(new_chat(), SAVE)
    assert memories() == [promoted]
    runtime.call('DELETE', '/api/v1/agent/memories', token, {'operationId': str(uuid.uuid4())})
    runtime.call('PUT', path, token, {'operationId': str(uuid.uuid4()),
                 'baseRevision': disabled['revision'], 'enabled': True})
    checks.extend([
        'first chat saves a scoped preference with source, unrelated tasks and independent owner see none',
        'another conversation recalls the originating task and conversation; disabled memory hides episodic results',
        'chat correction and forgetting change the next model request; task-local instructions stay local',
        'two independent general observations promote; disabling memory prevents further writes',
    ])
