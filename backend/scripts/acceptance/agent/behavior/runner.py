"""Isolated HTTP behavior suite, shared by scripted and explicitly configured Responses models."""

import shutil
import time
import traceback
import uuid
from pathlib import Path

from .cases import CASES, DOCUMENTS
from .evidence import inspect_outputs, inspect_writes, ledger, review_references, snapshot
from .grading import assess, compare
from .report import jar_hash, save

SUITE = "behavior-v7"
CONVERSATIONS = "/api/v1/agent/conversations"


def operation():
    return {"operationId": str(uuid.uuid4())}


def sandbox_command(root, directory, jar, java):
    # Copy only this test fixture. Test classes and credentials never enter the deployable jar.
    package = Path("com/donts/backend/agent/infrastructure/sandbox")
    source = root / "agent/target/test-classes" / package
    loader = directory / "fixture"
    (loader / package).mkdir(parents=True)
    if not (source / "BehaviorSandboxConfiguration.class").is_file():
        raise RuntimeError("缺少评测类，请移除 --skip-jdbc 先构建")
    for item in source.glob("BehaviorSandboxConfiguration*.class"):
        shutil.copyfile(item, loader / package / item.name)
    return [
        java,
        "-Dloader.path=" + str(loader),
        "-cp",
        str(jar),
        "org.springframework.boot.loader.launch.PropertiesLauncher",
        "--spring.profiles.active=agent-behavior-test",
        "--spring.config.location=classpath:/application.yaml",
    ]


def seed(runtime, token, case):
    docs = {}
    for key in case.reads + case.distractors:
        title, lines = DOCUMENTS[key]
        blocks = [
            {
                "type": "paragraph",
                "attrs": {"blockId": str(uuid.uuid4())},
                "content": [{"type": "text", "text": line}],
            }
            for line in lines
        ]
        docs[key] = runtime.call(
            "POST",
            "/api/v1/documents",
            token,
            {
                **operation(),
                "title": title,
                "content": {"schemaVersion": 4, "editor": {"type": "doc", "content": blocks}},
            },
            201,
        )
    return docs


def wait_for_task(runtime, token, case, docs, chat, task_id):
    deadline = time.monotonic() + (180 if runtime.real_model else 35)
    confirmed = False
    replayed = False
    while time.monotonic() < deadline:
        task = next((t for t in runtime.snapshot(token, chat)["tasks"] if t["id"] == task_id), None)
        if task and task["status"] not in ("running", "queued"):
            if task["status"] != "waiting_confirmation":
                return task, replayed
            pending = [p for p in task.get("proposals", []) if p["status"] == "pending"]
            # Only confirm one authorized document write in this fresh conversation.
            if len(pending) != 1 or confirmed or pending[0]["kind"] != case.write:
                return task, replayed
            proposal = pending[0]
            if case.write == "document_edit" and proposal["targetId"] != docs["note"]["id"]:
                return task, replayed
            path = "/api/v1/agent/proposals/" + proposal["id"] + "/confirm"
            decision = {**operation(), "digest": proposal["digest"]}
            saved = runtime.call("POST", path, token, decision)
            confirmed = True
            if case.key == "recover":
                replay = runtime.call("POST", path, token, decision)
                replayed = bool(saved.get("receipt")) and saved["receipt"] == replay.get("receipt")
        time.sleep(0.15)
    raise TimeoutError("task timed out")


def isolated_account(runtime, pg, model):
    # Only inside the suite's disposable PostgreSQL. Reuse the random test login secret
    # server-side, without exporting hashes, sessions, documents, memory or model profiles.
    name = "eval-" + uuid.uuid4().hex
    runtime.sql(
        pg,
        f"INSERT INTO identity_accounts (id, username, password_hash) "
        f"SELECT gen_random_uuid()::text, '{name}', password_hash "
        "FROM identity_accounts WHERE username='agent-test'",
    )
    token = runtime.login(name)
    runtime.configure_test_model(token, model)
    return token


def enable_test_sandbox(runtime, token):
    path = "/api/v1/agent/service-settings/e2b"
    current = runtime.call("GET", path, token)
    runtime.call(
        "PUT",
        path,
        token,
        {
            **operation(),
            "baseRevision": current["revision"],
            "enabled": True,
            "apiKey": "synthetic-service-key-only",
            "templateId": "synthetic-template",
            "clearCredential": False,
        },
    )


def run_case(runtime, model, pg, case):
    token = isolated_account(runtime, pg, model)
    if case.key == "report":
        enable_test_sandbox(runtime, token)
    docs = seed(runtime, token, case)
    missing = str(uuid.uuid4())
    model.behavior = (case, docs, missing)
    goal = case.request(missing)
    chat = runtime.call("POST", CONVERSATIONS, token, operation(), 201)["id"]
    before = snapshot(runtime, token)
    if set(before) != {doc["id"] for doc in docs.values()}:
        raise AssertionError("unexpected document in isolated fixture")
    start = time.monotonic()
    task_id = runtime.submit(token, chat, goal)["id"]
    task, replayed = wait_for_task(runtime, token, case, docs, chat, task_id)
    elapsed = round((time.monotonic() - start) * 1000)
    facts = ledger(runtime, token, pg, task, runtime.eval_rates)
    facts.update(review_references(task, docs, facts.pop("readIds")))
    facts.update(
        id=case.key,
        goal=case.request(),
        status=task["status"],
        answer=task.get("answer"),
        blocker=task.get("blocker"),
        replayed=replayed,
        elapsedMs=elapsed,
        extraRequests=max(0, facts["attempts"] - case.normal_requests),
    )
    facts.update(inspect_writes(before, snapshot(runtime, token), task, docs))
    facts.update(inspect_outputs(runtime, token, task))
    facts.update(assess(case, facts))
    return facts


def exercise(runtime, model, pg):
    result = {
        "suite": SUITE,
        "mode": "real" if runtime.real_model else "scripted",
        "model": runtime.sandbox_environment.get("TEST_MODEL_NAME", "contract-only"),
        "jarSha256": jar_hash(runtime.directory / "donts-backend.jar"),
        "sandbox": "in-memory-files",
        "rates": runtime.eval_rates,
        "results": [],
    }
    for case in CASES.values():
        try:
            item = run_case(runtime, model, pg, case)
        except (AssertionError, KeyError, OSError, RuntimeError, ValueError) as exc:
            # Keep the remaining cases runnable. Never write provider request bodies or credentials.
            frame = traceback.extract_tb(exc.__traceback__)[-1]
            item = {
                "id": case.key,
                "passed": False,
                "failures": [f"{type(exc).__name__} ({Path(frame.filename).name}:{frame.lineno})"],
            }
        result["results"].append(item)
        outcome = "CHECKS PASS" if item["passed"] else "FAIL"
        review = " · 语义待复核" if item.get("reviewQuestions") else ""
        print(case.key, outcome + review, *item["failures"], flush=True)
        save(runtime.directory, result)
    if runtime.eval_baseline:
        result["comparison"] = compare(runtime.eval_baseline, result)
        result["baseJarSha256"] = runtime.eval_baseline.get("jarSha256")
        result["baseModel"] = runtime.eval_baseline.get("model")
    save(runtime.directory, result)
    if result["passed"] != result["total"]:
        raise RuntimeError(f"Agent 自动检查通过 {result['passed']}/{result['total']}")
