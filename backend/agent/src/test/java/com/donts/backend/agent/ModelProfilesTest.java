package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.model.ModelProfiles;
import com.donts.backend.agent.application.model.dto.ModelConfiguration;
import com.donts.backend.agent.application.model.dto.ModelProfileCommand;
import com.donts.backend.agent.application.model.dto.ModelProfileView;
import com.donts.backend.agent.application.model.port.ModelCredentials;
import com.donts.backend.agent.application.model.port.ModelDefaults;
import com.donts.backend.agent.application.model.port.ModelProfileStore;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.Test;

class ModelProfilesTest {
  @Test
  void profileUsesItsOwnersProviderAndDoesNotSelectItAsDefault() {
    var store = mock(ModelProfileStore.class);
    var credentials = mock(ModelCredentials.class);
    when(credentials.available()).thenReturn(true);
    String id = "00000000-0000-4000-8000-000000000002";
    var provider =
        com.donts.backend.agent.application.model.dto.ModelProviderRecord.builder()
            .id(id)
            .ownerId("owner")
            .apiStyle("responses")
            .baseUrl("https://provider.example/v1")
            .currentVersionId("version")
            .build();
    when(store.provider("owner", id)).thenReturn(Optional.of(provider));
    var service = new ModelProfiles(store, credentials, mock(ModelDefaults.class), null);
    var command =
        ModelProfileCommand.builder()
            .operationId(UUID.randomUUID().toString())
            .baseRevision(0L)
            .name("A")
            .providerId(id)
            .modelName("model-a")
            .enabled(true)
            .build();
    var created = service.create("owner", command);
    assertThat(created.providerId()).isEqualTo(id);
    assertThat(created.options().maxOutputTokens()).isEqualTo(16_384);
    assertThat(created.options().outputCapSource()).isEqualTo("model_default");
    var explicit =
        service.create(
            "owner",
            command.toBuilder()
                .operationId(UUID.randomUUID().toString())
                .maxOutputTokens(16_384)
                .build());
    assertThat(explicit.options().outputCapSource()).isEqualTo("explicit");
    verify(store, never()).selectDefault(anyString(), any(), anyLong());
    assertThatThrownBy(() -> service.create("other", command)).isInstanceOf(RuntimeException.class);
  }

  @Test
  void catalogCursorIsOwnerScopedAndBoundToTheCatalogRevision() {
    var store = mock(ModelProfileStore.class);
    var credentials = mock(ModelCredentials.class);
    var defaults = mock(ModelDefaults.class);
    when(store.lock("owner")).thenReturn(7L);
    when(store.list(eq("owner"), isNull(), eq(2)))
        .thenReturn(
            java.util.List.of(
                ModelProfileView.builder().id("00000000-0000-4000-8000-000000000001").build(),
                ModelProfileView.builder().id("00000000-0000-4000-8000-000000000002").build()));
    when(store.head("owner"))
        .thenReturn(new com.donts.backend.agent.application.model.dto.ModelCatalogHead(null, null));
    var service = new ModelProfiles(store, credentials, defaults, null);
    var page = service.list("owner", null, 1);
    assertThat(page.items()).hasSize(1);
    assertThat(page.revision()).isEqualTo(7);
    assertThat(page.nextCursor()).isNotBlank();
    verify(store)
        .insertCursor(eq("owner"), eq(page.nextCursor()), eq(7L), eq(page.items().getFirst().id()));
    assertThatThrownBy(() -> service.list("other", page.nextCursor(), 1))
        .isInstanceOf(RuntimeException.class);
    when(store.cursor("owner", page.nextCursor()))
        .thenReturn(
            Optional.of(
                new com.donts.backend.agent.application.model.dto.ModelCatalogCursor(
                    6, page.items().getFirst().id())));
    assertThatThrownBy(() -> service.list("owner", page.nextCursor(), 1))
        .isInstanceOf(RuntimeException.class);
  }

  @Test
  void archivingDefaultRequiresAndAtomicallySelectsAUsableReplacement() {
    var store = mock(ModelProfileStore.class);
    var credentials = mock(ModelCredentials.class);
    var defaults = mock(ModelDefaults.class);
    var first =
        ModelProfileView.builder()
            .id("00000000-0000-4000-8000-000000000001")
            .revision(1)
            .configurationVersionId("version-a")
            .name("A")
            .enabled(true)
            .build();
    var second =
        ModelProfileView.builder()
            .id("00000000-0000-4000-8000-000000000002")
            .revision(2)
            .configurationVersionId("version-b")
            .name("B")
            .enabled(true)
            .build();
    when(store.lock("owner")).thenReturn(3L);
    when(store.find("owner", first.id())).thenReturn(Optional.of(first));
    when(store.find("owner", second.id())).thenReturn(Optional.of(second));
    when(store.head("owner"))
        .thenReturn(
            new com.donts.backend.agent.application.model.dto.ModelCatalogHead(
                "personal", first.id()));
    var service = new ModelProfiles(store, credentials, defaults, null);
    var missing =
        new com.donts.backend.agent.application.model.dto.ModelArchiveCommand(
            UUID.randomUUID().toString(), 1L, 3L, null);
    assertThatThrownBy(() -> service.archive("owner", first.id(), missing))
        .isInstanceOf(RuntimeException.class);
    verify(store, never()).archive(anyString(), any(), anyLong(), any());
    var replacement =
        new com.donts.backend.agent.application.model.dto.ModelSelection(
            "personal", second.id(), "version-b", 2L, 3L);
    var command =
        new com.donts.backend.agent.application.model.dto.ModelArchiveCommand(
            UUID.randomUUID().toString(), 1L, 3L, replacement);
    assertThat(service.archive("owner", first.id(), command).archived()).isTrue();
    verify(store).archive(eq("owner"), eq(first), eq(3L), eq(replacement));
  }

  @Test
  void admissionRejectsAStaleProfileVersion() throws Exception {
    var store = mock(ModelProfileStore.class);
    var credentials = mock(ModelCredentials.class);
    var defaults = mock(ModelDefaults.class);
    var service = new ModelProfiles(store, credentials, defaults, null);
    when(store.lock("owner")).thenReturn(2L);
    var profile =
        ModelProfileView.builder()
            .id("profile")
            .revision(2)
            .configurationVersionId("new-version")
            .enabled(true)
            .build();
    when(store.find("owner", "profile")).thenReturn(Optional.of(profile));
    var selection =
        new com.donts.backend.agent.application.model.dto.ModelSelection(
            "personal", "profile", "old-version", 1L, 2L);
    var method =
        ModelProfiles.class.getMethod(
            "resolveForAdmission",
            String.class,
            com.donts.backend.agent.application.model.dto.ModelSelection.class);
    assertThatThrownBy(() -> method.invoke(service, "owner", selection))
        .hasCauseInstanceOf(com.donts.backend.common.error.BusinessException.class);
  }

  @Test
  void dispatchKeepsSelectionWhenOnlyCatalogRevisionChanges() throws Exception {
    var store = mock(ModelProfileStore.class);
    var service =
        new ModelProfiles(store, mock(ModelCredentials.class), mock(ModelDefaults.class), null);
    when(store.lock("owner")).thenReturn(8L);
    var profile =
        ModelProfileView.builder()
            .id("profile")
            .revision(1)
            .name("A")
            .configurationVersionId("version-a")
            .enabled(true)
            .build();
    when(store.find("owner", "profile")).thenReturn(Optional.of(profile));
    when(store.configuration("owner", "version-a"))
        .thenReturn(Optional.of(ModelConfiguration.builder().apiStyle("responses").build()));
    var selection =
        new com.donts.backend.agent.application.model.dto.ModelSelection(
            "personal", "profile", "version-a", 1L, 4);
    var method =
        ModelProfiles.class.getMethod(
            "resolveForDispatch",
            String.class,
            com.donts.backend.agent.application.model.dto.ModelSelection.class);
    var result =
        (com.donts.backend.agent.application.model.dto.ModelView)
            method.invoke(service, "owner", selection);
    assertThat(result.version()).isEqualTo("version-a");
  }

  @Test
  void undeclaredVisionCapabilityIsUnknown() throws Exception {
    var view = ModelProfileView.builder().build();
    assertThat(ModelProfileView.class.getMethod("supportsVision").invoke(view)).isNull();
  }

  @Test
  void noDefaultDoesNotSelectAnExistingPersonalProfile() {
    var store = mock(ModelProfileStore.class);
    when(store.head("owner"))
        .thenReturn(new com.donts.backend.agent.application.model.dto.ModelCatalogHead(null, null));
    var profiles =
        new ModelProfiles(store, mock(ModelCredentials.class), mock(ModelDefaults.class), null);
    assertThat(profiles.defaultSelection("owner")).isEmpty();
    verify(store, never()).find(anyString(), anyString());
  }

  @Test
  void emptyCatalogSerializesAnExplicitUnsetDefaultWithoutDeployment() {
    var catalog =
        com.donts.backend.agent.application.model.dto.ModelCatalogView.builder()
            .revision(0)
            .items(java.util.List.of())
            .build();
    assertThat(com.donts.backend.common.json.JsonUtils.toJson(catalog))
        .contains("\"defaultSource\":null")
        .doesNotContain("deployment");
  }

  @Test
  void inferredEffortsUnlockGeminiThinkingAndAllowEmptySupportedEffortsWithDefaultEffort() {
    var store = mock(ModelProfileStore.class);
    var credentials = mock(ModelCredentials.class);
    when(credentials.available()).thenReturn(true);
    String responsesProviderId = "00000000-0000-4000-8000-000000000010";
    String geminiProviderId = "00000000-0000-4000-8000-000000000011";
    var responsesProvider =
        com.donts.backend.agent.application.model.dto.ModelProviderRecord.builder()
            .id(responsesProviderId)
            .ownerId("owner")
            .apiStyle("responses")
            .baseUrl("https://api.openai.example/v1")
            .currentVersionId("ver-resp")
            .build();
    var geminiProvider =
        com.donts.backend.agent.application.model.dto.ModelProviderRecord.builder()
            .id(geminiProviderId)
            .ownerId("owner")
            .apiStyle("gemini")
            .baseUrl("https://generativelanguage.googleapis.com")
            .currentVersionId("ver-gem")
            .build();
    when(store.provider("owner", responsesProviderId)).thenReturn(Optional.of(responsesProvider));
    when(store.provider("owner", geminiProviderId)).thenReturn(Optional.of(geminiProvider));
    var service = new ModelProfiles(store, credentials, mock(ModelDefaults.class), null);

    // 1. OpenAI gpt-5.4 保持 supportedEfforts=[]（自动推断），同时把默认档位设为 high 直接保存通过。
    var gpt54 =
        service.create(
            "owner",
            ModelProfileCommand.builder()
                .operationId(UUID.randomUUID().toString())
                .baseRevision(0L)
                .name("GPT-5.4")
                .providerId(responsesProviderId)
                .modelName("gpt-5.4")
                .enabled(true)
                .reasoningSummary(true)
                .reasoningEffort("high")
                .supportedEfforts(java.util.Set.of())
                .build());
    assertThat(gpt54.options().reasoningEffort()).isEqualTo("high");
    assertThat(gpt54.options().maxOutputTokens()).isEqualTo(65_536);
    assertThat(gpt54.options().outputCapSource()).isEqualTo("model_default");
    assertThat(gpt54.supportedEfforts()).isEmpty();
    assertThat(gpt54.effectiveSupportedEfforts()).containsExactly("low", "medium", "high", "xhigh");
    assertThat(gpt54.supportedEffortsSource()).isEqualTo("inferred");

    // 2. Gemini 4 Neon 思考模型：开启 reasoningSummary + 默认 high + 自动推断 -> 保存通过。
    var geminiNeon =
        service.create(
            "owner",
            ModelProfileCommand.builder()
                .operationId(UUID.randomUUID().toString())
                .baseRevision(0L)
                .name("Gemini 4 Neon")
                .providerId(geminiProviderId)
                .modelName("gemini-4-neon")
                .enabled(true)
                .reasoningSummary(true)
                .reasoningEffort("high")
                .build());
    assertThat(geminiNeon.reasoningSummary()).isTrue();
    assertThat(geminiNeon.options().reasoningEffort()).isEqualTo("high");
    assertThat(geminiNeon.options().maxOutputTokens()).isEqualTo(65_536);
    assertThat(geminiNeon.options().outputCapSource()).isEqualTo("model_default");
    assertThat(geminiNeon.effectiveSupportedEfforts()).containsExactly("low", "medium", "high");
    assertThat(geminiNeon.supportedEffortsSource()).isEqualTo("inferred");

    // 3. Gemini 2.5 Flash 允许 none 档位；Gemini 2.5 Pro 拒绝 none 档位。
    var gemini25Flash =
        service.create(
            "owner",
            ModelProfileCommand.builder()
                .operationId(UUID.randomUUID().toString())
                .baseRevision(0L)
                .name("Gemini 2.5 Flash")
                .providerId(geminiProviderId)
                .modelName("gemini-2.5-flash")
                .enabled(true)
                .reasoningEffort("none")
                .build());
    assertThat(gemini25Flash.effectiveSupportedEfforts())
        .containsExactly("none", "low", "medium", "high");
    assertThatThrownBy(
            () ->
                service.create(
                    "owner",
                    ModelProfileCommand.builder()
                        .operationId(UUID.randomUUID().toString())
                        .baseRevision(0L)
                        .name("Gemini 2.5 Pro Bad")
                        .providerId(geminiProviderId)
                        .modelName("gemini-2.5-pro")
                        .enabled(true)
                        .supportedEfforts(java.util.Set.of("none", "low"))
                        .build()))
        .isInstanceOf(com.donts.backend.common.error.BusinessException.class);

    // 4. 非推理 Gemini（gemini-2.0-flash / gemini-2.5-flash-image）仍拒绝思考参数。
    assertThatThrownBy(
            () ->
                service.create(
                    "owner",
                    ModelProfileCommand.builder()
                        .operationId(UUID.randomUUID().toString())
                        .baseRevision(0L)
                        .name("Gemini 2.0 Bad Summary")
                        .providerId(geminiProviderId)
                        .modelName("gemini-2.0-flash")
                        .enabled(true)
                        .reasoningSummary(true)
                        .build()))
        .isInstanceOf(com.donts.backend.common.error.BusinessException.class);
    assertThatThrownBy(
            () ->
                service.create(
                    "owner",
                    ModelProfileCommand.builder()
                        .operationId(UUID.randomUUID().toString())
                        .baseRevision(0L)
                        .name("Gemini Image Bad Effort")
                        .providerId(geminiProviderId)
                        .modelName("gemini-2.5-flash-image")
                        .enabled(true)
                        .reasoningEffort("low")
                        .build()))
        .isInstanceOf(com.donts.backend.common.error.BusinessException.class);

    // 5. 未知模型默认返回 [] / source=none，且允许通过显式 supportedEfforts 升级为 configured。
    var unknown =
        service.create(
            "owner",
            ModelProfileCommand.builder()
                .operationId(UUID.randomUUID().toString())
                .baseRevision(0L)
                .name("Custom")
                .providerId(responsesProviderId)
                .modelName("my-custom-v1")
                .enabled(true)
                .build());
    assertThat(unknown.effectiveSupportedEfforts()).isEmpty();
    assertThat(unknown.supportedEffortsSource()).isEqualTo("none");

    var customConfigured =
        service.create(
            "owner",
            ModelProfileCommand.builder()
                .operationId(UUID.randomUUID().toString())
                .baseRevision(0L)
                .name("Custom Configured")
                .providerId(responsesProviderId)
                .modelName("my-custom-v1")
                .enabled(true)
                .supportedEfforts(java.util.Set.of("HIGH", " low "))
                .reasoningEffort("HIGH")
                .build());
    assertThat(customConfigured.effectiveSupportedEfforts()).containsExactly("low", "high");
    assertThat(customConfigured.supportedEffortsSource()).isEqualTo("configured");
    assertThat(customConfigured.options().reasoningEffort()).isEqualTo("high");

    // 6. 历史 JSON 回执缺失新字段时可安全反序列化，并由 list/replay 补齐。
    String legacyJson =
        """
        {"id":"00000000-0000-4000-8000-000000000099","revision":1,"configurationVersionId":"v-old",
         "name":"Legacy Gemini","providerId":"00000000-0000-4000-8000-000000000011",
         "modelName":"gemini-3.1-pro-preview","enabled":true,"archived":false,
         "reasoningSummary":false,"options":{"maxOutputTokens":16384,"requestTimeoutSeconds":180,"outputCapSource":"model_default"},
         "supportedEfforts":[]}
        """;
    ModelProfileView deserialized =
        com.donts.backend.common.json.JsonUtils.fromJson(legacyJson, ModelProfileView.class);
    assertThat(deserialized.effectiveSupportedEfforts()).isEmpty();
    assertThat(deserialized.supportedEffortsSource()).isNull();
    when(store.apiStyle("owner", deserialized.id())).thenReturn(Optional.of("gemini"));
    when(store.list(eq("owner"), isNull(), eq(11))).thenReturn(java.util.List.of(deserialized));
    when(store.head("owner"))
        .thenReturn(new com.donts.backend.agent.application.model.dto.ModelCatalogHead(null, null));
    var listed = service.list("owner", null, 10);
    assertThat(listed.items())
        .singleElement()
        .satisfies(
            item -> {
              assertThat(item.effectiveSupportedEfforts()).containsExactly("low", "medium", "high");
              assertThat(item.supportedEffortsSource()).isEqualTo("inferred");
              assertThat(item.options().maxOutputTokens()).isEqualTo(65_536);
              assertThat(item.options().outputCapSource()).isEqualTo("model_default");
            });
  }

  @Test
  void optionsForDispatchDynamicallyResolvesModelDefaultAndPreservesExplicitCaps() {
    var store = mock(ModelProfileStore.class);
    var service =
        new ModelProfiles(store, mock(ModelCredentials.class), mock(ModelDefaults.class), null);

    var legacyDefaultProfile =
        ModelProfileView.builder()
            .id("p-default")
            .modelName("gemini-4-carbon")
            .options(
                new com.donts.backend.agent.application.model.dto.ModelExecutionOptions(
                    null, 16_384, 180, "model_default"))
            .build();
    var explicitHighProfile =
        ModelProfileView.builder()
            .id("p-explicit")
            .modelName("gpt-5.4")
            .options(
                new com.donts.backend.agent.application.model.dto.ModelExecutionOptions(
                    "high", 128_000, 180, "explicit", 1_000_000))
            .build();
    when(store.find("owner", "p-default")).thenReturn(Optional.of(legacyDefaultProfile));
    when(store.find("owner", "p-explicit")).thenReturn(Optional.of(explicitHighProfile));

    var defaultSelection =
        new com.donts.backend.agent.application.model.dto.ModelSelection(
            "personal", "p-default", "v1", 1L, 1L);
    var resolvedDefault = service.optionsForDispatch("owner", defaultSelection);
    assertThat(resolvedDefault.maxOutputTokens()).isEqualTo(32_768);
    assertThat(resolvedDefault.outputCapSource()).isEqualTo("model_default");

    var explicitSelection =
        new com.donts.backend.agent.application.model.dto.ModelSelection(
            "personal", "p-explicit", "v2", 1L, 1L);
    var resolvedExplicit = service.optionsForDispatch("owner", explicitSelection);
    assertThat(resolvedExplicit.maxOutputTokens()).isEqualTo(128_000);
    assertThat(resolvedExplicit.outputCapSource()).isEqualTo("explicit");
  }
}
