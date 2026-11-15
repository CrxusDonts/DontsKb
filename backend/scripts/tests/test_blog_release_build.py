import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


class BlogReleaseBuildTest(unittest.TestCase):
    def test_server_docker_build_packages_real_blog_resources_before_runtime(self):
        dockerfile = (ROOT / 'deploy/Dockerfile').read_text()
        self.assertIn('corepack pnpm install --frozen-lockfile', dockerfile)
        self.assertIn('corepack pnpm --filter @dontskb/blog build', dockerfile)
        self.assertIn('test -s backend/blog/frontend/dist-assets/.vite/manifest.json', dockerfile)
        self.assertIn('COPY --from=blog-build /app/backend/blog/frontend/dist-assets /app/backend/blog/frontend/dist-assets', dockerfile)
        self.assertIn('-Dmaven.test.skip=true', dockerfile)
        self.assertIn('jar tf backend-app/target/donts-backend.jar', dockerfile)
        self.assertIn('BOOT-INF/classes/static/blog-assets/.vite/manifest.json', dockerfile)
        self.assertLess(dockerfile.index('corepack pnpm --filter @dontskb/blog build'), dockerfile.index('./mvnw'))
        self.assertLess(dockerfile.index('jar tf backend-app/target/donts-backend.jar'), dockerfile.index('AS runtime'))
        workflow = (ROOT.parent / '.github/workflows/deploy-backend.yml').read_text()
        self.assertNotIn('BLOG_CLIENT_', workflow)
        self.assertNotIn('.blog-client', workflow)
        self.assertNotIn('docker/build-push-action', workflow)
        self.assertIn('release.py', workflow)


if __name__ == '__main__':
    unittest.main()
