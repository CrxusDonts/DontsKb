package com.donts.backend.agent.infrastructure.persistence.execution;

import com.donts.backend.agent.application.approval.dto.ProposalStatus;
import com.donts.backend.agent.application.execution.dto.*;
import com.donts.backend.agent.domain.task.model.TaskBlockerCode;
import com.donts.backend.common.json.JsonUtils;

/**
 * 执行记录的内部投影，结合当前运行租约判断状态。
 * @param summary 有大小限制的列表摘要
 * @param payload 脱敏后的详情
 * @param live 原派发所属运行是否仍持有有效租约
 * @param proposalStatus 同归属、任务、目标修订和调用的产品提案状态，可空
 * @param receipt 产品正式回执，可空
 */
public record ExecutionItemRow(
    String summary, String payload, boolean live, String proposalStatus, String receipt) {
  private static boolean isProposalTool(String name) {
    return "apply_document_candidate".equals(name) || "ask_user".equals(name);
  }

  private static String previewFor(String toolName, ProposalStatus decision) {
    if ("ask_user".equals(toolName)) {
      return switch (decision) {
        case PENDING -> "等待用户回复";
        case APPLIED -> "用户已回复";
        case EXECUTING -> "处理回复中";
        case UNKNOWN -> "回复状态未知";
        default -> "确认已取消";
      };
    }
    return "提案状态：" + decision.getDesc();
  }

  public ExecutionItem item() {
    ExecutionItem value = JsonUtils.fromJson(summary, ExecutionItem.class);
    if (proposalStatus != null && isProposalTool(value.name())) {
      ProposalStatus decision = ProposalStatus.fromCode(proposalStatus);
      ExecutionItemStatus status =
          switch (decision) {
            case PENDING -> ExecutionItemStatus.WAITING_CONFIRMATION;
            case APPLIED ->
                receipt == null ? ExecutionItemStatus.UNKNOWN : ExecutionItemStatus.COMPLETED;
            case EXECUTING -> ExecutionItemStatus.RUNNING;
            case UNKNOWN -> ExecutionItemStatus.UNKNOWN;
            default -> ExecutionItemStatus.REJECTED;
          };
      return value.toBuilder()
          .status(status.getCode())
          .outputPreview(previewFor(value.name(), decision))
          .errorCode(null)
          .revision(Math.max(value.revision(), decision == ProposalStatus.PENDING ? 3 : 4))
          .build();
    }
    if (!live && ExecutionItemStatus.RUNNING.getCode().equals(value.status())) {
      return value.toBuilder()
          .status(ExecutionItemStatus.UNKNOWN.getCode())
          .errorCode(TaskBlockerCode.EXECUTION_INTERRUPTED.getCode())
          .revision(2)
          .build();
    }
    return value;
  }

  public ExecutionItemDetail detail() {
    ExecutionItemDetail value = JsonUtils.fromJson(payload, ExecutionItemDetail.class);
    if (proposalStatus != null && isProposalTool(value.item().name())) {
      java.util.Map<String, Object> result = new java.util.LinkedHashMap<>();
      result.put("proposalStatus", proposalStatus);
      result.put("receipt", receipt == null ? null : JsonUtils.fromJson(receipt, Object.class));
      String output = JsonUtils.toJson(result);
      return new ExecutionItemDetail(
          item(),
          value.input(),
          output.substring(0, Math.min(16384, output.length())),
          value.inputTruncated(),
          output.length() > 16384);
    }
    return new ExecutionItemDetail(
        item(), value.input(), value.output(), value.inputTruncated(), value.outputTruncated());
  }
}
