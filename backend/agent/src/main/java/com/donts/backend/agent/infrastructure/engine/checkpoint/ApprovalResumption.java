package com.donts.backend.agent.infrastructure.engine.checkpoint;

import com.donts.backend.agent.application.approval.dto.DocumentEditContent;
import com.donts.backend.agent.application.approval.dto.OperationReceipt;
import com.donts.backend.agent.application.approval.dto.ProposalContent;
import com.donts.backend.agent.application.approval.dto.ProposalKind;
import com.donts.backend.agent.application.approval.dto.ProposalResolution;
import com.donts.backend.agent.application.approval.dto.ProposalStatus;
import com.donts.backend.agent.application.approval.dto.UserInputContent;
import com.donts.backend.agent.application.approval.dto.UserInputProtocol;
import com.donts.backend.agent.application.approval.dto.UserInputResponse;
import com.donts.backend.agent.application.approval.port.ApprovalStore;
import com.donts.backend.agent.application.content.dto.DocumentEditSummary;
import com.donts.backend.agent.application.conversation.MaterialCitationCanonicalizer;
import com.donts.backend.agent.application.conversation.dto.WorkRefSummary;
import com.donts.backend.agent.application.conversation.port.ConversationStore;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import com.donts.backend.agent.domain.task.model.CaptureRef;
import com.donts.backend.agent.domain.task.model.DocumentRef;
import com.donts.backend.agent.domain.task.model.WorkRef;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import io.agentscope.core.message.ContentBlock;
import io.agentscope.core.message.Msg;
import io.agentscope.core.message.MsgRole;
import io.agentscope.core.message.ToolCallState;
import io.agentscope.core.message.ToolResultBlock;
import io.agentscope.core.message.ToolResultState;
import io.agentscope.core.message.ToolUseBlock;
import io.agentscope.core.state.AgentState;
import io.agentscope.core.state.AgentStateStore;
import io.agentscope.core.util.MessageUtils;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.apache.commons.lang3.StringUtils;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

/**
 * 统一单跳恢复器：仅处理 {@code ToolSuspendException} 产生的挂起工具断点，
 * 按 {@code callId} 将本目标修订已决的 {@link ProposalResolution} 注入为 {@link MsgRole#TOOL} 回执。
 */
@Component
public class ApprovalResumption {
  /** 决断结果中的稳定状态键。 */
  private static final String STATUS = "status";

  /** 读取审批状态；只处理当前目标修订对应的决定。 */
  private final ApprovalStore approvals;

  /** 可选注入的会话引用存储端口，用于在审批通过恢复时同步登记并返回 {@code d<n>}/{@code c<n>} 短句柄。 */
  private final ObjectProvider<ConversationStore> conversations;

  @Autowired
  public ApprovalResumption(
      ApprovalStore approvals, ObjectProvider<ConversationStore> conversations) {
    this.approvals = approvals;
    this.conversations = conversations;
  }

  public ApprovalResumption(ApprovalStore approvals) {
    this(approvals, null);
  }

  /**
   * 构造恢复输入：无挂起断点时原样返回 {@code fallback}，存在挂起调用时注入权威回执消息。
   *
   * @param lease 当前运行租约
   * @param state 租约隔离的框架状态存储
   * @param fallback 无挂起断点时的初始输入
   * @return 下一步传给 HarnessAgent 的消息列表
   */
  public List<Msg> input(RunLease lease, AgentStateStore state, List<Msg> fallback) {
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
    if (pending.stream().allMatch(call -> call.getState() == ToolCallState.PENDING)) {
      return List.of();
    }
    Msg lastAssistant = MessageUtils.lastAssistantMessage(saved.get().getContext());
    Object externalReply =
        lastAssistant == null || lastAssistant.getMetadata() == null
            ? null
            : lastAssistant.getMetadata().get(Msg.METADATA_EXTERNAL_EXECUTION_REQUEST_REPLY_ID);
    boolean nativeExternal = externalReply instanceof String replyId && !replyId.isBlank();
    boolean submitted =
        pending.stream().allMatch(call -> call.getState() == ToolCallState.SUBMITTED);
    boolean externalAllowed =
        nativeExternal
            && pending.stream().allMatch(call -> call.getState() == ToolCallState.ALLOWED);
    if (!submitted && !externalAllowed) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }

    Map<String, ProposalResolution> resolutions =
        approvals.resolutions(lease).stream()
            .filter(r -> r.goalRevision() == lease.goalRevision())
            .collect(Collectors.toMap(ProposalResolution::callId, Function.identity()));
    List<ContentBlock> blocks = new ArrayList<>(pending.size());
    for (ToolUseBlock call : pending) {
      blocks.add(resultBlock(lease, call, resolutions.get(call.getId())));
    }
    Msg receipts = Msg.builder().role(MsgRole.TOOL).name("DontsKb").content(blocks).build();
    return List.of(receipts);
  }

  private ContentBlock resultBlock(
      RunLease lease, ToolUseBlock call, ProposalResolution resolution) {
    if (resolution == null) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    ProposalStatus status =
        ProposalStatus.findByCode(resolution.status())
            .orElseThrow(() -> new BusinessException(ErrorCode.OPERATION_CONFLICT));
    if (status == ProposalStatus.UNKNOWN) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    if (status.isUnresolved()) {
      throw new ApprovalRequiredException();
    }
    if (AgentToolNames.ASK_USER.equals(call.getName())
        || (resolution.receipt() != null
            && ProposalKind.USER_INPUT.getCode().equals(resolution.receipt().action()))) {
      return userInputResultBlock(lease, call, resolution);
    }
    if (isMcpAccessCall(call, resolution)) {
      return mcpAccessResultBlock(call, status, resolution);
    }
    Map<String, Object> body = new LinkedHashMap<>();
    body.put(STATUS, status.getCode());
    if (resolution.receipt() != null) {
      if (status == ProposalStatus.APPLIED) {
        if (AgentToolNames.EDIT_DOC.equals(call.getName())
            && ProposalKind.DOCUMENT_EDIT.getCode().equals(resolution.receipt().action())) {
          DocumentEditSummary edit = savedEdit(lease, resolution);
          if (edit != null) {
            body.put("edit", edit);
          }
        }
        String handle = registerReceiptHandle(lease, call, resolution.receipt());
        if (StringUtils.isNotBlank(handle)) {
          body.put("handle", handle);
          body.put("refLink", MaterialCitationCanonicalizer.REF_SCHEME + handle);
        }
      }
      body.put("receipt", resolution.receipt());
    }
    return ToolResultBlock.text(JsonUtils.toJson(body))
        .withState(ToolResultState.SUCCESS)
        .withIdAndName(call.getId(), call.getName());
  }

  /** 只核对本次恢复的已生效编辑。提案原文不可用时保留正式回执，避免重试已完成的写入。 */
  private DocumentEditSummary savedEdit(RunLease lease, ProposalResolution resolution) {
    try {
      ProposalContent content = approvals.readContent(lease.ownerId(), resolution.proposalId());
      if (content instanceof DocumentEditContent edit
          && edit.documentId().equals(resolution.receipt().targetId())) {
        return DocumentEditSummary.verified(edit.payload().prepared(), resolution.receipt());
      }
    } catch (BusinessException unavailable) {
      // 原文可能存放在暂不可用的附件服务中。仅省略补充的片段。
      return null;
    }
    return null;
  }

  private String registerReceiptHandle(
      RunLease lease, ToolUseBlock call, OperationReceipt receipt) {
    ConversationStore convStore = conversations == null ? null : conversations.getIfAvailable();
    if (convStore == null
        || lease == null
        || StringUtils.isBlank(lease.ownerId())
        || StringUtils.isBlank(lease.conversationId())
        || receipt == null
        || StringUtils.isBlank(receipt.targetId())) {
      return null;
    }
    long revision = Math.max(0L, receipt.revision());
    String action = receipt.action();
    WorkRef ref;
    if (ProposalKind.DOCUMENT_CREATE.getCode().equals(action)
        || ProposalKind.DOCUMENT_EDIT.getCode().equals(action)) {
      ref = new DocumentRef(receipt.targetId(), revision);
    } else if (ProposalKind.CAPTURE_NOTE.getCode().equals(action)) {
      ref = new CaptureRef(receipt.targetId(), revision);
    } else {
      return null;
    }
    Optional<String> existing =
        convStore.findReferenceHandle(
            lease.ownerId(), lease.conversationId(), ref.refType(), ref.objectKey());
    if (existing.isPresent() && StringUtils.isNotBlank(existing.get())) {
      return existing.get();
    }
    String title = extractInputTitle(call, receipt.targetId());
    WorkRefSummary summary =
        WorkRefSummary.builder()
            .ref(ref)
            .title(title)
            .versionLabel(revision > 0 ? "r" + revision : null)
            .sourceTaskId(lease.taskId())
            .goalRevision(lease.goalRevision())
            .touchedAt(Instant.now())
            .build();
    convStore.upsertReference(lease.ownerId(), lease.conversationId(), summary);
    return convStore
        .findReferenceHandle(
            lease.ownerId(), lease.conversationId(), ref.refType(), ref.objectKey())
        .orElse(null);
  }

  private static String extractInputTitle(ToolUseBlock call, String fallback) {
    if (call != null
        && call.getInput() != null
        && call.getInput().get("title") instanceof String rawTitle
        && StringUtils.isNotBlank(rawTitle)) {
      return rawTitle.strip();
    }
    return fallback;
  }

  private static boolean isMcpAccessCall(ToolUseBlock call, ProposalResolution resolution) {
    if (resolution.receipt() != null
        && ProposalKind.MCP_ACCESS.getCode().equals(resolution.receipt().action())) {
      return true;
    }
    return AgentToolNames.MCP_CALL.equals(call.getName())
        && call.getInput() != null
        && "request_access".equals(call.getInput().get("mode"));
  }

  private ContentBlock mcpAccessResultBlock(
      ToolUseBlock call, ProposalStatus status, ProposalResolution resolution) {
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
        .withState(ToolResultState.SUCCESS)
        .withIdAndName(call.getId(), call.getName());
  }

  private ContentBlock userInputResultBlock(
      RunLease lease, ToolUseBlock call, ProposalResolution resolution) {
    if (resolution.receipt() == null || resolution.response() == null) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    UserInputContent content =
        JsonUtils.fromJson(
            approvals.body(lease.ownerId(), resolution.receipt().targetId()),
            UserInputContent.class);
    UserInputResponse response = JsonUtils.fromJson(resolution.response(), UserInputResponse.class);
    String resultJson = UserInputProtocol.formatToolResult(content, response);
    return ToolResultBlock.text(resultJson)
        .withState(ToolResultState.SUCCESS)
        .withIdAndName(call.getId(), call.getName());
  }
}
