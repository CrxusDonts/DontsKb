package com.donts.backend.agent.infrastructure.engine.checkpoint;

import com.donts.backend.agent.application.approval.dto.ProposalResolution;
import com.donts.backend.agent.application.approval.port.ApprovalStore;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.infrastructure.engine.capture.CaptureTools;
import com.donts.backend.agent.infrastructure.engine.contentedit.DocumentTool;
import com.donts.backend.agent.infrastructure.engine.contentedit.EditTools;
import com.donts.backend.agent.infrastructure.engine.mcp.McpActionTools;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import io.agentscope.core.event.ConfirmResult;
import io.agentscope.core.message.*;
import io.agentscope.core.state.AgentState;
import io.agentscope.core.state.AgentStateStore;
import io.agentscope.core.util.MessageUtils;
import java.util.*;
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
    return input(lease, state, fallback, Map.of());
  }

  public List<Msg> input(
      ExecutionLease lease,
      AgentStateStore state,
      List<Msg> fallback,
      Map<String, String> systemDecisions) {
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
    List<ProposalResolution> currentResolutions = approvals.resolutions(lease);
    Map<String, ProposalResolution> resolutions =
        currentResolutions.stream()
            .filter(r -> r.goalRevision() == lease.goalRevision())
            .collect(Collectors.toMap(ProposalResolution::callId, Function.identity()));
    List<ToolUseBlock> asking =
        pending.stream().filter(call -> call.getState() == ToolCallState.ASKING).toList();
    // 3. ASK阶段仅恢复已决审批；待处理、执行中或未知结果继续暂停。
    if (!asking.isEmpty()) {
      Msg confirmation = confirmation(asking, resolutions, systemDecisions);
      return List.of(confirmation);
    }
    // 4. 外部执行阶段只注入匹配callId的正式回执，不在框架中重放业务写入。
    ArrayList<ContentBlock> blocks = new ArrayList<ContentBlock>();
    for (ToolUseBlock call : pending) {
      if (!Set.of(
              EditTools.PREPARE,
              EditTools.CREATE,
              CaptureTools.CREATE,
              McpActionTools.PREPARE,
              DocumentTool.REQUEST.getCode())
          .contains(call.getName())) {
        throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
      }
      ProposalResolution resolution = resolutions.get(call.getId());
      if (resolution == null || resolution.receipt() == null) {
        throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
      }
      String receiptJson = JsonUtils.toJson(resolution.receipt());
      blocks.add(ToolResultBlock.text(receiptJson).withIdAndName(call.getId(), call.getName()));
    }
    Msg receipts = Msg.builder().role(MsgRole.TOOL).name("DontsKb").content(blocks).build();
    return List.of(receipts);
  }

  private Msg confirmation(
      List<ToolUseBlock> asking,
      Map<String, ProposalResolution> resolutions,
      Map<String, String> systemDecisions) {
    ArrayList<ConfirmResult> decisions = new ArrayList<ConfirmResult>();
    for (ToolUseBlock call : asking) {
      ProposalResolution resolution = resolutions.get(call.getId());
      if (resolution == null) {
        String reason = systemDecisions.get(call.getId());
        if (!call.getName().equals(DocumentTool.REQUEST.getCode()) || reason == null) {
          throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
        }
        String diagnostic =
            JsonUtils.toJson(
                Map.of(
                    "decisionSource",
                    "system_validation",
                    "diagnostic",
                    JsonUtils.fromJson(reason, Object.class)));
        decisions.add(new ConfirmResult(false, call, null, diagnostic));
        continue;
      }
      if (Set.of("pending", "executing", "unknown").contains(resolution.status())) {
        throw new ApprovalRequiredException();
      }
      decisions.add(
          new ConfirmResult(
              resolution.receipt() != null, call, null, "产品提案状态：" + resolution.status()));
    }
    return Msg.builder()
        .role(MsgRole.USER)
        .metadata(Map.of(Msg.METADATA_CONFIRM_RESULTS, decisions))
        .build();
  }
}
