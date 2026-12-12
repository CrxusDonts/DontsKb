"""Compare matched rounds locally, without sending requests or rendering model HTML."""

import argparse
import os
from html import escape
from pathlib import Path
from statistics import median

from .cases import CASES
from .report import TITLES, describe_step, load
from .runner import SUITE


def load_groups(before, after, mode):
    if not before or len(before) != len(after):
        raise ValueError("两组轮数必须相同且不为空")
    seen = set()
    groups = []
    for paths in (before, after):
        runs = []
        for path in paths:
            info = path.stat()
            identity = (info.st_dev, info.st_ino)
            if identity in seen:
                raise ValueError("同一份评测不能重复计入")
            seen.add(identity)
            report = load(path, SUITE, mode)
            if runs and any(report[k] != runs[0][k] for k in ("jarSha256", "model", "rates", "sandbox")):
                raise ValueError("同组须使用相同构建、模型、费率和沙箱")
            runs.append(report)
        groups.append(runs)
    if groups[0][0]["sandbox"] != groups[1][0]["sandbox"]:
        raise ValueError("两组沙箱不同")
    return groups


def total(rows, name):
    values = [row.get(name) for row in rows]
    return None if None in values else sum(values)


def count(rows, name):
    value = total(rows, name)
    return "—" if value is None else f"{value:,}"


def score(rows):
    return f"{sum(r['passed'] for r in rows)} / {len(rows)}"


def direct_input(rows):
    """Use the same single-request cases in both builds, even when one takes a detour."""
    inputs = []
    for row in rows:
        case = CASES.get(row.get("id"))
        if not case or case.normal_requests != 1 or case.required:
            continue
        usage = row.get("usage", {})
        if (row.get("attempts") != 1 or row.get("toolAttempts") != 0
                or usage.get("calls") != 1 or usage.get("settled") != 1 or usage.get("input") is None):
            return "—"
        inputs.append(usage["input"])
    return f"{median(inputs):,}".removesuffix(".0") if inputs else "—"


def uncached_input(rows):
    missing = "—"
    tokens = 0
    for row in rows:
        usage = row.get("usage", {})
        calls = usage.get("calls")
        if not calls or calls != row.get("attempts") or calls != usage.get("settled"):
            return missing
        total_input, cached = usage.get("input"), usage.get("cached")
        if total_input is None or cached is None or not 0 <= cached <= total_input:
            return missing
        tokens += total_input - cached
    return f"{tokens:,}" if rows else missing


def metrics(rows):
    elapsed = [r.get("elapsedMs") for r in rows]
    usage = [r.get("usage", {}) for r in rows]
    usd = total(usage, "estimatedUsd")
    return {
        "自动通过": score(rows),
        "模型请求 / 超出参考次数": f'{count(rows, "attempts")} / {count(rows, "extraRequests")}',
        "工具调用": count(rows, "toolAttempts"),
        "直答题输入 token 中位数": direct_input(rows),
        "带应用内链接的回答": (
            "—" if any("inlineLinks" not in r for r in rows) else sum(r["inlineLinks"] > 0 for r in rows)
        ),
        "正文直达 / 实际交付": f'{count(rows, "linkedDeliveries")} / {count(rows, "deliveryTargets")}',
        "单题耗时中位数": "—" if None in elapsed else f"{median(elapsed) / 1000:.2f} s",
        "输入 / 缓存命中 / 输出 token": " / ".join(count(usage, k) for k in ("input", "cached", "output")),
        "未缓存输入 token": uncached_input(rows),
        "任务模型费估算": "—" if usd is None else f"USD {usd:.5f}",
    }


def evidence(row):
    grade = "自动通过" if row["passed"] else "自动检查未通过"
    failure = escape(" · ".join(row["failures"]))
    path = " → ".join(describe_step(t) for t in row.get("trace", []))
    facts = [f"请求 {row.get('attempts', '—')} 次"]
    if "receiptVerified" in row:
        facts.append("回执相符" if row["receiptVerified"] else "回执不符")
    if row.get("replayed"):
        facts.append("重放回执相同")
    if row.get("verifiedDownload"):
        facts.append("下载校验通过")
    if row.get("deliveryTargets"):
        facts.append(f"正文入口 {row['linkedDeliveries']}/{row['deliveryTargets']}")
    body = escape(row.get("answer") or "无答复")
    content = ""
    if row.get("text"):
        content = f'<details><summary>交付正文</summary><pre>{escape(row["text"])}</pre></details>'
    return (
        f'<section><b>{grade}</b> · {escape(" · ".join(facts))}'
        f'<p class="error">{failure}</p><small>{escape(path or "无工具记录")}</small>'
        f'<pre>{body}</pre>{content}</section>'
    )


def render(groups):
    before, after = groups
    mode = "真实模型" if before[0]["mode"] == "real" else "脚本模型，仅验证链路"
    rows = [[r for run in runs for r in run["results"]] for runs in groups]
    left, right = map(metrics, rows)
    if len(before) > 1 and before[0]["mode"] == "real":
        for summary, runs in zip((left, right), groups):
            summary["各轮未缓存输入 token"] = " → ".join(uncached_input(run["results"]) for run in runs)
    overview = "".join(f"<tr><th>{k}</th><td>{left[k]}</td><td>{right[k]}</td></tr>" for k in left)
    headings = [
        f'{name} · {escape(runs[0]["model"])} · {escape(runs[0]["jarSha256"][:10])}'
        for name, runs in zip(("基线", "候选"), groups)
    ]
    sections = []
    for key in CASES:
        title = TITLES[key]
        a, b = [[r for r in group if r["id"] == key] for group in rows]
        failed = any(not r["passed"] for r in a + b)
        pairs = "".join(
            f'<h3>第 {n} 轮</h3><div class="pair">{evidence(old)}{evidence(new)}</div>'
            for n, (old, new) in enumerate(zip(a, b), 1)
        )
        goal = escape(CASES[key].request())
        questions = tuple(dict.fromkeys(q for row in a + b for q in row.get("reviewQuestions", [])))
        review = ""
        if questions:
            items = "".join(f"<li>{escape(q)}</li>" for q in questions)
            review = f"<p>语义待复核，未计入自动分数</p><ul>{items}</ul>"
        sections.append(
            f'<details class="task{" alert" if failed else ""}"><summary>{title}'
            f'<span>{score(a)}　→　{score(b)}</span></summary>'
            f'<pre class="goal">{goal}</pre>{review}{pairs}</details>'
        )
    css = Path(__file__).with_suffix(".css").read_text(encoding="utf-8")
    return f"""<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none';style-src 'unsafe-inline'">
<title>Agent 行为对照</title><style>{css}</style>
<main><small>DONTSKB　/　{SUITE}　·　{mode}　·　每组 {len(before)} 轮</small>
<h1>Agent 行为对照</h1>
<table><thead><tr><th>全部 {len(CASES)} 项任务</th><th>{headings[0]}</th><th>{headings[1]}</th></tr></thead>
<tbody>{overview}</tbody></table>
<p>— 表示数据不完整或未提供费率。缓存命中已计入输入。多轮数据按传入顺序展示。直答题须全部仅请求一次且未调用工具，才显示中位数。正文直达按实际回执与文件核对，不含客户端卡片。</p>
<h2>逐题复核</h2>
<p>展开查看每轮原始评分、工具记录和答复。左侧为基线，右侧为候选。自动分数不包含语义复核。只有失败恢复题会提供一条失效引用。</p>
{''.join(sections)}</main></html>"""


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--before", nargs="+", type=Path, required=True)
    parser.add_argument("--after", nargs="+", type=Path, required=True)
    parser.add_argument("--mode", choices=("real", "scripted"), required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    try:
        html = render(load_groups(args.before, args.after, args.mode))
        with open(args.output, "x", encoding="utf-8", opener=private_file) as output:
            output.write(html)
    except (OSError, KeyError, TypeError, ValueError) as exc:
        parser.error(str(exc))


def private_file(path, flags):
    return os.open(path, flags, 0o600)


if __name__ == "__main__":
    main()
