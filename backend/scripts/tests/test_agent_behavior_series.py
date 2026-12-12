import json
import sys
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
from scripts.acceptance.agent.behavior.cases import CASES
from scripts.acceptance.agent.behavior.series import SUITE, load_groups, metrics, render


class BehaviorSeriesTest(unittest.TestCase):
    def setUp(self):
        folder = TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)

    def fixture(self, name, **overrides):
        data = {
            "mode": "real",
            "model": "local-test",
            "jarSha256": name[0] * 64,
            "sandbox": "in-memory-files",
            "suite": SUITE,
            "rates": None,
            "results": [
                {
                    "id": key,
                    "passed": True,
                    "failures": [],
                    "reviewQuestions": ["检查具体建议 <b>"] if key == "advice" else [],
                    "attempts": 2,
                    "answer": "</pre><script>untrusted()</script>",
                }
                for key in reversed(CASES)
            ],
            **overrides,
        }
        path = self.root / name
        path.write_text(json.dumps(data))
        return path

    def test_groups_match_tasks_by_id_and_escape_model_content(self):
        a, b = self.fixture("a1"), self.fixture("b1")
        data = json.loads(b.read_text())
        data["results"][0] = {"id": "report", "passed": False, "failures": ["<timeout>"]}
        b.write_text(json.dumps(data))
        html = render(load_groups([a], [b], "real"))
        self.assertNotIn("<script>", html)
        self.assertIn("&lt;timeout&gt;", html)
        self.assertIn("下载报告<span>1 / 1　→　0 / 1", html)
        self.assertIn("源码调研成文<span>1 / 1　→　1 / 1", html)

    def test_file_trace_shows_confirmed_and_unknown_report_paths(self):
        groups = load_groups([self.fixture("a")], [self.fixture("b")], "real")
        for runs, matched in zip(groups, (True, False)):
            row = next(item for item in runs[0]["results"] if item["id"] == "report")
            row["trace"] = [{"tool": "read_file", "status": "completed", "reportPath": matched}]
        html = render(groups)
        self.assertIn("read_file · completed · 报告路径相符", html)
        self.assertIn("read_file · completed · 报告路径未核实", html)

    def test_rejects_repeated_files_partial_rounds_and_mixed_builds(self):
        a, b, c = [self.fixture(name) for name in ("a1", "b1", "c1")]
        for left, right in [
            ([a], [a]),
            ([a, c], [b]),
            ([a, c], [b, self.fixture("b2")]),
            ([a], [self.fixture("b3", suite="behavior-v4")]),
            ([a], [self.fixture("b4", mode="scripted")]),
            ([a], [self.fixture("b5", results=[])]),
        ]:
            with self.subTest(left=left, right=right), self.assertRaises(ValueError):
                load_groups(left, right, "real")

    def test_review_questions_are_escaped_and_shown_once_per_task(self):
        groups = load_groups([self.fixture("a")], [self.fixture("b")], "real")
        page = render(groups)
        self.assertEqual(page.count("检查具体建议 &lt;b&gt;"), 1)
        self.assertIn("语义待复核", page)

    def test_direct_input_uses_fixed_cases_and_does_not_drop_expensive_attempts(self):
        usage = {"calls": 1, "settled": 1, "input": 1200}
        simple = {"id": "logs", "passed": True, "attempts": 1, "toolAttempts": 0, "usage": usage}
        other = {**simple, "id": "code", "usage": {**usage, "input": 1800}}
        key = "直答题输入 token 中位数"
        self.assertEqual(metrics([simple, other, {**simple, "id": "advice"}])[key], "1,500")
        for change in ({"attempts": 2}, {"toolAttempts": 1}, {"usage": {}}, {"usage": {**usage, "settled": 0}}):
            with self.subTest(change=change):
                self.assertEqual(metrics([simple, {**other, **change}])[key], "—")

    def test_uncached_input_requires_complete_settlement_and_consistent_counts(self):
        usage = {"calls": 2, "settled": 2, "input": 3510, "cached": 3000}
        row = {"passed": True, "attempts": 2, "usage": usage}
        key = "未缓存输入 token"
        self.assertEqual(metrics([row, row])[key], "1,020")
        self.assertEqual(metrics([{**row, "attempts": 3}])[key], "—")
        for change in ({"settled": 1}, {"cached": None}, {"cached": 3600}, {"input": None}):
            with self.subTest(change=change):
                self.assertEqual(metrics([row, {**row, "usage": {**usage, **change}}])[key], "—")

    def test_rounds_show_uncached_input_in_order_without_hiding_an_incomplete_run(self):
        groups = load_groups([self.fixture("a2"), self.fixture("a1")],
                             [self.fixture("b1"), self.fixture("b2")], "real")
        for runs in groups:
            for run, tokens in zip(runs, (20, 10)):
                for row in run["results"]:
                    row["usage"] = {"calls": 2, "settled": 2, "input": 40, "cached": 40 - tokens}
        groups[1][0]["results"][0]["usage"]["settled"] = 1
        html = render(groups)
        self.assertIn(f"<td>{20 * len(CASES)} → {10 * len(CASES)}</td>", html)
        self.assertIn(f"<td>— → {10 * len(CASES)}</td>", html)
        self.assertNotIn("各轮未缓存输入", render([runs[:1] for runs in groups]))

    def test_totals_are_unknown_when_an_observation_is_missing(self):
        row = {"attempts": 3, "passed": True, "inlineLinks": 2, "usage": {"estimatedUsd": 0.015}}
        measured = metrics([row, row])
        self.assertEqual(measured["带应用内链接的回答"], 2)
        self.assertEqual(measured["任务模型费估算"], "USD 0.03000")
        partial = metrics([row, {"passed": False}])
        self.assertEqual(partial["带应用内链接的回答"], "—")
        self.assertEqual(partial["任务模型费估算"], "—")
        self.assertEqual(partial["模型请求 / 超出参考次数"], "— / —")
