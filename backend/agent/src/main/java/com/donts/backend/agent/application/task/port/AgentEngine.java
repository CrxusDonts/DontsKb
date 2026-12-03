package com.donts.backend.agent.application.task.port;

import com.donts.backend.agent.application.execution.dto.DeliveryProgress;
import com.donts.backend.agent.application.execution.dto.EngineRunResult;
import com.donts.backend.agent.application.execution.port.RunControl;
import com.donts.backend.agent.application.task.dto.RunInput;
import java.util.function.Function;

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
   * @param deliveryCheck 核验完整候选答复并给出补做指令；流异常时以 null 查询已提交的停机事实
   * @return 封闭的引擎执行结果（完成、等待决策、失败或外部结果未知）
   */
  EngineRunResult execute(
      RunInput input,
      StreamSink stream,
      RunControl control,
      Function<String, DeliveryProgress> deliveryCheck);
}
