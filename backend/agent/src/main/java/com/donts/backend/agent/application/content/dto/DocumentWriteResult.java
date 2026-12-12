package com.donts.backend.agent.application.content.dto;

import java.util.List;
import java.util.Map;
import lombok.Builder;

/**
 * 文档直写/编辑执行结果：Bypass 直接落盘、Default 冻结待审批提案，或校验/冲突零写入拒绝。
 */
public sealed interface DocumentWriteResult {
  /**
   * Bypass 模式下单事务落盘成功。
   *
   * @param documentId 文档标识
   * @param revision 新修订号
   * @param title 文档标题
   * @param changedBlockIds 本次变更块标识列表
   * @param warnings 软降级或格式告警列表
   * @param edit 正式回执可核验的局部编辑结果，仅编辑时提供
   */
  @Builder
  record Applied(
      String documentId,
      long revision,
      String title,
      List<String> changedBlockIds,
      List<String> warnings,
      DocumentEditSummary edit)
      implements DocumentWriteResult {
    public Applied {
      changedBlockIds = changedBlockIds == null ? List.of() : List.copyOf(changedBlockIds);
      warnings = warnings == null ? List.of() : List.copyOf(warnings);
    }
  }

  /**
   * Default 模式下已冻结不可变待审批提案，调用方工具应立即抛出 ToolSuspendException 挂起。
   *
   * @param proposalId 提案标识
   * @param proposalKind 提案类型编码
   * @param summary 提案摘要
   * @param warnings 软降级或格式告警列表
   */
  record PendingProposal(
      String proposalId, String proposalKind, String summary, List<String> warnings)
      implements DocumentWriteResult {
    public PendingProposal {
      warnings = warnings == null ? List.of() : List.copyOf(warnings);
    }
  }

  /**
   * 校验失败、修订冲突或文本匹配失败的零写入拒绝结果。
   *
   * @param code 稳定错误编码
   * @param message 中文诊断说明
   * @param currentRevision 发生 revision_conflict 时的文档当前修订号，可为空
   * @param details 附加定位字段（如 line、column、blockIds），非空只读
   * @param warnings 软降级或格式告警列表
   */
  record Rejected(
      String code,
      String message,
      Long currentRevision,
      Map<String, Object> details,
      List<String> warnings)
      implements DocumentWriteResult {
    public Rejected {
      details = details == null ? Map.of() : Map.copyOf(details);
      warnings = warnings == null ? List.of() : List.copyOf(warnings);
    }
  }
}
