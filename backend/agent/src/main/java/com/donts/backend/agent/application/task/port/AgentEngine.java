package com.donts.backend.agent.application.task.port;

import com.donts.backend.agent.application.execution.dto.EngineRunResult;
import com.donts.backend.agent.application.execution.port.RunControl;
import com.donts.backend.agent.application.task.dto.RunInput;
import com.donts.backend.agent.domain.task.model.DeliveryAssessment;
import java.util.function.Supplier;

/**
 * 第三方 Agent 执行引擎适配器端口；接收应用层冻结的不可变运行输入、流输出与交付核验回调，返回封闭运行结果。
 */
public interface AgentEngine {
  /**
   * 执行一次已领取任务的模型与工具循环。
   *
   * @param input 本次运行的不可变输入快照
   * @param stream 有序正文与思考流输出汇聚器
   * @param control 运行取消信号与截止时间控制句柄
   * @param deliveryCheck 由应用层提供的运行中交付核验回调，用于驱动模型按真实缺口补做
   * @return 封闭的引擎执行结果（完成、等待决策、失败或外部结果未知）
   */
  EngineRunResult execute(
      RunInput input,
      StreamSink stream,
      RunControl control,
      Supplier<DeliveryAssessment> deliveryCheck);
}
