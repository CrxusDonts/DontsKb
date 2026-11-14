import io
import json
import sys
from pathlib import Path
import unittest
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from test_agent import SyntheticModel, artifact_renderer_environment
from agent_artifact_acceptance import template_instances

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
        values=artifact_renderer_environment({'E2B_SANDBOX_API_KEY':'test-only','BACKEND_AGENT_SANDBOX_TEMPLATE_ID':'shared-test'})
        self.assertEqual(values,{'BACKEND_AGENT_SANDBOX_E2B_API_KEY':'test-only','BACKEND_AGENT_SANDBOX_TEMPLATE_ID':'shared-test'})

    def test_real_renderer_requires_explicit_remote_configuration(self):
        for source in [{}, {'ARTIFACT_RENDERER_IMAGE':'sha256:retired'}, {'E2B_SANDBOX_API_KEY':'test-only'}]:
            with self.assertRaises(RuntimeError):
                artifact_renderer_environment(source)
        values=artifact_renderer_environment({'E2B_SANDBOX_API_KEY':'test-only', 'BACKEND_AGENT_SANDBOX_TEMPLATE_ID':'fixed-test', 'BACKEND_DATABASE_URL':'forbidden'})
        self.assertEqual(values, {'BACKEND_AGENT_SANDBOX_E2B_API_KEY':'test-only','BACKEND_AGENT_SANDBOX_TEMPLATE_ID':'fixed-test'})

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
