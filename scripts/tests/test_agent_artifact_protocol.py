import io
import json
import sys
from pathlib import Path
import unittest
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from test_agent import SyntheticModel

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
