package com.donts.backend.agent.application.execution.tool;

import java.math.BigDecimal;
import java.util.List;
import java.util.Map;
import java.util.function.Function;

/**
 * 强类型工具入参模式定义与一次性解码器；统一输出供模型消费的 JSON Schema，并在调度边界完成严格反序列化与校验。
 *
 * @param <I> 解码后的强类型入参类型
 */
public interface ToolInputSchema<I> {
  /** 声明封闭对象；调用时先拒绝未知或缺失字段。 */
  static <I> ToolInputSchema<I> object(
      Map<String, Object> properties,
      List<String> required,
      Function<Map<String, Object>, I> decoder) {
    Map<String, Object> schema = ToolSchemas.object(properties, required);
    return new ToolInputSchema<>() {
      @Override
      public Map<String, Object> jsonSchema() {
        return schema;
      }

      @Override
      public I decode(Map<String, Object> rawArguments) {
        Map<String, Object> args = rawArguments == null ? Map.of() : rawArguments;
        if (!properties.keySet().containsAll(args.keySet())) {
          throw new IllegalArgumentException("允许字段：" + String.join(", ", properties.keySet()));
        }
        for (String field : required) {
          if (!args.containsKey(field)) {
            throw new IllegalArgumentException("缺少字段 " + field);
          }
        }
        return decoder.apply(args);
      }
    };
  }

  /** 允许省略可选文本，显式传入时要求非空。 */
  static String text(Map<String, Object> args, String field) {
    if (!args.containsKey(field)) {
      return null;
    }
    if (args.get(field) instanceof String text && !text.isBlank()) {
      return text.strip();
    }
    throw new IllegalArgumentException(field + " 必须为非空字符串");
  }

  /** 校验整数边界，拒绝小数和溢出。 */
  static int integer(Map<String, Object> args, String field, int fallback, int min, int max) {
    if (!args.containsKey(field)) {
      return fallback;
    }
    if (args.get(field) instanceof Number number) {
      try {
        int value = new BigDecimal(number.toString()).intValueExact();
        if (value >= min && value <= max) {
          return value;
        }
      } catch (ArithmeticException | NumberFormatException invalid) {
        // 返回字段约束即可，避免回显输入内容。
      }
    }
    throw new IllegalArgumentException(field + " 必须是 " + min + ".." + max + " 的整数");
  }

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
