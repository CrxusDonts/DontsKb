package com.donts.backend.agent.application.execution.tool;

import com.donts.backend.agent.application.execution.dto.ToolAccessMode;
import com.donts.backend.agent.application.execution.dto.ToolCall;
import com.donts.backend.agent.application.execution.dto.ToolOutcome;

/**
 * 统一应用层工具处理器契约；业务工具仅关心强类型入参、可信调用上下文与结构化返回结果，不感知底层 Agent 框架细节。
 *
 * @param <I> 解码后的强类型入参类型
 * @param <O> 成功分支携带的业务返回值类型
 */
public interface ToolHandler<I, O> {
  default boolean concurrencySafe() {
    return accessMode() == ToolAccessMode.READ_ONLY;
  }

  /** Allow tools that handle personal data to omit model arguments from durable traces. */
  default boolean traceArguments() {
    return true;
  }

  /** 成功值已经包含向模型提供的完整工具结果时，直接传递该值。 */
  default boolean unwrappedResult() {
    return false;
  }

  /**
   * 返回全局唯一的稳定工具协议名称（必须与 AgentToolNames 常量保持一致）。
   *
   * @return 稳定工具名
   */
  String name();

  /**
   * 返回面向模型展示的工具职责与调用规则描述。
   *
   * @return 工具说明文本
   */
  String description();

  /**
   * 参数定义和调用解码共用同一视图。
   *
   * @param readOnly 当前任务是否只允许查询
   * @return 工具可用的参数定义
   */
  ToolInputSchema<I> inputSchema(boolean readOnly);

  /**
   * 返回当前工具的副作用与权限边界类别，用于指导调度器的审批重放、预算和恢复策略。
   *
   * @return 工具访问模式
   */
  ToolAccessMode accessMode();

  /**
   * 使用已校验的强类型入参与受信任调用上下文执行工具逻辑，返回封闭结构化结果。
   *
   * @param input 已通过 schema 解码校验的入参
   * @param call 调度器注入的租约、调用标识与取消控制上下文
   * @return 结构化工具执行结果
   */
  ToolOutcome<O> invoke(I input, ToolCall call);
}
