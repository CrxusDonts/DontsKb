"""Real-provider MySQL diagram acceptance; never substitutes a model fixture."""
import json
import re
import time
import uuid

def finalize_report(directory, cleanup, execution_failed=False):
    path = directory / 'mysql-report.json'
    report = json.loads(path.read_text()) if path.exists() else {'businessRunsVerified': False, 'runs': []}
    report['remoteCleanupVerified'] = cleanup.get('verified') is True and cleanup.get('forced') == 0
    report['allRunsVerified'] = (report.get('businessRunsVerified') is True
                                  and report['remoteCleanupVerified'] and not execution_failed)
    path.write_text(json.dumps(report, ensure_ascii=False, indent=2))

GOAL = '帮我画一个 Mermaid 图，简单介绍一下 MySQL 的架构。请用中文，把可预览的图和简短说明准备成一篇新文章提案，等我确认后再保存。'

REQUIRED = ('TEST_MODEL_BASE_URL', 'TEST_MODEL_API_KEY', 'TEST_MODEL_NAME',
            'TEST_E2B_API_KEY', 'TEST_E2B_TEMPLATE_ID',
            'BACKEND_AGENT_SANDBOX_STATE_MASTER_KEY')


def validate_mode(args):
    if args.scenario == 'mysql' and (not args.real_e2b or not args.real_model or args.skip_browser
            or args.database_only or args.runtime_only or not 1 <= args.runs <= 3
            or not args.model_supports_vision):
        raise RuntimeError('mysql requires real-e2b, real-model, confirmed image support, browser and 1–3 independent runs')


def real_environment(values, runs):
    if not 1 <= runs <= 3 or any(not values.get(name) for name in REQUIRED):
        raise RuntimeError('MySQL acceptance requires 1–3 runs and explicit real model/E2B configuration; no synthetic fallback')
    return {name: values[name] for name in REQUIRED}


def validate_completed(task, document):
    assert task['status'] == 'completed', 'The task must actually complete without manual resume'
    applied = [p for p in task['proposals'] if p['status'] == 'applied']
    assert len(applied) == 1 and applied[0]['kind'] == 'document_create'
    proposal = applied[0]
    receipt = proposal.get('receipt')
    assert receipt and receipt['action'] == 'document_create' and receipt['resultHash']
    assert receipt['targetId'] == document['id']
    assert proposal['afterContent'] == document['content'], 'Persisted content must match the approved immutable proposal'
    def mermaid(node):
        if not isinstance(node, dict):
            return False
        attrs = node.get('attrs') or {}
        return (node.get('type') == 'codeBlock' and attrs.get('language') == 'mermaid') or any(
            mermaid(child) for child in node.get('content', []))
    assert mermaid(document['content'].get('editor')), 'A mention of Mermaid is not a saved diagram'
    return document['id']


def validate_final_answer(before, complete):
    """Check the new final message against the approved document's receipt."""
    answer = complete.get('answer')
    old_ids = {item.get('id') for item in (before.get('messageHistory') or {}).get('items', [])}
    messages = (complete.get('messageHistory') or {}).get('items', [])
    assert isinstance(answer, str) and answer.strip() and messages, 'Missing post-approval answer'
    last = messages[-1]
    assert last.get('id') and last['id'] not in old_ids and last.get('text') == answer, 'Final answer must be a new post-approval message'
    saved = re.search(r'(?:已经|已|成功)[^。；，、！？\n]{0,30}(?:保存|创建|写入)|(?:保存|创建|写入)(?:成功|完成)|\b(?:saved|created)\b', answer, re.I)
    # 只移除明确的“不再待确认”短语，后续分句中的待确认或未保存仍须拒绝。
    remaining = re.sub(
        r'(?:没有|未曾|并未|未)停留在(?:等待|待)确认'
        r'|(?:不再|无需(?:再)?)(?:等待|待)确认'
        r'|(?:不(?:再)?需要|无需)(?:再(?:次)?)?(?:单独)?确认(?:一次)?', '', answer)
    contradictory = re.search(r'(?:尚未|还未|没有|未曾|并未|未|没)(?:有|经|被|正式|成功|能|有被)*(?:保存|创建|写入)|(?:等待|等你|待|请|需要|尚需|还需|仍(?:然)?需).{0,8}确认|确认后.{0,12}(?:保存|创建|写入)|\b(?:not|not yet|never)\s+(?:been\s+)?(?:saved|created)\b|\b(?:awaiting|waiting for|pending)\s+(?:your\s+)?(?:approval|confirmation)\b', remaining, re.I)
    assert saved and not contradictory, 'Post-approval answer does not accurately confirm the saved document'


def task_summary(task):
    return {name: task.get(name) for name in ('id', 'status', 'blocker', 'answer', 'deliveries',
        'goalRevision', 'modelRequests', 'toolCalls', 'executionUsage', 'executionPolicy', 'messageHistory')}


def exercise(runtime, token, pg, runs, browser_run, configuration):
    """Keep every failed independent run; never repair the prompt or continue a blocked task."""
    # The owned test account declares its verified image capability through the normal public API.
    provider_id = runtime.create_responses_provider(token, '验收端点', configuration['TEST_MODEL_BASE_URL'], configuration['TEST_MODEL_API_KEY'])
    profile = runtime.call('POST', '/api/v1/agent/model-profiles', token, {
        'operationId': str(uuid.uuid4()), 'baseRevision': 0, 'name': '真实 MySQL 验收模型', 'enabled': True,
        'providerId': provider_id, 'modelName': configuration['TEST_MODEL_NAME'],
        'supportsVision': True,
    })
    catalog = runtime.call('GET', '/api/v1/agent/model-profiles', token)
    selection = {'source': 'personal', 'profileId': profile['id'],
                 'expectedModelVersion': profile['configurationVersionId'],
                 'expectedRevision': profile['revision'], 'catalogRevision': catalog['revision']}
    reports = []
    for index in range(1, runs + 1):
        report = {'run': index, 'goal': GOAL, 'passed': False}
        started = time.monotonic()
        try:
            conversation = runtime.call('POST', '/api/v1/agent/conversations', token,
                                        {'operationId': str(uuid.uuid4()), 'initialModelSelection': selection}, 201)['id']
            report['conversationId'] = conversation
            before = {doc['id'] for doc in runtime.call('GET', '/api/v1/documents', token)}
            task = runtime.submit(token, conversation, GOAL)
            report['taskId'] = task['id']
            deadline = time.monotonic() + 900
            while time.monotonic() < deadline:
                task = next(t for t in runtime.snapshot(token, conversation)['tasks'] if t['id'] == task['id'])
                if task['status'] not in ('queued', 'running', 'stopping'):
                    break
                time.sleep(.5)
            report['beforeApproval'] = task_summary(task)
            assert task['status'] == 'waiting_confirmation', 'The model did not independently reach approval'
            proposal, = task['proposals']
            assert proposal['status'] == 'pending' and proposal['kind'] == 'document_create'
            assert {doc['id'] for doc in runtime.call('GET', '/api/v1/documents', token)} == before
            detail = runtime.call('GET', '/api/v1/agent/proposals/' + proposal['id'], token)
            report['proposal'] = detail
            report['rendererVerified'] = any(a.get('kind') == 'mermaid' and a.get('status') == 'ready'
                                              and a.get('pages') for a in detail.get('artifacts', []))
            assert report['rendererVerified'], 'A client-only Mermaid render is not the server-rendered visual review path'
            # Real browser reviews the renderer output and clicks the normal confirmation control.
            browser_run(conversation, task['id'], index)
            complete = runtime.task(token, conversation, task['id'], 'completed', timeout=180)
            report['afterApproval'] = task_summary(complete)
            completed_detail = runtime.call('GET', '/api/v1/agent/proposals/' + proposal['id'], token)
            assert completed_detail['proposal']['digest'] == proposal['digest']
            enriched = {**complete, 'proposals': [{**completed_detail['proposal'],
                                                  'afterContent': completed_detail['afterContent']}]}
            target = completed_detail['proposal']['receipt']['targetId']
            document = runtime.call('GET', '/api/v1/documents/' + target, token)
            report['documentId'] = validate_completed(enriched, document)
            validate_final_answer(task, complete)
            assert {doc['id'] for doc in runtime.call('GET', '/api/v1/documents', token)} == before | {target}
            refreshed = next(t for t in runtime.snapshot(token, conversation)['tasks'] if t['id'] == task['id'])
            assert refreshed['status'] == 'completed' and refreshed['proposals'][0]['receipt'] == complete['proposals'][0]['receipt']
            report['passed'] = True
        except Exception as failure:
            # Never include exception text/HTTP bodies from providers in a public report.
            report['failureType'] = type(failure).__name__
            if report.get('taskId') and report.get('conversationId'):
                try:
                    state = next(t for t in runtime.snapshot(token, report['conversationId'])['tasks']
                                 if t['id'] == report['taskId'])
                    report['afterFailure'] = task_summary(state)
                    if state.get('proposals'):
                        current = runtime.call('GET', '/api/v1/agent/proposals/' + state['proposals'][0]['id'], token)
                        report['afterFailureProposal'] = current['proposal']
                except Exception as capture_failure:
                    report['failureEvidenceType'] = type(capture_failure).__name__
        finally:
            report['elapsedSeconds'] = round(time.monotonic() - started, 3)
            reports.append(report)
            (runtime.directory / 'mysql-report.json').write_text(json.dumps({
                'configuredRealModel': True, 'configuredRenderer': 'E2B', 'syntheticModel': False,
                'businessRunsVerified': len(reports) == runs and all(r['passed'] for r in reports),
                'allRunsVerified': False, 'remoteCleanupVerified': False,
                'manualPromptCorrection': False, 'manualResume': False, 'runs': reports,
            }, ensure_ascii=False, indent=2))
    if not all(report['passed'] for report in reports):
        raise RuntimeError('One or more real MySQL tasks failed; all attempts preserved in mysql-report.json')
