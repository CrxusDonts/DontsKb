package com.donts.backend.agent.infrastructure.engine;

import com.donts.backend.agent.application.execution.dto.IncompleteModelOutputException;
import com.donts.backend.agent.application.model.TaskModelSelections;
import com.donts.backend.agent.application.model.dto.ModelExecutionOptions;
import com.donts.backend.agent.application.task.dto.ExecutionBudgetRemaining;
import com.donts.backend.agent.application.task.dto.RunInput;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskBudgetStore;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.application.task.port.TaskStreamStore;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import com.donts.backend.agent.domain.task.model.CreateDocumentRequirement;
import com.donts.backend.agent.domain.task.model.EditRequirement;
import com.donts.backend.agent.domain.task.model.OutputRequirement;
import com.donts.backend.agent.infrastructure.engine.checkpoint.FencedAgentStateStore;
import com.donts.backend.agent.infrastructure.engine.model.RecoveryToolPolicy;
import com.donts.backend.agent.infrastructure.engine.prompt.AgentPrompt;
import com.donts.backend.common.json.JsonUtils;
import io.agentscope.core.event.AgentEvent;
import io.agentscope.core.event.ModelCallStartEvent;
import io.agentscope.core.event.TextBlockDeltaEvent;
import io.agentscope.core.event.ToolResultEndEvent;
import io.agentscope.core.message.Msg;
import io.agentscope.core.message.MsgRole;
import io.agentscope.core.message.TextBlock;
import io.agentscope.core.message.ToolResultBlock;
import io.agentscope.core.message.ToolResultState;
import io.agentscope.core.message.ToolUseBlock;
import io.agentscope.core.state.AgentState;
import io.agentscope.core.util.MessageUtils;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;

/** 模型输出截断后的单次检查点恢复规划器。 */
class TruncationRecovery {
  /** 任务预算查询端口。 */
  private final TaskBudgetStore budgets;

  /** 会话模型选择入口。 */
  private final TaskModelSelections modelSelections;

  /** 任务租约围栏端口。 */
  private final TaskFence fence;

  /** 当前目标修订对应的框架检查点。 */
  private final FencedAgentStateStore guarded;

  /** 用于检查点和流写入的当前租约。 */
  private final RunLease lease;

  /** 当前运行最近一次成功的工具调用 ID。 */
  private final AtomicReference<String> completedTool = new AtomicReference<>();

  /** 第一次调用可通过检查点中相同的最后一条用户消息验证，不重新添加输入。 */
  private final String initialGoalId;

  /** 只有本次首轮可使用初始目标检查点；其它回合必须有已经确认的工具回执。 */
  private final AtomicInteger modelCalls = new AtomicInteger();

  /** 截断回合是否推送过需要关闭的答复流。 */
  private final AtomicBoolean streamingAnswer = new AtomicBoolean();

  /** 已使用一次恢复，或当前执行不启用自动恢复。 */
  private boolean disabled;

  /** 此次修订冻结的交付要求和能力。 */
  private final RunInput input;

  /**
   * 一次恢复请求。
   *
   * @param instruction 发给模型的恢复指令
   * @param tools 下一次请求的可选工具约束
   */
  record RecoveryPlan(String instruction, RecoveryToolPolicy tools) {}

  /**
   * 已成功读取且可用于局部替换的冻结作品源码。
   *
   * @param materialId 已保存的源码材料标识
   * @param kind 回执确认的可编辑作品类型
   */
  private record EditableSource(String materialId, String kind) {}

  TruncationRecovery(
      TaskBudgetStore budgets,
      TaskModelSelections modelSelections,
      TaskFence fence,
      FencedAgentStateStore guarded,
      RunInput input,
      Msg initialGoal) {
    this.budgets = budgets;
    this.modelSelections = modelSelections;
    this.fence = fence;
    this.guarded = guarded;
    this.input = input;
    this.initialGoalId = initialGoal.getId();
    this.lease = input.lease();
    this.disabled = input.workflow() != null;
  }

  void observe(AgentEvent event) {
    if (event instanceof ToolResultEndEvent tool && tool.getState() == ToolResultState.SUCCESS) {
      completedTool.set(tool.getToolCallId());
    } else if (event instanceof ModelCallStartEvent) {
      modelCalls.incrementAndGet();
      streamingAnswer.set(false);
    } else if (event instanceof TextBlockDeltaEvent) {
      streamingAnswer.set(true);
    }
  }

  void disable() {
    disabled = true;
  }

  void closePartialAnswer(TaskStreamStore streams) {
    if (streamingAnswer.get()) {
      streams.retryAnswer(lease);
    }
  }

  RecoveryPlan replan(IncompleteModelOutputException incomplete, boolean awaitingExternalResult) {
    if (awaitingExternalResult
        || disabled
        || incomplete == null
        || !incomplete.canReplanAfterTruncation()) {
      return null;
    }
    String completedToolId = completedTool.get();
    if (completedToolId == null && modelCalls.get() != 1) {
      return null;
    }
    List<Msg> checkpoint = safeReplanCheckpoint(completedToolId);
    if (checkpoint.isEmpty() || !hasRecoveryBudget()) {
      return null;
    }
    AgentPrompt instruction =
        incomplete.isToolOutput()
            ? AgentPrompt.TRUNCATED_TOOL_RECOVERY
            : AgentPrompt.TRUNCATED_STEP_RECOVERY;
    return plan(incomplete, instruction, checkpoint);
  }

  private RecoveryPlan plan(
      IncompleteModelOutputException failure, AgentPrompt instruction, List<Msg> checkpoint) {
    IncompleteModelOutputException.InterruptedTool interrupted = failure.getInterruptedTool();
    if (interrupted == null || !AgentToolNames.WRITE_FILE.equals(interrupted.name())) {
      return new RecoveryPlan(instruction.text(), null);
    }
    String path = RecoveryToolPolicy.editablePath(interrupted.path());
    Map<String, ToolUseBlock> reads = new LinkedHashMap<>();
    for (Msg message : checkpoint) {
      for (ToolUseBlock call : message.getContentBlocks(ToolUseBlock.class)) {
        if (AgentToolNames.READ_BLOCK_SOURCE.equals(call.getName())
            || AgentToolNames.READ_FILE.equals(call.getName())) {
          reads.put(call.getId(), call);
        }
      }
    }
    Map<EditableSource, Boolean> sources = new LinkedHashMap<>();
    for (Msg message : checkpoint.reversed()) {
      for (ToolResultBlock result : message.getContentBlocks(ToolResultBlock.class).reversed()) {
        ToolUseBlock call = reads.get(result.getId());
        if (call == null || !RecoveryToolPolicy.confirmed(result)) {
          continue;
        }
        if (AgentToolNames.READ_FILE.equals(call.getName())) {
          RecoveryPlan local = fileEditPlan(instruction, resultText(result), call.getInput(), path);
          if (local != null) {
            return local;
          }
        } else if (interrupted.path() == null) {
          EditableSource source = editableSource(resultText(result));
          if (source != null) {
            sources.putIfAbsent(source, matchesDocumentRequirement(call.getInput()));
          }
        }
      }
    }
    RecoveryPlan artifact = artifactEditPlan(instruction, sources);
    return artifact == null ? new RecoveryPlan(instruction.text(), null) : artifact;
  }

  private static String resultText(ToolResultBlock result) {
    return result.getOutput().stream()
        .filter(TextBlock.class::isInstance)
        .map(TextBlock.class::cast)
        .map(TextBlock::getText)
        .findFirst()
        .orElse("");
  }

  private RecoveryPlan fileEditPlan(
      AgentPrompt instruction, String text, Map<String, Object> arguments, String interruptedPath) {
    if (input.capabilities().toolNames().contains(AgentToolNames.EDIT_FILE)
        && interruptedPath != null
        && arguments.get("path") instanceof String readPath
        && interruptedPath.equals(RecoveryToolPolicy.editablePath(readPath))
        && !text.isBlank()
        && !text.startsWith("Error: ")) {
      RecoveryToolPolicy local =
          new RecoveryToolPolicy(AgentToolNames.EDIT_FILE, interruptedPath, null);
      return new RecoveryPlan(
          instruction.text() + "\n" + AgentPrompt.TRUNCATED_FILE_EDIT_RECOVERY.text(), local);
    }
    return null;
  }

  private RecoveryPlan artifactEditPlan(
      AgentPrompt instruction, Map<EditableSource, Boolean> sources) {
    if (sources.isEmpty()
        || !input.capabilities().toolNames().contains(AgentToolNames.PREPARE_DOCUMENT_ARTIFACT)
        || input.deliveryRequirements().stream()
            .anyMatch(
                item ->
                    item instanceof OutputRequirement
                        || item instanceof CreateDocumentRequirement)) {
      return null;
    }
    List<EditableSource> matches =
        sources.entrySet().stream().filter(Map.Entry::getValue).map(Map.Entry::getKey).toList();
    if (matches.isEmpty()
        && input.deliveryRequirements().stream().anyMatch(EditRequirement.class::isInstance)) {
      return null;
    }
    EditableSource bound = matches.size() == 1 ? matches.getFirst() : null;
    RecoveryToolPolicy policy =
        bound == null
            ? new RecoveryToolPolicy(AgentToolNames.PREPARE_DOCUMENT_ARTIFACT, null, null)
            : new RecoveryToolPolicy(
                AgentToolNames.PREPARE_DOCUMENT_ARTIFACT, bound.materialId(), bound.kind());
    EditableSource hint =
        bound == null && sources.size() == 1 ? sources.keySet().iterator().next() : bound;
    String guidance =
        instruction.text() + "\n" + AgentPrompt.TRUNCATED_ARTIFACT_EDIT_RECOVERY.text();
    if (hint != null) {
      guidance +=
          "\n"
              + JsonUtils.toJson(
                  Map.of("sourceMaterialId", hint.materialId(), "kind", hint.kind()));
    }
    return new RecoveryPlan(guidance, policy);
  }

  private boolean matchesDocumentRequirement(Map<String, Object> arguments) {
    return input.deliveryRequirements().stream()
        .filter(EditRequirement.class::isInstance)
        .map(EditRequirement.class::cast)
        .anyMatch(
            edit ->
                edit.documentId().equals(arguments.get("documentId"))
                    && arguments.get("expectedRevision") instanceof Number revision
                    && edit.baseRevision() == revision.longValue());
  }

  private EditableSource editableSource(String receipt) {
    try {
      Map<?, ?> payload = JsonUtils.fromJson(receipt, Map.class);
      return payload != null
              && payload.get("sourceMaterialId") instanceof String material
              && !material.isBlank()
              && payload.get("source") instanceof String source
              && !source.isBlank()
              && payload.get("editableArtifactKind") instanceof String kind
              && input.capabilities().artifactKinds().contains(kind)
          ? new EditableSource(material, kind)
          : null;
    } catch (RuntimeException invalidReceipt) {
      return null;
    }
  }

  private boolean hasRecoveryBudget() {
    ExecutionBudgetRemaining remaining = budgets.remaining(lease);
    if (remaining.activeMillis() < ModelExecutionOptions.MIN_ACTIVE_MILLIS
        || remaining.modelRequests() < 1) {
      return false;
    }
    ModelExecutionOptions current =
        modelSelections.initialOptions(lease.ownerId(), lease.conversationId());
    return budgets.canReserveOutputTokens(lease, current.maxOutputTokens());
  }

  private List<Msg> safeReplanCheckpoint(String completedToolId) {
    return fence.fenced(
        lease,
        () ->
            guarded
                .get(lease.ownerId(), lease.runId(), "agent_state", AgentState.class)
                .map(AgentState::getContext)
                .filter(
                    context -> MessageUtils.extractPendingToolCalls(context, "DontsKb").isEmpty())
                .filter(context -> matchesCheckpoint(context, completedToolId))
                .orElseGet(List::of));
  }

  private boolean matchesCheckpoint(List<Msg> context, String completedToolId) {
    if (completedToolId == null) {
      return !context.isEmpty()
          && context.getLast().getRole() == MsgRole.USER
          && initialGoalId.equals(context.getLast().getId());
    }
    return context.stream()
        .flatMap(msg -> msg.getContentBlocks(ToolResultBlock.class).stream())
        .anyMatch(
            result ->
                completedToolId.equals(result.getId()) && RecoveryToolPolicy.confirmed(result));
  }
}
