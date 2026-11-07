package com.donts.backend.agent.infrastructure.engine.checkpoint;

import com.donts.backend.agent.application.approval.dto.ProposalResolution;
import com.donts.backend.agent.application.approval.port.ApprovalStore;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.infrastructure.engine.capture.CaptureTools;
import com.donts.backend.agent.infrastructure.engine.contentedit.EditTools;
import com.donts.backend.agent.infrastructure.engine.mcp.McpActionTools;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import io.agentscope.core.event.ConfirmResult;
import io.agentscope.core.message.ContentBlock;
import io.agentscope.core.message.Msg;
import io.agentscope.core.message.MsgRole;
import io.agentscope.core.message.ToolCallState;
import io.agentscope.core.message.ToolResultBlock;
import io.agentscope.core.message.ToolUseBlock;
import io.agentscope.core.state.AgentState;
import io.agentscope.core.state.AgentStateStore;
import io.agentscope.core.util.MessageUtils;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.function.Function;
import java.util.stream.Collectors;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

@Component
@RequiredArgsConstructor
public class ApprovalResumption {
  /**
   * 产品审批状态存储，只消费当前目标修订对应的权威决议。
   */
  private final ApprovalStore approvals;

  public List<Msg> input(ExecutionLease lease, AgentStateStore state, List<Msg> fallback) {
    // 1. 读取当前目标修订的受控断点，没有待处理工具调用时继续原输入。
    Optional<AgentState> saved =
        state.get(lease.ownerId(), lease.runId(), "agent_state", AgentState.class);
    if (saved.isEmpty()) {
      return fallback;
    }
    List<ToolUseBlock> pending =
        MessageUtils.extractPendingToolCalls(saved.get().getContext(), "DontsKb");
    if (pending.isEmpty()) {
      return fallback;
    }
    // 2. 只匹配同一目标修订的产品权威决议，旧目标或模型文本不能充当批准。
    Map<String, ProposalResolution> resolutions =
        approvals.resolutions(lease).stream()
            .filter(r -> r.goalRevision() == lease.goalRevision())
            .collect(Collectors.toMap(ProposalResolution::callId, Function.identity()));
    List<ToolUseBlock> asking =
        pending.stream().filter(call -> call.getState() == ToolCallState.ASKING).toList();
    // 3. ASK阶段仅恢复已决审批；待处理、执行中或未知结果继续暂停。
    if (!asking.isEmpty()) {
      ArrayList<ConfirmResult> decisions = new ArrayList<ConfirmResult>();
      for (ToolUseBlock call : asking) {
        ProposalResolution resolution = resolutions.get(call.getId());
        if (resolution == null) {
          throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
        }
        if (Set.of("pending", "executing", "unknown").contains(resolution.status())) {
          throw new ApprovalRequiredException();
        }
        decisions.add(
            new ConfirmResult(
                resolution.receipt() != null, call, null, "产品提案状态：" + resolution.status()));
      }
      return List.of(
          Msg.builder()
              .role(MsgRole.USER)
              .metadata(Map.of(Msg.METADATA_CONFIRM_RESULTS, decisions))
              .build());
    }
    // 4. 外部执行阶段只注入匹配callId的正式回执，不在框架中重放业务写入。
    ArrayList<ContentBlock> blocks = new ArrayList<ContentBlock>();
    for (ToolUseBlock call : pending) {
      if (!Set.of(EditTools.PREPARE, CaptureTools.CREATE, McpActionTools.PREPARE)
          .contains(call.getName())) {
        throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
      }
      ProposalResolution resolution = resolutions.get(call.getId());
      if (resolution == null || resolution.receipt() == null) {
        throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
      }
      blocks.add(
          ToolResultBlock.text(JsonUtils.toJson(resolution.receipt()))
              .withIdAndName(call.getId(), call.getName()));
    }
    return List.of(Msg.builder().role(MsgRole.TOOL).name("DontsKb").content(blocks).build());
  }
}
