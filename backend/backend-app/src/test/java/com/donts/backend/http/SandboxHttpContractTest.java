package com.donts.backend.http;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import com.donts.backend.agent.application.codeartifact.*;
import com.donts.backend.agent.application.codeartifact.dto.*;
import com.donts.backend.agent.application.codeartifact.port.CodeArtifactStore;
import com.donts.backend.agent.application.sandbox.port.SandboxAvailability;
import com.donts.backend.agent.application.task.AgentService;
import com.donts.backend.agent.interfaces.http.codeartifact.CodeArtifactController;
import com.donts.backend.agent.interfaces.http.conversation.AgentController;
import com.donts.backend.agent.interfaces.http.sandbox.SandboxController;
import com.donts.backend.asset.api.*;
import com.donts.backend.common.error.*;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.identity.api.ExecutionIdentity;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.support.StaticListableBeanFactory;
import org.springframework.http.MediaType;
import org.springframework.http.converter.json.JacksonJsonHttpMessageConverter;
import org.springframework.test.web.servlet.*;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

class SandboxHttpContractTest {
  final ExecutionIdentity identity = mock(ExecutionIdentity.class);
  final SandboxAvailability availability = mock(SandboxAvailability.class);
  final com.donts.backend.agent.application.task.ExecutionPolicies executionPolicies =
      mock(com.donts.backend.agent.application.task.ExecutionPolicies.class);
  final CodeArtifactStore store = mock(CodeArtifactStore.class);
  final CodeArtifacts code = mock(CodeArtifacts.class);
  final AgentService agent = mock(AgentService.class);
  final com.donts.backend.agent.application.codeskill.port.CodeSkillStore skillStore =
      mock(com.donts.backend.agent.application.codeskill.port.CodeSkillStore.class);
  final MockMvc mvc;

  SandboxHttpContractTest() {
    var factory = new StaticListableBeanFactory();
    var limits = com.donts.backend.agent.application.task.dto.ExecutionSettingsValues.defaults();
    when(executionPolicies.get("owner"))
        .thenReturn(
            new com.donts.backend.agent.application.task.dto.ExecutionSettingsView(
                0, limits, limits, limits, List.of()));
    when(availability.missing("owner")).thenReturn(List.of("e2bService", "stateMasterKey"));
    mvc =
        MockMvcBuilders.standaloneSetup(
                new SandboxController(
                    availability,
                    identity,
                    factory.getBeanProvider(AssetApi.class),
                    factory.getBeanProvider(AssetUploadApi.class),
                    factory.getBeanProvider(AssetMaintenanceApi.class),
                    executionPolicies),
                new CodeArtifactController(new CodeArtifactQuery(store, code), identity),
                new AgentController(agent),
                new com.donts.backend.agent.interfaces.http.codeskill.CodeSkillController(
                    new com.donts.backend.agent.application.codeskill.CodeSkills(
                        skillStore,
                        code,
                        mock(com.donts.backend.agent.application.sandbox.SandboxRuns.class),
                        java.time.Clock.systemUTC()),
                    identity))
            .setMessageConverters(new JacksonJsonHttpMessageConverter(JsonUtils.sharedMapper()))
            .setControllerAdvice(new ApiErrors(), new RequestBodyLimit())
            .build();
  }

  @Test
  void retiredClientSandboxSwitchIsRejectedWithoutCompatibilityConversion() throws Exception {
    mvc.perform(
            post("/api/v1/agent/conversations/" + UUID.randomUUID() + "/tasks")
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    "{\"operationId\":\""
                        + UUID.randomUUID()
                        + "\",\"goal\":\"画图\",\"sandbox\":{\"enabled\":true}}"))
        .andExpect(status().isBadRequest());
    verifyNoInteractions(agent);
  }

  @Test
  void namedSkillLookupIncludesRevokedRevisionWithoutListingOtherSkills() throws Exception {
    when(identity.capture()).thenReturn(new ExecutionIdentity.SessionReference("owner", "digest"));
    var revoked =
        com.donts.backend.agent.application.codeskill.dto.CodeSkillView.builder()
            .id("skill")
            .name("chart")
            .status("revoked")
            .revision(2)
            .build();
    when(skillStore.named("owner", "chart")).thenReturn(Optional.of(revoked));
    mvc.perform(get("/api/v1/agent/code-skills").param("name", "chart"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.data.length()").value(1))
        .andExpect(jsonPath("$.data[0].status").value("revoked"))
        .andExpect(jsonPath("$.data[0].revision").value(2));
    verify(skillStore, never()).active(any());
    mvc.perform(get("/api/v1/agent/code-skills").param("name", "../other"))
        .andExpect(status().isBadRequest());
  }

  @Test
  void capabilitiesRequiresIdentityAndOnlyReturnsSafeMissingNames() throws Exception {
    when(identity.capture()).thenThrow(new BusinessException(ErrorCode.UNAUTHENTICATED));
    mvc.perform(get("/api/v1/agent/sandbox/capabilities")).andExpect(status().isUnauthorized());
    doReturn(new ExecutionIdentity.SessionReference("owner", "digest")).when(identity).capture();
    var response =
        mvc.perform(get("/api/v1/agent/sandbox/capabilities"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.data.available").value(false))
            .andExpect(jsonPath("$.data.maxOwnerSandboxes").value(1))
            .andExpect(jsonPath("$.data.modelRequests").value(128))
            .andExpect(jsonPath("$.data.toolCalls").value(512))
            .andExpect(jsonPath("$.data.activeMillis").value(3600000))
            .andReturn()
            .getResponse()
            .getContentAsString();
    assertThat(response).doesNotContain("sealedState", "envdAccessToken", "remoteId");
    var lowered =
        new com.donts.backend.agent.application.task.dto.ExecutionSettingsValues(
            120000, 2, 3, 16384);
    when(executionPolicies.get("owner"))
        .thenReturn(
            new com.donts.backend.agent.application.task.dto.ExecutionSettingsView(
                1, lowered, lowered, lowered, List.of()));
    mvc.perform(get("/api/v1/agent/sandbox/capabilities"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.data.modelRequests").value(2))
        .andExpect(jsonPath("$.data.toolCalls").value(3))
        .andExpect(jsonPath("$.data.activeMillis").value(120000));
  }

  @Test
  void otherOwnerVersionIsNotFoundAndCursorLimitsAreChecked() throws Exception {
    when(identity.capture()).thenReturn(new ExecutionIdentity.SessionReference("owner", "digest"));
    String id = UUID.randomUUID().toString();
    when(code.get(eq("owner"), any())).thenThrow(new BusinessException(ErrorCode.NOT_FOUND));
    mvc.perform(get("/api/v1/agent/code-artifacts/" + id + "/versions/1"))
        .andExpect(status().isNotFound());
    mvc.perform(get("/api/v1/agent/code-artifacts").param("limit", "51"))
        .andExpect(status().isBadRequest());
    mvc.perform(get("/api/v1/agent/code-artifacts").param("cursor", "../owner"))
        .andExpect(status().isBadRequest());
  }

  @Test
  void sandboxFieldsAreStrictAndExplicitAdmissionIsPassedToApplication() throws Exception {
    mvc.perform(
            post("/api/v1/agent/conversations/test/tasks")
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    "{\"operationId\":\""
                        + UUID.randomUUID()
                        + "\",\"goal\":\"compute\",\"executionInputs\":{\"shell\":\"host\"}}"))
        .andExpect(status().isBadRequest());
    verifyNoInteractions(agent);
    mvc.perform(
            post("/api/v1/agent/conversations/test/tasks")
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    "{\"operationId\":\""
                        + UUID.randomUUID()
                        + "\",\"goal\":\"compute\",\"executionInputs\":{}}"))
        .andExpect(status().isAccepted());
    verify(agent)
        .submit(
            eq("test"),
            any(),
            eq("compute"),
            isNull(),
            isNull(),
            isNull(),
            argThat(options -> options.inputAssetIds().isEmpty()),
            isNull(),
            isNull());
  }
}
