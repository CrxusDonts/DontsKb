package com.donts.backend.agent.infrastructure.engine.checkpoint;

import com.donts.backend.agent.application.approval.dto.ProposalResolution;
import com.donts.backend.agent.application.approval.dto.ProposalStatus;
import com.donts.backend.agent.application.approval.dto.UserInputContent;
import com.donts.backend.agent.application.approval.dto.UserInputProtocol;
import com.donts.backend.agent.application.approval.dto.UserInputResponse;
import com.donts.backend.agent.application.approval.port.ApprovalStore;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import com.donts.backend.agent.infrastructure.engine.capture.CaptureTools;
import com.donts.backend.agent.infrastructure.engine.contentedit.DocumentTool;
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
  /** 决断结果中的稳定状态键。 */
  private static final String STATUS = "status";

  /**
   * 读取审批状态；只处理当前目标修订对应的决定。
   */
  private final ApprovalStore approvals;

  public List<Msg> input(RunLease lease, AgentStateStore state, List<Msg> fallback) {
    return input(lease, state, fallback, Map.of());
  }

  public List<Msg> input(
      RunLease lease,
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
    // 预算中间件在权限评估前失败时，2.0.4只保存尚未派发的PENDING；空输入交回原生权限流程。
    if (pending.stream().allMatch(call -> call.getState() == ToolCallState.PENDING)) {
      return List.of();
    }
    // 2.0.4的SchemaOnlyTool暂停保留ALLOWED，并在assistant上保存原生外部请求关联标记。
    // ALLOWED本身不能证明执行阶段：孤立放行或未知副作用不得通过空输入重派。
    Msg lastAssistant = MessageUtils.lastAssistantMessage(saved.get().getContext());
    Object externalReply =
        lastAssistant == null || lastAssistant.getMetadata() == null
            ? null
            : lastAssistant.getMetadata().get(Msg.METADATA_EXTERNAL_EXECUTION_REQUEST_REPLY_ID);
    boolean nativeExternal = externalReply instanceof String replyId && !replyId.isBlank();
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
      // 原生权限预检遇ASK会暂停整批，同行ALLOWED尚未执行；其他阶段不能随确认一起重派。
      if (nativeExternal
          || pending.stream()
              .anyMatch(
                  call ->
                      call.getState() != ToolCallState.ASKING
                          && call.getState() != ToolCallState.ALLOWED)) {
        throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
      }
      Msg confirmation = confirmation(asking, resolutions, systemDecisions);
      return List.of(confirmation);
    }
    boolean submitted =
        pending.stream().allMatch(call -> call.getState() == ToolCallState.SUBMITTED);
    boolean externalAllowed =
        nativeExternal
            && pending.stream().allMatch(call -> call.getState() == ToolCallState.ALLOWED);
    if (!submitted && !externalAllowed) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    // 4. 外部执行阶段只注入匹配callId的正式回执，不在框架中重放业务写入。
    ArrayList<ContentBlock> blocks = externalResultBlocks(lease, pending, resolutions);
    Msg receipts = Msg.builder().role(MsgRole.TOOL).name("DontsKb").content(blocks).build();
    return List.of(receipts);
  }

  private ArrayList<ContentBlock> externalResultBlocks(
      RunLease lease, List<ToolUseBlock> pending, Map<String, ProposalResolution> resolutions) {
    ArrayList<ContentBlock> blocks = new ArrayList<ContentBlock>();
    for (ToolUseBlock call : pending) {
      if (!Set.of(
              CaptureTools.CREATE,
              McpActionTools.PREPARE,
              DocumentTool.REQUEST.getCode(),
              AgentToolNames.ASK_USER,
              AgentToolNames.REQUEST_MCP_ACCESS)
          .contains(call.getName())) {
        throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
      }
      ProposalResolution resolution = resolutions.get(call.getId());
      if (AgentToolNames.ASK_USER.equals(call.getName())) {
        blocks.add(userInputResultBlock(lease, call, resolution));
        continue;
      }
      if (AgentToolNames.REQUEST_MCP_ACCESS.equals(call.getName())) {
        blocks.add(mcpAccessResultBlock(call, resolution));
        continue;
      }
      if (resolution == null || resolution.receipt() == null) {
        throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
      }
      String receiptJson =
          JsonUtils.toJson(Map.of(STATUS, resolution.status(), "receipt", resolution.receipt()));
      blocks.add(ToolResultBlock.text(receiptJson).withIdAndName(call.getId(), call.getName()));
    }
    return blocks;
  }

  private ContentBlock mcpAccessResultBlock(ToolUseBlock call, ProposalResolution resolution) {
    if (resolution == null) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    ProposalStatus status = ProposalStatus.fromCode(resolution.status());
    if (status.isUnresolved()) {
      throw new ApprovalRequiredException();
    }
    Map<String, Object> result;
    if (status != ProposalStatus.APPLIED) {
      result = Map.of(STATUS, status.getCode());
    } else if (resolution.response() == null) {
      result = Map.of(STATUS, "authorization_unavailable");
    } else {
      Object approvedScope = JsonUtils.fromJson(resolution.response(), Object.class);
      result = Map.of(STATUS, status.getCode(), "scope", approvedScope);
    }
    return ToolResultBlock.text(JsonUtils.toJson(result))
        .withIdAndName(call.getId(), call.getName());
  }

  private ContentBlock userInputResultBlock(
      RunLease lease, ToolUseBlock call, ProposalResolution resolution) {
    if (resolution == null) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    if (ProposalStatus.findByCode(resolution.status())
        .filter(ProposalStatus::isUnresolved)
        .isPresent()) {
      throw new ApprovalRequiredException();
    }
    if (resolution.receipt() == null || resolution.response() == null) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    UserInputContent content =
        JsonUtils.fromJson(
            approvals.body(lease.ownerId(), resolution.receipt().targetId()),
            UserInputContent.class);
    UserInputResponse response = JsonUtils.fromJson(resolution.response(), UserInputResponse.class);
    String resultJson = UserInputProtocol.formatToolResult(content, response);
    return ToolResultBlock.text(resultJson).withIdAndName(call.getId(), call.getName());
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
      if (ProposalStatus.findByCode(resolution.status())
          .filter(ProposalStatus::isUnresolved)
          .isPresent()) {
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
