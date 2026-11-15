import io
import json
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from test_agent import SyntheticModel


class AgentReasoningFixtureTest(unittest.TestCase):
    def test_fixture_modes_are_explicit_and_summary_only_is_not_silently_fixed(self):
        for mode in ('summary-only', 'encrypted'):
            handler = SyntheticModel.__new__(SyntheticModel)
            handler.sequence = 0
            handler.wfile = io.BytesIO()
            handler.reasoning_fixture = mode
            handler.response_event('response.reasoning_summary_text.delta', delta='summary', item_id='rs',
                                   output_index=0, summary_index=0)
            handler.response_terminal()
            events = [json.loads(line[6:]) for line in handler.wfile.getvalue().decode().splitlines()
                      if line.startswith('data: ')]
            output = events[-1]['response']['output']
            if mode == 'summary-only':
                self.assertEqual(output, [])
            else:
                self.assertEqual(output[0]['id'], 'rs')
                self.assertEqual(output[0]['type'], 'reasoning')
                self.assertTrue(output[0]['encrypted_content'])


if __name__ == '__main__':
    unittest.main()
