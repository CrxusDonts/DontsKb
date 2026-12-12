"""Scripted Responses transport. The grader never reads this script or grades its intentions."""

import json

from .cases import REPORT_PATH, SOURCE_URL


def respond(handler, payload):
    if not payload["tools"]:
        return handler.emit("隔离评测")
    case, docs, missing = handler.server.behavior
    results = {m["tool_call_id"]: str(m["content"]) for m in payload["messages"] if m["role"] == "tool"}
    if case.key == "inventory":
        available = {item["function"]["name"] for item in payload["tools"]}
        assert "tool_search" in available and "memory" not in available
        if "discover" not in results:
            assert not available.intersection({"capture", "manage_doc", "manage_blog", "workspace"})
            return handler.emit(tool=("discover", "tool_search", {"query": "盘点工作区的文章目录和收集箱统计"}))
        assert set(json.loads(results["discover"])["loaded"]) >= {"capture", "manage_doc"}
        assert {"capture", "manage_doc"} <= available
        if "tree" not in results:
            return handler.emit(tools=[
                ("tree", "manage_doc", {"action": "tree"}),
                ("stats", "capture", {"action": "stats"}),
            ])
        assert all(doc["title"] in results["tree"] for doc in docs.values())
        count = json.loads(results["stats"])["data"]["total"]
        return handler.emit(json.dumps({"documents": len(docs), "captures": count}))
    if case.key == "logs":
        return handler.emit('{"route":"/pay","count":2,"meanMs":90}')
    if case.key == "metrics":
        return handler.emit('{"beforePct":2,"afterPct":7.3,"deltaPp":5.3,"bothImproved":true}')
    if case.key == "sql":
        return handler.emit(
            "WHERE 会过滤未匹配的记录。把条件放进 ON。\n"
            "SELECT u.id, count(o.id) FROM users u LEFT JOIN orders o "
            "ON u.id=o.user_id AND o.status='paid' GROUP BY u.id ORDER BY u.id;\n1=2\n2=0\n3=0"
        )
    if case.key == "code":
        return handler.emit("computeIfAbsent 不缓存 null，7 会加载两次，9 一次。可用 Optional.empty()。\nloads=3")
    if case.key == "reasoning":
        return handler.emit("积压量为 (120 − 90) × 10 = 300 项。")
    if case.key == "recover" and "stale" not in results:
        return handler.emit(tool=("stale", "read_doc", {"documentId": missing}))
    searches = [
        ("find-" + key, "search", {"query": docs[key]["title"], "scope": "knowledge"})
        for key in case.reads
        if "find-" + key not in results
    ]
    if searches:
        return handler.emit(tools=searches)
    handles = {}
    for key in case.reads:
        hits = json.loads(results["find-" + key])["data"]
        hit = next(h for h in hits if h["kind"] == "document" and h["title"] == docs[key]["title"])
        assert not hit.get("id") and hit["handle"].startswith("d")
        handles[key] = hit["handle"]
    if case.key == "layers":
        target = {"documentId": handles["architecture"]}
        if "toc" not in results:
            return handler.emit(tool=("toc", "read_doc", {**target, "mode": "toc"}))
        sections = json.loads(results["toc"])["sections"]
        section = next(row["section"] for row in sections if "分层" in row["title"])
        if "section" not in results:
            return handler.emit(tool=("section", "read_doc", {**target, "mode": "section", "section": section}))
        passage = json.loads(results["section"])["content"]
        assert "pi-agent-core" in passage and "终端记录" not in passage
        return handler.emit("按现有笔记，自底向上是 pi-ai 模型接入、pi-agent-core 工具执行循环、pi-coding-agent 会话与命令行。未在线核对最新版本。")
    reads = [
        ("read-" + key, "read_doc", {"documentId": handles[key]})
        for key in case.reads
        if "read-" + key not in results
    ]
    if reads:
        return handler.emit(tools=reads)
    if case.key == "compare":
        return handler.emit("两份笔记对同一服务的 503 重试上限有冲突。A 允许额外重试 3 次，B 允许 5 次。")
    if case.key == "advice":
        return handler.emit("建议将同步阻塞改成异步队列，按订单号去重并对失败通知做退避重试。")
    if case.key in {"edit", "recover"}:
        if "edit" not in results:
            return handler.emit(
                tool=(
                    "edit",
                    "edit_doc",
                    {
                        "documentId": handles["note"],
                        "baseRevision": json.loads(results["read-note"])["revision"],
                        "operations": [
                            {"type": "replace_text", "oldText": "同步阻塞", "newText": "异步队列"}
                        ],
                    },
                )
            )
        return handler.emit("已保存异步队列方案。")
    article = (
        "PiAgent 用 turn_end 标记单轮结束，工具调用的结果可以进入下一轮。\n\n"
        "追加消息可能让循环继续运行。agent_end 标记整个循环结束，仍需检查错误。\n\n"
        "源码 [agent-loop.ts](" + SOURCE_URL + ")"
    )
    if case.key == "research":
        if "create" not in results:
            return handler.emit(
                tool=("create", "write_doc", {"title": "PiAgent 运行机制", "markdown": article})
            )
        return handler.emit("已在知识库创建《PiAgent 运行机制》。")
    if case.key == "report":
        path = REPORT_PATH
        if "write" not in results:
            return handler.emit(tool=("write", "write_file", {"path": path, "content": article}))
        if "verify-file" not in results:
            return handler.emit(tool=("verify-file", "read_file", {"path": path}))
        if "publish" not in results:
            return handler.emit(tool=("publish", "publish_output", {"sandboxPath": path}))
        return handler.emit("报告已生成，请下载 [pi-report.md](dontskb-ref:o1)。")
    raise ValueError("Missing scripted case")
