package com.donts.backend.agent.application.embedding;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.donts.backend.agent.application.embedding.dto.EmbeddingApiStyle;
import com.donts.backend.agent.application.embedding.dto.EmbeddingSettingsRecord;
import com.donts.backend.agent.application.embedding.dto.ResolvedEmbeddingConfig;
import com.donts.backend.agent.application.embedding.port.EmbeddingNetworkPolicy;
import com.donts.backend.agent.application.embedding.port.EmbeddingSettingsStore;
import com.donts.backend.agent.application.model.dto.ModelProviderRecord;
import com.donts.backend.agent.application.model.port.ModelCredentials;
import com.donts.backend.agent.application.model.port.ModelProfileStore;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.time.Instant;
import java.util.Optional;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

class EmbeddingConfigResolverTest {
  private static final String OWNER_ID = "owner-1";
  private static final String OPENAI_PROVIDER_ID = "00000000-0000-4000-8000-000000000010";
  private static final String GEMINI_PROVIDER_ID = "00000000-0000-4000-8000-000000000011";
  private static final String SECRET_KEY = "sk-test-secret-embedding-key-999";

  private EmbeddingSettingsStore settingsStore;
  private ModelProfileStore modelProfiles;
  private ModelCredentials credentials;

  @BeforeEach
  void setUp() {
    settingsStore = mock(EmbeddingSettingsStore.class);
    modelProfiles = mock(ModelProfileStore.class);
    credentials = mock(ModelCredentials.class);
    when(credentials.available()).thenReturn(true);
    when(credentials.decrypt(anyString(), anyString(), anyString())).thenReturn(SECRET_KEY);
  }

  @Test
  void mapsResponsesToOpenAiAndGeminiToGeminiAndInheritsUseProxyOnlyForGemini() {
    EmbeddingConfigResolver resolver = resolverWithLoopback(false);
    ModelProviderRecord responsesProvider =
        ModelProviderRecord.builder()
            .id(OPENAI_PROVIDER_ID)
            .ownerId(OWNER_ID)
            .name("OpenRouter")
            .apiStyle("responses")
            .baseUrl("https://openrouter.ai/api/v1///")
            .credential("enc-openai")
            .credentialBinding("bind-openai")
            .currentVersionId("ver-openai")
            .revision(1)
            .useProxy(true)
            .archived(false)
            .build();
    ModelProviderRecord geminiProviderWithProxy =
        ModelProviderRecord.builder()
            .id(GEMINI_PROVIDER_ID)
            .ownerId(OWNER_ID)
            .name("Google Gemini")
            .apiStyle("gemini")
            .baseUrl("https://generativelanguage.googleapis.com/")
            .credential("enc-gemini")
            .credentialBinding("bind-gemini")
            .currentVersionId("ver-gemini")
            .revision(1)
            .useProxy(true)
            .archived(false)
            .build();
    when(modelProfiles.provider(OWNER_ID, OPENAI_PROVIDER_ID))
        .thenReturn(Optional.of(responsesProvider));
    when(modelProfiles.provider(OWNER_ID, GEMINI_PROVIDER_ID))
        .thenReturn(Optional.of(geminiProviderWithProxy));

    ResolvedEmbeddingConfig openAi =
        resolver.resolveProvider(
            OWNER_ID, OPENAI_PROVIDER_ID, "openai/text-embedding-3-small", 1536);
    assertThat(openAi.apiStyle()).isEqualTo(EmbeddingApiStyle.OPENAI);
    assertThat(openAi.baseUrl()).isEqualTo("https://openrouter.ai/api/v1");
    assertThat(openAi.useProxy()).isFalse();
    assertThat(openAi.apiKey()).isEqualTo(SECRET_KEY);
    assertThat(openAi.modelName()).isEqualTo("openai/text-embedding-3-small");
    assertThat(openAi.requestedDimensions()).isEqualTo(1536);
    assertThat(openAi.toString()).doesNotContain(SECRET_KEY);
    assertThat(ResolvedEmbeddingConfig.builder().apiKey(SECRET_KEY).toString())
        .doesNotContain(SECRET_KEY);

    ResolvedEmbeddingConfig gemini =
        resolver.resolveProvider(OWNER_ID, GEMINI_PROVIDER_ID, "gemini-embedding-001", 768);
    assertThat(gemini.apiStyle()).isEqualTo(EmbeddingApiStyle.GEMINI);
    assertThat(gemini.baseUrl()).isEqualTo("https://generativelanguage.googleapis.com");
    assertThat(gemini.useProxy()).isTrue();
    assertThat(gemini.apiKey()).isEqualTo(SECRET_KEY);

    ModelProviderRecord geminiDirect =
        ModelProviderRecord.builder()
            .id(GEMINI_PROVIDER_ID)
            .ownerId(OWNER_ID)
            .name("Google Gemini Direct")
            .apiStyle("gemini")
            .baseUrl("https://generativelanguage.googleapis.com")
            .credential("enc-gemini")
            .credentialBinding("bind-gemini")
            .currentVersionId("ver-gemini")
            .revision(2)
            .useProxy(false)
            .archived(false)
            .build();
    when(modelProfiles.provider(OWNER_ID, GEMINI_PROVIDER_ID))
        .thenReturn(Optional.of(geminiDirect));
    ResolvedEmbeddingConfig geminiNoProxy =
        resolver.resolveProvider(OWNER_ID, GEMINI_PROVIDER_ID, "gemini-embedding-001", null);
    assertThat(geminiNoProxy.useProxy()).isFalse();
    assertThat(geminiNoProxy.requestedDimensions()).isNull();

    // Official OpenAI (api.openai.com) inherits useProxy=true; other OpenAI-style hosts stay false.
    ModelProviderRecord officialOpenAiWithProxy =
        ModelProviderRecord.builder()
            .id(OPENAI_PROVIDER_ID)
            .ownerId(OWNER_ID)
            .name("OpenAI Official")
            .apiStyle("responses")
            .baseUrl("https://api.openai.com/v1/")
            .credential("enc-openai")
            .credentialBinding("bind-openai")
            .currentVersionId("ver-openai-2")
            .revision(2)
            .useProxy(true)
            .archived(false)
            .build();
    when(modelProfiles.provider(OWNER_ID, OPENAI_PROVIDER_ID))
        .thenReturn(Optional.of(officialOpenAiWithProxy));
    ResolvedEmbeddingConfig officialOpenAi =
        resolver.resolveProvider(OWNER_ID, OPENAI_PROVIDER_ID, "text-embedding-3-small", 1536);
    assertThat(officialOpenAi.apiStyle()).isEqualTo(EmbeddingApiStyle.OPENAI);
    assertThat(officialOpenAi.baseUrl()).isEqualTo("https://api.openai.com/v1");
    assertThat(officialOpenAi.useProxy()).isTrue();
  }

  @Test
  void resolveActiveReturnsEmptyWhenProviderIsArchivedOrMissingOrDisabled() {
    EmbeddingConfigResolver resolver = resolverWithLoopback(false);
    EmbeddingSettingsRecord enabledRecord =
        EmbeddingSettingsRecord.builder()
            .ownerId(OWNER_ID)
            .enabled(true)
            .providerId(OPENAI_PROVIDER_ID)
            .modelName("text-embedding-3-small")
            .dimensions(1536)
            .revision(2)
            .updatedAt(Instant.now())
            .build();
    when(settingsStore.find(OWNER_ID)).thenReturn(Optional.of(enabledRecord));

    // Missing provider
    when(modelProfiles.provider(OWNER_ID, OPENAI_PROVIDER_ID)).thenReturn(Optional.empty());
    assertThat(resolver.resolveActive(OWNER_ID)).isEmpty();

    // Archived provider
    ModelProviderRecord archived =
        ModelProviderRecord.builder()
            .id(OPENAI_PROVIDER_ID)
            .ownerId(OWNER_ID)
            .name("Old Provider")
            .apiStyle("responses")
            .baseUrl("https://api.openai.com/v1")
            .credential("enc")
            .credentialBinding("bind")
            .currentVersionId("ver")
            .revision(2)
            .useProxy(false)
            .archived(true)
            .build();
    when(modelProfiles.provider(OWNER_ID, OPENAI_PROVIDER_ID)).thenReturn(Optional.of(archived));
    assertThat(resolver.resolveActive(OWNER_ID)).isEmpty();

    // Disabled settings
    EmbeddingSettingsRecord disabledRecord =
        EmbeddingSettingsRecord.builder()
            .ownerId(OWNER_ID)
            .enabled(false)
            .providerId(OPENAI_PROVIDER_ID)
            .modelName("text-embedding-3-small")
            .dimensions(1536)
            .revision(3)
            .updatedAt(Instant.now())
            .build();
    when(settingsStore.find(OWNER_ID)).thenReturn(Optional.of(disabledRecord));
    assertThat(resolver.resolveActive(OWNER_ID)).isEmpty();
  }

  @Test
  void providerBaseUrlChangeChangesFingerprintForDimension1536() {
    EmbeddingConfigResolver resolver = resolverWithLoopback(false);
    ModelProviderRecord original =
        ModelProviderRecord.builder()
            .id(OPENAI_PROVIDER_ID)
            .ownerId(OWNER_ID)
            .name("OpenAI")
            .apiStyle("responses")
            .baseUrl("https://api.openai.com/v1")
            .credential("enc")
            .credentialBinding("bind")
            .currentVersionId("ver-1")
            .revision(1)
            .useProxy(false)
            .archived(false)
            .build();
    when(modelProfiles.provider(OWNER_ID, OPENAI_PROVIDER_ID)).thenReturn(Optional.of(original));
    ResolvedEmbeddingConfig first =
        resolver.resolveProvider(OWNER_ID, OPENAI_PROVIDER_ID, "text-embedding-3-small", null);

    ModelProviderRecord changedBaseUrl =
        ModelProviderRecord.builder()
            .id(OPENAI_PROVIDER_ID)
            .ownerId(OWNER_ID)
            .name("OpenAI")
            .apiStyle("responses")
            .baseUrl("https://openrouter.ai/api/v1")
            .credential("enc")
            .credentialBinding("bind")
            .currentVersionId("ver-2")
            .revision(2)
            .useProxy(false)
            .archived(false)
            .build();
    when(modelProfiles.provider(OWNER_ID, OPENAI_PROVIDER_ID))
        .thenReturn(Optional.of(changedBaseUrl));
    ResolvedEmbeddingConfig second =
        resolver.resolveProvider(OWNER_ID, OPENAI_PROVIDER_ID, "text-embedding-3-small", null);

    assertThat(first.fingerprintForDimension(1536))
        .isNotEqualTo(second.fingerprintForDimension(1536));
    assertThat(first.fingerprintForDimension(1536))
        .isNotEqualTo(first.fingerprintForDimension(768));
  }

  @ParameterizedTest
  @ValueSource(
      strings = {
        "https://172.21.16.16/v1",
        "https://127.0.0.1/v1",
        "https://embed.internal/v1",
        "https://169.254.169.254/v1",
        "http://127.0.0.1:8080/v1"
      })
  void rejectsPrivateLoopbackAndInternalEndpointsWhenLoopbackDisallowed(String blockedUrl) {
    EmbeddingConfigResolver resolver = resolverWithLoopback(false);
    ModelProviderRecord privateProvider =
        ModelProviderRecord.builder()
            .id(OPENAI_PROVIDER_ID)
            .ownerId(OWNER_ID)
            .name("Internal")
            .apiStyle("responses")
            .baseUrl(blockedUrl)
            .credential("enc")
            .credentialBinding("bind")
            .currentVersionId("ver-1")
            .revision(1)
            .useProxy(false)
            .archived(false)
            .build();
    when(modelProfiles.provider(OWNER_ID, OPENAI_PROVIDER_ID))
        .thenReturn(Optional.of(privateProvider));
    EmbeddingSettingsRecord enabled =
        EmbeddingSettingsRecord.builder()
            .ownerId(OWNER_ID)
            .enabled(true)
            .providerId(OPENAI_PROVIDER_ID)
            .modelName("text-embedding-3-small")
            .dimensions(1536)
            .revision(1)
            .updatedAt(Instant.now())
            .build();
    when(settingsStore.find(OWNER_ID)).thenReturn(Optional.of(enabled));

    assertThatThrownBy(
            () ->
                resolver.resolveProvider(
                    OWNER_ID, OPENAI_PROVIDER_ID, "text-embedding-3-small", 1536))
        .isInstanceOf(BusinessException.class)
        .extracting(error -> ((BusinessException) error).getCode())
        .isEqualTo(ErrorCode.INVALID_INPUT);
    assertThat(resolver.resolveActive(OWNER_ID)).isEmpty();
  }

  @Test
  void allowsLoopbackHttpOnlyWhenExplicitlyEnabledForTestsAndStillRejectsPrivateIp() {
    EmbeddingConfigResolver resolver = resolverWithLoopback(true);
    assertThat(resolver.validateAndNormalizeEndpoint("http://127.0.0.1:18080/v1/"))
        .isEqualTo("http://127.0.0.1:18080/v1");
    assertThatThrownBy(() -> resolver.validateAndNormalizeEndpoint("https://172.21.16.16/v1"))
        .isInstanceOf(BusinessException.class)
        .extracting(error -> ((BusinessException) error).getCode())
        .isEqualTo(ErrorCode.INVALID_INPUT);
    assertThatThrownBy(() -> resolver.validateAndNormalizeEndpoint("https://embed.internal/v1"))
        .isInstanceOf(BusinessException.class)
        .extracting(error -> ((BusinessException) error).getCode())
        .isEqualTo(ErrorCode.INVALID_INPUT);
  }

  private EmbeddingConfigResolver resolverWithLoopback(boolean allowLoopbackHttp) {
    EmbeddingNetworkPolicy policy =
        new EmbeddingNetworkPolicy() {
          @Override
          public boolean allowLoopbackHttp() {
            return allowLoopbackHttp;
          }
        };
    return new EmbeddingConfigResolver(settingsStore, modelProfiles, credentials, policy);
  }
}
