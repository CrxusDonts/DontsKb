package com.donts.backend.agent.infrastructure.engine.model;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.donts.backend.agent.application.model.ModelContextWindowPolicy;
import com.donts.backend.agent.application.model.dto.ModelExecutionOptions;
import com.donts.backend.common.json.JsonUtils;
import com.google.genai.errors.ApiException;
import com.openai.errors.OpenAIServiceException;
import java.util.Optional;
import org.junit.jupiter.api.Test;

class ModelContextWindowsTest {
  @Test
  void validatesExplicitContextWindowTokensAndPreservesJsonCompatibility() {
    ModelExecutionOptions explicit =
        new ModelExecutionOptions("medium", 8_192, 180, "explicit", 128_000);
    assertThat(explicit.contextWindowTokens()).isEqualTo(128_000);

    String encoded = JsonUtils.toJson(explicit);
    assertThat(encoded).contains("\"contextWindowTokens\":128000");
    assertThat(JsonUtils.fromJson(encoded, ModelExecutionOptions.class)).isEqualTo(explicit);

    ModelExecutionOptions legacy =
        JsonUtils.fromJson(
            "{\"maxOutputTokens\":8192,\"requestTimeoutSeconds\":180,\"outputCapSource\":\"explicit\"}",
            ModelExecutionOptions.class);
    assertThat(legacy.contextWindowTokens()).isNull();
    assertThat(JsonUtils.toJson(legacy)).doesNotContain("contextWindowTokens");

    assertThatThrownBy(() -> new ModelExecutionOptions(null, 4_096, 180, "explicit", 8_191))
        .isInstanceOf(IllegalArgumentException.class);
    assertThatThrownBy(() -> new ModelExecutionOptions(null, 4_096, 180, "explicit", 4_000_001))
        .isInstanceOf(IllegalArgumentException.class);
    assertThatThrownBy(() -> new ModelExecutionOptions(null, 16_384, 180, "explicit", 16_384))
        .isInstanceOf(IllegalArgumentException.class);
  }

  @Test
  void infersHardWindowsAndProactiveThresholdsAcrossModelFamilies() {
    ModelExecutionOptions defaults = ModelExecutionOptions.defaults();
    int schema = 4_000;

    assertThat(ModelContextWindows.hardWindow("gemini-2.5-pro", defaults))
        .isEqualTo(ModelContextWindows.MILLION_WINDOW);
    assertThat(ModelContextWindows.hardWindow("models/gemini-2.5-flash", defaults))
        .isEqualTo(ModelContextWindows.MILLION_WINDOW);
    assertThat(ModelContextWindows.hardWindow("gpt-4.1-mini", defaults))
        .isEqualTo(ModelContextWindows.MILLION_WINDOW);
    assertThat(ModelContextWindows.proactiveTrigger("gemini-2.5-pro", defaults, schema))
        .isEqualTo(ModelContextWindows.AUTO_SOFT_CAP);
    assertThat(ModelContextWindows.proactiveTrigger("gpt-4.1", defaults, schema))
        .isEqualTo(ModelContextWindows.AUTO_SOFT_CAP);

    assertThat(ModelContextWindows.hardWindow("gpt-5", defaults))
        .isEqualTo(ModelContextWindows.HIGH_CONTEXT_WINDOW);
    assertThat(ModelContextWindows.hardWindow("o3-mini", defaults))
        .isEqualTo(ModelContextWindows.HIGH_CONTEXT_WINDOW);
    assertThat(ModelContextWindows.hardWindow("o4-mini", defaults))
        .isEqualTo(ModelContextWindows.HIGH_CONTEXT_WINDOW);
    assertThat(ModelContextWindows.proactiveTrigger("gpt-5", defaults, schema))
        .isEqualTo(ModelContextWindows.AUTO_SOFT_CAP);

    assertThat(ModelContextWindows.hardWindow("claude-sonnet-4", defaults))
        .isEqualTo(ModelContextWindows.CLAUDE_WINDOW);
    int expectedClaude = (int) Math.floor((200_000 - 16_384 - schema) * 0.78);
    assertThat(ModelContextWindows.proactiveTrigger("claude-sonnet-4", defaults, schema))
        .isEqualTo(expectedClaude);

    assertThat(ModelContextWindows.hardWindow("gpt-4o", defaults))
        .isEqualTo(ModelContextWindows.DEFAULT_WINDOW);
    assertThat(ModelContextWindows.hardWindow("unknown-custom-model", defaults))
        .isEqualTo(ModelContextWindows.DEFAULT_WINDOW);
    int expectedDefault = (int) Math.floor((128_000 - 16_384 - schema) * 0.78);
    assertThat(ModelContextWindows.proactiveTrigger(null, defaults, schema))
        .isEqualTo(expectedDefault);

    // 校验计量表分母诚实等于模型硬窗口（如 gemini-4-hydrogen = 1M，触发线仍保持 160k）。
    ModelContextWindowPolicy.ResolvedWindow hydrogenMeter =
        ModelContextWindowPolicy.resolveForMeter("gemini-4-hydrogen", defaults);
    assertThat(hydrogenMeter.hardWindowTokens()).isEqualTo(1_000_000);
    assertThat(hydrogenMeter.meterMaxTokens()).isEqualTo(1_000_000);
    assertThat(hydrogenMeter.triggerTokens()).isEqualTo(160_000);
    assertThat(hydrogenMeter.windowSource()).isEqualTo(ModelContextWindowPolicy.SOURCE_INFERRED);

    ModelContextWindowPolicy.ResolvedWindow explicitMeter =
        ModelContextWindowPolicy.resolveForMeter(
            "gemini-4-hydrogen", new ModelExecutionOptions(null, 16_384, 180, "explicit", 200_000));
    assertThat(explicitMeter.hardWindowTokens()).isEqualTo(200_000);
    assertThat(explicitMeter.meterMaxTokens()).isEqualTo(200_000);
    assertThat(explicitMeter.triggerTokens())
        .isEqualTo((int) Math.floor((200_000 - 16_384) * 0.80));
    assertThat(explicitMeter.windowSource()).isEqualTo(ModelContextWindowPolicy.SOURCE_CONFIGURED);
  }

  @Test
  void explicitWindowOverridesInferenceAndUsesEightyPercentTriggerWithoutSoftCap() {
    ModelExecutionOptions explicit =
        new ModelExecutionOptions(null, 8_192, 180, "explicit", 500_000);
    int schema = 2_000;
    assertThat(ModelContextWindows.hardWindow("gemini-2.5-pro", explicit, 100)).isEqualTo(500_000);
    int expected = (int) Math.floor((500_000 - 8_192 - schema) * 0.80);
    assertThat(ModelContextWindows.proactiveTrigger("gemini-2.5-pro", explicit, schema))
        .isEqualTo(expected);
    assertThat(ModelContextWindows.tailTokenBudget("gemini-2.5-pro", explicit, schema))
        .isEqualTo(ModelContextWindows.MAX_TAIL_TOKENS);

    ModelExecutionOptions small = new ModelExecutionOptions(null, 4_096, 180, "explicit", 32_000);
    assertThat(ModelContextWindows.tailTokenBudget("custom", small, 0))
        .isEqualTo((int) Math.floor((32_000 - 4_096) * 0.20));
    assertThat(ModelContextWindows.hardWindow("custom", ModelExecutionOptions.defaults(), 256))
        .isEqualTo(256);
  }

  @Test
  void detectsOpenAiAndGeminiContextOverflowAcrossCauseChainsWithoutMisclassifyingRateLimits() {
    OpenAIServiceException openAi413 = mock(OpenAIServiceException.class);
    when(openAi413.statusCode()).thenReturn(413);
    when(openAi413.code()).thenReturn(Optional.empty());
    assertThat(ContextOverflowDetector.isContextOverflow(new RuntimeException("wrap", openAi413)))
        .isTrue();

    OpenAIServiceException openAiCode = mock(OpenAIServiceException.class);
    when(openAiCode.statusCode()).thenReturn(400);
    when(openAiCode.code()).thenReturn(Optional.of("context_length_exceeded"));
    assertThat(ContextOverflowDetector.isContextOverflow(openAiCode)).isTrue();

    OpenAIServiceException openAi400Message = mock(OpenAIServiceException.class);
    when(openAi400Message.statusCode()).thenReturn(400);
    when(openAi400Message.code()).thenReturn(Optional.empty());
    when(openAi400Message.getMessage())
        .thenReturn("Your input exceeds the context window of this model.");
    assertThat(ContextOverflowDetector.isContextOverflow(openAi400Message)).isTrue();

    OpenAIServiceException openAi429 = mock(OpenAIServiceException.class);
    when(openAi429.statusCode()).thenReturn(429);
    when(openAi429.code()).thenReturn(Optional.of("rate_limit_exceeded"));
    when(openAi429.getMessage()).thenReturn("Rate limit reached for tokens per minute");
    assertThat(ContextOverflowDetector.isContextOverflow(openAi429)).isFalse();

    ApiException geminiOverflow =
        new ApiException(
            400,
            "INVALID_ARGUMENT",
            "The input token count (1050000) exceeds the maximum number of tokens allowed (1048576).");
    assertThat(ContextOverflowDetector.isContextOverflow(new IllegalStateException(geminiOverflow)))
        .isTrue();

    ApiException geminiOther400 =
        new ApiException(400, "INVALID_ARGUMENT", "Invalid JSON schema in function declaration");
    assertThat(ContextOverflowDetector.isContextOverflow(geminiOther400)).isFalse();

    ApiException gemini429 =
        new ApiException(429, "RESOURCE_EXHAUSTED", "Quota exceeded for token count per minute");
    assertThat(ContextOverflowDetector.isContextOverflow(gemini429)).isFalse();
  }
}
