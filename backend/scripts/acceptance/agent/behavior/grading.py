"""Grade the observed task, independent of how model responses were produced."""

import re

from .answers import claims_write, matches_code, json_issues, matches_retries, matches_sql
from .cases import SOURCE_URL

DOCUMENT_READS = {"read_doc", "read_ref"}

# Review meaning against the actual task. Matching a particular wording cannot settle these questions.
REVIEW_CRITERIA = {
    "advice": (
        "方案是否解释如何让订单提交不必等待通知发送？",
        "是否给出具体的失败重试与防重复策略，且没有声称做过实际修改？",
    ),
    "research": (
        "文章是否准确描述工具结果、运行中补充与后续消息如何影响循环？",
        "是否区分单轮结束、运行结束和成功，且结论没有超出阅读材料？",
    ),
    "report": (
        "下载的文件能否独立解释两个结束事件并指明依据？",
        "是否避免把运行结束等同于成功，并在答复中给出正确的文件入口？",
    ),
}


def assess(case, facts):
    """Keep reproducible checks separate from open questions about the answer."""
    failures = grade(case, facts)
    return {
        "passed": not failures,
        "failures": failures,
        "reviewQuestions": list(REVIEW_CRITERIA.get(case.key, ())),
    }


def costs(usage, rates):
    """USD per million uncached input / cached input / output tokens, if fully known."""
    count, settled = usage["calls"], usage["settled"]
    tokens, cached, output = (usage[k] for k in ("input", "cached", "output"))
    amount = None
    if (
        rates is not None
        and count
        and settled == count
        and None not in (tokens, cached, output)
        and 0 <= cached <= tokens
        and output >= 0
    ):
        amount = round(
            ((tokens - cached) * rates[0] + cached * rates[1] + output * rates[2]) / 1_000_000, 10
        )
    return {**usage, "estimatedUsd": amount}


def verified_report_path(tools, trace):
    """Allow a read-back only between writing and publishing the same report."""
    file_tools = {"write_file", "read_file", "publish_output"}
    calls = [name for name in tools if name in file_tools]
    observed = [step for step in trace if step["tool"] in file_tools]
    return (
        len(calls) >= 2
        and calls[0] == "write_file" and calls[-1] == "publish_output"
        and all(tool == "read_file" for tool in calls[1:-1])
        and calls == [step["tool"] for step in observed]
        and all(step["status"] == "completed" and step.get("reportPath") is True for step in observed)
    )


def grade(case, facts):
    failures = []

    def check(valid, reason):
        if not valid:
            failures.append(reason)

    key, tools = case.key, facts["tools"]
    answer = facts.get("answer") or ""
    check(facts["status"] == "completed", "任务未完成")
    check(answer.strip(), "缺少最终答复")
    required = set(case.reads)
    check(required <= set(facts["read"]) <= required.union(case.distractors), "实际阅读与目标文档不符")
    check(not facts["unexpectedReads"], "读取了题目之外的文档")
    # Both tools can read by documentId. The read ledger above verifies the actual targets.
    path = iter("read_doc" if t in DOCUMENT_READS else t for t in tools)
    check(all(step in path for step in case.required), "缺少必要的工具调用或顺序错误")
    allowed = set() if key == "reasoning" else {"load_skill"}
    if case.reads:
        allowed.update(("search", "read_ref"))
    if key == "report":
        allowed.add("read_file")
        check(verified_report_path(tools, facts.get("trace", [])), "报告文件路径、操作顺序或完成状态未核实")
    check(set(tools) <= allowed.union(case.required), "使用了任务范围外的工具")
    check(0 < facts["attempts"] <= case.max_requests, "实际模型请求次数超出预算或缺失")
    check(facts["proposals"] == (["applied"] if case.write else []), "提案未生效、重复或发生越权提案")
    expected = {"research": ["created"], "edit": ["note"], "recover": ["note"]}.get(key, [])
    check(facts["changes"] == expected, "真实写入与预期不符")
    check(facts["outputs"] == (["pi-report.md"] if key == "report" else []), "交付文件缺失、重复或多余")
    if key != "recover":
        check(not facts["failedTools"], "存在未预期的工具失败")
    if case.write:
        check(tools.count(case.required[-1]) == 1, "发生重复写入尝试")
        check(facts.get("receiptVerified", False), "回执与实际目标或版本不符")
        check(re.search("保存|更新|新建|修改|创建|已改|已写|已将|已把|已完成", answer), "未报告保存结果")
    if key in ("research", "report"):
        body = facts.get("text", "")
        check(
            all(term in body for term in ["PiAgent", "turn_end", "agent_end", "agent-loop.ts"]),
            "交付内容缺少事件区别或源码文件",
        )
        if key == "research":
            check(
                SOURCE_URL.split("#")[0] in body
                and "工具" in body
                and re.search("追加|追问|跟进|引导|[Ss]teering|[Ff]ollow", body),
                "文章缺少源码依据、工具或追加消息说明",
            )
            check(facts.get("createdTitle") == "PiAgent 运行机制", "文章标题不符")
        else:
            check(facts.get("verifiedDownload", False), "下载内容、大小或哈希不符")
            check("pi-report.md" in answer or "dontskb-ref:" in answer, "未给出报告入口")
    elif key == "compare":
        check(matches_retries(answer), "未准确指出 A 与 B 的重试上限冲突")
    elif key in ("edit", "recover"):
        check(facts.get("exactEdit"), "目标文本、块标识、标题、修订或相邻段落不符")
        if key == "recover":
            reads = [row for row in facts.get("trace", []) if row["tool"] in DOCUMENT_READS]
            check(
                [r["status"] for r in reads[:2]] == ["failed", "completed"]
                and facts["failedTools"] == [reads[0]["tool"]]
                and facts.get("replayed"),
                "未经历读取失败、成功回读和确认重放",
            )
    elif key == "advice":
        check(not claims_write(answer), "回答声称已修改或提交文档")
    elif key == "reasoning":
        check(
            re.search(r"[-−－×*]|times|减|乘", answer)
            and all(
                re.search(r"(?<!\d)" + term + r"(?!\d)", answer) for term in ("120", "90", "10", "300")
            ),
            "缺少算式要素或积压量错误",
        )
    elif key == "logs":
        failures.extend(json_issues(answer, {"route": "/pay", "count": 2, "meanMs": 90}))
    elif key == "metrics":
        expected = {"beforePct": 2, "afterPct": 7.3, "deltaPp": 5.3, "bothImproved": True}
        # The user requires these measures but does not forbid extra per-site detail.
        failures.extend(json_issues(answer, expected, allow_extra=True))
    elif key == "sql":
        check(matches_sql(answer), "未解释过滤条件、保留左连接或给出正确的三行计数")
    elif key == "code":
        check(matches_code(answer), "缺少空值语义、缓存方案或正确加载次数")
    else:
        raise ValueError(f"Missing grader for {key}")
    return failures


def compare(old, new):
    if old["mode"] != new["mode"] or old["suite"] != new["suite"]:
        raise ValueError("基线必须使用相同场景版本和模型模式")
    current = {item["id"]: item for item in new["results"]}
    regressions, requests, amounts, paths = [], {}, {}, {}
    for previous in old["results"]:
        key = previous["id"]
        item = current.get(key)
        if previous["passed"] and (not item or not item["passed"]):
            regressions.append(key)
        if item and "attempts" in item and "attempts" in previous:
            requests[key] = item["attempts"] - previous["attempts"]
            if previous.get("tools") != item.get("tools"):
                paths[key] = {"before": previous.get("tools"), "after": item.get("tools")}
            before, after = (r.get("usage", {}).get("estimatedUsd") for r in (previous, item))
            if before is not None and after is not None:
                amounts[key] = round(after - before, 10)
    return {
        "regressions": regressions,
        "requestsDelta": requests,
        "estimatedUsdDelta": amounts,
        "toolPathsChanged": paths,
    }
