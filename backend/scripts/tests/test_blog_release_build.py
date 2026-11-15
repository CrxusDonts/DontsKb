import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


class BlogReleaseBuildTest(unittest.TestCase):
    def test_release_workflow_packages_explicit_client_assets_and_checks_manifest(self):
        workflow = (ROOT / '.github/workflows/deploy.yml').read_text()
        self.assertIn('vars.BLOG_CLIENT_REPOSITORY', workflow)
        self.assertIn('vars.BLOG_CLIENT_REF', workflow)
        self.assertIn('git -C .blog-client rev-parse HEAD', workflow)
        self.assertIn('corepack pnpm install --frozen-lockfile', workflow)
        self.assertIn('BLOG_BUILD_OUTPUT=', workflow)
        self.assertIn('test -s "$BLOG_ASSETS/.vite/manifest.json"', workflow)
        self.assertIn('-Dblog.assets.directory="$BLOG_ASSETS"', workflow)
        self.assertIn('BOOT-INF/classes/static/blog-assets/.vite/manifest.json', workflow)
        self.assertLess(workflow.index('corepack pnpm install --frozen-lockfile'), workflow.index('Build the application without tests'))
        self.assertLess(workflow.index('BOOT-INF/classes/static/blog-assets/.vite/manifest.json'), workflow.index('Build the cached runtime image'))


if __name__ == '__main__':
    unittest.main()
