package com.donts.backend.agent.infrastructure.engine;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.donts.backend.agent.application.execution.port.ExecutionHistoryStore;
import com.donts.backend.agent.application.execution.port.RunControl;
import com.donts.backend.agent.application.sandbox.dto.ExecutionInputs;
import com.donts.backend.agent.application.task.dto.CapabilitySnapshot;
import com.donts.backend.agent.application.task.dto.RunInput;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.StreamSink;
import com.donts.backend.agent.application.task.port.TaskBudgetStore;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import com.donts.backend.agent.domain.task.model.ApprovalMode;
import com.donts.backend.agent.infrastructure.engine.approval.UserInputTools;
import com.donts.backend.agent.infrastructure.engine.checkpoint.ApprovalResumption;
import com.donts.backend.agent.infrastructure.engine.checkpoint.FencedAgentStateStore;
import com.donts.backend.agent.infrastructure.engine.contentedit.DiagramRenderTool;
import com.donts.backend.agent.infrastructure.engine.contentedit.DocumentAuthoringTools;
import com.donts.backend.agent.infrastructure.engine.delegation.DelegateTasksTool;
import com.donts.backend.agent.infrastructure.engine.model.SelectedTaskModel;
import com.donts.backend.agent.infrastructure.engine.observability.AgentTracer;
import com.donts.backend.agent.infrastructure.engine.sandbox.SandboxExecution;
import com.donts.backend.agent.infrastructure.sandbox.DemandSandbox;
import io.agentscope.core.tool.AgentTool;
import io.agentscope.core.tool.Toolkit;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.function.BooleanSupplier;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import reactor.core.scheduler.Schedulers;

class LeaseStreamVisionTest {
  @Test
  void nullVisionSupportedDefaultsToFalseConsistentlyAcrossAllTools() {
    RunLease lease =
        RunLease.builder()
            .ownerId("owner")
            .taskId("task-1")
            .conversationId("conv-1")
            .runId("run-1")
            .goalRevision(1)
            .fencing(1)
            .build();
    Set<String> toolNames = new HashSet<>(AgentToolNames.MANDATORY_CORE_NAMES);
    toolNames.addAll(AgentToolNames.SANDBOX_NAMES);
    toolNames.add(AgentToolNames.RENDER_DIAGRAM);
    toolNames.add(AgentToolNames.DELEGATE_TASKS);
    CapabilitySnapshot snapshot =
        CapabilitySnapshot.builder()
            .schemaVersion(CapabilitySnapshot.CURRENT_SCHEMA_VERSION)
            .taskId("task-1")
            .admissionGoalRevision(1)
            .toolNames(toolNames)
            .askToolNames(AgentToolNames.approvalsFor(toolNames))
            .artifactKinds(Set.of())
            .mcpScopes(List.of())
            .sandboxEnabled(true)
            .executionInputs(ExecutionInputs.empty())
            .approvalMode(ApprovalMode.DEFAULT)
            .skills(List.of())
            .build();
    RunInput input = RunInput.builder().lease(lease).goal("test").capabilities(snapshot).build();

    DocumentAuthoringTools docTools = mock(DocumentAuthoringTools.class);
    when(docTools.toolkit(any(), any(), any(), any(), any(), any())).thenReturn(new Toolkit());
    DiagramRenderTool diagramTools = mock(DiagramRenderTool.class);
    when(diagramTools.toolkit(any(), any(), any(), any())).thenReturn(new Toolkit());
    DelegateTasksTool delegateTools = mock(DelegateTasksTool.class);
    AgentTool delegateTool = mock(AgentTool.class);
    when(delegateTool.getName()).thenReturn(AgentToolNames.DELEGATE_TASKS);
    when(delegateTools.tool(any(), any(), any(), any(), any(), any())).thenReturn(delegateTool);
    UserInputTools userInputTools = mock(UserInputTools.class);
    Toolkit userInputToolkit = new Toolkit();
    AgentTool askTool = mock(AgentTool.class);
    when(askTool.getName()).thenReturn(UserInputTools.ASK_USER);
    userInputToolkit.registerAgentTool(askTool);
    when(userInputTools.toolkit(any())).thenReturn(userInputToolkit);

    SelectedTaskModel model = mock(SelectedTaskModel.class);
    when(model.forDelegation()).thenReturn(model);
    when(model.forCompaction()).thenReturn(model);

    LeaseStream stream =
        new LeaseStream(
            input,
            mock(StreamSink.class),
            mock(RunControl.class),
            mock(DemandSandbox.class),
            mock(FencedAgentStateStore.class),
            null,
            null,
            null,
            docTools,
            diagramTools,
            null,
            null,
            mock(ApprovalResumption.class),
            mock(TaskFence.class),
            mock(TaskBudgetStore.class),
            mock(ExecutionHistoryStore.class),
            Schedulers.immediate(),
            mock(SandboxExecution.class),
            null,
            userInputTools,
            null,
            null,
            delegateTools,
            null,
            null,
            null,
            AgentTracer.noop());

    stream.harness(model);

    ArgumentCaptor<BooleanSupplier> docVision = ArgumentCaptor.forClass(BooleanSupplier.class);
    verify(docTools).toolkit(eq(lease), any(), any(), any(), any(), docVision.capture());
    assertThat(docVision.getValue().getAsBoolean()).isFalse();

    ArgumentCaptor<BooleanSupplier> diagramVision = ArgumentCaptor.forClass(BooleanSupplier.class);
    verify(diagramTools).toolkit(eq(lease), any(), any(), diagramVision.capture());
    assertThat(diagramVision.getValue().getAsBoolean()).isFalse();

    ArgumentCaptor<BooleanSupplier> delegateVision = ArgumentCaptor.forClass(BooleanSupplier.class);
    verify(delegateTools)
        .tool(eq(lease), eq(snapshot), any(), any(), any(), delegateVision.capture());
    assertThat(delegateVision.getValue().getAsBoolean()).isFalse();
  }
}
