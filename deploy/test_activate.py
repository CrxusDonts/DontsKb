import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest
import time

SCRIPT = Path(__file__).resolve().parent / 'activate.py'
SHA = '1' * 40
OLD = '2' * 40


class WebDeploymentTest(unittest.TestCase):
    def setUp(self):
        self.assertTrue(SCRIPT.exists(), 'Web deployment activation is not implemented')
        self.temporary = tempfile.TemporaryDirectory()
        self.addCleanup(self.temporary.cleanup)
        self.root = Path(self.temporary.name).resolve()
        self.release = self.root / 'releases/web' / SHA
        self.release.mkdir(parents=True)
        (self.root / 'shared').mkdir()
        (self.root / 'backend.deployed-sha').write_text(OLD + '\n')
        (self.root / 'shared/blog-static').mkdir()
        shutil.copyfile(SCRIPT, self.release / 'activate.py')
        (self.release / 'compose.yaml').write_text('services: {}\n')
        (self.release / 'SHA256SUMS').write_text(''.join(hashlib.sha256(p.read_bytes()).hexdigest() + '  ' + p.name + '\n' for p in [self.release / 'compose.yaml', self.release / 'activate.py']))
        tools = self.root / 'bin'
        tools.mkdir()
        docker = tools / 'docker'
        docker.write_text('''#!/usr/bin/env python3
import json,os,sys
from pathlib import Path
with open(os.environ['COMMANDS'],'a') as f:f.write(json.dumps(sys.argv[1:])+'\\n')
if sys.argv[1:3]==['image','inspect']:print(os.environ['EXPECTED_SHA'])
if 'config' in sys.argv and os.environ.get('FAIL_CONFIG')=='1':sys.exit(19)
if 'up' in sys.argv and os.environ.get('FAIL_NEW')=='1' and any('.candidate' in a for a in sys.argv):sys.exit(17)
''')
        docker.chmod(0o755)
        self.env = {**os.environ, 'PATH': str(tools) + ':' + os.environ['PATH'], 'COMMANDS': str(self.root / 'commands.jsonl'), 'EXPECTED_SHA': SHA}

    def activate(self, sha=SHA):
        return subprocess.run(['python3', str(self.release / 'activate.py'), str(self.root), sha], env=self.env, capture_output=True, text=True)

    def commands(self):
        p = self.root / 'commands.jsonl'
        return [json.loads(s) for s in p.read_text().splitlines()] if p.exists() else []

    def test_success_records_sha_only_after_healthy_activation(self):
        result = self.activate()
        self.assertEqual(0, result.returncode, result.stderr)
        self.assertEqual(SHA, (self.root / 'web.deployed-sha').read_text().strip())
        self.assertEqual(SHA, (self.release / '.managed-release').read_text().strip())
        self.assertIn('dontskb-web:' + SHA, (self.root / 'web.current.env').read_text())
        self.assertTrue(any('up' in c and '--wait' in c for c in self.commands()))
        self.assertFalse((self.root / 'shared/blog-client').exists())

    def test_corrupt_compose_never_reaches_docker(self):
        (self.release / 'compose.yaml').write_text('corrupt')
        self.assertNotEqual(0, self.activate().returncode)
        self.assertEqual([], self.commands())
        self.assertFalse((self.root / 'web.deployed-sha').exists())

    def test_missing_explicit_new_environment_never_reaches_docker(self):
        (self.root / 'backend.deployed-sha').unlink()
        self.assertNotEqual(0, self.activate().returncode)
        self.assertEqual([], self.commands())

    def test_failed_health_does_not_publish_success_or_attempt_automatic_rollback(self):
        (self.root / 'web.deployed-sha').write_text(OLD + '\n')
        previous = 'WEB_IMAGE=dontskb-web:' + OLD + '\n'
        (self.root / 'web.current.env').write_text(previous)
        old_dir = self.root / 'releases/web' / OLD
        old_dir.mkdir()
        (old_dir / 'compose.yaml').write_text('services: {}\n')
        old_client = self.root / 'shared/blog-client/releases' / OLD
        old_client.mkdir(parents=True)
        (self.root / 'shared/blog-client/current').symlink_to(old_client)
        self.env['FAIL_NEW'] = '1'
        self.assertNotEqual(0, self.activate().returncode)
        self.assertEqual(OLD, (self.root / 'web.deployed-sha').read_text().strip())
        self.assertEqual(previous, (self.root / 'web.current.env').read_text())
        self.assertEqual(old_client, (self.root / 'shared/blog-client/current').resolve())
        self.assertFalse(any(str(old_dir / 'compose.yaml') in c and 'up' in c for c in self.commands()))
        self.assertTrue(any('stop' in c for c in self.commands()))

    def test_cleanup_removes_all_historical_releases_and_preserves_shared_data(self):
        for digit in ['3', '4', '5', '6', '7']:
            revision = digit * 40
            directory = self.root / 'releases/web' / revision
            directory.mkdir()
            (directory / '.managed-release').write_text(revision)
            (directory / 'compose.yaml').write_text('services: {}\n')
            modified = time.time()
            os.utime(directory, (modified, modified))
            os.utime(directory / '.managed-release', (modified, modified))
        sentinel = self.root / 'shared/user-data'
        sentinel.write_text('preserve')
        self.assertEqual(0, self.activate().returncode)
        self.assertFalse((self.root / 'releases/web' / ('7' * 40)).exists())
        self.assertFalse((self.root / 'releases/web' / ('3' * 40)).exists())
        self.assertEqual('preserve', sentinel.read_text())
        self.assertTrue(any(c[:2] == ['image', 'rm'] for c in self.commands()))
        self.assertTrue(any(c == ['builder', 'prune', '-f', '--keep-storage=4GB'] for c in self.commands()))
        self.assertFalse(any('system' in c or '--volumes' in c for c in self.commands()))

    def test_invalid_compose_does_not_stop_the_current_component(self):
        self.env['FAIL_CONFIG'] = '1'
        self.assertNotEqual(0, self.activate().returncode)
        self.assertFalse(any('up' in c or 'stop' in c for c in self.commands()))
        self.assertFalse((self.root / 'web.deployed-sha').exists())

    def test_wrong_local_image_revision_never_activates(self):
        self.env['EXPECTED_SHA'] = OLD
        self.assertNotEqual(0, self.activate().returncode)
        self.assertFalse(any('up' in command for command in self.commands()))
        self.assertFalse((self.root / 'web.deployed-sha').exists())

    def test_local_image_activation_never_loads_archive(self):
        self.assertEqual(0, self.activate().returncode)
        self.assertFalse(any(command[0] in {'load', 'save'} for command in self.commands()))

    def test_unmanaged_release_directory_is_not_cleaned(self):
        unknown = self.root / 'releases/web' / OLD
        unknown.mkdir()
        sentinel = unknown / 'user-data'
        sentinel.write_text('preserve')
        self.assertEqual(0, self.activate().returncode)
        self.assertEqual('preserve', sentinel.read_text())

    def test_inherited_lock_must_be_the_same_root_lock(self):
        foreign = self.root / 'foreign-lock'
        with foreign.open('a') as lock:
            result = subprocess.run(['python3', str(self.release / 'activate.py'), str(self.root), SHA,
                                     '--lock-fd', str(lock.fileno())], env=self.env, capture_output=True,
                                    text=True, pass_fds=(lock.fileno(),), timeout=5)
        self.assertNotEqual(0, result.returncode)
        self.assertEqual([], self.commands())

    def test_incomplete_or_duplicate_manifest_never_reaches_docker(self):
        manifest = self.release / 'SHA256SUMS'
        original = manifest.read_text()
        for contents in [original.splitlines()[0] + '\n', original + original.splitlines()[0] + '\n']:
            manifest.write_text(contents)
            self.assertNotEqual(0, self.activate().returncode)
            self.assertEqual([], self.commands())

    def test_symlinked_release_file_never_reaches_docker(self):
        outside = self.root / 'outside-compose.yaml'
        outside.write_text((self.release / 'compose.yaml').read_text())
        (self.release / 'compose.yaml').unlink()
        (self.release / 'compose.yaml').symlink_to(outside)
        self.assertNotEqual(0, self.activate().returncode)
        self.assertEqual([], self.commands())

    def test_non_commit_revision_is_rejected_before_docker(self):
        self.assertNotEqual(0, self.activate('../other').returncode)
        self.assertEqual([], self.commands())


if __name__ == '__main__':
    unittest.main()
