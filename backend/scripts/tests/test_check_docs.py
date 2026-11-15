"""Exercise the documentation gate with isolated files and real exit codes."""

from pathlib import Path
import subprocess
import sys
import tempfile
import unittest


SCRIPT = Path(__file__).resolve().parents[1] / "check_docs.py"


class DocumentationGateTest(unittest.TestCase):
    def run_gate(self, root):
        return subprocess.run(
            [sys.executable, str(SCRIPT), str(root)], capture_output=True, text=True
        )

    def test_accepts_relative_links_and_ignores_external_and_code_examples(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            (root / "docs").mkdir()
            (root / "docs" / "guide space.md").write_text("# Guide\n")
            (root / "README.md").write_text(
                "[guide](docs/guide%20space.md#guide)\n"
                "[official](https://example.com/missing)\n"
                "```markdown\n[example](does-not-exist.md)\n```\n"
            )
            result = self.run_gate(root)
            self.assertEqual(result.returncode, 0, result.stdout + result.stderr)

    def test_missing_local_target_fails_with_source_and_target(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            (root / "README.md").write_text("[broken](docs/missing.md)\n")
            result = self.run_gate(root)
            self.assertEqual(result.returncode, 1)
            self.assertIn("README.md:1", result.stdout)
            self.assertIn("docs/missing.md", result.stdout)

    def test_link_outside_repository_is_rejected(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            (root / "README.md").write_text("[outside](../outside.md)\n")
            result = self.run_gate(root)
            self.assertEqual(result.returncode, 1)
            self.assertIn("outside repository", result.stdout)

    def test_backend_links_can_reach_product_root_but_cannot_escape_it(self):
        with tempfile.TemporaryDirectory() as folder:
            product = Path(folder) / 'product'
            backend = product / 'backend'
            backend.mkdir(parents=True)
            (product / '.git').mkdir()
            (product / 'AGENTS.md').write_text('# Product rules\n')
            (backend / 'README.md').write_text('[rules](../AGENTS.md)\n')
            result = self.run_gate(backend)
            self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
            (backend / 'README.md').write_text('[escape](../../outside.md)\n')
            result = self.run_gate(backend)
            self.assertEqual(result.returncode, 1)
            self.assertIn('outside repository', result.stdout)

    def test_long_unclosed_link_label_does_not_stall_the_gate(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            (root / "README.md").write_text("[" * 150_000 + "\n")
            result = subprocess.run(
                [sys.executable, str(SCRIPT), str(root)],
                capture_output=True, text=True, timeout=2,
            )
            self.assertEqual(result.returncode, 0, result.stdout + result.stderr)

    def test_images_titles_and_fence_lengths_keep_local_link_checks(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            (root / "image.png").touch()
            (root / "README.md").write_text(
                '![image](</image.png> "caption") [anchor](#heading)\n'
                '   ~~~~markdown\n[ignored](missing.md)\n~~~\n'
                '[still ignored](missing.md)\n~~~~\n'
                '[broken](missing.md)\n'
            )
            result = self.run_gate(root)
            self.assertEqual(result.returncode, 1)
            self.assertIn("README.md:7: missing target: missing.md", result.stdout)
            self.assertIn("1 broken local links", result.stdout)


if __name__ == "__main__":
    unittest.main()
