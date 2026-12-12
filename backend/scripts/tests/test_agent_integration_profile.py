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
        ordinary = next(profile for profile in root.findall('m:profiles/m:profile', ns)
                        if profile.findtext('m:id', namespaces=ns) == 'integration')
        excludes = {node.text for node in ordinary.findall('.//m:exclude', ns)}
        self.assertTrue({'**/AgentQueueSignalIT.java', '**/AgentStreamPerformanceIT.java'} <= excludes)

    def test_schema_baseline_acceptance_is_wired_for_local_runner(self):
        root = Path(__file__).resolve().parents[2]
        it_path = root / 'backend-app/src/test/java/com/donts/backend/integration/SchemaBaselineAcceptanceIT.java'
        self.assertTrue(it_path.is_file())
        script = (root / 'scripts/test_rich_content.py').read_text()
        self.assertIn('--test-class', script)
