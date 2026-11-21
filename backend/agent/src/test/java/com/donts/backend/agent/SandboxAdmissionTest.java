package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;

import com.donts.backend.agent.application.sandbox.dto.ExecutionInputs;
import com.donts.backend.common.error.BusinessException;
import java.util.List;
import org.junit.jupiter.api.Test;

class SandboxAdmissionTest {
  @Test
  void acceptedTaskUsesItsFrozenTemplateEvenAfterSettingsRotate() {
    var availability =
        org.mockito.Mockito.mock(
            com.donts.backend.agent.application.sandbox.port.SandboxAvailability.class);
    org.mockito.Mockito.when(availability.templateId("owner")).thenReturn("new-template");
    org.mockito.Mockito.when(availability.taskTemplate("owner", "task")).thenReturn("old-template");
    var admissions =
        new com.donts.backend.agent.application.sandbox.SandboxAdmissions(
            SandboxFixtures.provider(com.donts.backend.asset.api.AssetApi.class, null),
            availability);
    assertThat(admissions.template("owner", "task", ExecutionInputs.empty()))
        .isEqualTo("old-template");
    org.mockito.Mockito.verify(availability, org.mockito.Mockito.never())
        .templateId(org.mockito.ArgumentMatchers.any());
  }

  @Test
  void unconfiguredEnvironmentDoesNotFreezeAnInvalidEmptyTemplate() {
    var availability =
        org.mockito.Mockito.mock(
            com.donts.backend.agent.application.sandbox.port.SandboxAvailability.class);
    org.mockito.Mockito.when(availability.taskTemplate("owner", "task")).thenReturn("");
    var admissions =
        new com.donts.backend.agent.application.sandbox.SandboxAdmissions(
            SandboxFixtures.provider(com.donts.backend.asset.api.AssetApi.class, null),
            availability);
    assertThat(admissions.template("owner", "task", ExecutionInputs.empty())).isNull();
  }

  @Test
  void inputsAreMaterialsAndContainNoClientPermissionFlag() {
    var inputs = new ExecutionInputs(List.of("00000000-0000-4000-8000-000000000001"));
    assertThat(inputs.inputAssetIds()).hasSize(1);
    assertThat(com.donts.backend.common.json.JsonUtils.toJson(inputs)).doesNotContain("enabled");
  }

  @Test
  void taskContextIsImmutableAndParticipatesInReplay() {
    var one = new ExecutionInputs(List.of("00000000-0000-4000-8000-000000000001"));
    var other = new ExecutionInputs(List.of("00000000-0000-4000-8000-000000000002"));
    assertThat(one).isNotEqualTo(other);
    assertThatThrownBy(() -> one.inputAssetIds().clear())
        .isInstanceOf(UnsupportedOperationException.class);
    assertThatThrownBy(() -> new ExecutionInputs(List.of("../other-owner")))
        .isInstanceOf(BusinessException.class);
  }

  @Test
  void executionAvailabilityDoesNotBlockTaskAdmission() {
    var availability =
        org.mockito.Mockito.mock(
            com.donts.backend.agent.application.sandbox.port.SandboxAvailability.class);
    var admissions =
        new com.donts.backend.agent.application.sandbox.SandboxAdmissions(
            SandboxFixtures.provider(
                com.donts.backend.asset.api.AssetApi.class,
                org.mockito.Mockito.mock(com.donts.backend.asset.api.AssetApi.class)),
            availability);
    assertThatCode(() -> admissions.validate("owner", new ExecutionInputs(List.of())))
        .doesNotThrowAnyException();
  }
}
