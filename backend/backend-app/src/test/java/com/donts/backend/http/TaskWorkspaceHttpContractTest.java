package com.donts.backend.http;

import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import com.donts.backend.agent.application.sandbox.WorkspaceOutputs;
import com.donts.backend.agent.application.sandbox.dto.*;
import com.donts.backend.agent.application.sandbox.port.SandboxAvailability;
import com.donts.backend.agent.application.serviceconfig.ToolServiceSettings;
import com.donts.backend.agent.application.serviceconfig.dto.ToolServiceSettingsView;
import com.donts.backend.agent.application.task.ExecutionPolicies;
import com.donts.backend.agent.application.task.dto.ExecutionSettingsValues;
import com.donts.backend.agent.application.task.dto.ExecutionSettingsView;
import com.donts.backend.agent.interfaces.http.sandbox.SandboxController;
import com.donts.backend.agent.interfaces.http.sandbox.TaskWorkspaceController;
import com.donts.backend.agent.interfaces.http.serviceconfig.ToolServiceSettingsController;
import com.donts.backend.asset.api.AssetApi;
import com.donts.backend.asset.api.AssetMaintenanceApi;
import com.donts.backend.asset.api.AssetUploadApi;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.identity.api.ExecutionIdentity;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.support.StaticListableBeanFactory;
import org.springframework.http.MediaType;
import org.springframework.http.converter.json.JacksonJsonHttpMessageConverter;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

class TaskWorkspaceHttpContractTest {
  final ExecutionIdentity identity = mock(ExecutionIdentity.class);
  final WorkspaceOutputs workspace = mock(WorkspaceOutputs.class);
  final ToolServiceSettings serviceSettings = mock(ToolServiceSettings.class);
  final SandboxAvailability availability = mock(SandboxAvailability.class);
  final ExecutionPolicies policies = mock(ExecutionPolicies.class);
  final MockMvc mvc;

  TaskWorkspaceHttpContractTest() {
    var factory = new StaticListableBeanFactory();
    var limits = ExecutionSettingsValues.defaults();
    when(policies.get("owner"))
        .thenReturn(new ExecutionSettingsView(0, limits, limits, limits, List.of()));
    when(identity.capture()).thenReturn(new ExecutionIdentity.SessionReference("owner", "digest"));
    mvc =
        MockMvcBuilders.standaloneSetup(
                new TaskWorkspaceController(workspace, identity),
                new ToolServiceSettingsController(serviceSettings, identity),
                new SandboxController(
                    availability,
                    identity,
                    factory.getBeanProvider(AssetApi.class),
                    factory.getBeanProvider(AssetUploadApi.class),
                    factory.getBeanProvider(AssetMaintenanceApi.class),
                    policies))
            .setMessageConverters(new JacksonJsonHttpMessageConverter(JsonUtils.sharedMapper()))
            .setControllerAdvice(new ApiErrors(), new RequestBodyLimit())
            .build();
  }

  @Test
  void taskWorkspaceEndpointReturnsAggregatedInputsOutputsFilesAndCommandsWithNoStore()
      throws Exception {
    Instant now = Instant.parse("2026-11-20T01:00:00Z");
    TaskWorkspaceView view =
        TaskWorkspaceView.builder()
            .taskId("task-1")
            .goalRevision(1L)
            .sandbox(
                SandboxTaskView.builder()
                    .status("idle")
                    .resumable(true)
                    .executionStatus("succeeded")
                    .allowInternet(true)
                    .idleUntil(now.plusSeconds(300))
                    .build())
            .inputAssets(
                List.of(
                    WorkspaceInputAssetView.builder()
                        .assetId("asset-in-1")
                        .fileName("sales.csv")
                        .contentType("text/csv")
                        .size(128L)
                        .sha256("sha-in")
                        .sandboxPath("inputs/files/sales.csv")
                        .build()))
            .outputs(
                List.of(
                    WorkspaceOutputView.builder()
                        .id("out-1")
                        .relativePath("outputs/chart.png")
                        .workspacePath("/home/user/workspace/outputs/chart.png")
                        .fileName("chart.png")
                        .role("output")
                        .contentType("image/png")
                        .size(2048L)
                        .sha256("sha-out")
                        .assetId("asset-out-1")
                        .sourceKind("auto_scan")
                        .createdAt(now)
                        .updatedAt(now)
                        .build()))
            .files(
                List.of(
                    WorkspaceFileEntryView.builder()
                        .relativePath("outputs/chart.png")
                        .fileName("chart.png")
                        .role("output")
                        .contentType("image/png")
                        .size(2048L)
                        .assetId("asset-out-1")
                        .build()))
            .commands(
                List.of(
                    SandboxCommandView.builder()
                        .callId("cmd-1")
                        .command("python plot.py")
                        .state("succeeded")
                        .exitCode(0)
                        .stdout("ok\n")
                        .stderr("")
                        .truncated(false)
                        .durationMs(420L)
                        .startedAt(now)
                        .finishedAt(now.plusMillis(420))
                        .build()))
            .build();
    when(workspace.readWorkspace("owner", "task-1")).thenReturn(view);

    mvc.perform(get("/api/v1/agent/tasks/task-1/workspace"))
        .andExpect(status().isOk())
        .andExpect(header().string("Cache-Control", "no-store"))
        .andExpect(jsonPath("$.data.taskId").value("task-1"))
        .andExpect(jsonPath("$.data.sandbox.status").value("idle"))
        .andExpect(jsonPath("$.data.sandbox.allowInternet").value(true))
        .andExpect(jsonPath("$.data.inputAssets[0].sandboxPath").value("inputs/files/sales.csv"))
        .andExpect(jsonPath("$.data.outputs[0].assetId").value("asset-out-1"))
        .andExpect(jsonPath("$.data.commands[0].command").value("python plot.py"))
        .andExpect(jsonPath("$.data.commands[0].durationMs").value(420));
  }

  @Test
  void serviceSettingsAndSandboxCapabilitiesExposeAllowInternet() throws Exception {
    var saved =
        ToolServiceSettingsView.builder()
            .provider("e2b")
            .revision(1L)
            .enabled(true)
            .templateId("dontskb-template")
            .allowInternet(true)
            .build();
    when(serviceSettings.save(any(), eq("e2b"), any())).thenReturn(saved);
    when(availability.available("owner")).thenReturn(true);
    when(availability.templateId("owner")).thenReturn("dontskb-template");
    when(availability.internetEnabled("owner")).thenReturn(true);
    when(availability.missing("owner")).thenReturn(List.of());

    mvc.perform(
            put("/api/v1/agent/service-settings/e2b")
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    "{\"operationId\":\""
                        + UUID.randomUUID()
                        + "\",\"baseRevision\":0,\"enabled\":true,\"clearCredential\":false,"
                        + "\"templateId\":\"dontskb-template\",\"allowInternet\":true}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.data.allowInternet").value(true));

    verify(serviceSettings)
        .save(any(), eq("e2b"), argThat(cmd -> Boolean.TRUE.equals(cmd.allowInternet())));

    mvc.perform(get("/api/v1/agent/sandbox/capabilities"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.data.internetEnabled").value(true));

    var proxySaved =
        ToolServiceSettingsView.builder()
            .provider("outbound_proxy")
            .revision(1L)
            .enabled(true)
            .credentialConfigured(true)
            .credentialStorageReady(true)
            .available(true)
            .endpointUrl("https://proxy.example.com")
            .build();
    when(serviceSettings.save(any(), eq("outbound_proxy"), any())).thenReturn(proxySaved);
    mvc.perform(
            put("/api/v1/agent/service-settings/outbound_proxy")
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    "{\"operationId\":\""
                        + UUID.randomUUID()
                        + "\",\"baseRevision\":0,\"enabled\":true,\"clearCredential\":false,"
                        + "\"apiKey\":\"proxy-token\",\"endpointUrl\":\"https://proxy.example.com/\"}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.data.provider").value("outbound_proxy"))
        .andExpect(jsonPath("$.data.endpointUrl").value("https://proxy.example.com"));

    mvc.perform(
            put("/api/v1/agent/service-settings/e2b")
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                    "{\"operationId\":\""
                        + UUID.randomUUID()
                        + "\",\"baseRevision\":0,\"enabled\":true,\"clearCredential\":false,"
                        + "\"allowInternet\":null}"))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.code").value("invalid_input"));
  }
}
