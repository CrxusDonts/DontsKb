"""Collect observations from the isolated service and its accounting tables, never model intent."""

import hashlib
import json
import re
import urllib.parse
import urllib.request
import uuid

from .cases import REPORT_PATH
from .grading import costs


def tool_history(runtime, token, task_id):
    # The public projection joins a suspended call to its final proposal receipt.
    path = f"/api/v1/agent/tasks/{task_id}/execution-items"
    items = []
    cursor = None
    while True:
        page = runtime.call(
            "GET", path + ("?cursor=" + urllib.parse.quote(cursor, safe="") if cursor else ""), token
        )
        for row in page["items"]:
            if row["kind"] != "tool":
                continue
            step = {"tool": row["name"], "status": row["status"]}
            code = row.get("errorCode")
            if isinstance(code, str) and re.fullmatch(r"[A-Za-z0-9_-]{1,64}", code):
                step["errorCode"] = code
            if row["name"] in {"write_file", "read_file", "publish_output"}:
                # Keep the match, never an arbitrary workspace path supplied by the model.
                step["reportPath"] = row.get("workspacePath") == REPORT_PATH
            items.append(step)
        cursor = page.get("nextCursor")
        if not cursor:
            return list(reversed(items))


def ledger(runtime, token, pg, task, rates):
    task_id = str(uuid.UUID(task["id"]))
    query = f"""
      SELECT json_build_object(
        'attempts', (SELECT json_agg(tool_name ORDER BY created_at, id) FROM agent_tool_calls
                     WHERE task_id='{task_id}' AND call_kind='tool_attempt'),
        'reads', (SELECT json_agg(DISTINCT document_id) FROM agent_conversation_document_reads
                  WHERE task_id='{task_id}'),
        'usage', (SELECT json_build_object('calls',count(*), 'settled',count(*) FILTER (WHERE settled),
                    'input',CASE WHEN count(input_tokens)=count(*) THEN sum(input_tokens) END,
                    'cached',CASE WHEN count(cached_tokens)=count(*) THEN sum(cached_tokens) END,
                    'output',sum(charged_output) FILTER (WHERE settled))
                  FROM agent_model_calls WHERE task_id='{task_id}')
      )"""
    data = json.loads(runtime.sql(pg, query))
    trace = tool_history(runtime, token, task_id)
    usage = task.get("executionUsage") or {}
    return {
        "trace": trace,
        "tools": data["attempts"] or [],
        "failedTools": [row["tool"] for row in trace if row["status"] in ("failed", "needs_correction")],
        "readIds": data["reads"] or [],
        "usage": costs(data["usage"], rates),
        "attempts": usage.get("modelAttempts", 0),
        "toolAttempts": usage.get("toolAttempts"),
        "toolCharges": task.get("toolCalls"),
        "modelRequests": task.get("modelRequests"),
        "activeMillis": usage.get("activeMillis"),
    }


def text(node):
    if isinstance(node, list):
        return "".join(map(text, node))
    if isinstance(node, dict):
        return node.get("text", "") + text(node.get("content", []))
    return ""


def exact_edit(before, after):
    old, new = (d["content"]["editor"]["content"] for d in (before, after))
    if len(new) != 3 or old[0] != new[0] or old[2] != new[2]:
        return False
    block = new[1]
    return (
        before["title"] == after["title"]
        and after["revision"] == before["revision"] + 1
        and old[1]["attrs"] == block.get("attrs")
        and block["type"] == "paragraph"
        and text(block) == "通知采用异步队列。"
        and all(n["type"] == "text" and not n.get("marks") for n in block["content"])
    )


def snapshot(runtime, token):
    return {
        d["id"]: runtime.call("GET", "/api/v1/documents/" + d["id"], token)
        for d in runtime.call("GET", "/api/v1/documents", token)
    }


def review_references(task, docs, reads):
    """Keep out-of-fixture reads visible. Measure reply links independently of UI receipt cards."""
    answer = task.get("answer") or ""
    links = set(re.findall(r"\]\((dontskb-(?:material|ref):[^)\s]+)\)", answer))
    targets = {
        "dontskb-ref:doc:" + p["receipt"]["targetId"]
        for p in task.get("proposals", [])
        if p["status"] == "applied" and p.get("receipt") and p["kind"] in {"document_edit", "document_create"}
    }
    targets.update(
        f"dontskb-ref:output:{task['id']}/{out['id']}"
        for out in task.get("workspaceOutputs", [])
        if out["role"] == "output"
    )
    return {
        "read": [key for key, d in docs.items() if d["id"] in reads],
        "unexpectedReads": sorted(set(reads) - {d["id"] for d in docs.values()}),
        "inlineLinks": len(links),
        "linkedDeliveries": len(targets & links),
        "deliveryTargets": len(targets),
    }


def inspect_writes(before, after, task, docs):
    names = {d["id"]: key for key, d in docs.items()}
    changed = [
        i
        for i in sorted(before.keys() | after.keys())
        if i not in before
        or i not in after
        or any(before[i][k] != after[i][k] for k in ("revision", "title", "content"))
    ]
    proposals = task.get("proposals", [])
    facts = {
        "changes": [names.get(i, "created" if i not in before else "other") for i in changed],
        "proposals": [p["status"] for p in proposals],
    }
    if len(changed) == 1 and changed[0] in after:
        key = changed[0]
        doc = after[key]
        receipt = (proposals[0].get("receipt") or {}) if len(proposals) == 1 else {}
        facts.update(
            receiptVerified=receipt.get("targetId") == key and receipt.get("revision") == doc["revision"],
            revision=doc["revision"],
        )
        if key not in before:
            body = doc["content"]["editor"]
            links = [node["attrs"]["href"] for node in _links(body) if "href" in node.get("attrs", {})]
            paragraphs = [text(block) for block in body["content"]]
            facts.update(createdTitle=doc["title"], text="\n".join([*paragraphs, *links]))
        elif names.get(key) == "note":
            facts.update(
                exactEdit=exact_edit(before[key], doc),
                priorRevision=before[key]["revision"],
                text="\n".join(text(block) for block in doc["content"]["editor"]["content"]),
            )
    return facts


def _links(node):
    yield from node.get("marks", [])
    for child in node.get("content", []):
        yield from _links(child)


def inspect_outputs(runtime, token, task):
    outputs = task.get("workspaceOutputs", [])
    facts = {"outputs": [out["fileName"] for out in outputs]}
    if len(outputs) == 1 and outputs[0]["fileName"] == "pi-report.md":
        out = outputs[0]
        path = "/api/v1/assets/" + str(uuid.UUID(out["assetId"])) + "/content"
        request = urllib.request.Request(
            runtime.origin + path, headers={"Authorization": "Bearer " + token}
        )
        with urllib.request.urlopen(request, timeout=15) as response:
            data = response.read(6 * 1024 * 1024 + 1)
        digest = hashlib.sha256(data).hexdigest()
        facts.update(
            text=data.decode("utf-8"),
            sha256=digest,
            bytes=len(data),
            verifiedDownload=0 < len(data) == out["size"]
            and digest == out["sha256"]
            and out["role"] == "output",
        )
    return facts
