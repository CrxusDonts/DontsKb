package com.donts.backend.agent.infrastructure.engine.model;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.donts.backend.agent.application.model.ModelProfiles;
import com.donts.backend.agent.application.model.dto.ModelProfileCommand;
import com.donts.backend.agent.application.model.dto.ModelProfileView;
import com.donts.backend.agent.application.model.dto.ModelProviderRecord;
import com.donts.backend.agent.application.model.port.ModelCredentials;
import com.donts.backend.agent.application.model.port.ModelDefaults;
import com.donts.backend.agent.application.model.port.ModelProfileStore;
import com.google.genai.types.GenerateContentConfig;
import com.google.genai.types.ThinkingConfig;
import io.agentscope.core.model.GenerateOptions;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.Test;

class GeminiVisualFormatterTest {
  @Test
  void setsIncludeThoughtsEvenWhenExplicitThinkingBudgetPresent() {
    GeminiVisualFormatter formatter = new GeminiVisualFormatter(null, "gemini-2.5-pro", true);
    GenerateContentConfig.Builder builder = GenerateContentConfig.builder();
    GenerateOptions options = GenerateOptions.builder().thinkingBudget(4096).build();

    formatter.applyOptions(builder, options, null);
    GenerateContentConfig built = builder.build();

    assertThat(built.thinkingConfig()).isPresent();
    ThinkingConfig thinking = built.thinkingConfig().get();
    assertThat(thinking.thinkingBudget()).contains(4096);
    assertThat(thinking.includeThoughts()).contains(true);
    assertThat(thinking.thinkingLevel()).isEmpty();
  }

  @Test
  void setsIncludeThoughtsWithDefaultAdaptiveBudgetForGemini4Neon() {
    GeminiVisualFormatter formatter = new GeminiVisualFormatter(null, "gemini-4-neon", true);
    GenerateContentConfig.Builder builder = GenerateContentConfig.builder();

    formatter.applyOptions(builder, GenerateOptions.builder().build(), null);
    GenerateContentConfig built = builder.build();

    assertThat(built.thinkingConfig()).isPresent();
    ThinkingConfig thinking = built.thinkingConfig().get();
    assertThat(thinking.includeThoughts()).contains(true);
    assertThat(thinking.thinkingBudget()).isEmpty();
  }

  @Test
  void modelProfilesDefaultsReasoningSummaryTrueForNewGeminiThinkingProfile() {
    ModelProfileStore store = mock(ModelProfileStore.class);
    ModelCredentials credentials = mock(ModelCredentials.class);
    when(credentials.available()).thenReturn(true);
    String geminiProviderId = "00000000-0000-4000-8000-000000000021";
    ModelProviderRecord geminiProvider =
        ModelProviderRecord.builder()
            .id(geminiProviderId)
            .ownerId("owner")
            .apiStyle("gemini")
            .baseUrl("https://generativelanguage.googleapis.com")
            .currentVersionId("ver-gem")
            .build();
    when(store.provider("owner", geminiProviderId)).thenReturn(Optional.of(geminiProvider));
    ModelProfiles service = new ModelProfiles(store, credentials, mock(ModelDefaults.class), null);

    // 1. 新建 Gemini 思考模型且未显式传入 reasoningSummary 时默认开启 true。
    ModelProfileView thinkingDefault =
        service.create(
            "owner",
            ModelProfileCommand.builder()
                .operationId(UUID.randomUUID().toString())
                .baseRevision(0L)
                .name("Gemini 4 Neon Default")
                .providerId(geminiProviderId)
                .modelName("gemini-4-neon")
                .enabled(true)
                .build());
    assertThat(thinkingDefault.reasoningSummary()).isTrue();

    // 2. 显式关闭 reasoningSummary=false 时尊重用户选择。
    ModelProfileView thinkingExplicitFalse =
        service.create(
            "owner",
            ModelProfileCommand.builder()
                .operationId(UUID.randomUUID().toString())
                .baseRevision(0L)
                .name("Gemini 4 Neon Disabled")
                .providerId(geminiProviderId)
                .modelName("gemini-4-neon")
                .enabled(true)
                .reasoningSummary(false)
                .build());
    assertThat(thinkingExplicitFalse.reasoningSummary()).isFalse();

    // 3. 非思考 Gemini（如 gemini-2.0-flash）未显式传入时默认 false，不触发校验报错。
    ModelProfileView nonThinkingDefault =
        service.create(
            "owner",
            ModelProfileCommand.builder()
                .operationId(UUID.randomUUID().toString())
                .baseRevision(0L)
                .name("Gemini 2.0 Flash")
                .providerId(geminiProviderId)
                .modelName("gemini-2.0-flash")
                .enabled(true)
                .build());
    assertThat(nonThinkingDefault.reasoningSummary()).isFalse();
  }
}
