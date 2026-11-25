package com.donts.backend.agent.application.execution.dto;

import com.donts.backend.agent.domain.task.model.WorkRef;
import java.util.List;
import java.util.Map;

/**
 * 单次工具执行的封闭结构化结果族；SDK 回注、执行历史与 UI 时间线均从同一结果派生。
 *
 * @param <O> 成功分支携带的业务返回值类型
 */
public sealed interface ToolOutcome<O>
    permits ToolOutcome.Succeeded,
        ToolOutcome.Failed,
        ToolOutcome.NeedsCorrection,
        ToolOutcome.AwaitingDecision,
        ToolOutcome.OutcomeUnknown {
  /**
   * 工具调用已确认成功并返回结构化业务值与可引用对象。
   *
   * @param value 结构化业务返回值
   * @param summary 供模型与时间线展示的简洁事实摘要
   * @param refs 本次调用新产生或读取到的工作对象引用列表
   * @param metadata 供执行记录或模型参考的附加结构化元数据
   * @param <O> 业务返回值类型
   */
  record Succeeded<O>(O value, String summary, List<WorkRef> refs, Map<String, Object> metadata)
      implements ToolOutcome<O> {
    public Succeeded {
      refs = refs == null ? List.of() : List.copyOf(refs);
      metadata = metadata == null ? Map.of() : Map.copyOf(metadata);
    }
  }

  /**
   * 可由模型按协议中的路径、当前版本及修正次数修复的业务结果。
   *
   * @param code 稳定诊断码
   * @param diagnostic 可直接提供给模型的结构化诊断
   * @param <O> 成功时的业务返回值类型
   */
  record NeedsCorrection<O>(String code, Object diagnostic) implements ToolOutcome<O> {}

  /**
   * 工具调用已确认失败；显式携带错误分类、是否可重试及下一步恢复建议。
   *
   * @param category 结构化错误分类
   * @param code 稳定业务或工具错误编码
   * @param diagnostic 面向模型和排查的脱敏诊断说明
   * @param retryable 是否允许在修正参数或依赖恢复后重试
   * @param suggestedAction 推荐的下一步恢复动作，可为空
   * @param <O> 业务返回值类型
   */
  record Failed<O>(
      ToolFailureCategory category,
      String code,
      String diagnostic,
      boolean retryable,
      String suggestedAction)
      implements ToolOutcome<O> {}

  /**
   * 工具调用已生成不可变审批或用户澄清提案，执行循环应暂停等待用户决策。
   *
   * @param callId 原始工具调用标识
   * @param proposalId 持久化提案标识
   * @param proposalKind 提案业务类型编码
   * @param summary 供用户审阅的提案摘要
   * @param <O> 业务返回值类型
   */
  record AwaitingDecision<O>(String callId, String proposalId, String proposalKind, String summary)
      implements ToolOutcome<O> {}

  /**
   * 写入或远端命令已派发但结果尚未确认；调用方不得自动重放，应先通过原操作标识核实。
   *
   * @param callId 原始工具调用标识
   * @param operationId 用于幂等核实的原操作标识
   * @param targetRef 受影响目标的工作引用，可为空
   * @param diagnostic 脱敏诊断说明
   * @param <O> 业务返回值类型
   */
  record OutcomeUnknown<O>(String callId, String operationId, WorkRef targetRef, String diagnostic)
      implements ToolOutcome<O> {}
}
