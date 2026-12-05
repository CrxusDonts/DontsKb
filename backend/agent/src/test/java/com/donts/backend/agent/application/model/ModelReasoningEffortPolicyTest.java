package com.donts.backend.agent.application.model;

import static org.assertj.core.api.Assertions.assertThat;

import com.donts.backend.agent.application.model.ModelReasoningEffortPolicy.GeminiThinkingMode;
import com.donts.backend.agent.application.model.ModelReasoningEffortPolicy.ResolvedEfforts;
import java.util.List;
import java.util.Set;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;

class ModelReasoningEffortPolicyTest {
  @ParameterizedTest
  @ValueSource(
      strings = {
        "gpt-5.2-pro",
        "gpt-5.4-pro",
        "gpt-5.5-pro",
        "gpt-5.6-luna-pro",
        "gpt-6-astra-pro",
        "gpt-6.1-sol-pro",
        "openai/gpt-5.4-pro-2026-03-01:free"
      })
  void openAiProFlagshipsInferMediumHighXhigh(String modelName) {
    ResolvedEfforts resolved = ModelReasoningEffortPolicy.resolve("responses", modelName, null);
    assertThat(resolved.efforts()).containsExactly("medium", "high", "xhigh");
    assertThat(resolved.source()).isEqualTo(ModelReasoningEffortPolicy.SOURCE_INFERRED);
    assertThat(resolved.geminiMode()).isEqualTo(GeminiThinkingMode.UNSUPPORTED);
  }

  @ParameterizedTest
  @ValueSource(
      strings = {
        "gpt-5.2",
        "gpt-5.2-codex",
        "gpt-5.3-codex",
        "gpt-5.4",
        "gpt-5.5",
        "gpt-5.6-luna",
        "gpt-6-astra",
        "gpt-6.1-sol",
        "gpt-5.1-codex-max",
        "gpt-astra-latest",
        "gpt-luna-latest",
        "gpt-sol-latest",
        "gpt-terra-latest",
        "gpt-daybreak-blue-latest",
        "openai/gpt-5-4:free"
      })
  void openAiGpt52PlusAndCodenamesInferLowThroughXhigh(String modelName) {
    ResolvedEfforts resolved =
        ModelReasoningEffortPolicy.resolve("responses", modelName, List.of());
    assertThat(resolved.efforts()).containsExactly("low", "medium", "high", "xhigh");
    assertThat(resolved.source()).isEqualTo(ModelReasoningEffortPolicy.SOURCE_INFERRED);
  }

  @ParameterizedTest
  @ValueSource(
      strings = {
        "gpt-5",
        "gpt-5-mini",
        "gpt-5-nano",
        "gpt-5-pro",
        "gpt-5.1",
        "gpt-5.1-codex",
        "gpt-5.1-codex-mini",
        "gpt-5.4-mini",
        "gpt-5.4-nano",
        "o3",
        "o3-mini",
        "o3-pro",
        "o4-mini",
        "o4-mini-2025-04-16",
        "o1",
        "o1-2024-12-17",
        "o1-pro"
      })
  void openAiStandardReasoningModelsInferLowMediumHigh(String modelName) {
    ResolvedEfforts resolved = ModelReasoningEffortPolicy.resolve("responses", modelName, null);
    assertThat(resolved.efforts()).containsExactly("low", "medium", "high");
    assertThat(resolved.source()).isEqualTo(ModelReasoningEffortPolicy.SOURCE_INFERRED);
  }

  @ParameterizedTest
  @ValueSource(
      strings = {
        "gemini-4-neon",
        "gemini-4-hydrogen",
        "gemini-4-carbon",
        "gemini-5-pro",
        "gemini-neon-latest",
        "gemini-carbon-latest",
        "gemini-hydrogen-latest",
        "gemini-3-flash-preview",
        "gemini-3.1-pro-preview",
        "gemini-3.1-pro-preview-customtools",
        "gemini-3.6-flash",
        "gemini-flash-latest",
        "gemini-pro-latest",
        "google/gemini-3.1-pro-preview:thinking"
      })
  void gemini3And4ModelsInferLowMediumHighAndThinkingLevelAcrossBothStyles(String modelName) {
    for (String style : List.of("gemini", "responses")) {
      ResolvedEfforts resolved = ModelReasoningEffortPolicy.resolve(style, modelName, List.of());
      assertThat(resolved.efforts()).containsExactly("low", "medium", "high");
      assertThat(resolved.source()).isEqualTo(ModelReasoningEffortPolicy.SOURCE_INFERRED);
      assertThat(resolved.geminiMode()).isEqualTo(GeminiThinkingMode.THINKING_LEVEL);
    }
    assertThat(ModelReasoningEffortPolicy.geminiThinkingMode(modelName))
        .isEqualTo(GeminiThinkingMode.THINKING_LEVEL);
  }

  @ParameterizedTest
  @ValueSource(
      strings = {
        "gemini-3.1-flash-lite",
        "gemini-3.1-flash-lite-preview",
        "gemini-3.5-flash-lite",
        "gemini-flash-lite-latest"
      })
  void gemini3FlashLiteInfersMinimalThroughHighAndThinkingLevel(String modelName) {
    ResolvedEfforts resolved = ModelReasoningEffortPolicy.resolve("gemini", modelName, null);
    assertThat(resolved.efforts()).containsExactly("minimal", "low", "medium", "high");
    assertThat(resolved.source()).isEqualTo(ModelReasoningEffortPolicy.SOURCE_INFERRED);
    assertThat(resolved.geminiMode()).isEqualTo(GeminiThinkingMode.THINKING_LEVEL);
  }

  @ParameterizedTest
  @ValueSource(strings = {"gemini-2.5-flash", "gemini-2.5-flash-lite", "gemini-2-5-flash-preview"})
  void gemini25FlashInfersNoneLowMediumHighAndThinkingBudget(String modelName) {
    for (String style : List.of("gemini", "responses")) {
      ResolvedEfforts resolved = ModelReasoningEffortPolicy.resolve(style, modelName, null);
      assertThat(resolved.efforts()).containsExactly("none", "low", "medium", "high");
      assertThat(resolved.source()).isEqualTo(ModelReasoningEffortPolicy.SOURCE_INFERRED);
      assertThat(resolved.geminiMode()).isEqualTo(GeminiThinkingMode.THINKING_BUDGET);
    }
  }

  @ParameterizedTest
  @ValueSource(strings = {"gemini-2.5-pro", "gemini-2.5-pro-preview", "google/gemini-2.5-pro"})
  void gemini25ProInfersLowMediumHighWithoutNoneAndThinkingBudget(String modelName) {
    ResolvedEfforts resolved = ModelReasoningEffortPolicy.resolve("gemini", modelName, null);
    assertThat(resolved.efforts()).containsExactly("low", "medium", "high");
    assertThat(resolved.source()).isEqualTo(ModelReasoningEffortPolicy.SOURCE_INFERRED);
    assertThat(resolved.geminiMode()).isEqualTo(GeminiThinkingMode.THINKING_BUDGET);
  }

  @ParameterizedTest
  @ValueSource(
      strings = {
        "claude-opus-4-5",
        "claude-opus-4-6",
        "claude-opus-4.6",
        "claude-sonnet-4-6",
        "claude-sonnet-4.5",
        "claude-haiku-4-5-20251001",
        "claude-haiku-4.5",
        "claude-fable-5",
        "claude-mythos-5.1",
        "claude-opus-5",
        "claude-haiku-5.5",
        "claude-opus-latest",
        "claude-sonnet-latest",
        "claude-fable-latest",
        "deepseek-r1-0528",
        "deepseek-r2",
        "deepseek-reasoner",
        "deepseek-v3.2",
        "deepseek-v3.2-exp",
        "deepseek-v4-pro",
        "deepseek-v4.1-flash",
        "deepseek-pro-latest",
        "deepseek-flash-latest",
        "qwen3-32b",
        "qwen/qwen3.7-plus:batch",
        "qwen/qwen4-35b-a3b",
        "qwq-32b"
      })
  void claudeDeepSeekAndQwenReasoningModelsInferLowMediumHighOnResponsesOnly(String modelName) {
    ResolvedEfforts responses = ModelReasoningEffortPolicy.resolve("responses", modelName, null);
    assertThat(responses.efforts()).containsExactly("low", "medium", "high");
    assertThat(responses.source()).isEqualTo(ModelReasoningEffortPolicy.SOURCE_INFERRED);

    ResolvedEfforts gemini = ModelReasoningEffortPolicy.resolve("gemini", modelName, null);
    assertThat(gemini.efforts()).isEmpty();
    assertThat(gemini.source()).isEqualTo(ModelReasoningEffortPolicy.SOURCE_NONE);
  }

  @ParameterizedTest
  @ValueSource(
      strings = {
        "gpt-4o",
        "gpt-4o-mini",
        "gpt-4.1",
        "gpt-4-turbo",
        "gpt-3.5-turbo-16k",
        "gpt-5.2-chat",
        "gpt-chat-latest",
        "gpt-5-image",
        "gpt-5.4-image-2",
        "gpt-audio",
        "o1-mini",
        "o1-preview",
        "o1-preview-2024-09-12",
        "gemini-1.5-pro",
        "gemini-2.0-flash",
        "gemini-2.5-flash-image",
        "gemini-2.5-flash-preview-tts",
        "gemini-3-pro-image-preview",
        "gemini-3.1-flash-lite-image",
        "gemini-3.1-flash-live-preview",
        "gemini-nano-banana-2.1",
        "gemini-omni-1.1-flash",
        "claude-3-5-sonnet",
        "claude-3-opus",
        "deepseek-chat",
        "deepseek-chat-v3-0324",
        "deepseek-chat-v3.1",
        "deepseek-v2",
        "deepseek-coder",
        "qwen3-30b-a3b-instruct-2507",
        "qwen3-coder-30b-a3b-instruct",
        "qwen2.5-vl-72b-instruct",
        "qwen-2.5-72b-instruct",
        "qwen-vl-ocr",
        "text-embedding-3-large",
        "omni-moderation-latest",
        "gpt-4o-realtime-preview",
        "gpt-4o-transcribe"
      })
  void explicitNonReasoningModelsAreExcluded(String modelName) {
    for (String style : List.of("responses", "gemini")) {
      ResolvedEfforts resolved = ModelReasoningEffortPolicy.resolve(style, modelName, List.of());
      assertThat(resolved.efforts()).as("%s (%s)", modelName, style).isEmpty();
      assertThat(resolved.source()).isEqualTo(ModelReasoningEffortPolicy.SOURCE_NONE);
      assertThat(resolved.geminiMode()).isEqualTo(GeminiThinkingMode.UNSUPPORTED);
    }
  }

  @ParameterizedTest
  @ValueSource(
      strings = {"my-private-model", "llama-4-scout", "mistral-large-4", "claude-haiku-4.0"})
  void unknownModelsReturnEmptyNone(String modelName) {
    ResolvedEfforts resolved = ModelReasoningEffortPolicy.resolve("responses", modelName, null);
    assertThat(resolved.efforts()).isEmpty();
    assertThat(resolved.source()).isEqualTo(ModelReasoningEffortPolicy.SOURCE_NONE);
  }

  @Test
  void tier1ConfiguredEffortsOverrideInferenceAndPreserveCanonicalOrder() {
    ResolvedEfforts resolved =
        ModelReasoningEffortPolicy.resolve(
            "responses", "gpt-4o", Set.of("HIGH", " low ", "minimal", "low"));
    assertThat(resolved.efforts()).containsExactly("minimal", "low", "high");
    assertThat(resolved.source()).isEqualTo(ModelReasoningEffortPolicy.SOURCE_CONFIGURED);
  }

  @ParameterizedTest
  @CsvSource({"none,0", "minimal,1024", "low,2048", "medium,8192", "high,24576"})
  void gemini25BudgetTableMatchesSpecification(String effort, int expectedBudget) {
    assertThat(ModelReasoningEffortPolicy.geminiThinkingBudget(effort)).isEqualTo(expectedBudget);
  }

  @Test
  void geminiBudgetRejectsUnsupportedEffortsAndAllowedEffortsRespectProtocolAndModel() {
    assertThat(ModelReasoningEffortPolicy.geminiThinkingBudget("xhigh")).isNull();
    assertThat(ModelReasoningEffortPolicy.geminiThinkingBudget("max")).isNull();
    assertThat(ModelReasoningEffortPolicy.geminiThinkingBudget(null)).isNull();

    assertThat(ModelReasoningEffortPolicy.allowedEfforts("responses", "any-model"))
        .containsExactly("none", "minimal", "low", "medium", "high", "xhigh", "max");
    assertThat(ModelReasoningEffortPolicy.allowedEfforts("gemini", "gemini-3.1-pro"))
        .containsExactly("minimal", "low", "medium", "high", "xhigh");
    assertThat(ModelReasoningEffortPolicy.allowedEfforts("gemini", "gemini-2.5-pro"))
        .containsExactly("low", "medium", "high");
    assertThat(ModelReasoningEffortPolicy.allowedEfforts("gemini", "gemini-2.5-flash"))
        .containsExactly("none", "minimal", "low", "medium", "high");
    assertThat(ModelReasoningEffortPolicy.allowedEfforts("gemini", "gemini-2.0-flash")).isEmpty();
    assertThat(ModelReasoningEffortPolicy.allowedEfforts("gemini", "gemini-2.5-flash-image"))
        .isEmpty();
  }

  @Test
  void compactionEffortUnifiesDowngradeAndRespectsModelMinimumFloor() {
    assertThat(ModelReasoningEffortPolicy.compactionEffort(null, List.of("low", "high"))).isNull();
    assertThat(ModelReasoningEffortPolicy.compactionEffort("none", List.of("none", "low", "high")))
        .isEqualTo("none");
    assertThat(
            ModelReasoningEffortPolicy.compactionEffort(
                "minimal", List.of("minimal", "low", "high")))
        .isEqualTo("minimal");
    assertThat(ModelReasoningEffortPolicy.compactionEffort("low", List.of("low", "medium", "high")))
        .isEqualTo("low");
    assertThat(
            ModelReasoningEffortPolicy.compactionEffort("medium", List.of("low", "medium", "high")))
        .isEqualTo("low");
    assertThat(
            ModelReasoningEffortPolicy.compactionEffort("high", List.of("low", "medium", "high")))
        .isEqualTo("low");
    assertThat(
            ModelReasoningEffortPolicy.compactionEffort(
                "xhigh", List.of("low", "medium", "high", "xhigh")))
        .isEqualTo("low");
    assertThat(ModelReasoningEffortPolicy.compactionEffort("max", List.of())).isEqualTo("low");
    // gpt-5.4-pro 不支持 low，必须保底返回 medium。
    assertThat(
            ModelReasoningEffortPolicy.compactionEffort(
                "xhigh", List.of("medium", "high", "xhigh")))
        .isEqualTo("medium");
    assertThat(
            ModelReasoningEffortPolicy.compactionEffort("high", List.of("medium", "high", "xhigh")))
        .isEqualTo("medium");
  }
}
