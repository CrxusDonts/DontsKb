"""Explicit live GitHub MCP acceptance. The model transport is deterministic."""

import json
import os
import re
import subprocess
import time
import uuid


MARKER = "GITHUB_MCP_ACCEPTANCE "
TITLE = "DontsKb MCP 联调验收 "
BODY = "自动验收记录，用于验证 DontsKb 原任务恢复和逐次写入确认。验收后关闭。"


def write_arguments(repository, marker, issue):
    owner, repo = repository.split("/")
    target = {"owner": owner, "repo": repo}
    if issue:
        return {
            **target,
            "method": "update",
            "issue_number": int(issue),
            "state": "closed",
        }
    return {**target, "method": "create", "title": TITLE + marker, "body": BODY}


def model(handler, payload):
    messages = payload["messages"]
    request = next(
        (
            re.search(
                r"GITHUB_MCP_ACCEPTANCE ([\w.-]+/[\w.-]+) ([a-f0-9]{12})(?: close ([1-9][0-9]*))?",
                str(m.get("content")),
            )
            for m in reversed(messages)
            if m.get("role") == "user" and MARKER in str(m.get("content"))
        ),
        None,
    )
    if not request:
        return False
    repository, marker, issue = request.groups()
    owner, repo = repository.split("/")
    receipts = {}
    for m in messages:
        if m.get("role") == "tool":
            value = m["content"]
            if isinstance(value, list):
                value = "".join(b.get("text", "") for b in value)
            receipts[m["tool_call_id"]] = value

    def call(key, tool, args):
        handler.emit(tool=(key, tool, args))
        return True

    if "grant" not in receipts:
        return call(
            "grant",
            "request_mcp_access",
            {
                "service": "github",
                "resource": repository,
                "reason": "查询仓库 Issue 并准备创建验收记录",
            },
        )
    assert json.loads(receipts["grant"])["status"] == "applied"
    if "reads" not in receipts:
        return call("reads", "list_connection_tools", {"query": "list_issues"})
    read = next(
        t for t in json.loads(receipts["reads"]) if t["toolName"] == "list_issues"
    )
    if "issues" not in receipts:
        args = handler.structured_input(
            payload,
            "query_connection",
            "args",
            {"owner": owner, "repo": repo, "perPage": 1},
        )
        return call(
            "issues",
            "query_connection",
            {"connectionId": read["connectionId"], "tool": "list_issues", **args},
        )
    assert json.loads(receipts["issues"])["material"]["id"]
    if "writes" not in receipts:
        return call("writes", "list_connection_actions", {"query": "issue_write"})
    write = next(
        t for t in json.loads(receipts["writes"]) if t["toolName"] == "issue_write"
    )
    if "create" not in receipts:
        values = write_arguments(repository, marker, issue)
        args = handler.structured_input(
            payload, "prepare_connection_action", "args", values
        )
        return call(
            "create",
            "prepare_connection_action",
            {"connectionId": write["connectionId"], "tool": "issue_write", **args},
        )
    receipt = handler.approval_receipt(receipts["create"], "mcp_action")
    assert receipt["externalResult"]
    handler.emit("已完成仓库查询并收到 GitHub 的 Issue 操作回执。")
    return True


def exercise(runtime, token, other):
    repo = os.environ["TEST_GITHUB_MCP_REPOSITORY"]
    if not re.fullmatch(r"[A-Za-z0-9-]+/[A-Za-z0-9_.-]+", repo):
        raise ValueError("Explicit owner/repo required")
    credential = os.environ["TEST_GITHUB_MCP_TOKEN"]
    marker = uuid.uuid4().hex[:12]
    close_issue = os.environ.get("TEST_GITHUB_MCP_CLOSE_ISSUE")

    def verify_gh(*args):
        return json.loads(
            subprocess.check_output(
                ["gh", "api", *args], env=runtime.environment, text=True, timeout=30
            )
        )

    if close_issue:
        if not re.fullmatch(r"[1-9][0-9]*", close_issue):
            raise ValueError("Invalid test issue number")
        existing = verify_gh(f"repos/{repo}/issues/{close_issue}")
        match = re.fullmatch(re.escape(TITLE) + r"([a-f0-9]{12})", existing["title"])
        assert (
            match
            and existing["body"] == BODY
            and existing["state"] == "open"
            and "pull_request" not in existing
        )
        marker = match.group(1)
    title = TITLE + marker

    def records():
        return [
            i
            for i in verify_gh(
                f"repos/{repo}/issues?state=all&sort=created&direction=desc&per_page=100"
            )
            if i["title"] == title and i["body"] == BODY and "pull_request" not in i
        ]

    api = "/api/v1/agent"
    chat = runtime.call(
        "POST", api + "/conversations", token, {"operationId": str(uuid.uuid4())}, 201
    )["id"]
    goal = MARKER + repo + " " + marker
    task = runtime.submit(
        token, chat, goal + (" close " + close_issue if close_issue else "")
    )
    waiting = runtime.task(token, chat, task["id"], "waiting_confirmation", 90)
    grant = next(p for p in waiting["proposals"] if p["kind"] == "mcp_access")
    path = api + "/proposals/" + grant["id"]
    assert (
        runtime.call("GET", path, token)["mcpAccess"]["suggestedResource"].lower()
        == repo.lower()
    )
    runtime.call("GET", path, other, status=404)
    c = runtime.call(
        "POST",
        api + "/connections",
        token,
        {
            "operationId": str(uuid.uuid4()),
            "profile": "github",
            "authMode": "bearer",
            "name": "GitHub 官方 MCP 验收",
            "credential": credential,
        },
    )
    verified = runtime.call("POST", api + "/connections/" + c["id"] + "/probe", token)
    assert verified["testedAt"] and not verified.get("errorCode"), (
        "GitHub MCP catalog probe failed"
    )
    assert {"issue_write", "list_issues"} <= {t["name"] for t in verified["tools"]}
    grant_body = {
        "operationId": str(uuid.uuid4()),
        "digest": grant["digest"],
        "connectionId": c["id"],
        "resource": repo,
    }
    for _ in range(2):
        assert (
            runtime.call("POST", path + "/authorize-mcp", token, grant_body)["status"]
            == "applied"
        )
    deadline = time.monotonic() + 90
    while time.monotonic() < deadline:
        snap = runtime.snapshot(token, chat)
        assert [t["id"] for t in snap["tasks"]] == [task["id"]]
        current = snap["tasks"][0]
        assert current["status"] not in {"failed", "blocked"}, str(
            current.get("blocker")
        )
        pending = next(
            (
                p
                for p in current["proposals"]
                if p["kind"] == "mcp_action" and p["status"] == "pending"
            ),
            None,
        )
        if pending:
            break
        time.sleep(0.25)
    else:
        raise AssertionError("Original task did not reach write approval")
    action = api + "/proposals/" + pending["id"]
    detail = runtime.call("GET", action, token)
    args = json.loads(detail["afterMarkdown"])
    assert args == write_arguments(repo, marker, close_issue)
    before = records()
    if close_issue:
        assert (
            len(before) == 1
            and before[0]["number"] == int(close_issue)
            and before[0]["state"] == "open"
        )
    else:
        assert not before, "Remote write happened before confirmation"
    decision = {"operationId": str(uuid.uuid4()), "digest": pending["digest"]}
    issued = None
    try:
        runtime.call("POST", action + "/confirm", token, decision)
        runtime.call("POST", action + "/confirm", token, decision)
        done = runtime.task(token, chat, task["id"], "completed", 120)
        receipt = next(
            p["receipt"] for p in done["proposals"] if p["id"] == pending["id"]
        )
        external = receipt["externalResult"]
        links = [item["uri"] for item in external.get("resources", [])]
        expected_url = re.compile(
            r"https://github\.com/" + re.escape(repo) + r"/issues/([1-9][0-9]*)",
            re.IGNORECASE,
        )
        ids = {
            int(match.group(1))
            for link in links
            if (match := expected_url.fullmatch(link))
        }
        assert len(ids) == 1, "GitHub receipt must link to the affected issue"
        number = ids.pop()
        assert not close_issue or number == int(close_issue)
        issued = verify_gh(f"repos/{repo}/issues/{number}")
        assert issued["title"] == title and issued["body"] == BODY
        state = "closed" if close_issue else "open"
        deadline = time.monotonic() + 40
        while time.monotonic() < deadline:
            rows = records()
            if (
                len(rows) == 1
                and rows[0]["number"] == number
                and rows[0]["state"] == state
            ):
                break
            time.sleep(1)
        else:
            raise AssertionError(
                "GitHub list did not converge to one matching issue in the expected state"
            )
        assert len(runtime.snapshot(token, chat)["tasks"]) == 1
    finally:
        # The REST list can lag a successful MCP response. Resolve only this run's marker.
        cleanup = [issued] if issued else records()
        deadline = time.monotonic() + 40
        while not cleanup and time.monotonic() < deadline:
            time.sleep(1)
            cleanup = records()
        for i in cleanup:
            if i["state"] == "open":
                assert (
                    verify_gh(
                        "--method",
                        "PATCH",
                        f"repos/{repo}/issues/{i['number']}",
                        "-f",
                        "state=closed",
                    )["state"]
                    == "closed"
                )
        runtime.call("DELETE", api + "/connections/" + c["id"], token)
    return {
        "realMcpVerified": True,
        "syntheticModel": True,
        "taskId": task["id"],
        "issue": issued["html_url"],
        "closed": True,
    }
