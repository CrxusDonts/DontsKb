"""Run the public functional scenarios against one immutable verified build."""
import hashlib
import json
import secrets
import traceback

SCENARIOS = ('delivery', 'queue', 'conversation', 'model-settings')


def exercise(args, factory, directory):
    if args.skip_jdbc or args.skip_browser:
        raise RuntimeError('experience requires database and browser acceptance; use a specific scenario for partial reruns')
    directory.mkdir(parents=True, exist_ok=True)
    source = None
    expected_hash = None
    reports = []
    for scenario in SCENARIOS:
        run_id = secrets.token_hex(6)
        child = directory / run_id
        child.mkdir(mode=0o700)
        runtime = factory(child, args.client_root.resolve(), run_id)
        runtime.scenario = scenario
        runtime.api_style = args.api_style
        runtime.skip_format_check = args.skip_format_check
        if source is not None:
            runtime.frozen_source = source
        record = {'scenario': scenario, 'runId': run_id, 'passed': False, 'jdbcExecuted': source is None}
        try:
            runtime.exercise_agent(source is None, True)
            frozen = runtime.directory / 'donts-backend.jar'
            digest = hashlib.sha256(frozen.read_bytes()).hexdigest()
            if expected_hash is None:
                source, expected_hash = frozen, digest
            if digest != expected_hash:
                raise RuntimeError('Experience scenarios used different builds')
            record.update(passed=True, jarSha256=digest)
        except Exception as failure:
            record['failureType'] = type(failure).__name__
            record['failureFrames'] = [f'{frame.name}:{frame.lineno}' for frame in traceback.extract_tb(failure.__traceback__)]
            raise RuntimeError('Experience ' + scenario + ' failed; evidence: ' + str(runtime.directory)) from None
        finally:
            reports.append(record)
            runtime.close()
            for path in runtime.directory.glob('*.env'):
                path.unlink()
            (directory / 'experience-report.json').write_text(json.dumps({
                'syntheticModel': True, 'realModelVerified': False, 'scenarios': reports,
                'passed': len(reports) == len(SCENARIOS) and all(record['passed'] for record in reports),
            }, indent=2))
