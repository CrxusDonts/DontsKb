package com.donts.backend.http;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import com.donts.backend.agent.application.conversation.ConversationMessageService;
import com.donts.backend.agent.application.sandbox.port.SandboxAvailability;
import com.donts.backend.agent.application.task.AgentService;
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
  final AgentService agent = mock(AgentService.class);
  final ConversationMessageService messages = mock(ConversationMessageService.class);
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
                new AgentController(
                    agent,
                    messages,
                    mock(
                        com.donts.backend.agent.application.conversation.AsyncConversationTurns
                            .class)))
            .setMessageConverters(new JacksonJsonHttpMessageConverter(JsonUtils.sharedMapper()))
            .setControllerAdvice(new ApiErrors(), new RequestBodyLimit())
            .build();
  }

  @Test
  void retiredClientSandboxSwitchIsRejectedWithoutCompatibilityConversion() throws Exception {
    mvc.perform(
            post("/api/v1/agent/conversations/" + UUID.randomUUID() + "/messages")
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    "{\"operationId\":\""
                        + UUID.randomUUID()
                        + "\",\"content\":\"画图\",\"sandbox\":{\"enabled\":true}}"))
        .andExpect(status().isBadRequest());
    verifyNoInteractions(messages);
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
  void sandboxFieldsAreStrictAndExplicitAdmissionIsPassedToApplication() throws Exception {
    mvc.perform(
            post("/api/v1/agent/conversations/test/messages")
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    "{\"operationId\":\""
                        + UUID.randomUUID()
                        + "\",\"content\":\"compute\",\"executionInputs\":{\"shell\":\"host\"}}"))
        .andExpect(status().isBadRequest());
    verifyNoInteractions(messages);
    mvc.perform(
            post("/api/v1/agent/conversations/test/messages")
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    "{\"operationId\":\""
                        + UUID.randomUUID()
                        + "\",\"content\":\"compute\",\"executionInputs\":{},\"skillIds\":[\"builtin:data-analysis-chart\"]}"))
        .andExpect(status().isOk());
    verify(messages)
        .postMessage(
            argThat(
                cmd ->
                    "test".equals(cmd.conversationId())
                        && "compute".equals(cmd.content())
                        && cmd.executionInputs() != null
                        && cmd.executionInputs().inputAssetIds().isEmpty()
                        && List.of("builtin:data-analysis-chart").equals(cmd.skillIds())));
  }
}
