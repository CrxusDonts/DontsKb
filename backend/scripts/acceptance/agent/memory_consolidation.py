"""Exercise the scheduled personal memory review through chat and the settings HTTP API."""
import hashlib
import json
import threading
import uuid
from collections import Counter
from contextlib import contextmanager

from scripts.acceptance.agent.layered_memory import CORRECT, FORGET, SAVE
from scripts.acceptance.agent.queue import new_chat

DIRECT = '以后我的读书笔记先列作者。'
LOCAL = '这一次读书笔记先列页码。'
FORGED = '以后我的便签按日期归档。'
ASSISTANT_ONLY = '以后我的预算先列年度总额。'
REPEATED = '我喜欢月报按时间排序。'
PARAPHRASE = '我喜欢月报依照先后顺序排列。'
DUPLICATE = '今后我的周报仍然先写进展。'
BACKGROUND_CORRECT = '把我的周报偏好改为先列预算。'
STALE_FORGET = '以后我的读书笔记先列书名。'
STALE_DISABLED = '以后我的日程要标注时区。'
EXPIRING = '我喜欢简报先列风险。'
AFTER_RESTART = '我喜欢索引按日期排序。'
PREFERENCES = {
    DIRECT: ('读书笔记', '先列作者'), LOCAL: ('读书笔记', '先列页码'),
    REPEATED: ('月报', '按时间排序'), STALE_FORGET: ('读书笔记', '先列书名'),
    STALE_DISABLED: ('日程', '标注时区'), EXPIRING: ('简报', '先列风险'), SAVE: ('周报', '先写进展'),
    ASSISTANT_ONLY: ('预算', '先列年度总额'),
}
CHAT_ANSWER = '可以。'
MEMORIES = '/api/v1/agent/memories'
SETTINGS = '/api/v1/agent/memory-settings'


class ReviewFixture:
    def __init__(self):
        self.calls = Counter()
        self.gates = {}
        self.correction_revision = None

    @contextmanager
    def hold(self, text):
        started, release = threading.Event(), threading.Event()
        self.gates[text] = (started, release)
        try:
            yield started
        finally:
            release.set()
            self.gates.pop(text)

    def analyze(self, payload):
        assert not payload['tools']
        users = [m['content'] for m in payload['messages'] if m['role'] == 'user']
        assert len(users) == 1
        data = json.loads(users[0])
        assert set(data) == {'message', 'active', 'pending'}
        assert isinstance(data['active'], list) and isinstance(data['pending'], list)
        sentence = data['message']
        text = sentence.removesuffix('。') + '。'
        self.calls[text] += 1
        gate = self.gates.get(text)
        if gate:
            started, release = gate
            started.set()
            assert release.wait(20), 'Memory review was not released by its test'
        if text in {DUPLICATE, BACKGROUND_CORRECT, CORRECT, FORGET}:
            [weekly] = [item for item in data['active'] if item['scope'] == '周报']
            action = {DUPLICATE: 'DUPLICATE', BACKGROUND_CORRECT: 'CORRECT', CORRECT: 'CORRECT', FORGET: 'FORGET'}[text]
            assertion = {BACKGROUND_CORRECT: '先列预算', CORRECT: '先列风险'}.get(text, '先写进展')
            if text == CORRECT:
                self.correction_revision = weekly['revision']
            evidence = {'topic': '周报', 'scope': '周报', 'assertion': assertion, 'quote': sentence}
            if text == FORGET:
                evidence = {'quote': sentence}
            return [{'action': action, 'memoryId': weekly['id'], 'revision': weekly['revision'],
                     'evidence': evidence}]
        if text == PARAPHRASE:
            [prior] = [p for p in data['pending'] if p['topic'] == '月报']
            assert prior['scope'] == '月报' and prior['quote'].removesuffix('。') == REPEATED.removesuffix('。')
            return [{'action': 'CONFIRM', 'memoryId': prior['key'], 'revision': None, 'evidence': {
                'topic': '月报', 'scope': '月报', 'assertion': '依照先后顺序排列', 'quote': sentence}}]
        # Deliberately return an ineligible local instruction and a fabricated quote. The server
        # must reject both even if its semantic model proposes saving them.
        if text == FORGED and self.calls[text] > 1:
            return []
        preference = ASSISTANT_ONLY if text == FORGED else text
        if preference not in PREFERENCES:
            return []
        topic, assertion = PREFERENCES[preference]
        quote = ASSISTANT_ONLY if text == FORGED else sentence
        return [{'action': 'OBSERVE', 'memoryId': None, 'revision': None, 'evidence': {
            'topic': topic, 'scope': topic, 'assertion': assertion, 'quote': quote}}]


def model(handler, payload):
    if any(m.get('role') == 'system' and 'preference_analysis_v1' in str(m.get('content'))
           for m in payload['messages']):
        fixture = getattr(handler.server, 'memory_reviews', None)
        suggestions = fixture.analyze(payload) if fixture else []
        handler.emit(json.dumps({'suggestions': suggestions}, ensure_ascii=False))
        return True
    if not hasattr(handler.server, 'memory_reviews') or not payload.get('tools'):
        return False
    goals = [m['content'] for m in payload['messages'] if m['role'] == 'user']
    if goals and goals[-1] in {DIRECT, LOCAL, FORGED, REPEATED, PARAPHRASE, DUPLICATE, BACKGROUND_CORRECT, FORGET, STALE_FORGET, STALE_DISABLED,
                                EXPIRING, AFTER_RESTART}:
        # SAVE and CORRECT instead use layered_memory's ordinary foreground memory tools.
        handler.emit(ASSISTANT_ONLY if goals[-1] == LOCAL else CHAT_ANSWER)
        return True
    return False


def exercise(runtime, token, other, checks, pg, provider, restart, until):
    fixture = provider.memory_reviews = ReviewFixture()

    def ask(text, chat=None):
        chat = chat or new_chat(runtime, token)
        accepted = runtime.submit(token, chat, text)
        task = runtime.task(token, chat, accepted['id'], 'completed')
        if text in {SAVE, CORRECT}:
            assert task['toolCalls'] == 1, task
        else:
            expected = ASSISTANT_ONLY if text == LOCAL else CHAT_ANSWER
            assert task['answer'] == expected and task['toolCalls'] == 0, task
        return task['id'], chat

    def review_where(task):
        task = str(uuid.UUID(task))
        return "message_id IN (SELECT id FROM agent_conversation_messages WHERE linked_task_id='" + task + "')"

    def reviewed(task):
        condition = review_where(task)
        query = "SELECT coalesce(last_failure, 'done') FROM agent_memory_reviews WHERE finished_at IS NOT NULL AND " + condition
        try:
            result = until(lambda: runtime.sql(pg, query))
        except RuntimeError as timeout:
            state = runtime.sql(pg, 'SELECT attempts, last_failure, finished_at IS NOT NULL FROM agent_memory_reviews WHERE ' + condition)
            raise AssertionError(f'Scheduled review for test task {task} did not finish; state={state!r}') from timeout
        assert result == 'done', f'Scheduled review for test task {task} ended with {result}'

    def preferences():
        return runtime.call('GET', MEMORIES, token)

    def switch(enabled):
        setting = runtime.call('GET', SETTINGS, token)
        updated = runtime.call('PUT', SETTINGS, token, {'operationId': str(uuid.uuid4()),
                               'baseRevision': setting['revision'], 'enabled': enabled})
        assert updated['enabled'] is enabled

    assert runtime.call('GET', SETTINGS, token)['enabled'] and preferences() == []
    with fixture.hold(DIRECT) as started:
        direct_task, chat = ask(DIRECT)
        assert started.wait(12), 'Completed chat did not reach scheduled memory review'
        assert preferences() == []
    reviewed(direct_task)
    assert runtime.sql(pg, 'SELECT attempts FROM agent_memory_reviews WHERE ' + review_where(direct_task)) == '1'
    [direct] = preferences()
    assert (direct['content'].removesuffix('。'), direct['scope'], direct['sourceTaskId'], direct['sourceConversationId']) == (
        DIRECT.removesuffix('。'), '读书笔记', direct_task, chat)
    assert runtime.call('GET', MEMORIES, other) == []
    owner = str(uuid.UUID(runtime.sql(pg, "SELECT owner_id FROM agent_tasks WHERE id='" + str(uuid.UUID(direct_task)) + "'")))
    observations = " FROM agent_preference_observations WHERE owner_id='" + owner + "'"
    checks.append('chat completed with zero tools while review was gated; a single bound review produced the user quote, scope and source in settings')

    for text in (LOCAL, FORGED):
        task, _ = ask(text, chat)
        if text == FORGED:
            condition = review_where(task)
            until(lambda: runtime.sql(pg, "SELECT count(*) FROM agent_memory_reviews WHERE " + condition +
                  " AND attempts>0 AND claim_token IS NULL AND (finished_at IS NOT NULL OR available_at>now())") == '1')
            assert fixture.calls[text] == 1 and preferences() == [direct]
            # A rejected model response can be deferred. Bring only this test's retry forward.
            runtime.sql(pg, "UPDATE agent_memory_reviews SET available_at=now() WHERE finished_at IS NULL AND " + condition)
        reviewed(task)
        assert preferences() == [direct]
        assert runtime.sql(pg, 'SELECT count(*)' + observations) == '0'
    checks.append('one-off instruction and a quote from a prior assistant reply proposed by the reviewer are rejected against the current user message')

    first, _ = ask(REPEATED)
    reviewed(first)
    assert preferences() == [direct] and runtime.sql(pg, 'SELECT task_id' + observations) == first
    second, second_chat = ask(PARAPHRASE)
    reviewed(second)
    promoted = next(entry for entry in preferences() if entry['scope'] == '月报')
    assert promoted['content'].removesuffix('。') == PARAPHRASE.removesuffix('。')
    assert (promoted['sourceTaskId'], promoted['sourceConversationId']) == (second, second_chat)
    assert runtime.sql(pg, 'SELECT count(*)' + observations) == '0'
    checks.append('one independent task leaves an observation; a second task with matching scope and direction promotes exactly once')

    saved, _ = ask(SAVE)
    reviewed(saved)
    [weekly] = [p for p in preferences() if p['scope'] == '周报']
    assert (weekly['sourceTaskId'], weekly['revision'], weekly['content'].removesuffix('。')) == (
        saved, 1, SAVE.removesuffix('。')), weekly
    checks.append('foreground memory_save and periodic review converge on one unchanged preference')

    with fixture.hold(STALE_FORGET) as started:
        stale, _ = ask(STALE_FORGET)
        assert started.wait(12)
        runtime.call('DELETE', MEMORIES + '/' + direct['id'], token, {'operationId': str(uuid.uuid4()),
                     'baseRevision': direct['revision']})
    reviewed(stale)
    with fixture.hold(STALE_DISABLED) as started:
        disabled, _ = ask(STALE_DISABLED)
        assert started.wait(12)
        switch(False)
        switch(True)
    reviewed(disabled)
    assert {entry['id'] for entry in preferences()} == {weekly['id'], promoted['id']}
    checks.append('forgetting and disabling then re-enabling in settings fence off a result already in flight')

    expiring, _ = ask(EXPIRING)
    reviewed(expiring)
    assert runtime.sql(pg, 'SELECT task_id' + observations) == expiring
    # Advance only our isolated observation, with no new user message or preference write.
    runtime.sql(pg, "UPDATE agent_preference_observations SET observed_at=now()-interval '91 days' WHERE task_id='" + str(uuid.UUID(expiring)) + "'")
    until(lambda: runtime.sql(pg, 'SELECT count(*)' + observations) == '0')
    checks.append('expired observations are physically removed without another user action')

    before, calls = preferences(), fixture.calls.copy()
    restart()
    marker, _ = ask(AFTER_RESTART)
    reviewed(marker)
    assert fixture.calls == calls + Counter({AFTER_RESTART: 1}) and preferences() == before
    checks.append('a complete worker restart and subsequent poll preserve preferences and do not analyze processed messages again')

    duplicate, _ = ask(DUPLICATE)
    reviewed(duplicate)
    assert preferences() == before
    corrected, _ = ask(BACKGROUND_CORRECT)
    reviewed(corrected)
    [changed] = [p for p in preferences() if p['id'] == weekly['id']]
    assert changed['content'].removesuffix('。') == BACKGROUND_CORRECT.removesuffix('。') and changed['revision'] == weekly['revision'] + 1
    # Keep the sole reviewer busy on an earlier message so the real foreground correction
    # has committed by the time the same message is delivered for background comparison.
    with fixture.hold(AFTER_RESTART) as started:
        earlier, _ = ask(AFTER_RESTART)
        assert started.wait(12)
        both, _ = ask(CORRECT)
        [once] = [p for p in preferences() if p['id'] == weekly['id']]
        assert once['content'] == CORRECT and once['revision'] == changed['revision'] + 1
    reviewed(earlier)
    reviewed(both)
    assert fixture.calls[CORRECT] == 1 and fixture.correction_revision == once['revision']
    assert runtime.sql(pg, 'SELECT attempts FROM agent_memory_reviews WHERE ' + review_where(both)) == '1'
    assert [p for p in preferences() if p['id'] == weekly['id']] == [once]
    checks.append('foreground correction commits before background suggests the same edit at its new revision; one review attempt, one revision increase')
    forgotten, _ = ask(FORGET)
    reviewed(forgotten)
    assert preferences() == [promoted]
    checks.append('ordinary chat paraphrase, explicit correction and forgetting use the reviewed target and revision and update the settings view')

    edited = runtime.call('PATCH', MEMORIES + '/' + promoted['id'], token, {
        'operationId': str(uuid.uuid4()), 'baseRevision': promoted['revision'], 'content': '月报按时间顺序列出里程碑。'})
    assert edited['revision'] == promoted['revision'] + 1
    original, duplicate = str(uuid.UUID(edited['id'])), str(uuid.uuid4())
    grouping = json.dumps(['里程碑', '月报'], ensure_ascii=False, separators=(',', ':'))
    old_key = hashlib.sha256(grouping.encode()).hexdigest()
    inserted = runtime.sql(pg, f"""INSERT INTO agent_memories
        (id, owner_id, content, scope, preference_topic, preference_key, source_conversation_id, source_task_id, created_at)
        SELECT '{duplicate}', owner_id, content, scope, '里程碑', '{old_key}', source_conversation_id,
               source_task_id, created_at - interval '1 day'
        FROM agent_memories WHERE id='{original}' AND owner_id='{owner}' RETURNING id""")
    assert duplicate in inserted.splitlines()
    until(lambda: runtime.sql(pg, f"SELECT revoked_at IS NOT NULL FROM agent_memories WHERE id='{duplicate}'") == 't')
    assert preferences() == [edited]
    checks.append('periodic cleanup of an older historical duplicate preserves the manually revised entry and its id in settings')
