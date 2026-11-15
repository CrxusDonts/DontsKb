import importlib.util
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

SPEC = importlib.util.spec_from_file_location('maintenance', Path(__file__).resolve().parents[1] / 'ops' / 'maintenance.py')
OPS = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(OPS)

class MaintenanceTest(unittest.TestCase):
    def test_requires_explicit_connections_and_never_uses_daily_defaults(self):
        with self.assertRaises(RuntimeError):
            OPS.configuration({})

    def test_password_is_only_in_child_environment_not_pg_or_java_arguments(self):
        env = {'BACKEND_DATABASE_URL':'jdbc:postgresql://127.0.0.1:1234/private_db','BACKEND_DATABASE_USER':'owner','BACKEND_DATABASE_PASSWORD':'private-db-password','BACKEND_ASSET_ENDPOINT':'http://127.0.0.1:5678','BACKEND_ASSET_BUCKET':'test-bucket','BACKEND_ASSET_REGION':'us-east-1','BACKEND_ASSET_ACCESS_KEY':'private-access','BACKEND_ASSET_SECRET_KEY':'private-s3-secret','JAVA_TOOL_OPTIONS':'-Dmalicious=true','PGSERVICE':'daily-service'}
        config = OPS.configuration(env)
        child = OPS.child_environment(config, env)
        self.assertEqual(child['PGPASSWORD'], 'private-db-password')
        self.assertNotIn('JAVA_TOOL_OPTIONS', child)
        self.assertNotIn('PGSERVICE', child)
        command = OPS.pg_command('pg_restore', config, Path('/owned/postgresql/bin'))
        self.assertNotIn('private-db-password', ' '.join(command))
        self.assertNotIn('--clean', command)
        self.assertNotIn('--create', command)
        self.assertIn('--single-transaction', command)

    def test_does_not_start_maintenance_without_stopped_writers_assertion(self):
        with tempfile.TemporaryDirectory() as directory, patch.object(OPS, 'execute') as execute:
            with self.assertRaises(RuntimeError):
                OPS.perform('backup', Path(directory) / 'backup', Path('app.jar'), {}, False, None)
            execute.assert_not_called()

    def test_rejects_credentials_in_database_uri_instead_of_echoing_or_passing_them(self):
        with self.assertRaisesRegex(RuntimeError, '^invalid_database_configuration$'):
            OPS.configuration({'BACKEND_DATABASE_URL':'jdbc:postgresql://user:private-password@localhost/test'})

    def test_corrupt_restore_stops_before_target_check_or_pg_restore(self):
        env = {'BACKEND_DATABASE_URL':'jdbc:postgresql://127.0.0.1:1234/private_db','BACKEND_DATABASE_USER':'owner','BACKEND_DATABASE_PASSWORD':'private-db-password','BACKEND_ASSET_ENDPOINT':'http://127.0.0.1:5678','BACKEND_ASSET_BUCKET':'test-bucket','BACKEND_ASSET_REGION':'us-east-1','BACKEND_ASSET_ACCESS_KEY':'private-access','BACKEND_ASSET_SECRET_KEY':'private-s3-secret'}
        with tempfile.TemporaryDirectory() as temporary:
            directory = Path(temporary)
            jar = directory / 'app.jar'
            jar.write_bytes(b'test-placeholder')
            with patch.object(OPS, 'execute', side_effect=RuntimeError('archive_integrity')) as execute:
                with self.assertRaisesRegex(RuntimeError, 'archive_integrity'):
                    OPS.perform('restore', directory, jar, env, True, Path('/owned/postgresql/bin'))
                self.assertEqual(execute.call_count, 1)
                self.assertEqual(execute.call_args.args[0][-2], 'verify')

    def test_failed_dump_never_publishes_manifest_or_starts_object_transfer(self):
        env = {'BACKEND_DATABASE_URL':'jdbc:postgresql://127.0.0.1:1234/private_db','BACKEND_DATABASE_USER':'owner','BACKEND_DATABASE_PASSWORD':'private-db-password','BACKEND_ASSET_ENDPOINT':'http://127.0.0.1:5678','BACKEND_ASSET_BUCKET':'test-bucket','BACKEND_ASSET_REGION':'us-east-1','BACKEND_ASSET_ACCESS_KEY':'private-access','BACKEND_ASSET_SECRET_KEY':'private-s3-secret'}
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            jar = root / 'app.jar'
            jar.write_bytes(b'test-placeholder')
            backup = root / 'backup'
            with patch.object(OPS, 'execute', side_effect=[None, RuntimeError('dump_failed')]) as execute:
                with self.assertRaisesRegex(RuntimeError, 'dump_failed'):
                    OPS.perform('backup', backup, jar, env, True, Path('/owned/postgresql/bin'))
                self.assertEqual(execute.call_count, 2)
                self.assertFalse((backup / 'manifest.sha256').exists())
                self.assertEqual(execute.call_args_list[0].args[0][-2], 'check-source')

if __name__ == '__main__':
    unittest.main()
