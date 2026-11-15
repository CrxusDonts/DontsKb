package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;

import com.donts.backend.agent.application.model.dto.ModelSelection;
import org.junit.jupiter.api.Test;

class ModelSelectionTest {
  @Test
  void selectionRequiresTheExpectedVersionAndPersonalRevision() {
    assertThatThrownBy(() -> new ModelSelection("deployment", null, "deployment-hash", null, 2))
        .isInstanceOf(IllegalArgumentException.class);
    assertThatCode(() -> new ModelSelection("personal", "profile", "configuration", 4L, 2))
        .doesNotThrowAnyException();
    assertThatThrownBy(
            () -> new ModelSelection("deployment", "profile", "deployment-hash", null, 2))
        .isInstanceOf(IllegalArgumentException.class);
    assertThatThrownBy(() -> new ModelSelection("personal", "profile", "configuration", null, 2))
        .isInstanceOf(IllegalArgumentException.class);
    assertThatThrownBy(() -> new ModelSelection("deployment", null, "", null, 2))
        .isInstanceOf(IllegalArgumentException.class);
  }

  @Test
  void persistedUnsupportedSelectionIsUnavailableWithoutChangingHistory() {
    var mapper =
        org.mockito.Mockito.mock(
            com.donts.backend.agent.infrastructure.persistence.model.TaskModelSelectionMapper
                .class);
    org.mockito.Mockito.when(mapper.current("owner", "conversation"))
        .thenReturn(
            "{\"revision\":1,\"selection\":{\"source\":\"deployment\",\"expectedModelVersion\":\"retired\",\"catalogRevision\":0}}");
    var store =
        new com.donts.backend.agent.infrastructure.persistence.model.MybatisTaskModelSelectionStore(
            mapper);
    assertThatThrownBy(() -> store.current("owner", "conversation"))
        .isInstanceOf(com.donts.backend.common.error.BusinessException.class)
        .extracting(error -> ((com.donts.backend.common.error.BusinessException) error).getCode())
        .isEqualTo(com.donts.backend.common.error.ErrorCode.AGENT_MODEL_UNAVAILABLE);
    org.mockito.Mockito.verify(mapper).current("owner", "conversation");
    org.mockito.Mockito.verifyNoMoreInteractions(mapper);
  }

  @Test
  void defaultReceiptsCannotPublishRetiredModelSources() {
    assertThatThrownBy(
            () ->
                new com.donts.backend.agent.application.model.dto.ModelCatalogHead(
                    "deployment", null))
        .isInstanceOf(IllegalArgumentException.class);
  }
}
