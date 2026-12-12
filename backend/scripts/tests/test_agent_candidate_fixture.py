import json
import sys
from pathlib import Path
import unittest
from types import SimpleNamespace

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import test_agent
from test_agent import SyntheticModel
from scripts.acceptance.agent.rich_content import model as rich_model
from scripts.acceptance.agent.artifacts import model as artifact_model, replacement as artifact_replacement
from scripts.acceptance.agent.semantics import model as semantic_model


class CandidateFixtureContractTest(unittest.TestCase):
    def test_budget_scenario_exhausts_the_frozen_limit_instead_of_the_legacy_constant(self):
        statements = []
        runtime = SimpleNamespace(sql=lambda pg, sql: statements.append(sql))
        task = {'id': 'test-task', 'executionPolicy': {'limits': {'toolCalls': 512}}}
        test_agent.exhaust_tool_budget(runtime, 'own-pg', task)
        self.assertEqual(statements, ["UPDATE agent_runs SET tool_calls=512 WHERE task_id='test-task'"])

    def handler(self):
        handler = SyntheticModel.__new__(SyntheticModel)
        handler.emit = lambda **values: values['tool']
        handler.server = SimpleNamespace(rich_guard=lambda phase: None, semantic_guard=lambda: None)
        return handler

    def payload(self, results, goal=''):
        return {'messages': [{'role': 'user', 'content': goal}, *[{'role': 'tool', 'tool_call_id': key, 'content': json.dumps(value)} for key, value in results.items()]]}

    def run_agent(self, candidate, inspected=None):
        handler = SyntheticModel.__new__(SyntheticModel)
        handler.emit = lambda **values: values['tool']
        goal = {'query': 'source', 'title': 'new', 'markdown': 'body'}
        results = {
            'agent-search': [{'title': 'source'}],
            'agent-create': candidate,
        }
        if inspected is not None:
            results['agent-inspect'] = inspected
        messages = [{'role': 'user', 'content': 'AGENT_CREATE:' + json.dumps(goal)}]
        messages.extend({'role': 'tool', 'tool_call_id': key, 'content': json.dumps(value)} for key, value in results.items())
        return handler.agent({'messages': messages})

    def test_v2_inspection_uses_only_server_issued_reference(self):
        call = self.run_agent({'status': 'ready', 'candidateRef': 'server-issued-reference'})
        self.assertEqual(call, ('agent-inspect', 'inspect_document_candidate', {'candidateRef': 'server-issued-reference', 'view': 'native'}))

    def test_v2_approval_uses_the_reference_and_checks_original_verified_content(self):
        content = {'schemaVersion': 4, 'editor': {'type': 'doc'}}
        candidate = {'status': 'ready', 'candidateRef': 'server-issued-reference', 'verification': {'complete': True, 'after': content}}
        inspected = {'content': content, 'candidate': {'digest': 'server-digest'}}
        self.assertEqual(self.run_agent(candidate, inspected), ('agent-approve', 'apply_document_candidate', {'candidateRef': 'server-issued-reference'}))

    def test_legacy_approval_preserves_all_original_identity_fields(self):
        candidate = {'status': 'ready', 'candidateId': 'legacy-id', 'candidateVersion': 2, 'digest': 'original-digest'}
        inspected = {'content': {'schemaVersion': 4}, 'candidate': {'digest': 'original-digest'}}
        self.assertEqual(self.run_agent(candidate, inspected)[2], {'candidateId': 'legacy-id', 'candidateVersion': 2, 'digest': 'original-digest'})

    def test_create_handler_accepts_receipt_envelope_by_original_call_id(self):
        handler = self.handler()
        handler.emit = lambda text=None, **values: text if text is not None else values['tool']
        content = {'schemaVersion': 4, 'editor': {'type': 'doc'}}
        candidate = {'status': 'ready', 'candidateRef': 'ref', 'verification': {'complete': True, 'after': content}}
        receipt = {'status': 'applied', 'receipt': {'action': 'document_create', 'targetId': 'doc', 'resultHash': 'hash'}}
        goal = 'AGENT_CREATE:' + json.dumps({'query': 'source', 'title': 'new', 'markdown': 'body'})
        results = {'agent-search': [{'title': 'source'}], 'agent-create': candidate,
                   'agent-inspect': {'content': content}, 'agent-approve': receipt}
        self.assertIn('正式回执', handler.agent(self.payload(results, goal)))
        with self.assertRaises(KeyError):
            handler.agent(self.payload({**results, 'agent-approve': receipt['receipt']}, goal))

    def semantic_read(self):
        # Mirror the paragraph, table and untouched paragraph seeded by semantics.exercise.
        nodes = [{'attrs': {'blockId': key}} for key in ('paragraph', 'table', 'untouched')]
        return {'revision': 1, 'node': {'content': nodes}}

    def test_semantic_and_artifact_approval_consume_current_receipt_envelope(self):
        handler = self.handler()
        handler.emit = lambda text=None, **values: text if text is not None else values.get('tool')
        document = '00000000-0000-4000-8000-000000000001'
        receipt = lambda action: {'status': 'applied', 'receipt': {'action': action, 'targetId': document, 'resultHash': 'hash'}}
        read = self.semantic_read()
        semantic = {'semantic-read': read, 'semantic-bad': {'issues': [{'code': 'TEXT_MATCH_MISMATCH'}], 'candidateRef': 'old'},
                    'semantic-fix': {'status': 'ready', 'candidateRef': 'new'},
                    'semantic-inspect': {'candidate': {'candidateVersion': 2}}, 'semantic-ask': receipt('document_edit')}
        self.assertIn('正式回执', semantic_model(handler, self.payload(semantic, 'SEMANTIC_CONTENT:' + document)))
        kinds = ['mermaid', 'drawio', 'html']
        artifact = {kind + '-bad': {'status': 'needs_correction', 'artifactRef': kind + '-ref-1'} for kind in kinds}
        artifact.update({kind + '-fix': {'status': 'ready', 'artifactRef': kind + '-ref-2', 'kind': kind,
                         'pages': [{}] * {'mermaid': 1, 'drawio': 2, 'html': 0}[kind]} for kind in kinds})
        artifact.update({kind + '-inspect': {} for kind in kinds})
        artifact.update({'artifact-document': {'status': 'ready', 'candidateRef': 'cand-ref-1'}, 'artifact-document-inspect': {},
                         'artifact-ask': receipt('document_create')})
        self.assertIn('正式回执', artifact_model(handler, self.payload(artifact)))
        for model, data, goal, key in [(semantic_model, semantic, 'SEMANTIC_CONTENT:' + document, 'semantic-ask'),
                                       (artifact_model, artifact, '', 'artifact-ask')]:
            with self.subTest(key=key), self.assertRaises((KeyError, AssertionError)):
                model(handler, self.payload({**data, key: data[key]['receipt']}, goal))

    def test_artifact_replacement_requires_original_receipt_and_target(self):
        handler = self.handler()
        handler.emit = lambda text=None, **values: text if text is not None else values.get('tool')
        document = '00000000-0000-4000-8000-000000000001'
        kinds = ['mermaid', 'drawio', 'html']
        results = {'replace-read': {'revision': 1, 'node': {'content': [{}] + [
            {'attrs': {'blockId': kind}} for kind in kinds]}}}
        results.update({kind + '-source': {'sourceMaterialId': kind, 'complete': True} for kind in kinds})
        results.update({kind + '-replacement': {'artifactRef': kind + '-rep-ref'} for kind in kinds})
        results.update({'replacement-edit': {'status': 'ready', 'candidateRef': 'rep-cand-ref'}, 'replacement-inspect': {},
                        'replacement-ask': {'status': 'applied', 'receipt': {
                            'action': 'document_edit', 'targetId': document, 'resultHash': 'hash'}}})
        self.assertIn('正式修改回执', artifact_replacement(handler, results, document))
        with self.assertRaises(AssertionError):
            artifact_replacement(handler, {**results, 'replacement-ask': {'status': 'applied', 'receipt': {
                'action': 'document_edit', 'targetId': 'other', 'resultHash': 'hash'}}}, document)

    def test_v2_rich_correction_revises_the_returned_reference(self):
        invalid = {'status': 'needs_correction', 'candidateRef': 'bad-ref', 'issues': [{'code': 'COLUMN_RATIOS_SUM_INVALID', 'path': '/body/content/2/attrs/ratios', 'expected': {'sum': 100}}]}
        call = rich_model(self.handler(), self.payload({'rich-bad': invalid}))
        self.assertEqual(call[1], 'revise_document_candidate')
        self.assertEqual(call[2]['candidateRef'], 'bad-ref')
        self.assertNotIn('candidateId', call[2])

    def test_v2_semantic_correction_keeps_the_candidate_reference(self):
        document = '00000000-0000-4000-8000-000000000001'
        read = self.semantic_read()
        invalid = {'status': 'needs_correction', 'candidateRef': 'bad-ref', 'issues': [{'code': 'TEXT_MATCH_MISMATCH'}]}
        call = semantic_model(self.handler(), self.payload({'semantic-read': read, 'semantic-bad': invalid}, 'SEMANTIC_CONTENT:' + document))
        self.assertEqual(call[1], 'revise_document_candidate')
        self.assertEqual(call[2]['candidateRef'], 'bad-ref')
        self.assertNotIn('documentId', call[2])

    def test_v2_mcp_action_sends_the_advertised_object_input(self):
        payload = self.payload({'action-catalog': [{'connectionId': 'connection', 'toolName': 'update_note'}]}, 'MCP_ACTION:resource')
        payload['tools'] = [{'function': {'name': 'prepare_connection_action', 'parameters': {'type': 'object', 'properties': {'args': {'type': 'object'}}}}}]
        call = self.handler().action(payload)
        # SyntheticMcp advertises exactly one text argument on /action-mcp.
        self.assertEqual(call, ('action-prepare', 'prepare_connection_action', {
            'connectionId': 'connection', 'tool': 'update_note', 'args': {'text': '合成服务的已批准新正文'}}))
        self.assertNotIn('argsJson', call[2])
