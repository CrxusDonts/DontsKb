"""Isolated protocol and client regression for interrupted Gemini tool calls."""
import json
import uuid

ANSWER = '工作笔记已整理完毕。'


def respond(handler):
    """Return a truncated tool call first, then a complete answer on explicit resume."""
    handler.server.gemini_requests += 1
    partial_call = {'functionCall': {'name': 'write_file', 'args': {
        'path': 'incomplete-fixture.md', 'content': '未完成的测试内容'}},
        'thoughtSignature': 'c3ludGhldGlj'}
    if handler.server.gemini_requests == 1:
        candidates = [{'content': {'role': 'model', 'parts': [partial_call]}}, {'finishReason': 'MAX_TOKENS'}]
    else:
        candidates = [{'content': {'role': 'model', 'parts': [{'text': ANSWER}]}, 'finishReason': 'STOP'}]
    handler.send_response(200)
    handler.send_header('Content-Type', 'text/event-stream')
    handler.end_headers()
    for candidate in candidates:
        frame = json.dumps({'candidates': [candidate]})
        handler.wfile.write(('data: ' + frame + '\n\n').encode())
        handler.wfile.flush()


def exercise(runtime, token, model, web_origin, web_port, browser):
    agent = '/api/v1/agent'

    def op():
        return str(uuid.uuid4())

    model.gemini_requests = 0
    provider = runtime.call('POST', agent + '/model-providers', token, {
        'operationId': op(), 'name': '隔离 Gemini', 'apiStyle': 'gemini', 'useProxy': False,
        'baseUrl': f'http://127.0.0.1:{model.server_port}', 'apiKey': 'isolated-gemini-test'})
    profile = runtime.call('POST', agent + '/model-profiles', token, {
        'operationId': op(), 'baseRevision': 0, 'name': '隔离流式测试模型',
        'providerId': provider['id'], 'modelName': 'gemini-test', 'enabled': True})
    catalog = runtime.call('GET', agent + '/model-profiles', token)
    runtime.call('PUT', agent + '/model-profiles/default', token, {
        'operationId': op(), 'catalogRevision': catalog['revision'], 'selection': {
            'source': 'personal', 'profileId': profile['id'], 'expectedRevision': profile['revision'],
            'expectedModelVersion': profile['configurationVersionId'], 'catalogRevision': catalog['revision']}})
    conversation = runtime.call('POST', agent + '/conversations', token, {'operationId': op()}, 201)['id']
    if browser:
        runtime.rich_browser(web_origin, web_port, conversation)
    else:
        task = runtime.submit(token, conversation, '整理一份简短的工作笔记。')
        task = runtime.task(token, conversation, task['id'], 'blocked')
        assert task['blocker'] == 'model_output_incomplete', task['blocker']
        runtime.post_message(token, conversation, {
            'operationId': op(), 'action': 'resume', 'targetTaskId': task['id'],
            'expectedGoalRevision': task['goalRevision']})
    task, = runtime.snapshot(token, conversation)['tasks']
    task = runtime.task(token, conversation, task['id'], 'completed')
    assert ANSWER in task['answer'] and task['toolCalls'] == 0
    assert not task.get('proposals') and not task.get('workspaceOutputs')
    items = runtime.call('GET', agent + '/tasks/' + task['id'] + '/execution-items', token)
    assert not any(item.get('name') == 'write_file' for item in items['items'])
