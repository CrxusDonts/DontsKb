package com.donts.backend.agent;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.donts.backend.agent.application.approval.port.ApprovalStore;
import com.donts.backend.agent.application.content.DocumentCandidates;
import com.donts.backend.agent.application.content.ModelReferences;
import com.donts.backend.agent.application.content.ModelToolCalls;
import com.donts.backend.agent.application.content.artifact.ModelArtifactReferences;
import com.donts.backend.agent.application.content.tool.CandidateContentSources;
import com.donts.backend.agent.application.content.tool.CandidateToolHandlers;
import com.donts.backend.agent.application.content.tool.CandidateToolOperations;
import com.donts.backend.agent.application.execution.LoopProgressGuard;
import com.donts.backend.agent.application.execution.dto.ToolOutcome;
import com.donts.backend.agent.application.execution.port.ExecutionHistoryStore;
import com.donts.backend.agent.application.execution.tool.ToolDispatcher;
import com.donts.backend.agent.application.execution.tool.ToolHandler;
import com.donts.backend.agent.application.sandbox.port.SandboxFiles;
import com.donts.backend.agent.application.task.CorrectionProgress;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskBudgetStore;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.infrastructure.engine.AgentScopeToolBridge;
import com.donts.backend.agent.infrastructure.engine.contentedit.DocumentReadTools;
import com.donts.backend.identity.api.ExecutionIdentity;
import io.agentscope.core.message.ToolUseBlock;
import io.agentscope.core.tool.Toolkit;
import java.time.Clock;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.BooleanSupplier;
import reactor.core.scheduler.Scheduler;

final class CandidateToolFixtures {
  private final DocumentReadTools reads;
  private final DocumentCandidates candidates;
  private final Scheduler scheduler;
  private final List<ToolHandler<?, ?>> handlers;

  CandidateToolFixtures(
      DocumentReadTools reads,
      DocumentCandidates candidates,
      ModelReferences references,
      TaskFence fence,
      Scheduler scheduler,
      ModelArtifactReferences artifactReferences,
      CorrectionProgress progress,
      ModelToolCalls calls) {
    this.reads = reads;
    this.candidates = candidates;
    this.scheduler = scheduler;
    var sources = new CandidateContentSources(candidates);
    var operations =
        new CandidateToolOperations(
            candidates, references, fence, artifactReferences, progress, calls, sources);
    var tools = new CandidateToolHandlers(operations);
    this.handlers =
        List.of(
            tools.prepareDocumentCreate(),
            tools.prepareDocumentEdit(),
            tools.inspectDocumentCandidate(),
            tools.reviseDocumentCandidate(),
            tools.discardDocumentCandidate(),
            tools.applyDocumentCandidate());
  }

  DocumentReadTools reads() {
    return reads;
  }

  DocumentCandidates candidates() {
    return candidates;
  }

  ToolDispatcher dispatcher(
      TaskBudgetStore budgets,
      ExecutionHistoryStore history,
      ApprovalStore approvals,
      ToolHandler<?, ?>... otherHandlers) {
    var registered = new ArrayList<>(handlers);
    registered.addAll(List.of(otherHandlers));
    var identity = mock(ExecutionIdentity.class);
    when(identity.isActive(any())).thenReturn(true);
    return new ToolDispatcher(
        registered,
        budgets,
        history,
        approvals,
        new LoopProgressGuard(),
        identity,
        Clock.systemUTC());
  }

  Toolkit toolkit(RunLease lease, BooleanSupplier active) {
    return toolkit(lease, active, null);
  }

  Toolkit toolkit(RunLease lease, BooleanSupplier active, SandboxFiles sandbox) {
    var dispatcher =
        dispatcher(
            mock(TaskBudgetStore.class),
            mock(ExecutionHistoryStore.class),
            mock(ApprovalStore.class));
    var toolkit = reads.toolkit(lease, active);
    var bridge = new AgentScopeToolBridge(dispatcher, scheduler);
    bridge.attach(
        toolkit,
        lease,
        CurrentEngineFixtures.snapshot(lease, sandbox != null, false),
        active::getAsBoolean,
        sandbox,
        new AtomicReference<>(),
        new AtomicReference<>());
    return toolkit;
  }

  ToolOutcome<?> dispatch(RunLease lease, ToolUseBlock call) {
    var dispatcher =
        dispatcher(
            mock(TaskBudgetStore.class),
            mock(ExecutionHistoryStore.class),
            mock(ApprovalStore.class));
    return dispatcher.dispatch(
        lease,
        CurrentEngineFixtures.snapshot(lease, false, false),
        call.getId(),
        call.getName(),
        call.getInput(),
        () -> true,
        false);
  }
}
