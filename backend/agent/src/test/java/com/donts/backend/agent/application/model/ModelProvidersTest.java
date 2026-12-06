package com.donts.backend.agent.application.model;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.donts.backend.agent.application.model.dto.ModelProviderCommand;
import com.donts.backend.agent.application.model.dto.ModelProviderRecord;
import com.donts.backend.agent.application.model.dto.ModelProviderView;
import com.donts.backend.agent.application.model.port.ModelCredentials;
import com.donts.backend.agent.application.model.port.ModelDefaults;
import com.donts.backend.agent.application.model.port.ModelProfileStore;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.identity.api.ExecutionIdentity;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

class ModelProvidersTest {
  private static final String OWNER = "owner-1";
  private static final ExecutionIdentity.SessionReference SESSION =
      new ExecutionIdentity.SessionReference(OWNER, "session-1");

  private ModelProfileStore store;
  private ModelCredentials credentials;
  private ExecutionIdentity identity;
  private ModelProviders providers;

  @BeforeEach
  void setUp() {
    store = mock(ModelProfileStore.class);
    credentials = mock(ModelCredentials.class);
    identity = mock(ExecutionIdentity.class);
    when(identity.isActive(SESSION)).thenReturn(true);
    when(credentials.available()).thenReturn(true);
    when(credentials.encrypt(anyString(), anyString(), anyString())).thenReturn("enc-secret");
    when(store.lock(OWNER)).thenReturn(1L);
    when(store.operation(anyString(), anyString())).thenReturn(Optional.empty());
    when(store.providerOperationHash(anyString(), anyString())).thenReturn(Optional.empty());
    providers =
        new ModelProviders(
            store,
            credentials,
            new ModelDefaults() {
              @Override
              public boolean allowsLoopbackHttp() {
                return true;
              }
            },
            identity);
  }

  @Test
  void allowsUseProxyForOfficialOpenAiResponsesProvider() {
    ModelProviderCommand command =
        ModelProviderCommand.builder()
            .operationId(UUID.randomUUID().toString())
            .name("OpenAI Official")
            .apiStyle("responses")
            .baseUrl("https://api.openai.com/v1")
            .apiKey("sk-synthetic")
            .useProxy(true)
            .build();

    ModelProviderView view = providers.create(SESSION, command);

    assertThat(view.apiStyle()).isEqualTo("responses");
    assertThat(view.baseUrl()).isEqualTo("https://api.openai.com/v1");
    assertThat(view.useProxy()).isTrue();
  }

  @ParameterizedTest
  @ValueSource(
      strings = {
        "https://openrouter.ai/api/v1",
        "https://api.deepseek.com/v1",
        "https://api.openai.com.evil.example/v1",
        "https://api.openai.com:8443/v1",
        "http://127.0.0.1:8080/v1"
      })
  void rejectsUseProxyForNonOfficialOpenAiResponsesProviders(String baseUrl) {
    ModelProviderCommand command =
        ModelProviderCommand.builder()
            .operationId(UUID.randomUUID().toString())
            .name("OpenAI Compatible")
            .apiStyle("responses")
            .baseUrl(baseUrl)
            .apiKey("sk-synthetic")
            .useProxy(true)
            .build();

    assertThatThrownBy(() -> providers.create(SESSION, command))
        .isInstanceOf(BusinessException.class)
        .extracting("code")
        .isEqualTo(ErrorCode.INVALID_INPUT);
  }

  @Test
  void rejectsUpdateChangingOfficialOpenAiToOpenAiCompatibleWhileKeepingUseProxyTrue() {
    String providerId = UUID.randomUUID().toString();
    ModelProviderRecord existing =
        ModelProviderRecord.builder()
            .id(providerId)
            .ownerId(OWNER)
            .name("OpenAI Official")
            .apiStyle("responses")
            .baseUrl("https://api.openai.com/v1")
            .credential("enc-old")
            .credentialBinding("bind-old")
            .currentVersionId("ver-1")
            .revision(1L)
            .useProxy(true)
            .archived(false)
            .build();
    when(store.provider(OWNER, providerId)).thenReturn(Optional.of(existing));

    ModelProviderCommand command =
        ModelProviderCommand.builder()
            .operationId(UUID.randomUUID().toString())
            .baseRevision(1L)
            .name("OpenRouter")
            .apiStyle("responses")
            .baseUrl("https://openrouter.ai/api/v1")
            .apiKey("sk-new")
            .useProxy(true)
            .build();

    assertThatThrownBy(() -> providers.update(SESSION, providerId, command))
        .isInstanceOf(BusinessException.class)
        .extracting("code")
        .isEqualTo(ErrorCode.INVALID_INPUT);
  }
}
