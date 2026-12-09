#!/usr/bin/env python3
"""从 models.dev 与 OpenRouter 拉取并生成后端内嵌模型上下文窗口快照。"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import pathlib
import re
import sys
import urllib.request
from typing import Any

MODELS_DEV_URL = "https://models.dev/api.json"
OPENROUTER_MODELS_URL = "https://openrouter.ai/api/v1/models"

MIN_CONTEXT_WINDOW = 8_192
MAX_CONTEXT_WINDOW = 4_000_000
MIN_MAX_OUTPUT_TOKENS = 1_024
MAX_MAX_OUTPUT_TOKENS = 1_048_576
SUSPICIOUS_OPENROUTER_WINDOW_THRESHOLD = 500_000
SUSPICIOUS_OPENROUTER_OUTPUT_RATIO = 0.85

DEFAULT_OUTPUT = (
    pathlib.Path(__file__).resolve().parents[1]
    / "agent"
    / "src"
    / "main"
    / "resources"
    / "agent-models"
    / "context-windows.json"
)

# 一手官方 provider（按优先级排序；优先决定对应品牌裸模型名的权威窗口）。
AUTHORITATIVE_MODELS_DEV_PROVIDERS: tuple[str, ...] = (
    "openai",
    "anthropic",
    "google",
    "deepseek",
    "alibaba",
    "alibaba-cn",
    "zhipuai",
    "moonshotai",
    "minimax",
    "xai",
    "mistral",
    "xiaomi",
    "volces",
    "tencent-tokenhub",
    "meta",
)

# 已知品牌裸名前缀与权威 provider 的归属映射，避免转售 provider 覆盖原厂定义。
BRAND_OWNER_PREFIXES: tuple[tuple[str, tuple[str, ...]], ...] = (
    ("gpt-", ("openai",)),
    ("chatgpt-", ("openai",)),
    ("o1", ("openai",)),
    ("o3", ("openai",)),
    ("o4", ("openai",)),
    ("claude-", ("anthropic",)),
    ("gemini-", ("google",)),
    ("gemma-", ("google",)),
    ("deepseek-", ("deepseek",)),
    ("qwen", ("alibaba", "alibaba-cn")),
    ("qwq", ("alibaba", "alibaba-cn")),
    ("glm-", ("zhipuai",)),
    ("kimi-", ("moonshotai",)),
    ("minimax-", ("minimax",)),
    ("grok-", ("xai",)),
    ("mistral", ("mistral",)),
    ("ministral", ("mistral",)),
    ("devstral", ("mistral",)),
    ("codestral", ("mistral",)),
    ("pixtral", ("mistral",)),
    ("mimo-", ("xiaomi",)),
    ("hy", ("tencent-tokenhub", "tencent")),
    ("hunyuan", ("tencent-tokenhub", "tencent")),
    ("seed-", ("volces", "bytedance-seed", "bytedance")),
    ("doubao-", ("volces", "bytedance-seed", "bytedance")),
    ("llama-", ("meta", "meta-llama")),
)

NON_CHAT_KEYWORDS = (
    "embedding",
    "text-embedding",
    "whisper",
    "tts-",
    "dall-e",
    "moderation",
    "transcribe",
    "sora",
    "lyria",
    "imagen",
    "veo-",
)

SKIP_EXACT_IDS = {
    "openrouter/auto",
    "openrouter/free",
    "openrouter/bodybuilder",
    "switchpoint/router",
}

DATE_OR_SIMPLE_VARIANT_RE = re.compile(r":[a-z0-9_-]+$")


def _valid_int_in_range(value: Any, min_val: int, max_val: int) -> int | None:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    ivalue = int(value)
    if ivalue != value:
        return None
    if min_val <= ivalue <= max_val:
        return ivalue
    return None


def _valid_window(value: Any) -> int | None:
    return _valid_int_in_range(value, MIN_CONTEXT_WINDOW, MAX_CONTEXT_WINDOW)


def _valid_output_limit(value: Any) -> int | None:
    return _valid_int_in_range(value, MIN_MAX_OUTPUT_TOKENS, MAX_MAX_OUTPUT_TOKENS)


def _is_suspicious_openrouter_output(output_tokens: int, context_window: int | None) -> bool:
    return (
        context_window is not None
        and context_window >= SUSPICIOUS_OPENROUTER_WINDOW_THRESHOLD
        and output_tokens >= context_window * SUSPICIOUS_OPENROUTER_OUTPUT_RATIO
    )


def _is_non_chat_model(model_id: str) -> bool:
    lower = model_id.lower()
    if lower in SKIP_EXACT_IDS:
        return True
    bare = lower.rsplit("/", 1)[-1]
    return any(keyword in bare for keyword in NON_CHAT_KEYWORDS)


def _strip_provider(model_id: str) -> str:
    return model_id.rsplit("/", 1)[-1]


def _strip_variant(model_id: str) -> str:
    return DATE_OR_SIMPLE_VARIANT_RE.sub("", model_id)


def _brand_matches_provider(bare_id: str, provider: str) -> bool:
    for prefix, owners in BRAND_OWNER_PREFIXES:
        if bare_id.startswith(prefix):
            return provider in owners
    return True


def _extract_models_dev(
    payload: dict[str, Any],
) -> tuple[dict[str, int], dict[str, int], dict[str, int], dict[str, int]]:
    """返回 (上下文裸名权威表, 上下文 scoped 表, 输出上限裸名权威表, 输出上限 scoped 表)。"""
    bare_official: dict[str, int] = {}
    scoped_official: dict[str, int] = {}
    bare_official_output: dict[str, int] = {}
    scoped_official_output: dict[str, int] = {}

    for provider in AUTHORITATIVE_MODELS_DEV_PROVIDERS:
        entry = payload.get(provider)
        if not isinstance(entry, dict):
            continue
        models = entry.get("models")
        if not isinstance(models, dict):
            continue
        for raw_id, meta in models.items():
            if not isinstance(raw_id, str) or not isinstance(meta, dict):
                continue
            model_id = raw_id.strip().lower()
            if not model_id or _is_non_chat_model(model_id):
                continue
            limit = meta.get("limit")
            if not isinstance(limit, dict):
                continue
            window = _valid_window(limit.get("context")) or _valid_window(limit.get("input"))
            output_limit = _valid_output_limit(limit.get("output"))
            if window is None and output_limit is None:
                continue

            bare = _strip_provider(model_id)
            if not _brand_matches_provider(bare, provider):
                continue
            scoped_id = model_id if "/" in model_id else f"{provider}/{bare}"
            if window is not None:
                scoped_official.setdefault(scoped_id, window)
                if ":" not in bare and len(bare) >= 2:
                    bare_official.setdefault(bare, window)
            if output_limit is not None:
                scoped_official_output.setdefault(scoped_id, output_limit)
                if ":" not in bare and len(bare) >= 2:
                    bare_official_output.setdefault(bare, output_limit)

    return bare_official, scoped_official, bare_official_output, scoped_official_output


def _extract_openrouter(
    payload: dict[str, Any],
) -> tuple[dict[str, int], dict[str, int], dict[str, int], dict[str, int]]:
    """返回 (基础模型上下文表, 变体模型上下文表, 基础模型输出上限表, 变体模型输出上限表)。"""
    base_scoped: dict[str, int] = {}
    variant_scoped: dict[str, int] = {}
    base_output_scoped: dict[str, int] = {}
    variant_output_scoped: dict[str, int] = {}

    items = payload.get("data")
    if not isinstance(items, list):
        return base_scoped, variant_scoped, base_output_scoped, variant_output_scoped

    for item in items:
        if not isinstance(item, dict):
            continue
        raw_id = item.get("id")
        if not isinstance(raw_id, str):
            continue
        model_id = raw_id.strip().lower()
        if not model_id or _is_non_chat_model(model_id):
            continue
        window = _valid_window(item.get("context_length"))
        if window is not None:
            if ":" in model_id:
                variant_scoped[model_id] = window
            else:
                base_scoped[model_id] = window

        top_provider = item.get("top_provider")
        raw_output = (
            top_provider.get("max_completion_tokens")
            if isinstance(top_provider, dict)
            else None
        )
        output_limit = _valid_output_limit(raw_output)
        if output_limit is not None and not _is_suspicious_openrouter_output(output_limit, window):
            if ":" in model_id:
                variant_output_scoped[model_id] = output_limit
            else:
                base_output_scoped[model_id] = output_limit

    return base_scoped, variant_scoped, base_output_scoped, variant_output_scoped


def _merge_catalog(
    bare_official: dict[str, int],
    scoped_official: dict[str, int],
    or_base: dict[str, int],
    or_variants: dict[str, int],
) -> dict[str, int]:
    merged: dict[str, int] = {}
    # 1. 先放入一手官方裸模型名（最高权威）
    merged.update(bare_official)

    # 2. 合并 OpenRouter 基础模型：若无裸名冲突则收录为裸名，有冲突则同时保留 provider/model 精确键
    or_bare_candidates: dict[str, set[int]] = {}
    for full_id, value in or_base.items():
        bare = _strip_provider(full_id)
        or_bare_candidates.setdefault(bare, set()).add(value)

    for full_id, value in or_base.items():
        bare = _strip_provider(full_id)
        if bare in merged:
            if merged[bare] != value:
                merged[full_id] = value
        elif len(bare) >= 2 and len(or_bare_candidates[bare]) == 1:
            merged[bare] = value
        else:
            merged[full_id] = value

    # 3. 仅当官方 scoped 条目与裸名数值不同时保留 provider/model 覆盖键
    for full_id, value in scoped_official.items():
        bare = _strip_provider(full_id)
        if bare not in merged:
            merged[full_id] = value
        elif merged[bare] != value:
            merged.setdefault(full_id, value)

    # 4. 仅当 :variant（如 :batch）的数值与基础模型不同时保留变体键
    for variant_id, value in or_variants.items():
        base_full = _strip_variant(variant_id)
        base_bare = _strip_provider(base_full)
        base_value = merged.get(base_full, merged.get(base_bare))
        if base_value != value:
            merged[variant_id] = value

    return dict(sorted(merged.items()))


def build_snapshot(
    models_dev_payload: dict[str, Any],
    openrouter_payload: dict[str, Any],
    updated_at: str | None = None,
) -> dict[str, Any]:
    """合并多源模型目录为去重、确定性排序的精简快照。"""
    (
        bare_official,
        scoped_official,
        bare_official_output,
        scoped_official_output,
    ) = _extract_models_dev(models_dev_payload)
    or_base, or_variants, or_out_base, or_out_variants = _extract_openrouter(openrouter_payload)

    sorted_models = _merge_catalog(bare_official, scoped_official, or_base, or_variants)
    sorted_max_output = _merge_catalog(
        bare_official_output, scoped_official_output, or_out_base, or_out_variants
    )
    return {
        "updatedAt": updated_at or dt.date.today().isoformat(),
        "sources": [MODELS_DEV_URL, OPENROUTER_MODELS_URL],
        "models": sorted_models,
        "maxOutputTokens": sorted_max_output,
    }


def fetch_json(url: str, timeout: int = 30) -> dict[str, Any]:
    req = urllib.request.Request(url, headers={"User-Agent": "DontsKb-ModelCatalogRefresh/1.0"})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Refresh embedded model context window catalog.")
    parser.add_argument(
        "--output",
        type=pathlib.Path,
        default=DEFAULT_OUTPUT,
        help="Target JSON output path.",
    )
    parser.add_argument(
        "--updated-at",
        type=str,
        default=None,
        help="Override updatedAt ISO date string (YYYY-MM-DD).",
    )
    args = parser.parse_args(argv)

    models_dev = fetch_json(MODELS_DEV_URL)
    openrouter = fetch_json(OPENROUTER_MODELS_URL)
    snapshot = build_snapshot(models_dev, openrouter, updated_at=args.updated_at)

    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(
        json.dumps(snapshot, indent=2, ensure_ascii=False) + "\n",
        encoding="utf-8",
    )
    print(
        f"Wrote {len(snapshot['models'])} model entries and "
        f"{len(snapshot['maxOutputTokens'])} maxOutputTokens entries to {args.output}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
