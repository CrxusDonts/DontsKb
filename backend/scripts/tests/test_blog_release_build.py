import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


class BlogReleaseBuildTest(unittest.TestCase):
    def test_release_workflow_packages_explicit_client_assets_and_checks_manifest(self):
        workflow = (ROOT.parent / '.github/workflows/deploy-backend.yml').read_text()
        self.assertEqual(1, workflow.count('uses: actions/checkout@'))
        self.assertNotIn('BLOG_CLIENT_', workflow)
        self.assertNotIn('.blog-client', workflow)
        self.assertIn('working-directory: backend', workflow)
        self.assertIn('context: backend', workflow)
        self.assertIn('file: backend/deploy/Dockerfile', workflow)
        self.assertIn('corepack pnpm --filter @dontskb/blog build', workflow)
        self.assertIn('backend/**/pom.xml', workflow)
        self.assertIn('corepack pnpm install --frozen-lockfile', workflow)
        self.assertIn('BLOG_BUILD_OUTPUT=', workflow)
        self.assertIn('test -s "$BLOG_ASSETS/.vite/manifest.json"', workflow)
        self.assertIn('-Dblog.assets.directory="$BLOG_ASSETS"', workflow)
        self.assertIn('BOOT-INF/classes/static/blog-assets/.vite/manifest.json', workflow)
        self.assertLess(workflow.index('corepack pnpm install --frozen-lockfile'), workflow.index('Build the application without tests'))
        self.assertLess(workflow.index('BOOT-INF/classes/static/blog-assets/.vite/manifest.json'), workflow.index('Build the cached runtime image'))


if __name__ == '__main__':
    unittest.main()
