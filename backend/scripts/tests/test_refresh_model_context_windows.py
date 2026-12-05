import unittest

from backend.scripts.refresh_model_context_windows import build_snapshot


class RefreshModelContextWindowsTest(unittest.TestCase):
    def test_merges_official_and_openrouter_catalogs_with_brand_precedence(self) -> None:
        models_dev = {
            "openai": {
                "models": {
                    "gpt-6.2-astra": {"limit": {"context": 1_050_000, "output": 128_000}},
                    "o3": {"limit": {"context": 200_000}},
                    "text-embedding-3-large": {"limit": {"context": 8_192}},
                }
            },
            "deepseek": {
                "models": {
                    "deepseek-v4-pro": {"limit": {"context": 1_048_576}},
                }
            },
            "alibaba-cn": {
                "models": {
                    "qwen4-max": {"limit": {"context": 1_000_000}},
                    # 转售别家品牌不应覆盖原厂也不应污染 scoped 键
                    "deepseek-v4-pro": {"limit": {"context": 1_000_000}},
                }
            },
        }
        openrouter = {
            "data": [
                {"id": "openai/gpt-6.2-astra", "context_length": 1_050_000},
                {"id": "openai/gpt-6.2-astra:batch", "context_length": 1_050_000},
                {"id": "qwen/qwen3.8-max-0902", "context_length": 1_000_000},
                {"id": "qwen/qwen3.8-max-0902:batch", "context_length": 262_144},
                {"id": "tencent/hy4", "context_length": 1_048_576},
                {"id": "z-ai/glm-5.4", "context_length": 1_048_576},
                {"id": "openrouter/auto", "context_length": 2_000_000},
                {"id": "vendor/too-small", "context_length": 4_096},
                {"id": "vendor/too-large", "context_length": 5_000_000},
            ]
        }

        snapshot = build_snapshot(models_dev, openrouter, updated_at="2026-12-05")
        models = snapshot["models"]

        self.assertEqual(snapshot["updatedAt"], "2026-12-05")
        # 原厂裸名与去重后的 OpenRouter 模型
        self.assertEqual(models["gpt-6.2-astra"], 1_050_000)
        self.assertEqual(models["o3"], 200_000)
        self.assertEqual(models["deepseek-v4-pro"], 1_048_576)
        self.assertEqual(models["qwen4-max"], 1_000_000)
        self.assertEqual(models["hy4"], 1_048_576)
        self.assertEqual(models["glm-5.4"], 1_048_576)
        # 与基础模型窗口相同的 :batch 和冗余 scoped 键会被去重
        self.assertNotIn("openai/gpt-6.2-astra", models)
        self.assertNotIn("openai/gpt-6.2-astra:batch", models)
        # 窗口不同的 :batch 变体会被保留
        self.assertEqual(models["qwen/qwen3.8-max-0902:batch"], 262_144)
        # 转售条目、非对话模型、路由伪模型和超范围窗口会被过滤
        self.assertNotIn("alibaba-cn/deepseek-v4-pro", models)
        self.assertNotIn("text-embedding-3-large", models)
        self.assertNotIn("openrouter/auto", models)
        self.assertNotIn("too-small", models)
        self.assertNotIn("too-large", models)

    def test_preserves_scoped_override_when_provider_differs_from_official(self) -> None:
        models_dev = {
            "zhipuai": {"models": {"glm-5.4": {"limit": {"context": 1_000_000}}}},
        }
        openrouter = {
            "data": [
                {"id": "z-ai/glm-5.4", "context_length": 1_048_576},
            ]
        }

        snapshot = build_snapshot(models_dev, openrouter, updated_at="2026-12-05")
        models = snapshot["models"]
        self.assertEqual(models["glm-5.4"], 1_000_000)
        self.assertEqual(models["z-ai/glm-5.4"], 1_048_576)


if __name__ == "__main__":
    unittest.main()
