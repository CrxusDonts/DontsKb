"""Isolated protocol and client regression for interrupted Gemini tool calls."""
import json
import time
import uuid

from .output_strategy import (
    CAP_ANSWER, CAP_GOAL, CAPS, cap_response, local_strategy_pair,
    replay_frozen_cap_pair, run_strategy_probe, strategy_response, strict_cap_response,
    synthetic_usage,
)

RECOVERY_GOAL = '核对隔离资料，直接回答它们的共同主题。'
RECOVERY_ANSWER = '三份隔离资料的共同主题是校对工作。'
PAUSED_GOAL = '整理一份简短的工作笔记。'
RESUMED_ANSWER = '工作笔记已整理完毕。'
FOLLOWUP_GOAL = '请用一句话解释什么是校对。'
FOLLOWUP_ANSWER = '校对是检查并修正文字差错。'
BOUNDED_GOAL = '核对一份隔离资料，回答它的主题。'
BOUNDED_ANSWER = '隔离资料的主题是校对。'
DISCONNECT_GOAL = '记录模型断流后的恢复结果。'
DISCONNECT_ANSWER = '已从断流中恢复。'
NEXT_GOAL = '用一句话解释什么是摘要。'
NEXT_ANSWER = '摘要是对要点的简短归纳。'
TEXT_GOAL = '用简短一句话说明审阅的目的。'
TEXT_ANSWER = '审阅是为了及时发现问题并提高内容质量。'
TEXT_FRAGMENT = '这句未写完的片段不可在重答中沿用'
TEXT_RECOVERY_GUIDANCE = '上一轮生成达到长度上限'
RECOVERY_GUIDANCE = '先前的工具调用因输出长度限制被截断，尚未执行'


def tool_call(name, args):
    return {'functionCall': {'name': name, 'args': args}, 'thoughtSignature': 'c3ludGhldGlj'}


def model_parts(parts):
    return {'content': {'role': 'model', 'parts': parts}}


def truncate(*calls):
    return [model_parts(list(calls)), {'finishReason': 'MAX_TOKENS'}]


def truncated_write():
    return truncate(tool_call('write_file', {'path': 'incomplete-fixture.md', 'content': '未完成的测试内容'}))


def question_call():
    return tool_call('ask_user', {
        'title': '截断的合成确认', 'context': '如果成功派发会拦停任务等待回复。',
        'questions': [{'id': 'format', 'prompt': '请选择格式。', 'selectionMode': 'single',
                       'required': True, 'options': [{'id': 'note', 'label': '笔记'},
                                                    {'id': 'outline', 'label': '大纲'}]}],
    })


MISSING_MATERIAL = '5df03dd7-7196-44cf-886d-2db6e927454b'
CITATION_GOAL = '核对这条隔离引用，给出可以确认的答复。'
REJECTED_GOAL = '检查第二条隔离引用，给出可以确认的答复。'
UNVERIFIED = f'候选结论依赖[隔离材料](dontskb-material:{MISSING_MATERIAL})。'
QUALIFIED = '现有材料无法证实这个结论。'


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
    assert guidance_injected == (request in (5, 7, 15)), 'Only automatic recovery should get temporary guidance'
    text_guidance = TEXT_RECOVERY_GUIDANCE in json.dumps(payload, ensure_ascii=False)
    assert text_guidance == (request == 18), 'Only truncated text recovery should get text guidance'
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
            assert {'search_knowledge', 'ask_user'} <= declared_tools(payload)
            return truncate(
                tool_call('search_knowledge', {'q': '同轮首项不得派发'}),
                question_call())
        assert '同轮首项不得派发' not in transcript and '截断的合成确认' not in transcript
        assert 'incomplete-fixture.md' not in transcript, 'Truncated tool call must not enter model history'
        return complete_answer(RECOVERY_ANSWER)
    if request in (6, 7):
        assert PAUSED_GOAL in transcript, 'Expected a new task with no execution progress'
        assert 'incomplete-fixture.md' not in transcript, 'No partial tool call may survive the initial retry'
        return truncated_write()
    if request == 8:
        assert FOLLOWUP_GOAL in transcript, 'A new task must reach the model before the paused task is resumed'
        return complete_answer(FOLLOWUP_ANSWER)
    if request == 9:
        assert PAUSED_GOAL in transcript, 'Expected the original goal on explicit resume'
        assert 'incomplete-fixture.md' not in transcript, 'Truncated tool call must not enter resume history'
        return complete_answer(RESUMED_ANSWER)

    if request == 10:
        assert DISCONNECT_GOAL in transcript
        assert 'search_knowledge' in declared_tools(payload)
        # A candidate with parseable arguments followed by HTTP EOF, without any finish reason.
        return [model_parts([tool_call('search_knowledge', {'q': '断线调用不得派发'})])]
    if request == 11:
        assert NEXT_GOAL in transcript
        return complete_answer(NEXT_ANSWER)
    if request == 12:
        assert DISCONNECT_GOAL in transcript
        assert '断线调用不得派发' not in transcript
        return complete_answer(DISCONNECT_ANSWER)

    if request in (19, 20, 21, 22):
        assert (CITATION_GOAL if request < 21 else REJECTED_GOAL) in transcript
        if request in (20, 22):
            feedback = json.dumps(payload, ensure_ascii=False)
            assert '缺少本轮阅读证据' in feedback and MISSING_MATERIAL in feedback
        return complete_answer(QUALIFIED if request == 20 else UNVERIFIED)

    if request == 17:
        assert TEXT_GOAL in transcript
        return [{**model_parts([{'text': TEXT_FRAGMENT}])}, {'finishReason': 'MAX_TOKENS'}]
    if request == 18:
        assert TEXT_GOAL in transcript
        assert TEXT_FRAGMENT not in transcript
        return complete_answer(TEXT_ANSWER)

    assert BOUNDED_GOAL in transcript, 'Expected the separate recovery-limit task'
    assert 'incomplete-fixture.md' not in transcript, 'Truncated tool call must not enter model history'
    if request == 13:
        assert not results
        return [{**model_parts([tool_call('search_knowledge', {'q': titles[0]})]), 'finishReason': 'STOP'}]
    assert [result['name'] for result in results] == ['search_knowledge']
    assert titles[0] in json.dumps(results[0], ensure_ascii=False)
    if request == 14:
        return truncated_write()
    if request == 15:
        assert 'ask_user' in declared_tools(payload), 'Truncation must cover an enabled user-action tool'
        return truncate(question_call())
    assert request == 16, 'Expected explicit resume after the sole automatic recovery was exhausted'
    assert '截断的合成确认' not in transcript, 'Truncated clarification must not enter resume history'
    return complete_answer(BOUNDED_ANSWER)


def respond(handler, payload):
    """Serve a deterministic native Gemini stream without real model credentials."""
    model = handler.server
    model.gemini_requests += 1
    strategy_test = model.strategy_requests is not None
    strict_cap_test = model.strict_cap_requests is not None
    cap_test = not (strategy_test or strict_cap_test) and model.cap_requests is not None
    catalog = declared_tools(payload)
    model.gemini_catalog.append({
        'request': model.gemini_requests, 'writeFile': 'write_file' in catalog,
        'askUser': 'ask_user' in catalog, 'replay': strict_cap_test or strategy_test, 'wireCap': payload.get('generationConfig', {}).get('maxOutputTokens')})
    try:
        if strict_cap_test:
            candidates = strict_cap_response(model, payload)
        elif strategy_test:
            candidates = strategy_response(model, payload)
        elif cap_test:
            candidates = cap_response(model, payload)
        else:
            candidates = candidates_for_request(model.gemini_requests, payload, model.gemini_search_titles)
    except AssertionError as error:
        model.gemini_errors.append({'request': model.gemini_requests, 'reason': str(error) or 'fixture assertion'})
        if cap_test or strategy_test or strict_cap_test:
            print(f'Gemini comparison fixture mismatch: {str(error) or "unknown fixture assertion"}', flush=True)
        handler.send_error(400, 'Gemini acceptance fixture mismatch')
        return
    handler.send_response(200)
    handler.send_header('Content-Type', 'text/event-stream')
    if cap_test:
        handler.send_header('x-goog-request-id', f'isolated-cap-{model.gemini_requests}')
    handler.end_headers()
    for candidate in candidates:
        response = {'candidates': [candidate]}
        if cap_test:
            response['usageMetadata'] = synthetic_usage(model.cap_requests[-1])
        frame = json.dumps(response)
        handler.wfile.write(('data: ' + frame + '\n\n').encode())
        handler.wfile.flush()


def exercise(runtime, token, model, web_origin, web_port, browser):
    agent = '/api/v1/agent'

    def op():
        return str(uuid.uuid4())

    model.gemini_requests = 0
    model.cap_requests = None
    model.strategy_requests = None
    model.strict_cap_requests = None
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

    def select_profile(name, **options):
        profile = runtime.call('POST', agent + '/model-profiles', token, {
            'operationId': op(), 'baseRevision': 0, 'name': name, 'providerId': provider['id'],
            'modelName': 'gemini-test', 'enabled': True, **options})
        catalog = runtime.call('GET', agent + '/model-profiles', token)
        selection = {'source': 'personal', 'profileId': profile['id'], 'expectedRevision': profile['revision'],
                     'expectedModelVersion': profile['configurationVersionId'], 'catalogRevision': catalog['revision']}
        runtime.call('PUT', agent + '/model-profiles/default', token, {
            'operationId': op(), 'catalogRevision': catalog['revision'], 'selection': selection})

    select_profile('隔离流式测试模型')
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

    # Files are generated before Chromium starts so it can validate offline rendering.
    local_pair, plans = local_strategy_pair(runtime.directory)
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
            disconnected = runtime.submit(token, conversation, DISCONNECT_GOAL)
            disconnected = runtime.task(token, conversation, disconnected['id'], 'blocked')
            assert disconnected['blocker'] == 'model_stream_interrupted', disconnected['blocker']
            next_task = runtime.submit(token, conversation, NEXT_GOAL)
            runtime.task(token, conversation, next_task['id'], 'completed')
            resume(conversation, disconnected)
        assert model.gemini_requests == 12, model.gemini_requests

        bounded_conversation = create_conversation()
        bounded = runtime.submit(token, bounded_conversation, BOUNDED_GOAL)
        bounded = runtime.task(token, bounded_conversation, bounded['id'], 'blocked')
        assert bounded['blocker'] == 'model_output_limit', bounded['blocker']
        assert model.gemini_requests == 15, 'An exhausted automatic recovery must await user input'
        assert not bounded.get('proposals'), 'Truncated ask_user must not create a proposal'
        bounded = resume(bounded_conversation, bounded)
        assert bounded['answer'] == BOUNDED_ANSWER

        text_conversation = create_conversation()
        text_task = runtime.submit(token, text_conversation, TEXT_GOAL)
        text_task = runtime.task(token, text_conversation, text_task['id'], 'completed')
        assert text_task['answer'] == TEXT_ANSWER

        for goal, status in [(CITATION_GOAL, 'completed'), (REJECTED_GOAL, 'blocked')]:
            scope = create_conversation()
            accepted = runtime.submit(token, scope, goal)
            final = runtime.task(token, scope, accepted['id'], status)
            assert final['modelRequests'] == 2, 'Allow one in-task correction'
            if status == 'completed':
                assert final['answer'] == QUALIFIED
            else:
                assert final['blocker'] == 'answer_citations_unverified' and not final.get('answer')
            reopened = runtime.snapshot(token, scope)
            assert UNVERIFIED not in json.dumps(reopened, ensure_ascii=False)
            records = runtime.call('GET', f"{agent}/tasks/{accepted['id']}/execution-items", token)
            assert not any(UNVERIFIED in item['preview'] for item in records['items'])
    finally:
        (runtime.directory / 'gemini-model-report.json').write_text(json.dumps({
            'requests': model.gemini_requests, 'errors': model.gemini_errors,
            'toolCatalog': model.gemini_catalog}, ensure_ascii=False, indent=2))

    assert not model.gemini_errors, model.gemini_errors
    assert model.gemini_requests == 22, model.gemini_requests
    assert {entry['wireCap'] for entry in model.gemini_catalog} == {16384}
    assert runtime.call('GET', model_path, token)['revision'] == 1, 'First admission must initialize the selection'
    tasks = {task['answer']: task for task in runtime.snapshot(token, conversation)['tasks']}
    assert len(tasks) == 5 and set(tasks) == {
        RECOVERY_ANSWER, RESUMED_ANSWER, FOLLOWUP_ANSWER, DISCONNECT_ANSWER, NEXT_ANSWER}
    tasks[BOUNDED_ANSWER] = bounded
    tasks[TEXT_ANSWER] = text_task
    automatic = tasks[RECOVERY_ANSWER]
    assert automatic['executionPolicy']['limits']['modelRequests'] == 5
    assert automatic['executionUsage']['modelCharges'] == 5
    assert automatic['executionUsage']['modelAttempts'] == 5
    task_report = {}
    for scenario, answer, expected_tools, expected_requests in [
        ('automatic_recovery', RECOVERY_ANSWER, 3, 5),
        ('first_text_truncation_recovery', TEXT_ANSWER, 0, 2),
        ('manual_resume', RESUMED_ANSWER, 0, 3),
        ('new_question_while_blocked', FOLLOWUP_ANSWER, 0, 1),
        ('recovery_exhausted', BOUNDED_ANSWER, 1, 4),
        ('stream_interrupted_then_resumed', DISCONNECT_ANSWER, 0, 2),
        ('new_question_during_disconnect', NEXT_ANSWER, 0, 1),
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
    runtime.call('PUT', agent + '/execution-settings', token, {
        'operationId': op(), 'baseRevision': settings['revision'] + 1,
        'requested': {**settings['requested'], 'modelRequests': 1}})
    model.cap_requests = []
    model.cap_task_ids = []
    cap_pair = []
    for cap in CAPS:
        select_profile(f'隔离额度 {cap}', maxOutputTokens=cap)
        paired_conversation = create_conversation()
        started = time.monotonic()
        task = runtime.submit(token, paired_conversation, CAP_GOAL)
        status = 'blocked' if cap == CAPS[0] else 'completed'
        task = runtime.task(token, paired_conversation, task['id'], status)
        assert model.cap_task_ids[-1] == task['id']
        if status == 'blocked':
            assert task['blocker'] == 'model_output_limit'
        else:
            assert task['answer'] == CAP_ANSWER
        assert task['modelRequests'] == 1 and task['toolCalls'] == 0
        usage = task['executionUsage']
        fixture_usage = synthetic_usage(cap)
        expected_output = fixture_usage['candidatesTokenCount'] + fixture_usage['thoughtsTokenCount']
        assert usage['outputTokensUsed'] == expected_output, usage
        assert usage['outputTokensReserved'] == 0
        assert usage['inputTokens'] == 41 and usage['cachedTokens'] == 4
        cap_pair.append({'fixtureUsage': fixture_usage,
                         'wireCap': model.cap_requests[-1], 'status': status,
                         'injectedMaxTokens': status == 'blocked',
                         'durationMs': round(1000 * (time.monotonic() - started), 2)})
    assert model.cap_requests == list(CAPS)
    assert not model.gemini_errors, model.gemini_errors
    for log in runtime.directory.glob('java-*.log'):
        assert 'isolated-gemini-test' not in log.read_text()
    strict_cap_pair = replay_frozen_cap_pair(model)
    local_pair['sdkProtocol'] = run_strategy_probe(runtime, model, plans)
    local_pair['fixedModelCap'] = local_pair['sdkProtocol']['fixedModelCap']
    (runtime.directory / 'gemini-comparison-report.json').write_text(json.dumps({
        'capPair': {'scope': 'real Agent HTTP and Gemini request serialization, fake provider branches',
                    'samePayloadExceptCapAndGeneratedTaskRefMetadata': True, 'samplesPerArm': 1, 'sourceCount': 13,
                    'validatesFileDelivery': False, 'externalCost': 0, 'samples': cap_pair,
                    'frozenRequestReplay': strict_cap_pair},
        'strategyPair': local_pair,
        'toolCatalog': model.gemini_catalog,
    }, ensure_ascii=False, indent=2))
    return [
        'first pure-text MAX_TOKENS retries from the persisted initial goal and delivers only the shorter complete answer',
        'unverified citations get one correction; repeated failure produces a specific blocker without publishing the rejected candidate in history',
        'cap comparison uses equal outbound Gemini payloads apart from maxOutputTokens and generated current-task reference metadata; provider outcomes are injected',
        'local whole-file, skeleton-edit and compact-script strategies generate three byte-identical HTML charts from 13 synthetic sources',
        'three real knowledge searches reach the guided recovery request without re-execution and within the five-request budget',
        'MAX_TOKENS suppresses the entire mixed tool batch, including the enabled first search, and never dispatches ask_user',
        'EOF without a terminal frame blocks as a transport interruption and dispatches zero tools; later message and explicit resume both complete',
        'no-progress interruption stays blocked while a new task completes and can then be explicitly resumed',
        'second consecutive MAX_TOKENS pauses after the single automatic recovery; explicit resume completes',
    ]
