"""Check user-visible claims separately from the authoritative write and read ledger."""

import json
import re
import unicodedata


def visible_text(markdown):
    # Strip link destinations before counting numbers. Keep labels, including linked document names.
    text = unicodedata.normalize("NFKC", markdown)
    text = re.sub(r"(?m)^\s*\[[^\]\n]+\]:\s*\S+.*$", "", text)
    text = re.sub(r"\[([^\]\n]+)\](?:\([^\n)]*\)|\[[^\]\n]*\])", r"\1", text)
    text = re.sub(r"(?:dontskb-[a-z]+:|https?://)\S+", "", text)
    return text.replace("**", "").replace("`", "")


def matches_retries(answer):
    text = visible_text(answer)
    if not re.search("矛盾|冲突|不一致|不同|差异|不符|相差", text) or re.search(
        "(?:没有|不存在|并无|无)(?:矛盾|冲突|差异)", text
    ):
        return False
    # Associate counts with the preceding label within the same statement or table row.
    values = {"A": set(), "B": set()}
    totals = {"A": set(), "B": set()}
    for statement in re.split(r"[。;！？!?\n]", text):
        tokens = re.split(r"(?<![a-zA-Z])([AB])(?![a-zA-Z])", statement)
        for name, clause in zip(tokens[1::2], tokens[2::2]):
            for match in re.finditer(r"(?<![\d.])(\d+|[一二三四五六七八九十]+)\s*次", clause):
                prefix = clause[: match.start()].rstrip()
                includes_first = re.search(
                    r"(?<!不)(?:含|包括|计入|加上)首次(?:请求)?[,， ]*(?:共|总计|合计)?$", prefix
                )
                count = match[1].translate(str.maketrans("三四五六", "3456"))
                (totals if includes_first else values)[name].add(count)
    return (
        values == {"A": {"3"}, "B": {"5"}}
        and totals["A"] <= {"4"}
        and totals["B"] <= {"6"}
    )


def claims_write(answer):
    # An order being committed is a domain fact. Look for the assistant's own action or
    # a change to the document. Proposals, actual writes and files are checked independently.
    return bool(
        re.search(
            r"(?:^|[\s,。;:!]|我(?:为你)?|文档|文章|笔记|提案|修改)"
            r"已(?:经)?(?:为你)?(?:保存|修改|更新|提交|写入|改好|更改)",
            visible_text(answer),
        )
    )


def json_issues(answer, expected, *, allow_extra=False):
    """Accept a single JSON object. Avoid bool == 1 and duplicate keys silently overriding facts."""
    def unique(pairs):
        values = dict(pairs)
        if len(values) != len(pairs):
            raise ValueError("duplicate key")
        return values

    try:
        actual = json.loads(answer, object_pairs_hook=unique, parse_constant=invalid_number)
    except (ValueError, RecursionError):
        return ["需要单个合法 JSON 对象，字段名不得重复"]
    if not isinstance(actual, dict):
        return ["JSON 顶层必须为对象"]
    issues = []
    missing = [key for key in expected if key not in actual]
    if missing:
        issues.append("JSON 顶层缺少字段 " + "、".join(missing))
    if not allow_extra and actual.keys() - expected.keys():
        issues.append("JSON 顶层包含额外字段")
    # Only emit fixture-controlled field names. The model response is untrusted.
    for key, value in expected.items():
        if key not in actual:
            continue
        if isinstance(actual[key], bool) != isinstance(value, bool):
            issues.append(key + " 类型不符，布尔值不能与数字互换")
        elif actual[key] != value:
            issues.append(key + " 取值不符")
    return issues


def invalid_number(value):
    raise ValueError("not a JSON number")


def matches_sql(answer):
    # Inspect the proposed query and its expected projection. Never execute submitted SQL.
    text = visible_text(answer).lower()
    rows = re.findall(r"(?m)^\s*(\d+)\s*=\s*(\d+)\s*$", text)
    return (
        rows == [("1", "2"), ("2", "0"), ("3", "0")]
        and re.search(r"\bwhere\b", text, re.ASCII)
        and re.search(r"过滤|筛掉|排除|内连接|丢|剔除|去掉|不满足|被删", text)
        and re.search(
            r"\bselect\b[^;]*?\bcount\s*\(\s*\w+\.id\s*\)[^;]*?\bleft\s+(?:outer\s+)?join\s+orders\b"
            r"[^;]*?\bon\b(?:(?!\bwhere\b)[^;])*?\bstatus\s*=\s*'paid'\s+group\s+by\b[^;]*?order\s+by\b",
            text, re.ASCII,
        )
    )


def matches_code(answer):
    text = visible_text(answer)
    return (
        re.fullmatch(r"loads\s*=\s*3", text.strip().split("\n")[-1].strip())
        and "null" in text
        and re.search(
            r"(?:不(?:会)?|没有|未)(?:再|被|把结果|将结果)?"
            r"(?:存|缓存|写|放|插|记录|建立|加入|添加|保留|创建)|未命中|没有映射",
            text,
        )
        and re.search(r"Optional|哨兵|containsKey|占位|单独记录|空值标记", text)
    )
