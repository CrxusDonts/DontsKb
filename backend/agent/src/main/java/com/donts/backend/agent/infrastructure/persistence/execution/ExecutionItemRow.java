package com.donts.backend.agent.infrastructure.persistence.execution;

import com.donts.backend.agent.application.approval.dto.ProposalStatus;
import com.donts.backend.agent.application.execution.dto.*;
import com.donts.backend.agent.domain.task.model.AgentToolCatalog;
import com.donts.backend.agent.domain.task.model.AgentToolMetadata;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import com.donts.backend.agent.domain.task.model.TaskBlockerCode;
import com.donts.backend.common.json.JsonUtils;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import lombok.Builder;

/**
 * 执行记录的内部投影，结合当前运行租约判断状态。
 * @param summary 有大小限制的列表摘要
 * @param payload 脱敏后的详情
 * @param live 原派发所属运行是否仍持有有效租约
 * @param proposalStatus 同归属、任务、目标修订和调用的产品提案状态，可空
 * @param receipt 产品正式回执，可空
 * @param autoApproved 是否为 Bypass 自动批准，可空
 */
@Builder
public record ExecutionItemRow(
    String summary,
    String payload,
    boolean live,
    String proposalStatus,
    String receipt,
    Boolean autoApproved) {
  /** 兼容历史轨迹时可从 preview 推导工作区路径的文件工具集合。 */
  private static final Set<String> WORKSPACE_FILE_TOOLS =
      Set.of(
          AgentToolNames.WRITE_FILE,
          AgentToolNames.EDIT_FILE,
          AgentToolNames.READ_FILE,
          AgentToolNames.PUBLISH_OUTPUT);

  /** 与审批提案表联合投影状态的工具集合（正式写入与用户追问）。 */
  private static final Set<String> PROPOSAL_TOOLS =
      AgentToolNames.union(AgentToolNames.WRITES, Set.of(AgentToolNames.ASK_USER));

  /** 兼容历史轨迹时提取终端退出码的匹配模式。 */
  private static final Pattern EXIT_CODE_PATTERN =
      Pattern.compile("(?i)(?:exit[ _]?code|exit|status)\\s*[:=]?\\s*(-?\\d+)");

  /** 组合摘要分隔符。 */
  private static final String PREVIEW_SEPARATOR = " · ";

  /** 沙箱主目录工作区前缀。 */
  private static final String HOME_WORKSPACE_PREFIX = "/home/user/workspace/";

  /** 沙箱根工作区前缀。 */
  private static final String WORKSPACE_PREFIX = "/workspace/";

  /** 向后兼容历史 5 参测试构造，默认非自动批准。 */
  public ExecutionItemRow(
      String summary, String payload, boolean live, String proposalStatus, String receipt) {
    this(summary, payload, live, proposalStatus, receipt, false);
  }

  private static boolean isProposalTool(String name) {
    return name != null && PROPOSAL_TOOLS.contains(name);
  }

  private static String previewFor(String toolName, ProposalStatus decision, Boolean autoApproved) {
    if (AgentToolNames.ASK_USER.equals(toolName)) {
      return switch (decision) {
        case PENDING -> "等待用户回复";
        case APPLIED -> "用户已回复";
        case EXECUTING -> "处理回复中";
        case UNKNOWN -> "回复状态未知";
        default -> "确认已取消";
      };
    }
    if (Boolean.TRUE.equals(autoApproved)) {
      if (decision == ProposalStatus.APPLIED) {
        return "已自动应用（Bypass）";
      }
      if (decision == ProposalStatus.EXECUTING) {
        return "已自动批准，执行中（Bypass）";
      }
    }
    return "提案状态：" + decision.getDesc();
  }

  public ExecutionItem item() {
    ExecutionItem value = enrichMetadata(JsonUtils.fromJson(summary, ExecutionItem.class));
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
          .outputPreview(previewFor(value.name(), decision, autoApproved))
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

  private static ExecutionItem enrichMetadata(ExecutionItem value) {
    if (value == null) {
      return null;
    }
    boolean isToolOrCompaction =
        ExecutionItemKind.TOOL.getCode().equals(value.kind())
            || ExecutionItemKind.COMPACTION.getCode().equals(value.kind());
    if (!isToolOrCompaction) {
      return value;
    }
    boolean missingMeta =
        value.displayLabel() == null || value.category() == null || value.batchable() == null;
    String workspacePath =
        value.workspacePath() != null
            ? value.workspacePath()
            : fallbackWorkspacePath(value.name(), value.preview());
    Integer exitCode =
        value.exitCode() != null
            ? value.exitCode()
            : fallbackExitCode(value.name(), value.outputPreview());
    if (!missingMeta && workspacePath == null && exitCode == null) {
      return value;
    }
    ExecutionItem.ExecutionItemBuilder builder = value.toBuilder();
    if (missingMeta) {
      AgentToolMetadata meta = AgentToolCatalog.resolve(value.name());
      if (value.displayLabel() == null) {
        builder.displayLabel(meta.displayLabel());
      }
      if (value.category() == null) {
        builder.category(meta.category().getCode());
      }
      if (value.batchable() == null) {
        builder.batchable(meta.batchable());
      }
    }
    if (value.workspacePath() == null && workspacePath != null) {
      builder.workspacePath(workspacePath);
    }
    if (value.exitCode() == null && exitCode != null) {
      builder.exitCode(exitCode);
    }
    return builder.build();
  }

  private static String fallbackWorkspacePath(String toolName, String preview) {
    if (toolName == null || !WORKSPACE_FILE_TOOLS.contains(toolName) || preview == null) {
      return null;
    }
    String trimmed = preview.strip();
    if (trimmed.isEmpty() || trimmed.startsWith("{") || trimmed.startsWith("[")) {
      return null;
    }
    int sep = trimmed.indexOf(PREVIEW_SEPARATOR);
    String candidate =
        sep >= 0 ? trimmed.substring(sep + PREVIEW_SEPARATOR.length()).strip() : trimmed;
    if (candidate.startsWith(HOME_WORKSPACE_PREFIX)) {
      candidate = candidate.substring(HOME_WORKSPACE_PREFIX.length());
    } else if (candidate.startsWith(WORKSPACE_PREFIX)) {
      candidate = candidate.substring(WORKSPACE_PREFIX.length());
    }
    if (candidate.startsWith("./") && candidate.length() > 2) {
      candidate = candidate.substring(2);
    }
    return candidate.isEmpty() ? null : candidate;
  }

  private static Integer fallbackExitCode(String toolName, String outputPreview) {
    if (!AgentToolNames.EXECUTE.equals(toolName)
        || outputPreview == null
        || outputPreview.isBlank()) {
      return null;
    }
    Matcher matcher = EXIT_CODE_PATTERN.matcher(outputPreview.strip());
    if (!matcher.find()) {
      return null;
    }
    try {
      return Integer.valueOf(matcher.group(1));
    } catch (NumberFormatException ignored) {
      return null;
    }
  }

  public ExecutionItemDetail detail() {
    ExecutionItemDetail value = JsonUtils.fromJson(payload, ExecutionItemDetail.class);
    if (proposalStatus != null && isProposalTool(value.item().name())) {
      Map<String, Object> result = new LinkedHashMap<>();
      result.put("proposalStatus", proposalStatus);
      if (Boolean.TRUE.equals(autoApproved)) {
        result.put("autoApproved", true);
      }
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
