package com.donts.backend.knowledge.domain.content.editor.model.layout;

import com.donts.backend.knowledge.domain.content.editor.model.FieldValue;
import com.donts.backend.knowledge.domain.content.editor.model.NodeRules;
import java.math.BigDecimal;
import java.math.BigInteger;
import java.util.List;
import java.util.Set;

/**
 * ColumnsAttributes 的不可变类型化属性。
 *
 * @param blockId 块的稳定身份；同时保留字段存在性。
 * @param ratios  各分栏宽度的百分比；同时保留字段存在性。
 */
public record ColumnsAttributes(FieldValue<String> blockId, FieldValue<List<Number>> ratios) {
  /**
   * 仅保存JDK不可变数字值，拒绝AtomicInteger等可在校验后改变比例的Number。
   */
  private static final Set<Class<?>> IMMUTABLE_NUMBERS =
      Set.of(
          Byte.class,
          Short.class,
          Integer.class,
          Long.class,
          Float.class,
          Double.class,
          BigInteger.class,
          BigDecimal.class);

  public ColumnsAttributes {
    NodeRules.requireField(blockId);
    NodeRules.requireField(ratios);
    NodeRules.blockId(blockId);
    ratios = NodeRules.immutableField(ratios);
    List<Number> values = NodeRules.required(ratios);
    if (values.size() != 2 && values.size() != 3) {
      NodeRules.fail();
    }
    double total = 0;
    for (Number value : values) {
      if (!IMMUTABLE_NUMBERS.contains(value.getClass())
          || !Double.isFinite(value.doubleValue())
          || value.doubleValue() < 15
          || value.doubleValue() > 85) {
        NodeRules.fail();
      }
      total += value.doubleValue();
    }
    if (Math.abs(total - 100) >= 0.001) {
      NodeRules.fail();
    }
  }
}
