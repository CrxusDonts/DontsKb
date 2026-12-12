"""Opt-in only. No automatic environment or credential discovery."""

import math
from pathlib import Path
from urllib.parse import urlsplit


def configure(parser, args, runtime):
    if args.scenario != "behavior":
        if args.eval_model_file or args.eval_rates or args.eval_baseline or args.eval_case or args.eval_api_style:
            parser.error("--eval-* 只能与 --scenario behavior 一起使用")
        return
    from .cases import CASES
    runtime.eval_cases = (args.eval_case,) if args.eval_case else tuple(CASES)
    if args.eval_api_style and not args.eval_model_file:
        parser.error("--eval-api-style 只用于显式提供配置的真实模型")
    runtime.eval_api_style = args.eval_api_style or "responses"
    runtime.real_model = bool(args.eval_model_file)
    runtime.sandbox_environment = {}
    runtime.eval_rates = args.eval_rates
    runtime.eval_baseline = None
    if args.eval_model_file:
        from scripts.agent_config import read_agent_file

        path = Path(args.eval_model_file)
        if path.is_symlink() or not path.is_file() or path.stat().st_mode & 0o077:
            parser.error("评测模型配置必须是仅本人可读的独立文件（0600）")
        values = read_agent_file(path)
        for key in ("TEST_MODEL_NAME", "TEST_MODEL_BASE_URL", "TEST_MODEL_API_KEY"):
            if not values.get(key):
                parser.error("评测配置缺少 " + key)
            runtime.sandbox_environment[key] = values[key]
        endpoint = urlsplit(values["TEST_MODEL_BASE_URL"])
        if (
            not endpoint.hostname
            or endpoint.scheme != "https"
            or endpoint.username
            or endpoint.password
            or endpoint.query
            or endpoint.fragment
        ):
            parser.error("评测端点须使用不带凭据和查询参数的 HTTPS 地址")
    if args.eval_rates and (
        not runtime.real_model or any(not math.isfinite(x) or x < 0 for x in args.eval_rates)
    ):
        parser.error("只有真实模型可指定三个非负有限单价")
    if args.eval_baseline:
        from .report import load
        from .runner import SUITE

        try:
            runtime.eval_baseline = load(
                Path(args.eval_baseline), SUITE, "real" if runtime.real_model else "scripted", runtime.eval_cases
            )
        except (OSError, ValueError, KeyError, TypeError):
            parser.error("请提供相同模式、题目和场景版本的 report.json")
