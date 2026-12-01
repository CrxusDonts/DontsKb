package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.capability.TaskToolCatalog;
import com.donts.backend.agent.application.model.TaskModelSelections;
import com.donts.backend.agent.application.sandbox.WorkspaceOutputs;
import com.donts.backend.agent.application.sandbox.dto.SandboxFailure;
import com.donts.backend.agent.application.sandbox.dto.SandboxFailureCode;
import com.donts.backend.agent.application.task.dto.CapabilitySnapshot;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.infrastructure.engine.AgentTool;
import com.donts.backend.agent.infrastructure.engine.prompt.AgentPromptComposer;
import com.donts.backend.agent.infrastructure.engine.sandbox.WorkspaceSandboxTools;
import com.donts.backend.agent.infrastructure.sandbox.DemandSandbox;
import com.donts.backend.agent.infrastructure.sandbox.E2bRunSession;
import com.donts.backend.agent.infrastructure.sandbox.FencedSandbox;
import com.donts.backend.agent.infrastructure.sandbox.workspace.WorkspaceFiles;
import io.agentscope.core.message.Base64Source;
import io.agentscope.core.message.ImageBlock;
import io.agentscope.core.message.TextBlock;
import io.agentscope.core.message.ToolResultBlock;
import io.agentscope.core.message.ToolResultState;
import io.agentscope.core.message.ToolUseBlock;
import io.agentscope.core.tool.ToolCallParam;
import io.agentscope.core.tool.Toolkit;
import java.util.Base64;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.support.StaticListableBeanFactory;
import reactor.core.scheduler.Schedulers;

class WorkspaceSandboxImageInspectTest {
  static final byte[] PNG_1X1 =
      Base64.getDecoder()
          .decode(
              "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jw1sAAAAASUVORK5CYII=");

  static final byte[] WEBP_1X1 =
      Base64.getDecoder().decode("UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=");

  final RunLease lease =
      RunLease.builder().ownerId("owner").taskId("task").runId("run").goalRevision(1).build();

  private ToolResultBlock invokeInspect(
      byte[] fileBytes, Boolean supportsVision, Exception downloadError) throws Exception {
    FencedSandbox fenced = mock(FencedSandbox.class);
    if (downloadError != null) {
      when(fenced.downloadFile(anyString())).thenThrow(downloadError);
    } else {
      when(fenced.downloadFile("outputs/arch.png")).thenReturn(fileBytes);
      when(fenced.downloadFile("outputs/arch.webp")).thenReturn(fileBytes);
    }
    E2bRunSession session = mock(E2bRunSession.class);
    when(session.sandbox()).thenReturn(fenced);
    DemandSandbox demand = mock(DemandSandbox.class);
    when(demand.session()).thenReturn(session);

    StaticListableBeanFactory beans = new StaticListableBeanFactory();
    if (supportsVision != null) {
      TaskModelSelections selections = mock(TaskModelSelections.class);
      when(selections.supportsVision(lease)).thenReturn(supportsVision);
      beans.addBean("selections", selections);
    }
    WorkspaceSandboxTools tools =
        new WorkspaceSandboxTools(
            mock(WorkspaceOutputs.class),
            mock(WorkspaceFiles.class),
            Schedulers.immediate(),
            beans.getBeanProvider(TaskModelSelections.class));
    Toolkit toolkit = new Toolkit();
    tools.attach(
        toolkit, lease, demand, () -> true, Set.of(AgentTool.INSPECT_SANDBOX_IMAGE.getCode()));
    String path = fileBytes == WEBP_1X1 ? "outputs/arch.webp" : "outputs/arch.png";
    Map<String, Object> input = Map.of("sandboxPath", path);
    ToolUseBlock use =
        ToolUseBlock.builder()
            .id("call-1")
            .name(AgentTool.INSPECT_SANDBOX_IMAGE.getCode())
            .input(input)
            .build();
    return toolkit
        .getTool(AgentTool.INSPECT_SANDBOX_IMAGE.getCode())
        .callAsync(ToolCallParam.builder().toolUseBlock(use).input(input).build())
        .block();
  }

  @Test
  void visionModelReceivesImageBlockAndMetadataForPngAndWebpWithoutCreatingDocumentArtifact()
      throws Exception {
    ToolResultBlock pngResult = invokeInspect(PNG_1X1, true, null);
    assertThat(pngResult.getState()).isNotEqualTo(ToolResultState.ERROR);
    assertThat(pngResult.getOutput()).filteredOn(ImageBlock.class::isInstance).hasSize(1);
    ImageBlock image =
        (ImageBlock)
            pngResult.getOutput().stream()
                .filter(ImageBlock.class::isInstance)
                .findFirst()
                .orElseThrow();
    Base64Source source = (Base64Source) image.getSource();
    assertThat(source.getMediaType()).isEqualTo("image/png");
    assertThat(source.getData()).isEqualTo(Base64.getEncoder().encodeToString(PNG_1X1));
    String meta = ((TextBlock) pngResult.getOutput().getFirst()).getText();
    assertThat(meta)
        .contains("\"mimeType\":\"image/png\"")
        .contains("\"width\":1")
        .contains("\"height\":1")
        .contains("\"visionAttached\":true");

    ToolResultBlock webpResult = invokeInspect(WEBP_1X1, true, null);
    assertThat(webpResult.getState()).isNotEqualTo(ToolResultState.ERROR);
    assertThat(webpResult.getOutput()).filteredOn(ImageBlock.class::isInstance).hasSize(1);
    String webpMeta = ((TextBlock) webpResult.getOutput().getFirst()).getText();
    assertThat(webpMeta).contains("\"mimeType\":\"image/webp\"").contains("\"width\":1");
  }

  @Test
  void nonVisionModelReceivesMetadataOnlyWithoutImageBlock() throws Exception {
    ToolResultBlock result = invokeInspect(PNG_1X1, false, null);
    assertThat(result.getState()).isNotEqualTo(ToolResultState.ERROR);
    assertThat(result.getOutput()).noneMatch(ImageBlock.class::isInstance);
    String meta = ((TextBlock) result.getOutput().getFirst()).getText();
    assertThat(meta)
        .contains("\"mimeType\":\"image/png\"")
        .contains("\"width\":1")
        .contains("\"height\":1")
        .contains("\"visionAttached\":false");
  }

  @Test
  void invalidOrOversizedImagesReturnCorrectableErrorAndFatalSandboxFailuresRethrow()
      throws Exception {
    ToolResultBlock invalid = invokeInspect("not an image".getBytes(), true, null);
    assertThat(invalid.getState()).isEqualTo(ToolResultState.ERROR);
    assertThat(invalid.getOutput()).noneMatch(ImageBlock.class::isInstance);
    assertThat(((TextBlock) invalid.getOutput().getFirst()).getText()).contains("invalid_image");

    ToolResultBlock oversized = invokeInspect(new byte[6 * 1024 * 1024 + 1], true, null);
    assertThat(oversized.getState()).isEqualTo(ToolResultState.ERROR);
    assertThat(((TextBlock) oversized.getOutput().getFirst()).getText())
        .contains("image_too_large");

    assertThatThrownBy(
            () ->
                invokeInspect(
                    PNG_1X1, true, new SandboxFailure(SandboxFailureCode.SANDBOX_DEADLINE)))
        .isInstanceOf(SandboxFailure.class);
  }

  @Test
  void snapshotWithoutInspectSandboxImageIsRejectedAndPromptsGuideCorrectUsage() {
    CapabilitySnapshot current =
        PromptFixtures.snapshot(Set.of("image", "html"), true, false, false);
    assertThat(current.toolNames()).contains(AgentTool.INSPECT_SANDBOX_IMAGE.getCode());
    assertThat(TaskToolCatalog.expected(current))
        .contains(AgentTool.INSPECT_SANDBOX_IMAGE.getCode());

    Set<String> incompleteTools = new HashSet<>(current.toolNames());
    incompleteTools.remove(AgentTool.INSPECT_SANDBOX_IMAGE.getCode());
    CapabilitySnapshot incomplete = current.toBuilder().toolNames(incompleteTools).build();
    assertThatThrownBy(() -> TaskToolCatalog.expected(incomplete))
        .isInstanceOf(IllegalStateException.class);

    String prompt = AgentPromptComposer.compose(current);
    assertThat(prompt)
        .contains(
            "inspect_sandbox_image", "publish_workspace_output", "不要调用 prepare_document_artifact");
  }
}
