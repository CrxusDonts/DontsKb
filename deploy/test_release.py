import fcntl
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import time
import unittest

SCRIPT = Path(__file__).resolve().parent / 'release.py'
PRODUCT = SCRIPT.parents[1]
SHA = '1' * 40
REMOTE = 'git@github.com:CrxusDonts/DontsKb.git'


class ServerReleaseTest(unittest.TestCase):
    def setUp(self):
        self.assertTrue(SCRIPT.is_file())
        self.temporary = tempfile.TemporaryDirectory()
        self.addCleanup(self.temporary.cleanup)
        self.root = Path(self.temporary.name).resolve() / 'deployment'
        self.root.mkdir()
        shared = self.root / 'shared'
        shared.mkdir()
        (shared / 'repository_key').write_text('test-only-key')
        (shared / 'repository_key').chmod(0o600)
        (shared / 'repository_known_hosts').write_text('test-only-host')
        (shared / 'backend.env').write_text('BACKEND_DATABASE_URL=owned-test\n')
        (self.root / 'backend.deployed-sha').write_text('2' * 40)
        self.tools = self.root / 'tools'
        self.tools.mkdir()
        fake = '''#!/usr/bin/env python3
import json,os,sys
from pathlib import Path
args=sys.argv[1:]
with open(os.environ['COMMANDS'],'a') as stream:stream.write(json.dumps([Path(sys.argv[0]).name,*args])+'\\n')
if Path(sys.argv[0]).name=='git':
    if 'init' in args:
        (Path(args[-1])/'.git').mkdir()
    if 'get-url' in args:print(os.environ.get('REMOTE','git@github.com:CrxusDonts/DontsKb.git'))
    if 'status' in args:print(os.environ.get('DIRTY',''),end='')
    if 'rev-parse' in args:print(os.environ.get('FETCH_SHA',os.environ['EXPECTED_SHA']))
    if 'fetch' in args:
        fail_times=int(os.environ.get('FAIL_FETCH_TIMES','0'))
        if fail_times>0:
            counter=Path(os.environ['COMMANDS']).with_name('fetch-attempts.txt')
            attempts=int(counter.read_text()) if counter.exists() else 0
            attempts+=1
            counter.write_text(str(attempts))
            if attempts<=fail_times:sys.exit(128)
        if os.environ.get('FAIL_FETCH'):sys.exit(23)
    if 'checkout' in args:
        import shutil
        source=Path(args[args.index('-C')+1])
        product=Path(os.environ['PRODUCT'])
        for directory in ['deploy','backend/deploy']:
            destination=source/directory
            destination.mkdir(parents=True,exist_ok=True)
            for filename in ['activate.py','compose.yaml']:
                shutil.copyfile(product/directory/filename,destination/filename)
if Path(sys.argv[0]).name=='docker':
    if args[:2]==['image','inspect']:print(os.environ['EXPECTED_SHA'])
    if args[0]=='build' and os.environ.get('SLOW_BUILD'):
        import time
        time.sleep(0.3)
    if args[0]=='build' and os.environ.get('FAIL_BUILD'):sys.exit(24)
    if 'up' in args and os.environ.get('FAIL_HEALTH'):sys.exit(25)
'''
        for tool in ['git', 'docker']:
            path = self.tools / tool
            path.write_text(fake)
            path.chmod(0o755)
        self.env = {**os.environ, 'PATH': str(self.tools) + ':' + os.environ['PATH'],
                    'COMMANDS': str(self.root / 'commands.jsonl'), 'EXPECTED_SHA': SHA,
                    'PRODUCT': str(PRODUCT)}

    def release(self, component='backend', sha=SHA):
        return subprocess.run([sys.executable, str(SCRIPT), str(self.root), component, sha],
                              env=self.env, capture_output=True, text=True, timeout=10)

    def commands(self):
        path = self.root / 'commands.jsonl'
        return [json.loads(line) for line in path.read_text().splitlines()] if path.exists() else []

    def prepare_checkout(self):
        source = self.root / 'source'
        (source / '.git').mkdir(parents=True)
        (source / '.git/dontskb-managed-source').write_text(REMOTE + '\n')
        return source

    def test_exact_commit_is_fetched_built_and_activated_under_one_lock(self):
        result = self.release()
        self.assertEqual(0, result.returncode, result.stderr)
        commands = self.commands()
        fetch = next(command for command in commands if 'fetch' in command)
        self.assertEqual(['fetch', '--depth=1', '--no-tags', 'origin', SHA], fetch[-5:])
        build = next(command for command in commands if command[:2] == ['docker', 'build'])
        self.assertIn('backend/deploy/Dockerfile', build)
        self.assertEqual(str(self.root / 'source'), build[-1])
        self.assertIn('dontskb-backend:' + SHA, build)
        self.assertIn('org.opencontainers.image.revision=' + SHA, build)
        self.assertIn('io.dontskb.component=backend', build)
        self.assertEqual(SHA, (self.root / 'backend.deployed-sha').read_text().strip())
        self.assertFalse(any('load' in command or 'save' in command for command in commands))
        release = self.root / 'releases/backend' / SHA
        self.assertEqual({'compose.yaml', 'activate.py'}, {line.split('  ')[1] for line in (release / 'SHA256SUMS').read_text().splitlines()})

    def test_web_build_is_independent(self):
        result = self.release('web')
        self.assertEqual(0, result.returncode, result.stderr)
        build = next(command for command in self.commands() if command[:2] == ['docker', 'build'])
        self.assertIn('apps/web/Dockerfile', build)
        self.assertIn('dontskb-web:' + SHA, build)
        self.assertEqual(SHA, (self.root / 'web.deployed-sha').read_text().strip())

    def test_existing_unknown_checkout_is_rejected_before_git_or_docker(self):
        (self.root / 'source').mkdir()
        sentinel = self.root / 'source/user-data'
        sentinel.write_text('preserve')
        self.assertNotEqual(0, self.release().returncode)
        self.assertEqual([], self.commands())
        self.assertEqual('preserve', sentinel.read_text())

    def test_dirty_checkout_is_rejected_before_fetch_and_build(self):
        self.prepare_checkout()
        self.env['DIRTY'] = ' M tracked-file\n'
        self.assertNotEqual(0, self.release().returncode)
        self.assertFalse(any('fetch' in command or 'build' in command for command in self.commands()))

    def test_wrong_origin_is_rejected(self):
        self.prepare_checkout()
        self.env['REMOTE'] = 'git@github.com:unknown/other.git'
        self.assertNotEqual(0, self.release().returncode)
        self.assertFalse(any('fetch' in command for command in self.commands()))

    def test_wrong_fetched_revision_is_rejected_before_build(self):
        self.env['FETCH_SHA'] = '3' * 40
        self.assertNotEqual(0, self.release().returncode)
        self.assertFalse(any('build' in command for command in self.commands()))

    def test_build_failure_does_not_activate_or_record_success(self):
        self.env['FAIL_BUILD'] = '1'
        self.assertNotEqual(0, self.release().returncode)
        self.assertFalse(any('up' in command for command in self.commands()))
        self.assertEqual('2' * 40, (self.root / 'backend.deployed-sha').read_text())

    def test_health_failure_does_not_record_success_or_roll_back(self):
        self.env['FAIL_HEALTH'] = '1'
        self.assertNotEqual(0, self.release().returncode)
        self.assertEqual('2' * 40, (self.root / 'backend.deployed-sha').read_text())
        self.assertEqual(1, sum('up' in command for command in self.commands()))

    def test_shared_repository_key_permissions_are_required(self):
        (self.root / 'shared/repository_key').chmod(0o644)
        self.assertNotEqual(0, self.release().returncode)
        self.assertEqual([], self.commands())

    def test_invalid_component_or_sha_does_not_reach_git(self):
        for component, sha in [('other', SHA), ('web', '../escape')]:
            self.assertNotEqual(0, self.release(component, sha).returncode)
        self.assertEqual([], self.commands())

    def test_external_deployment_lock_blocks_checkout_and_build(self):
        with (self.root / '.deploy.lock').open('a') as lock:
            fcntl.flock(lock, fcntl.LOCK_EX)
            child = subprocess.Popen([sys.executable, str(SCRIPT), str(self.root), 'backend', SHA],
                                     env=self.env, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
            try:
                with self.assertRaises(subprocess.TimeoutExpired):
                    child.communicate(timeout=0.2)
                self.assertEqual([], self.commands())
            finally:
                fcntl.flock(lock, fcntl.LOCK_UN)
                output, errors = child.communicate(timeout=10)
            self.assertEqual(0, child.returncode, errors)

    def test_components_hold_one_lock_through_activation(self):
        self.env['SLOW_BUILD'] = '1'
        children = []
        try:
            first = subprocess.Popen([sys.executable, str(SCRIPT), str(self.root), 'backend', SHA],
                                     env=self.env, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
            children.append(first)
            deadline = time.monotonic() + 5
            while not any(command[:2] == ['docker', 'build'] for command in self.commands()):
                if time.monotonic() > deadline:
                    self.fail('First component never reached its build')
                time.sleep(0.01)
            second = subprocess.Popen([sys.executable, str(SCRIPT), str(self.root), 'web', SHA],
                                      env=self.env, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
            children.append(second)
            for child in children:
                output, errors = child.communicate(timeout=10)
                self.assertEqual(0, child.returncode, errors)
            commands = self.commands()
            builds = [i for i, command in enumerate(commands) if command[:2] == ['docker', 'build']]
            activations = [i for i, command in enumerate(commands) if 'up' in command]
            self.assertLess(builds[0], activations[0])
            self.assertLess(activations[0], builds[1])
        finally:
            for child in children:
                if child.poll() is None:
                    child.kill()
                    child.communicate()

    def test_release_parent_symlink_never_writes_outside_root(self):
        outside = self.root.parent / 'outside'
        outside.mkdir()
        (self.root / 'releases').symlink_to(outside, target_is_directory=True)
        self.assertNotEqual(0, self.release().returncode)
        self.assertEqual([], list(outside.iterdir()))

    def test_fetch_failure_does_not_build_or_activate(self):
        self.env['FAIL_FETCH'] = '1'
        self.assertNotEqual(0, self.release().returncode)
        self.assertFalse(any('build' in command or 'up' in command for command in self.commands()))

    def test_missing_repository_known_hosts_is_rejected_before_git(self):
        (self.root / 'shared/repository_known_hosts').unlink()
        self.assertNotEqual(0, self.release().returncode)
        self.assertEqual([], self.commands())

    def test_existing_checkout_records_head_ref_before_incremental_fetch(self):
        self.prepare_checkout()
        result = self.release()
        self.assertEqual(0, result.returncode, result.stderr)
        commands = self.commands()
        update_before = next(i for i, c in enumerate(commands) if 'update-ref' in c)
        fetch_index = next(i for i, c in enumerate(commands) if 'fetch' in c)
        self.assertLess(update_before, fetch_index)
        self.assertEqual(['update-ref', 'refs/remotes/origin/current', SHA], commands[update_before][-3:])

    def test_transient_fetch_failure_retries_and_succeeds(self):
        self.env['FAIL_FETCH_TIMES'] = '1'
        result = self.release()
        self.assertEqual(0, result.returncode, result.stderr)
        self.assertEqual(2, sum('fetch' in command for command in self.commands()))
