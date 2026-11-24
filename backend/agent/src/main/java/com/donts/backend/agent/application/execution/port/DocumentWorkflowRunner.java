package com.donts.backend.agent.application.execution.port;

import com.donts.backend.agent.application.execution.dto.EngineRunResult;
import com.donts.backend.agent.application.task.dto.RunInput;

/**
 * 固定文档工作流执行端口；隔离应用层 TaskRunner 与基础设施层工作流模型编排实现，遵守六边形架构依赖边界。
 */
public interface DocumentWorkflowRunner {
  /**
   * 执行已冻结文档工作流的准备、渲染、候选校验与提案发布。
   *
   * @param input 含工作流源、目标与策略的不可变运行输入
   * @param control 取消与截止时刻控制句柄
   * @return 封闭引擎执行结果（通常为等待审批或失败）
   */
  EngineRunResult run(RunInput input, RunControl control);
}
