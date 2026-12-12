"""Private, reviewable artifacts. Limit Markdown to structured values and literal evidence."""

import hashlib
import json

from .cases import CASES, DOCUMENTS

TITLES = {
    "layers": "解释 PiAgent 分层",
    "inventory": "跨目录与收集箱盘点",
    "research": "源码调研成文",
    "compare": "核对矛盾",
    "edit": "局部改稿",
    "advice": "只给建议",
    "report": "下载报告",
    "recover": "失败恢复",
    "reasoning": "队列计算",
    "logs": "请求日志去重与聚合",
    "sql": "左连接漏行分析",
    "code": "Java 空结果缓存",
    "metrics": "发版失败率分析",
}


def jar_hash(path):
    digest = hashlib.sha256()
    with path.open("rb") as archive:
        for block in iter(lambda: archive.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def load(path, suite, mode, cases=CASES):
    """Require the same suite, model mode and complete selection of cases."""
    result = json.loads(path.read_text(encoding="utf-8"))
    if result["suite"] != suite or result["mode"] != mode:
        raise ValueError("场景版本或模型模式不同")
    ids = [row["id"] for row in result["results"]]
    if len(ids) != len(cases) or set(ids) != set(cases):
        raise ValueError("评测任务缺失或重复")
    return result


def describe_step(step):
    label = f"{step['tool']} · {step['status']}"
    if step.get("loaded"):
        label += " · " + ", ".join(step["loaded"])
    if "target" in step:
        label += " · " + step["target"]
    if step.get("shortHandle"):
        label += " · 短句柄"
    if "view" in step:
        label += " · " + step["view"]
    if "readBytes" in step:
        label += f" · {step['readBytes']} B"
    if step.get("errorCode"):
        label += " · " + step["errorCode"]
    if "reportPath" in step:
        label += " · 报告路径相符" if step["reportPath"] is True else " · 报告路径未核实"
    return label


def render(report):
    label = "合成模型 · 仅验证运行链路" if report["mode"] == "scripted" else "真实模型 · 固定测试资料"
    rows = report["results"]
    summary = ""
    if all("attempts" in item and item.get("toolAttempts") is not None for item in rows):
        calls = sum(item["attempts"] for item in rows)
        tools = sum(item["toolAttempts"] for item in rows)
        extra = sum(item["extraRequests"] for item in rows)
        linked = sum(item["inlineLinks"] > 0 for item in rows)
        direct = sum(item["linkedDeliveries"] for item in rows)
        targets = sum(item["deliveryTargets"] for item in rows)
        summary = (
            f"共 {calls} 次模型请求，{tools} 次工具调用，超出参考轮次 {extra} 次。"
            f"共有 {linked} 条回答包含应用内链接，{direct}/{targets} 个交付对象有对应的正文入口。"
        )

    review_tasks = [TITLES[r["id"]] for r in rows if r.get("reviewQuestions")]
    lines = [
        "# Agent 行为评测",
        "",
        f"**{report['passed']} / {report['total']} 自动检查通过**　{label}",
        "",
        summary,
        "",
        "语义待复核的任务有" + "、".join(review_tasks) + "。自动分数不包含这些判断。" if review_tasks else "",
        "",
        "每题使用独立账号和会话。文件工作区使用内存模拟，实际发布的文件经对象存储下载校验。"
        "正文入口只统计匹配文档回执和发布记录的链接，不含客户端独立渲染的卡片。未知费用显示为 —。",
        "",
        "| 任务 | 结果 | 实际工具顺序 | 请求 / 额外 | 耗时 ms | 模型费用估算 USD |",
        "| --- | --- | --- | ---: | ---: | ---: |",
    ]
    for item in rows:
        result = "自动通过" if item["passed"] else "失败"
        if item.get("reviewQuestions"):
            result += " · 语义待复核"
        calls = item.get("attempts", "—")
        extra = item.get("extraRequests", "—")
        path = " → ".join(item.get("tools", [])) or "—"
        cost = item.get("usage", {}).get("estimatedUsd")
        price = "—" if cost is None else str(cost)
        lines.append(
            f"| {TITLES[item['id']]} | {result} | {path} | {calls} / {extra} "
            f"| {item.get('elapsedMs', '—')} | {price} |"
        )
    lines.extend(["", "额外请求按各场景的参考轮次计算。费用仅包含已完整结算并提供单价的任务模型调用。"])
    if "comparison" in report:
        diff = report["comparison"]
        lost = "、".join(TITLES.get(k, k) for k in diff["regressions"]) or "无"
        lines.extend(
            [
                "",
                "## 与基线比较",
                "",
                f"此前通过、本次失败或缺失的任务为 **{lost}**。"
                if diff["regressions"]
                else "基线中通过的任务本次全部通过。",
                "",
                "| 任务 | 请求数变化 | 估算费用变化 USD |",
                "| --- | ---: | ---: |",
            ]
        )
        for key, delta in diff["requestsDelta"].items():
            price = diff["estimatedUsdDelta"].get(key)
            lines.append(f"| {TITLES[key]} | {delta:+d} | {'—' if price is None else price} |")
        for key, paths in diff["toolPathsChanged"].items():
            before, after = (" → ".join(paths[name] or []) or "无" for name in ("before", "after"))
            lines.extend(["", f"{TITLES[key]}的工具路径从 `{before}` 变为 `{after}`。"])
    for item in rows:
        key = item["id"]
        lines.extend(["", "## " + TITLES[key], "", CASES[key].request(), ""])
        if "efficiency" in item:
            efficiency = item["efficiency"]
            outcome = "失败" if item["outcomeFailures"] else "通过"
            scope = "违规" if item["boundaryViolations"] else "通过"
            lines.extend([f"任务结果{outcome}，权限与副作用检查{scope}。", ""])
            costs = []
            if efficiency["overReferenceLimit"]:
                costs.append("请求次数超过场景参考上限")
            if efficiency["unusedDefinitions"]:
                unused = "、".join(f"`{name}`" for name in efficiency["unusedDefinitions"])
                costs.append(f"加载后未调用的工具有 {unused}")
            if efficiency["repeatedLoads"]:
                costs.append(f"重复加载工具定义 {efficiency['repeatedLoads']} 次")
            if costs:
                lines.extend(["，".join(costs) + "。", ""])
        if item["failures"]:
            lines.extend("- " + reason for reason in item["failures"])
            lines.append("")
        if item.get("reviewQuestions"):
            lines.extend(["**语义复核**", ""])
            lines.extend("- [ ] " + question for question in item["reviewQuestions"])
            lines.append("")
        if "read" in item:
            documents = "、".join(DOCUMENTS[name][0] for name in item["read"]) or "无"
            lines.extend([f"已读文档为 {documents}。额外读取 {len(item['unexpectedReads'])} 篇。", ""])
        if "trace" in item:
            lines.append(
                " → ".join(f"`{describe_step(t)}`" for t in item["trace"]) or "未调用工具"
            )
        if item.get("replayed"):
            lines.extend(["", "同一确认请求重放后，返回相同的正式回执。"])
        if item.get("revision"):
            old = item.get("priorRevision", 0)
            lines.extend(
                [
                    "",
                    f"文章修订 {old} → {item['revision']}。回执核对{'通过' if item.get('receiptVerified') else '失败'}。",
                ]
            )
        if item.get("sha256"):
            lines.extend(["", f"下载 {item['bytes']} 字节，SHA-256 为 `{item['sha256']}`。"])
        for field, title in [("answer", "最终回答"), ("text", "交付正文")]:
            if item.get(field):
                lines.extend(["", "**" + title + "**", ""])
                lines.extend("    " + line for line in item[field].splitlines())
    return "\n".join(lines) + "\n"


def save(directory, result):
    result["passed"] = sum(r["passed"] for r in result["results"])
    result["total"] = len(result["results"])
    (directory / "report.json").write_text(
        json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    (directory / "report.md").write_text(render(result), encoding="utf-8")
