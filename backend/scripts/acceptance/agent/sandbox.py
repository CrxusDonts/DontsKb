"""Real Java/PG/S3/SSE acceptance. Only the model transport is synthetic unless explicitly requested."""
import hashlib
import json
from pathlib import Path
import re
import urllib.error
import urllib.request
import uuid

SOURCE = '''import json, pathlib, re
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
root=pathlib.Path("inputs")
text="\\n".join(p.read_text() for p in root.rglob("*") if p.is_file() and p.name!="manifest.json")
value=int(re.search(r"VALUE=(\\d+)",text).group(1))
plt.plot([0,1,2],[0,value,value*2]);plt.title("Reusable plot")
plt.savefig("plot.png");plt.close()
pathlib.Path("result.json").write_text(json.dumps({"value":value}))
'''+''.join('# source preview scroll evidence line %04d\n'%i for i in range(2500))


def model(handler,payload):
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
        assert {'execute','write_file','prepare_code_artifact','commit_code_artifact','deliver_artifact'}.isdisjoint(catalog), catalog
        return handler.emit('当前未配置代码沙箱，无法执行代码。')
    if 'SANDBOX_RESTORE' in goal:
        if getattr(handler.server,'sandbox_restore_resumed',False):
            if 'restore-verify' not in results:return call('restore-verify','execute',{'command':'test ! -f helper.py && test ! -f requirements.txt && test -f deps.txt && cat marker.txt','timeout':10})
            assert 'saved-after-delete' in results['restore-verify'] and 'Error:' not in results['restore-verify'],results['restore-verify']
            return handler.emit('已从检查点恢复，删除和重命名均保留，没有重新装载旧作品文件。')
        if 'restore-helper' not in results:return call('restore-helper','write_file',{'path':'helper.py','content':'obsolete'})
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
    if 'SANDBOX_REVOKED_LOAD' in goal:
        if 'revoked-load' not in results:return call('revoked-load','load_skill_through_path',{'skillId':'plot-skill_dontskb-personal-code-v1','path':'SKILL.md'})
        assert 'Skill not found' in results['revoked-load'] or 'Tool not found: load_skill_through_path' in results['revoked-load'],results['revoked-load']
        return handler.emit('技能已撤销，未执行任何代码。')
    if 'SANDBOX_SKILL' in goal:
        if 'skill-load' not in results:return call('skill-load','load_skill_through_path',{'skillId':'plot-skill_dontskb-personal-code-v1','path':'SKILL.md'})
        assert 'skills/plot-skill/' in results['skill-load'], 'Real skill loader must return projected fixed entry'
        if 'skill-run' not in results:return call('skill-run','execute',{'command':'python3 skills/plot-skill/main.py','timeout':30})
        assert 'Error:' not in results['skill-run'],results['skill-run']
        return handler.emit('已执行明确发布的固定版本个人技能。')
    config=json.loads(re.search(r'SANDBOX_CODE:(\{[^\n]+\})',goal).group(1))
    catalog={t['function']['name'] for t in payload.get('tools',[])}
    assert {'execute','write_file','prepare_code_artifact','commit_code_artifact','deliver_artifact'}<=catalog
    if not config.get('reuse') and 'source-write' not in results:
        return call('source-write','write_file',{'path':'main.py','content':SOURCE})
    if 'env-copy' not in results:return call('env-copy','execute',{'command':'cp /opt/dontskb-requirements.txt requirements.txt','timeout':10})
    if 'plot-run' not in results:return call('plot-run','execute',{'command':'python3 main.py','timeout':30})
    assert 'Error:' not in results['plot-run'],results['plot-run']
    if 'code-prepare' not in results:
        files=[{'role':role,'relativePath':name,'workspacePath':name} for role,name in [('source','main.py'),('environment','requirements.txt'),('outputs','plot.png'),('outputs','result.json')]]
        manifest={'title':'可复用绘图脚本','runtime':'python','entrypoint':'main.py','files':files}
        if config.get('artifactId'):manifest['artifactId']=config['artifactId']
        return call('code-prepare','prepare_code_artifact',{**handler.structured_input(payload,'prepare_code_artifact','manifest',manifest),'baseVersion':config.get('baseVersion',0)})
    draft=json.loads(results['code-prepare']);assert draft.get('id'),draft
    for name in ['main.py','requirements.txt','plot.png','result.json']:
        key='deliver-'+name
        if key not in results:return call(key,'deliver_artifact',{'filePath':name})
        assert results[key].startswith('Delivered '),results[key]
    if 'code-commit' not in results:return call('code-commit','commit_code_artifact',{'draftId':draft['id']})
    receipt=json.loads(results['code-commit'])
    if config.get('conflict'):
        assert receipt.get('code')=='revision_conflict',receipt
        return handler.emit('版本已发生冲突，未覆盖新版本，等待用户明确选择。')
    assert receipt.get('artifactId') and receipt.get('version'),receipt
    return handler.emit('代码和绘图结果已保存，固定版本 v'+str(receipt['version'])+'；可以查看源码或再次使用。')


def content(value):
    return {'schemaVersion':4,'editor':{'type':'doc','content':[{'type':'paragraph','attrs':{'blockId':str(uuid.uuid4())},'content':[{'type':'text','text':'VALUE='+str(value)}]}]}}


def raw_asset(runtime,token,file):
    request=urllib.request.Request(runtime.origin+'/api/v1/assets/'+file['asset']['id']+'/content',headers={'Authorization':'Bearer '+token})
    with urllib.request.urlopen(request,timeout=20) as response: data=response.read()
    assert len(data)==file['asset']['size'] and hashlib.sha256(data).hexdigest()==file['asset']['sha256']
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
    runtime.task(token,conv,plain['id'],'completed')
    assert runtime.sql(pg,"SELECT count(*) FROM agent_sandbox_runs WHERE task_id='"+plain['id']+"'")=='0'
    expected_budget=f"{caps['modelRequests']}/{caps['toolCalls']}/{caps['activeMillis']}"
    assert runtime.sql(pg,"SELECT agent_budget_limit('"+plain['id']+"','model')||'/'||agent_budget_limit('"+plain['id']+"','tools')||'/'||agent_budget_limit('"+plain['id']+"','millis')")==expected_budget
    runtime.call('POST','/api/v1/agent/conversations/'+conv+'/tasks',token,{'operationId':str(uuid.uuid4()),'goal':'invalid field','sandbox':{'enabled':True,'forged':True}},400)
    runtime.call('POST','/api/v1/agent/conversations/'+conv+'/tasks',token,{'operationId':str(uuid.uuid4()),'goal':'invalid inputs','executionInputs':{'enabled':True}},400)
    checks.append('real HTTP: ordinary answer completed with zero instances and configured '+expected_budget+' budgets; retired switch and forged execution inputs rejected')
    if not real_e2b:
        assert not caps['available']
        needed=runtime.submit(token,conv,'SANDBOX_UNAVAILABLE 请运行代码生成结果。')
        answered=runtime.task(token,conv,needed['id'],'completed')
        assert not answered['codeArtifacts'] and answered.get('sandbox') is None, answered
        assert runtime.sql(pg,"SELECT count(*) FROM agent_sandbox_runs WHERE task_id='"+needed['id']+"'")== '0'
        checks.append('no-key mode: ordinary task accepted; capability admission withholds sandbox tools when E2B is unconfigured; zero remote instances or receipts')
        return {'conversation':conv,'artifact':None,'realSandboxVerified':False}
    assert caps['available'],caps
    def submit(value,reuse=None,base=None,conflict=False):
        doc=runtime.call('POST','/api/v1/documents',token,{'operationId':str(uuid.uuid4()),'title':'代码输入 '+str(value),'content':content(value)},201)
        conversation=runtime.call('POST','/api/v1/agent/conversations',token,{'operationId':str(uuid.uuid4())},201)['id']
        cfg={'value':value,'reuse':reuse is not None,'conflict':conflict}
        if base is not None:cfg.update(artifactId=reuse['artifactId'],baseVersion=base)
        body={'operationId':str(uuid.uuid4()),'goal':'请在离线代码沙箱编写并运行Python绘图脚本main.py：动态遍历inputs/下冻结文档材料（排除manifest.json）读取VALUE整数，不能硬编码材料ID、任务ID或会话ID，用matplotlib绘制[0,VALUE,VALUE*2]折线，在工作区根目录输出plot.png与result.json（value为读到的整数）。将/opt/dontskb-requirements.txt复制为requirements.txt，不安装依赖。如果已装载旧版本，原样复用main.py；只读取新输入重新生成结果。按用户授权将main.py、requirements.txt、plot.png和result.json（relativePath与workspacePath均使用各自文件名）一起prepare_code_artifact/deliver_artifact/commit_code_artifact，必须取得正式回执。新建作品标题可复用绘图脚本；已有作品按指定artifactId/baseVersion发布下一版本。SANDBOX_CODE:'+json.dumps(cfg),'contextDocumentIds':[doc['id']],**({'executionInputs':{'reuse':reuse}} if reuse else {})}
        task=runtime.call('POST','/api/v1/agent/conversations/'+conversation+'/tasks',token,body,202)
        assert runtime.call('POST','/api/v1/agent/conversations/'+conversation+'/tasks',token,body,202)['id']==task['id']
        runtime.call('POST','/api/v1/agent/conversations/'+conversation+'/tasks',token,{**body,'goal':body['goal']+'changed'},409)
        done=runtime.task(token,conversation,task['id'],'blocked' if conflict else 'completed',timeout=240)
        assert runtime.sql(pg,"SELECT agent_budget_limit('"+task['id']+"','model')||'/'||agent_budget_limit('"+task['id']+"','tools')||'/'||agent_budget_limit('"+task['id']+"','millis')")==expected_budget
        row=json.loads(runtime.sql(pg,"SELECT payload::text FROM agent_sandbox_runs WHERE task_id='"+task['id']+"' ORDER BY created_at DESC LIMIT 1"))
        if conflict:
            until(lambda:remote_absent(key,row['remoteId']),timeout=30)
        else:
            assert row['status'] in ('idle','closed'), row
        assert 'sealedState' not in json.dumps(done) and 'envdAccessToken' not in json.dumps(done)
        return conversation,done,row
    def pick(files, name):
        return files.get(name) or files.get('outputs/' + name) or next(f for p, f in files.items() if p.rsplit('/', 1)[-1] == name)
    c1,done1,remote1=submit(1)
    workspace1=runtime.call('GET','/api/v1/agent/tasks/'+done1['id']+'/workspace',token)
    assert workspace1['taskId']==done1['id'] and workspace1['commands'], workspace1
    artifact1,=done1['codeArtifacts'];assert artifact1['version']==1 and artifact1['executionStatus']=='succeeded'
    files1={f['workspacePath']:f for f in artifact1['files']}
    first_source=raw_asset(runtime,token,pick(files1,'main.py'))
    assert first_source if runtime.real_model else first_source==SOURCE.encode()
    assert raw_asset(runtime,token,pick(files1,'plot.png')).startswith(b'\x89PNG\r\n\x1a\n')
    assert json.loads(raw_asset(runtime,token,pick(files1,'result.json')))['value']==1
    prefix='agent/'+remote1['ownerId']+'/'
    keys=runtime.sql(pg,"SELECT object_key FROM assets WHERE owner_id='"+remote1['ownerId']+"' UNION ALL SELECT object_key FROM asset_ephemeral_objects WHERE owner_id='"+remote1['ownerId']+"' ORDER BY object_key").splitlines()
    assert any(k.startswith(prefix+'conversations/'+c1+'/tasks/'+done1['id']+'/inputs/') for k in keys)
    assert all(any('/versions/v1/'+area+'/' in k for k in keys) for area in ['source','environment','outputs'])
    assert any('/runs/'+remote1['agentRunId']+'/execution.json' in k for k in keys)
    assert any('/snapshots/' in k and k.endswith('/workspace.tar') for k in keys)
    (runtime.directory/'s3-keys.json').write_text(json.dumps(keys,indent=2)+'\n')
    runtime.call('GET','/api/v1/agent/code-artifacts/'+artifact1['artifactId']+'/versions/1',other,status=404)
    runtime.call('GET','/api/v1/assets/'+pick(files1,'main.py')['asset']['id']+'/content',other,status=404)
    # The original process and framework connection are gone; use fresh Java/Sa-Token/PG queries.
    restart();token=runtime.login('agent-test');other=runtime.login('agent-outsider')
    ref={'artifactId':artifact1['artifactId'],'version':1}
    c2,done2,remote2=submit(2,ref,1)
    # Different conversation must evict the previous idle sandbox and destroy its remote instance.
    until(lambda:remote_absent(key,remote1['remoteId']),timeout=30)
    artifact2,=done2['codeArtifacts'];files2={f['workspacePath']:f for f in artifact2['files']}
    assert artifact2['version']==2
    assert pick(files2,'main.py')['asset']['sha256']==pick(files1,'main.py')['asset']['sha256']
    assert pick(files2,'plot.png')['asset']['sha256']!=pick(files1,'plot.png')['asset']['sha256']
    assert json.loads(raw_asset(runtime,token,pick(files2,'result.json')))['value']==2
    old=runtime.call('GET','/api/v1/agent/code-artifacts/'+artifact1['artifactId']+'/versions/1',token)
    assert old==artifact1
    if runtime.real_model and remote2['status']=='idle':
        # Expire only this test-owned idle TTL so product cleanup releases the final sandbox before browser/exit checks.
        runtime.sql(pg,"UPDATE agent_sandbox_runs SET idle_until=now()-interval '1 second' WHERE id='"+remote2['id']+"'")
        until(lambda:remote_absent(key,remote2['remoteId']),timeout=60)
        until(lambda:runtime.sql(pg,"SELECT status FROM agent_sandbox_runs WHERE id='"+remote2['id']+"'")=='closed',timeout=30)
    checks.append('real E2B: frozen inputs -> Python/Matplotlib -> source/environment/results S3 -> formal receipt -> idle eviction across conversations -> Java restart -> another conversation exact v1 -> same code SHA and different output -> v1 unchanged')
    if not runtime.real_model:
        # Version conflict must retain the newer version and emit failure, never a fabricated receipt.
        conflict_conversation,conflicted,_=submit(3,ref,1,True)
        assert not conflicted['codeArtifacts'] and conflicted['blocker']=='code_version_conflict'
        assert runtime.sql(pg,"SELECT count(*) FROM agent_code_versions WHERE task_id='"+conflicted['id']+"' AND state='conflict'")=='1'
        assert runtime.sql(pg,"SELECT count(*) FROM agent_events WHERE task_id='"+conflicted['id']+"' AND kind='code_artifact_failed'")=='1'
        assert runtime.call('GET','/api/v1/agent/code-artifacts/'+artifact1['artifactId']+'/versions/2',token)==artifact2
        checks.append('real uploaded candidate with stale baseVersion conflicts without overwriting v2 or publishing a success receipt')
        # Only the explicit user endpoint may turn the fixed version into a skill.
        skill_body={'operationId':str(uuid.uuid4()),'baseRevision':0,'artifact':ref,'name':'plot-skill','description':'受控绘图技能','entrypoint':'main.py','parameters':'读取inputs下VALUE输入；不联网，不安装依赖。'}
        path='/api/v1/agent/code-artifacts/'+ref['artifactId']+'/versions/1/skill'
        skill=runtime.call('POST',path,token,skill_body)
        assert runtime.call('POST',path,token,skill_body)==skill
        runtime.call('POST',path,other,{**skill_body,'operationId':str(uuid.uuid4())},404)
        runtime.call('POST',path,token,{**skill_body,'description':'changed'},409)
        skill_input=runtime.call('POST','/api/v1/documents',token,{'operationId':str(uuid.uuid4()),'title':'技能输入','content':content(4)},201)
        skill_conv=runtime.call('POST','/api/v1/agent/conversations',token,{'operationId':str(uuid.uuid4())},201)['id']
        skill_task=runtime.call('POST','/api/v1/agent/conversations/'+skill_conv+'/tasks',token,{'operationId':str(uuid.uuid4()),'goal':'SANDBOX_SKILL 验证加载并实际执行固定技能；只核对执行结果，不发布新作品。','contextDocumentIds':[skill_input['id']]},202)
        skill_done=runtime.task(token,skill_conv,skill_task['id'],'completed',timeout=180)
        assert skill_done['sandbox']['executionStatus']=='succeeded' and not skill_done['codeArtifacts']
        checks.append('actual formal 2.0.4 Harness skill loader receives owner-fixed v1, root readonly projection executes Python successfully with new frozen input')
        # A running sandbox binds its skill revision; revocation must terminate that original instance.
        wait_conv=runtime.call('POST','/api/v1/agent/conversations',token,{'operationId':str(uuid.uuid4())},201)['id']
        wait=runtime.call('POST','/api/v1/agent/conversations/'+wait_conv+'/tasks',token,{'operationId':str(uuid.uuid4()),'goal':'SANDBOX_WAIT 等待撤销'},202)
        remote=until(lambda:runtime.sql(pg,"SELECT payload->>'remoteId' FROM agent_sandbox_runs WHERE task_id='"+wait['id']+"' AND status='running'"),timeout=60)
        until(lambda:runtime.sql(pg,"SELECT count(*) FROM agent_code_skill_bindings b JOIN agent_sandbox_runs r ON r.id=b.sandbox_run_id WHERE r.task_id='"+wait['id']+"'")=='1',timeout=30)
        until(lambda:runtime.sql(pg,"SELECT count(*) FROM agent_sandbox_commands WHERE task_id='"+wait['id']+"' AND state='dispatched'")=='1',timeout=45)
        revoked=runtime.call('POST','/api/v1/agent/code-skills/'+skill['id']+'/revoke',token,{'operationId':str(uuid.uuid4()),'baseRevision':1})
        assert revoked['status']=='revoked'
        until(lambda:remote_absent(key,remote),timeout=30)
        until(lambda:next(t for t in runtime.snapshot(token,wait_conv)['tasks'] if t['id']==wait['id'])['status'] in ['blocked','cancelled'],timeout=45)
        assert runtime.call('GET','/api/v1/agent/code-skills',token)==[]
        assert runtime.call('POST',path,token,skill_body)==skill
        assert runtime.call('GET','/api/v1/agent/code-skills',token)==[], 'Historical publication replay cannot reactivate a revoked skill'
        revoked_conv=runtime.call('POST','/api/v1/agent/conversations',token,{'operationId':str(uuid.uuid4())},201)['id']
        revoked_task=runtime.call('POST','/api/v1/agent/conversations/'+revoked_conv+'/tasks',token,{'operationId':str(uuid.uuid4()),'goal':'SANDBOX_REVOKED_LOAD 验证已撤销技能不可加载，不执行代码。'},202)
        revoked_done=runtime.task(token,revoked_conv,revoked_task['id'],'completed',timeout=120)
        assert revoked_done.get('sandbox') is None
        assert runtime.sql(pg,"SELECT count(*) FROM agent_sandbox_runs WHERE task_id='"+revoked_task['id']+"'")== '0'
        assert runtime.call('GET','/api/v1/agent/code-skills?name=plot-skill',token)==[revoked]
        assert runtime.call('GET','/api/v1/agent/code-skills?name=plot-skill',other)==[]
        upgraded={**skill_body,'operationId':str(uuid.uuid4()),'baseRevision':revoked['revision'],'artifact':{'artifactId':ref['artifactId'],'version':2}}
        reenabled=runtime.call('POST',path.replace('/versions/1/','/versions/2/'),token,upgraded)
        assert reenabled['status']=='active' and reenabled['revision']==revoked['revision']+1 and reenabled['artifact']['version']==2
        assert runtime.call('POST',path.replace('/versions/1/','/versions/2/'),token,upgraded)==reenabled
        runtime.call('POST','/api/v1/agent/code-skills/'+skill['id']+'/revoke',token,{'operationId':str(uuid.uuid4()),'baseRevision':reenabled['revision']})
        checks.append('owner-scoped named revoked revision -> explicit re-enable on fixed v2 -> exact replay; other owner sees no revision')
        checks.append('explicit fixed-version skill publish/replay; readonly remote projection; revoke denies cached authorization and kills the original running E2B instance')
    if not runtime.real_model:
        def waiting_task(label):
            conversation=runtime.call('POST','/api/v1/agent/conversations',token,{'operationId':str(uuid.uuid4())},201)['id']
            task=runtime.call('POST','/api/v1/agent/conversations/'+conversation+'/tasks',token,{'operationId':str(uuid.uuid4()),'goal':'SANDBOX_WAIT '+label},202)
            remote=until(lambda:runtime.sql(pg,"SELECT payload->>'remoteId' FROM agent_sandbox_runs WHERE task_id='"+task['id']+"' AND status='running'"),timeout=60)
            until(lambda:runtime.sql(pg,"SELECT count(*) FROM agent_sandbox_commands WHERE task_id='"+task['id']+"' AND state='dispatched'")=='1',timeout=45)
            return conversation,task,remote
        restore_conv=runtime.call('POST','/api/v1/agent/conversations',token,{'operationId':str(uuid.uuid4())},201)['id']
        restore_task=runtime.call('POST','/api/v1/agent/conversations/'+restore_conv+'/tasks',token,{'operationId':str(uuid.uuid4()),'goal':'SANDBOX_RESTORE 删除helper.py、重命名requirements.txt并保存marker后等待显式继续；只验证恢复，不发布作品。','executionInputs':{'reuse':ref}},202)
        until(lambda:getattr(runtime.sandbox_model,'sandbox_restore_waiting',False),timeout=120)
        assert runtime.sql(pg,"SELECT count(*) FROM agent_workspace_checkpoints WHERE task_id='"+restore_task['id']+"' AND operation_id='after:restore-marker' AND state='saved'")=='1'
        restart(True)
        # Advance only this test-owned dead execution's lease; keep checkpoint and S3 unchanged.
        runtime.sql(pg,"UPDATE agent_runs SET lease_until=now()-interval '1 second' WHERE task_id='"+restore_task['id']+"' AND status='running'")
        restored=runtime.task(token,restore_conv,restore_task['id'],'blocked',timeout=60)
        old_remote=json.loads(runtime.sql(pg,"SELECT payload::text FROM agent_sandbox_runs WHERE task_id='"+restore_task['id']+"' ORDER BY created_at DESC,id DESC LIMIT 1"))
        until(lambda:remote_absent(key,old_remote['remoteId']),timeout=60)
        until(lambda:runtime.sql(pg,"SELECT status FROM agent_sandbox_runs WHERE id='"+old_remote['id']+"'")=='closed',timeout=30)
        runtime.sandbox_model.sandbox_restore_resumed=True
        runtime.call('POST','/api/v1/agent/tasks/'+restore_task['id']+'/resume',token,{'operationId':str(uuid.uuid4()),'baseRevision':restored['goalRevision']})
        resumed=runtime.task(token,restore_conv,restore_task['id'],'completed',timeout=150)
        assert resumed['sandbox']['executionStatus']=='succeeded' and not resumed['codeArtifacts']
        restored_run=json.loads(runtime.sql(pg,"SELECT payload::text FROM agent_sandbox_runs WHERE task_id='"+restore_task['id']+"' ORDER BY created_at DESC,id DESC LIMIT 1"))
        assert restored_run['status'] in ('idle','closed'), restored_run
        checks.append('actual JVM kill after successful write checkpoint -> explicit same-revision resume -> new E2B workspace preserves deleted helper and renamed dependency, skips reuse import, executes verification')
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
                event=json.loads(line[5:]);events.append(event)
                if event['kind']=='result' and event['payload']['task']['status']=='completed':break
    assert {'sandbox_state','code_artifact_ready','workspace_checkpointed'}<={e['kind'] for e in events}
    assert all(a['sequence']<b['sequence'] for a,b in zip(events,events[1:]))
    assert 'sealedState' not in json.dumps(events) and 'envdAccessToken' not in json.dumps(events)
    (runtime.directory/'sse-kinds.json').write_text(json.dumps([e['kind'] for e in events])+'\n')
    checks.append('authenticated real MVC SSE sequence replay with safe sandbox/checkpoint/artifact events')
    return {'initialConversation':c1,'conversation':c2,'conflictConversation':conflict_conversation if not runtime.real_model else '', 'artifact':artifact1,'realSandboxVerified':True,'token':token}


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
