"""Deterministic conversation-turn responses and public HTTP regression cases."""
import json
import uuid
from concurrent.futures import ThreadPoolExecutor


HANDOFF_REQUEST = '按上面商量好的方式，把交接件准备好。'
HANDOFF_STEP = '先将核对过的条目写入交接工作簿。'


def respond(handler, payload):
    if [entry['function']['name'] for entry in payload.get('tools', [])] != ['respond_to_conversation']:
        if payload['messages'] and payload['messages'][-1].get('content') == HANDOFF_REQUEST:
            assert any(entry.get('role') == 'assistant' and entry.get('content') == HANDOFF_STEP
                       for entry in payload['messages']), 'worker must receive the first step from the conversation'
        return False
    messages = payload['messages']
    facts = json.loads(messages[-2]['content'].split('\n', 1)[1])
    text = messages[-1]['content']
    target = facts['tasks'][0] if facts['tasks'] else None
    if text in ('到哪了', '刚才那个任务进行得怎么样了？'):
        decision = {'action': 'STATUS', **({'taskId': target['taskId']} if target else {})}
    elif text == HANDOFF_REQUEST:
        decision = {'action': 'START', 'text': HANDOFF_STEP, 'outputs': [{'expectedPath': 'handoff.ods'}]}
    elif '同时给我看进度' in text:
        decision = {'action': 'START', 'text': '从已确认的日期整理出清单。',
                    'statusTaskId': target['taskId']}
    elif text in ('换句话说，这代表什么？', '先解释一下这句话。'):
        decision = {'action': 'ANSWER', 'text': '代表状态已确认。'}
    else:
        decision = {'action': 'START', 'text': '先从用户指定的材料着手。'}
    handler.emit(tool=('turn', 'respond_to_conversation', decision))
    return True


def exercise(runtime, token):
    def key():
        return str(uuid.uuid4())

    conversation = runtime.call('POST', '/api/v1/agent/conversations', token,
                                {'operationId': key()}, 201)['id']

    def post(text, **fields):
        return runtime.post_message(token, conversation, {'operationId': key(), 'content': text, **fields})

    first = post('先解释一下这句话。', expectedSelectionRevision=0)
    assert first['assistantMessage']['kind'] == 'answer'
    assert not runtime.snapshot(token, conversation)['tasks']
    task = post('请核实材料。')['task']
    runtime.task(token, conversation, task['id'], 'completed')
    before = runtime.snapshot(token, conversation)
    query = {'operationId': key(), 'content': '刚才那个任务进行得怎么样了？'}
    with ThreadPoolExecutor(max_workers=2) as clients:
        requests = [clients.submit(runtime.post_message, token, conversation, query) for _ in range(2)]
        status, replay = [request.result() for request in requests]
    assert status['assistantMessage']['kind'] == 'status_reply' and not status.get('task')
    assert replay['assistantMessage']['id'] == status['assistantMessage']['id']
    after = runtime.snapshot(token, conversation)
    assert len(after['tasks']) == len(before['tasks'])
    assert after['tasks'][0]['modelRequests'] == before['tasks'][0]['modelRequests']
    assert status['userMessage']['usage']['latencyMillis'] >= 0
    answer = post('换句话说，这代表什么？')
    assert answer['assistantMessage']['kind'] == 'answer' and not answer.get('task')
    combined = post('请整理一份新清单，同时给我看进度。')
    assert combined['resolution'] == 'task_created'
    assert combined['assistantMessage']['targetTaskId'] == task['id']
    runtime.task(token, conversation, combined['task']['id'], 'completed')
    file_task = post('请生成可下载的 sales.csv，里面放一行示例。', action='new_task')['task']
    blocked = runtime.task(token, conversation, file_task['id'], 'blocked')
    assert not blocked['workspaceOutputs']
    assert any(item['required'] and item['status'] != 'delivered' and 'sales.csv' in item['label']
               for item in blocked['deliveries'])

    handoff = post(HANDOFF_REQUEST)['task']
    incomplete = runtime.task(token, conversation, handoff['id'], 'blocked')
    assert any(item['required'] and item['status'] != 'delivered' and 'handoff.ods' in item['label']
               for item in incomplete['deliveries'])

    block_id = key()

    def article_content(body):
        return {'schemaVersion': 4, 'editor': {'type': 'doc', 'content': [
            {'type': 'paragraph', 'attrs': {'blockId': block_id},
             'content': [{'type': 'text', 'text': body}]},
        ]}}

    old_title, old_body = '历史引用原题', '冻结材料保存的是第一版正文。'
    new_title, new_body = '历史引用更新标题', '这里是第二版正文。'
    article = runtime.call('POST', '/api/v1/documents', token, {
        'operationId': key(), 'title': old_title, 'content': article_content(old_body),
    }, 201)
    assert article['revision'] == 1
    updated = runtime.call('PUT', '/api/v1/documents/' + article['id'], token, {
        'baseRevision': article['revision'], 'title': new_title, 'content': article_content(new_body),
    })
    assert updated['revision'] == 2 and updated['title'] == new_title

    selected = {'refType': 'document', 'documentId': article['id'], 'revision': 1}
    historical_task = post('请阅读选中的历史资料并说明要点。', action='new_task', targetRef=selected)['task']
    assert historical_task['sourceRef']['ref'] == selected
    assert historical_task['sourceRef']['title'] == old_title
    (material,) = historical_task['materials']
    material_url = f'/api/v1/agent/tasks/{historical_task["id"]}/materials/{material["id"]}'
    page = runtime.call('GET', material_url, token)
    assert page['material']['revision'] == 1 and page['material']['title'] == old_title
    assert old_body in page['text'] and new_body not in page['text']
    runtime.task(token, conversation, historical_task['id'], 'completed')
    return conversation
