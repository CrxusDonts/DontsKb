#!/usr/bin/env python3
"""Isolated Agent sandbox acceptance; no daily database fallback or implicit real credentials."""
import argparse
import json
import os
from pathlib import Path
import re
import secrets
import sys
import subprocess
import time

SCRIPTS=Path(__file__).resolve().parent
sys.path.insert(0,str(SCRIPTS))
from test_client import ClientRuntime, ROOT
sys.path.insert(0, str(ROOT))


def validate_test_database(url):
    if not re.fullmatch(r'jdbc:postgresql://127\.0\.0\.1:[0-9]+/agent_sandbox_test_[a-f0-9]+',url):
        raise RuntimeError('Explicit dedicated sandbox TEST_DATABASE_URL required')


def validate_real_environment(values):
    required = ('TEST_E2B_API_KEY', 'TEST_E2B_TEMPLATE_ID')
    if any(not values.get(name) for name in required):
        raise RuntimeError('Real E2B mode requires explicit TEST_E2B_API_KEY and TEST_E2B_TEMPLATE_ID')
    return {name: values[name] for name in required}


def database_acceptance(runtime,test_class,target):
    password=secrets.token_hex(24)
    database='agent_sandbox_test_'+runtime.run_id
    pg,port=runtime.start_container('sandbox-pg','postgres:17.6-alpine',5432,
        {'POSTGRES_DB':database,'POSTGRES_USER':'sandbox_test','POSTGRES_PASSWORD':password},[])
    deadline=time.monotonic()+45
    while subprocess.run(['docker','exec',pg,'pg_isready','-U','sandbox_test'],env=runtime.environment,
                         stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL).returncode:
        if time.monotonic()>=deadline:raise RuntimeError('Dedicated PostgreSQL readiness timeout')
        time.sleep(.2)
    access,secret='sandbox-'+secrets.token_hex(8),secrets.token_hex(24)
    _,s3=runtime.start_container('sandbox-s3','chrislusf/seaweedfs:4.52',8333,
        {'AWS_ACCESS_KEY_ID':access,'AWS_SECRET_ACCESS_KEY':secret,'S3_BUCKET':'agent-sandbox-test'},
        ['mini','-dir=/data','-s3.port=8333','-webdav=false','-admin.ui=false','-s3.port.iceberg=0','-s3.port.lance=0'])
    runtime.wait_http(f'http://127.0.0.1:{s3}/healthz')
    url=f'jdbc:postgresql://127.0.0.1:{port}/{database}'
    validate_test_database(url)
    _,redis=runtime.start_container('sandbox-redis','redis:7.4.2-alpine',6379,{},[])
    env={**runtime.environment,'TEST_EVIDENCE_DIR':str(runtime.directory),'TEST_REDIS_PORT':str(redis),'TEST_DATABASE_URL':url,'TEST_DATABASE_USER':'sandbox_test','TEST_DATABASE_PASSWORD':password,
         'TEST_POSTGRES_CONTAINER_ID':pg,'TEST_RUN_ID':runtime.run_id,
         'TEST_ASSET_ENDPOINT':f'http://127.0.0.1:{s3}','TEST_ASSET_ACCESS_KEY':access,'TEST_ASSET_SECRET_KEY':secret}
    if target:env['SANDBOX_TEST_SCHEMA_TARGET']=target
    runtime.run(['./mvnw','-q','-pl','backend-app','-am','-Dspotless.check.skip=true','-Dtest='+test_class,
                 '-Dsurefire.failIfNoSpecifiedTests=false','test'],env,ROOT,'database-acceptance',300)
    import xml.etree.ElementTree as ET
    import shutil
    reports=list((ROOT/'backend-app/target/surefire-reports').glob('TEST-*.'+test_class+'.xml'))
    if len(reports)!=1:raise RuntimeError('Missing executed persistence test report')
    suite=ET.parse(reports[0]).getroot()
    if int(suite.attrib.get('tests','0'))<1 or any(int(suite.attrib.get(k,'0')) for k in ['skipped','errors','failures']):raise RuntimeError('Persistence test did not actually pass')
    shutil.copyfile(reports[0],runtime.directory/'tests.xml')
    (runtime.directory/'report.json').write_text(json.dumps({'testClass':test_class,'realDatabase':True,'realS3':True,'realSandboxVerified':False})+'\n')


def runtime_acceptance(runtime, args):
    from agent_config import read_agent_file
    values = validate_real_environment(read_agent_file(args.env_file)) if args.env_file else validate_real_environment({})
    template = values['TEST_E2B_TEMPLATE_ID']
    env = {**runtime.environment, **values, 'TEST_REAL_E2B': 'true', 'TEST_EVIDENCE_DIR': str(runtime.directory)}
    runtime.run(['./mvnw', '-q', '-pl', 'agent', '-am', '-Dspotless.check.skip=true', '-Dtest=SandboxE2bRuntimeTest',
                 '-Dsurefire.failIfNoSpecifiedTests=false', 'test'], env, ROOT, 'real-e2b-sdk', 300)
    import xml.etree.ElementTree as ET
    suite = ET.parse(ROOT / 'agent/target/surefire-reports/TEST-com.donts.backend.agent.SandboxE2bRuntimeTest.xml').getroot()
    if int(suite.attrib.get('tests', '0')) < 1 or any(int(suite.attrib.get(key, '0')) for key in ('skipped', 'failures', 'errors')):
        raise RuntimeError('Real SDK test did not execute successfully')
    import shutil
    shutil.copyfile(ROOT/'agent/target/surefire-reports/TEST-com.donts.backend.agent.SandboxE2bRuntimeTest.xml',runtime.directory/'tests.xml')
    (runtime.directory / 'report.json').write_text(json.dumps({'phase': 'sdk-runtime', 'provider': 'e2b',
        'realSandboxVerified': True, 'modelVerified': False, 'realDatabase': False, 'templateId': template}) + '\n')


def verification_report(real_sandbox,real_model,checks):
    return {'phase':'full-http','provider':'e2b' if real_sandbox else 'deterministic-only','realDatabase':True,'realS3':True,'realSandboxVerified':real_sandbox,'syntheticSandbox':not real_sandbox,'modelVerified':real_model,'syntheticModel':not real_model,'checks':checks}


def browser_checks(directory):
    report=json.loads((directory/'sandbox-browser-report.json').read_text())
    checks=report.get('checks')
    if report.get('pageErrors')!=[] or not isinstance(checks,list) or not all(isinstance(c,str) for c in checks):
        raise RuntimeError('Browser evidence did not pass')
    return checks


def full_acceptance(runtime,args):
    from test_agent import AgentRuntime
    from agent_config import read_agent_file,load_agent_config
    selected={}
    if not args.real_e2b:
        database_acceptance(runtime,'CodeArtifactPersistenceTest',None)
        import shutil
        shutil.copyfile(runtime.directory/'report.json',runtime.directory/'database-report.json')
    if args.real_e2b:
        raw = read_agent_file(args.env_file)
        selected.update(validate_real_environment(raw))
        values = load_agent_config(ROOT, raw)
        state_key = values.get('BACKEND_AGENT_SANDBOX_STATE_MASTER_KEY')
        if not state_key:
            raise RuntimeError('Missing sandbox state encryption key')
        selected['BACKEND_AGENT_SANDBOX_STATE_MASTER_KEY'] = state_key
    if args.real_model:
        if not args.real_e2b:raise RuntimeError('Real model sandbox acceptance requires real-e2b')
        from agent_config import read_agent_file
        raw=read_agent_file(args.env_file)
        for key in ['TEST_MODEL_BASE_URL','TEST_MODEL_API_KEY','TEST_MODEL_NAME']:
            if not raw.get(key):raise RuntimeError('Real model requires explicit provider configuration: '+key)
            selected[key]=raw[key]
    scenario = getattr(args, 'scenario', 'sandbox')
    if scenario == 'mysql':
        from scripts.acceptance.agent.mysql import real_environment
        selected = real_environment(selected, args.runs)
    if scenario == 'document-workflows':
        if not raw.get('TEST_TAVILY_API_KEY'):
            raise RuntimeError('Document workflow acceptance requires explicit TEST_TAVILY_API_KEY')
        selected['TEST_TAVILY_API_KEY'] = raw['TEST_TAVILY_API_KEY']
    app=AgentRuntime(runtime.directory,runtime.client,runtime.run_id)
    app.api_style='responses';app.scenario=scenario;app.real_e2b=args.real_e2b;app.real_model=args.real_model;app.sandbox_environment=selected
    app.mysql_runs = getattr(args, 'runs', 3)
    app.workflow_cases = getattr(args, 'workflow_case', None)
    completed=False
    cleanup={'verified':not args.real_e2b,'forced':0}
    try:
        app.exercise_agent(False,not args.skip_browser)
        completed=True
    finally:
        try:
            # Stop only this runtime's children while the owned database still exists for operation inventory.
            import signal
            for child in reversed(app.processes):
                if child.poll() is None:
                    try:
                        os.killpg(child.pid,signal.SIGTERM);child.wait(timeout=10)
                    except subprocess.TimeoutExpired:
                        os.killpg(child.pid,signal.SIGKILL);child.wait(timeout=10)
                    except ProcessLookupError:pass
            if args.real_e2b:
                from scripts.acceptance.agent.sandbox import cleanup_remote
                cleanup=cleanup_remote(app,selected['TEST_E2B_API_KEY'])
        except Exception as failure:
            cleanup={'verified':False,'forced':0,'failureType':type(failure).__name__}
        finally:
            (app.directory/'remote-cleanup.json').write_text(json.dumps(cleanup)+'\n')
            closed = False
            try:
                app.close()
                closed = True
            finally:
                if scenario == 'mysql':
                    from scripts.acceptance.agent.mysql import finalize_report
                    finalize_report(app.directory, cleanup, execution_failed=not completed or not closed)
    if completed and (not cleanup['verified'] or cleanup['forced']):raise RuntimeError('Product remote cleanup was not independently verified; test cleanup cannot count as success')


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--client-root', type=Path, default=ROOT.parent)
    parser.add_argument('--database-only',action='store_true')
    parser.add_argument('--runtime-only',action='store_true')
    parser.add_argument('--test-class',choices=['ManagedAssetPersistenceTest','SandboxPersistenceTest','CodeArtifactPersistenceTest','AssetSafetyPersistenceTest','SandboxSafetyPersistenceTest'],default='ManagedAssetPersistenceTest')
    parser.add_argument('--schema-target')
    parser.add_argument('--real-e2b',action='store_true')
    parser.add_argument('--real-model',action='store_true')
    parser.add_argument('--skip-browser',action='store_true',help='Explicit provider-only rerun after the shared browser flow has passed')
    parser.add_argument('--env-file',type=Path)
    parser.add_argument('--scenario', choices=['sandbox', 'mysql', 'document-workflows'], default='sandbox')
    parser.add_argument('--workflow-case', action='append', choices=['note', 'link', 'mermaid', 'drawio', 'chat'])
    parser.add_argument('--runs', type=int, default=3)
    parser.add_argument('--model-supports-vision', action='store_true',
                        help='Explicitly declare verified image support for the owned MySQL test profile')
    args=parser.parse_args()
    from scripts.acceptance.agent.mysql import validate_mode
    validate_mode(args)
    if args.scenario == 'document-workflows' and (
            not args.real_model or not args.real_e2b or not args.model_supports_vision
            or args.skip_browser or not 1 <= args.runs <= 3 or not args.env_file):
        parser.error('document-workflows requires real model, vision, E2B, browser, explicit credentials and 1–3 runs')
    if args.real_e2b:
        from agent_config import read_agent_file
        values=read_agent_file(args.env_file) if args.env_file else {}
        validate_real_environment(values)
    run_id=secrets.token_hex(6)
    directory=ROOT/'.local/sandbox-tests'/run_id;directory.mkdir(parents=True,mode=0o700)
    runtime=ClientRuntime(directory,args.client_root.resolve(),run_id)
    try:
        if args.runtime_only:
            if not args.real_e2b: raise RuntimeError('runtime-only verification requires real-e2b')
            runtime_acceptance(runtime, args)
        elif args.database_only:
            database_acceptance(runtime,args.test_class,args.schema_target)
        else:
            full_acceptance(runtime,args)
        print('Sandbox acceptance passed. Evidence:',directory)
        return 0
    except Exception as failure:
        print('Sandbox acceptance failed:',type(failure).__name__,str(failure),'; evidence:',directory,file=sys.stderr)
        return 1
    finally:
        runtime.close()
        for path in directory.glob('*.env'):path.unlink()


if __name__=='__main__':raise SystemExit(main())
