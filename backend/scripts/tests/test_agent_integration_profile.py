"""The standard Agent acceptance must execute the new durable queue checks."""
import unittest
from pathlib import Path
import xml.etree.ElementTree as ET


class AgentIntegrationProfileTest(unittest.TestCase):
    def test_standard_profile_includes_queue_commit_and_replay_acceptance(self):
        root = ET.parse(Path(__file__).resolve().parents[2] / 'backend-app/pom.xml').getroot()
        ns = {'m': 'http://maven.apache.org/POM/4.0.0'}
        profile = next(profile for profile in root.findall('m:profiles/m:profile', ns)
                       if profile.findtext('m:id', namespaces=ns) == 'agent-integration')
        includes = {node.text for node in profile.findall('.//m:include', ns)}
        self.assertIn('**/AgentQueueSignalIT.java', includes)

    def test_schema_baseline_has_an_explicit_database_step_in_ci(self):
        root = Path(__file__).resolve().parents[2]
        workflow = (root.parent / '.github/workflows/verify-backend.yml').read_text()
        self.assertIn('python3 scripts/test_rich_content.py --test-class SchemaBaselineAcceptanceIT', workflow)
