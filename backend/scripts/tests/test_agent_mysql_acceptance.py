import importlib.util
from pathlib import Path
import unittest
import json
import tempfile
from types import SimpleNamespace


class MysqlAcceptanceTest(unittest.TestCase):
    def module(self):
        path = Path(__file__).resolve().parents[1] / 'acceptance/agent/mysql.py'
        spec = importlib.util.spec_from_file_location('scripts.acceptance.agent.mysql', path)
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        return module

    def test_real_environment_cannot_fall_back_or_inherit_daily_database(self):
        module = self.module()
        with self.assertRaises(RuntimeError):
            module.real_environment({}, 3)
        private = {name: 'private-test-value' for name in module.REQUIRED}
        selected = module.real_environment({**private, 'BACKEND_DATABASE_URL': 'daily'}, 3)
        self.assertNotIn('BACKEND_DATABASE_URL', selected)
        self.assertEqual(set(selected), set(module.REQUIRED))
        for runs in (0, 4):
            with self.assertRaises(RuntimeError):
                module.real_environment(private, runs)

    def test_only_receipted_exact_document_with_mermaid_is_a_success(self):
        module = self.module()
        content = {'schemaVersion': 4, 'editor': {'type': 'doc', 'content': [
            {'type': 'codeBlock', 'attrs': {'language': 'mermaid'},
             'content': [{'type': 'text', 'text': 'flowchart TB\n A-->B'}]}]}}
        proposal = {'id': 'p', 'kind': 'document_create', 'status': 'applied',
                    'afterContent': content, 'receipt': {'targetId': 'd', 'action': 'document_create', 'resultHash': 'sha'}}
        task = {'status': 'completed', 'proposals': [proposal]}
        self.assertEqual(module.validate_completed(task, {'id': 'd', 'content': content}), 'd')
        for mutation in ({**task, 'status': 'blocked'}, {**task, 'proposals': [{**proposal, 'receipt': None}]}):
            with self.assertRaises(AssertionError):
                module.validate_completed(mutation, {'id': 'd', 'content': content})
        with self.assertRaises(AssertionError):
            module.validate_completed(task, {'id': 'd', 'content': {'schemaVersion': 4}})

    def test_final_answer_must_follow_approval_and_confirm_saved_document(self):
        module = self.module()
        before = {'messageHistory': {'items': [{'id': 'old', 'text': '尚未保存，等待确认'}]}}
        def completed(answer, items):
            return {'answer': answer, 'messageHistory': {'items': items}}
        for success in ('新文章已按正式回执创建并持久化，因此没有停留在等待确认的状态。',
                        '文章已经生成并保存，不需要再单独确认一次。'):
            with self.subTest(success=success):
                module.validate_final_answer(before, completed(success, [
                    {'id': 'old', 'text': '尚未保存，等待确认'}, {'id': 'new', 'text': success}]))
        for answer, items in [
            ('文章已经生成并保存，不需要再单独确认一次，但仍需确认保存。', [{'id': 'new', 'text': '文章已经生成并保存，不需要再单独确认一次，但仍需确认保存。'}]),
            ('文章已保存，不再等待确认，但仍未保存。', [{'id': 'new', 'text': '文章已保存，不再等待确认，但仍未保存。'}]),
            ('文章已经生成但尚未正式保存，请确认。', [{'id': 'new', 'text': '文章已经生成但尚未正式保存，请确认。'}]),
            ('文章尚未保存，请确认。', [{'id': 'new', 'text': '文章尚未保存，请确认。'}]),
            ('已保存，但尚未保存，请确认。', [{'id': 'new', 'text': '已保存，但尚未保存，请确认。'}]),
            ('文章已保存。', [{'id': 'old', 'text': '文章已保存。'}]),
            ('文章已保存。', [{'id': 'new', 'text': '请确认。'}]),
            ('', [{'id': 'new', 'text': ''}]),
        ]:
            with self.subTest(answer=answer), self.assertRaises(AssertionError):
                module.validate_final_answer(before, completed(answer, items))

    def test_confirmation_negation_does_not_hide_a_later_pending_clause(self):
        module = self.module()
        before = {'messageHistory': {'items': [{'id': 'old', 'text': '准备完成，等待确认'}]}}
        def completed(answer):
            return {'answer': answer, 'messageHistory': {'items': [{'id': 'new', 'text': answer}]}}
        for answer in ('文章已保存，不再需要确认。',
                       '文章已保存，无需等待确认。',
                       '文章已保存，无需再次确认。'):
            with self.subTest(success=answer):
                module.validate_final_answer(before, completed(answer))
        for answer in ('文章已保存，仍需确认保存。',
                       '文章已保存，仍然需确认保存。',
                       '文章已保存，不再需要确认，但仍需确认保存。',
                       '文章已保存，无需等待确认；仍需确认保存。',
                       '文章已保存，不需要再单独确认一次。另一个结果尚未正式保存。'):
            with self.subTest(contradiction=answer), self.assertRaises(AssertionError):
                module.validate_final_answer(before, completed(answer))

    def test_failure_records_do_not_become_success_or_leak_secrets(self):
        module = self.module()
        task = {'id': 't', 'status': 'blocked', 'blocker': 'model_execution_failed',
                'deliveries': [{'deliveryId': 'd1', 'status': 'incomplete'}],
                'modelRequests': 3, 'toolCalls': 8, 'privateKey': 'never-report'}
        report = module.task_summary(task)
        self.assertEqual(report['status'], 'blocked')
        self.assertEqual(report['deliveries'], [{'deliveryId': 'd1', 'status': 'incomplete'}])
        self.assertNotIn('outcome', report)
        self.assertNotIn('privateKey', report)
        self.assertNotIn('never-report', str(report))

    def test_mysql_entrypoint_requires_real_services_and_browser(self):
        module = self.module()
        valid = dict(scenario='mysql', real_e2b=True, real_model=True, skip_browser=False,
                     database_only=False, runtime_only=False, runs=3, model_supports_vision=True)
        module.validate_mode(SimpleNamespace(**valid))
        for patch in ({'real_e2b': False}, {'real_model': False}, {'skip_browser': True},
                      {'database_only': True}, {'runtime_only': True}, {'runs': 0}, {'model_supports_vision': False}):
            with self.assertRaises(RuntimeError):
                module.validate_mode(SimpleNamespace(**{**valid, **patch}))

    def test_business_success_cannot_claim_final_success_before_remote_cleanup(self):
        module = self.module()
        with tempfile.TemporaryDirectory() as tmp:
            directory = Path(tmp)
            for cleanup, failed, expected in (({'verified': False, 'forced': 0}, False, False),
                    ({'verified': True, 'forced': 1}, False, False),
                    ({'verified': True, 'forced': 0}, True, False),
                    ({'verified': True, 'forced': 0}, False, True)):
                path = directory / 'mysql-report.json'
                path.write_text(json.dumps({'businessRunsVerified': True, 'allRunsVerified': True}))
                module.finalize_report(directory, cleanup, execution_failed=failed)
                self.assertEqual(json.loads(path.read_text())['allRunsVerified'], expected)

    def test_browser_failure_preserves_post_confirmation_snapshot_and_receipt(self):
        module = self.module()
        from unittest.mock import Mock
        with tempfile.TemporaryDirectory() as tmp:
            proposal = {'id': 'p', 'status': 'pending', 'kind': 'document_create', 'digest': 'd'}
            initial = {'id': 't', 'status': 'waiting_confirmation', 'proposals': [proposal]}
            applied = {**proposal, 'status': 'applied', 'receipt': {'targetId': 'doc'}}
            after = {'id': 't', 'status': 'blocked', 'proposals': [applied]}
            runtime = Mock(directory=Path(tmp))
            runtime.submit.return_value = initial
            runtime.snapshot.side_effect = [{'tasks': [initial]}, {'tasks': [after]}]
            runtime.call.side_effect = [
                {'id': 'profile', 'configurationVersionId': 'version', 'revision': 1}, {'revision': 1},
                {'id': 'c'}, [], {'proposal': proposal, 'artifacts': [{'kind': 'mermaid', 'status': 'ready', 'pages': [{}]}]},
                {'proposal': applied},
            ]
            configuration = {'TEST_MODEL_BASE_URL': 'https://example.invalid', 'TEST_MODEL_NAME': 'model', 'TEST_MODEL_API_KEY': 'private'}
            with self.assertRaises(RuntimeError):
                module.exercise(runtime, 'private-token', None, 1, Mock(side_effect=TimeoutError()), configuration)
            report = json.loads((Path(tmp) / 'mysql-report.json').read_text())
            self.assertFalse(report['businessRunsVerified'])
            self.assertEqual(report['runs'][0]['afterFailure']['status'], 'blocked')
            self.assertEqual(report['runs'][0]['afterFailureProposal']['receipt'], {'targetId': 'doc'})
            self.assertNotIn('private-token', str(report))
