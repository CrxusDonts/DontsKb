import unittest
from unittest.mock import patch

from scripts import agent_performance_acceptance as runner


class PerformanceSafetyTest(unittest.TestCase):
    def test_rejects_nonisolated_database(self):
        for url in ('jdbc:postgresql://localhost:5432/daily',
                    'jdbc:postgresql://10.0.0.1:5432/agent_test_deadbeef',
                    'jdbc:postgresql://127.0.0.1:5432/agent_test_abc;DROP'):
            with self.assertRaises(ValueError):
                runner.validate_test_url(url)
        runner.validate_test_url('jdbc:postgresql://127.0.0.1:5432/agent_test_deadbeef')

    def test_fixed_controlled_workload(self):
        self.assertEqual(runner.WORKLOAD, {'tasks': 2, 'fragments_per_task': 2000,
                                           'fragment_bytes': 16, 'interval_ms': 5})

    def test_maven_wrapper_is_optional_and_configurable(self):
        self.assertEqual(runner.maven_command()[:1], ['./mvnw'])
        self.assertEqual(runner.maven_command('/tmp/test-lock.py')[1:3], ['/tmp/test-lock.py', './mvnw'])

    def test_metrics_include_only_the_marked_window(self):
        log = """LOG:  statement: SELECT 'STREAM_PERF_START'
LOG:  statement: BEGIN
LOG:  execute S_1: SELECT substring(t.partial_text from 1) FROM agent_tasks t
LOG:  statement: COMMIT
LOG:  process 1 still waiting for ShareLock on transaction 1
LOG:  statement: SELECT 'STREAM_PERF_END'
LOG:  statement: SELECT ignored
"""
        metrics = runner.database_metrics(log)
        self.assertEqual(metrics['postgres_logged_sql_statements'], 1)
        self.assertEqual(metrics['task_projection_statements'], 1)
        self.assertEqual(metrics['transaction_control_statements'], 2)
        self.assertEqual(metrics['commit_statements'], 1)
        self.assertEqual(metrics['lock_waits_over_50ms'], 1)

    def test_wal_measurement_is_present_and_valid(self):
        runner.validate_wal({'wal_start_lsn': '0/ABC', 'wal_end_lsn': '0/F00', 'wal_bytes': 1092})
        for metrics in ({}, {'wal_start_lsn': '0/ABC', 'wal_end_lsn': '0/F00', 'wal_bytes': -1},
                        {'wal_start_lsn': 'invalid', 'wal_end_lsn': '0/F00', 'wal_bytes': 1},
                        {'wal_start_lsn': '0/ABC', 'wal_end_lsn': '0/F00', 'wal_bytes': True}):
            with self.assertRaises(ValueError):
                runner.validate_wal(metrics)

    def test_batch_metrics_distinguish_appends_from_events(self):
        log = """LOG:  statement: SELECT 'STREAM_PERF_START'
LOG:  execute S_1: INSERT INTO agent_idempotency_operations(owner_id,scope,scope_key,operation_id,fingerprint,receipt) VALUES ($1,'stream_batch',$2,$3,$4,CAST($5 AS jsonb))
LOG:  execute S_2: INSERT INTO agent_events(event_id) VALUES ('event')
LOG:  statement: SELECT 'STREAM_PERF_END'
"""
        metrics = runner.database_metrics(log)
        self.assertEqual(metrics['stream_batch_insert_statements'], 1)
        self.assertEqual(metrics['event_insert_statements'], 1)

    @patch('scripts.agent_performance_acceptance.subprocess.run')
    def test_cleanup_only_owned_containers(self, run):
        runner.cleanup(['agent-perf-deadbeef-pg', 'agent-perf-deadbeef-redis'], 'deadbeef')
        self.assertEqual([c.args[0] for c in run.call_args_list], [
            ['docker', 'rm', '-f', 'agent-perf-deadbeef-pg'],
            ['docker', 'rm', '-f', 'agent-perf-deadbeef-redis']])
        with self.assertRaises(ValueError):
            runner.cleanup(['some-other-container'], 'deadbeef')
