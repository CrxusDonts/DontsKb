package com.donts.backend.agent.application.execution.tool;

import java.util.Map;

/**
 * 强类型工具入参模式定义与一次性解码器；统一输出供模型消费的 JSON Schema，并在调度边界完成严格反序列化与校验。
 *
 * @param <I> 解码后的强类型入参类型
 */
public interface ToolInputSchema<I> {
  /**
   * 返回符合 JSON Schema 规范的工具参数定义，直接提供给底层模型协议适配层。
   *
   * @return 不可变 JSON Schema 参数映射
   */
  Map<String, Object> jsonSchema();

  /**
   * 将模型传入的原始参数映射一次性解码为强类型入参；参数缺失、类型错误或越界时抛出业务异常或非法参数异常。
   *
   * @param rawArguments 模型原始入参映射，可为空
   * @return 校验通过的强类型入参对象
   */
  I decode(Map<String, Object> rawArguments);
}
