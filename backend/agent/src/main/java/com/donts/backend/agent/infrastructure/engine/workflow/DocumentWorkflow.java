package com.donts.backend.agent.infrastructure.engine.workflow;

import com.donts.backend.agent.application.content.dto.CandidateView;
import com.donts.backend.agent.application.task.dto.DocumentWorkflowSource;
import com.donts.backend.agent.application.task.dto.RunInput;
import java.util.function.BooleanSupplier;

/** 准备明确业务目标的文章候选。 */
interface DocumentWorkflow {
  /** 返回当前实现支持的文档工作流类型编码。 */
  String type();

  /**
   * 基于不可变运行输入与冻结工作流源准备待审批的文档候选。
   *
   * @param input 本次运行不可变输入（含租约、目标与执行策略）
   * @param source 冻结的文档工作流源
   * @param active 取消与租约活跃状态检查回调
   * @return 校验通过的文档候选视图
   */
  CandidateView prepare(RunInput input, DocumentWorkflowSource source, BooleanSupplier active);
}
