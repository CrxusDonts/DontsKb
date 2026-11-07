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


if __name__ == "__main__":
    unittest.main()
