import json
import unittest
import urllib.request
from unittest.mock import Mock
from scripts.acceptance.agent import history

class HistoryProtocolTest(unittest.TestCase):
    def test_backend_fault_control_only_invokes_explicit_owned_process_callbacks(self):
        stop, start = Mock(), Mock()
        with history.backend_control(stop, start) as origin:
            for action in ['stop', 'start']:
                with urllib.request.urlopen(urllib.request.Request(origin + '/' + action, method='POST')) as response:
                    self.assertEqual(response.status, 204)
            stop.assert_called_once_with()
            start.assert_called_once_with()

    def test_routes_workset_goals_and_requires_frozen_rejected_fact(self):
        self.assertTrue(history.accepts('WORKSET_FIRST:123'))
        self.assertTrue(history.accepts('WORKSET_FOLLOWUP 精简刚才那篇'))
        self.assertFalse(history.accepts('普通目标'))
        handler = Mock()
        handler.emit.side_effect = lambda *args, **kwargs: (args, kwargs)
        payload = {'messages': [
            {'role': 'user', 'content': '以下是本会话冻结的业务事实数据：' + json.dumps({
                'contextKind': 'working_set',
                'data': [
                    {'handle': 'd1', 'ref': {'refType': 'document', 'documentId': 'doc-1', 'revision': 7}, 'title': '工作集真实文章', 'goalRevision': 1},
                    {'handle': 'p2', 'ref': {'refType': 'proposal', 'proposalId': 'proposal-1', 'proposalKind': 'document_edit', 'targetId': 'doc-1'}, 'title': '删除第三段', 'status': 'rejected', 'goalRevision': 1}],
            }, ensure_ascii=False)},
            {'role': 'user', 'content': 'WORKSET_FOLLOWUP 精简刚才那篇'}]}
        def record(call, data):
            payload['messages'].append({'role': 'tool', 'tool_call_id': call, 'content': json.dumps({'data': data})})
        self.assertEqual(history.model(handler, payload)[1]['tool'][1], 'search_references')
        record('follow-find', [{'handle': 'd1', 'refType': 'document', 'title': '工作集真实文章', 'versionLabel': 'r7'}])
        self.assertEqual(history.model(handler, payload)[1]['tool'][2], {'handle': 'd1', 'limit': 2})
        record('follow-open', {'content': '第一', 'offset': 0, 'hasMore': True, 'nextOffset': 2})
        self.assertEqual(history.model(handler, payload)[1]['tool'][2], {'handle': 'd1', 'offset': 2})
        record('follow-next', {'content': '段、第三段', 'offset': 2, 'hasMore': False})
        _, arguments = history.model(handler, payload)
        self.assertEqual(arguments['tool'][1:], ('read_document_blocks', {'documentId': 'doc-1', 'view': 'native'}))
        payload['messages'].append({'role': 'tool', 'tool_call_id': 'workset-follow-read',
                                    'content': json.dumps({'documentId': 'doc-1', 'revision': 7})})
        with self.assertRaisesRegex(AssertionError, 'newer server revision'):
            history.model(handler, payload)
        payload['messages'][-1]['content'] = json.dumps({'documentId': 'doc-1', 'revision': 8})
        args, _ = history.model(handler, payload)
        self.assertIn('重新读取', args[0])
        bad_payload = {'messages': [
            {'role': 'user', 'content': '以下是本会话冻结的业务事实数据：' + json.dumps({
                'contextKind': 'materials', 'data': []}, ensure_ascii=False)},
            {'role': 'user', 'content': 'WORKSET_FOLLOWUP 精简刚才那篇'}]}
        with self.assertRaises(AssertionError):
            history.model(handler, bad_payload)

if __name__ == '__main__': unittest.main()
