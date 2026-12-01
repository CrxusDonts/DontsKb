"""Isolated protocol and client regression for interrupted Gemini tool calls."""
import json
import uuid

RECOVERY_GOAL = '核对隔离资料，直接回答它们的共同主题。'
RECOVERY_ANSWER = '三份隔离资料的共同主题是校对工作。'
PAUSED_GOAL = '整理一份简短的工作笔记。'
RESUMED_ANSWER = '工作笔记已整理完毕。'
FOLLOWUP_GOAL = '请用一句话解释什么是校对。'
FOLLOWUP_ANSWER = '校对是检查并修正文字差错。'
BOUNDED_GOAL = '核对一份隔离资料，回答它的主题。'
BOUNDED_ANSWER = '隔离资料的主题是校对。'
RECOVERY_GUIDANCE = '上一轮工具调用因输出长度限制被截断，尚未执行'


def tool_call(name, args):
    return {'functionCall': {'name': name, 'args': args}, 'thoughtSignature': 'c3ludGhldGlj'}


def model_parts(parts):
    return {'content': {'role': 'model', 'parts': parts}}


def truncate(call):
    return [model_parts([call]), {'finishReason': 'MAX_TOKENS'}]


def truncated_write():
    return truncate(tool_call('write_file', {'path': 'incomplete-fixture.md', 'content': '未完成的测试内容'}))


def declared_tools(payload):
    return {decl['name'] for tool in payload.get('tools', [])
            for decl in tool.get('functionDeclarations', [])}


def complete_answer(answer):
    return [{**model_parts([{'text': answer}]), 'finishReason': 'STOP'}]


def candidates_for_request(request, payload, titles):
    contents = payload['contents']
    transcript = json.dumps(contents, ensure_ascii=False)
    results = [part['functionResponse'] for message in contents for part in message['parts']
               if 'functionResponse' in part]
    guidance_injected = RECOVERY_GUIDANCE in json.dumps(payload, ensure_ascii=False)
    assert guidance_injected == (request in (5, 11)), 'Only automatic recovery should get temporary guidance'
    if request <= 5:
        assert RECOVERY_GOAL in transcript, 'Recovery goal must be retained across model calls'
        prior_results = min(request - 1, len(titles))
        assert [result['name'] for result in results] == ['search_knowledge'] * prior_results, (
            'Recovery must retain all completed searches in order')
        for title, result in zip(titles, results):
            assert title in json.dumps(result, ensure_ascii=False), 'Actual tool result must reach the model'
        if request <= len(titles):
            return [{**model_parts([tool_call('search_knowledge', {'q': titles[request - 1]})]),
                     'finishReason': 'STOP'}]
        if request == 4:
            return truncated_write()
        assert 'incomplete-fixture.md' not in transcript, 'Truncated tool call must not enter model history'
        return complete_answer(RECOVERY_ANSWER)
    if request == 6:
        assert PAUSED_GOAL in transcript, 'Expected a new task with no execution progress'
        return truncated_write()
    if request == 7:
        assert FOLLOWUP_GOAL in transcript, 'A new task must reach the model before the paused task is resumed'
        return complete_answer(FOLLOWUP_ANSWER)
    if request == 8:
        assert PAUSED_GOAL in transcript, 'Expected the original goal on explicit resume'
        assert 'incomplete-fixture.md' not in transcript, 'Truncated tool call must not enter resume history'
        return complete_answer(RESUMED_ANSWER)

    assert BOUNDED_GOAL in transcript, 'Expected the separate recovery-limit task'
    assert 'incomplete-fixture.md' not in transcript, 'Truncated tool call must not enter model history'
    if request == 9:
        assert not results
        return [{**model_parts([tool_call('search_knowledge', {'q': titles[0]})]), 'finishReason': 'STOP'}]
    assert [result['name'] for result in results] == ['search_knowledge']
    assert titles[0] in json.dumps(results[0], ensure_ascii=False)
    if request == 10:
        return truncated_write()
    if request == 11:
        assert 'ask_user' in declared_tools(payload), 'Truncation must cover an enabled user-action tool'
        return truncate(tool_call('ask_user', {
            'title': '截断的合成确认', 'context': '如果成功派发会拦停任务等待回复。',
            'questions': [{'id': 'format', 'prompt': '请选择格式。', 'selectionMode': 'single',
                           'required': True, 'options': [{'id': 'note', 'label': '笔记'},
                                                        {'id': 'outline', 'label': '大纲'}]}],
        }))
    assert request == 12, 'Expected explicit resume after the sole automatic recovery was exhausted'
    assert '截断的合成确认' not in transcript, 'Truncated clarification must not enter resume history'
    return complete_answer(BOUNDED_ANSWER)


def respond(handler, payload):
    """Serve a deterministic native Gemini stream without real model credentials."""
    model = handler.server
    model.gemini_requests += 1
    catalog = declared_tools(payload)
    model.gemini_catalog.append({'request': model.gemini_requests, 'writeFile': 'write_file' in catalog,
                                'askUser': 'ask_user' in catalog})
    try:
        candidates = candidates_for_request(model.gemini_requests, payload, model.gemini_search_titles)
    except AssertionError as error:
        model.gemini_errors.append({'request': model.gemini_requests, 'reason': str(error) or 'fixture assertion'})
        handler.send_error(400, 'Gemini acceptance fixture mismatch')
        return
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
    model.gemini_errors = []
    model.gemini_catalog = []
    model.gemini_search_titles = []
    for index in range(3):
        title = f'隔离校对来源{index + 1} {uuid.uuid4().hex}'
        content = {'schemaVersion': 4, 'editor': {'type': 'doc', 'content': [
            {'type': 'paragraph', 'attrs': {'blockId': op()},
             'content': [{'type': 'text', 'text': '这份隔离资料讨论校对工作。'}]}]}}
        runtime.call('POST', '/api/v1/documents', token, {
            'operationId': op(), 'title': title, 'content': content}, 201)
        model.gemini_search_titles.append(title)
    provider = runtime.call('POST', agent + '/model-providers', token, {
        'operationId': op(), 'name': '隔离 Gemini', 'apiStyle': 'gemini', 'useProxy': False,
        'baseUrl': f'http://127.0.0.1:{model.server_port}', 'apiKey': 'isolated-gemini-test'})
    profile = runtime.call('POST', agent + '/model-profiles', token, {
        'operationId': op(), 'baseRevision': 0, 'name': '隔离流式测试模型',
        'providerId': provider['id'], 'modelName': 'gemini-test', 'enabled': True})
    catalog = runtime.call('GET', agent + '/model-profiles', token)
    selection = {'source': 'personal', 'profileId': profile['id'], 'expectedRevision': profile['revision'],
                 'expectedModelVersion': profile['configurationVersionId'], 'catalogRevision': catalog['revision']}
    runtime.call('PUT', agent + '/model-profiles/default', token, {
        'operationId': op(), 'catalogRevision': catalog['revision'], 'selection': selection})
    settings = runtime.call('GET', agent + '/execution-settings', token)
    runtime.call('PUT', agent + '/execution-settings', token, {
        'operationId': op(), 'baseRevision': settings['revision'],
        'requested': {**settings['requested'], 'modelRequests': 5}})
    def create_conversation():
        return runtime.call('POST', agent + '/conversations', token, {'operationId': op()}, 201)['id']

    def resume(conversation_id, task):
        runtime.post_message(token, conversation_id, {
            'operationId': op(), 'action': 'resume', 'targetTaskId': task['id'],
            'expectedGoalRevision': task['goalRevision']})
        return runtime.task(token, conversation_id, task['id'], 'completed')

    conversation = create_conversation()
    model_path = f'{agent}/conversations/{conversation}/model'
    assert runtime.call('GET', model_path, token) is None, 'Fixture must start without a conversation model binding'
    try:
        if browser:
            runtime.rich_browser(web_origin, web_port, conversation)
        else:
            automatic = runtime.submit(token, conversation, RECOVERY_GOAL)
            runtime.task(token, conversation, automatic['id'], 'completed')
            task = runtime.submit(token, conversation, PAUSED_GOAL)
            task = runtime.task(token, conversation, task['id'], 'blocked')
            assert task['blocker'] == 'model_output_limit', task['blocker']
            followup = runtime.submit(token, conversation, FOLLOWUP_GOAL)
            runtime.task(token, conversation, followup['id'], 'completed')
            assert runtime.task(token, conversation, task['id'], 'blocked')['blocker'] == 'model_output_limit'
            resume(conversation, task)
        assert model.gemini_requests == 8, model.gemini_requests

        bounded_conversation = create_conversation()
        bounded = runtime.submit(token, bounded_conversation, BOUNDED_GOAL)
        bounded = runtime.task(token, bounded_conversation, bounded['id'], 'blocked')
        assert bounded['blocker'] == 'model_output_limit', bounded['blocker']
        assert model.gemini_requests == 11, 'An exhausted automatic recovery must await user input'
        assert not bounded.get('proposals'), 'Truncated ask_user must not create a proposal'
        bounded = resume(bounded_conversation, bounded)
        assert bounded['answer'] == BOUNDED_ANSWER
    finally:
        (runtime.directory / 'gemini-model-report.json').write_text(json.dumps({
            'requests': model.gemini_requests, 'errors': model.gemini_errors,
            'toolCatalog': model.gemini_catalog}, ensure_ascii=False, indent=2))

    assert not model.gemini_errors, model.gemini_errors
    assert model.gemini_requests == 12, model.gemini_requests
    assert runtime.call('GET', model_path, token)['revision'] == 1, 'First admission must initialize the selection'
    tasks = {task['answer']: task for task in runtime.snapshot(token, conversation)['tasks']}
    assert len(tasks) == 3 and set(tasks) == {RECOVERY_ANSWER, RESUMED_ANSWER, FOLLOWUP_ANSWER}
    tasks[BOUNDED_ANSWER] = bounded
    automatic = tasks[RECOVERY_ANSWER]
    assert automatic['executionPolicy']['limits']['modelRequests'] == 5
    assert automatic['executionUsage']['modelCharges'] == 5
    assert automatic['executionUsage']['modelAttempts'] == 5
    task_report = {}
    for scenario, answer, expected_tools, expected_requests in [
        ('automatic_recovery', RECOVERY_ANSWER, 3, 5),
        ('manual_resume', RESUMED_ANSWER, 0, 2),
        ('new_question_while_blocked', FOLLOWUP_ANSWER, 0, 1),
        ('recovery_exhausted', BOUNDED_ANSWER, 1, 4),
    ]:
        task = tasks[answer]
        assert task['status'] == 'completed'
        assert task['toolCalls'] == expected_tools and task['modelRequests'] == expected_requests
        assert not task.get('proposals') and not task.get('workspaceOutputs')
        items = runtime.call('GET', agent + '/tasks/' + task['id'] + '/execution-items', token)
        tool_items = [item for item in items['items'] if item['kind'] == 'tool']
        assert [(item['name'], item['status']) for item in tool_items] == [
            ('search_knowledge', 'completed')] * expected_tools
        task_report[scenario] = {'taskId': task['id'], 'modelRequests': task['modelRequests'],
                                 'toolCalls': task['toolCalls'], 'answer': task['answer']}

    (runtime.directory / 'gemini-task-report.json').write_text(
        json.dumps(task_report, ensure_ascii=False, indent=2))
    return [
        'three real knowledge searches reach the guided recovery request without re-execution and within the five-request budget',
        'MAX_TOKENS never dispatches or replays the truncated write_file or enabled ask_user call',
        'no-progress interruption stays blocked while a new task completes and can then be explicitly resumed',
        'second consecutive MAX_TOKENS pauses after the single automatic recovery; explicit resume completes',
    ]
