import io
import json
import sys
from pathlib import Path
from types import SimpleNamespace
import unittest
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from test_agent import SyntheticModel, artifact_renderer_environment
from scripts.acceptance.agent.artifacts import model as artifact_model, template_instances

class SandboxObservationTest(unittest.TestCase):
    def test_observes_the_shared_template_without_other_template_or_legacy_instances(self):
        values = [
            {'sandboxID': 'own', 'templateID': 'shared-test', 'metadata': {'dontskb_role': 'agent-code-v1'}},
            {'sandboxID': 'other', 'templateID': 'other-template', 'metadata': {'dontskb_role': 'agent-code-v1'}},
            {'sandboxID': 'legacy', 'templateID': 'shared-test', 'metadata': {'dontskb_role': 'fixed-render-v1'}},
            {'sandboxID': 'unrelated', 'templateID': 'shared-test', 'metadata': {}},
            {'templateID': 'shared-test', 'metadata': {'dontskb_role': 'agent-code-v1'}},
        ]
        self.assertEqual(template_instances(values, 'shared-test'), {'own'})

class RendererEnvironmentTest(unittest.TestCase):
    def test_diagrams_use_the_same_explicit_remote_template_as_code(self):
        values=artifact_renderer_environment({'TEST_E2B_API_KEY':'test-only','TEST_E2B_TEMPLATE_ID':'shared-test'})
        self.assertEqual(values,{'TEST_E2B_API_KEY':'test-only','TEST_E2B_TEMPLATE_ID':'shared-test'})

    def test_real_renderer_requires_explicit_remote_configuration(self):
        for source in [{}, {'ARTIFACT_RENDERER_IMAGE':'sha256:retired'}, {'TEST_E2B_API_KEY':'test-only'}]:
            with self.assertRaises(RuntimeError):
                artifact_renderer_environment(source)
        values=artifact_renderer_environment({'TEST_E2B_API_KEY':'test-only', 'TEST_E2B_TEMPLATE_ID':'fixed-test', 'BACKEND_DATABASE_URL':'forbidden'})
        self.assertEqual(values, {'TEST_E2B_API_KEY':'test-only','TEST_E2B_TEMPLATE_ID':'fixed-test'})

class ArtifactBatchProtocolTest(unittest.TestCase):
    def test_batch_preserves_distinct_call_ids_and_every_argument_fragment(self):
        handler=SyntheticModel.__new__(SyntheticModel)
        handler.sequence=0
        handler.wfile=io.BytesIO()
        handler.send_response=lambda *args:None
        handler.send_header=lambda *args:None
        handler.end_headers=lambda:None
        expected=[('one','prepare_document_artifact',{'kind':'mermaid','source':'graph TD; 开始-->结束'}),('two','prepare_document_artifact',{'kind':'html','source':'<html><body>完整</body></html>'})]
        handler.emit(tools=expected)
        calls={}
        for line in handler.wfile.getvalue().decode().splitlines():
            if not line.startswith('data: ') or line=='data: [DONE]':continue
            event=json.loads(line[6:])
            if event['type']=='response.output_item.added':
                calls[event['output_index']]={'id':event['item']['call_id'],'arguments':''}
            if event['type']=='response.function_call_arguments.delta':
                calls[event['output_index']]['arguments']+=event['delta']
        self.assertEqual([calls[index]['id'] for index in sorted(calls)],['one','two'])
        self.assertEqual([json.loads(calls[index]['arguments']) for index in sorted(calls)],[item[2] for item in expected])

class ArtifactModelProtocolTest(unittest.TestCase):
    def handler(self):
        handler = SyntheticModel.__new__(SyntheticModel)
        handler.emit = lambda text=None, **values: text if text is not None else values
        handler.approval_receipt = lambda result, action: result['receipt']
        handler.server = SimpleNamespace(artifact_guard=lambda _phase: None)
        return handler

    def payload(self, results, goal=''):
        return {'messages': [
            {'role': 'user', 'content': goal},
            *[{'role': 'tool', 'tool_call_id': key, 'content': json.dumps(value)}
              for key, value in results.items()],
        ]}

    def test_v2_artifact_create_flow_uses_revise_and_opaque_references(self):
        handler = self.handler()
        kinds = ['mermaid', 'drawio', 'html']
        step1 = artifact_model(handler, self.payload({}))
        self.assertEqual([call[1] for call in step1['tools']], ['prepare_document_artifact'] * 3)
        results = {kind + '-bad': {'status': 'needs_correction', 'artifactRef': kind + '-ref-1'} for kind in kinds}

        step2 = artifact_model(handler, self.payload(results))
        for call_id, name, args in step2['tools']:
            kind = call_id.removesuffix('-fix')
            self.assertEqual(name, 'revise_document_artifact')
            self.assertEqual(args['artifactRef'], kind + '-ref-1')
            self.assertNotIn('kind', args)
            self.assertNotIn('artifactId', args)
            self.assertNotIn('expectedVersion', args)

        results.update({kind + '-fix': {'status': 'ready', 'kind': kind, 'artifactRef': kind + '-ref-2',
                                        'pages': [{}] * {'mermaid': 1, 'drawio': 2, 'html': 0}[kind]} for kind in kinds})
        step3 = artifact_model(handler, self.payload(results))
        for call_id, name, args in step3['tools']:
            kind = call_id.removesuffix('-inspect')
            self.assertEqual(name, 'inspect_document_artifact')
            self.assertEqual(args, {'artifactRef': kind + '-ref-2'})

        results.update({kind + '-inspect': {} for kind in kinds})
        step4 = artifact_model(handler, self.payload(results))
        self.assertEqual(step4['tool'][1], 'prepare_document_create')
        nodes = step4['tool'][2]['body']['content'][1:]
        self.assertEqual(nodes, [{'type': 'artifact', 'artifactRef': kind + '-ref-2'} for kind in kinds])

        results['artifact-document'] = {'status': 'ready', 'candidateRef': 'cand-ref-1'}
        step5 = artifact_model(handler, self.payload(results))
        self.assertEqual(step5['tool'], ('artifact-document-inspect', 'inspect_document_candidate',
                                         {'candidateRef': 'cand-ref-1', 'view': 'native'}))

        results['artifact-document-inspect'] = {}
        step6 = artifact_model(handler, self.payload(results))
        self.assertEqual(step6['tool'], ('artifact-ask', 'apply_document_candidate',
                                         {'candidateRef': 'cand-ref-1'}))

    def test_v2_artifact_replacement_uses_artifact_ref_and_candidate_ref(self):
        handler = self.handler()
        doc_id = '00000000-0000-4000-8000-000000000001'
        goal = 'ARTIFACT_REPLACE:' + doc_id
        kinds = ['mermaid', 'drawio', 'html']
        results = {'replace-read': {'revision': 4, 'node': {'content': [{}] + [
            {'attrs': {'blockId': 'blk-' + kind}} for kind in kinds]}}}
        results.update({kind + '-source': {'sourceMaterialId': kind, 'complete': True} for kind in kinds})
        results.update({kind + '-replacement': {'artifactRef': kind + '-new-ref'} for kind in kinds})

        edit_step = artifact_model(handler, self.payload(results, goal))
        self.assertEqual(edit_step['tool'][1], 'prepare_document_edit')
        self.assertEqual(edit_step['tool'][2]['operations'], [
            {'type': 'replace_artifact', 'blockId': 'blk-' + kind, 'artifactRef': kind + '-new-ref'}
            for kind in kinds])

        results['replacement-edit'] = {'status': 'ready', 'candidateRef': 'edit-cand-ref'}
        inspect_step = artifact_model(handler, self.payload(results, goal))
        self.assertEqual(inspect_step['tool'], ('replacement-inspect', 'inspect_document_candidate',
                                                {'candidateRef': 'edit-cand-ref', 'view': 'native'}))

        results['replacement-inspect'] = {}
        ask_step = artifact_model(handler, self.payload(results, goal))
        self.assertEqual(ask_step['tool'], ('replacement-ask', 'apply_document_candidate',
                                            {'candidateRef': 'edit-cand-ref'}))
