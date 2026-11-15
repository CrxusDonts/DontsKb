import unittest
import re
import xml.etree.ElementTree as ET
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


class MonorepoPathsTest(unittest.TestCase):
    def test_client_defaults_use_product_root(self):
        for name in ['workspace.py', 'test_client.py', 'test_blog.py', 'test_agent.py', 'test_agent_sandbox.py']:
            with self.subTest(script=name):
                source = (ROOT / 'scripts' / name).read_text()
                self.assertRegex(source, r"add_argument\('--client-root',\s*type=Path,\s*default=ROOT.parent\)")

    def test_nested_workflows_are_removed(self):
        self.assertFalse(list((ROOT / '.github/workflows').glob('*.yml')))

    def test_default_jar_assets_are_same_checkout_blog_output(self):
        vite = (ROOT / 'blog/frontend/vite.config.ts').read_text()
        output = re.search(r"outDir: process.env.BLOG_BUILD_OUTPUT \|\| '([^']+)'", vite)
        self.assertIsNotNone(output)
        pom = ET.parse(ROOT / 'backend-app/pom.xml').getroot()
        namespace = {'m': 'http://maven.apache.org/POM/4.0.0'}
        directory = pom.findtext('m:properties/m:blog.assets.directory', namespaces=namespace)
        self.assertEqual('${maven.multiModuleProjectDirectory}/blog/frontend/' + output.group(1), directory)
        self.assertNotIn('..', directory.split('/'))

    def test_verification_builds_blog_before_java_and_uses_backend_directory(self):
        workflow = (ROOT.parent / '.github/workflows/verify-backend.yml').read_text()
        self.assertEqual(1, workflow.count('uses: actions/checkout@'))
        self.assertIn('working-directory: backend', workflow)
        self.assertLess(workflow.index('corepack pnpm --filter @dontskb/blog build'), workflow.index('./mvnw -B -ntp verify -Pintegration'))
        self.assertIn('backend/**/pom.xml', workflow)

    def test_deployments_are_independent_and_never_run_tests(self):
        for component in ['web', 'backend']:
            workflow = (ROOT.parent / f'.github/workflows/deploy-{component}.yml').read_text()
            self.assertIn(f'group: production-{component}', workflow)
            self.assertIn('cancel-in-progress: false', workflow)
            self.assertNotIn('pnpm test', workflow)
            self.assertNotIn('pnpm verify', workflow)
            self.assertNotIn('unittest', workflow)
        backend = (ROOT.parent / '.github/workflows/deploy-backend.yml').read_text()
        self.assertIn('release.py', backend)
        self.assertNotIn('docker/build-push-action', backend)
        self.assertNotIn('upload-artifact', backend)
        self.assertNotIn('image.tar.gz', backend)
