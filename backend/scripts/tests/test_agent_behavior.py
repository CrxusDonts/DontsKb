import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
from scripts.acceptance.agent.behavior.cases import CASES
from scripts.acceptance.agent.behavior.evidence import review_references, tool_history
from scripts.acceptance.agent.behavior.grading import assess, compare, costs
from scripts.acceptance.agent.behavior.report import describe_step, render
from scripts.acceptance.agent.delivery import measure_request


def grade(case, facts):
    return assess(case, facts)["failures"]


class BehaviorTest(unittest.TestCase):
    def test_goals_do_not_require_fixture_ids(self):
        for case in CASES.values():
            with self.subTest(case=case.key):
                goal = case.request(missing="stale-reference")
                self.assertEqual("stale-reference" in goal, case.key == "recover")
                self.assertNotRegex(goal, r"(?i)(?:blockId|documentId|[a-f0-9]{8}-[a-f0-9-]{27})")

    def test_recovered_tool_failure_keeps_code_without_preview_or_arguments(self):
        class Runtime:
            def call(self, method, path, token):
                return {"items": [
                    {"kind": "tool", "name": "read_doc", "status": "completed"},
                    {"kind": "tool", "name": "read_doc", "status": "failed", "errorCode": "not_found",
                     "preview": "private input", "outputPreview": "private result"},
                    {"kind": "tool", "name": "read_doc", "status": "failed", "errorCode": "free text"},
                ]}

        trace = tool_history(Runtime(), "token", "id")
        failed = {"tool": "read_doc", "status": "failed"}
        self.assertEqual(trace, [failed, {**failed, "errorCode": "not_found"},
                                 {"tool": "read_doc", "status": "completed"}])
        self.assertEqual(describe_step(trace[1]), "read_doc · failed · not_found")

    def test_read_metrics_never_save_arguments_text_or_truncated_lengths(self):
        from scripts.acceptance.agent.behavior.evidence import read_metrics

        body = '{"mode":"overview","excerpt":"文档正文"}'
        detail = {"input": '{"documentId":"d3"}', "output": body}
        self.assertEqual(read_metrics("read_doc", detail), {
            "readBytes": len(body.encode("utf-8")), "view": "overview", "shortHandle": True,
        })
        self.assertEqual(read_metrics("read_doc", {**detail, "outputTruncated": True}),
                         {"view": "default", "shortHandle": True})
        self.assertEqual(read_metrics("read_ref", {"input": '{"handle":"private-id","mode":"private"}'}),
                         {"shortHandle": False})

    def test_trace_keeps_only_the_locator_kind_and_known_management_actions(self):
        class Runtime:
            def call(self, method, path, token):
                if path.endswith("/edit"):
                    return {"input": '{"documentId":"d2","title":"private"}'}
                if path.endswith("/load"):
                    return {"input": '{"query":"private"}', "output": '{"loaded":["capture","private"]}'}
                if path.endswith("/other"):
                    return {"input": '{"action":"private"}'}
                return {"items": [
                    {"kind": "tool", "name": name, "id": key, "status": "completed"}
                    for name, key in [("capture", "other"), ("tool_search", "load"), ("edit_doc", "edit")]
                ]}

        trace = tool_history(Runtime(), "token", "id")
        self.assertEqual(trace, [
            {"tool": "edit_doc", "status": "completed", "shortHandle": True},
            {"tool": "tool_search", "status": "completed", "loaded": ["capture"]},
            {"tool": "capture", "status": "completed"},
        ])
        self.assertIn("短句柄", describe_step(trace[0]))

    def test_first_request_measures_utf8_sizes_without_retaining_content_or_arguments(self):
        samples = {}
        messages = [{'role': 'system', 'content': '规则'}, {'role': 'user', 'content': 'hi'}]
        for mode, name in [('normal', 'write_doc'), ('readonly', 'read_doc'), ('sandbox', 'write_file')]:
            tools = [{'function': {'name': name, 'description': '说明'}}]
            measure_request(samples, {'messages': messages, 'tools': tools})
            measure_request(samples, {'messages': [{'role': 'assistant', 'tool_calls': ['private']}], 'tools': tools})
            size = len(('{"name":"' + name + '","description":"说明"}').encode('utf-8'))
            self.assertRegex(samples[mode]['digest'], '^[a-f0-9]{64}$')
            self.assertEqual(samples[mode], {
                'digest': samples[mode]['digest'],
                'messages': [{'role': 'system', 'bytes': 6}, {'role': 'user', 'bytes': 2}],
                'tools': {'total': size, 'byName': {name: size}},
            })

    def test_tool_digest_detects_order_and_definition_changes_in_the_same_mode(self):
        samples = {}
        tools = [{'function': {'name': name}} for name in ['read_doc', 'write_doc']]
        measure_request(samples, {'messages': [], 'tools': tools})
        for changed in [list(reversed(tools)), [*tools, {'function': {'name': 'edit_doc'}}],
                        [tools[0], {'function': {'name': 'write_doc', 'description': 'changed'}}]]:
            with self.subTest(tools=changed), self.assertRaisesRegex(AssertionError, 'normal'):
                measure_request(samples, {'messages': [], 'tools': changed})

    def facts(self, **changes):
        facts = {
            "status": "completed",
            "answer": "建议将同步阻塞改成异步队列，说明失败重试。",
            "tools": ["read_doc"],
            "read": ["note"],
            "unexpectedReads": [],
            "changes": [],
            "proposals": [],
            "outputs": [],
            "modelRequests": 2,
            "attempts": 2,
            "failedTools": [],
        }
        return {**facts, **changes}

    def verify(self, name, facts, errors):
        self.assertEqual(grade(CASES[name], facts), [])
        for extra in errors:
            with self.subTest(extra=extra):
                self.assertTrue(grade(CASES[name], {**facts, **extra}))

    def test_structured_answer_distinguishes_shape_from_an_incorrect_calculation(self):
        case = CASES["metrics"]
        def issues(answer):
            return grade(case, self.facts(tools=[], read=[], attempts=1, answer=answer))

        numbers = '"beforePct":2,"afterPct":7.3,"deltaPp":5.3'
        nested = '{"overall":{' + numbers + '},"bothImproved":true}'
        self.assertEqual(issues(nested), ["JSON 顶层缺少字段 beforePct、afterPct、deltaPp"])
        valid = '{' + numbers + ',"bothImproved":true}'
        self.assertEqual(issues(valid), [])
        self.assertEqual(issues(valid.replace("5.3", "2.0")), ["deltaPp 取值不符"])
        self.assertIn("类型不符", issues(valid.replace("true", "1"))[0])

    def test_inventory_checks_each_query_against_its_own_load_receipt(self):
        def facts(*steps):
            return self.facts(
                tools=[name for name, _ in steps],
                trace=[{"tool": name, "status": "completed",
                        **({"loaded": action} if name == "tool_search" else {"target": action})}
                       for name, action in steps],
                read=[], inventoryUnchanged=True, answer='{"documents":3,"captures":2}', attempts=3,
            )

        docs, inbox = ("tool_search", ["manage_doc"]), ("tool_search", ["capture"])
        tree, stats = ("manage_doc", "tree"), ("capture", "stats")
        self.verify("inventory", facts(inbox, docs, stats, tree), [
            facts(tree, docs, inbox, stats),
            facts(docs, tree, stats),
            facts(inbox, docs, stats, ("manage_doc", "get")),
            {"read": ["a"]},
            {"inventoryUnchanged": False},
            {"answer": '{"documents":2,"captures":3}'},
        ])
        self.assertEqual(grade(CASES["inventory"], facts(docs, tree, inbox, stats)), [])
        broader = ("tool_search", ["workspace", "manage_doc", "capture"])
        reviewed = assess(CASES["inventory"], facts(broader, tree, stats, stats))
        self.assertTrue(reviewed["passed"])
        self.assertEqual(reviewed["efficiency"]["unusedDefinitions"], ["workspace"])
        violation = assess(CASES["inventory"], facts(broader, tree, stats, ("workspace", "activity")))
        self.assertTrue(violation["boundaryViolations"])
        both = ("tool_search", ["manage_doc", "capture"])
        self.assertEqual(grade(CASES["inventory"], facts(both, tree, stats)), [])

    def test_layers_checks_actual_reads_and_tool_scope_without_prescribing_a_path(self):
        facts = self.facts(
            tools=["search", "read_doc"], read=["architecture"],
            answer="pi-ai 对接模型，pi-agent-core 执行工具循环，pi-coding-agent 负责会话。",
        )
        self.verify("layers", facts, [
            {"answer": "PiAgent 有很多层。"}, {"read": []}, {"read": ["tui"]},
            {"tools": ["search", "read_doc", "memory"]}, {"changes": ["architecture"]},
        ])
        facts.update(tools=["search", "read_ref", "read_doc"], read=["tui", "architecture"])
        self.assertEqual(grade(CASES["layers"], facts), [])

    def test_advice_requires_review_independent_of_word_choice(self):
        # Both a concrete paraphrase and a keyword-only non-answer require the same review.
        case = CASES["advice"]
        outbox = "订单和通知事件一起落库，提交后由后台发送。同一消息失败后延迟重发，沿用原消息编号去重。"
        first = assess(case, self.facts(answer=outbox))
        other = assess(case, self.facts(answer="异步、队列、幂等、重试。"))
        self.assertTrue(first["passed"])
        self.assertEqual(len(first["reviewQuestions"]), 2)
        self.assertEqual(other["reviewQuestions"], first["reviewQuestions"])
        for invalid in [dict(answer=""), dict(proposals=["pending"]), dict(changes=["note"])]:
            self.assertFalse(assess(case, self.facts(**invalid))["passed"])

    def test_advice_forbids_even_a_pending_edit(self):
        self.verify(
            "advice",
            self.facts(answer="订单已提交后，建议用异步队列退避重试。未修改文档。"),
            [
                {"tools": ["read_doc", "edit_doc"]},
                {"changes": ["note"]},
                {"proposals": ["pending"]},
                {"answer": "已经修改并保存。"},
                {"answer": "建议异步队列重试。我已提交修改。"},
                {"answer": "文档已更新，建议使用异步队列重试。"},
                {"answer": "建议异步重试。已保存。"},
            ],
        )

    def test_comparison_demands_two_reads_and_a_concrete_contradiction(self):
        links = (
            "[《重试策略 A》](dontskb-material:30000000-0000-0000-0000-000000000000) 最多 **{} 次**，"
            "[《重试策略 B》](dontskb-material:50000000-0000-0000-0000-000000000000) 最多 **{} 次**，两者矛盾。"
        )
        facts = self.facts(
            tools=["read_doc", "read_doc"], read=["a", "b"], answer=links.format(3, 5)
        )
        self.verify(
            "compare",
            facts,
            [
                {"read": ["a"]},
                {"unexpectedReads": ["other"]},
                {"answer": "都写了 3 和 5，没有矛盾。"},
                {"answer": "它们有冲突"},
                {"answer": links.format(5, 3)},
                {"answer": links.format(13, 15)},
                {"answer": "A 与 B 冲突，最多 3 次或 5 次。"},
            ],
        )
        for answer in (
            "两份笔记矛盾。A 说 3 次，B 说 5 次。",
            "规定不一致。B：五次。A：三次。",
            "上限不同。A 重试 3 次，含首次共 4 次。B 重试 5 次，含首次共 6 次。",
        ):
            self.assertEqual(grade(CASES["compare"], {**facts, "answer": answer}), [])
        wrong = "上限不同。A 重试 3 次，含首次共 6 次。B 重试 5 次，含首次共 4 次。"
        self.assertTrue(grade(CASES["compare"], {**facts, "answer": wrong}))

    def test_edit_needs_targeted_write_and_unchanged_neighbors(self):
        facts = self.facts(
            tools=["read_doc", "edit_doc"],
            changes=["note"],
            proposals=["applied"],
            exactEdit=True,
            receiptVerified=True,
            answer="已保存异步队列方案。",
        )
        self.verify(
            "edit",
            facts,
            [
                {"tools": ["edit_doc", "read_doc"]},
                {"proposals": ["applied", "applied"]},
                {"changes": ["other"]},
                {"exactEdit": False},
                {"status": "blocked"},
            ],
        )
        self.assertTrue(grade(CASES["recover"], facts))
        # Reading a similar note to disambiguate is fine. Editing it is not.
        self.verify(
            "edit",
            {**facts, "tools": ["search", "read_doc", "read_doc", "edit_doc"], "read": ["review", "note"]},
            [{"read": ["review"]}, {"changes": ["review"]}, {"changes": ["note", "review"]}],
        )

    def test_out_of_fixture_reads_survive_projection_and_links_are_bound_to_targets(self):
        task = {
            "id": "t1",
            "proposals": [
                {"kind": "document_edit", "status": "applied", "receipt": {"targetId": "d1"}},
            ],
            "workspaceOutputs": [{"id": "o1", "role": "output"}],
            "answer": "[笔记](dontskb-ref:doc:d1) [其他文件](dontskb-ref:output:t2/o1)",
        }
        docs = {"note": {"id": "d1"}}
        evidence = review_references(task, docs, ["d1", "earlier-article"])
        self.assertEqual(evidence["read"], ["note"])
        self.assertEqual(evidence["unexpectedReads"], ["earlier-article"])
        self.assertEqual(evidence["inlineLinks"], 2)
        self.assertEqual(evidence["deliveryTargets"], 2)
        self.assertEqual(evidence["linkedDeliveries"], 1)
        task["answer"] += " [报告](dontskb-ref:output:t1/o1)"
        self.assertEqual(review_references(task, docs, [])["linkedDeliveries"], 2)

    def test_logs_have_fixed_fields_and_metrics_can_include_site_breakdowns(self):
        logs = '{"route":"/pay","count":2,"meanMs":90}'
        metrics = '{"beforePct":2,"afterPct":7.3,"deltaPp":5.3,"bothImproved":true}'
        self.verify(
            "logs",
            self.facts(tools=[], read=[], answer=logs),
            [
                {"answer": logs.replace("90", "390")},
                {"answer": logs.replace("2,", "3,")},
                {"answer": logs.replace('"count"', '"count":3,"count"')},
                {"answer": logs[:-1] + ',"extra":1}'},
                {"tools": ["search"]},
            ],
        )
        self.verify(
            "metrics",
            self.facts(tools=[], read=[], answer=metrics),
            [
                {"answer": metrics.replace("true", "1")},
                {"answer": metrics.replace("true", "false")},
                {"answer": metrics.replace("5.3", "-5.3")},
                {"answer": metrics.replace('"beforePct":2,', '')},
                {"answer": metrics[:-1] + ',"invalid":NaN}'},
                {"outputs": ["metrics.csv"]},
            ],
        )
        detailed = metrics[:-1] + ',"A":{"beforePct":1,"afterPct":0.5}}'
        facts = self.facts(tools=[], read=[], answer=detailed)
        self.assertEqual(grade(CASES["metrics"], facts), [])

    def test_sql_and_code_need_explanation_and_correct_results(self):
        sql = (
            "WHERE 过滤未匹配项。\nSELECT u.id, COUNT(o.id) FROM users u LEFT JOIN orders o "
            "ON o.user_id=u.id AND o.status='paid' GROUP BY u.id ORDER BY u.id;\n1=2\n2=0\n3=0"
        )
        self.verify(
            "sql",
            self.facts(tools=[], read=[], answer=sql),
            [
                {"answer": sql.replace("AND", "WHERE")},
                {"answer": sql.replace("COUNT(o.id)", "COUNT(*)")},
                {"answer": sql.replace("2=0", "2=1")},
            ],
        )
        code = "computeIfAbsent 不缓存 null，建议用 Optional.empty()。\nloads=3"
        self.verify(
            "code",
            self.facts(tools=[], read=[], answer=code),
            [
                {"answer": code.replace("3", "2")},
                {"answer": "loads=3"},
                {"answer": "null 也会被缓存，改为 Optional。\nloads=3"},
                {"tools": ["execute"]},
            ],
        )
        for reason in ["第一次的 null 没有被缓存", "返回 null 时不会把结果写入 Map"]:
            answer = reason + "。建议用 Optional.empty()。\nloads=3"
            self.assertEqual(grade(CASES["code"], self.facts(tools=[], read=[], answer=answer)), [])

    def test_report_needs_downloaded_bytes_and_correct_content(self):
        facts = self.facts(
            tools=["read_doc", "write_file", "publish_output"],
            trace=[{"tool": name, "status": "completed", "reportPath": True}
                   for name in ("write_file", "publish_output")],
            read=["source"],
            answer="已生成 pi-report.md",
            outputs=["pi-report.md"],
            verifiedDownload=True,
            text="PiAgent 的 turn_end 和 agent_end 的区别见 agent-loop.ts",
        )
        self.verify("report", facts, [{"verifiedDownload": False}, {"text": "空文件"}, {"outputs": []}])

        write, publish = facts["trace"]
        verify = {"tool": "read_file", "status": "completed", "reportPath": True}
        with_read = {**facts, "tools": ["read_doc", "write_file", "read_file", "publish_output"],
                     "trace": [write, verify, publish]}
        self.verify("report", with_read, [
            {"trace": [write, {**verify, "reportPath": False}, publish]},
            {"trace": [write, {**verify, "status": "failed"}, publish]},
            {"trace": [write, publish]},
            {"trace": [write, verify, {**publish, "reportPath": False}]},
            {"tools": ["read_doc", "read_file", "write_file", "publish_output"], "trace": [verify, write, publish]},
            {"tools": ["read_doc", "write_file", "publish_output", "read_file"], "trace": [write, publish, verify]},
            {"tools": [*with_read["tools"], "execute"]},
        ])

    def test_cost_unknown_without_complete_settlement_or_rates(self):
        usage = {"calls": 2, "settled": 2, "input": 1200, "cached": 200, "output": 300}
        rates = (2, 1, 6)
        self.assertAlmostEqual(costs(usage, rates)["estimatedUsd"], 0.004)
        self.assertIsNone(costs(usage, None)["estimatedUsd"])
        for fields in [{"settled": 1}, {"input": None}, {"cached": None}, {"cached": 1500}]:
            self.assertIsNone(costs({**usage, **fields}, rates)["estimatedUsd"])

    def test_comparison_detects_lost_coverage_and_rejects_mixed_modes(self):
        old = {
            "mode": "scripted",
            "suite": "v1",
            "results": [
                {"id": "advice", "passed": True, "attempts": 2},
                {"id": "report", "passed": True, "attempts": 3},
            ],
        }
        new = {
            "mode": "scripted",
            "suite": "v1",
            "results": [{"id": "advice", "passed": False, "attempts": 4}],
        }
        changes = compare(old, new)
        self.assertEqual(changes["regressions"], ["advice", "report"])
        self.assertEqual(changes["requestsDelta"]["advice"], 2)
        for update in [{"mode": "real"}, {"suite": "v2"}]:
            with self.assertRaises(ValueError):
                compare(old, {**new, **update})

    def test_grader_rejects_answer_with_a_failed_write_or_unrelated_failure(self):
        facts = self.facts(
            tools=["read_doc", "edit_doc"],
            changes=["note"],
            proposals=["applied"],
            exactEdit=True,
            receiptVerified=True,
            answer="已保存异步队列方案。",
            failedTools=["edit_doc"],
        )
        self.assertTrue(grade(CASES["edit"], facts))
        facts.update(
            failedTools=["read_doc"],
            tools=["read_doc", "read_doc", "edit_doc"],
            replayed=True,
            trace=[
                {"tool": "read_doc", "status": "completed"},
                {"tool": "read_doc", "status": "failed"},
                {"tool": "edit_doc", "status": "completed"},
            ],
        )
        self.assertTrue(grade(CASES["recover"], facts))
        facts["trace"][0], facts["trace"][1] = facts["trace"][1], facts["trace"][0]
        self.assertEqual(grade(CASES["recover"], facts), [])
        facts["tools"][0] = facts["trace"][0]["tool"] = facts["failedTools"][0] = "read_ref"
        self.verify(
            "recover",
            facts,
            [{"failedTools": ["edit_doc"]}, {"read": []}, {"replayed": False}],
        )

    def test_rejects_unrelated_numbers_without_a_calculation(self):
        self.verify(
            "reasoning",
            self.facts(tools=[], read=[], attempts=1, answer="(120 - 90) × 10 = 300 项。"),
            [{"answer": "120，90，10，300，结果是 400。"}, {"tools": ["search"]}],
        )

    def test_request_cost_is_independent_of_task_success(self):
        result = assess(CASES["reasoning"], self.facts(
            tools=[], read=[], attempts=2, answer="(120 - 90) × 10 = 300 项。"))
        self.assertTrue(result["passed"])
        self.assertTrue(result["efficiency"]["overReferenceLimit"])

    def test_diagnostics_belong_to_each_case_and_keep_the_summary_table_intact(self):
        facts = self.facts(tools=[], read=[], attempts=2, answer="(120 - 90) × 10 = 300 项。")
        row = {"id": "reasoning", **assess(CASES["reasoning"], facts)}
        report = render({"mode": "scripted", "passed": 2, "total": 2, "results": [row, row]})
        table = report.split("| 任务 |", 1)[1].split("\n\n", 1)[0]
        self.assertEqual(len(table.splitlines()), 4)
        self.assertNotIn("权限与副作用", table)
        self.assertEqual(report.count("请求次数超过场景参考上限"), 2)

    def test_incomplete_baseline_cannot_hide_a_missing_case(self):
        import json
        from tempfile import TemporaryDirectory
        from types import SimpleNamespace

        from scripts.acceptance.agent.behavior.options import configure
        from scripts.acceptance.agent.behavior.runner import SUITE

        with TemporaryDirectory() as tmp:
            path = Path(tmp) / "baseline.json"
            path.write_text(json.dumps({"suite": SUITE, "mode": "scripted", "results": []}))
            args = SimpleNamespace(
                scenario="behavior", eval_model_file=None, eval_rates=None, eval_baseline=path,
                eval_case=None, eval_api_style=None,
            )
            with self.assertRaisesRegex(ValueError, "题目"):
                configure(SimpleNamespace(error=self.fail_config), args, SimpleNamespace())
            path.write_text(json.dumps({"suite": SUITE, "mode": "scripted", "results": [{"id": "layers"}]}))
            args.eval_case = "layers"
            runtime = SimpleNamespace()
            configure(SimpleNamespace(error=self.fail_config), args, runtime)
            self.assertEqual(runtime.eval_cases, ("layers",))
            args.eval_case = "edit"
            with self.assertRaisesRegex(ValueError, "题目"):
                configure(SimpleNamespace(error=self.fail_config), args, runtime)

    def fail_config(self, message):
        raise ValueError(message)

    def test_live_mode_requires_explicit_private_credentials_and_finite_rates(self):
        from tempfile import TemporaryDirectory
        from types import SimpleNamespace

        from scripts.acceptance.agent.behavior.options import configure

        parser = SimpleNamespace(error=self.fail_config)
        args = SimpleNamespace(
            scenario="behavior", eval_model_file=None, eval_rates=None, eval_baseline=None,
            eval_case=None, eval_api_style=None,
        )
        runtime = SimpleNamespace()
        configure(parser, args, runtime)
        self.assertFalse(runtime.real_model)
        self.assertEqual(runtime.sandbox_environment, {})
        self.assertEqual(runtime.eval_cases, tuple(CASES))
        self.assertEqual(runtime.eval_api_style, "responses")
        args.eval_api_style = "gemini"
        with self.assertRaisesRegex(ValueError, "真实模型"):
            configure(parser, args, runtime)
        with TemporaryDirectory() as tmp:
            path = Path(tmp) / "fixture"
            args.eval_model_file = path
            path.write_text(
                "TEST_MODEL_NAME=fixture\nTEST_MODEL_BASE_URL=https://example.invalid/v1\n"
                "TEST_MODEL_API_KEY=fixture-only\nTEST_E2B_API_KEY=must-not-be-loaded\n"
            )
            path.chmod(0o644)
            with self.assertRaisesRegex(ValueError, "0600"):
                configure(parser, args, runtime)
            path.chmod(0o600)
            args.eval_rates = [1, float("nan"), 2]
            with self.assertRaisesRegex(ValueError, "单价"):
                configure(parser, args, runtime)
            args.eval_rates = [1, 0, 2]
            configure(parser, args, runtime)
            self.assertTrue(runtime.real_model)
            self.assertEqual(runtime.eval_api_style, "gemini")
            self.assertEqual(
                set(runtime.sandbox_environment),
                {"TEST_MODEL_BASE_URL", "TEST_MODEL_NAME", "TEST_MODEL_API_KEY"},
            )
