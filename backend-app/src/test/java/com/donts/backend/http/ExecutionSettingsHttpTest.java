package com.donts.backend.http;

import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import com.donts.backend.agent.application.task.ExecutionPolicies;
import com.donts.backend.agent.application.task.ExecutionSettingsValidationException;
import com.donts.backend.agent.application.task.dto.*;
import com.donts.backend.agent.interfaces.http.task.ExecutionSettingsController;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.identity.api.ExecutionIdentity;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.http.converter.json.JacksonJsonHttpMessageConverter;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

class ExecutionSettingsHttpTest {
  @Test
  void ownerComesFromSessionAndBothMethodsReturnThePublicEnvelope() throws Exception {
    var identity = mock(ExecutionIdentity.class);
    when(identity.capture()).thenReturn(new ExecutionIdentity.SessionReference("owner", "digest"));
    var policies = mock(ExecutionPolicies.class);
    var values = ExecutionSettingsValues.defaults();
    var view = new ExecutionSettingsView(1, values, values, values, List.of());
    when(policies.get("owner")).thenReturn(view);
    when(policies.save(eq("owner"), any())).thenReturn(view);
    var mvc =
        MockMvcBuilders.standaloneSetup(new ExecutionSettingsController(policies, identity))
            .setMessageConverters(new JacksonJsonHttpMessageConverter(JsonUtils.sharedMapper()))
            .build();
    mvc.perform(get("/api/v1/agent/execution-settings"))
        .andExpect(status().isOk())
        .andExpect(header().string("Cache-Control", "no-store"))
        .andExpect(jsonPath("$.data.requested.modelRequests").value(128))
        .andExpect(jsonPath("$.data.limitedFields").isArray());
    String command =
        JsonUtils.toJson(
            new ExecutionSettingsCommand("00000000-0000-0000-0000-000000000001", 0L, values));
    mvc.perform(
            put("/api/v1/agent/execution-settings")
                .contentType(MediaType.APPLICATION_JSON)
                .content(command))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.code").value("success"));
    verify(policies).save(eq("owner"), any(ExecutionSettingsCommand.class));
    doThrow(
            new ExecutionSettingsValidationException(
                java.util.Map.of("modelRequests", "需在 1 至 512 之间")))
        .when(policies)
        .save(eq("owner"), any());
    mvc.perform(
            put("/api/v1/agent/execution-settings")
                .contentType(MediaType.APPLICATION_JSON)
                .content(command))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.desc").value("modelRequests: 需在 1 至 512 之间"));
  }
}
