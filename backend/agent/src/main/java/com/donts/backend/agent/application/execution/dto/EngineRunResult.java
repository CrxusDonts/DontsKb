package com.donts.backend.agent.application.execution.dto;

import com.donts.backend.agent.domain.task.model.DeliveryEvidence;
import com.donts.backend.agent.domain.task.model.WorkRef;
import java.util.List;

/**
 * AgentEngine 执行完一次运行循环后返回给应用层 TaskRunner 的封闭结果族；
 * 最终任务能否判为完成统一由应用层 TaskDelivery 结合持久化权威事实裁决。
 */
public sealed interface EngineRunResult
    permits EngineRunResult.Completed,
        EngineRunResult.PausedForDecision,
        EngineRunResult.Failed,
        EngineRunResult.OutcomeUnknown {
  /**
   * 模型或工作流循环已正常结束，产出候选答复及本轮新补充的交付证据，交由 TaskDelivery 核验。
   *
   * @param candidateAnswer 本轮候选最终答复，可为空
   * @param evidence 引擎或工作流附带的交付证据列表
   */
  record Completed(String candidateAnswer, List<DeliveryEvidence> evidence)
      implements EngineRunResult {
    public Completed {
      evidence = evidence == null ? List.of() : List.copyOf(evidence);
    }
  }

  /**
   * 执行循环因需要用户批准正式写入或回复澄清问题而主动暂停。
   *
   * @param proposalId 挂起的提案标识
   * @param proposalKind 提案业务类型编码
   * @param summary 提案摘要说明
   */
  record PausedForDecision(String proposalId, String proposalKind, String summary)
      implements EngineRunResult {}

  /**
   * 执行循环因明确错误、取消、预算耗尽或无进展循环而终止；若此前已产出部分回答或已发布产物，仍交由 TaskDelivery 保留呈现。
   *
   * @param blockerCode 稳定阻塞原因编码
   * @param diagnostic 脱敏诊断说明，可为空
   * @param partialAnswer 失败前已形成的部分答复，可为空
   */
  record Failed(String blockerCode, String diagnostic, String partialAnswer)
      implements EngineRunResult {}

  /**
   * 执行循环因某项外部操作或命令结果未知而中止依赖步骤，待用户或后台核实。
   *
   * @param proposalId 关联提案标识，非提案场景可为空
   * @param operationId 用于核实的原操作标识
   * @param targetRef 受影响对象的工作引用，可为空
   * @param diagnostic 脱敏诊断说明
   */
  record OutcomeUnknown(String proposalId, String operationId, WorkRef targetRef, String diagnostic)
      implements EngineRunResult {}
}
