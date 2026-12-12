"""Real Java/PG/S3/SSE acceptance. Only the model transport is synthetic unless explicitly requested."""
import hashlib
import json
import re
import urllib.error
import urllib.request
import uuid

SOURCE = '''import json
from pathlib import Path
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
value = json.loads(Path("inputs/files/sample.json").read_text())["value"]
out = Path("outputs")
out.mkdir(exist_ok=True)
plt.plot([0,1,2], [0,value,value*2])
plt.savefig(out / "plot.png")
plt.close()
(out / "result.json").write_text(json.dumps({"value":value}))
'''


def model(handler,payload):
    if not payload.get('tools'):
        return handler.emit('沙箱任务')
    goals=[str(m.get('content','')) for m in payload['messages'] if m.get('role')=='user']
    goal=next((g for g in reversed(goals) if 'SANDBOX_' in g),'')
    results={}
    for message in payload['messages']:
        if message.get('role')=='tool':
            content=message['content']
            value=''.join(b.get('text','') for b in content) if isinstance(content,list) else content
            try:
                decoded=json.loads(value)
                if isinstance(decoded,str):value=decoded
            except (ValueError,TypeError):pass
            results[message['tool_call_id']]=value
    call=lambda key,name,args:handler.emit(tool=(key,name,args))
    if 'SANDBOX_PLAIN' in goal:
        return handler.emit('这是普通问答，不需要运行代码。')
    if 'SANDBOX_UNAVAILABLE' in goal:
        catalog={t['function']['name'] for t in payload.get('tools',[])}
        assert {'execute','write_file'}.isdisjoint(catalog), catalog
        return handler.emit('当前未配置代码沙箱，无法执行代码。')
    if 'SANDBOX_RESTORE' in goal:
        if getattr(handler.server,'sandbox_restore_resumed',False):
            if 'restore-verify' not in results:return call('restore-verify','execute',{'command':'test ! -f helper.py && test ! -f requirements.txt && test -f deps.txt && cat marker.txt','timeout':10})
            assert 'saved-after-delete' in results['restore-verify'] and 'Error:' not in results['restore-verify'],results['restore-verify']
            return handler.emit('已从检查点恢复，删除和重命名均保留，没有重新装载旧工作区文件。')
        if 'restore-helper' not in results:return call('restore-helper','write_file',{'path':'helper.py','content':'obsolete'})
        if 'restore-deps' not in results:return call('restore-deps','write_file',{'path':'requirements.txt','content':'# test dependencies'})
        if 'restore-rename' not in results:return call('restore-rename','execute',{'command':'rm helper.py && mv requirements.txt deps.txt','timeout':10})
        if 'restore-marker' not in results:return call('restore-marker','write_file',{'path':'marker.txt','content':'saved-after-delete'})
        handler.server.sandbox_restore_waiting=True
        import time
        deadline=time.monotonic()+90
        while not getattr(handler.server,'sandbox_restore_resumed',False) and time.monotonic()<deadline:time.sleep(.1)
        if not getattr(handler.server,'sandbox_restore_resumed',False):raise RuntimeError('Restore acceptance was not resumed')
        return None  # The original JVM request died; only a fresh request may continue.
    if 'SANDBOX_WAIT' in goal:
        if 'wait-start' not in results:return call('wait-start','execute',{'command':'python3 -c "import time; time.sleep(55)"','timeout':60})
        return handler.emit('执行已结束。')
    assert 'SANDBOX_CODE' in goal
    catalog = {t['function']['name'] for t in payload['tools']}
    assert {'execute', 'write_file', 'publish_output'} <= catalog
    if 'source-write' not in results:
        return call('source-write', 'write_file', {'path': 'main.py', 'content': SOURCE})
    if 'plot-run' not in results:
        return call('plot-run', 'execute', {'command': 'python3 main.py', 'timeout': 30})
    links = []
    for filename in ('plot.png', 'result.json'):
        key = 'publish-' + filename.split('.')[0]
        if key not in results:
            return call(key, 'publish_output', {'sandboxPath': 'outputs/' + filename})
        receipt = json.loads(results[key])
        assert receipt['fileName'] == filename and receipt['role'] == 'output'
        links.append(f"[{filename}]({receipt['refLink']})")
    return handler.emit('已生成 ' + ' 和 '.join(links))


def check_limits(task, capabilities):
    limits = task['executionPolicy']['limits']
    for name in ('modelRequests', 'toolCalls', 'activeMillis'):
        assert limits[name] == capabilities[name], name


def raw_asset(runtime,token,file):
    request=urllib.request.Request(runtime.origin+'/api/v1/assets/'+file['assetId']+'/content',headers={'Authorization':'Bearer '+token})
    with urllib.request.urlopen(request,timeout=20) as response: data=response.read()
    assert len(data)==file['size'] and hashlib.sha256(data).hexdigest()==file['sha256']
    return data


def remote_absent(key,remote):
    opener=urllib.request.build_opener(urllib.request.ProxyHandler({}))
    try:
        with opener.open(urllib.request.Request('https://api.e2b.app/sandboxes/'+remote,headers={'X-API-Key':key}),timeout=12) as response:
            return False
    except urllib.error.HTTPError as failure:
        if failure.code==404:return True
        raise


def exercise(runtime,token,other,checks,pg,restart,real_e2b,key):
    from test_agent import until
    caps=runtime.call('GET','/api/v1/agent/sandbox/capabilities',token)
    runtime.call('GET','/api/v1/agent/sandbox/capabilities',status=401)
    conv=runtime.call('POST','/api/v1/agent/conversations',token,{'operationId':str(uuid.uuid4())},201)['id']
    plain=runtime.submit(token,conv,'SANDBOX_PLAIN 简单解释一下知识库是什么，直接用文字回答，不需要执行代码。')
    answer = runtime.task(token,conv,plain['id'],'completed')
    check_limits(answer, caps)
    assert runtime.sql(pg,"SELECT count(*) FROM agent_sandbox_runs WHERE task_id='"+plain['id']+"'")=='0'
    runtime.post_message(token, conv, {'operationId': str(uuid.uuid4()), 'action': 'new_task', 'content': 'invalid field', 'sandbox': {'enabled': True, 'forged': True}}, 400)
    runtime.post_message(token, conv, {'operationId': str(uuid.uuid4()), 'action': 'new_task', 'content': 'invalid inputs', 'executionInputs': {'enabled': True}}, 400)
    checks.append('real HTTP: ordinary answer completed with zero instances and public execution limits; retired switch and forged execution inputs rejected')
    if not real_e2b:
        assert not caps['available']
        needed=runtime.submit(token,conv,'SANDBOX_UNAVAILABLE 请运行代码生成结果。')
        answered=runtime.task(token,conv,needed['id'],'completed')
        assert answered.get('sandbox') is None, answered
        assert runtime.sql(pg,"SELECT count(*) FROM agent_sandbox_runs WHERE task_id='"+needed['id']+"'")== '0'
        checks.append('no-key mode: ordinary task accepted; capability admission withholds sandbox tools when E2B is unconfigured; zero remote instances or receipts')
        return {'conversation':conv,'realSandboxVerified':False}
    assert caps['available'],caps
    def submit(value):
        from scripts.acceptance.agent.document_workflows import upload
        data = json.dumps({'value': value}).encode()
        asset = upload(runtime, token, 'sample.json', 'application/json', data)
        conversation = runtime.call('POST', '/api/v1/agent/conversations', token,
                                    {'operationId': str(uuid.uuid4())}, 201)['id']
        body = {
            'operationId': str(uuid.uuid4()), 'action': 'new_task',
            'content': '用 Python 实际读取附件 sample.json 里的 value。用 matplotlib 绘制 [0, value, value*2] 折线图，'
                       '给我下载文件 plot.png 和 result.json。JSON 保留原始 value。' +
                       ('' if runtime.real_model else ' SANDBOX_CODE'),
            'executionInputs': {
                'inputAssetIds': [asset],
                'deliveries': [{'kind': 'output', 'expectedPath': name} for name in ('plot.png','result.json')],
            },
        }
        accepted = runtime.post_message(token, conversation, body)
        assert accepted['resolution'] == 'task_created' and accepted['task'] is not None
        task = accepted['task']
        assert runtime.post_message(token, conversation, body)['task']['id'] == task['id']
        runtime.post_message(token, conversation, {**body, 'content': body['content'] + 'changed'}, 409)
        done=runtime.task(token,conversation,task['id'],'completed',timeout=240)
        check_limits(done, caps)
        workspace = runtime.call('GET', '/api/v1/agent/tasks/' + done['id'] + '/workspace', token)
        assert workspace['taskId'] == done['id']
        assert any(c['state'] == 'succeeded' and c['exitCode'] == 0 for c in workspace['commands'])
        assert [item['assetId'] for item in workspace['inputAssets']] == [asset]
        outputs = {o['fileName']: o for o in workspace['outputs'] if o['role'] == 'output'}
        assert set(outputs) == {'plot.png', 'result.json'}
        for out in outputs.values():
            assert f"dontskb-ref:output:{done['id']}/{out['id']}" in done['answer']
            runtime.call('GET', '/api/v1/assets/' + out['assetId'] + '/content', other, status=404)
        assert raw_asset(runtime,token,outputs['plot.png']).startswith(b'\x89PNG\r\n\x1a\n')
        assert json.loads(raw_asset(runtime,token,outputs['result.json'])) == {'value': value}
        runtime.call('GET','/api/v1/agent/tasks/'+done['id']+'/workspace',other,status=404)
        row=json.loads(runtime.sql(pg,"SELECT payload::text FROM agent_sandbox_runs WHERE task_id='"+task['id']+"' ORDER BY created_at DESC LIMIT 1"))
        assert row['status'] in ('idle','closed'), row['status']
        assert 'sealedState' not in json.dumps(done) and 'envdAccessToken' not in json.dumps(done)
        return conversation,done,row
    c1,done1,remote1=submit(1)
    # The original process and framework connection are gone; use fresh Java/Sa-Token/PG queries.
    restart();token=runtime.login('agent-test');other=runtime.login('agent-outsider')
    c2,done2,remote2=submit(2)
    # Different conversation must evict the previous idle sandbox and destroy its remote instance.
    until(lambda:remote_absent(key,remote1['remoteId']),timeout=30)
    if runtime.real_model and remote2['status']=='idle':
        # Expire only this test-owned idle TTL so product cleanup releases the final sandbox before browser/exit checks.
        runtime.sql(pg,"UPDATE agent_sandbox_runs SET idle_until=now()-interval '1 second' WHERE id='"+remote2['id']+"'")
        until(lambda:remote_absent(key,remote2['remoteId']),timeout=60)
        until(lambda:runtime.sql(pg,"SELECT status FROM agent_sandbox_runs WHERE id='"+remote2['id']+"'")=='closed',timeout=30)
    checks.append('real E2B: uploaded JSON -> Python/Matplotlib -> workspace outputs S3 -> idle eviction across conversations -> Java restart -> owner isolation')
    if not runtime.real_model:
        # Exercise active /api/v1/agent/skills management alongside workspace lifecycle.
        skill=runtime.call('POST','/api/v1/agent/skills',token,{'skillMd':'---\nname: sandbox-plot-skill\ndescription: 沙箱绘图规范\n---\n按规范生成图表输出。','enabled':True},201)
        assert skill['name']=='sandbox-plot-skill'
        assert any(s['id']==skill['id'] for s in runtime.call('GET','/api/v1/agent/skills',token))
        runtime.call('DELETE','/api/v1/agent/skills/'+skill['id'],token)
        checks.append('active /api/v1/agent/skills create, list, and delete alongside sandbox workspace lifecycle')
    if not runtime.real_model:
        def waiting_task(label):
            conversation=runtime.call('POST','/api/v1/agent/conversations',token,{'operationId':str(uuid.uuid4())},201)['id']
            task = runtime.submit(token, conversation, 'SANDBOX_WAIT ' + label)
            remote=until(lambda:runtime.sql(pg,"SELECT payload->>'remoteId' FROM agent_sandbox_runs WHERE task_id='"+task['id']+"' AND status='running'"),timeout=60)
            until(lambda:runtime.sql(pg,"SELECT count(*) FROM agent_tool_calls WHERE task_id='"+task['id']+"' AND call_kind='sandbox_command' AND status='dispatched'")=='1',timeout=45)
            return conversation,task,remote
        restore_conv=runtime.call('POST','/api/v1/agent/conversations',token,{'operationId':str(uuid.uuid4())},201)['id']
        restore_task = runtime.submit(token, restore_conv, 'SANDBOX_RESTORE 删除helper.py、重命名requirements.txt并保存marker后等待显式继续。')
        until(lambda:getattr(runtime.sandbox_model,'sandbox_restore_waiting',False),timeout=120)
        # The current run points to the saved turn, independent of model call IDs.
        assert runtime.sql(pg, f"""
            SELECT count(*) FROM agent_sandbox_runs r
            JOIN agent_workspace_checkpoints c ON c.id = r.payload->>'checkpointId' AND c.task_id = r.task_id
            WHERE r.task_id = '{restore_task['id']}' AND c.state = 'saved'
        """) == '1'
        restart(True)
        # Advance only this test-owned dead execution's lease; keep checkpoint and S3 unchanged.
        runtime.sql(pg,"UPDATE agent_runs SET lease_until=now()-interval '1 second' WHERE task_id='"+restore_task['id']+"' AND status='running'")
        restored=runtime.task(token,restore_conv,restore_task['id'],'blocked',timeout=60)
        old_remote=json.loads(runtime.sql(pg,"SELECT payload::text FROM agent_sandbox_runs WHERE task_id='"+restore_task['id']+"' ORDER BY created_at DESC,id DESC LIMIT 1"))
        until(lambda:remote_absent(key,old_remote['remoteId']),timeout=60)
        until(lambda:runtime.sql(pg,"SELECT status FROM agent_sandbox_runs WHERE id='"+old_remote['id']+"'")=='closed',timeout=30)
        runtime.sandbox_model.sandbox_restore_resumed=True
        resumed_msg = runtime.post_message(token, restore_conv, {
            'operationId': str(uuid.uuid4()),
            'action': 'resume',
            'targetTaskId': restore_task['id'],
            'expectedGoalRevision': restored['goalRevision'],
        })
        assert resumed_msg['resolution'] == 'task_resumed' and resumed_msg['task']['id'] == restore_task['id']
        resumed=runtime.task(token,restore_conv,restore_task['id'],'completed',timeout=150)
        assert resumed['sandbox']['executionStatus']=='succeeded'
        restored_run=json.loads(runtime.sql(pg,"SELECT payload::text FROM agent_sandbox_runs WHERE task_id='"+restore_task['id']+"' ORDER BY created_at DESC,id DESC LIMIT 1"))
        assert restored_run['status'] in ('idle','closed'), restored_run
        checks.append('actual JVM kill after successful write checkpoint -> explicit same-revision resume -> new E2B workspace preserves deleted helper and renamed dependency, executes verification')
        cancel_conv,cancel_task,cancel_remote=waiting_task('用户显式停止')
        until(lambda:remote_absent(key,restored_run['remoteId']),timeout=30)
        runtime.call('POST','/api/v1/agent/tasks/'+cancel_task['id']+'/cancel',token)
        runtime.task(token,cancel_conv,cancel_task['id'],'cancelled',timeout=45)
        until(lambda:remote_absent(key,cancel_remote),timeout=30)
        checks.append('real generic code cancellation while execute is dispatched -> cancelled task and original E2B GET404')
        device_conv,device_task,device_remote=waiting_task('原设备撤销')
        runtime.call('POST','/api/v1/auth/logout',token)
        token=runtime.login('agent-test')
        until(lambda:remote_absent(key,device_remote),timeout=45)
        runtime.task(token,device_conv,device_task['id'],'blocked',timeout=45)
        checks.append('actual original opaque session logout during code -> new owner session observes blocked old task and original E2B GET404')
        crash_conv,crash_task,crash_remote=waiting_task('测试JVM硬中断与持久恢复')
        restart(True)
        until(lambda:remote_absent(key,crash_remote),timeout=60)
        runtime.task(token,crash_conv,crash_task['id'],'blocked',timeout=30)
        assert runtime.sql(pg,"SELECT count(*) FROM agent_sandbox_runs WHERE task_id='"+crash_task['id']+"'")=='1'
        assert runtime.sql(pg,"SELECT payload->>'executionStatus' FROM agent_sandbox_runs WHERE task_id='"+crash_task['id']+"'")=='unknown'
        checks.append('own JVM hard kill during dispatched code -> persisted original run cleanup, remote GET404, execution unknown, blocked task and no replacement VM')
    # Dedicated real MVC SSE reads retained typed events without a token in the URL.
    request=urllib.request.Request(runtime.origin+'/api/v1/agent/conversations/'+c2+'/events?after=0',headers={'Authorization':'Bearer '+token})
    events=[]
    with urllib.request.urlopen(request,timeout=20) as stream:
        for line in stream:
            if line.startswith(b'data:'):
                event=json.loads(line[5:])
                if 'kind' not in event:
                    continue
                assert event['schemaVersion']==2, event
                events.append(event)
                if event['kind']=='result' and event['payload']['task']['status']=='completed':break
    assert {'sandbox_state','workspace_checkpointed'}<={e['kind'] for e in events}
    assert all(a['sequence']<b['sequence'] for a,b in zip(events,events[1:]))
    assert 'sealedState' not in json.dumps(events) and 'envdAccessToken' not in json.dumps(events)
    (runtime.directory/'sse-kinds.json').write_text(json.dumps([e['kind'] for e in events])+'\n')
    checks.append('authenticated real MVC SSE sequence replay with safe sandbox/checkpoint/workspace events')
    return {'initialConversation':c1,'conversation':c2,'realSandboxVerified':True,'token':token}


def owned_instances(rows,operations):
    return [row['sandboxID'] for row in rows if isinstance(row,dict) and isinstance(row.get('metadata'),dict)
        and row['metadata'].get('dontskb_role')=='agent-code-v1' and row['metadata'].get('dontskb_operation') in operations
        and isinstance(row.get('sandboxID'),str) and re.fullmatch(r'[a-zA-Z0-9_-]{1,100}',row['sandboxID'])]


def cleanup_remote(runtime,key):
    """Only test-owned operations; forced cleanup never turns a failed product assertion green."""
    pg=getattr(runtime,'sandbox_pg',None)
    if pg is None:return {'verified':True,'forced':0}
    operations=set(json.loads(runtime.sql(pg,"SELECT COALESCE(json_agg(operation_id),'[]')::text FROM agent_sandbox_runs")))
    (runtime.directory/'sandbox-operations.json').write_text(json.dumps(sorted(operations))+'\n')
    class NoRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self,*args,**kwargs):return None
    opener=urllib.request.build_opener(urllib.request.ProxyHandler({}),NoRedirect)
    request=urllib.request.Request('https://api.e2b.app/v2/sandboxes?metadata=dontskb_role%3Dagent-code-v1&limit=100',headers={'X-API-Key':key})
    with opener.open(request,timeout=15) as response:rows=json.load(response)
    pending=owned_instances(rows,operations)
    for remote in pending:
        request=urllib.request.Request('https://api.e2b.app/sandboxes/'+remote,headers={'X-API-Key':key},method='DELETE')
        try:
            with opener.open(request,timeout=15):pass
        except urllib.error.HTTPError as failure:
            if failure.code!=404:raise
        from test_agent import until
        until(lambda:remote_absent(key,remote),timeout=25)
    return {'verified':True,'forced':len(pending),'ownedOperations':len(operations)}
